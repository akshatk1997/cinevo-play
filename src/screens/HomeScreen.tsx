import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, GRAD, R, shadow, glowShadow, T } from '../theme';
import { TabScreenProps } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { Avatar, Btn, Card, FadeInSection, PressScale, PulseDot } from '../components/ui';
import { Backdrop } from '../components/Backdrop';
import { sourceLabel, whenAgo } from '../lib/utils';
import { SourceType } from '../lib/types';

type Props = TabScreenProps<'Home'>;

const STEPS = [
  {
    icon: 'film-outline' as const,
    title: 'Pick anything',
    body: 'A YouTube link, a public Google Drive video, or Local Play straight from your device.',
  },
  {
    icon: 'key-outline' as const,
    title: 'Share the code',
    body: 'Every room gets a 6-character code. Friends join in one tap — no sign-in for guests, ever.',
  },
  {
    icon: 'mic-outline' as const,
    title: 'Watch & talk in sync',
    body: 'Playback stays mirrored for everyone while live voice chat, reactions, and chat keep the room alive.',
  },
];

const SOURCES: {
  tab: SourceType;
  label: string;
  sub: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  tint: string;
}[] = [
  {
    tab: 'youtube',
    label: 'YouTube',
    sub: 'Instant sync',
    icon: 'logo-youtube',
    color: '#FF6D6D',
    tint: 'rgba(255,109,109,0.14)',
  },
  {
    tab: 'drive',
    label: 'Google Drive',
    sub: 'Public & private',
    icon: 'cloud-outline',
    color: '#38BDF8',
    tint: 'rgba(56,189,248,0.14)',
  },
  {
    tab: 'local',
    label: 'Local Play',
    sub: 'From device',
    icon: 'folder-open-outline',
    color: C.amber,
    tint: 'rgba(255,180,55,0.14)',
  },
];

export function HomeScreen({ navigation }: Props): React.JSX.Element {
  const { profile, recents, settings, setSettings } = useSettings();
  const insets = useSafeAreaInsets();

  const toggleDataSaver = (): void => {
    setSettings({ ...settings, dataSaver: !settings.dataSaver });
  };

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: insets.top + 14,
          paddingBottom: 38,
          paddingHorizontal: 20,
          maxWidth: 780,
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
                <Text style={styles.wordmark}>Cinevo</Text>
                <Text style={styles.tagline}>watch together</Text>
              </View>
            </View>
            <View style={styles.headerRight}>
              <PressScale onPress={toggleDataSaver}>
                <View style={[styles.saverPill, settings.dataSaver && styles.saverPillOn]}>
                  <Ionicons
                    name={settings.dataSaver ? 'leaf' : 'leaf-outline'}
                    size={13}
                    color={settings.dataSaver ? C.green : C.faint}
                  />
                  <Text style={[styles.saverText, settings.dataSaver && { color: C.green }]}>
                    {settings.dataSaver ? 'Saver ON' : 'Data Saver'}
                  </Text>
                </View>
              </PressScale>
              <PressScale onPress={() => navigation.navigate('Profile')}>
                <Avatar name={profile.name || 'You'} color={profile.color} size={38} ring />
              </PressScale>
            </View>
          </View>
        </FadeInSection>

        {/* Hero */}
        <FadeInSection delay={60}>
          <View style={[styles.hero, shadow()]}>
            <LinearGradient
              colors={GRAD.hero}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              colors={['rgba(255,180,55,0.34)', 'rgba(255,132,56,0.06)', 'rgba(255,132,56,0)']}
              style={styles.heroGlow}
            />
            <View style={styles.heroInner}>
              <View style={styles.eyebrowPill}>
                <PulseDot color={C.amber} size={7} />
                <Text style={styles.eyebrow}>WATCH PARTY · VOICE & SYNC</Text>
              </View>
              <Text style={styles.heroTitle}>{'Movie night,\nsame second,\nevery screen.'}</Text>
              <Text style={styles.heroBody}>
                Stream YouTube, public Google Drive videos, or files straight from your device. Talk
                live over room voice chat while playback stays locked in sync.
              </Text>
              <View style={styles.heroActions}>
                <View style={{ flex: 1 }}>
                  <Btn label="Start a room" icon="add" size="lg" onPress={() => navigation.navigate('CreateRoom')} />
                </View>
                <View style={{ flex: 1 }}>
                  <Btn
                    label="Join with code"
                    icon="key-outline"
                    variant="ghost"
                    size="lg"
                    onPress={() => navigation.navigate('JoinRoom')}
                  />
                </View>
              </View>
            </View>
          </View>
        </FadeInSection>

        {/* Quick launch sources */}
        <FadeInSection delay={120}>
          <View style={styles.sourcesRow}>
            {SOURCES.map((src) => (
              <PressScale
                key={src.tab}
                onPress={() => navigation.navigate('CreateRoom', { tab: src.tab })}
                style={{ flex: 1 }}
              >
                <Card style={styles.sourceCard} padded={false}>
                  <View style={[styles.sourceIcon, { backgroundColor: src.tint }]}>
                    <Ionicons name={src.icon} size={18} color={src.color} />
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
          <FadeInSection delay={180} style={{ marginTop: 28 }}>
            <View style={styles.sectionRow}>
              <Text style={T.h2}>Jump back in</Text>
              <PressScale onPress={() => navigation.navigate('Activity')}>
                <Text style={styles.sectionLink}>See all</Text>
              </PressScale>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 4 }}>
              {recents.slice(0, 6).map((r) => (
                <PressScale
                  key={r.code}
                  onPress={() =>
                    navigation.navigate('Room', { code: r.code, pin: r.pin, role: r.role, source: r.source })
                  }
                  style={{ width: 208 }}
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
                      <Text style={styles.recentRole}>{r.role === 'host' ? 'You hosted' : 'You joined'}</Text>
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

        {/* How it works */}
        <FadeInSection delay={220} style={{ marginTop: 28 }}>
          <Text style={T.h2}>How it works</Text>
          <View style={{ marginTop: 12, gap: 12 }}>
            {STEPS.map((s, i) => (
              <FadeInSection key={s.title} delay={250 + i * 60}>
                <Card style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
                  <View style={styles.stepNumWrap}>
                    <Ionicons name={s.icon} size={18} color={C.amber} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[T.h3, { marginBottom: 3 }]}>
                      {i + 1}. {s.title}
                    </Text>
                    <Text style={T.small}>{s.body}</Text>
                  </View>
                </Card>
              </FadeInSection>
            ))}
          </View>
        </FadeInSection>

        {/* Free & open footer */}
        <FadeInSection delay={420}>
          <View style={styles.footer}>
            <Ionicons name="sparkles-outline" size={13} color={C.faint} />
            <Text style={styles.footerText}>
              Cinevo v1.1 — Real-time MQTT sync, WebRTC voice audio, YouTube, Google Drive & Local Play.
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
    marginBottom: 20,
  },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    ...glowShadow(),
  },
  wordmark: { fontSize: 21, fontWeight: '800', color: C.text, letterSpacing: 0.3 },
  tagline: { fontSize: 10.5, color: C.faint, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  saverPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 32,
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
    borderColor: 'rgba(255,180,55,0.2)',
    overflow: 'hidden',
  },
  heroGlow: { position: 'absolute', top: -70, right: -50, width: 280, height: 280, borderRadius: 140 },
  heroInner: { padding: 24 },
  eyebrowPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,180,55,0.11)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.28)',
    borderRadius: R.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
    marginBottom: 14,
  },
  eyebrow: { color: C.amber, fontSize: 10, fontWeight: '800', letterSpacing: 1.8 },
  heroTitle: { fontSize: 31, lineHeight: 38, fontWeight: '800', color: C.text },
  heroBody: { marginTop: 12, color: C.sub, fontSize: 14.5, lineHeight: 22 },
  heroActions: { flexDirection: 'row', gap: 12, marginTop: 22 },
  sourcesRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  sourceCard: { padding: 14, gap: 6, alignItems: 'flex-start' },
  sourceIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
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
  stepNumWrap: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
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
