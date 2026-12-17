import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { ICE_SERVERS } from '../lib/voice.types';
import { RtcIceCandidateInit, WireMsg } from '../lib/types';
import { LocalVideoPlayerProps, LocalVideoPlayerRef } from './LocalVideoPlayer.types';

interface HostPeerSlot {
  pc: RTCPeerConnection;
  remoteDescSet: boolean;
  pendingIce: RtcIceCandidateInit[];
}

export const LocalVideoPlayer = forwardRef<LocalVideoPlayerRef, LocalVideoPlayerProps>(
  function LocalVideoPlayer(
    {
      uri,
      fileName,
      fileSize,
      width,
      height,
      isHost,
      me,
      dataSaver,
      sendSignal,
      onReady,
      onTimeUpdate,
      onPlayingChange,
      onAutoplayMuted,
      onError,
      onStreamStatus,
    },
    ref
  ) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const [hasRemoteStream, setHasRemoteStream] = useState(false);

    const hostPeersRef = useRef<Map<string, HostPeerSlot>>(new Map());
    const pendingGuestsRef = useRef<Set<string>>(new Set());
    const guestPcRef = useRef<RTCPeerConnection | null>(null);
    const guestRemoteDescRef = useRef(false);
    const guestPendingIceRef = useRef<RtcIceCandidateInit[]>([]);
    const localStreamRef = useRef<MediaStream | null>(null);

    const dataSaverRef = useRef(dataSaver);
    dataSaverRef.current = dataSaver;

    const applyBitrateCap = useCallback((pc: RTCPeerConnection) => {
      const cap = dataSaverRef.current ? 650_000 : 2_500_000;
      pc.getSenders().forEach((sender) => {
        if (sender.track?.kind !== 'video') return;
        try {
          const params = sender.getParameters();
          if (!params.encodings || params.encodings.length === 0) {
            params.encodings = [{}];
          }
          params.encodings[0].maxBitrate = cap;
          void sender.setParameters(params).catch(() => {});
        } catch {
          /* ignore */
        }
      });
    }, []);

    useEffect(() => {
      for (const slot of hostPeersRef.current.values()) {
        applyBitrateCap(slot.pc);
      }
    }, [dataSaver, applyBitrateCap]);

    const ensureCapturedStream = useCallback((): MediaStream | null => {
      if (localStreamRef.current && localStreamRef.current.getTracks().length > 0) {
        return localStreamRef.current;
      }
      const el = videoRef.current as (HTMLVideoElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      }) | null;
      if (!el) return null;
      try {
        const stream = el.captureStream?.() || el.mozCaptureStream?.() || null;
        if (stream && stream.getTracks().length > 0) {
          localStreamRef.current = stream;
          return stream;
        }
      } catch {
        /* captureStream blocked or unsupported */
      }
      return null;
    }, []);

    const closeAllPeers = useCallback(() => {
      for (const [peerId, slot] of hostPeersRef.current.entries()) {
        try {
          slot.pc.close();
        } catch {
          /* ignore */
        }
        sendSignal({ t: 'local-rtc', from: me, to: peerId, kind: 'bye' });
      }
      hostPeersRef.current.clear();
      if (guestPcRef.current) {
        try {
          guestPcRef.current.close();
        } catch {
          /* ignore */
        }
        guestPcRef.current = null;
      }
      guestRemoteDescRef.current = false;
      guestPendingIceRef.current = [];
    }, [me, sendSignal]);

    useEffect(() => {
      if (isHost) return;
      sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
      const timer = setInterval(() => {
        if (!hasRemoteStream) {
          sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
        }
      }, 3000);
      return () => clearInterval(timer);
    }, [hasRemoteStream, isHost, me, sendSignal]);

    useEffect(() => {
      return () => {
        closeAllPeers();
        localStreamRef.current = null;
      };
    }, [closeAllPeers]);

    const sendOfferToGuest = useCallback(
      async (guestId: string) => {
        const stream = ensureCapturedStream();
        if (!stream || stream.getTracks().length === 0 || typeof RTCPeerConnection === 'undefined') {
          pendingGuestsRef.current.add(guestId);
          return;
        }
        pendingGuestsRef.current.delete(guestId);
        const old = hostPeersRef.current.get(guestId);
        if (old) {
          try {
            old.pc.close();
          } catch {
            /* ignore */
          }
        }
        const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
        const slot: HostPeerSlot = { pc, remoteDescSet: false, pendingIce: [] };
        hostPeersRef.current.set(guestId, slot);

        stream.getTracks().forEach((tr) => pc.addTrack(tr, stream));
        applyBitrateCap(pc);

        pc.onicecandidate = (ev) => {
          if (!ev.candidate) return;
          sendSignal({
            t: 'local-rtc',
            from: me,
            to: guestId,
            kind: 'ice',
            candidate: {
              candidate: ev.candidate.candidate,
              sdpMid: ev.candidate.sdpMid,
              sdpMLineIndex: ev.candidate.sdpMLineIndex,
            },
          });
        };

        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal({
            t: 'local-rtc',
            from: me,
            to: guestId,
            kind: 'offer',
            sdp: offer.sdp,
          });
          onStreamStatus?.(`Streaming P2P to ${hostPeersRef.current.size} friend(s)`);
        } catch {
          /* ignore */
        }
      },
      [applyBitrateCap, ensureCapturedStream, me, onStreamStatus, sendSignal]
    );

    const handleSignal = useCallback(
      (msg: WireMsg) => {
        if (msg.t !== 'local-rtc') return;
        if (msg.to && msg.to !== me) return;

        if (isHost) {
          if (msg.kind === 'need') {
            void sendOfferToGuest(msg.from);
            return;
          }
          if (msg.kind === 'answer' && msg.sdp) {
            const slot = hostPeersRef.current.get(msg.from);
            if (!slot) return;
            void (async () => {
              try {
                await slot.pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: msg.sdp }));
                slot.remoteDescSet = true;
                while (slot.pendingIce.length > 0) {
                  await slot.pc.addIceCandidate(new RTCIceCandidate(slot.pendingIce.shift()!));
                }
              } catch {
                /* ignore */
              }
            })();
            return;
          }
          if (msg.kind === 'ice' && msg.candidate) {
            const slot = hostPeersRef.current.get(msg.from);
            if (!slot) return;
            if (!slot.remoteDescSet) {
              slot.pendingIce.push(msg.candidate);
              return;
            }
            void slot.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
          }
          return;
        }

        // Guest side
        if (msg.kind === 'ready') {
          sendSignal({ t: 'local-rtc', from: me, to: msg.from, kind: 'need' });
          onStreamStatus?.('Connecting to host stream…');
          return;
        }

        if (msg.kind === 'bye') {
          if (guestPcRef.current) {
            try {
              guestPcRef.current.close();
            } catch {
              /* ignore */
            }
            guestPcRef.current = null;
          }
          setHasRemoteStream(false);
          return;
        }

        if (msg.kind === 'offer' && msg.sdp && typeof RTCPeerConnection !== 'undefined') {
          if (guestPcRef.current) {
            try {
              guestPcRef.current.close();
            } catch {
              /* ignore */
            }
          }
          const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
          guestPcRef.current = pc;
          guestRemoteDescRef.current = false;
          guestPendingIceRef.current = [];

          pc.onicecandidate = (ev) => {
            if (!ev.candidate) return;
            sendSignal({
              t: 'local-rtc',
              from: me,
              to: msg.from,
              kind: 'ice',
              candidate: {
                candidate: ev.candidate.candidate,
                sdpMid: ev.candidate.sdpMid,
                sdpMLineIndex: ev.candidate.sdpMLineIndex,
              },
            });
          };

          pc.ontrack = (ev) => {
            const stream = ev.streams?.[0] ?? new MediaStream([ev.track]);
            const el = videoRef.current;
            if (el && el.srcObject !== stream) {
              el.srcObject = stream;
              el.play().catch(() => {
                el.muted = true;
                onAutoplayMuted?.(true);
                void el.play().catch(() => {});
              });
            }
            setHasRemoteStream(true);
            onReady?.(0);
            onStreamStatus?.('Live P2P stream from host');
          };

          void (async () => {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: msg.sdp }));
              guestRemoteDescRef.current = true;
              while (guestPendingIceRef.current.length > 0) {
                await pc.addIceCandidate(new RTCIceCandidate(guestPendingIceRef.current.shift()!));
              }
              const ans = await pc.createAnswer();
              await pc.setLocalDescription(ans);
              sendSignal({
                t: 'local-rtc',
                from: me,
                to: msg.from,
                kind: 'answer',
                sdp: ans.sdp,
              });
            } catch {
              /* ignore */
            }
          })();
          return;
        }

        if (msg.kind === 'ice' && msg.candidate && guestPcRef.current) {
          if (!guestRemoteDescRef.current) {
            guestPendingIceRef.current.push(msg.candidate);
            return;
          }
          void guestPcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        }
      },
      [isHost, me, onAutoplayMuted, onReady, onStreamStatus, sendOfferToGuest, sendSignal]
    );

    useImperativeHandle(
      ref,
      () => ({
        play: () => {
          const el = videoRef.current;
          if (!el) return;
          if (isHost) {
            void el.play().catch(() => {});
            ensureCapturedStream();
            sendSignal({ t: 'local-rtc', from: me, kind: 'ready', fileName, fileSize });
          } else {
            void el.play().catch(() => {
              el.muted = true;
              onAutoplayMuted?.(true);
              void el.play().catch(() => {});
            });
          }
        },
        pause: () => {
          if (isHost) videoRef.current?.pause();
        },
        seekTo: (s) => {
          if (isHost && videoRef.current) {
            videoRef.current.currentTime = s;
          }
        },
        getCurrentTime: () => videoRef.current?.currentTime ?? 0,
        getDuration: () => {
          const d = videoRef.current?.duration;
          return typeof d === 'number' && Number.isFinite(d) ? d : 0;
        },
        unMute: () => {
          if (videoRef.current) {
            videoRef.current.muted = false;
            onAutoplayMuted?.(false);
          }
        },
        handleSignal,
        requestStreamIfGuest: () => {
          if (!isHost) {
            sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
          }
        },
      }),
      [ensureCapturedStream, fileName, fileSize, handleSignal, isHost, me, onAutoplayMuted, sendSignal]
    );

    return (
      <div
        style={{
          width,
          height,
          backgroundColor: '#000',
          position: 'relative',
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <video
          ref={videoRef}
          src={isHost ? uri : undefined}
          controls
          autoPlay={!isHost}
          playsInline
          preload={dataSaver ? 'metadata' : 'auto'}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            backgroundColor: '#000',
            display: 'block',
          }}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            onReady?.(Number.isFinite(d) ? d : 0);
            if (isHost) {
              ensureCapturedStream();
              sendSignal({ t: 'local-rtc', from: me, kind: 'ready', fileName, fileSize });
              onStreamStatus?.('Ready to stream P2P to friends');
            }
          }}
          onTimeUpdate={(e) => {
            const d = e.currentTarget.duration;
            onTimeUpdate?.(e.currentTarget.currentTime, Number.isFinite(d) ? d : 0);
          }}
          onPlaying={() => {
            onPlayingChange?.(true);
            if (isHost) {
              const s = ensureCapturedStream();
              if (s && s.getTracks().length > 0 && pendingGuestsRef.current.size > 0) {
                const waiting = [...pendingGuestsRef.current];
                pendingGuestsRef.current.clear();
                waiting.forEach((gid) => void sendOfferToGuest(gid));
              }
              sendSignal({ t: 'local-rtc', from: me, kind: 'ready', fileName, fileSize });
            }
          }}
          onPause={() => onPlayingChange?.(false)}
          onError={() => {
            if (isHost) onError?.();
          }}
        />
        {!isHost && !hasRemoteStream ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 20,
              textAlign: 'center',
              backgroundColor: 'rgba(6,6,9,0.85)',
              color: '#FAF9F7',
              fontFamily: 'system-ui, sans-serif',
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 700 }}>Connecting to host&apos;s local video…</div>
            <div style={{ fontSize: 12, color: '#838392', marginTop: 6 }}>
              Playback starts automatically when the host presses play.
            </div>
          </div>
        ) : null}
      </div>
    );
  }
);
