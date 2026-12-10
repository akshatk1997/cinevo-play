import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { C, T } from '../theme';
import { ICE_SERVERS } from '../lib/voice.types';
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

export const LocalVideoPlayer = forwardRef<LocalVideoPlayerRef, LocalVideoPlayerProps>(
  function LocalVideoPlayer(
    {
      uri,
      width,
      height,
      isHost,
      me,
      dataSaver,
      sendSignal,
      onReady,
      onTimeUpdate,
      onPlayingChange,
      onError,
      onStreamStatus,
    },
    ref
  ) {
    const [remoteStreamUrl, setRemoteStreamUrl] = useState<string | null>(null);
    const pcRef = useRef<any>(null);
    const remoteDescSetRef = useRef(false);
    const pendingIceRef = useRef<RtcIceCandidateInit[]>([]);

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
      if (!isHost) return;
      onStreamStatus?.('Playing locally from your device');
      const subs = [
        player.addListener('timeUpdate', (e: { currentTime: number }) => {
          onTimeUpdate?.(e.currentTime, player.duration || 0);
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
    }, [isHost, onError, onPlayingChange, onReady, onStreamStatus, onTimeUpdate, player]);

    const closeGuestPc = useCallback(() => {
      if (pcRef.current) {
        try {
          pcRef.current.close();
        } catch {
          /* ignore */
        }
        pcRef.current = null;
      }
      remoteDescSetRef.current = false;
      pendingIceRef.current = [];
    }, []);

    useEffect(() => {
      if (isHost) return;
      sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
      const timer = setInterval(() => {
        if (!remoteStreamUrl) {
          sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
        }
      }, 3000);
      return () => clearInterval(timer);
    }, [isHost, me, remoteStreamUrl, sendSignal]);

    useEffect(() => {
      return () => closeGuestPc();
    }, [closeGuestPc]);

    const handleSignal = useCallback(
      (msg: WireMsg) => {
        if (msg.t !== 'local-rtc') return;
        if (isHost) {
          if (msg.kind === 'need') {
            onStreamStatus?.('Playing locally · Note: live WebRTC video stream requires Web host');
          }
          return;
        }
        if (msg.to && msg.to !== me) return;

        const webrtc = loadWebRtc();
        if (!webrtc) return;
        const { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate } = webrtc;

        if (msg.kind === 'ready') {
          sendSignal({ t: 'local-rtc', from: me, to: msg.from, kind: 'need' });
          onStreamStatus?.('Connecting to host stream…');
          return;
        }

        if (msg.kind === 'bye') {
          closeGuestPc();
          setRemoteStreamUrl(null);
          return;
        }

        if (msg.kind === 'offer' && msg.sdp) {
          closeGuestPc();
          const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
          pcRef.current = pc;

          pc.onicecandidate = (ev: any) => {
            if (!ev?.candidate) return;
            sendSignal({
              t: 'local-rtc',
              from: me,
              to: msg.from,
              kind: 'ice',
              candidate: {
                candidate: ev.candidate.candidate,
                sdpMid: ev.candidate.sdpMid ?? null,
                sdpMLineIndex: ev.candidate.sdpMLineIndex ?? null,
              },
            });
          };

          pc.ontrack = (ev: any) => {
            const stream = ev?.streams?.[0];
            if (stream?.toURL) {
              setRemoteStreamUrl(stream.toURL());
              onReady?.(0);
              onStreamStatus?.('Live P2P stream from host');
            }
          };

          void (async () => {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: msg.sdp }));
              remoteDescSetRef.current = true;
              while (pendingIceRef.current.length > 0) {
                const c = pendingIceRef.current.shift()!;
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

        if (msg.kind === 'ice' && msg.candidate && pcRef.current) {
          if (!remoteDescSetRef.current) {
            pendingIceRef.current.push(msg.candidate);
            return;
          }
          void pcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        }
      },
      [closeGuestPc, isHost, me, onReady, onStreamStatus, sendSignal]
    );

    useImperativeHandle(
      ref,
      () => ({
        play: () => {
          if (isHost) playerRef.current?.play();
        },
        pause: () => {
          if (isHost) playerRef.current?.pause();
        },
        seekTo: (s) => {
          if (isHost && playerRef.current) playerRef.current.currentTime = s;
        },
        getCurrentTime: () => (isHost ? playerRef.current?.currentTime ?? 0 : 0),
        getDuration: () => (isHost ? playerRef.current?.duration ?? 0 : 0),
        unMute: () => {
          /* Native handles sound directly */
        },
        handleSignal,
        requestStreamIfGuest: () => {
          if (!isHost) {
            sendSignal({ t: 'local-rtc', from: me, kind: 'need' });
          }
        },
      }),
      [handleSignal, isHost, me, sendSignal]
    );

    if (isHost) {
      return (
        <View style={[styles.wrap, { width, height }]}>
          <VideoView
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            nativeControls={isHost}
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

    return (
      <View style={[styles.wrap, styles.wait, { width, height }]}>
        <Ionicons name="phone-portrait-outline" size={26} color={C.amber} />
        <Text style={[T.h3, { marginTop: 10, textAlign: 'center' }]}>Host is playing a local file</Text>
        <Text style={[T.small, { marginTop: 4, textAlign: 'center', paddingHorizontal: 20 }]}>
          Waiting for host&apos;s P2P video stream… (Available when host streams from Web)
        </Text>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  wrap: { backgroundColor: '#000', overflow: 'hidden' },
  wait: { alignItems: 'center', justifyContent: 'center' },
});
