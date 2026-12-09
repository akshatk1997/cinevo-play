import React, {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Slider from '@react-native-community/slider';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import YoutubeIframe, { YoutubeIframeRef, PLAYER_STATES } from 'react-native-youtube-iframe';
import { useVideoPlayer, VideoView } from 'expo-video';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { C, R, shadow, glowShadow, T } from '../theme';
import { StackScreenProps } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { RoomChannel } from '../lib/realtime';
import { ChannelStatus, ChatMsg, MediaSource, Participant, WireMsg } from '../lib/types';
import {
  fmtTime,
  inviteUrl,
  makeId,
  parseYouTubeId,
  sourceLabel,
} from '../lib/utils';
import { Avatar, Badge, Btn, FadeInSection, IconButton, PressScale, Segmented } from '../components/ui';
import { Backdrop } from '../components/Backdrop';
import { ReactionsLayer, ReactionBurst } from '../components/ReactionsLayer';
import { ChatPanel } from '../components/ChatPanel';

type Props = StackScreenProps<'Room'>;
type Panel = 'chat' | 'people';

const SYNC_DRIFT = 2.5; // seconds before forcing a re-seek
const HEARTBEAT_MS = 2000;
const PRESENCE_MS = 4000;
const PRUNE_MS = 12000;

const ABS = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

function haptic(): void {
  if (Platform.OS !== 'web') {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
}

export function RoomScreen({ route, navigation }: Props): React.JSX.Element {
  const { code, pin, role: initialRole, source: initialSource } = route.params;
  const isHost = initialRole === 'host';
  const { profile, settings, upsertRecent } = useSettings();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  /* ---------------- identity & refs ---------------- */
  const meRef = useRef(makeId('u'));
  const me = meRef.current;
  const channelRef = useRef<RoomChannel | null>(null);
  const profileRef = useRef(profile);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  /* ---------------- room state ---------------- */
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const rosterRef = useRef<Map<string, Participant>>(new Map());
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [bursts, setBursts] = useState<ReactionBurst[]>([]);
  const [status, setStatus] = useState<ChannelStatus>('connecting');
  const [source, setSource] = useState<MediaSource | null>(initialSource ?? null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [ready, setReady] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [waitingForHost, setWaitingForHost] = useState(!isHost);
  const [panel, setPanel] = useState<Panel>('chat');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [tapDone, setTapDone] = useState(false);

  const playingRef = useRef(playing);
  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  const positionRef = useRef(0);
  const durationRef = useRef(0);
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  }, [source]);
  const gotStateRef = useRef(isHost);
  const lastHostStateRef = useRef<{ playing: boolean; pos: number; ts: number } | null>(null);

  const isYT = source?.type === 'youtube';
  const ytId = isYT && source ? parseYouTubeId(source.src) ?? source.src : null;

  /* ---------------- roster helpers ---------------- */
  const rebuildParticipants = useCallback(() => {
    const now = Date.now();
    rosterRef.current.set(me, {
      id: me,
      name: profileRef.current.name || 'You',
      color: profileRef.current.color,
      isHost,
      last: now,
    });
    const list = [...rosterRef.current.values()].filter((p) => now - p.last < PRUNE_MS);
    list.sort((a, b) => (a.isHost === b.isHost ? a.id.localeCompare(b.id) : a.isHost ? -1 : 1));
    setParticipants(list);
  }, [isHost, me]);

  const pushBurst = useCallback((emoji: string) => {
    setBursts((prev) => [...prev.slice(-14), { id: makeId('r'), emoji }]);
    haptic();
  }, []);

  /* ---------------- media players ---------------- */
  const ytRef = useRef<YoutubeIframeRef | null>(null);

  const initialVideoUri =
    initialSource && initialSource.type !== 'youtube' ? { uri: initialSource.src } : null;
  const player = useVideoPlayer(initialVideoUri, (p) => {
    p.timeUpdateEventInterval = 0.5;
  });
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
    const subs = [
      player.addListener('timeUpdate', (e: { currentTime: number }) => {
        positionRef.current = e.currentTime;
        setPosition(e.currentTime);
        const d = player.duration;
        if (Number.isFinite(d) && d > 0) {
          durationRef.current = d;
          setDuration(d);
        }
      }),
      player.addListener('statusChange', (e: { status: string; error?: unknown }) => {
        if (e.status === 'readyToPlay') {
          setReady(true);
          setVideoError(false);
          const d = player.duration;
          if (Number.isFinite(d) && d > 0) {
            durationRef.current = d;
            setDuration(d);
          }
        } else if (e.status === 'error') {
          setVideoError(true);
          setReady(false);
        }
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [player]);

  // Load (or reload) the video source when the host changes it
  useEffect(() => {
    if (!source || source.type === 'youtube') return;
    let cancelled = false;
    setReady(false);
    setVideoError(false);
    (async () => {
      try {
        await playerRef.current?.replaceAsync({ uri: source.src });
      } catch {
        if (!cancelled) setVideoError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source?.src]);

  /* position polling for YouTube */
  useEffect(() => {
    if (source?.type !== 'youtube') return;
    const iv = setInterval(async () => {
      const ref = ytRef.current;
      if (!ref) return;
      try {
        const t = await ref.getCurrentTime();
        if (typeof t === 'number' && Number.isFinite(t)) {
          positionRef.current = t;
          setPosition(t);
        }
        const d = await ref.getDuration();
        if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
          durationRef.current = d;
          setDuration(d);
        }
      } catch {
        /* iframe not ready */
      }
    }, 500);
    return () => clearInterval(iv);
  }, [source?.type, ytId]);

  const getPos = useCallback(async (): Promise<number> => {
    if (isYT) {
      try {
        const t = await ytRef.current?.getCurrentTime();
        if (typeof t === 'number' && Number.isFinite(t)) return t;
      } catch {
        /* fall through */
      }
      return positionRef.current;
    }
    return playerRef.current?.currentTime ?? positionRef.current;
  }, [isYT]);

  /* ---------------- channel ---------------- */
  if (!channelRef.current) channelRef.current = new RoomChannel();
  const channel = channelRef.current;

  const publishState = useCallback(async () => {
    const src = sourceRef.current;
    if (!src) return;
    const pos = await getPos();
    channel.publish({ t: 'state', from: me, playing: playingRef.current, pos, ts: Date.now(), src });
  }, [channel, getPos, me]);

  const hostConflict = useCallback(() => {
    Alert.alert('Another host detected', 'Someone is already hosting this room.', [
      { text: 'Leave', onPress: () => navigation.goBack() },
    ]);
  }, [navigation]);

  const leave = useCallback(
    (skipConfirm = false) => {
      const doLeave = () => {
        if (isHost) channel.publish({ t: 'bye', from: me });
        setTimeout(() => navigation.goBack(), 220);
      };
      if (skipConfirm) return doLeave();
      Alert.alert('Leave room?', isHost ? 'This ends the party for everyone.' : 'You can rejoin with the same code.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: doLeave },
      ]);
    },
    [channel, isHost, me, navigation]
  );

  /* guest-side sync application */
  const applyGuestState = useCallback(
    (msgPlaying: boolean, pos: number, ts: number, src: MediaSource | null, hard: boolean) => {
      lastHostStateRef.current = { playing: msgPlaying, pos, ts };
      if (src && src.src !== sourceRef.current?.src) {
        setSource(src);
        setReady(false);
      }
      setWaitingForHost(false);
      const target = msgPlaying ? pos + Math.max(0, (Date.now() - ts) / 1000) : pos;
      setPlaying(msgPlaying);
      if (src?.type === 'youtube') {
        const ref = ytRef.current;
        if (ref) {
          if (hard) ref.seekTo(target, true);
          else {
            void ref.getCurrentTime().then((cur) => {
              if (Math.abs(cur - target) > SYNC_DRIFT) ref.seekTo(target, true);
            }).catch(() => {});
          }
        }
      } else {
        const p = playerRef.current;
        if (p) {
          if (hard || Math.abs(p.currentTime - target) > SYNC_DRIFT) p.currentTime = target;
          if (msgPlaying && !p.playing) p.play();
          if (!msgPlaying && p.playing) p.pause();
        }
      }
    },
    []
  );

  const handleMessage = useCallback(
    (m: WireMsg) => {
      switch (m.t) {
        case 'presence': {
          if (m.isHost && isHost) {
            hostConflict();
            return;
          }
          rosterRef.current.set(m.from, {
            id: m.from,
            name: m.name,
            color: m.color,
            isHost: m.isHost,
            last: Date.now(),
          });
          rebuildParticipants();
          break;
        }
        case 'hello': {
          if (isHost) void publishState();
          break;
        }
        case 'state': {
          if (isHost) return;
          gotStateRef.current = true;
          applyGuestState(m.playing, m.pos, m.ts, m.src, false);
          break;
        }
        case 'action': {
          if (isHost) return;
          gotStateRef.current = true;
          setWaitingForHost(false);
          if (m.kind === 'seek') {
            lastHostStateRef.current = { playing: playingRef.current, pos: m.pos, ts: Date.now() };
            positionRef.current = m.pos;
            setPosition(m.pos);
            if (sourceRef.current?.type === 'youtube') {
              ytRef.current?.seekTo(m.pos, true);
            } else if (playerRef.current) {
              playerRef.current.currentTime = m.pos;
            }
            break;
          }
          const play = m.kind === 'play';
          applyGuestState(play, m.pos, Date.now(), null, m.kind === 'pause');
          break;
        }
        case 'chat': {
          setMessages((prev) => [
            ...prev.slice(-149),
            { id: m.id, from: m.from, name: m.name, color: m.color, text: m.text, at: m.at },
          ]);
          break;
        }
        case 'react': {
          pushBurst(m.emoji);
          break;
        }
        case 'bye': {
          if (!isHost) {
            Alert.alert('Watch party ended', 'The host closed the room.', [
              { text: 'OK', onPress: () => navigation.goBack() },
            ]);
          }
          break;
        }
      }
    },
    [applyGuestState, hostConflict, isHost, me, navigation, publishState, pushBurst, rebuildParticipants]
  );

  useEffect(() => {
    channel.connect({
      broker: settings.broker,
      code,
      me,
      pin,
      handlers: {
        onMessage: handleMessage,
        onStatus: setStatus,
      },
    });
    return () => {
      channel.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, pin, settings.broker]);

  // handlers can change identity (closures) — keep the live one in a ref
  const handlersRef = useRef({ handleMessage });
  useEffect(() => {
    handlersRef.current.handleMessage = handleMessage;
  });
  // re-wire once after mount so the latest closure is always called
  useEffect(() => {
    const live = channel as unknown as {
      handlers: { onMessage: (m: WireMsg) => void; onStatus: (s: ChannelStatus) => void } | null;
    };
    live.handlers = {
      onMessage: (m) => handlersRef.current.handleMessage(m),
      onStatus: setStatus,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* presence + hello */
  useEffect(() => {
    rebuildParticipants();
    const presence = setInterval(() => {
      channel.publish({
        t: 'presence',
        from: me,
        name: profileRef.current.name || 'You',
        color: profileRef.current.color,
        isHost,
      });
      if (!isHost && !gotStateRef.current) {
        channel.publish({ t: 'hello', from: me, name: profileRef.current.name || 'You', color: profileRef.current.color });
      }
    }, PRESENCE_MS);
    channel.publish({
      t: 'presence',
      from: me,
      name: profileRef.current.name || 'You',
      color: profileRef.current.color,
      isHost,
    });
    if (!isHost) {
      channel.publish({ t: 'hello', from: me, name: profileRef.current.name || 'You', color: profileRef.current.color });
    }
    const prune = setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [id, p] of rosterRef.current.entries()) {
        if (id !== me && now - p.last > PRUNE_MS) {
          rosterRef.current.delete(id);
          changed = true;
        }
      }
      if (changed) rebuildParticipants();
    }, 3000);
    return () => {
      clearInterval(presence);
      clearInterval(prune);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  /* host heartbeat */
  useEffect(() => {
    if (!isHost || !source) return;
    const iv = setInterval(() => {
      void publishState();
    }, HEARTBEAT_MS);
    return () => clearInterval(iv);
  }, [isHost, source, publishState]);

  /* save room to recents */
  useEffect(() => {
    upsertRecent({
      code,
      pin,
      title: initialSource?.title ?? `Room ${code}`,
      role: isHost ? 'host' : 'guest',
      sourceType: initialSource?.type ?? null,
      source: initialSource,
      at: Date.now(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  /* ---------------- host controls ---------------- */
  const hostToggle = useCallback(async () => {
    if (!isHost || !source) return;
    const pos = await getPos();
    const next = !playingRef.current;
    playingRef.current = next;
    setPlaying(next);
    haptic();
    if (source.type !== 'youtube') {
      const p = playerRef.current;
      if (p) next ? p.play() : p.pause();
    }
    channel.publish({ t: 'action', from: me, kind: next ? 'play' : 'pause', pos });
  }, [channel, getPos, isHost, me, source]);

  const hostSeek = useCallback(
    (v: number) => {
      if (!isHost || !source) return;
      const clamped = Math.max(0, Math.min(v, durationRef.current || v));
      if (source.type === 'youtube') {
        ytRef.current?.seekTo(clamped, true);
      } else if (playerRef.current) {
        playerRef.current.currentTime = clamped;
      }
      positionRef.current = clamped;
      setPosition(clamped);
      haptic();
      channel.publish({ t: 'action', from: me, kind: 'seek', pos: clamped });
    },
    [channel, isHost, me, source]
  );

  const skip = useCallback(
    (delta: number) => {
      if (!isHost || !source) return;
      void hostSeek(Math.max(0, positionRef.current + delta));
    },
    [hostSeek, isHost, source]
  );

  const sendChat = useCallback(
    (text: string) => {
      const msg: ChatMsg = {
        id: makeId('c'),
        from: me,
        name: profileRef.current.name || 'You',
        color: profileRef.current.color,
        text,
        at: Date.now(),
      };
      setMessages((prev) => [...prev.slice(-149), msg]);
      channel.publish({ t: 'chat', from: me, id: msg.id, name: msg.name, color: msg.color, text, at: msg.at });
    },
    [channel, me]
  );

  const sendReact = useCallback(
    (emoji: string) => {
      pushBurst(emoji);
      channel.publish({ t: 'react', from: me, emoji });
    },
    [channel, me, pushBurst]
  );

  const resync = useCallback(() => {
    const st = lastHostStateRef.current;
    if (!st) return;
    applyGuestState(st.playing, st.pos, st.ts, null, true);
    haptic();
  }, [applyGuestState]);

  const copy = useCallback(async (text: string, tag: string) => {
    try {
      await Clipboard.setStringAsync(text);
      setCopied(tag);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      /* clipboard unavailable */
    }
  }, []);

  /* ---------------- live dot pulse ---------------- */
  const pulse = useSharedValue(1);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(0.35, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [pulse]);
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  /* ---------------- derived UI ---------------- */
  const playerW = width - 32;
  const playerH = Math.min(Math.round((playerW * 9) / 16), 250);
  const hostOnline = participants.some((p) => p.isHost && p.id !== me);
  const myParticipant = participants.find((p) => p.id === me);
  const showWaiting = !isHost && (!source || waitingForHost);
  const showTapHint = Platform.OS === 'web' && !isHost && playing && !tapDone && !!source;
  const sliderMax = duration > 0 ? duration : Math.max(position, 1);

  const inviteLink = inviteUrl(code, pin);

  /* ---------------- render ---------------- */
  return (
    <View style={styles.root}>
      <Backdrop glow={false} />

      {/* header */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <IconButton icon="chevron-back" onPress={() => leave()} />
        <PressScale onPress={() => void copy(code, 'code')}>
          <View style={styles.codeHeaderPill}>
            <View style={[styles.liveDot, { backgroundColor: status === 'online' ? C.green : C.red }]} />
            <Text style={styles.codeHeaderText}>{code}</Text>
            <Ionicons name="copy-outline" size={13} color={C.amber} style={{ marginLeft: 4 }} />
          </View>
        </PressScale>
        <IconButton icon="people-outline" badge={participants.length} onPress={() => setInviteOpen(true)} />
      </View>

      {status !== 'online' ? (
        <View style={styles.connBar}>
          <Ionicons name="pulse-outline" size={12} color={C.amber} />
          <Text style={styles.connText}>Reconnecting to the room…</Text>
        </View>
      ) : null}

      <View style={styles.body}>
        {/* player */}
        <FadeInSection delay={30}>
        <View style={[styles.playerCard, { height: playerH + 0, width: playerW }, shadow()]}>
          {isYT && ytId ? (
            <YoutubeIframe
              ref={ytRef}
              height={playerH}
              width={playerW}
              videoId={ytId}
              play={playing}
              onChangeState={(s: PLAYER_STATES) => {
                if (s === PLAYER_STATES.PLAYING) {
                  setReady(true);
                  if (isHost && !playingRef.current) {
                    playingRef.current = true;
                    setPlaying(true);
                    void publishState();
                  }
                } else if (s === PLAYER_STATES.PAUSED) {
                  setReady(true);
                  if (isHost && playingRef.current) {
                    playingRef.current = false;
                    setPlaying(false);
                    void publishState();
                  }
                } else if (s === PLAYER_STATES.ENDED) {
                  if (isHost) {
                    playingRef.current = false;
                    setPlaying(false);
                  }
                }
              }}
              onReady={() => {
                setReady(true);
                if (!isHost) {
                  const st = lastHostStateRef.current;
                  if (st) applyGuestState(st.playing, st.pos, st.ts, null, true);
                }
              }}
              initialPlayerParams={{
                preventFullScreen: true,
                rel: false,
                iv_load_policy: 3,
                color: 'white',
              }}
              webViewProps={{
                allowsInlineMediaPlayback: true,
                mediaPlaybackRequiresUserAction: Platform.OS === 'web' ? false : true,
                javaScriptEnabled: true,
                domStorageEnabled: true,
                originWhitelist: ['*'],
              }}
            />
          ) : source && source.type !== 'youtube' ? (
            <VideoView
              player={player}
              style={styles.playerFill}
              contentFit="contain"
              nativeControls={false}
              requiresLinearPlayback={!isHost}
            />
          ) : (
            <View style={styles.waitingBox}>
              {waitingForHost && !isHost ? (
                <>
                  <View style={styles.waitingIcon}>
                    <Ionicons name="hourglass-outline" size={24} color={C.amber} />
                  </View>
                  <Text style={[T.h3, { marginTop: 12 }]}>Waiting for the host…</Text>
                  <Text style={[T.small, { marginTop: 6, textAlign: 'center' }]}>
                    {hostOnline
                      ? 'The host is picking what to watch.'
                      : 'You are the first here. The host should join with the same code.'}
                  </Text>
                </>
              ) : (
                <>
                  <View style={styles.waitingIcon}>
                    <Ionicons name="film-outline" size={24} color={C.amber} />
                  </View>
                  <Text style={[T.h3, { marginTop: 12 }]}>Pick something to watch</Text>
                  <Text style={[T.small, { marginTop: 6, textAlign: 'center' }]}>
                    Leave and start a room with a YouTube or Drive link.
                  </Text>
                </>
              )}
            </View>
          )}

          <ReactionsLayer bursts={bursts} onDone={(id) => setBursts((prev) => prev.filter((b) => b.id !== id))} />

          {/* overlays */}
          {source ? (
            <View style={styles.titleChip} pointerEvents="none">
              <Ionicons
                name={source.type === 'youtube' ? 'logo-youtube' : source.type === 'drive' ? 'cloud-outline' : 'play-outline'}
                size={11}
                color={C.amber}
              />
              <Text style={styles.titleChipText} numberOfLines={1}>
                {source.title || sourceLabel(source)}
              </Text>
            </View>
          ) : null}

          <View style={styles.liveBadge} pointerEvents="none">
            <Animated.View style={[styles.liveDotSmall, pulseStyle]} />
            <Text style={styles.liveBadgeText}>{isHost ? 'YOU HOST' : 'LIVE'}</Text>
          </View>

          {!ready && source && !videoError ? (
            <View style={styles.buffering} pointerEvents="none">
              <View style={styles.bufferingBox}>
                <Ionicons name="sync-outline" size={22} color={C.amber} />
                <Text style={styles.bufferingText}>Buffering…</Text>
              </View>
            </View>
          ) : null}

          {videoError ? (
            <View style={styles.buffering}>
              <View style={[styles.bufferingBox, { paddingHorizontal: 16 }]}>
                <Ionicons name="warning-outline" size={20} color={C.red} />
                <Text style={[styles.bufferingText, { color: C.red }]}>
                  Couldn't load this video{source?.type === 'drive' ? ' — is the Drive file public?' : ''}
                </Text>
              </View>
            </View>
          ) : null}

          {showTapHint ? (
            <Pressable
              style={styles.tapHint}
              onPress={() => {
                setTapDone(true);
                if (!isYT) playerRef.current?.play();
              }}
            >
              <Ionicons name="volume-medium-outline" size={15} color="#1D1406" />
              <Text style={styles.tapHintText}>{isYT ? 'Tap the video to enable sound' : 'Tap to enable sound'}</Text>
            </Pressable>
          ) : null}
        </View>
        </FadeInSection>

        {/* controls */}
        <FadeInSection delay={90}>
        <View style={[styles.controls, shadow(0.3)]}>
          <View style={styles.controlRow}>
            <IconButton icon="play-back" onPress={() => skip(-10)} disabled={!isHost || !source} />
            <PressScale onPress={() => (isHost ? void hostToggle() : resync())}>
              <LinearGradient
                colors={[C.amberLight, C.amberDeep]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.playBtn, glowShadow()]}
              >
                <Ionicons
                  name={playing ? 'pause' : 'play'}
                  size={27}
                  color="#1D1406"
                  style={{ marginLeft: playing ? 0 : 3 }}
                />
              </LinearGradient>
            </PressScale>
            <IconButton icon="play-forward" onPress={() => skip(10)} disabled={!isHost || !source} />
          </View>
          <View style={styles.sliderRow} pointerEvents={isHost ? 'auto' : 'none'}>
            <Text style={styles.timeText}>{fmtTime(position)}</Text>
            <Slider
              style={styles.slider}
              minimumValue={0}
              maximumValue={sliderMax}
              value={Math.min(position, sliderMax)}
              minimumTrackTintColor={C.amber}
              maximumTrackTintColor="rgba(255,255,255,0.18)"
              thumbTintColor={C.amber}
              onSlidingComplete={(v) => hostSeek(v)}
            />
            <Text style={styles.timeText}>{fmtTime(duration)}</Text>
          </View>
          <View style={styles.controlCaption}>
            <Ionicons name={isHost ? 'game-controller-outline' : 'lock-closed-outline'} size={12} color={C.faint} />
            <Text style={styles.controlCaptionText}>
              {isHost ? 'You control playback for everyone' : 'Host controls playback · tap play to re-sync'}
            </Text>
          </View>
        </View>
        </FadeInSection>

        {/* bottom panel */}
        <FadeInSection delay={150} style={{ flex: 1 }}>
        <View style={styles.bottomPanel}>
          <Segmented
            value={panel}
            onChange={setPanel}
            options={[
              { key: 'chat', label: `Chat${messages.length ? ` · ${messages.length}` : ''}` },
              { key: 'people', label: `People · ${participants.length}` },
            ]}
          />
          <View style={styles.panelBody}>
            {panel === 'chat' ? (
              <ChatPanel messages={messages} onSend={sendChat} onReact={sendReact} />
            ) : (
              <PeopleList
                participants={participants}
                me={me}
                hostOnline={hostOnline || isHost}
                onInvite={() => setInviteOpen(true)}
              />
            )}
          </View>
        </View>
        </FadeInSection>
      </View>

      {/* invite modal */}
      <Modal visible={inviteOpen} transparent animationType="slide" onRequestClose={() => setInviteOpen(false)}>
        <Pressable style={styles.modalScrim} onPress={() => setInviteOpen(false)}>
          <Pressable style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={T.h2}>Invite friends</Text>
            <Text style={[T.small, { marginTop: 4 }]}>
              Anyone with this code can join — no sign-in needed.
            </Text>
            <View style={[styles.inviteCodeCard, shadow()]}>
              <Text style={styles.inviteCode}>{code}</Text>
              {pin ? (
                <Text style={styles.invitePin}>
                  PIN · {pin}
                </Text>
              ) : null}
            </View>
            <View style={{ gap: 10, marginTop: 14 }}>
              <Btn label="Copy room code" icon="copy-outline" onPress={() => void copy(code, 'code')} variant="soft" />
              <Btn label="Copy invite link" icon="link-outline" onPress={() => void copy(inviteLink, 'link')} variant="soft" />
              <Btn label={copied === 'link' ? 'Invite link copied' : copied === 'code' ? 'Code copied' : 'Done'} icon={copied ? 'checkmark' : 'close'} variant="ghost" onPress={() => setInviteOpen(false)} />
            </View>
            {copied ? <Badge text={copied === 'code' ? 'Room code copied' : 'Invite link copied'} tone="green" /> : null}
            <View style={{ marginTop: 16 }}>
              <Text style={T.tiny}>IN THE ROOM RIGHT NOW</Text>
              <View style={{ marginTop: 10, gap: 10 }}>
                {participants.map((p) => (
                  <View key={p.id} style={styles.personRow}>
                    <Avatar name={p.name} color={p.color} size={32} />
                    <Text style={styles.personName} numberOfLines={1}>
                      {p.name}
                      {p.id === me ? '  (you)' : ''}
                    </Text>
                    {p.isHost ? <Ionicons name="star" size={14} color={C.amber} /> : null}
                  </View>
                ))}
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/* ---------------- people list ---------------- */
function PeopleList({
  participants,
  me,
  hostOnline,
  onInvite,
}: {
  participants: Participant[];
  me: string;
  hostOnline: boolean;
  onInvite: () => void;
}): React.JSX.Element {
  return (
    <View style={styles.peopleFlex}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, paddingHorizontal: 4 }}>
        <View style={[styles.liveDot, { backgroundColor: hostOnline ? C.green : C.red }]} />
        <Text style={T.small}>
          {hostOnline ? 'Room is live' : 'Waiting for the host to appear'} · {participants.length} watching
        </Text>
      </View>
      {participants.map((p) => (
        <View key={p.id} style={styles.personCard}>
          <Avatar name={p.name} color={p.color} size={36} ring={p.isHost} />
          <View style={{ flex: 1 }}>
            <Text style={[T.h3, { fontSize: 14.5 }]} numberOfLines={1}>
              {p.name}
            </Text>
            <Text style={T.tiny}>
              {p.isHost ? 'HOST' : 'GUEST'}
              {p.id === me ? ' · YOU' : ''}
            </Text>
          </View>
          {p.isHost ? <Ionicons name="star" size={15} color={C.amber} /> : null}
        </View>
      ))}
      <View style={{ marginTop: 12 }}>
        <Btn label="Invite friends" icon="person-add-outline" variant="soft" onPress={onInvite} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  codeHeaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.28)',
    borderRadius: R.pill,
    paddingHorizontal: 18,
    height: 44,
    gap: 9,
  },
  codeHeaderText: { color: C.text, fontWeight: '800', fontSize: 15.5, letterSpacing: 4 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  liveDotSmall: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.green },
  connBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,180,55,0.1)',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(255,180,55,0.25)',
    paddingVertical: 5,
  },
  connText: { color: C.amber, fontSize: 11, fontWeight: '700' },
  body: { flex: 1, paddingHorizontal: 16, paddingTop: 12, gap: 12 },
  playerCard: {
    borderRadius: R.xl,
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    overflow: 'hidden',
    alignSelf: 'center',
  },
  playerFill: { ...ABS, backgroundColor: '#000' },
  waitingBox: {
    ...ABS,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  waitingIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleChip: {
    position: 'absolute',
    top: 10,
    left: 10,
    maxWidth: '65%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: R.pill,
    paddingHorizontal: 10,
    height: 26,
  },
  titleChipText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  liveBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: R.pill,
    paddingHorizontal: 10,
    height: 26,
  },
  liveBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  buffering: {
    ...ABS,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  bufferingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: R.pill,
    paddingHorizontal: 14,
    height: 40,
  },
  bufferingText: { color: C.text, fontSize: 12.5, fontWeight: '700' },
  tapHint: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: C.amber,
    borderRadius: R.pill,
    paddingHorizontal: 15,
    height: 36,
  },
  tapHintText: { color: '#1D1406', fontSize: 12.5, fontWeight: '800' },
  controls: {
    backgroundColor: '#0A0A11',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: R.l,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 26,
  },
  playBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    gap: 10,
  },
  slider: { flex: 1, height: 34 },
  timeText: { color: C.text, fontSize: 11.5, fontWeight: '800', width: 46, textAlign: 'center' },
  controlCaption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 2,
  },
  controlCaptionText: { color: C.faint, fontSize: 11, fontWeight: '600' },
  bottomPanel: { flex: 1, gap: 10, paddingBottom: 8 },
  panelBody: { flex: 1 },
  peopleFlex: { flex: 1 },
  personCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: R.m,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
  },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  personName: { color: C.text, fontSize: 14, fontWeight: '600', flex: 1 },
  modalScrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: C.bg2,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    borderWidth: 1,
    borderColor: C.borderStrong,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 34,
    gap: 8,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: C.borderStrong,
    marginBottom: 10,
  },
  inviteCodeCard: {
    alignSelf: 'center',
    alignItems: 'center',
    marginTop: 12,
    backgroundColor: 'rgba(167,139,250,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.38)',
    borderRadius: R.xl,
    paddingHorizontal: 32,
    paddingVertical: 20,
  },
  inviteCode: { color: C.text, fontSize: 38, fontWeight: '800', letterSpacing: 10 },
  invitePin: { color: C.violet, fontWeight: '800', fontSize: 12, letterSpacing: 3, marginTop: 6 },
});
