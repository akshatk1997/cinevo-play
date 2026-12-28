import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { ICE_SERVERS } from '../lib/voice.types';
import {
  CONNECT_STALE_MS,
  formatTransferStatus,
  LOCAL_CHUNK_SIZE,
  NEED_RETRY_MS,
  OFFER_REUSE_MS,
  parseDcControl,
  toIceInit,
  toUint8Array,
  waitForDcLowWater,
} from '../lib/localRtcHelpers';
import { RtcIceCandidateInit, WireMsg } from '../lib/types';
import { LocalVideoPlayerProps, LocalVideoPlayerRef } from './LocalVideoPlayer.types';

interface HostPeerSlot {
  pc: RTCPeerConnection;
  mode: 'stream' | 'transfer';
  createdAt: number;
  lastOfferAt: number;
  lastOfferSdp: string | null;
  remoteDescSet: boolean;
  pendingIce: RtcIceCandidateInit[];
  sentTrackIds: Set<string>;
  dc: RTCDataChannel | null;
  cancelTransfer: () => void;
}

export const LocalVideoPlayer = forwardRef<LocalVideoPlayerRef, LocalVideoPlayerProps>(
  function LocalVideoPlayer(
    {
      uri,
      fileName,
      fileSize,
      mimeType,
      width,
      height,
      isHost,
      canControl,
      me,
      dataSaver,
      sendSignal,
      onReady,
      onTimeUpdate,
      onPlayingChange,
      onSeek,
      onAutoplayMuted,
      onError,
      onStreamStatus,
    },
    ref
  ) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const [hasRemoteStream, setHasRemoteStream] = useState(false);
    const [transferredUri, setTransferredUri] = useState<string | null>(null);
    const [guestStatus, setGuestStatus] = useState('Connecting to host stream…');
    const [rxProgress, setRxProgress] = useState<{ received: number; total: number } | null>(null);

    const hostPeersRef = useRef<Map<string, HostPeerSlot>>(new Map());
    const pendingGuestsRef = useRef<Set<string>>(new Set());
    const guestPcRef = useRef<RTCPeerConnection | null>(null);
    const guestPcCreatedAtRef = useRef(0);
    const guestRemoteDescRef = useRef(false);
    const guestPendingIceRef = useRef<RtcIceCandidateInit[]>([]);
    const guestStreamRef = useRef<MediaStream | null>(null);
    const localStreamRef = useRef<MediaStream | null>(null);
    const transferredUriRef = useRef<string | null>(null);
    transferredUriRef.current = transferredUri;

    const dataSaverRef = useRef(dataSaver);
    dataSaverRef.current = dataSaver;
    const mountedUriRef = useRef(uri);
    mountedUriRef.current = uri;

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

    const supportsCaptureStream = useCallback((): boolean => {
      const el = videoRef.current as (HTMLVideoElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      }) | null;
      return !!el && (typeof el.captureStream === 'function' || typeof el.mozCaptureStream === 'function');
    }, []);

    const ensureCapturedStream = useCallback((): MediaStream | null => {
      const el = videoRef.current as (HTMLVideoElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      }) | null;
      if (!el || el.readyState < 2) return localStreamRef.current;
      try {
        const fresh = el.captureStream?.() || el.mozCaptureStream?.() || null;
        if (fresh && fresh.getTracks().length > 0) {
          localStreamRef.current = fresh;
          return fresh;
        }
      } catch {
        /* captureStream blocked or unsupported */
      }
      return localStreamRef.current;
    }, []);

    const revokeTransferredUrl = useCallback(() => {
      if (transferredUriRef.current) {
        try {
          URL.revokeObjectURL(transferredUriRef.current);
        } catch {
          /* ignore */
        }
        transferredUriRef.current = null;
        setTransferredUri(null);
      }
    }, []);

    const closeGuestPc = useCallback(() => {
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
      guestStreamRef.current = null;
      setHasRemoteStream(false);
    }, []);

    const closeAllPeers = useCallback(() => {
      for (const [peerId, slot] of hostPeersRef.current.entries()) {
        slot.cancelTransfer();
        try {
          slot.dc?.close();
          slot.pc.close();
        } catch {
          /* ignore */
        }
        sendSignal({ t: 'local-rtc', from: me, to: peerId, kind: 'bye' });
      }
      hostPeersRef.current.clear();
      pendingGuestsRef.current.clear();
      closeGuestPc();
    }, [closeGuestPc, me, sendSignal]);

    // Reset state & peers cleanly if the host swaps to a different local video
    useEffect(() => {
      return () => {
        closeAllPeers();
        localStreamRef.current = null;
        revokeTransferredUrl();
        setRxProgress(null);
      };
    }, [closeAllPeers, revokeTransferredUrl, uri]);

    const streamFileViaDataChannel = useCallback(
      async (dc: RTCDataChannel, slot: HostPeerSlot, cancelled: () => boolean) => {
        try {
          const res = await fetch(mountedUriRef.current);
          const blob = await res.blob();
          const totalBytes = fileSize || blob.size;
          const totalMime = mimeType || blob.type || 'video/mp4';
          if (cancelled() || dc.readyState !== 'open') return;

          dc.send(
            JSON.stringify({
              meta: true,
              fileName: fileName || 'local-video.mp4',
              fileSize: totalBytes,
              mimeType: totalMime,
            })
          );

          let offset = 0;
          let lastUi = 0;
          while (offset < blob.size && !cancelled() && dc.readyState === 'open') {
            await waitForDcLowWater(dc, cancelled);
            if (cancelled() || dc.readyState !== 'open') return;
            const end = Math.min(offset + LOCAL_CHUNK_SIZE, blob.size);
            const buf = await blob.slice(offset, end).arrayBuffer();
            if (cancelled() || dc.readyState !== 'open') return;
            dc.send(buf);
            offset = end;
            const now = Date.now();
            if (now - lastUi > 250 || offset >= blob.size) {
              lastUi = now;
              onStreamStatus?.(formatTransferStatus(offset, totalBytes, 'Sending P2P…'));
            }
          }
          if (!cancelled() && dc.readyState === 'open') {
            await waitForDcLowWater(dc, cancelled);
            dc.send(JSON.stringify({ done: true, total: offset }));
            onStreamStatus?.(`Shared P2P with ${hostPeersRef.current.size} friend(s)`);
          }
        } catch {
          /* transfer interrupted */
        }
        void slot;
      },
      [fileName, fileSize, mimeType, onStreamStatus]
    );

    const sendOfferToGuest = useCallback(
      async (guestId: string, forceRebuild = false) => {
        if (typeof RTCPeerConnection === 'undefined') return;
        const now = Date.now();
        const existing = hostPeersRef.current.get(guestId);

        if (existing && !forceRebuild) {
          const st = existing.pc.connectionState;
          if (st === 'connected') return;
          if ((st === 'new' || st === 'connecting') && now - existing.createdAt < CONNECT_STALE_MS) {
            if (
              existing.lastOfferSdp &&
              existing.pc.signalingState === 'have-local-offer' &&
              now - existing.lastOfferAt > OFFER_REUSE_MS
            ) {
              existing.lastOfferAt = now;
              sendSignal({
                t: 'local-rtc',
                from: me,
                to: guestId,
                kind: 'offer',
                mode: existing.mode,
                fileName,
                fileSize,
                mimeType,
                sdp: existing.lastOfferSdp,
              });
            }
            return;
          }
        }

        const useCapture = supportsCaptureStream();
        const stream = useCapture ? ensureCapturedStream() : null;
        if (useCapture && (!stream || stream.getTracks().length === 0)) {
          pendingGuestsRef.current.add(guestId);
          // Notify guest that host received request and will stream as soon as video is ready/playing
          sendSignal({
            t: 'local-rtc',
            from: me,
            to: guestId,
            kind: 'ready',
            mode: 'stream',
            fileName,
            fileSize,
            mimeType,
          });
          onStreamStatus?.('Friend waiting — press Play to start live P2P stream');
          return;
        }
        pendingGuestsRef.current.delete(guestId);

        if (existing) {
          existing.cancelTransfer();
          try {
            existing.dc?.close();
            existing.pc.close();
          } catch {
            /* ignore */
          }
        }

        const mode: 'stream' | 'transfer' = stream && stream.getTracks().length > 0 ? 'stream' : 'transfer';
        const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
        let cancelled = false;
        const slot: HostPeerSlot = {
          pc,
          mode,
          createdAt: now,
          lastOfferAt: 0,
          lastOfferSdp: null,
          remoteDescSet: false,
          pendingIce: [],
          sentTrackIds: new Set(),
          dc: null,
          cancelTransfer: () => {
            cancelled = true;
          },
        };
        hostPeersRef.current.set(guestId, slot);

        if (mode === 'stream' && stream) {
          stream.getTracks().forEach((tr) => {
            slot.sentTrackIds.add(tr.id);
            pc.addTrack(tr, stream);
          });
          applyBitrateCap(pc);
        } else {
          const dc = pc.createDataChannel('cinevo-file', { ordered: true });
          dc.binaryType = 'arraybuffer';
          slot.dc = dc;
          dc.onopen = () => {
            void streamFileViaDataChannel(dc, slot, () => cancelled);
          };
        }

        pc.onicecandidate = (ev) => {
          if (!ev.candidate?.candidate) return;
          sendSignal({
            t: 'local-rtc',
            from: me,
            to: guestId,
            kind: 'ice',
            candidate: toIceInit(ev.candidate),
          });
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            onStreamStatus?.(
              mode === 'stream'
                ? `Streaming P2P to ${hostPeersRef.current.size} friend(s)`
                : `Connected P2P to ${hostPeersRef.current.size} friend(s)`
            );
          } else if (pc.connectionState === 'failed') {
            pendingGuestsRef.current.add(guestId);
          }
        };

        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          slot.lastOfferAt = Date.now();
          slot.lastOfferSdp = offer.sdp ?? null;
          sendSignal({
            t: 'local-rtc',
            from: me,
            to: guestId,
            kind: 'offer',
            mode,
            fileName,
            fileSize,
            mimeType,
            sdp: offer.sdp,
          });
          onStreamStatus?.(`Connecting P2P to ${hostPeersRef.current.size} friend(s)…`);
        } catch {
          /* ignore transient offer error */
        }
      },
      [
        applyBitrateCap,
        ensureCapturedStream,
        fileName,
        fileSize,
        me,
        mimeType,
        onStreamStatus,
        sendSignal,
        streamFileViaDataChannel,
        supportsCaptureStream,
      ]
    );

    // Sync any newly added audio/video tracks once playback begins in Chromium
    const syncHostTracksIfExpanded = useCallback(async () => {
      if (!supportsCaptureStream()) return;
      const stream = ensureCapturedStream();
      if (!stream || stream.getTracks().length === 0) return;
      for (const [guestId, slot] of hostPeersRef.current.entries()) {
        if (slot.mode !== 'stream') continue;
        let added = false;
        for (const tr of stream.getTracks()) {
          if (!slot.sentTrackIds.has(tr.id)) {
            try {
              slot.sentTrackIds.add(tr.id);
              slot.pc.addTrack(tr, stream);
              added = true;
            } catch {
              /* ignore duplicate track */
            }
          }
        }
        if (added && slot.pc.signalingState === 'stable') {
          try {
            applyBitrateCap(slot.pc);
            const offer = await slot.pc.createOffer();
            await slot.pc.setLocalDescription(offer);
            slot.lastOfferAt = Date.now();
            slot.lastOfferSdp = offer.sdp ?? null;
            sendSignal({
              t: 'local-rtc',
              from: me,
              to: guestId,
              kind: 'offer',
              mode: 'stream',
              fileName,
              fileSize,
              mimeType,
              sdp: offer.sdp,
            });
          } catch {
            /* ignore renegotiation error */
          }
        }
      }
    }, [
      applyBitrateCap,
      ensureCapturedStream,
      fileName,
      fileSize,
      me,
      mimeType,
      sendSignal,
      supportsCaptureStream,
    ]);

    // Guest smart retry: only asks again when idle/failed or stalled > 12s
    useEffect(() => {
      if (isHost) return;
      sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
      const timer = setInterval(() => {
        if (hasRemoteStream || transferredUriRef.current) return;
        const pc = guestPcRef.current;
        const st = pc?.connectionState;
        const stale = pc ? Date.now() - guestPcCreatedAtRef.current > CONNECT_STALE_MS : true;
        if (!pc || st === 'failed' || st === 'closed' || st === 'disconnected' || stale) {
          sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
        }
      }, NEED_RETRY_MS);
      return () => clearInterval(timer);
    }, [hasRemoteStream, isHost, me, sendSignal, uri]);

    const handleSignal = useCallback(
      (msg: WireMsg) => {
        if (msg.t !== 'local-rtc') return;
        if (msg.to && msg.to !== me) return;

        if (isHost) {
          if (msg.kind === 'need') {
            void sendOfferToGuest(msg.from, false);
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
          if (msg.mode === 'stream' && !hasRemoteStream && !transferredUriRef.current) {
            setGuestStatus('Host ready — waiting for video frames (press Play on host)…');
            onStreamStatus?.('Host ready — waiting for host playback');
          }
          const pc = guestPcRef.current;
          const st = pc?.connectionState;
          if (!pc || st === 'failed' || st === 'closed') {
            sendSignal({ t: 'local-rtc', from: me, to: msg.from, kind: 'need' });
          }
          return;
        }

        if (msg.kind === 'bye') {
          closeGuestPc();
          revokeTransferredUrl();
          setRxProgress(null);
          setGuestStatus('Host stopped local stream');
          return;
        }

        if (msg.kind === 'offer' && msg.sdp && typeof RTCPeerConnection !== 'undefined') {
          const existing = guestPcRef.current;
          const canRenegotiate =
            existing &&
            existing.connectionState !== 'closed' &&
            existing.connectionState !== 'failed' &&
            msg.mode === 'stream';

          const pc = canRenegotiate ? existing : new RTCPeerConnection({ iceServers: ICE_SERVERS });
          if (!canRenegotiate) {
            closeGuestPc();
            guestPcRef.current = pc;
            guestPcCreatedAtRef.current = Date.now();
            guestRemoteDescRef.current = false;
            guestPendingIceRef.current = [];
            guestStreamRef.current = new MediaStream();

            pc.onicecandidate = (ev) => {
              if (!ev.candidate?.candidate) return;
              sendSignal({
                t: 'local-rtc',
                from: me,
                to: msg.from,
                kind: 'ice',
                candidate: toIceInit(ev.candidate),
              });
            };

            pc.onconnectionstatechange = () => {
              if (pc.connectionState === 'connected' && !transferredUriRef.current && !hasRemoteStream) {
                setGuestStatus('Connected P2P — buffering stream…');
              } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                setGuestStatus('Connection interrupted — retrying P2P…');
              }
            };

            pc.ontrack = (ev) => {
              const targetStream = guestStreamRef.current ?? new MediaStream();
              guestStreamRef.current = targetStream;
              const incoming = ev.streams?.[0];
              if (incoming) {
                incoming.getTracks().forEach((tr) => {
                  if (!targetStream.getTracks().some((x) => x.id === tr.id)) {
                    targetStream.addTrack(tr);
                  }
                });
              } else if (ev.track) {
                if (!targetStream.getTracks().some((x) => x.id === ev.track.id)) {
                  targetStream.addTrack(ev.track);
                }
              }
              const el = videoRef.current;
              if (el && el.srcObject !== targetStream) {
                el.srcObject = targetStream;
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

            pc.ondatachannel = (ev) => {
              const dc = ev.channel;
              dc.binaryType = 'arraybuffer';
              const chunks: Uint8Array[] = [];
              let expectedTotal = msg.fileSize ?? 0;
              let rxMime = msg.mimeType || mimeType || 'video/mp4';
              let received = 0;
              let lastUi = 0;

              dc.onmessage = (msgEv) => {
                void (async () => {
                  const ctrl = parseDcControl(msgEv.data);
                  if (ctrl) {
                    if (ctrl.meta) {
                      chunks.length = 0;
                      received = 0;
                      expectedTotal = ctrl.fileSize ?? expectedTotal;
                      if (ctrl.mimeType) rxMime = ctrl.mimeType;
                      const label = formatTransferStatus(0, expectedTotal, 'Receiving video…');
                      setGuestStatus(label);
                      setRxProgress({ received: 0, total: expectedTotal });
                      onStreamStatus?.(label);
                    } else if (ctrl.done) {
                      const blob = new Blob(chunks as BlobPart[], { type: rxMime });
                      chunks.length = 0;
                      const url = URL.createObjectURL(blob);
                      revokeTransferredUrl();
                      transferredUriRef.current = url;
                      setTransferredUri(url);
                      setRxProgress(null);
                      setGuestStatus('Synced P2P video ready');
                      onStreamStatus?.('Synced P2P playback');
                    }
                    return;
                  }

                  const bytes = await toUint8Array(msgEv.data);
                  if (!bytes) return;
                  chunks.push(bytes);
                  received += bytes.byteLength;
                  const now = Date.now();
                  if (now - lastUi > 160 || (expectedTotal > 0 && received >= expectedTotal)) {
                    lastUi = now;
                    const label = formatTransferStatus(received, expectedTotal, 'Receiving video…');
                    setGuestStatus(label);
                    setRxProgress({ received, total: expectedTotal });
                    onStreamStatus?.(label);
                  }
                })();
              };
            };
          } else {
            guestRemoteDescRef.current = false;
          }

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
      [
        closeGuestPc,
        hasRemoteStream,
        isHost,
        me,
        mimeType,
        onAutoplayMuted,
        onReady,
        onStreamStatus,
        revokeTransferredUrl,
        sendOfferToGuest,
        sendSignal,
      ]
    );

    // Ensure guest <video> attaches stream/transferredUri on mount
    useEffect(() => {
      const el = videoRef.current;
      if (!el || isHost) return;
      if (transferredUri) {
        el.srcObject = null;
      } else if (hasRemoteStream && guestStreamRef.current && el.srcObject !== guestStreamRef.current) {
        el.srcObject = guestStreamRef.current;
        el.play().catch(() => {
          el.muted = true;
          onAutoplayMuted?.(true);
          void el.play().catch(() => {});
        });
      }
    }, [hasRemoteStream, isHost, onAutoplayMuted, transferredUri]);

    useImperativeHandle(
      ref,
      () => ({
        play: () => {
          const el = videoRef.current;
          if (!el) return;
          if (isHost) {
            void el.play().catch(() => {});
            ensureCapturedStream();
            sendSignal({ t: 'local-rtc', from: me, kind: 'ready', fileName, fileSize, mimeType });
          } else if (hasRemoteStream || transferredUriRef.current) {
            void el.play().catch(() => {
              el.muted = true;
              onAutoplayMuted?.(true);
              void el.play().catch(() => {});
            });
          }
        },
        pause: () => {
          if (isHost || transferredUriRef.current) {
            videoRef.current?.pause();
          }
        },
        seekTo: (s) => {
          if ((isHost || transferredUriRef.current) && videoRef.current) {
            videoRef.current.currentTime = s;
          }
        },
        getCurrentTime: () => videoRef.current?.currentTime ?? 0,
        getDuration: () => {
          const d = videoRef.current?.duration;
          return typeof d === 'number' && Number.isFinite(d) ? d : 0;
        },
        isSeekable: () => isHost || !!transferredUriRef.current,
        unMute: () => {
          if (videoRef.current) {
            videoRef.current.muted = false;
            onAutoplayMuted?.(false);
          }
        },
        handleSignal,
        requestStreamIfGuest: () => {
          if (!isHost && !hasRemoteStream && !transferredUriRef.current) {
            sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
          }
        },
      }),
      [
        ensureCapturedStream,
        fileName,
        fileSize,
        handleSignal,
        hasRemoteStream,
        isHost,
        me,
        mimeType,
        onAutoplayMuted,
        sendSignal,
      ]
    );

    const pct =
      rxProgress && rxProgress.total > 0
        ? Math.min(100, Math.round((rxProgress.received / rxProgress.total) * 100))
        : null;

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
          src={isHost ? uri : transferredUri ?? undefined}
          controls={isHost || (!!transferredUri && !!canControl)}
          autoPlay={!isHost && hasRemoteStream && !transferredUri}
          playsInline
          preload={dataSaver ? 'metadata' : 'auto'}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            backgroundColor: '#000',
            display: 'block',
          }}
          onLoadedData={(e) => {
            const d = e.currentTarget.duration;
            onReady?.(Number.isFinite(d) ? d : 0);
            if (isHost) {
              const s = supportsCaptureStream() ? ensureCapturedStream() : null;
              if ((!supportsCaptureStream() || (s && s.getTracks().length > 0)) && pendingGuestsRef.current.size > 0) {
                const waiting = [...pendingGuestsRef.current];
                pendingGuestsRef.current.clear();
                waiting.forEach((gid) => void sendOfferToGuest(gid, false));
              }
              sendSignal({
                t: 'local-rtc',
                from: me,
                kind: 'ready',
                mode: supportsCaptureStream() ? 'stream' : 'transfer',
                fileName,
                fileSize,
                mimeType,
              });
              onStreamStatus?.('Ready to stream P2P to friends');
            }
          }}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (transferredUriRef.current || isHost) {
              onReady?.(Number.isFinite(d) ? d : 0);
            }
          }}
          onTimeUpdate={(e) => {
            const d = e.currentTarget.duration;
            onTimeUpdate?.(e.currentTarget.currentTime, Number.isFinite(d) ? d : 0);
          }}
          onSeeked={(e) => {
            if (isHost || (transferredUriRef.current && canControl)) {
              onSeek?.(e.currentTarget.currentTime);
            }
          }}
          onPlaying={() => {
            onPlayingChange?.(true);
            if (isHost) {
              const s = ensureCapturedStream();
              if (s && s.getTracks().length > 0 && pendingGuestsRef.current.size > 0) {
                const waiting = [...pendingGuestsRef.current];
                pendingGuestsRef.current.clear();
                waiting.forEach((gid) => void sendOfferToGuest(gid, false));
              }
              void syncHostTracksIfExpanded();
              sendSignal({
                t: 'local-rtc',
                from: me,
                kind: 'ready',
                mode: supportsCaptureStream() ? 'stream' : 'transfer',
                fileName,
                fileSize,
                mimeType,
              });
            }
          }}
          onPause={() => onPlayingChange?.(false)}
          onError={() => {
            if (isHost || transferredUriRef.current) onError?.();
          }}
        />
        {!isHost && !hasRemoteStream && !transferredUri ? (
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
              backgroundColor: 'rgba(6,6,9,0.88)',
              color: '#FAF9F7',
              fontFamily: 'system-ui, sans-serif',
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 700 }}>{guestStatus}</div>
            {pct !== null ? (
              <div
                style={{
                  width: 200,
                  height: 6,
                  borderRadius: 99,
                  backgroundColor: 'rgba(255,255,255,0.12)',
                  marginTop: 12,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${pct}%`,
                    height: '100%',
                    backgroundColor: '#FFB437',
                    transition: 'width 0.15s ease',
                  }}
                />
              </div>
            ) : (
              <div style={{ fontSize: 12, color: '#9CA3AF', marginTop: 6 }}>
                P2P connection starts automatically once the host is online.
              </div>
            )}
          </div>
        ) : null}
      </div>
    );
  }
);
