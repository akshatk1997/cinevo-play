import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { File, FileHandle, FileMode, Paths } from 'expo-file-system';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { C, T } from '../theme';
import { ICE_SERVERS } from '../lib/voice.types';
import {
  CONNECT_STALE_MS,
  extForLocalFile,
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

function loadWebRtc(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-webrtc');
  } catch {
    return null;
  }
}

interface HostPeerSlot {
  pc: any;
  createdAt: number;
  lastOfferAt: number;
  lastOfferSdp: string | null;
  remoteDescSet: boolean;
  pendingIce: RtcIceCandidateInit[];
  dc: any | null;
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
      onError,
      onStreamStatus,
    },
    ref
  ) {
    const [remoteStreamUrl, setRemoteStreamUrl] = useState<string | null>(null);
    const [transferredUri, setTransferredUri] = useState<string | null>(null);
    const [guestStatus, setGuestStatus] = useState('Connecting to host stream…');
    const [rxProgress, setRxProgress] = useState<{ received: number; total: number } | null>(null);

    const hostPeersRef = useRef<Map<string, HostPeerSlot>>(new Map());
    const hostCacheFileRef = useRef<File | null>(null);
    const guestPcRef = useRef<any>(null);
    const guestPcCreatedAtRef = useRef(0);
    const guestRemoteDescRef = useRef(false);
    const guestPendingIceRef = useRef<RtcIceCandidateInit[]>([]);
    const guestStreamRef = useRef<any>(null);
    const guestRxFileRef = useRef<File | null>(null);
    const remoteStreamUrlRef = useRef<string | null>(null);
    const transferredUriRef = useRef<string | null>(null);
    remoteStreamUrlRef.current = remoteStreamUrl;
    transferredUriRef.current = transferredUri;

    const mountedUriRef = useRef(uri);
    mountedUriRef.current = uri;
    const prevPosRef = useRef(0);

    const hostUri = isHost && uri ? { uri } : null;
    const player = useVideoPlayer(hostUri, (p) => {
      p.timeUpdateEventInterval = 0.5;
      p.bufferOptions = {
        preferredForwardBufferDuration: dataSaver ? 6 : 20,
      };
    });

    const playerRef = useRef(player);
    playerRef.current = player;

    useEffect(() => {
      try {
        player.bufferOptions = {
          preferredForwardBufferDuration: dataSaver ? 6 : 20,
        };
      } catch {
        /* ignore */
      }
    }, [dataSaver, player]);

    useEffect(() => {
      if (!isHost && !transferredUri) return;
      if (isHost) {
        onStreamStatus?.('Ready to stream P2P to friends');
        sendSignal({
          t: 'local-rtc',
          from: me,
          kind: 'ready',
          mode: 'transfer',
          fileName,
          fileSize,
          mimeType,
        });
      }
      const subs = [
        player.addListener('timeUpdate', (e: { currentTime: number }) => {
          const prev = prevPosRef.current;
          prevPosRef.current = e.currentTime;
          onTimeUpdate?.(e.currentTime, player.duration || 0);
          if ((isHost || (canControl && !!transferredUriRef.current)) && Math.abs(e.currentTime - prev) > 1.8) {
            onSeek?.(e.currentTime);
          }
        }),
        player.addListener('playingChange', (e: { isPlaying: boolean }) => {
          onPlayingChange?.(e.isPlaying);
        }),
        player.addListener('statusChange', (e: { status: string }) => {
          if (e.status === 'readyToPlay') {
            onReady?.(player.duration || 0);
          } else if (e.status === 'error') {
            onError?.();
          }
        }),
      ];
      return () => subs.forEach((s) => s.remove());
    }, [
      canControl,
      fileName,
      fileSize,
      isHost,
      me,
      mimeType,
      onError,
      onPlayingChange,
      onReady,
      onSeek,
      onStreamStatus,
      onTimeUpdate,
      player,
      sendSignal,
      transferredUri,
    ]);

    const deleteFileSafe = useCallback((f: File | null) => {
      if (!f) return;
      try {
        if (f.exists) f.delete();
      } catch {
        /* ignore */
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
      remoteStreamUrlRef.current = null;
      setRemoteStreamUrl(null);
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
      deleteFileSafe(hostCacheFileRef.current);
      hostCacheFileRef.current = null;
      closeGuestPc();
      deleteFileSafe(guestRxFileRef.current);
      guestRxFileRef.current = null;
      transferredUriRef.current = null;
      setTransferredUri(null);
      setRxProgress(null);
    }, [closeGuestPc, deleteFileSafe, me, sendSignal]);

    useEffect(() => {
      return () => closeAllPeers();
    }, [closeAllPeers, uri]);

    const openHostHandle = useCallback(async (): Promise<{ handle: FileHandle; totalBytes: number }> => {
      const srcFile = new File(mountedUriRef.current);
      let handle: FileHandle;
      let totalBytes = fileSize || 0;
      try {
        handle = srcFile.open(FileMode.ReadOnly);
        if (!totalBytes && handle.size) totalBytes = handle.size;
      } catch {
        const cacheCopy = new File(Paths.cache, `cinevo_host_tx${extForLocalFile(fileName, mimeType)}`);
        deleteFileSafe(cacheCopy);
        await srcFile.copy(cacheCopy, { overwrite: true });
        hostCacheFileRef.current = cacheCopy;
        handle = cacheCopy.open(FileMode.ReadOnly);
        if (!totalBytes && handle.size) totalBytes = handle.size;
      }
      return { handle, totalBytes };
    }, [deleteFileSafe, fileName, fileSize, mimeType]);

    const streamHostFileOverDc = useCallback(
      async (dc: any, isCancelled: () => boolean) => {
        let handle: FileHandle | null = null;
        try {
          const opened = await openHostHandle();
          handle = opened.handle;
          const totalBytes = opened.totalBytes || handle.size || 0;
          if (isCancelled() || dc.readyState !== 'open') return;

          dc.send(
            JSON.stringify({
              meta: true,
              fileName: fileName || 'local-video.mp4',
              fileSize: totalBytes,
              mimeType: mimeType || 'video/mp4',
            })
          );

          let sent = 0;
          let batch = 0;
          let lastUi = 0;
          handle.offset = 0;

          while (!isCancelled() && dc.readyState === 'open') {
            await waitForDcLowWater(dc, isCancelled);
            if (isCancelled() || dc.readyState !== 'open') break;
            const remaining = totalBytes > 0 ? Math.min(LOCAL_CHUNK_SIZE, totalBytes - sent) : LOCAL_CHUNK_SIZE;
            if (totalBytes > 0 && remaining <= 0) break;
            const chunk = handle.readBytes(remaining);
            if (!chunk || chunk.byteLength === 0) break;
            dc.send(chunk);
            sent += chunk.byteLength;
            batch += 1;
            const now = Date.now();
            if (now - lastUi > 250 || (totalBytes > 0 && sent >= totalBytes)) {
              lastUi = now;
              onStreamStatus?.(formatTransferStatus(sent, totalBytes, 'Streaming P2P…'));
            }
            if (batch % 8 === 0) {
              await new Promise((r) => setTimeout(r, 0));
            }
          }

          if (!isCancelled() && dc.readyState === 'open') {
            await waitForDcLowWater(dc, isCancelled);
            dc.send(JSON.stringify({ done: true, total: sent }));
            onStreamStatus?.(`Shared P2P with ${hostPeersRef.current.size} friend(s)`);
          }
        } catch {
          onStreamStatus?.('Local file read error — try re-picking video');
        } finally {
          if (handle) {
            try {
              handle.close();
            } catch {
              /* ignore */
            }
          }
        }
      },
      [fileName, mimeType, onStreamStatus, openHostHandle]
    );

    const sendOfferToGuest = useCallback(
      async (guestId: string, forceRebuild = false) => {
        const webrtc = loadWebRtc();
        if (!webrtc || !mountedUriRef.current) return;
        const { RTCPeerConnection } = webrtc;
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
                mode: 'transfer',
                fileName,
                fileSize,
                mimeType,
                sdp: existing.lastOfferSdp,
              });
            }
            return;
          }
        }

        if (existing) {
          existing.cancelTransfer();
          try {
            existing.dc?.close();
            existing.pc.close();
          } catch {
            /* ignore */
          }
        }

        const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
        let cancelled = false;
        const dc = pc.createDataChannel('cinevo-file', { ordered: true });
        dc.binaryType = 'arraybuffer';

        const slot: HostPeerSlot = {
          pc,
          createdAt: now,
          lastOfferAt: 0,
          lastOfferSdp: null,
          remoteDescSet: false,
          pendingIce: [],
          dc,
          cancelTransfer: () => {
            cancelled = true;
          },
        };
        hostPeersRef.current.set(guestId, slot);

        dc.onopen = () => {
          void streamHostFileOverDc(dc, () => cancelled);
        };

        pc.onicecandidate = (ev: any) => {
          if (!ev?.candidate?.candidate) return;
          sendSignal({
            t: 'local-rtc',
            from: me,
            to: guestId,
            kind: 'ice',
            candidate: toIceInit(ev.candidate),
          });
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
            mode: 'transfer',
            fileName,
            fileSize,
            mimeType,
            sdp: offer.sdp,
          });
          onStreamStatus?.(`Connecting P2P to ${hostPeersRef.current.size} friend(s)…`);
        } catch {
          /* ignore */
        }
      },
      [fileName, fileSize, me, mimeType, onStreamStatus, sendSignal, streamHostFileOverDc]
    );

    useEffect(() => {
      if (isHost) return;
      sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
      const timer = setInterval(() => {
        if (remoteStreamUrlRef.current || transferredUriRef.current) return;
        const pc = guestPcRef.current;
        const st = pc?.connectionState;
        const stale = pc ? Date.now() - guestPcCreatedAtRef.current > CONNECT_STALE_MS : true;
        if (!pc || st === 'failed' || st === 'closed' || st === 'disconnected' || stale) {
          sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
        }
      }, NEED_RETRY_MS);
      return () => clearInterval(timer);
    }, [isHost, me, sendSignal, uri]);

    const handleSignal = useCallback(
      (msg: WireMsg) => {
        if (msg.t !== 'local-rtc') return;
        if (msg.to && msg.to !== me) return;

        const webrtc = loadWebRtc();
        if (!webrtc) return;
        const { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate, MediaStream } = webrtc;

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
          if (msg.mode === 'stream' && !remoteStreamUrlRef.current && !transferredUriRef.current) {
            setGuestStatus('Host ready — waiting for video frames…');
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
          deleteFileSafe(guestRxFileRef.current);
          guestRxFileRef.current = null;
          transferredUriRef.current = null;
          setTransferredUri(null);
          setRxProgress(null);
          setGuestStatus('Host stopped local stream');
          return;
        }

        if (msg.kind === 'offer' && msg.sdp) {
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
            guestStreamRef.current = new MediaStream();

            pc.onicecandidate = (ev: any) => {
              if (!ev?.candidate?.candidate) return;
              sendSignal({
                t: 'local-rtc',
                from: me,
                to: msg.from,
                kind: 'ice',
                candidate: toIceInit(ev.candidate),
              });
            };

            pc.onconnectionstatechange = () => {
              if (pc.connectionState === 'connected' && !remoteStreamUrlRef.current && !transferredUriRef.current) {
                setGuestStatus('Connected P2P — receiving stream…');
              } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                setGuestStatus('Connection interrupted — retrying P2P…');
              }
            };

            pc.ontrack = (ev: any) => {
              const targetStream = guestStreamRef.current ?? new MediaStream();
              guestStreamRef.current = targetStream;
              const incoming = ev?.streams?.[0];
              if (incoming?.getTracks) {
                incoming.getTracks().forEach((tr: any) => {
                  if (!targetStream.getTracks().some((x: any) => x.id === tr.id)) {
                    targetStream.addTrack(tr);
                  }
                });
              } else if (ev?.track) {
                if (!targetStream.getTracks().some((x: any) => x.id === ev.track.id)) {
                  targetStream.addTrack(ev.track);
                }
              }
              if (targetStream?.toURL) {
                const url = targetStream.toURL();
                remoteStreamUrlRef.current = url;
                setRemoteStreamUrl(url);
                onReady?.(0);
                onStreamStatus?.('Live P2P stream from host');
              }
            };

            pc.ondatachannel = (ev: any) => {
              const dc = ev.channel;
              dc.binaryType = 'arraybuffer';
              let rxHandle: FileHandle | null = null;
              let rxFile: File | null = null;
              let expectedTotal = msg.fileSize ?? 0;
              let received = 0;
              let lastUi = 0;
              let chain = Promise.resolve();

              const closeHandle = () => {
                if (rxHandle) {
                  try {
                    rxHandle.close();
                  } catch {
                    /* ignore */
                  }
                  rxHandle = null;
                }
              };

              dc.onclose = () => {
                chain = chain.then(closeHandle).catch(() => {});
              };
              dc.onmessage = (msgEv: any) => {
                chain = chain.then(async () => {
                  const ctrl = parseDcControl(msgEv.data);
                  if (ctrl) {
                    if (ctrl.meta) {
                      closeHandle();
                      deleteFileSafe(guestRxFileRef.current);
                      expectedTotal = ctrl.fileSize ?? expectedTotal;
                      received = 0;
                      const ext = extForLocalFile(ctrl.fileName || fileName, ctrl.mimeType || mimeType);
                      rxFile = new File(Paths.cache, `cinevo_rx_${Date.now()}${ext}`);
                      rxFile.create({ intermediates: true, overwrite: true });
                      guestRxFileRef.current = rxFile;
                      rxHandle = rxFile.open(FileMode.WriteOnly);
                      const label = formatTransferStatus(0, expectedTotal, 'Receiving video…');
                      setGuestStatus(label);
                      setRxProgress({ received: 0, total: expectedTotal });
                      onStreamStatus?.(label);
                    } else if (ctrl.done) {
                      closeHandle();
                      if (rxFile) {
                        const nextUri = rxFile.uri;
                        transferredUriRef.current = nextUri;
                        setTransferredUri(nextUri);
                        setRxProgress(null);
                        setGuestStatus('Synced P2P video ready');
                        onStreamStatus?.('Synced P2P playback');
                        await playerRef.current.replaceAsync({ uri: nextUri });
                      }
                    }
                    return;
                  }

                  const bytes = await toUint8Array(msgEv.data);
                  if (!bytes || !rxHandle) return;
                  rxHandle.writeBytes(bytes);
                  received += bytes.byteLength;
                  const now = Date.now();
                  if (now - lastUi > 160 || (expectedTotal > 0 && received >= expectedTotal)) {
                    lastUi = now;
                    const label = formatTransferStatus(received, expectedTotal, 'Receiving video…');
                    setGuestStatus(label);
                    setRxProgress({ received, total: expectedTotal });
                    onStreamStatus?.(label);
                  }
                }).catch(() => {
                  closeHandle();
                });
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
                const c = guestPendingIceRef.current.shift()!;
                await pc.addIceCandidate(new RTCIceCandidate(c));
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
        deleteFileSafe,
        fileName,
        isHost,
        me,
        mimeType,
        onReady,
        onStreamStatus,
        sendOfferToGuest,
        sendSignal,
      ]
    );

    useImperativeHandle(
      ref,
      () => ({
        play: () => {
          if (isHost || transferredUriRef.current) playerRef.current?.play();
        },
        pause: () => {
          if (isHost || transferredUriRef.current) playerRef.current?.pause();
        },
        seekTo: (s) => {
          if ((isHost || transferredUriRef.current) && playerRef.current) {
            playerRef.current.currentTime = s;
          }
        },
        getCurrentTime: () => (isHost || transferredUriRef.current ? playerRef.current?.currentTime ?? 0 : 0),
        getDuration: () => (isHost || transferredUriRef.current ? playerRef.current?.duration ?? 0 : 0),
        isSeekable: () => isHost || !!transferredUriRef.current,
        unMute: () => {
          /* Native handles sound directly */
        },
        handleSignal,
        requestStreamIfGuest: () => {
          if (!isHost && !remoteStreamUrlRef.current && !transferredUriRef.current) {
            sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
          }
        },
      }),
      [handleSignal, isHost, me, sendSignal]
    );

    if (isHost || transferredUri) {
      const showControls = isHost || !!canControl;
      return (
        <View style={[styles.wrap, { width, height }]}>
          <VideoView
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            nativeControls={showControls}
            requiresLinearPlayback={!showControls}
          />
        </View>
      );
    }

    const webrtc = loadWebRtc();
    if (remoteStreamUrl && webrtc?.RTCView) {
      const { RTCView } = webrtc;
      return (
        <View style={[styles.wrap, { width, height }]}>
          <RTCView streamURL={remoteStreamUrl} style={StyleSheet.absoluteFill} objectFit="contain" />
        </View>
      );
    }

    const pct =
      rxProgress && rxProgress.total > 0
        ? Math.min(100, Math.round((rxProgress.received / rxProgress.total) * 100))
        : null;

    return (
      <View style={[styles.wrap, styles.wait, { width, height }]}>
        <Ionicons name="radio-outline" size={26} color={C.amber} />
        <Text style={[T.h3, { marginTop: 10, textAlign: 'center', paddingHorizontal: 16 }]}>{guestStatus}</Text>
        {pct !== null ? (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${pct}%` }]} />
          </View>
        ) : (
          <Text style={[T.small, { marginTop: 4, textAlign: 'center', paddingHorizontal: 20 }]}>
            Direct P2P stream connects automatically once the host is online.
          </Text>
        )}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  wrap: { backgroundColor: '#000', overflow: 'hidden' },
  wait: { alignItems: 'center', justifyContent: 'center' },
  progressTrack: {
    width: 190,
    height: 6,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.14)',
    marginTop: 12,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: C.amber,
  },
});
