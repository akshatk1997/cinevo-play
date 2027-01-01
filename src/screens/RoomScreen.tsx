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
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Slider from '@react-native-community/slider';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import { useVideoPlayer, VideoView } from 'expo-video';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import * as ScreenOrientation from 'expo-screen-orientation';
import { C, R, shadow, glowShadow, T } from '../theme';
import { StackScreenProps } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { RoomChannel } from '../lib/realtime';
import { createVoiceController } from '../lib/voice';
import { VoiceController, VoiceStateSnapshot } from '../lib/voice.types';
import { ChannelStatus, ChatMsg, MediaSource, Participant, VoicePeerState, WireMsg } from '../lib/types';
import {
  driveDirectUrl,
  fmtTime,
  inviteUrl,
  makeId,
  parseDriveFileId,
  parseYouTubeId,
  sourceLabel,
} from '../lib/utils';
import {
  pickDriveStreamForQuality,
  resolvePlayableDriveUrl,
  ResolvedDriveMedia,
} from '../lib/drive';
import { ensureAccessToken, fetchDriveFileMeta } from '../lib/google';
import { Avatar, Badge, Btn, FadeInSection, IconButton, PressScale, Segmented } from '../components/ui';
import { Backdrop } from '../components/Backdrop';
import { ReactionsLayer, ReactionBurst } from '../components/ReactionsLayer';
import { ChatPanel, QUICK_REACTIONS } from '../components/ChatPanel';
import { YouTubePlayer, YouTubePlayerRef, YTState } from '../components/YouTubePlayer';
import { DriveEmbedPlayer } from '../components/DriveEmbedPlayer';
import { DriveEmbedPlayerRef } from '../components/DriveEmbedPlayer.types';
import { LocalVideoPlayer } from '../components/LocalVideoPlayer';
import { LocalVideoPlayerRef } from '../components/LocalVideoPlayer.types';
import { CamBubbleView } from '../components/CamBubbleView';

type Props = StackScreenProps<'Room'>;
type Panel = 'chat' | 'people';

const SYNC_DRIFT = 1.8; // seconds before forcing a periodic re-seek
const HEARTBEAT_MS = 2000;
const PRESENCE_MS = 4000;
const PRUNE_MS = 12000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(fallback);
      }
    );
  });
}

const ABS = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

function haptic(): void {
  if (Platform.OS !== 'web') {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
}

export function RoomScreen({ route, navigation }: Props): React.JSX.Element {
  const { code, pin, role: initialRole, source: initialSource } = route.params;
  const isHost = initialRole === 'host';
  const { profile, settings, setSettings, drive, upsertRecent, removeRecent } = useSettings();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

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
  const [autoplayMuted, setAutoplayMuted] = useState(false);
  const [driveMode, setDriveMode] = useState<'direct' | 'embed'>('direct');
  const driveModeRef = useRef<'direct' | 'embed'>('direct');
  driveModeRef.current = driveMode;
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeTab, setChangeTab] = useState<'youtube' | 'drive' | 'local'>('youtube');
  const [changeUrl, setChangeUrl] = useState('');
  const [changeError, setChangeError] = useState<string | null>(null);
  const [changeYtQuery, setChangeYtQuery] = useState('');
  const [changeYtResults, setChangeYtResults] = useState<Array<{ id: string; title: string; uploader: string }>>([]);
  const [changeYtSearching, setChangeYtSearching] = useState(false);

  const searchChangeYouTube = useCallback(async (q: string) => {
    const query = q.trim();
    if (!query) return;
    setChangeYtSearching(true);
    setChangeError(null);
    const endpoints = [
      `https://pipedapi.kavin.rocks/search?q=${encodeURIComponent(query)}&filter=videos`,
      `https://api.piped.private.coffee/search?q=${encodeURIComponent(query)}&filter=videos`,
    ];
    for (const url of endpoints) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const data = (await res.json()) as { items?: Array<{ url?: string; title?: string; uploaderName?: string }> };
        const list = (data.items ?? [])
          .map((item) => {
            const match = item.url?.match(/v=([a-zA-Z0-9_-]{11})/);
            if (!match) return null;
            return { id: match[1], title: item.title || 'YouTube Video', uploader: item.uploaderName || 'YouTube' };
          })
          .filter((x): x is { id: string; title: string; uploader: string } => x !== null)
          .slice(0, 6);
        setChangeYtResults(list);
        setChangeYtSearching(false);
        return;
      } catch {
        /* try next */
      }
    }
    setChangeYtSearching(false);
    setChangeError('Search unavailable — paste a YouTube link above.');
  }, []);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [videoQuality, setVideoQuality] = useState<'auto' | 'hd1080' | 'hd720' | 'large' | 'medium' | 'small'>('auto');
  const [qualityOpen, setQualityOpen] = useState(false);
  const [friendsExpanded, setFriendsExpanded] = useState(true);
  const [expandedCamId, setExpandedCamId] = useState<string | null>(null);
  const [viewerControls, setViewerControls] = useState(false);
  const playerDomRef = useRef<any>(null);
  const [localStatus, setLocalStatus] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceStateSnapshot>({
    joined: false,
    joining: false,
    muted: false,
    deafened: false,
    localSpeaking: false,
    camOn: false,
    camBusy: false,
    facing: 'user',
    localStreamUrl: null,
    localWebStream: null,
    error: null,
    peers: {},
  });

  const tapDoneRef = useRef(tapDone);
  useEffect(() => {
    tapDoneRef.current = tapDone;
  }, [tapDone]);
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
  const ytActualStateRef = useRef<YTState>('unstarted');
  const lastHostCmdAtRef = useRef(0);
  const lastRemoteSyncAtRef = useRef(0);
  const lastActionTsRef = useRef(0);
  const lastSeekAtRef = useRef(0);
  const readyRef = useRef(false);
  const playerStatusRef = useRef<string>('idle');
  const clockOffsetRef = useRef(0);
  const driveResolvedRef = useRef<ResolvedDriveMedia | null>(null);
  const driveActiveUriRef = useRef<string | null>(null);
  const driveTriedUrisRef = useRef<Set<string>>(new Set());
  const driveWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingQualitySeekRef = useRef<{ pos: number; playing: boolean } | null>(null);
  const [driveStatus, setDriveStatus] = useState<string | null>(null);

  const isYT = source?.type === 'youtube';
  const ytId = isYT && source ? parseYouTubeId(source.src) ?? source.src : null;
  const isDrive = source?.type === 'drive';
  const driveId = isDrive && source ? source.driveId ?? parseDriveFileId(source.src) : null;
  const isLocal = source?.type === 'local';

  /* ---------------- media players ---------------- */
  const ytRef = useRef<YouTubePlayerRef | null>(null);
  const localRef = useRef<LocalVideoPlayerRef | null>(null);
  const driveEmbedRef = useRef<DriveEmbedPlayerRef | null>(null);
  const voiceRef = useRef<VoiceController | null>(null);

  const clearDriveWatchdog = useCallback(() => {
    if (driveWatchdogRef.current) {
      clearTimeout(driveWatchdogRef.current);
      driveWatchdogRef.current = null;
    }
  }, []);

  const armDriveWatchdog = useCallback((ms = 14000) => {
    clearDriveWatchdog();
    driveWatchdogRef.current = setTimeout(() => {
      if (!readyRef.current && driveModeRef.current === 'direct' && sourceRef.current?.type === 'drive') {
        try {
          playerRef.current?.pause();
        } catch {
          /* ignore */
        }
        setDriveMode('embed');
      }
    }, ms);
  }, [clearDriveWatchdog]);

  const markRemoteSync = useCallback(() => {
    const now = Date.now();
    lastRemoteSyncAtRef.current = now;
    lastHostCmdAtRef.current = now;
    lastSeekAtRef.current = now;
  }, []);

  const computeCompensatedTarget = useCallback((msgPlaying: boolean, pos: number, ts: number): number => {
    if (!msgPlaying) return Math.max(0, pos);
    const elapsed = (Date.now() + clockOffsetRef.current - ts) / 1000;
    return Math.max(0, pos + Math.max(0, Math.min(elapsed, 5)));
  }, []);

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
    voiceRef.current?.syncParticipants(list.map((p) => p.id));
  }, [isHost, me]);

  const pushBurst = useCallback((emoji: string) => {
    setBursts((prev) => [...prev.slice(-14), { id: makeId('r'), emoji }]);
    haptic();
  }, []);

  const playExpoVideoSafe = useCallback((p: ReturnType<typeof useVideoPlayer>) => {
    const invokePlay = (inst: ReturnType<typeof useVideoPlayer>, retryMuted: boolean): void => {
      try {
        const res = inst.play() as unknown;
        if (res && typeof (res as Promise<unknown>).catch === 'function') {
          (res as Promise<unknown>).catch(() => {
            if (!retryMuted) return;
            try {
              inst.muted = true;
              setAutoplayMuted(true);
              invokePlay(inst, false);
            } catch {
              /* ignore */
            }
          });
        }
      } catch {
        if (!retryMuted) return;
        try {
          p.muted = true;
          setAutoplayMuted(true);
          invokePlay(p, false);
        } catch {
          /* ignore */
        }
      }
    };
    if (Platform.OS === 'web' && !isHost && !tapDoneRef.current) {
      p.muted = true;
      setAutoplayMuted(true);
    }
    invokePlay(p, true);
  }, [isHost]);

  const initialVideoUri =
    initialSource && initialSource.type !== 'youtube' && initialSource.type !== 'local'
      ? { uri: initialSource.src }
      : null;
  const player = useVideoPlayer(initialVideoUri, (p) => {
    p.timeUpdateEventInterval = 0.5;
    p.bufferOptions = {
      preferredForwardBufferDuration: settings.dataSaver ? 6 : 20,
    };
  });
  const playerRef = useRef(player);
  useEffect(() => {
    try {
      player.bufferOptions = {
        preferredForwardBufferDuration: settings.dataSaver ? 6 : 20,
      };
    } catch {
      /* ignore */
    }
  }, [player, settings.dataSaver]);

  useEffect(() => {
    playerRef.current = player;
    const subs = [
      player.addListener('timeUpdate', (e: { currentTime: number }) => {
        const prevPos = positionRef.current;
        positionRef.current = e.currentTime;
        setPosition(e.currentTime);
        const d = player.duration;
        if (Number.isFinite(d) && d > 0) {
          durationRef.current = d;
          setDuration(d);
        }
        const echoFree =
          Date.now() - Math.max(lastHostCmdAtRef.current, lastRemoteSyncAtRef.current) > 1200;
        if (
          readyRef.current &&
          (isHost || !!sourceRef.current?.viewerControls) &&
          sourceRef.current &&
          sourceRef.current.type !== 'youtube' &&
          sourceRef.current.type !== 'local' &&
          echoFree &&
          Math.abs(e.currentTime - prevPos) > 1.6
        ) {
          const now = Date.now();
          lastHostCmdAtRef.current = now;
          lastSeekAtRef.current = now;
          lastActionTsRef.current = now;
          channel.publish({ t: 'action', from: me, kind: 'seek', pos: e.currentTime, ts: now });
          channel.publish({
            t: 'state',
            from: me,
            playing: playingRef.current,
            pos: e.currentTime,
            ts: now,
            src: sourceRef.current,
          });
        }
      }),
      player.addListener('playingChange', (e: { isPlaying: boolean }) => {
        if (e.isPlaying) clearDriveWatchdog();
        if (
          (isHost || !!sourceRef.current?.viewerControls) &&
          sourceRef.current &&
          sourceRef.current.type !== 'youtube' &&
          sourceRef.current.type !== 'local'
        ) {
          const echoFree =
            Date.now() - Math.max(lastHostCmdAtRef.current, lastRemoteSyncAtRef.current) > 900;
          if (!echoFree) return;
          if (playingRef.current !== e.isPlaying) {
            playingRef.current = e.isPlaying;
            setPlaying(e.isPlaying);
            const now = Date.now();
            const pos = player.currentTime || positionRef.current || 0;
            lastHostCmdAtRef.current = now;
            lastActionTsRef.current = now;
            channel.publish({ t: 'action', from: me, kind: e.isPlaying ? 'play' : 'pause', pos, ts: now });
            channel.publish({
              t: 'state',
              from: me,
              playing: e.isPlaying,
              pos,
              ts: now,
              src: sourceRef.current,
            });
          }
        }
      }),
      player.addListener('statusChange', (e: { status: string; error?: unknown }) => {
        playerStatusRef.current = e.status;
        if (e.status === 'readyToPlay') {
          clearDriveWatchdog();
          readyRef.current = true;
          setReady(true);
          setVideoError(false);
          const d = player.duration;
          if (Number.isFinite(d) && d > 0) {
            durationRef.current = d;
            setDuration(d);
          }
          const qSeek = pendingQualitySeekRef.current;
          if (qSeek) {
            pendingQualitySeekRef.current = null;
            markRemoteSync();
            positionRef.current = qSeek.pos;
            try {
              player.playbackRate = 1.0;
            } catch {
              /* ignore */
            }
            player.currentTime = qSeek.pos;
            if (qSeek.playing) playExpoVideoSafe(player);
            else if (player.playing) player.pause();
            return;
          }
          if (!isHost && lastHostStateRef.current) {
            const st = lastHostStateRef.current;
            const target = computeCompensatedTarget(st.playing, st.pos, st.ts);
            markRemoteSync();
            positionRef.current = target;
            try {
              player.playbackRate = 1.0;
            } catch {
              /* ignore */
            }
            player.currentTime = target;
            if (st.playing) {
              playExpoVideoSafe(player);
            } else if (player.playing) {
              player.pause();
            }
          }
        } else if (e.status === 'error') {
          readyRef.current = false;
          clearDriveWatchdog();
          const curSrc = sourceRef.current;
          const fid = curSrc?.type === 'drive' ? curSrc.driveId ?? parseDriveFileId(curSrc.src) : null;
          if (curSrc?.type === 'drive' && fid && driveModeRef.current === 'direct') {
            const qMap = driveResolvedRef.current?.qualities ?? {};
            const order: Array<'hd720' | 'large' | 'medium' | 'hd1080' | 'small' | 'original'> = [
              'hd720',
              'large',
              'medium',
              'hd1080',
              'small',
              'original',
            ];
            const nextFallback = order
              .map((k) => qMap[k])
              .find((cand) => cand && !driveTriedUrisRef.current.has(cand.url));
            if (nextFallback) {
              driveTriedUrisRef.current.add(nextFallback.url);
              driveActiveUriRef.current = nextFallback.url;
              setDriveStatus(nextFallback.label);
              setVideoError(false);
              setReady(false);
              armDriveWatchdog(12000);
              void player
                .replaceAsync(
                  nextFallback.headers
                    ? { uri: nextFallback.url, headers: nextFallback.headers }
                    : { uri: nextFallback.url }
                )
                .catch(() => {
                  clearDriveWatchdog();
                  setDriveMode('embed');
                });
              return;
            }
            try {
              player.pause();
            } catch {
              /* ignore */
            }
            setDriveMode('embed');
            setVideoError(false);
            setReady(false);
          } else {
            setVideoError(true);
            setReady(false);
          }
        }
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [armDriveWatchdog, clearDriveWatchdog, computeCompensatedTarget, isHost, markRemoteSync, playExpoVideoSafe, player]);

  // Load (or reload) the video source when the host changes it (Drive/direct URL)
  useEffect(() => {
    if (!source || source.type === 'youtube' || source.type === 'local') {
      clearDriveWatchdog();
      return;
    }
    if (source.type === 'drive' && driveMode === 'embed') {
      clearDriveWatchdog();
      try {
        playerRef.current?.pause();
      } catch {
        /* ignore */
      }
      return;
    }
    let cancelled = false;
    readyRef.current = false;
    playerStatusRef.current = 'idle';
    pendingQualitySeekRef.current = null;
    driveResolvedRef.current = null;
    driveActiveUriRef.current = null;
    driveTriedUrisRef.current.clear();
    setDriveStatus(null);
    setReady(false);
    setVideoError(false);

    const fid = source.type === 'drive' ? source.driveId ?? parseDriveFileId(source.src) : null;
    if (source.type === 'drive' && fid) {
      armDriveWatchdog(14000);
    } else {
      clearDriveWatchdog();
    }

    (async () => {
      try {
        let uriToPlay = source.src;
        let headersToPlay: Record<string, string> | undefined;

        if (source.type === 'drive' && fid) {
          let tokenToUse: string | null = null;
          if (drive.connected || Platform.OS === 'web') {
            const clientId = Platform.OS === 'web' ? settings.driveWebId : settings.driveNativeId;
            tokenToUse = await ensureAccessToken(clientId);
          }
          if (!tokenToUse) {
            const tokenM = source.src.match(/[?&]access_token=([^&]+)/);
            if (tokenM) tokenToUse = decodeURIComponent(tokenM[1]);
          }

          const resolved = await resolvePlayableDriveUrl(
            fid,
            tokenToUse,
            videoQuality,
            settings.dataSaver
          );
          if (cancelled) return;
          driveResolvedRef.current = resolved;

          if (Platform.OS !== 'web' && !resolved.directConfirmed) {
            clearDriveWatchdog();
            setDriveMode('embed');
            return;
          }

          const chosen = pickDriveStreamForQuality(resolved, videoQuality, settings.dataSaver);
          uriToPlay = chosen?.url ?? resolved.streamUrl;
          headersToPlay = chosen?.headers ?? resolved.headers;
          if (chosen?.label && chosen.label !== 'Original') {
            setDriveStatus(chosen.label);
          }
        }

        if (!cancelled && playerRef.current) {
          driveActiveUriRef.current = uriToPlay;
          driveTriedUrisRef.current.add(uriToPlay);
          if (Platform.OS === 'web' && !isHost && !tapDoneRef.current) {
            playerRef.current.muted = true;
            setAutoplayMuted(true);
          }
          await playerRef.current.replaceAsync(
            headersToPlay ? { uri: uriToPlay, headers: headersToPlay } : { uri: uriToPlay }
          );
        }
      } catch {
        if (!cancelled) {
          clearDriveWatchdog();
          if (source.type === 'drive' && fid) {
            setDriveMode('embed');
          } else {
            setVideoError(true);
          }
        }
      }
    })();
    return () => {
      cancelled = true;
      clearDriveWatchdog();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source?.src, source?.type, source?.driveId, driveMode]);

  // Safety timeout so YouTube iframe is never trapped behind Cinevo's opaque buffering scrim
  useEffect(() => {
    if (source?.type !== 'youtube' || ready) return;
    const timer = setTimeout(() => setReady(true), 4500);
    return () => clearTimeout(timer);
  }, [source?.type, ytId, ready]);

  /* position polling & seek sync for YouTube */
  useEffect(() => {
    if (source?.type !== 'youtube') return;
    const iv = setInterval(async () => {
      const ref = ytRef.current;
      if (!ref) return;
      try {
        const t = await withTimeout(ref.getCurrentTime(), 400, positionRef.current);
        if (typeof t === 'number' && Number.isFinite(t)) {
          if (t === 0 && Date.now() - lastSeekAtRef.current < 1500 && positionRef.current > 1) {
            return;
          }
          const prevPos = positionRef.current;
          positionRef.current = t;
          setPosition(t);
          const canControl = isHost || !!sourceRef.current?.viewerControls;
          if (
            canControl &&
            Math.abs(t - prevPos) > 1.8 &&
            Date.now() - lastSeekAtRef.current > 2200 &&
            Date.now() - lastRemoteSyncAtRef.current > 2200 &&
            Date.now() - lastHostCmdAtRef.current > 800
          ) {
            const now = Date.now();
            lastSeekAtRef.current = now;
            lastHostCmdAtRef.current = now;
            lastActionTsRef.current = now;
            channelRef.current?.publish({ t: 'action', from: me, kind: 'seek', pos: t, ts: now });
            channelRef.current?.publish({
              t: 'state',
              from: me,
              playing: playingRef.current,
              pos: t,
              ts: now,
              src: sourceRef.current,
            });
          }
        }
        const d = await withTimeout(ref.getDuration(), 400, durationRef.current);
        if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
          durationRef.current = d;
          setDuration(d);
        }
      } catch {
        /* iframe not ready */
      }
    }, 500);
    return () => clearInterval(iv);
  }, [isHost, me, source?.type, ytId]);

  const getPos = useCallback(async (): Promise<number> => {
    if (isYT) {
      const ref = ytRef.current;
      if (ref) {
        const t = await withTimeout(ref.getCurrentTime(), 400, positionRef.current);
        if (typeof t === 'number' && Number.isFinite(t)) return t;
      }
      return positionRef.current;
    }
    if (isLocal) {
      return localRef.current?.getCurrentTime() ?? positionRef.current;
    }
    if (isDrive && driveModeRef.current === 'embed') {
      const t = await driveEmbedRef.current?.getCurrentTime();
      return typeof t === 'number' && Number.isFinite(t) ? t : positionRef.current;
    }
    return playerRef.current?.currentTime ?? positionRef.current;
  }, [isDrive, isLocal, isYT]);

  /* ---------------- channel & voice ---------------- */
  if (!channelRef.current) channelRef.current = new RoomChannel();
  const channel = channelRef.current;
  if (!voiceRef.current) {
    voiceRef.current = createVoiceController(
      me,
      (msg) => channel.publish(msg),
      (snap) => setVoiceState(snap)
    );
  }
  const voice = voiceRef.current;

  useEffect(() => {
    voice.setDataSaver(settings.dataSaver);
  }, [settings.dataSaver, voice]);

  useEffect(() => {
    void voice.join();
    return () => {
      voice.leave();
    };
  }, [voice]);

  const publishState = useCallback(async () => {
    const src = sourceRef.current;
    if (!src) return;
    const pos = await getPos();
    const wireSrc: MediaSource =
      src.type === 'local' && src.src.startsWith('data:') ? { ...src, src: 'local' } : src;
    channel.publish({ t: 'state', from: me, playing: playingRef.current, pos, ts: Date.now(), src: wireSrc });
  }, [channel, getPos, me]);

  const hostConflict = useCallback(() => {
    Alert.alert('Another host detected', 'Someone is already hosting this room.', [
      { text: 'Leave', onPress: () => navigation.goBack() },
    ]);
  }, [navigation]);

  const leave = useCallback(
    (skipConfirm = false) => {
      const doLeave = () => {
        voice.leave();
        if (isHost) channel.publish({ t: 'bye', from: me });
        if (isHost || participants.length <= 1) {
          removeRecent(code);
        }
        setTimeout(() => {
          if (navigation.canGoBack()) {
            navigation.goBack();
          } else {
            navigation.navigate('Tabs');
          }
        }, 120);
      };
      if (skipConfirm) return doLeave();
      if (Platform.OS === 'web') {
        if (typeof window === 'undefined' || window.confirm(isHost ? 'Leave room and end stream for everyone?' : 'Leave this room?')) {
          doLeave();
        }
        return;
      }
      Alert.alert('Leave room?', isHost ? 'This ends the party for everyone.' : 'You can rejoin with the same code.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: doLeave },
      ]);
    },
    [channel, isHost, me, navigation, voice]
  );

  /* remote sync application (guests + host when viewerControls enabled) */
  const applyGuestState = useCallback(
    (msgPlaying: boolean, pos: number, ts: number, src: MediaSource | null, hard: boolean) => {
      lastHostStateRef.current = { playing: msgPlaying, pos, ts };
      lastRemoteSyncAtRef.current = Date.now();
      const nextSrc = src ?? sourceRef.current;
      if (src) {
        if (typeof src.viewerControls === 'boolean') {
          setViewerControls(src.viewerControls);
        }
        const sameDrive =
          src.type === 'drive' &&
          sourceRef.current?.type === 'drive' &&
          !!src.driveId &&
          src.driveId === sourceRef.current?.driveId;
        const srcChanged = src.type !== sourceRef.current?.type || (!sameDrive && src.src !== sourceRef.current?.src);
        if (srcChanged) {
          setDriveMode('direct');
          readyRef.current = false;
          sourceRef.current = src;
          setSource(src);
          setReady(false);
          setVideoError(false);
        } else if (src.viewerControls !== sourceRef.current?.viewerControls || src.src !== sourceRef.current?.src) {
          sourceRef.current = src;
          setSource(src);
        }
      }
      setWaitingForHost(false);
      const target = computeCompensatedTarget(msgPlaying, pos, ts);
      const prevPlaying = playingRef.current;
      playingRef.current = msgPlaying;
      setPlaying(msgPlaying);

      if (nextSrc?.type === 'youtube') {
        const ref = ytRef.current;
        if (ref) {
          const ytSt = ytActualStateRef.current;
          if (msgPlaying && (prevPlaying !== true || (ytSt !== 'playing' && ytSt !== 'buffering') || hard)) {
            ref.playVideo();
          } else if (!msgPlaying && (prevPlaying !== false || ytSt === 'playing' || ytSt === 'buffering' || hard)) {
            ref.pauseVideo();
          }
          if (hard) {
            lastSeekAtRef.current = Date.now();
            ref.seekTo(target, true);
          } else {
            const tooSoonAfterSeek = Date.now() - lastSeekAtRef.current < 4500;
            if (!tooSoonAfterSeek && ytSt !== 'buffering') {
              void withTimeout(ref.getCurrentTime(), 350, target).then((cur) => {
                if (cur === 0 && target > 2 && ytActualStateRef.current === 'unstarted') return;
                const tol = msgPlaying ? SYNC_DRIFT : 0.75;
                if (Math.abs(cur - target) > tol) {
                  lastSeekAtRef.current = Date.now();
                  ref.seekTo(target, true);
                }
              });
            }
          }
        }
      } else if (nextSrc?.type === 'local') {
        if (localRef.current?.isSeekable()) {
          const cur = localRef.current.getCurrentTime();
          const tol = msgPlaying ? SYNC_DRIFT : 0.75;
          const tooSoonAfterSeek = !hard && Date.now() - lastSeekAtRef.current < 4500;
          if (hard || (!tooSoonAfterSeek && Math.abs(cur - target) > tol)) {
            lastSeekAtRef.current = Date.now();
            localRef.current.seekTo(target);
          }
        }
        if (msgPlaying) localRef.current?.play();
        else localRef.current?.pause();
      } else if (nextSrc?.type === 'drive' && driveModeRef.current === 'embed') {
        const dRef = driveEmbedRef.current;
        if (dRef) {
          const tooSoonAfterSeek = !hard && Date.now() - lastSeekAtRef.current < 4500;
          if (hard || !tooSoonAfterSeek) {
            void dRef.getCurrentTime().then((cur) => {
              const tol = msgPlaying ? SYNC_DRIFT : 0.75;
              if (hard || Math.abs(cur - target) > tol) {
                markRemoteSync();
                dRef.seekTo(target);
              }
            });
          }
          if (msgPlaying) dRef.play();
          else dRef.pause();
        }
      } else {
        const p = playerRef.current;
        if (p) {
          if (!readyRef.current || playerStatusRef.current === 'idle' || playerStatusRef.current === 'loading') {
            return;
          }
          const tol = msgPlaying ? SYNC_DRIFT : 0.55;
          const tooSoonAfterSeek = !hard && Date.now() - lastSeekAtRef.current < 4200;
          const cur = p.currentTime;
          const diff = target - cur;
          if (hard || (!tooSoonAfterSeek && Math.abs(diff) > tol)) {
            markRemoteSync();
            positionRef.current = target;
            try {
              p.playbackRate = 1.0;
            } catch {
              /* ignore */
            }
            p.currentTime = target;
          } else if (!isHost && msgPlaying && !tooSoonAfterSeek) {
            // Smooth rate catch-up within drift threshold eliminates jarring re-seeks.
            try {
              if (diff > 0.45 && Math.abs(p.playbackRate - 1.08) > 0.01) {
                p.playbackRate = 1.08;
              } else if (diff < -0.45 && Math.abs(p.playbackRate - 0.93) > 0.01) {
                p.playbackRate = 0.93;
              } else if (Math.abs(diff) <= 0.35 && Math.abs(p.playbackRate - 1.0) > 0.01) {
                p.playbackRate = 1.0;
              }
            } catch {
              /* ignore platforms lacking playbackRate adjustment */
            }
          }
          if (!msgPlaying) {
            try {
              if (Math.abs(p.playbackRate - 1.0) > 0.01) p.playbackRate = 1.0;
            } catch {
              /* ignore */
            }
          }
          if (msgPlaying && !p.playing) playExpoVideoSafe(p);
          if (!msgPlaying && p.playing) p.pause();
        }
      }
    },
    [computeCompensatedTarget, isHost, markRemoteSync, playExpoVideoSafe]
  );

  const handleMessage = useCallback(
    (m: WireMsg) => {
      switch (m.t) {
        case 'presence': {
          if (m.isHost && isHost) {
            hostConflict();
            return;
          }
          const wasPresent = rosterRef.current.has(m.from);
          rosterRef.current.set(m.from, {
            id: m.from,
            name: m.name,
            color: m.color,
            isHost: m.isHost,
            last: Date.now(),
          });
          rebuildParticipants();
          if (!wasPresent) {
            voice.broadcastStateIfJoined();
          }
          break;
        }
        case 'hello': {
          if (isHost) void publishState();
          voice.broadcastStateIfJoined();
          break;
        }
        case 'clock-ping': {
          if (isHost && m.from !== me) {
            channel.publish({
              t: 'clock-pong',
              from: me,
              to: m.from,
              t0: m.t0,
              serverTs: Date.now(),
            });
          }
          break;
        }
        case 'clock-pong': {
          if (!isHost && m.to === me) {
            const t1 = Date.now();
            const rtt = t1 - m.t0;
            if (rtt >= 0 && rtt < 2500) {
              const estOffset = m.serverTs - (m.t0 + t1) / 2;
              clockOffsetRef.current =
                clockOffsetRef.current === 0
                  ? estOffset
                  : clockOffsetRef.current * 0.6 + estOffset * 0.4;
            }
          }
          break;
        }
        case 'state': {
          if (m.from === me) return;
          if (isHost) {
            if (!sourceRef.current?.viewerControls) return;
            if (m.ts <= lastActionTsRef.current || m.ts <= lastHostCmdAtRef.current) return;
          } else {
            if (sourceRef.current?.viewerControls && m.ts < lastActionTsRef.current) return;
          }
          gotStateRef.current = true;
          applyGuestState(m.playing, m.pos, m.ts, m.src, false);
          break;
        }
        case 'action': {
          if (m.from === me) return;
          if (isHost && !sourceRef.current?.viewerControls) return;
          gotStateRef.current = true;
          setWaitingForHost(false);
          const msgTs = m.ts ?? Date.now();
          lastActionTsRef.current = msgTs;
          markRemoteSync();
          if (m.kind === 'seek') {
            const target = computeCompensatedTarget(playingRef.current, m.pos, msgTs);
            lastHostStateRef.current = { playing: playingRef.current, pos: m.pos, ts: msgTs };
            positionRef.current = target;
            setPosition(target);
            if (sourceRef.current?.type === 'youtube') {
              ytRef.current?.seekTo(target, true);
            } else if (sourceRef.current?.type === 'local') {
              localRef.current?.seekTo(target);
            } else if (sourceRef.current?.type === 'drive' && driveModeRef.current === 'embed') {
              driveEmbedRef.current?.seekTo(target);
            } else if (playerRef.current && readyRef.current) {
              try {
                playerRef.current.playbackRate = 1.0;
              } catch {
                /* ignore */
              }
              playerRef.current.currentTime = target;
            }
            break;
          }
          const play = m.kind === 'play';
          applyGuestState(play, m.pos, msgTs, null, true);
          break;
        }
        case 'voice-state':
        case 'rtc': {
          voice.handleSignal(m);
          break;
        }
        case 'local-rtc': {
          localRef.current?.handleSignal(m);
          break;
        }
        case 'chat': {
          setMessages((prev) => [
            ...prev.slice(-149),
            { id: m.id, from: m.from, name: m.name, color: m.color, text: m.text, gifUrl: m.gifUrl, at: m.at },
          ]);
          break;
        }
        case 'react': {
          pushBurst(m.emoji);
          break;
        }
        case 'bye': {
          if (!isHost) {
            voice.leave();
            Alert.alert('Watch party ended', 'The host closed the room.', [
              { text: 'OK', onPress: () => navigation.goBack() },
            ]);
          }
          break;
        }
      }
    },
    [applyGuestState, channel, computeCompensatedTarget, hostConflict, isHost, markRemoteSync, me, navigation, publishState, pushBurst, rebuildParticipants, voice]
  );

  // handlers can change identity (closures) — keep the live one in a ref
  const handlersRef = useRef({ handleMessage });
  useEffect(() => {
    handlersRef.current.handleMessage = handleMessage;
  });

  useEffect(() => {
    channel.connect({
      broker: settings.broker,
      code,
      me,
      pin,
      handlers: {
        onMessage: (m) => handlersRef.current.handleMessage(m),
        onStatus: setStatus,
      },
    });
    return () => {
      voice.destroy();
      channel.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, pin, settings.broker]);

  /* immediate handshake when MQTT subscription comes online */
  useEffect(() => {
    if (status !== 'online') return;
    channel.publish({
      t: 'presence',
      from: me,
      name: profileRef.current.name || 'You',
      color: profileRef.current.color,
      isHost,
    });
    if (isHost) {
      if (sourceRef.current) void publishState();
    } else {
      channel.publish({
        t: 'hello',
        from: me,
        name: profileRef.current.name || 'You',
        color: profileRef.current.color,
      });
      channel.publish({ t: 'clock-ping', from: me, t0: Date.now() });
      if (sourceRef.current?.type === 'local') {
        localRef.current?.requestStreamIfGuest();
      }
    }
    voice.broadcastStateIfJoined();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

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
      if (!isHost) {
        channel.publish({ t: 'clock-ping', from: me, t0: Date.now() });
        if (!gotStateRef.current) {
          channel.publish({ t: 'hello', from: me, name: profileRef.current.name || 'You', color: profileRef.current.color });
        }
      }
      voice.broadcastStateIfJoined();
    }, PRESENCE_MS);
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
    const now = Date.now();
    lastHostCmdAtRef.current = now;
    lastActionTsRef.current = now;
    playingRef.current = next;
    setPlaying(next);
    haptic();
    if (source.type === 'youtube') {
      if (next) ytRef.current?.playVideo();
      else ytRef.current?.pauseVideo();
    } else if (source.type === 'local') {
      if (next) localRef.current?.play();
      else localRef.current?.pause();
    } else if (source.type === 'drive' && driveModeRef.current === 'embed') {
      if (next) driveEmbedRef.current?.play();
      else driveEmbedRef.current?.pause();
    } else {
      const p = playerRef.current;
      if (p) next ? p.play() : p.pause();
    }
    channel.publish({ t: 'action', from: me, kind: next ? 'play' : 'pause', pos, ts: now });
    channel.publish({ t: 'state', from: me, playing: next, pos, ts: now, src: source });
  }, [channel, getPos, isHost, me, source]);

  const hostSeek = useCallback(
    (v: number) => {
      if (!isHost || !source) return;
      const clamped = Math.max(0, Math.min(v, durationRef.current || v));
      const now = Date.now();
      lastHostCmdAtRef.current = now;
      lastSeekAtRef.current = now;
      lastActionTsRef.current = now;
      if (source.type === 'youtube') {
        ytRef.current?.seekTo(clamped, true);
      } else if (source.type === 'local') {
        localRef.current?.seekTo(clamped);
      } else if (source.type === 'drive' && driveModeRef.current === 'embed') {
        driveEmbedRef.current?.seekTo(clamped);
      } else if (playerRef.current) {
        try {
          playerRef.current.playbackRate = 1.0;
        } catch {
          /* ignore */
        }
        playerRef.current.currentTime = clamped;
      }
      positionRef.current = clamped;
      setPosition(clamped);
      haptic();
      channel.publish({ t: 'action', from: me, kind: 'seek', pos: clamped, ts: now });
      channel.publish({ t: 'state', from: me, playing: playingRef.current, pos: clamped, ts: now, src: source });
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

  const applyNewSource = useCallback(
    (nextSrc: MediaSource) => {
      if (!isHost) return;
      setDriveMode('direct');
      readyRef.current = false;
      setVideoError(false);
      setReady(false);
      playingRef.current = false;
      setPlaying(false);
      positionRef.current = 0;
      setPosition(0);
      durationRef.current = 0;
      setDuration(0);
      sourceRef.current = nextSrc;
      setSource(nextSrc);
      setChangeOpen(false);
      setChangeUrl('');
      setChangeError(null);
      const now = Date.now();
      lastHostCmdAtRef.current = now;
      lastActionTsRef.current = now;
      const wireSrc: MediaSource =
        nextSrc.type === 'local' && nextSrc.src.startsWith('data:') ? { ...nextSrc, src: 'local' } : nextSrc;
      channel.publish({ t: 'state', from: me, playing: false, pos: 0, ts: now, src: wireSrc });
      haptic();
    },
    [channel, isHost, me]
  );

  const submitChangeVideo = useCallback(async () => {
    const raw = changeUrl.trim();
    if (!raw) {
      setChangeError('Paste a video link first.');
      return;
    }
    if (changeTab === 'youtube') {
      const id = parseYouTubeId(raw);
      if (!id) {
        setChangeError('Could not find a valid YouTube video ID.');
        return;
      }
      applyNewSource({ type: 'youtube', src: id, title: 'YouTube Video' });
    } else if (changeTab === 'drive') {
      const id = parseDriveFileId(raw);
      if (!id) {
        setChangeError('Could not find a valid Google Drive file link.');
        return;
      }
      let token: string | null = null;
      if (drive.connected || Platform.OS === 'web') {
        const clientId = Platform.OS === 'web' ? settings.driveWebId : settings.driveNativeId;
        token = await ensureAccessToken(clientId);
      }
      let title = 'Google Drive Video';
      if (token) {
        const meta = await fetchDriveFileMeta(id, token);
        if (meta?.name) title = meta.name.replace(/\.[^/.]+$/, '');
      }
      applyNewSource({ type: 'drive', src: driveDirectUrl(id, token), driveId: id, title });
    }
  }, [applyNewSource, changeTab, changeUrl, drive.connected, settings.driveNativeId, settings.driveWebId]);

  const pickLocalForRoom = useCallback(async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['video/*'],
        copyToCacheDirectory: false,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      let playableUri = asset.uri;
      if (Platform.OS === 'web' && asset.file && typeof URL !== 'undefined') {
        playableUri = URL.createObjectURL(asset.file);
      }
      applyNewSource({
        type: 'local',
        src: playableUri,
        fileName: asset.name,
        fileSize: asset.size ?? asset.file?.size,
        mimeType: asset.mimeType ?? asset.file?.type ?? 'video/mp4',
        title: asset.name,
      });
    } catch {
      setChangeError('Could not pick a video file.');
    }
  }, [applyNewSource]);

  const sendChat = useCallback(
    (text: string, gifUrl?: string) => {
      const msg: ChatMsg = {
        id: makeId('c'),
        from: me,
        name: profileRef.current.name || 'You',
        color: profileRef.current.color,
        text,
        gifUrl,
        at: Date.now(),
      };
      setMessages((prev) => [...prev.slice(-149), msg]);
      channel.publish({ t: 'chat', from: me, id: msg.id, name: msg.name, color: msg.color, text, gifUrl, at: msg.at });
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
  const isWideTheater = !isFullscreen && width >= 860;
  const playerW = isWideTheater
    ? Math.min(Math.round((width - 48) * 0.63), 760)
    : Math.min(width - 32, 720);
  const playerH = isWideTheater
    ? Math.min(Math.round((playerW * 9) / 16), Math.max(280, height - 150))
    : Math.min(Math.round((playerW * 9) / 16), Platform.OS === 'web' ? 235 : 215);
  const activeW = isFullscreen ? width : playerW;
  const activeH = isFullscreen ? height : playerH;
  const hostOnline = participants.some((p) => p.isHost && p.id !== me);
  const showWaiting = !isHost && (!source || waitingForHost);
  const showTapHint = Platform.OS === 'web' && !isHost && autoplayMuted && !!source;
  const sliderMax = duration > 0 ? duration : Math.max(position, 1);
  const voicePeerCount =
    Object.values(voiceState.peers).filter((v) => v.joined).length + (voiceState.joined ? 1 : 0);

  const inviteLink = inviteUrl(code, pin);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    return () => {
      if (Platform.OS !== 'web') {
        void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
      }
    };
  }, []);

  const toggleViewerControls = useCallback(() => {
    if (!isHost) return;
    const next = !viewerControls;
    setViewerControls(next);
    if (sourceRef.current) {
      const updated = { ...sourceRef.current, viewerControls: next };
      sourceRef.current = updated;
      setSource(updated);
      const now = Date.now();
      lastHostCmdAtRef.current = now;
      channel.publish({
        t: 'state',
        from: me,
        playing: playingRef.current,
        pos: positionRef.current,
        ts: now,
        src: updated,
      });
    }
    haptic();
  }, [channel, isHost, me, viewerControls]);

  const toggleFullscreen = useCallback(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const el = playerDomRef.current as HTMLElement | null;
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
        try {
          (screen.orientation as any)?.unlock?.();
        } catch {
          /* ignore */
        }
        setIsFullscreen(false);
      } else if (el?.requestFullscreen) {
        void el.requestFullscreen().then(() => {
          try {
            void (screen.orientation as any)?.lock?.('landscape')?.catch?.(() => {});
          } catch {
            /* ignore */
          }
        }).catch(() => {});
        setIsFullscreen(true);
      } else {
        setIsFullscreen((v) => !v);
      }
    } else {
      setIsFullscreen((prev) => {
        const next = !prev;
        void (next
          ? ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE)
          : ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
        ).catch(() => {});
        return next;
      });
    }
    haptic();
  }, []);

  const applyQuality = useCallback(
    (q: 'auto' | 'hd1080' | 'hd720' | 'large' | 'medium' | 'small') => {
      setVideoQuality(q);
      setQualityOpen(false);
      if (isYT) {
        ytRef.current?.setQuality?.(q === 'auto' ? 'default' : q);
      } else if (isDrive && driveModeRef.current === 'direct' && driveResolvedRef.current && playerRef.current) {
        const picked = pickDriveStreamForQuality(driveResolvedRef.current, q, settings.dataSaver);
        if (picked && picked.url !== driveActiveUriRef.current) {
          pendingQualitySeekRef.current = {
            pos: positionRef.current,
            playing: playingRef.current,
          };
          driveActiveUriRef.current = picked.url;
          driveTriedUrisRef.current.add(picked.url);
          readyRef.current = false;
          setReady(false);
          setDriveStatus(picked.label === 'Original' ? null : picked.label);
          void playerRef.current
            .replaceAsync(
              picked.headers ? { uri: picked.url, headers: picked.headers } : { uri: picked.url }
            )
            .catch(() => {
              pendingQualitySeekRef.current = null;
            });
        }
      }
      haptic();
    },
    [isDrive, isYT, settings.dataSaver]
  );

  /* ---------------- render ---------------- */
  return (
    <View style={styles.root}>
      <Backdrop glow={false} />

      {/* header */}
      {!isFullscreen ? (
        <View style={[styles.header, isWideTheater && { maxWidth: 1180 }, { paddingTop: insets.top + 8 }]}>
          <IconButton icon="exit-outline" onPress={() => leave()} />
          <PressScale onPress={() => void copy(code, 'code')}>
            <View style={[styles.codeHeaderPill, copied === 'code' && styles.codeHeaderPillCopied]}>
              <Animated.View style={[styles.liveDot, { backgroundColor: status === 'online' ? C.green : C.red }, pulseStyle]} />
              <Text style={styles.codeHeaderText}>{copied === 'code' ? 'COPIED' : code}</Text>
              <Ionicons
                name={copied === 'code' ? 'checkmark' : 'copy-outline'}
                size={13}
                color={copied === 'code' ? C.green : C.amber}
                style={{ marginLeft: 4 }}
              />
            </View>
          </PressScale>
          <View style={styles.headerActions}>
            {isHost ? (
              <>
                <IconButton
                  icon={viewerControls ? 'game-controller' : 'lock-closed-outline'}
                  color={viewerControls ? C.amber : C.text}
                  style={
                    viewerControls
                      ? { borderColor: 'rgba(255,180,55,0.45)', backgroundColor: 'rgba(255,180,55,0.14)' }
                      : undefined
                  }
                  onPress={toggleViewerControls}
                />
                <IconButton
                  icon="link-outline"
                  onPress={() => {
                    setChangeError(null);
                    setChangeOpen(true);
                  }}
                />
              </>
            ) : null}
            <IconButton icon="people-outline" badge={participants.length} onPress={() => setInviteOpen(true)} />
          </View>
        </View>
      ) : null}

      {!isFullscreen && status !== 'online' ? (
        <View style={styles.connBar}>
          <Ionicons name="pulse-outline" size={12} color={C.amber} />
          <Text style={styles.connText}>Reconnecting to the room…</Text>
        </View>
      ) : null}

      <View
        style={[
          styles.body,
          isWideTheater && styles.bodyWide,
          isFullscreen && styles.bodyFull,
        ]}
      >
        {/* Theater video stage + quick reaction strip */}
        <View
          style={[
            styles.playerStageWrap,
            isWideTheater && styles.playerStageWide,
            isFullscreen && styles.playerStageFull,
          ]}
        >
        {/* player (kept outside transform wrappers so native & web fullscreen never clips) */}
        <View
          ref={playerDomRef}
          style={[
            styles.playerCard,
            isFullscreen ? styles.playerCardFull : { height: activeH, width: activeW },
            !isFullscreen && shadow(),
          ]}
        >
          {isYT && ytId ? (
            <YouTubePlayer
              ref={ytRef}
              height={activeH}
              width={activeW}
              videoId={ytId}
              play={playing}
              isHost={isHost || viewerControls || !!source?.viewerControls}
              dataSaver={settings.dataSaver}
              onAutoplayMuted={(mutedNow) => setAutoplayMuted(mutedNow)}
              onChangeState={(s: YTState) => {
                ytActualStateRef.current = s;
                if (s === 'video cued' || s === 'buffering') {
                  setReady(true);
                  return;
                }
                const canControl = isHost || !!sourceRef.current?.viewerControls;
                const echoFree =
                  Date.now() - lastRemoteSyncAtRef.current > 850 &&
                  Date.now() - lastHostCmdAtRef.current > 450;
                if (s === 'playing') {
                  setReady(true);
                  if (canControl && !playingRef.current && echoFree) {
                    playingRef.current = true;
                    setPlaying(true);
                    void getPos().then((pos) => {
                      const now = Date.now();
                      lastHostCmdAtRef.current = now;
                      lastActionTsRef.current = now;
                      channel.publish({ t: 'action', from: me, kind: 'play', pos, ts: now });
                      channel.publish({ t: 'state', from: me, playing: true, pos, ts: now, src: sourceRef.current });
                    });
                  }
                } else if (s === 'paused') {
                  setReady(true);
                  if (canControl && playingRef.current && echoFree) {
                    playingRef.current = false;
                    setPlaying(false);
                    void getPos().then((pos) => {
                      const now = Date.now();
                      lastHostCmdAtRef.current = now;
                      lastActionTsRef.current = now;
                      channel.publish({ t: 'action', from: me, kind: 'pause', pos, ts: now });
                      channel.publish({ t: 'state', from: me, playing: false, pos, ts: now, src: sourceRef.current });
                    });
                  }
                } else if (s === 'ended') {
                  if (canControl && playingRef.current) {
                    playingRef.current = false;
                    setPlaying(false);
                    void getPos().then((pos) => {
                      const now = Date.now();
                      lastHostCmdAtRef.current = now;
                      lastActionTsRef.current = now;
                      channel.publish({ t: 'action', from: me, kind: 'pause', pos, ts: now });
                      channel.publish({ t: 'state', from: me, playing: false, pos, ts: now, src: sourceRef.current });
                    });
                  }
                }
              }}
              onReady={() => {
                setReady(true);
                if (!isHost) {
                  const apply = () => {
                    const st = lastHostStateRef.current;
                    if (st) applyGuestState(st.playing, st.pos, st.ts, null, true);
                  };
                  if (Platform.OS === 'web') apply();
                  else setTimeout(apply, 80);
                }
              }}
            />
          ) : isLocal && source ? (
            <LocalVideoPlayer
              ref={localRef}
              uri={source.src}
              fileName={source.fileName}
              fileSize={source.fileSize}
              mimeType={source.mimeType}
              width={activeW}
              height={activeH}
              isHost={isHost}
              canControl={isHost || viewerControls || !!source?.viewerControls}
              me={me}
              dataSaver={settings.dataSaver}
              sendSignal={(m) => channel.publish(m)}
              onReady={(dur) => {
                setReady(true);
                setVideoError(false);
                if (dur > 0) {
                  durationRef.current = dur;
                  setDuration(dur);
                }
                if (!isHost && lastHostStateRef.current) {
                  const st = lastHostStateRef.current;
                  applyGuestState(st.playing, st.pos, st.ts, null, true);
                }
              }}
              onTimeUpdate={(pos, dur) => {
                positionRef.current = pos;
                setPosition(pos);
                if (dur > 0) {
                  durationRef.current = dur;
                  setDuration(dur);
                }
              }}
              onSeek={(pos) => {
                if (!(isHost || !!sourceRef.current?.viewerControls)) return;
                if (Date.now() - lastRemoteSyncAtRef.current < 1500) return;
                const now = Date.now();
                lastHostCmdAtRef.current = now;
                lastActionTsRef.current = now;
                lastSeekAtRef.current = now;
                positionRef.current = pos;
                setPosition(pos);
                channel.publish({ t: 'action', from: me, kind: 'seek', pos, ts: now });
                void publishState();
              }}
              onPlayingChange={(p) => {
                const canControl = isHost || !!sourceRef.current?.viewerControls;
                if (
                  canControl &&
                  Date.now() - lastRemoteSyncAtRef.current > 850 &&
                  Date.now() - lastHostCmdAtRef.current > 450 &&
                  playingRef.current !== p
                ) {
                  playingRef.current = p;
                  setPlaying(p);
                  const now = Date.now();
                  lastHostCmdAtRef.current = now;
                  lastActionTsRef.current = now;
                  channel.publish({ t: 'action', from: me, kind: p ? 'play' : 'pause', pos: positionRef.current, ts: now });
                  void publishState();
                }
              }}
              onAutoplayMuted={(m) => setAutoplayMuted(m)}
              onStreamStatus={(st) => setLocalStatus(st)}
              onError={() => {
                setVideoError(true);
                setReady(false);
              }}
            />
          ) : isDrive && driveId && driveMode === 'embed' ? (
            <DriveEmbedPlayer
              ref={driveEmbedRef}
              fileId={driveId}
              width={activeW}
              height={activeH}
              isHost={isHost || viewerControls || !!source?.viewerControls}
              onReady={() => {
                readyRef.current = true;
                setReady(true);
                setVideoError(false);
                if (!isHost && lastHostStateRef.current) {
                  const st = lastHostStateRef.current;
                  applyGuestState(st.playing, st.pos, st.ts, null, true);
                }
              }}
              onTimeUpdate={(pos, dur) => {
                positionRef.current = pos;
                setPosition(pos);
                if (dur > 0) {
                  durationRef.current = dur;
                  setDuration(dur);
                }
              }}
              onSeek={(pos) => {
                if (!(isHost || !!sourceRef.current?.viewerControls)) return;
                if (Date.now() - Math.max(lastRemoteSyncAtRef.current, lastHostCmdAtRef.current) < 1200) return;
                const now = Date.now();
                lastHostCmdAtRef.current = now;
                lastActionTsRef.current = now;
                lastSeekAtRef.current = now;
                positionRef.current = pos;
                setPosition(pos);
                channel.publish({ t: 'action', from: me, kind: 'seek', pos, ts: now });
                void publishState();
              }}
              onPlayingChange={(p) => {
                const canControl = isHost || !!sourceRef.current?.viewerControls;
                if (
                  canControl &&
                  Date.now() - Math.max(lastRemoteSyncAtRef.current, lastHostCmdAtRef.current) > 900 &&
                  playingRef.current !== p
                ) {
                  playingRef.current = p;
                  setPlaying(p);
                  const now = Date.now();
                  lastHostCmdAtRef.current = now;
                  lastActionTsRef.current = now;
                  channel.publish({ t: 'action', from: me, kind: p ? 'play' : 'pause', pos: positionRef.current, ts: now });
                  void publishState();
                }
              }}
              onError={() => setVideoError(true)}
            />
          ) : source && source.type !== 'youtube' ? (
            <VideoView
              player={player}
              style={styles.playerFill}
              contentFit="contain"
              nativeControls={isHost || viewerControls || !!source?.viewerControls}
              requiresLinearPlayback={!isHost && !viewerControls && !source?.viewerControls}
            />
          ) : (
            <View style={styles.waitingBox}>
              {waitingForHost && !isHost ? (
                <>
                  <Animated.View style={[styles.waitingIcon, pulseStyle]}>
                    <Ionicons name="hourglass-outline" size={24} color={C.amber} />
                  </Animated.View>
                  <Text style={[T.h3, { marginTop: 12 }]}>Waiting for the host…</Text>
                  <Text style={[T.small, { marginTop: 6, textAlign: 'center' }]}>
                    {hostOnline
                      ? 'The host is picking what to watch.'
                      : 'You are the first here. The host should join with the same code.'}
                  </Text>
                </>
              ) : (
                <>
                  <Animated.View style={[styles.waitingIcon, pulseStyle]}>
                    <Ionicons name="film-outline" size={24} color={C.amber} />
                  </Animated.View>
                  <Text style={[T.h3, { marginTop: 12 }]}>Pick something to watch</Text>
                  <Text style={[T.small, { marginTop: 6, textAlign: 'center' }]}>
                    Tap the link button above to stream YouTube, Drive, or Local Play.
                  </Text>
                  <Pressable
                    style={styles.waitInviteBtn}
                    onPress={() => void copy(inviteLink, 'link')}
                  >
                    <Ionicons name={copied === 'link' ? 'checkmark' : 'share-social-outline'} size={13} color="#1D1406" />
                    <Text style={styles.waitInviteText}>
                      {copied === 'link' ? 'Invite copied' : 'Copy invite link'}
                    </Text>
                  </Pressable>
                </>
              )}
            </View>
          )}

          <ReactionsLayer bursts={bursts} onDone={(id) => setBursts((prev) => prev.filter((b) => b.id !== id))} />

          {/* overlays */}
          {source && !isFullscreen && !isYT ? (
            <View style={styles.titleOverlayRow} pointerEvents="box-none">
              <View style={styles.titleChip} pointerEvents="none">
                <Ionicons
                  name={
                    source.type === 'youtube'
                      ? 'logo-youtube'
                      : source.type === 'drive'
                      ? 'cloud-outline'
                      : source.type === 'local'
                      ? 'folder-open-outline'
                      : 'play-outline'
                  }
                  size={11}
                  color={C.amber}
                />
                <Text style={styles.titleChipText} numberOfLines={1}>
                  {source.title || sourceLabel(source)}
                </Text>
              </View>
              {isLocal && localStatus ? (
                <View style={styles.modePill} pointerEvents="none">
                  <Text style={styles.modePillText} numberOfLines={1}>
                    {localStatus}
                  </Text>
                </View>
              ) : null}
              {isDrive && driveStatus && driveMode === 'direct' ? (
                <View style={styles.modePill} pointerEvents="none">
                  <Text style={styles.modePillText} numberOfLines={1}>
                    {driveStatus}
                  </Text>
                </View>
              ) : null}
              {isDrive && driveMode === 'embed' ? (
                <Pressable
                  style={styles.modePill}
                  onPress={() => {
                    setVideoError(false);
                    setReady(false);
                    setDriveMode('direct');
                  }}
                >
                  <Ionicons name="refresh" size={11} color={C.sky} />
                  <Text style={styles.modePillText} numberOfLines={1}>
                    {Platform.OS === 'web' ? 'Preview · Retry Direct' : 'Drive Embed · Direct'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <View style={styles.playerTopRight} pointerEvents="box-none">
            {!isYT ? (
              <Pressable
                style={styles.playerCtrlPill}
                onPress={() => setQualityOpen((v) => !v)}
              >
                <Ionicons name="options-outline" size={12} color={C.amber} />
                <Text style={styles.playerCtrlText}>
                  {videoQuality === 'auto'
                    ? 'Auto'
                    : videoQuality === 'hd1080'
                    ? '1080p'
                    : videoQuality === 'hd720'
                    ? '720p'
                    : videoQuality === 'large'
                    ? '480p'
                    : videoQuality === 'medium'
                    ? '360p'
                    : '240p'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable style={styles.playerCtrlPill} onPress={toggleFullscreen}>
              <Ionicons name={isFullscreen ? 'contract-outline' : 'expand-outline'} size={13} color={C.text} />
            </Pressable>
          </View>

          {qualityOpen ? (
            <View style={styles.qualityMenu}>
              {(
                [
                  { key: 'auto', label: 'Auto' },
                  { key: 'hd1080', label: '1080p HD' },
                  { key: 'hd720', label: '720p HD' },
                  { key: 'large', label: '480p' },
                  { key: 'medium', label: '360p' },
                  { key: 'small', label: '240p (Low)' },
                ] as const
              ).map((opt) => (
                <Pressable
                  key={opt.key}
                  style={[styles.qualityItem, videoQuality === opt.key && styles.qualityItemActive]}
                  onPress={() => applyQuality(opt.key)}
                >
                  <Text style={[styles.qualityItemText, videoQuality === opt.key && { color: '#1D1406', fontWeight: '800' }]}>
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {/* Bottom-inside-player Friends & Video/Voice call PiP overlay */}
          <View
            style={[
              styles.friendsOverlay,
              isFullscreen && { bottom: 14, maxWidth: '74%' },
            ]}
            pointerEvents="box-none"
          >
            {voiceState.error ? (
              <View style={styles.callErrPill} pointerEvents="none">
                <Ionicons name="alert-circle" size={12} color={C.red} />
                <Text style={styles.callErrText} numberOfLines={1}>
                  {voiceState.error}
                </Text>
              </View>
            ) : null}
            <View style={styles.friendsOverlayRow} pointerEvents="box-none">
              <View style={styles.friendsCallDock}>
                <Pressable
                  style={styles.friendsMinBtn}
                  onPress={() => setFriendsExpanded((v) => !v)}
                  accessibilityLabel={friendsExpanded ? 'Minimize call overlay' : 'Expand call overlay'}
                >
                  <Ionicons
                    name={friendsExpanded ? 'chevron-down' : 'chevron-up'}
                    size={14}
                    color={C.text}
                  />
                </Pressable>
                <Pressable
                  style={[
                    styles.friendsCtrlBtn,
                    voiceState.joined && !voiceState.muted
                      ? styles.friendsCtrlMicLive
                      : styles.friendsCtrlMicMuted,
                  ]}
                  onPress={() =>
                    voiceState.joined ? voice.setMuted(!voiceState.muted) : void voice.join()
                  }
                  accessibilityLabel={
                    voiceState.joined && !voiceState.muted ? 'Mute microphone' : 'Unmute microphone'
                  }
                >
                  <Ionicons
                    name={voiceState.joined && !voiceState.muted ? 'mic' : 'mic-off'}
                    size={13}
                    color={voiceState.joined && !voiceState.muted ? C.green : C.red}
                  />
                </Pressable>
                <Pressable
                  style={[
                    styles.friendsCtrlBtn,
                    voiceState.camOn && styles.friendsCtrlCamLive,
                    voiceState.camBusy && { opacity: 0.55 },
                  ]}
                  disabled={voiceState.camBusy}
                  onPress={() => void voice.toggleCamera()}
                  accessibilityLabel={voiceState.camOn ? 'Turn camera off' : 'Turn camera on'}
                >
                  <Ionicons
                    name={voiceState.camOn ? 'videocam' : 'videocam-off'}
                    size={13}
                    color={voiceState.camOn ? C.amber : C.sub}
                  />
                </Pressable>
                {voiceState.camOn ? (
                  <Pressable
                    style={[
                      styles.friendsCtrlBtn,
                      voiceState.camBusy && { opacity: 0.55 },
                    ]}
                    disabled={voiceState.camBusy}
                    onPress={() => void voice.flipCamera()}
                    accessibilityLabel="Flip camera"
                  >
                    <Ionicons name="camera-reverse-outline" size={13} color={C.text} />
                  </Pressable>
                ) : null}
              </View>

              {friendsExpanded ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.friendsScroll}
                  contentContainerStyle={styles.friendsScrollContent}
                >
                  {participants.map((p) => {
                    const isMe = p.id === me;
                    const v: VoicePeerState | undefined = isMe ? undefined : voiceState.peers[p.id];
                    const speaking = isMe ? voiceState.localSpeaking : v?.speaking ?? false;
                    const muted = isMe ? (!voiceState.joined || voiceState.muted) : v?.muted ?? false;
                    const camOn = isMe ? voiceState.camOn : Boolean(v?.camOn);
                    const streamUrl = isMe ? voiceState.localStreamUrl : v?.streamUrl ?? null;
                    const webStream = isMe ? voiceState.localWebStream : v?.webStream ?? null;
                    const zOrder: 1 | 2 = isYT || (isDrive && driveMode === 'embed') ? 2 : 1;
                    const hideVideo = inviteOpen || changeOpen || qualityOpen;
                    const handleTilePress = camOn
                      ? () => setExpandedCamId((cur) => (cur === p.id ? null : p.id))
                      : isMe
                      ? () => (voiceState.joined ? voice.setMuted(!voiceState.muted) : void voice.join())
                      : undefined;

                    return (
                      <CamBubbleView
                        key={p.id}
                        name={p.name}
                        color={p.color}
                        isMe={isMe}
                        isHost={p.isHost}
                        speaking={speaking}
                        muted={muted}
                        camOn={camOn}
                        mirror={isMe && voiceState.facing === 'user'}
                        streamUrl={streamUrl}
                        webStream={webStream}
                        zOrder={zOrder}
                        hideVideo={hideVideo}
                        expanded={camOn && expandedCamId === p.id}
                        onPress={handleTilePress}
                      />
                    );
                  })}
                </ScrollView>
              ) : (
                <Pressable style={styles.friendsCollapsedPill} onPress={() => setFriendsExpanded(true)}>
                  <Text style={styles.friendsCollapsedText}>
                    {participants.length} {participants.length === 1 ? 'friend' : 'friends'}
                    {voiceState.camOn || Object.values(voiceState.peers).some((p) => p.camOn)
                      ? ' · Cam'
                      : ''}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>

          {!ready && source && !videoError && !(isLocal && !isHost) ? (
            <View style={styles.buffering} pointerEvents="none">
              <View style={styles.bufferingBox}>
                <Ionicons name="sync-outline" size={22} color={C.amber} />
                <Text style={styles.bufferingText}>Buffering…</Text>
              </View>
            </View>
          ) : null}

          {videoError ? (
            <View style={styles.buffering}>
              <View style={[styles.bufferingBox, { paddingHorizontal: 16, height: 'auto', paddingVertical: 10 }]}>
                <Ionicons name="warning-outline" size={20} color={C.red} />
                <Text style={[styles.bufferingText, { color: C.red, textAlign: 'center', flexShrink: 1 }]}>
                  {source?.type === 'drive'
                    ? "Couldn't load this video — check Drive sharing permissions."
                    : "Couldn't load this video"}
                </Text>
                <Pressable
                  onPress={() => {
                    setVideoError(false);
                    setReady(false);
                    if (source?.type === 'drive') {
                      setDriveMode(driveMode === 'direct' ? 'embed' : 'direct');
                    } else if (!isLocal && source) {
                      void playerRef.current?.replaceAsync({ uri: source.src });
                    }
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: R.pill, backgroundColor: 'rgba(255,255,255,0.12)' }}
                >
                  <Text style={{ color: C.amber, fontSize: 12, fontWeight: '800' }}>Retry</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {showTapHint ? (
            <Pressable
              style={styles.tapHint}
              onPress={() => {
                setTapDone(true);
                setAutoplayMuted(false);
                if (isYT) {
                  ytRef.current?.unMute();
                  if (playingRef.current) ytRef.current?.playVideo();
                } else if (isLocal) {
                  localRef.current?.unMute();
                } else if (playerRef.current) {
                  playerRef.current.muted = false;
                  if (playingRef.current) playerRef.current.play();
                }
              }}
            >
              <Ionicons name="volume-medium-outline" size={15} color="#1D1406" />
              <Text style={styles.tapHintText}>Tap to enable sound</Text>
            </Pressable>
          ) : null}
        </View>

          {!isFullscreen ? (
            <View style={[styles.loungeDockBar, { width: activeW, alignSelf: 'center' }]}>
              <View style={styles.loungeReactRow}>
                {QUICK_REACTIONS.map((emoji) => (
                  <Pressable key={emoji} style={styles.loungeReactBtn} onPress={() => sendReact(emoji)}>
                    <Text style={styles.loungeReactEmoji}>{emoji}</Text>
                  </Pressable>
                ))}
              </View>
              {!isHost ? (
                <Pressable style={styles.loungeSyncBtn} onPress={resync}>
                  <Ionicons name="sync-outline" size={12} color={C.amber} />
                  <Text style={styles.loungeSyncText}>Sync</Text>
                </Pressable>
              ) : (
                <Pressable style={styles.loungeSyncBtn} onPress={() => void copy(inviteLink, 'link')}>
                  <Ionicons name={copied === 'link' ? 'checkmark' : 'link-outline'} size={12} color={copied === 'link' ? C.green : C.amber} />
                  <Text style={[styles.loungeSyncText, copied === 'link' && { color: C.green }]}>
                    {copied === 'link' ? 'Copied' : 'Invite'}
                  </Text>
                </Pressable>
              )}
            </View>
          ) : null}
        </View>

        {/* chat panel: below on mobile, docked right in wide theater mode */}
        {!isFullscreen ? (
          <FadeInSection delay={90} style={isWideTheater ? styles.chatColWide : { flex: 1 }}>
            <View style={[styles.bottomPanel, styles.chatCardFrame]}>
              <View style={styles.panelBody}>
                <ChatPanel messages={messages} onSend={sendChat} onReact={sendReact} hideQuickRow />
              </View>
            </View>
          </FadeInSection>
        ) : null}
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
                {participants.map((p) => {
                  const isMe = p.id === me;
                  const pv = isMe ? undefined : voiceState.peers[p.id];
                  const camLive = isMe ? voiceState.camOn : Boolean(pv?.camOn);
                  const micLive = isMe ? voiceState.joined && !voiceState.muted : Boolean(pv?.joined && !pv?.muted);
                  return (
                    <View key={p.id} style={styles.personRow}>
                      <Avatar name={p.name} color={p.color} size={32} />
                      <Text style={styles.personName} numberOfLines={1}>
                        {p.name}
                        {isMe ? '  (you)' : ''}
                      </Text>
                      {camLive ? (
                        <View style={styles.personCamBadge}>
                          <Ionicons name="videocam" size={11} color={C.amber} />
                          <Text style={styles.personCamBadgeText}>CAM</Text>
                        </View>
                      ) : null}
                      <Ionicons
                        name={micLive ? 'mic' : 'mic-off'}
                        size={13}
                        color={micLive ? C.green : C.faint}
                      />
                      {p.isHost ? <Ionicons name="star" size={14} color={C.amber} /> : null}
                    </View>
                  );
                })}
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* change video modal */}
      <Modal visible={changeOpen} transparent animationType="slide" onRequestClose={() => setChangeOpen(false)}>
        <Pressable style={styles.modalScrim} onPress={() => setChangeOpen(false)}>
          <Pressable style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={T.h2}>Change stream</Text>
            <Text style={[T.small, { marginTop: 4 }]}>Update the video for everyone without leaving the room.</Text>

            <View style={styles.changeTabRow}>
              {(['youtube', 'drive', 'local'] as const).map((tab) => (
                <Pressable
                  key={tab}
                  style={[styles.changeTabBtn, changeTab === tab && styles.changeTabActive]}
                  onPress={() => {
                    setChangeTab(tab);
                    setChangeError(null);
                  }}
                >
                  <Text style={[styles.changeTabText, changeTab === tab && { color: '#1D1406' }]}>
                    {tab === 'youtube' ? 'YouTube' : tab === 'drive' ? 'Drive' : 'Local Play'}
                  </Text>
                </Pressable>
              ))}
            </View>

            {changeTab === 'local' ? (
              <PressScale onPress={() => void pickLocalForRoom()}>
                <View style={styles.changeLocalBtn}>
                  <Ionicons name="cloud-upload-outline" size={18} color="#1D1406" />
                  <Text style={styles.changeLocalText}>Pick video from device</Text>
                </View>
              </PressScale>
            ) : (
              <>
                <TextInput
                  style={styles.changeInput}
                  value={changeUrl}
                  onChangeText={setChangeUrl}
                  placeholder={changeTab === 'youtube' ? 'Paste YouTube URL or ID' : 'Paste public Google Drive link'}
                  placeholderTextColor={C.faint}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {changeError ? <Text style={styles.changeErr}>{changeError}</Text> : null}
                <PressScale onPress={() => void submitChangeVideo()}>
                  <View style={styles.changeLocalBtn}>
                    <Ionicons name="checkmark-circle-outline" size={18} color="#1D1406" />
                    <Text style={styles.changeLocalText}>Update Stream</Text>
                  </View>
                </PressScale>
                {changeTab === 'youtube' ? (
                  <View style={{ marginTop: 12, gap: 8 }}>
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                      <TextInput
                        style={[styles.changeInput, { flex: 1, marginBottom: 0 }]}
                        value={changeYtQuery}
                        onChangeText={setChangeYtQuery}
                        placeholder="Or search YouTube…"
                        placeholderTextColor={C.faint}
                      />
                      <PressScale onPress={() => void searchChangeYouTube(changeYtQuery)}>
                        <View style={styles.changeSearchBtn}>
                          <Ionicons name="search" size={16} color="#1D1406" />
                        </View>
                      </PressScale>
                    </View>
                    {changeYtSearching ? (
                      <Text style={[T.tiny, { textAlign: 'center' }]}>Searching…</Text>
                    ) : (
                      changeYtResults.map((item) => (
                        <Pressable
                          key={item.id}
                          style={styles.changeYtRow}
                          onPress={() => applyNewSource({ type: 'youtube', src: item.id, title: item.title })}
                        >
                          <Ionicons name="play-circle" size={18} color={C.amber} />
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: C.text, fontSize: 12, fontWeight: '700' }} numberOfLines={1}>
                              {item.title}
                            </Text>
                            <Text style={T.tiny} numberOfLines={1}>{item.uploader}</Text>
                          </View>
                        </Pressable>
                      ))
                    )}
                  </View>
                ) : null}
              </>
            )}

            <View style={styles.viewerCtrlRow}>
              <Text style={[T.small, { flex: 1 }]}>Allow viewers to control playback</Text>
              <PressScale
                onPress={() => {
                  const next = !viewerControls;
                  setViewerControls(next);
                  if (sourceRef.current) {
                    const updated = { ...sourceRef.current, viewerControls: next };
                    sourceRef.current = updated;
                    setSource(updated);
                    const now = Date.now();
                    lastHostCmdAtRef.current = now;
                    lastActionTsRef.current = now;
                    channel.publish({
                      t: 'state',
                      from: me,
                      playing: playingRef.current,
                      pos: positionRef.current,
                      ts: now,
                      src: updated,
                    });
                  }
                }}
              >
                <View style={[styles.roomSaverPill, viewerControls && styles.roomSaverPillOn]}>
                  <Text style={[styles.roomSaverText, viewerControls && { color: C.green }]}>
                    {viewerControls ? 'ON' : 'OFF'}
                  </Text>
                </View>
              </PressScale>
            </View>

            {source ? (
              <PressScale
                onPress={() => {
                  setSource(null);
                  sourceRef.current = null;
                  setPlaying(false);
                  playingRef.current = false;
                  setChangeOpen(false);
                  channel.publish({ t: 'state', from: me, playing: false, pos: 0, ts: Date.now(), src: null });
                }}
              >
                <View style={styles.removeVideoBtn}>
                  <Ionicons name="trash-outline" size={15} color={C.red} />
                  <Text style={styles.removeVideoText}>Remove Video</Text>
                </View>
              </PressScale>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/* ---------------- voice audio bar ---------------- */
function VoiceBar({
  me,
  participants,
  voiceState,
  onJoin,
  onLeave,
  onToggleMute,
  onToggleDeafen,
}: {
  me: string;
  participants: Participant[];
  voiceState: VoiceStateSnapshot;
  onJoin: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
}): React.JSX.Element {
  const activeSpeakers = participants.filter((p) => {
    if (p.id === me) return voiceState.joined;
    return voiceState.peers[p.id]?.joined;
  });

  const isConnected = voiceState.joined;
  const isMuted = !isConnected || voiceState.muted;

  return (
    <View style={[styles.voiceBar, isConnected && styles.voiceBarActive]}>
      <View style={styles.voiceLiveRow}>
        <View style={styles.voiceSpeakers}>
          <View style={[styles.voiceIconWrap, isConnected && { backgroundColor: 'rgba(52,211,153,0.14)' }]}>
            <Ionicons
              name={isMuted ? 'mic-off' : 'mic'}
              size={15}
              color={isConnected ? (isMuted ? C.red : C.green) : C.amber}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.voiceTitle} numberOfLines={1}>
              {isConnected
                ? `Voice live · ${activeSpeakers.length || 1} in call`
                : voiceState.joining
                ? 'Connecting voice…'
                : 'Voice ready · tap Unmute'}
            </Text>
            <Text style={styles.voiceSub} numberOfLines={1}>
              {voiceState.error
                ? voiceState.error
                : isMuted
                ? 'Mic muted — friends can still be heard'
                : 'Mic live — friends hear you'}
            </Text>
          </View>
        </View>
        <PressScale onPress={() => (isConnected ? onToggleMute() : onJoin())}>
          <View style={[styles.voiceJoinBtn, !isMuted && { backgroundColor: 'rgba(52,211,153,0.18)', borderWidth: 1, borderColor: C.green }]}>
            <Ionicons
              name={isMuted ? 'mic-off' : 'mic'}
              size={14}
              color={isMuted ? '#1D1406' : C.green}
              style={{ marginRight: 5 }}
            />
            <Text style={[styles.voiceJoinText, !isMuted && { color: C.green }]}>
              {isMuted ? 'Unmute' : 'Mute'}
            </Text>
          </View>
        </PressScale>
      </View>
    </View>
  );
}

/* ---------------- people list ---------------- */
function PeopleList({
  participants,
  me,
  hostOnline,
  voiceState,
  onInvite,
}: {
  participants: Participant[];
  me: string;
  hostOnline: boolean;
  voiceState: VoiceStateSnapshot;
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
      {participants.map((p) => {
        const isMe = p.id === me;
        const peerVoice = isMe ? undefined : voiceState.peers[p.id];
        const inVoice = isMe ? voiceState.joined : Boolean(peerVoice?.joined);
        const speaking = isMe ? voiceState.localSpeaking : Boolean(peerVoice?.speaking);
        const muted = isMe ? voiceState.muted : Boolean(peerVoice?.muted);
        return (
          <View key={p.id} style={[styles.personCard, speaking && styles.personCardSpeaking]}>
            <Avatar name={p.name} color={p.color} size={36} ring={p.isHost || speaking} />
            <View style={{ flex: 1 }}>
              <Text style={[T.h3, { fontSize: 14.5 }]} numberOfLines={1}>
                {p.name}
              </Text>
              <Text style={T.tiny}>
                {p.isHost ? 'HOST' : 'GUEST'}
                {isMe ? ' · YOU' : ''}
                {inVoice ? (muted ? ' · MIC MUTED' : speaking ? ' · SPEAKING' : ' · IN VOICE') : ''}
              </Text>
            </View>
            {inVoice ? (
              <Ionicons
                name={muted ? 'mic-off' : 'mic'}
                size={15}
                color={muted ? C.red : speaking ? C.green : C.amber}
                style={{ marginRight: p.isHost ? 6 : 0 }}
              />
            ) : null}
            {p.isHost ? <Ionicons name="star" size={15} color={C.amber} /> : null}
          </View>
        );
      })}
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
    width: '100%',
    maxWidth: 752,
    alignSelf: 'center',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  codeHeaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.28)',
    borderRadius: R.pill,
    paddingHorizontal: 16,
    height: 40,
    gap: 8,
  },
  codeHeaderPillCopied: {
    borderColor: 'rgba(74,222,156,0.5)',
    backgroundColor: 'rgba(16,40,28,0.85)',
  },
  codeHeaderText: { color: C.text, fontWeight: '800', fontSize: 15, letterSpacing: 3.5 },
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
  body: { flex: 1, paddingHorizontal: 16, paddingTop: 10, gap: 10, width: '100%', maxWidth: 752, alignSelf: 'center' },
  bodyWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
    maxWidth: 1180,
    gap: 16,
    paddingBottom: 14,
  },
  bodyFull: { paddingHorizontal: 0, paddingTop: 0, maxWidth: undefined, gap: 0 },
  playerStageWrap: { gap: 8 },
  playerStageWide: { flex: 1, minWidth: 0, justifyContent: 'flex-start' },
  playerStageFull: { ...ABS, zIndex: 999 },
  chatColWide: { width: 360, maxWidth: '36%', flexShrink: 0 },
  chatCardFrame: {
    backgroundColor: 'rgba(13,14,24,0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
    borderRadius: R.xl,
    paddingBottom: 0,
    overflow: 'hidden',
  },
  loungeDockBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: R.pill,
    backgroundColor: 'rgba(14,15,25,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  loungeReactRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  loungeReactBtn: {
    width: 30,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loungeReactEmoji: { fontSize: 15 },
  loungeSyncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 28,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.34)',
  },
  loungeSyncText: { color: C.amber, fontSize: 11, fontWeight: '800' },
  waitInviteBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 32,
    borderRadius: R.pill,
    backgroundColor: C.amber,
  },
  waitInviteText: { color: '#1D1406', fontSize: 12, fontWeight: '800' },
  playerCard: {
    borderRadius: R.xl,
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    overflow: 'hidden',
    alignSelf: 'center',
  },
  playerCardFull: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
    borderRadius: 0,
    borderWidth: 0,
    zIndex: 999,
  },
  playerFill: { ...ABS, width: '100%', height: '100%', backgroundColor: '#000' },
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
  titleOverlayRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    maxWidth: '68%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  titleChip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.62)',
    borderRadius: R.pill,
    paddingHorizontal: 10,
    height: 26,
  },
  titleChipText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  modePill: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(10,16,28,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.45)',
    borderRadius: R.pill,
    paddingHorizontal: 9,
    height: 26,
  },
  modePillText: { color: C.sky, fontSize: 10.5, fontWeight: '800' },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: R.pill,
    paddingHorizontal: 10,
    height: 26,
  },
  playerTopRight: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    zIndex: 20,
  },
  playerCtrlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    height: 24,
    borderRadius: R.pill,
    backgroundColor: 'rgba(10,10,16,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  playerCtrlText: { color: C.text, fontSize: 10.5, fontWeight: '700' },
  qualityMenu: {
    position: 'absolute',
    top: 40,
    right: 10,
    width: 120,
    borderRadius: R.m,
    backgroundColor: 'rgba(12,12,20,0.95)',
    borderWidth: 1,
    borderColor: C.border,
    padding: 4,
    gap: 2,
    zIndex: 30,
  },
  qualityItem: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  qualityItemActive: { backgroundColor: C.amber },
  qualityItemText: { color: C.text, fontSize: 12, fontWeight: '600' },
  friendsOverlay: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    maxWidth: '70%',
    gap: 5,
    zIndex: 20,
  },
  friendsOverlayRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  friendsCallDock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 3,
    borderRadius: R.pill,
    backgroundColor: 'rgba(10,10,16,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  friendsMinBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendsCtrlBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendsCtrlMicLive: {
    borderColor: 'rgba(52,211,153,0.48)',
    backgroundColor: 'rgba(16,40,28,0.9)',
  },
  friendsCtrlMicMuted: {
    borderColor: 'rgba(239,68,68,0.42)',
    backgroundColor: 'rgba(42,16,20,0.88)',
  },
  friendsCtrlCamLive: {
    borderColor: 'rgba(255,180,55,0.58)',
    backgroundColor: 'rgba(54,36,14,0.9)',
  },
  callErrPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: R.pill,
    backgroundColor: 'rgba(42,16,20,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.45)',
    maxWidth: 230,
  },
  callErrText: { color: C.red, fontSize: 10.5, fontWeight: '700' },
  personCamBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,180,55,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.4)',
  },
  personCamBadgeText: { color: C.amber, fontSize: 9.5, fontWeight: '800' },
  friendsScroll: {
    flexShrink: 1,
    flexGrow: 0,
  },
  friendsScrollContent: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  friendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: R.pill,
    backgroundColor: 'rgba(10,10,16,0.75)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    maxWidth: 105,
  },
  friendChipSpeaking: {
    borderColor: C.green,
    backgroundColor: 'rgba(16,40,28,0.85)',
  },
  friendName: { color: C.text, fontSize: 11, fontWeight: '600', maxWidth: 52 },
  friendCol: {
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: R.m,
    backgroundColor: 'rgba(10,10,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    minWidth: 44,
  },
  friendColSpeaking: {
    borderColor: C.green,
    backgroundColor: 'rgba(16,40,28,0.85)',
  },
  friendAvatarWrap: { position: 'relative' },
  hostStarBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: C.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mutedDotBadge: {
    position: 'absolute',
    bottom: -2,
    right: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: C.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendNameBelow: { color: C.text, fontSize: 9.5, fontWeight: '700', maxWidth: 48, textAlign: 'center' },
  viewerCtrlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  removeVideoBtn: {
    marginTop: 10,
    height: 40,
    borderRadius: R.pill,
    backgroundColor: 'rgba(239,68,68,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.35)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  removeVideoText: { color: C.red, fontSize: 13, fontWeight: '700' },
  friendsCollapsedPill: {
    paddingHorizontal: 9,
    height: 26,
    borderRadius: R.pill,
    backgroundColor: 'rgba(10,10,16,0.75)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    justifyContent: 'center',
  },
  friendsCollapsedText: { color: C.sub, fontSize: 11, fontWeight: '600' },
  playerMuteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 28,
    borderRadius: R.pill,
    backgroundColor: 'rgba(10,10,16,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.4)',
  },
  playerMuteBtnLive: {
    borderColor: 'rgba(52,211,153,0.45)',
    backgroundColor: 'rgba(16,40,28,0.86)',
  },
  playerMuteText: { fontSize: 11, fontWeight: '700' },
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
  controlFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  controlCaption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  controlCaptionText: { color: C.faint, fontSize: 11, fontWeight: '600', flexShrink: 1 },
  roomSaverPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 24,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: C.border,
  },
  roomSaverPillOn: {
    backgroundColor: 'rgba(74,222,156,0.14)',
    borderColor: 'rgba(74,222,156,0.4)',
  },
  roomSaverText: { color: C.faint, fontSize: 10.5, fontWeight: '700' },
  exitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: R.pill,
    backgroundColor: 'rgba(239,68,68,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.35)',
  },
  exitBtnText: { color: C.red, fontSize: 12, fontWeight: '700' },
  changeTabRow: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 12 },
  changeTabBtn: {
    flex: 1,
    height: 34,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: C.border,
  },
  changeTabActive: { backgroundColor: C.amber, borderColor: C.amber },
  changeTabText: { color: C.text, fontSize: 12, fontWeight: '700' },
  changeInput: {
    height: 44,
    borderRadius: R.m,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    color: C.text,
    paddingHorizontal: 12,
    fontSize: 13,
    marginBottom: 12,
  },
  changeErr: { color: C.red, fontSize: 12, marginBottom: 8 },
  changeLocalBtn: {
    height: 44,
    borderRadius: R.pill,
    backgroundColor: C.amber,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  changeLocalText: { color: '#1D1406', fontSize: 13.5, fontWeight: '800' },
  changeSearchBtn: {
    width: 44,
    height: 44,
    borderRadius: R.m,
    backgroundColor: C.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeYtRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: R.m,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: C.border,
  },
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
  personCardSpeaking: {
    borderColor: 'rgba(74,222,156,0.55)',
    backgroundColor: 'rgba(74,222,156,0.08)',
  },
  voiceBar: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: R.l,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  voiceBarActive: {
    borderColor: 'rgba(74,222,156,0.35)',
    backgroundColor: 'rgba(74,222,156,0.06)',
  },
  voiceIdleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  voiceIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceTitle: { color: C.text, fontSize: 13, fontWeight: '700' },
  voiceSub: { color: C.faint, fontSize: 11, fontWeight: '500', marginTop: 1 },
  voiceJoinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.amber,
    borderRadius: R.pill,
    paddingHorizontal: 13,
    height: 34,
  },
  voiceJoinText: { color: '#1D1406', fontSize: 12.5, fontWeight: '800' },
  voiceLiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  voiceSpeakers: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  voiceAvatarChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: R.pill,
    paddingLeft: 3,
    paddingRight: 8,
    paddingVertical: 3,
    maxWidth: 120,
  },
  voiceAvatarSpeaking: {
    borderColor: C.green,
    backgroundColor: 'rgba(74,222,156,0.14)',
  },
  voiceChipName: { color: C.text, fontSize: 11.5, fontWeight: '700', flexShrink: 1 },
  voiceControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  voiceCtrlBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.panelStrong,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceCtrlMuted: {
    borderColor: 'rgba(255,107,129,0.45)',
    backgroundColor: 'rgba(255,107,129,0.15)',
  },
  voiceCtrlLeave: {
    backgroundColor: C.red,
    borderColor: C.red,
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
