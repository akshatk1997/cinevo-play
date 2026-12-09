import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, R, shadow, glowShadow, T } from '../theme';
import { TabScreenProps } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { Avatar, Btn, Card, Chip, FadeInSection, PressScale } from '../components/ui';
import { Backdrop } from '../components/Backdrop';
import { sourceLabel, whenAgo } from '../lib/utils';
import { SourceType } from '../lib/types';

type Props = TabScreenProps<'Home'>;

const STEPS = [
  {
    icon: 'link-outline' as const,
    title: 'Pick anything',
    body: 'A YouTube link, a Google Drive file, or one of the instant classics. No accounts needed.',
  },
  {
    icon: 'key-outline' as const,
    title: 'Share the code',
    body: 'Every room gets a 6-character code. Friends join in one tap — no sign-in for guests, ever.',
  },
  {
    icon: 'play-circle-outline' as const,
    title: 'Watch in sync',
    body: 'Play, pause and seek are mirrored for everyone. Reactions and chat keep the room alive.',
  },
];

export function HomeScreen({ navigation }: Props): React.JSX.Element {
  const { profile, recents } = useSettings();
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: insets.top + 14,
          paddingBottom: 34,
          paddingHorizontal: 20,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <FadeInSection delay={0}>
        <View style={styles.headerRow}>
          <View style={styles.logoRow}>
            <LinearGradient colors={[C.amberLight, C.amberDeep]} style={styles.logo}>
              <Ionicons name="film" size={18} color="#1D1406" />
            </LinearGradient>
            <View>
              <Text style={styles.wordmark}>Cinevo</Text>
              <Text style={styles.tagline}>watch together</Text>
            </View>
          </View>
          <PressScale onPress={() => navigation.navigate('Profile')}>
            <Avatar name={profile.name || 'You'} color={profile.color} size={38} />
          </PressScale>
        </View>
        </FadeInSection>

        {/* Hero */}
        <FadeInSection delay={60}>
        <View style={[styles.hero, shadow()]}>
          <LinearGradient
            colors={['#251C0F', '#12121C', '#0C0C15']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(255,180,55,0.30)', 'rgba(255,138,61,0)']}
            style={styles.heroGlow}
          />
          <View style={styles.heroInner}>
            <View style={styles.eyebrowRow}>
              <View style={styles.eyebrowDot} />
              <Text style={styles.eyebrow}>WATCH PARTY, ANYWHERE</Text>
            </View>
            <Text style={styles.heroTitle}>{'Movie night,\nsame second,\nevery screen.'}</Text>
            <Text style={styles.heroBody}>
              Start a room from a YouTube or Google Drive link and share one code. Friends join on
              phone or web — the playback stays perfectly in sync.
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

        {/* Quick chips */}
        <FadeInSection delay={120}>
        <View style={styles.chipsRow}>
          <Chip label="YouTube" icon="logo-youtube" color="#FF6D6D" onPress={() => navigation.navigate('CreateRoom', { tab: 'youtube' })} />
          <Chip label="Google Drive" icon="cloud-outline" color="#7FC7FF" onPress={() => navigation.navigate('CreateRoom', { tab: 'drive' })} />
          <Chip label="Instant classics" icon="sparkles-outline" color={C.amber} onPress={() => navigation.navigate('CreateRoom', { tab: 'instant' })} />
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
                <PressScale key={r.code} onPress={() => navigation.navigate('Room', { code: r.code, pin: r.pin, role: r.role, source: r.source })} style={{ width: 200 }}>
                  <Card style={{ gap: 8 }}>
                    <View style={styles.recentHead}>
                      <Ionicons
                        name={r.sourceType === 'youtube' ? 'logo-youtube' : r.sourceType === 'drive' ? 'cloud-outline' : 'play-outline'}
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
                      {r.sourceType ? <Text style={styles.recentSrc}>{sourceLabel({ type: r.sourceType, src: '', title: '' })}</Text> : null}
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
                  <Ionicons name={s.icon} size={17} color={C.amber} />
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
          <Ionicons name="cube-outline" size={13} color={C.faint} />
          <Text style={styles.footerText}>
            Built on open, free services — MQTT over WebSocket, YouTube embed, ExoPlayer. No ads, no
            accounts required to watch.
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
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    ...glowShadow(),
  },
  wordmark: { fontSize: 20, fontWeight: '800', color: C.text, letterSpacing: 0.3 },
  tagline: { fontSize: 11, color: C.faint, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase' },
  hero: {
    borderRadius: R.xl,
    borderWidth: 1,
    borderColor: C.border,
    overflow: 'hidden',
  },
  heroGlow: { position: 'absolute', top: -60, right: -40, width: 260, height: 260, borderRadius: 130 },
  heroInner: { padding: 24 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  eyebrowDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.amber, marginRight: 8 },
  eyebrow: { color: C.amber, fontSize: 10.5, fontWeight: '800', letterSpacing: 2 },
  heroTitle: { fontSize: 30, lineHeight: 37, fontWeight: '800', color: C.text },
  heroBody: { marginTop: 12, color: C.sub, fontSize: 14.5, lineHeight: 22 },
  heroActions: { flexDirection: 'row', gap: 12, marginTop: 22 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 18 },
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
    width: 38,
    height: 38,
    borderRadius: 13,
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
