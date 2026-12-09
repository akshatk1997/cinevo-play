import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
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
  makePin,
  makeRoomCode,
  parseMediaInput,
  SAMPLES,
  sourceLabel,
  youTubeThumb,
} from '../lib/utils';
import { MediaSource, SourceType } from '../lib/types';
import { ensureAccessToken } from '../lib/google';

type Props = StackScreenProps<'CreateRoom'>;

type Tab = SourceType | 'instant';

export function CreateRoomScreen({ navigation, route }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { settings, drive, upsertRecent } = useSettings();

  const [tab, setTab] = useState<Tab>(route.params?.tab ?? 'youtube');
  const [urlText, setUrlText] = useState('');
  const [title, setTitle] = useState('');
  const [focused, setFocused] = useState<string | null>(null);
  const [pinOn, setPinOn] = useState(false);
  const [pin, setPin] = useState(makePin());
  const [code] = useState(makeRoomCode());
  const [sampleId, setSampleId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = useMemo(
    () => (tab === 'youtube' || tab === 'drive' || tab === 'url' ? parseMediaInput(tab, urlText) : null),
    [tab, urlText]
  );

  const sample = SAMPLES.find((s) => s.id === sampleId) ?? null;
  const canStart =
    !starting && ((tab !== 'instant' && parsed?.ok) || (tab === 'instant' && !!sample));

  const resolvedTitle = useMemo(() => {
    if (title.trim()) return title.trim();
    if (tab === 'instant' && sample) return sample.title;
    if (tab === 'youtube') return 'YouTube watch party';
    if (tab === 'drive') return 'Drive movie night';
    return 'Watch party';
  }, [title, tab, sample]);

  const paste = async (): Promise<void> => {
    try {
      const s = await Clipboard.getStringAsync();
      if (s) setUrlText(s.trim());
    } catch {
      /* clipboard unavailable */
    }
  };

  const start = async (): Promise<void> => {
    if (!canStart) return;
    setStarting(true);
    setError(null);
    try {
      let source: MediaSource;
      if (tab === 'instant' && sample) {
        source = { type: 'url', src: sample.video, title: sample.title };
      } else if (tab === 'youtube' && parsed?.ok) {
        source = { type: 'youtube', src: parsed.src!, title: resolvedTitle };
      } else if (tab === 'drive' && parsed?.ok) {
        let token: string | null = null;
        if (drive.connected) {
          const clientId = Platform.OS === 'web' && settings.driveWebId ? settings.driveWebId : settings.driveNativeId;
          token = await ensureAccessToken(clientId);
        }
        source = {
          type: 'drive',
          src: driveDirectUrl(parsed.id!, token),
          title: resolvedTitle,
        };
      } else if (tab === 'url' && parsed?.ok) {
        source = { type: 'url', src: parsed.src!, title: resolvedTitle };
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
    } catch (e) {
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
          contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 40, paddingHorizontal: 20, gap: 16 }}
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
            onChange={(t) => setTab(t)}
            options={[
              { key: 'youtube', label: 'YouTube', icon: 'logo-youtube' },
              { key: 'drive', label: 'Drive', icon: 'cloud-outline' },
              { key: 'instant', label: 'Instant', icon: 'sparkles-outline' },
            ]}
          />
          </FadeInSection>

          <FadeInSection delay={100}>
          {tab !== 'instant' ? (
            <Card style={{ gap: 12 }}>
              <View style={styles.rowSpread}>
                <Text style={T.h3}>{tab === 'youtube' ? 'YouTube link' : tab === 'drive' ? 'Google Drive link' : 'Direct video link'}</Text>
                <Badge text={tab === 'youtube' ? 'No sign-in needed' : tab === 'drive' ? 'Host only' : 'Direct'} tone={tab === 'youtube' ? 'green' : 'amber'} />
              </View>
              <Input
                value={urlText}
                onChangeText={(t) => setUrlText(t)}
                placeholder={tab === 'youtube' ? 'https://youtube.com/watch?v=…' : tab === 'drive' ? 'https://drive.google.com/file/d/…' : 'https://…/movie.mp4'}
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
                {urlText && parsed ? (
                  parsed.ok ? (
                    <Badge text="Link looks good" tone="green" dot />
                  ) : (
                    <Badge text={parsed.error ?? 'Invalid link'} tone="red" />
                  )
                ) : null}
              </View>

              {parsed?.ok && tab === 'youtube' && parsed.id ? (
                <View style={styles.preview}>
                  <Image source={{ uri: youTubeThumb(parsed.id) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
                  <View style={styles.previewShade} />
                  <View style={styles.previewBadge}>
                    <Ionicons name="logo-youtube" size={13} color="#fff" />
                    <Text style={styles.previewBadgeText}>Ready to stream</Text>
                  </View>
                </View>
              ) : null}

              {parsed?.hint ? <Text style={styles.hint}>{parsed.hint}</Text> : null}

              {tab === 'drive' ? (
                <Card glow style={{ padding: 12 }}>
                  <View style={styles.rowSpread}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={[T.small, { color: C.text, fontWeight: '700' }]}>
                        {drive.connected ? `Google connected · ${drive.email ?? 'account'}` : 'Public Drive files stream instantly'}
                      </Text>
                      <Text style={[T.small, { marginTop: 3 }]}>
                        {drive.connected
                          ? 'Private files work too — access is attached when the room starts.'
                          : 'For private files, connect Google in Profile → Google Drive access.'}
                      </Text>
                    </View>
                    <Ionicons name={drive.connected ? 'checkmark-circle' : 'lock-closed-outline'} size={20} color={drive.connected ? C.green : C.faint} />
                  </View>
                </Card>
              ) : null}
            </Card>
          ) : (
            <Card style={{ gap: 12 }}>
              <View style={styles.rowSpread}>
                <Text style={T.h3}>Instant classics</Text>
                <Badge text="No link needed" tone="violet" />
              </View>
              <Text style={T.small}>
                Public-domain films that stream instantly for everyone. Perfect for testing the sync.
              </Text>
              {SAMPLES.map((s) => {
                const active = sampleId === s.id;
                return (
                  <PressScale key={s.id} onPress={() => setSampleId(active ? null : s.id)}>
                    <View style={[styles.sample, active && styles.sampleActive]}>
                      <Image source={{ uri: s.poster }} style={styles.samplePoster} contentFit="cover" transition={150} placeholder={{ blurhash: 'LEHLk~4nE_tR?woLf6oz%2t7WBt7' }} />
                      <View style={{ flex: 1, paddingVertical: 4 }}>
                        <Text style={[T.h3, { color: active ? C.amber : C.text }]}>{s.title}</Text>
                        <Text style={[T.small, { marginTop: 2 }]}>{s.note}</Text>
                      </View>
                      <Ionicons name={active ? 'checkmark-circle' : 'play-outline'} size={20} color={active ? C.green : C.faint} />
                    </View>
                  </PressScale>
                );
              })}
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
                  <Ionicons name={pinOn ? 'checkbox' : 'square-outline'} size={18} color={pinOn ? C.amber : C.faint} style={{ marginRight: 9 }} />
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
            {sourceLabel({ type: tab === 'instant' ? 'url' : (tab as SourceType), src: '', title: '' })} · ROOM {code}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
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
  preview: {
    height: 150,
    borderRadius: R.m,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: C.border,
  },
  previewShade: { ...({ position: "absolute" as const, top: 0, left: 0, right: 0, bottom: 0 }), backgroundColor: 'rgba(0,0,0,0.25)' },
  previewBadge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: R.pill,
    paddingHorizontal: 10,
    height: 28,
  },
  previewBadgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  sample: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: R.m,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.panel,
  },
  sampleActive: { borderColor: C.amber, backgroundColor: 'rgba(255,180,55,0.08)' },
  samplePoster: { width: 84, height: 52, borderRadius: 10 },
  pinToggle: { flexDirection: 'row', alignItems: 'center' },
  pinToggleOn: {},
  pinToggleText: { color: C.faint, fontSize: 13.5, fontWeight: '600' },
  pinChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,180,55,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.35)',
    borderRadius: R.pill,
    paddingHorizontal: 12,
    height: 32,
  },
  pinText: { color: C.amber, fontWeight: '800', fontSize: 13, letterSpacing: 2 },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(167,139,250,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.3)',
    borderRadius: R.m,
    padding: 14,
  },
  codeBig: { color: C.text, fontSize: 26, fontWeight: '800', letterSpacing: 7, marginTop: 4 },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.panelStrong,
    borderWidth: 1,
    borderColor: C.borderStrong,
    borderRadius: R.pill,
    paddingHorizontal: 14,
    height: 36,
  },
  copyText: { color: C.amber, fontSize: 12.5, fontWeight: '700' },
  startWrap: { gap: 10, alignItems: 'center' },
});
