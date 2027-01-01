import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, GRAD, R, shadow, T } from '../theme';
import { TabScreenProps } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { Avatar, Btn, Card, FadeInSection, PressScale, PulseDot } from '../components/ui';
import { Backdrop } from '../components/Backdrop';
import { makeRoomCode, parseInviteUrl, SAMPLES, SampleItem, sourceLabel, whenAgo } from '../lib/utils';
import { MediaSource, SourceType } from '../lib/types';

type Props = TabScreenProps<'Home'>;

const STEPS = [
  {
    icon: 'film-outline' as const,
    title: 'Pick anything',
    body: 'YouTube, Google Drive, or Local Play from device.',
  },
  {
    icon: 'key-outline' as const,
    title: 'Share code',
    body: '6-char room code — zero sign-in needed for friends.',
  },
  {
    icon: 'videocam-outline' as const,
    title: 'Watch & call',
    body: 'Synced playback + live PiP video, voice, and chat.',
  },
];

const SOURCES: {
  tab: SourceType;
  label: string;
  sub: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  tint: string;
  border: string;
}[] = [
  {
    tab: 'youtube',
    label: 'YouTube',
    sub: 'Search & sync',
    icon: 'logo-youtube',
    color: '#FF6D6D',
    tint: 'rgba(255,109,109,0.14)',
    border: 'rgba(255,109,109,0.28)',
  },
  {
    tab: 'drive',
    label: 'Drive',
    sub: 'HD + Saver',
    icon: 'cloud-outline',
    color: '#38BDF8',
    tint: 'rgba(56,189,248,0.14)',
    border: 'rgba(56,189,248,0.28)',
  },
  {
    tab: 'local',
    label: 'Local Play',
    sub: 'From device',
    icon: 'folder-open-outline',
    color: C.amber,
    tint: 'rgba(255,180,55,0.14)',
    border: 'rgba(255,180,55,0.28)',
  },
];

export function HomeScreen({ navigation }: Props): React.JSX.Element {
  const { profile, recents, settings, upsertRecent } = useSettings();
  const insets = useSafeAreaInsets();
  const [quickCode, setQuickCode] = useState('');
  const [quickPin, setQuickPin] = useState<string | undefined>(undefined);

  const canQuickJoin = /^[A-Z0-9]{6}$/.test(quickCode);

  const handleQuickJoin = (): void => {
    if (!canQuickJoin) {
      navigation.navigate('JoinRoom');
      return;
    }
    upsertRecent({
      code: quickCode,
      pin: quickPin,
      title: `Room ${quickCode}`,
      role: 'guest',
      sourceType: null,
      at: Date.now(),
    });
    navigation.navigate('Room', { code: quickCode, pin: quickPin, role: 'guest' });
  };

  const handleQuickPaste = async (): Promise<void> => {
    try {
      const clip = await Clipboard.getStringAsync();
      if (!clip) return;
      const parsed = parseInviteUrl(clip);
      if (parsed) {
        setQuickCode(parsed.code);
        setQuickPin(parsed.pin);
      } else {
        const clean = clip.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
        if (clean) setQuickCode(clean);
      }
    } catch {
      /* clipboard unavailable */
    }
  };

  const startSampleParty = useCallback((sample: SampleItem): void => {
    const code = makeRoomCode();
    const source: MediaSource = {
      type: 'url',
      src: sample.video,
      title: sample.title,
    };
    upsertRecent({
      code,
      title: sample.title,
      role: 'host',
      sourceType: 'url',
      source,
      at: Date.now(),
    });
    navigation.navigate('Room', { code, role: 'host', source });
  }, [navigation, upsertRecent]);

  return (
    <View style={styles.root}>
      <Backdrop glow={false} />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: insets.top + 14,
          paddingBottom: 38,
          paddingHorizontal: 20,
          maxWidth: 860,
          width: '100%',
          alignSelf: 'center',
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <FadeInSection delay={0}>
          <View style={styles.headerRow}>
            <View style={styles.logoRow}>
              <LinearGradient colors={[C.amberLight, C.amberDeep]} style={styles.logo}>
                <Ionicons name="film" size={19} color="#1D1406" />
              </LinearGradient>
              <View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  <Text style={styles.wordmark}>Cinevo</Text>
                  <View style={styles.versionBadge}>
                    <Text style={styles.versionBadgeText}>v1.2.11</Text>
                  </View>
                </View>
                <Text style={styles.tagline}>watch party lounge</Text>
              </View>
            </View>
            <View style={styles.headerRight}>
              {settings.dataSaver ? (
                <PressScale onPress={() => navigation.navigate('Profile')}>
                  <View style={[styles.saverPill, styles.saverPillOn]}>
                    <Ionicons name="leaf" size={12} color={C.green} />
                    <Text style={[styles.saverText, { color: C.green }]}>Saver</Text>
                  </View>
                </PressScale>
              ) : null}
              <PressScale onPress={() => navigation.navigate('Profile')}>
                <Avatar name={profile.name || 'You'} color={profile.color} size={38} ring />
              </PressScale>
            </View>
          </View>
        </FadeInSection>

        {/* Hero Lounge Banner */}
        <FadeInSection delay={40}>
          <View style={[styles.hero, shadow(0.35)]}>
            <LinearGradient
              colors={GRAD.hero}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.heroInner}>
              <View style={styles.eyebrowPill}>
                <PulseDot color={C.green} size={7} />
                <Text style={styles.eyebrow}>LIVE SYNC · VIDEO CALL · CHAT</Text>
              </View>
              <Text style={styles.heroTitle}>{'Watch together,\nsame second,\nevery screen.'}</Text>
              <Text style={styles.heroBody}>
                Stream YouTube, Google Drive, or your device videos together in sync — with live PiP
                video calling, reactions, and instant room chat.
              </Text>
              <View style={styles.heroActions}>
                <View style={{ flex: 1 }}>
                  <Btn
                    label="Start room"
                    icon="add-circle-outline"
                    size="md"
                    style={{ paddingHorizontal: 14 }}
                    onPress={() => navigation.navigate('CreateRoom')}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Btn
                    label="Join code"
                    icon="key-outline"
                    variant="ghost"
                    size="md"
                    style={{ paddingHorizontal: 14 }}
                    onPress={() => navigation.navigate('JoinRoom')}
                  />
                </View>
              </View>

              {/* Inline 1-tap quick join dock */}
              <View style={styles.quickJoinBar}>
                <Ionicons name="ticket-outline" size={16} color={C.amber} />
                <TextInput
                  value={quickCode}
                  onChangeText={(t) => {
                    setQuickCode(t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
                    setQuickPin(undefined);
                  }}
                  placeholder="Room code"
                  placeholderTextColor={C.faint}
                  autoCapitalize="characters"
                  maxLength={6}
                  style={styles.quickJoinInput}
                  returnKeyType="go"
                  onSubmitEditing={handleQuickJoin}
                />
                <PressScale onPress={() => void handleQuickPaste()}>
                  <View style={styles.quickPasteBtn}>
                    <Ionicons name="clipboard-outline" size={13} color={C.sub} />
                  </View>
                </PressScale>
                <PressScale onPress={handleQuickJoin}>
                  <View style={[styles.quickJoinBtn, !canQuickJoin && styles.quickJoinBtnMuted]}>
                    <Text style={[styles.quickJoinText, !canQuickJoin && { color: C.sub }]}>
                      {canQuickJoin ? 'Join' : 'Open'}
                    </Text>
                    <Ionicons
                      name="arrow-forward"
                      size={13}
                      color={canQuickJoin ? '#1D1406' : C.sub}
                    />
                  </View>
                </PressScale>
              </View>
            </View>
          </View>
        </FadeInSection>

        {/* Source Launchpad */}
        <FadeInSection delay={90}>
          <View style={styles.sourcesRow}>
            {SOURCES.map((src) => (
              <PressScale
                key={src.tab}
                onPress={() => navigation.navigate('CreateRoom', { tab: src.tab })}
                style={{ flex: 1 }}
              >
                <Card style={[styles.sourceCard, { borderColor: src.border }]} padded={false}>
                  <View style={styles.sourceTop}>
                    <View style={[styles.sourceIcon, { backgroundColor: src.tint }]}>
                      <Ionicons name={src.icon} size={18} color={src.color} />
                    </View>
                    <Ionicons name="chevron-forward" size={14} color={C.faint} />
                  </View>
                  <Text style={styles.sourceTitle} numberOfLines={1}>
                    {src.label}
                  </Text>
                  <Text style={styles.sourceSub} numberOfLines={1}>
                    {src.sub}
                  </Text>
                </Card>
              </PressScale>
            ))}
          </View>
        </FadeInSection>

        {/* Recent rooms */}
        {recents.length > 0 ? (
          <FadeInSection delay={140} style={{ marginTop: 26 }}>
            <View style={styles.sectionRow}>
              <Text style={T.h2}>Jump back in</Text>
              <PressScale onPress={() => navigation.navigate('Activity')}>
                <Text style={styles.sectionLink}>See all</Text>
              </PressScale>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 4 }}>
              {recents.slice(0, 8).map((r) => (
                <PressScale
                  key={`${r.code}-${r.at}`}
                  onPress={() =>
                    navigation.navigate('Room', { code: r.code, pin: r.pin, role: r.role, source: r.source })
                  }
                  style={{ width: 214 }}
                >
                  <Card style={{ gap: 8 }}>
                    <View style={styles.recentHead}>
                      <Ionicons
                        name={
                          r.sourceType === 'youtube'
                            ? 'logo-youtube'
                            : r.sourceType === 'drive'
                            ? 'cloud-outline'
                            : r.sourceType === 'local'
                            ? 'folder-open-outline'
                            : 'play-outline'
                        }
                        size={15}
                        color={C.amber}
                      />
                      <Text style={styles.recentRole}>{r.role === 'host' ? 'Host' : 'Guest'}</Text>
                      <Text style={styles.recentWhen}>{whenAgo(r.at)}</Text>
                    </View>
                    <Text style={[T.h3, { color: C.text }]} numberOfLines={1}>
                      {r.title || 'Watch party'}
                    </Text>
                    <View style={styles.recentFoot}>
                      <View style={styles.codePill}>
                        <Text style={styles.codeText}>{r.code}</Text>
                      </View>
                      {r.sourceType ? (
                        <Text style={styles.recentSrc}>
                          {sourceLabel({ type: r.sourceType, src: '', title: '' })}
                        </Text>
                      ) : null}
                    </View>
                  </Card>
                </PressScale>
              ))}
            </ScrollView>
          </FadeInSection>
        ) : null}

        {/* Instant 1-Tap Watch Picks */}
        <FadeInSection delay={180} style={{ marginTop: 26 }}>
          <View style={styles.sectionRow}>
            <View>
              <Text style={T.h2}>Instant cinema picks</Text>
              <Text style={T.small}>One tap launches a synced party room right away.</Text>
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 4 }}>
            {SAMPLES.map((s, idx) => (
              <PressScale
                key={s.id}
                onPress={() => startSampleParty(s)}
                style={{ width: 176 }}
              >
                <Card style={styles.sampleCard} padded={false}>
                  <View style={styles.samplePosterWrap}>
                    <LinearGradient
                      colors={
                        idx % 2 === 0
                          ? ['#2A1B47', '#15182B']
                          : ['#16263A', '#111322']
                      }
                      style={StyleSheet.absoluteFill}
                    />
                    <Ionicons
                      name="film-outline"
                      size={28}
                      color="rgba(255,255,255,0.18)"
                      style={{ position: 'absolute', top: 34, alignSelf: 'center' }}
                    />
                    <Image
                      source={{ uri: s.poster }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      transition={200}
                    />
                    <LinearGradient
                      colors={['rgba(0,0,0,0)', 'rgba(6,6,12,0.88)']}
                      style={StyleSheet.absoluteFill}
                    />
                    <View style={styles.samplePlayBadge}>
                      <Ionicons name="play" size={12} color="#1D1406" />
                    </View>
                  </View>
                  <View style={{ padding: 12, gap: 3 }}>
                    <Text style={[T.h3, { fontSize: 13.5 }]} numberOfLines={1}>
                      {s.title}
                    </Text>
                    <Text style={T.tiny} numberOfLines={2}>
                      {s.note}
                    </Text>
                  </View>
                </Card>
              </PressScale>
            ))}
          </ScrollView>
        </FadeInSection>

        {/* Compact Quick Start Row */}
        <FadeInSection delay={220} style={{ marginTop: 26 }}>
          <Text style={T.h2}>How a party works</Text>
          <View style={styles.stepsRow}>
            {STEPS.map((s, i) => (
              <Card key={s.title} style={styles.stepCompactCard} padded={false}>
                <View style={styles.stepNumWrap}>
                  <Ionicons name={s.icon} size={17} color={C.amber} />
                </View>
                <Text style={[T.h3, { fontSize: 13.5 }]}>
                  {i + 1}. {s.title}
                </Text>
                <Text style={T.tiny}>{s.body}</Text>
              </Card>
            ))}
          </View>
        </FadeInSection>

        {/* Footer */}
        <FadeInSection delay={260}>
          <View style={styles.footer}>
            <Ionicons name="sparkles-outline" size={13} color={C.faint} />
            <Text style={styles.footerText}>
              Cinevo v1.2.11 — Synchronized watch parties, live WebRTC PiP video & voice, YouTube, Drive & Local Play.
            </Text>
          </View>
        </FadeInSection>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmark: { fontSize: 21, fontWeight: '800', color: C.text, letterSpacing: 0.3 },
  tagline: { fontSize: 10.5, color: C.faint, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  versionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,180,55,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.34)',
  },
  versionBadgeText: { color: C.amber, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4 },
  saverPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: R.pill,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
  },
  saverPillOn: {
    backgroundColor: 'rgba(74,222,156,0.12)',
    borderColor: 'rgba(74,222,156,0.4)',
  },
  saverText: { fontSize: 11.5, fontWeight: '700', color: C.faint },
  hero: {
    borderRadius: R.xl,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
    overflow: 'hidden',
  },
  heroInner: { padding: 22 },
  eyebrowPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: R.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
    marginBottom: 14,
  },
  eyebrow: { color: C.sub, fontSize: 10, fontWeight: '800', letterSpacing: 1.6 },
  heroTitle: { fontSize: 30, lineHeight: 36, fontWeight: '800', color: C.text, letterSpacing: -0.5 },
  heroBody: { marginTop: 10, color: C.sub, fontSize: 14, lineHeight: 21 },
  heroActions: { flexDirection: 'row', gap: 10, marginTop: 20 },
  quickJoinBar: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(6,6,12,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: R.pill,
    paddingLeft: 14,
    paddingRight: 5,
    height: 46,
  },
  quickJoinInput: {
    flex: 1,
    minWidth: 0,
    color: C.text,
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: 1.2,
    paddingVertical: 6,
  },
  quickPasteBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickJoinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: C.amber,
    borderRadius: R.pill,
    paddingHorizontal: 14,
    height: 36,
  },
  quickJoinBtnMuted: {
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  quickJoinText: { color: '#1D1406', fontSize: 12.5, fontWeight: '800' },
  sourcesRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  sourceCard: { padding: 14, gap: 6, alignItems: 'flex-start' },
  sourceTop: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  sourceIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceTitle: { color: C.text, fontSize: 13.5, fontWeight: '800' },
  sourceSub: { color: C.faint, fontSize: 11, fontWeight: '600' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sectionLink: { color: C.amber, fontSize: 13, fontWeight: '700' },
  recentHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  recentRole: { fontSize: 11, color: C.faint, fontWeight: '700' },
  recentWhen: { fontSize: 11, color: C.faint, marginLeft: 'auto', fontWeight: '600' },
  recentFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  recentSrc: { fontSize: 11, color: C.faint, fontWeight: '600' },
  codePill: {
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.35)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  codeText: { color: C.amber, fontWeight: '800', fontSize: 12, letterSpacing: 2.5 },
  sampleCard: { overflow: 'hidden' },
  samplePosterWrap: {
    height: 100,
    backgroundColor: C.bg3,
    position: 'relative',
  },
  samplePlayBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: C.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepsRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  stepCompactCard: { flex: 1, padding: 13, gap: 6 },
  stepNumWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 26,
    gap: 8,
    paddingHorizontal: 4,
  },
  footerText: { flex: 1, color: C.faint, fontSize: 11.5, lineHeight: 17, fontWeight: '500' },
});

export type { SourceType };
