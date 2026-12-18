import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { C, R, T } from '../theme';
import { StackScreenProps } from '../lib/nav';
import { useSettings } from '../lib/settings';
import {
  Badge,
  Btn,
  Card,
  FadeInSection,
  IconButton,
  Input,
  PressScale,
  Segmented,
  Spinner,
} from '../components/ui';
import { Backdrop } from '../components/Backdrop';
import {
  driveDirectUrl,
  formatBytes,
  makePin,
  makeRoomCode,
  parseMediaInput,
  sourceLabel,
  youTubeThumb,
} from '../lib/utils';
import { resolvePlayableDriveUrl } from '../lib/drive';
import { MediaSource, SourceType } from '../lib/types';
import { ensureAccessToken } from '../lib/google';

type Props = StackScreenProps<'CreateRoom'>;
type Tab = 'youtube' | 'drive' | 'local' | 'url';

interface PickedLocalVideo {
  uri: string;
  name: string;
  size?: number;
  mimeType?: string;
}

export function CreateRoomScreen({ navigation, route }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { settings, drive, upsertRecent } = useSettings();

  const initialTab: Tab =
    route.params?.tab === 'drive' ? 'drive' : route.params?.tab === 'local' ? 'local' : 'youtube';

  const [tab, setTab] = useState<Tab>(initialTab);
  const [urlText, setUrlText] = useState('');
  const [ytBrowserOpen, setYtBrowserOpen] = useState(false);
  const [ytQuery, setYtQuery] = useState('');
  const [ytResults, setYtResults] = useState<Array<{ id: string; title: string; uploader: string; thumb: string }>>([]);
  const [ytSearching, setYtSearching] = useState(false);
  const [ytSearchErr, setYtSearchErr] = useState<string | null>(null);

  const searchYouTube = async (q: string) => {
    const query = q.trim();
    if (!query) return;
    setYtSearching(true);
    setYtSearchErr(null);
    const endpoints = [
      `https://pipedapi.kavin.rocks/search?q=${encodeURIComponent(query)}&filter=videos`,
      `https://api.piped.private.coffee/search?q=${encodeURIComponent(query)}&filter=videos`,
    ];
    for (const url of endpoints) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const data = (await res.json()) as { items?: Array<{ url?: string; title?: string; uploaderName?: string; thumbnail?: string }> };
        const list = (data.items ?? [])
          .map((item) => {
            const match = item.url?.match(/v=([a-zA-Z0-9_-]{11})/);
            if (!match) return null;
            return {
              id: match[1],
              title: item.title || 'YouTube Video',
              uploader: item.uploaderName || 'YouTube',
              thumb: item.thumbnail || youTubeThumb(match[1]),
            };
          })
          .filter((x): x is { id: string; title: string; uploader: string; thumb: string } => x !== null);
        setYtResults(list);
        setYtSearching(false);
        return;
      } catch {
        /* try next endpoint */
      }
    }
    setYtSearching(false);
    setYtSearchErr('Search unavailable right now — you can paste any YouTube link directly.');
  };
  const [title, setTitle] = useState('');
  const [focused, setFocused] = useState<string | null>(null);
  const [pinOn, setPinOn] = useState(false);
  const [pin, setPin] = useState(makePin());
  const [code] = useState(makeRoomCode());
  const [localVideo, setLocalVideo] = useState<PickedLocalVideo | null>(null);
  const [picking, setPicking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = useMemo(
    () => (tab === 'youtube' || tab === 'drive' ? parseMediaInput(tab, urlText) : null),
    [tab, urlText]
  );

  const canStart =
    !starting && ((tab !== 'local' && parsed?.ok) || (tab === 'local' && !!localVideo));

  const resolvedTitle = useMemo(() => {
    if (title.trim()) return title.trim();
    if (tab === 'local' && localVideo) {
      return localVideo.name.replace(/\.[^/.]+$/, '');
    }
    if (tab === 'youtube') return 'YouTube watch party';
    if (tab === 'drive') return 'Drive movie night';
    return 'Local watch party';
  }, [title, tab, localVideo]);

  const paste = async (): Promise<void> => {
    try {
      const s = await Clipboard.getStringAsync();
      if (s) setUrlText(s.trim());
    } catch {
      /* clipboard unavailable */
    }
  };

  const pickLocalVideo = async (): Promise<void> => {
    setError(null);
    setPicking(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'video/*',
        copyToCacheDirectory: false,
        base64: false,
        multiple: false,
      });
      if (res.canceled || !res.assets || res.assets.length === 0) {
        setPicking(false);
        return;
      }
      const asset = res.assets[0];
      let playableUri = asset.uri;
      if (Platform.OS === 'web' && asset.file && typeof URL !== 'undefined') {
        playableUri = URL.createObjectURL(asset.file);
      }
      setLocalVideo({
        uri: playableUri,
        name: asset.name || 'Local video.mp4',
        size: asset.size ?? asset.file?.size,
        mimeType: asset.mimeType ?? asset.file?.type ?? 'video/mp4',
      });
    } catch {
      setError('Could not open device video picker.');
    } finally {
      setPicking(false);
    }
  };

  const start = async (): Promise<void> => {
    if (!canStart) return;
    setStarting(true);
    setError(null);
    try {
      let source: MediaSource;
      if (tab === 'local' && localVideo) {
        source = {
          type: 'local',
          src: localVideo.uri,
          title: resolvedTitle,
          fileName: localVideo.name,
          fileSize: localVideo.size,
          mimeType: localVideo.mimeType,
        };
      } else if (tab === 'youtube' && parsed?.ok) {
        source = { type: 'youtube', src: parsed.src!, title: resolvedTitle };
      } else if (tab === 'drive' && parsed?.ok && parsed.id) {
        let token: string | null = null;
        if (drive.connected) {
          const clientId =
            Platform.OS === 'web' && settings.driveWebId ? settings.driveWebId : settings.driveNativeId;
          token = await ensureAccessToken(clientId);
        }
        const resolved = await resolvePlayableDriveUrl(parsed.id, token);
        source = {
          type: 'drive',
          src: resolved.streamUrl || driveDirectUrl(parsed.id, token),
          driveId: parsed.id,
          title: resolvedTitle,
        };
      } else {
        setStarting(false);
        return;
      }

      upsertRecent({
        code,
        pin: pinOn ? pin : undefined,
        title: source.title,
        role: 'host',
        sourceType: source.type,
        source,
        at: Date.now(),
      });
      navigation.replace('Room', {
        code,
        pin: pinOn ? pin : undefined,
        role: 'host',
        source,
      });
    } catch {
      setStarting(false);
      setError('Could not prepare that source. Try again.');
    }
  };

  return (
    <View style={styles.root}>
      <Backdrop />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={{
            paddingTop: insets.top + 10,
            paddingBottom: 40,
            paddingHorizontal: 20,
            gap: 16,
            maxWidth: 752,
            width: '100%',
            alignSelf: 'center',
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topRow}>
            <IconButton icon="chevron-back" onPress={() => navigation.goBack()} />
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={T.h1}>Start a room</Text>
            </View>
            <View style={{ width: 40 }} />
          </View>

          <FadeInSection delay={40}>
            <Segmented
              value={tab}
              onChange={(t) => {
                setTab(t);
                setError(null);
              }}
              options={[
                { key: 'youtube', label: 'YouTube', icon: 'logo-youtube' },
                { key: 'drive', label: 'Drive', icon: 'cloud-outline' },
                { key: 'url', label: 'IPTV / URL', icon: 'radio-outline' },
                { key: 'local', label: 'Local Play', icon: 'folder-open-outline' },
              ]}
            />
          </FadeInSection>

          <FadeInSection delay={100}>
            {tab !== 'local' ? (
              <Card style={{ gap: 12 }}>
                <View style={styles.rowSpread}>
                  <Text style={T.h3}>
                    {tab === 'youtube' ? 'YouTube link' : tab === 'drive' ? 'Google Drive link' : 'IPTV / Stream URL'}
                  </Text>
                  <Badge
                    text={tab === 'youtube' ? 'No sign-in needed' : tab === 'drive' ? 'Public & Private' : 'HLS · M3U8 · MP4'}
                    tone={tab === 'youtube' ? 'green' : 'amber'}
                  />
                </View>
                <Input
                  value={urlText}
                  onChangeText={(t) => setUrlText(t)}
                  placeholder={
                    tab === 'youtube'
                      ? 'https://youtube.com/watch?v=…'
                      : tab === 'drive'
                      ? 'https://drive.google.com/file/d/…/view'
                      : 'https://example.com/live/stream.m3u8'
                  }
                  icon="link-outline"
                  keyboardType="url"
                  onFocus={() => setFocused('url')}
                  onBlur={() => setFocused(null)}
                  focused={focused === 'url' && !!urlText}
                />
                <View style={styles.rowSpread}>
                  <PressScale onPress={paste}>
                    <View style={styles.pasteBtn}>
                      <Ionicons name="clipboard-outline" size={13} color={C.amber} style={{ marginRight: 6 }} />
                      <Text style={styles.pasteText}>Paste</Text>
                    </View>
                  </PressScale>
                  {tab === 'youtube' ? (
                    <PressScale
                      onPress={() => {
                        setYtSearchErr(null);
                        setYtBrowserOpen(true);
                      }}
                    >
                      <View style={styles.ytPlayBtn}>
                        <Ionicons name="logo-youtube" size={14} color="#FF3B30" style={{ marginRight: 6 }} />
                        <Text style={styles.ytPlayText}>YouTube Play</Text>
                      </View>
                    </PressScale>
                  ) : null}
                  {urlText && parsed ? (
                    parsed.ok ? (
                      <Badge text="Link looks good" tone="green" dot />
                    ) : (
                      <Badge text={parsed.error ?? 'Invalid link'} tone="red" />
                    )
                  ) : null}
                </View>

                {parsed?.ok && tab === 'youtube' && parsed.id ? (
                  settings.dataSaver ? (
                    <View style={styles.saverPreview}>
                      <Ionicons name="leaf" size={15} color={C.green} />
                      <Text style={[T.small, { color: C.green, flex: 1 }]}>
                        Data Saver ON — thumbnail skipped & YouTube quality capped to save data.
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.preview}>
                      <Image
                        source={{ uri: youTubeThumb(parsed.id) }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        transition={200}
                      />
                      <View style={styles.previewShade} />
                      <View style={styles.previewBadge}>
                        <Ionicons name="logo-youtube" size={13} color="#fff" />
                        <Text style={styles.previewBadgeText}>Ready to stream</Text>
                      </View>
                    </View>
                  )
                ) : null}

                {parsed?.hint ? <Text style={styles.hint}>{parsed.hint}</Text> : null}

                {tab === 'drive' ? (
                  <Card glow style={{ padding: 13 }}>
                    <View style={styles.rowSpread}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={[T.small, { color: C.text, fontWeight: '700' }]}>
                          {drive.connected
                            ? `Google connected · ${drive.email ?? 'account'}`
                            : 'Public Drive videos stream with auto-fallback'}
                        </Text>
                        <Text style={[T.small, { marginTop: 3 }]}>
                          {drive.connected
                            ? 'Both public & private files stream smoothly.'
                            : 'Supports direct sync stream + Google Drive embedded player fallback automatically.'}
                        </Text>
                      </View>
                      <Ionicons
                        name={drive.connected ? 'checkmark-circle' : 'cloud-done-outline'}
                        size={20}
                        color={drive.connected ? C.green : C.sky}
                      />
                    </View>
                  </Card>
                ) : null}
              </Card>
            ) : (
              <Card style={{ gap: 14 }}>
                <View style={styles.rowSpread}>
                  <Text style={T.h3}>Local Play</Text>
                  <Badge text="Device Video" tone="amber" />
                </View>
                <Text style={T.small}>
                  Pick any video saved on your device (MP4, WebM, MOV, MKV). It plays immediately with zero upload wait.
                </Text>

                <PressScale onPress={() => void pickLocalVideo()} disabled={picking}>
                  <View style={[styles.dropzone, localVideo && styles.dropzoneActive]}>
                    <View style={styles.dropIcon}>
                      <Ionicons
                        name={localVideo ? 'film' : 'cloud-upload-outline'}
                        size={24}
                        color="#1D1406"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[T.h3, { color: C.text }]} numberOfLines={1}>
                        {picking
                          ? 'Opening device picker…'
                          : localVideo
                          ? localVideo.name
                          : 'Pick video from device'}
                      </Text>
                      <Text style={[T.small, { marginTop: 2 }]} numberOfLines={1}>
                        {localVideo
                          ? `${formatBytes(localVideo.size)} · Tap to change file`
                          : 'Tap to browse your gallery or files'}
                      </Text>
                    </View>
                    <Ionicons
                      name={localVideo ? 'checkmark-circle' : 'chevron-forward'}
                      size={20}
                      color={localVideo ? C.green : C.faint}
                    />
                  </View>
                </PressScale>

                <View style={styles.localTip}>
                  <Ionicons name="radio-outline" size={15} color={C.violet} />
                  <Text style={[T.tiny, { flex: 1, color: C.sub, lineHeight: 16 }]}>
                    {Platform.OS === 'web'
                      ? 'Streams live peer-to-peer to friends who join your room via WebRTC.'
                      : 'Plays locally via ExoPlayer with zero buffering or mobile data usage.'}
                  </Text>
                </View>
              </Card>
            )}
          </FadeInSection>

          <FadeInSection delay={160}>
            <Card style={{ gap: 12 }}>
              <Text style={T.h3}>Room details</Text>
              <Input
                value={title}
                onChangeText={setTitle}
                placeholder={`Title · default “${resolvedTitle}”`}
                icon="film-outline"
                onFocus={() => setFocused('title')}
                onBlur={() => setFocused(null)}
                focused={focused === 'title'}
                maxLength={60}
              />
              <View style={styles.rowSpread}>
                <PressScale onPress={() => setPinOn((v) => !v)}>
                  <View style={[styles.pinToggle, pinOn && styles.pinToggleOn]}>
                    <Ionicons
                      name={pinOn ? 'checkbox' : 'square-outline'}
                      size={18}
                      color={pinOn ? C.amber : C.faint}
                      style={{ marginRight: 9 }}
                    />
                    <Text style={[styles.pinToggleText, pinOn && { color: C.text }]}>Require PIN to join</Text>
                  </View>
                </PressScale>
                {pinOn ? (
                  <PressScale onPress={() => setPin(makePin())}>
                    <View style={styles.pinChip}>
                      <Text style={styles.pinText}>{pin}</Text>
                      <Ionicons name="refresh" size={13} color={C.amber} style={{ marginLeft: 7 }} />
                    </View>
                  </PressScale>
                ) : null}
              </View>
              <View style={styles.codeRow}>
                <View>
                  <Text style={T.tiny}>YOUR ROOM CODE</Text>
                  <Text style={styles.codeBig}>{code}</Text>
                </View>
                <PressScale
                  onPress={() => {
                    void Clipboard.setStringAsync(code);
                  }}
                >
                  <View style={styles.copyBtn}>
                    <Ionicons name="copy-outline" size={15} color={C.amber} style={{ marginRight: 6 }} />
                    <Text style={styles.copyText}>Copy</Text>
                  </View>
                </PressScale>
              </View>
            </Card>
          </FadeInSection>

          {error ? <Badge text={error} tone="red" /> : null}

          <FadeInSection delay={220}>
            <View style={styles.startWrap}>
              <Btn
                label={starting ? 'Opening room…' : `Start room · ${resolvedTitle.slice(0, 22)}`}
                icon="play"
                size="lg"
                disabled={!canStart}
                loading={starting}
                onPress={() => void start()}
              />
              {starting ? <Spinner size="small" /> : null}
            </View>
          </FadeInSection>
          <Text style={[T.tiny, { textAlign: 'center', letterSpacing: 1 }]}>
            {sourceLabel({ type: tab as SourceType, src: '', title: '' })} · ROOM {code}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={ytBrowserOpen} animationType="slide" onRequestClose={() => setYtBrowserOpen(false)}>
        <View style={[styles.root, { paddingTop: insets.top }]}>
          <Backdrop />
          <View style={styles.ytModalHeader}>
            <IconButton icon="close" onPress={() => setYtBrowserOpen(false)} />
            <Text style={T.h3}>YouTube Play</Text>
            <View style={{ width: 40 }} />
          </View>
          <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 10, maxWidth: 752, width: '100%', alignSelf: 'center', flex: 1 }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Input
                  value={ytQuery}
                  onChangeText={setYtQuery}
                  placeholder="Search YouTube videos…"
                  icon="search-outline"
                  returnKey="search"
                />
              </View>
              <PressScale onPress={() => void searchYouTube(ytQuery)}>
                <View style={styles.ytUseBtn}>
                  <Text style={styles.ytUseText}>Search</Text>
                </View>
              </PressScale>
            </View>
            {ytSearching ? (
              <View style={{ alignItems: 'center', paddingTop: 32 }}>
                <Spinner />
                <Text style={[T.small, { marginTop: 10 }]}>Searching YouTube…</Text>
              </View>
            ) : ytSearchErr ? (
              <Text style={[T.small, { color: C.red, textAlign: 'center', marginTop: 20 }]}>{ytSearchErr}</Text>
            ) : (
              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10, paddingBottom: 30 }}>
                {ytResults.map((item) => (
                  <PressScale
                    key={item.id}
                    onPress={() => {
                      setUrlText(`https://youtube.com/watch?v=${item.id}`);
                      if (!title.trim()) setTitle(item.title);
                      setYtBrowserOpen(false);
                    }}
                  >
                    <View style={styles.ytResultCard}>
                      <Image source={{ uri: item.thumb }} style={styles.ytResultThumb} contentFit="cover" />
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={[T.h3, { fontSize: 13.5 }]} numberOfLines={2}>
                          {item.title}
                        </Text>
                        <Text style={T.tiny} numberOfLines={1}>
                          {item.uploader}
                        </Text>
                      </View>
                      <Ionicons name="play-circle" size={24} color={C.amber} />
                    </View>
                  </PressScale>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  rowSpread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pasteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 30,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,180,55,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.3)',
  },
  pasteText: { color: C.amber, fontSize: 12, fontWeight: '700' },
  hint: { color: C.faint, fontSize: 12, lineHeight: 17, fontWeight: '500' },
  saverPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(74,222,156,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(74,222,156,0.3)',
    borderRadius: R.m,
    padding: 12,
  },
  preview: {
    height: 150,
    borderRadius: R.m,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: C.border,
  },
  previewShade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  previewBadge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: R.pill,
    paddingHorizontal: 10,
    height: 26,
  },
  previewBadgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  dropzone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: R.l,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,180,55,0.38)',
    backgroundColor: 'rgba(255,180,55,0.06)',
  },
  dropzoneActive: {
    borderStyle: 'solid',
    borderColor: 'rgba(74,222,156,0.5)',
    backgroundColor: 'rgba(74,222,156,0.08)',
  },
  dropIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: C.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  localTip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(167,139,250,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.25)',
    borderRadius: R.m,
    padding: 11,
  },
  pinToggle: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  pinToggleOn: {},
  pinToggleText: { color: C.sub, fontSize: 14, fontWeight: '600' },
  pinChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.4)',
    borderRadius: R.m,
    paddingHorizontal: 12,
    height: 36,
  },
  pinText: { color: C.amber, fontWeight: '800', letterSpacing: 4, fontSize: 14 },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    backgroundColor: C.panelStrong,
    borderRadius: R.m,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  codeBig: { color: C.text, fontSize: 22, fontWeight: '800', letterSpacing: 5, marginTop: 2 },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 34,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.35)',
  },
  copyText: { color: C.amber, fontWeight: '800', fontSize: 12.5 },
  startWrap: { gap: 10 },
  ytPlayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 32,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,59,48,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,59,48,0.35)',
  },
  ytPlayText: { color: C.text, fontWeight: '700', fontSize: 12 },
  ytModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  ytUseBtn: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: R.pill,
    backgroundColor: C.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ytUseText: { color: '#1D1406', fontWeight: '800', fontSize: 12.5 },
  ytResultCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: R.m,
    backgroundColor: C.panelStrong,
    borderWidth: 1,
    borderColor: C.border,
  },
  ytResultThumb: { width: 96, height: 54, borderRadius: 8, backgroundColor: '#000' },
});
