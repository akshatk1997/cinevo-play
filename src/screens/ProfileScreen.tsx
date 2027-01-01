import React, { useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as AuthSession from 'expo-auth-session';
import * as Clipboard from 'expo-clipboard';
import { C, AVATAR_COLORS, R, T } from '../theme';
import { TabScreenProps } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { Avatar, Badge, Btn, Card, FadeInSection, IconButton, Input, PressScale, SectionTitle } from '../components/ui';
import { Backdrop } from '../components/Backdrop';
import {
  clearDriveTokens,
  DRIVE_SCOPES,
  ensureAccessToken,
  fetchDriveUserInfo,
  GOOGLE_DISCOVERY,
  readDriveEmail,
  saveDriveTokens,
} from '../lib/google';
import { DEFAULT_BROKER } from '../lib/realtime';

type Props = TabScreenProps<'Profile'>;

const NAMES = ['Alex', 'Riya', 'Marco', 'Zoe', 'Kai', 'Nina', 'Omar', 'June'];

export function ProfileScreen({ navigation }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { profile, setProfile, settings, setSettings, drive, setDrive } = useSettings();

  const [name, setName] = useState(profile.name);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  const webRedirect = AuthSession.makeRedirectUri({ native: 'cinevo://oauth' });

  // Google auth request (PKCE — no client secret needed)
  const clientId = Platform.OS === 'web' ? settings.driveWebId : settings.driveNativeId;
  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId,
      redirectUri: webRedirect,
      scopes: DRIVE_SCOPES,
      usePKCE: true,
      responseType: 'code',
      extraParams: { access_type: 'offline', prompt: 'consent' },
    },
    GOOGLE_DISCOVERY
  );

  useEffect(() => {
    void readDriveEmail().then((email) => {
      if (email) setDrive({ connected: true, email });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (response?.type !== 'success') return;
    const code = (response.params as Record<string, string>).code;
    if (!code || !request?.codeVerifier) return;
    setBusy(true);
    setGoogleError(null);
    (async () => {
      try {
        const tokens = await AuthSession.exchangeCodeAsync(
          {
            clientId,
            code,
            redirectUri: webRedirect,
            extraParams: { code_verifier: request.codeVerifier! },
            scopes: DRIVE_SCOPES,
          },
          GOOGLE_DISCOVERY
        );
        const email = await fetchDriveUserInfo(tokens.accessToken);
        await saveDriveTokens({
          accessToken: tokens.accessToken,
          expiresIn: tokens.expiresIn ?? 3600,
          refreshToken: tokens.refreshToken,
          email,
        });
        setDrive({ connected: true, email });
      } catch (e) {
        setGoogleError(
          'Google rejected the sign-in. Make sure the OAuth client type matches this platform and the redirect URI is registered.'
        );
      } finally {
        setBusy(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response]);

  const connectGoogle = async (): Promise<void> => {
    setGoogleError(null);
    if (!clientId) {
      setShowAdvanced(true);
      setGoogleError('Add a Google OAuth client ID first — it takes 2 minutes and is free.');
      return;
    }
    // Verify the token actually works for Drive before declaring victory.
    try {
      await promptAsync();
    } catch {
      setGoogleError('Could not open Google sign-in.');
    }
  };

  const disconnectGoogle = async (): Promise<void> => {
    await clearDriveTokens();
    setDrive({ connected: false, email: null });
  };

  const testToken = async (): Promise<void> => {
    setBusy(true);
    setGoogleError(null);
    const clientIdForRefresh = Platform.OS === 'web' ? settings.driveWebId : settings.driveNativeId;
    const token = await ensureAccessToken(clientIdForRefresh);
    if (!token) {
      setGoogleError('No valid token stored. Sign in again.');
    } else {
      const email = await fetchDriveUserInfo(token);
      setDrive({ connected: true, email: email ?? drive.email });
    }
    setBusy(false);
  };

  const saveName = (): void => {
    setProfile({ ...profile, name: name.trim().slice(0, 20) });
  };

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 16,
          paddingBottom: 40,
          paddingHorizontal: 20,
          gap: 18,
          maxWidth: 752,
          width: '100%',
          alignSelf: 'center',
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          <View>
            <Text style={T.h1}>You</Text>
            <Text style={[T.small, { marginTop: 4 }]}>Your name and color appear to friends in the room.</Text>
          </View>
          <IconButton icon="film-outline" onPress={() => navigation.navigate('Home')} />
        </View>

        {/* Category: Account */}
        <FadeInSection delay={40}>
        <SectionTitle
          title="Account"
          sub="Your display name and avatar shown to friends in watch rooms."
        />
        <Card style={{ gap: 14 }}>
          <View style={styles.idRow}>
            <Avatar name={profile.name || 'You'} color={profile.color} size={54} ring />
            <View style={{ flex: 1 }}>
              <Text style={T.h2}>{profile.name || 'Guest'}</Text>
              <Text style={T.small}>Hosts pick the video · guests just watch</Text>
            </View>
          </View>
          <Input
            value={name}
            onChangeText={setName}
            placeholder="Your display name"
            icon="person-outline"
            maxLength={20}
            returnKey="done"
          />
          <View style={styles.nameRow}>
            {NAMES.map((n) => (
              <PressScale key={n} onPress={() => setName(n)}>
                <View style={styles.nameChip}>
                  <Text style={styles.nameChipText}>{n}</Text>
                </View>
              </PressScale>
            ))}
          </View>
          <View style={styles.colorRow}>
            {AVATAR_COLORS.map((c) => (
              <Pressable key={c} onPress={() => setProfile({ ...profile, color: c })} style={styles.colorDotWrap}>
                <View style={[styles.colorDot, { backgroundColor: c, opacity: profile.color === c ? 1 : 0.45 }]} />
                {profile.color === c ? <Ionicons name="checkmark" size={13} color="#1D1406" style={styles.colorCheck} /> : null}
              </Pressable>
            ))}
          </View>
          <Btn label="Save profile" icon="checkmark" variant="soft" onPress={saveName} />
        </Card>
        </FadeInSection>

        {/* Category: Playback & Data */}
        <FadeInSection delay={80}>
          <SectionTitle
            title="Playback & Data"
            sub="Manage mobile data usage while keeping video sync and voice chat smooth."
          />
          <Card style={{ gap: 12 }}>
            <View style={styles.rowSpread}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={T.h3}>
                  {settings.dataSaver ? 'Data Saver is ON' : 'Data Saver is OFF'}
                </Text>
                <Text style={[T.small, { marginTop: 3 }]}>
                  Caps YouTube stream quality, limits voice chat to 24 kbps Opus, and reduces video pre-buffering.
                </Text>
              </View>
              <PressScale onPress={() => setSettings({ ...settings, dataSaver: !settings.dataSaver })}>
                <View
                  style={[
                    styles.saverToggle,
                    settings.dataSaver && styles.saverToggleOn,
                  ]}
                >
                  <Ionicons
                    name={settings.dataSaver ? 'leaf' : 'leaf-outline'}
                    size={16}
                    color={settings.dataSaver ? '#072214' : C.sub}
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={{
                      color: settings.dataSaver ? '#072214' : C.text,
                      fontWeight: '800',
                      fontSize: 12.5,
                    }}
                  >
                    {settings.dataSaver ? 'ON' : 'Enable'}
                  </Text>
                </View>
              </PressScale>
            </View>
          </Card>
        </FadeInSection>

        {/* Category: Cloud & Sync (Web only — Android resolves public Drive directly) */}
        {Platform.OS === 'web' ? (
        <FadeInSection delay={100}>
          <SectionTitle
            title="Cloud & Sync"
            sub="Connect Google Drive for private files. Public Drive & YouTube links work without sign-in."
          />
          <Card style={{ gap: 12 }}>
            <View style={styles.rowSpread}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={T.h3}>
                  {drive.connected ? 'Connected' : 'Not connected'}
                </Text>
                <Text style={[T.small, { marginTop: 3 }]} numberOfLines={1}>
                  {drive.connected ? drive.email ?? 'Google account' : 'Public Drive files already work without this.'}
                </Text>
              </View>
              <Ionicons
                name={drive.connected ? 'checkmark-circle' : 'log-in-outline'}
                size={22}
                color={drive.connected ? C.green : C.faint}
              />
            </View>
            {drive.connected ? (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Btn label="Verify token" icon="shield-checkmark-outline" variant="soft" loading={busy} onPress={() => void testToken()} />
                </View>
                <View style={{ flex: 1 }}>
                  <Btn label="Disconnect" icon="log-out-outline" variant="danger" onPress={() => void disconnectGoogle()} />
                </View>
              </View>
            ) : (
              <Btn label="Connect Google" icon="logo-google" loading={busy} disabled={!request} onPress={() => void connectGoogle()} />
            )}
            {googleError ? <Text style={styles.errorText}>{googleError}</Text> : null}

            <PressScale onPress={() => setShowAdvanced((v) => !v)}>
              <View style={styles.advRow}>
                <Ionicons name="construct-outline" size={14} color={C.faint} />
                <Text style={styles.advText}>{showAdvanced ? 'Hide setup' : 'Setup (2 min, free)'}</Text>
                <Ionicons name={showAdvanced ? 'chevron-up' : 'chevron-down'} size={14} color={C.faint} />
              </View>
            </PressScale>
            {showAdvanced ? (
              <View style={{ gap: 10 }}>
                <Text style={T.small}>
                  1. Open console.cloud.google.com → APIs & Services → OAuth consent screen → External.
                  2. Credentials → Create OAuth client ID. Add one “Web application” (for the website)
                  and one “iOS/Android” (for the app). Enable the Google Drive API. Paste the client
                  IDs below.
                </Text>
                <Input
                  value={settings.driveWebId}
                  onChangeText={(t) => setSettings({ ...settings, driveWebId: t.trim() })}
                  placeholder="Web client ID (…apps.googleusercontent.com)"
                  icon="globe-outline"
                />
                <Input
                  value={settings.driveNativeId}
                  onChangeText={(t) => setSettings({ ...settings, driveNativeId: t.trim() })}
                  placeholder="iOS / Android client ID"
                  icon="phone-portrait-outline"
                />
                <PressScale
                  onPress={() => {
                    void Clipboard.setStringAsync(webRedirect);
                  }}
                >
                  <View style={styles.redirectBox}>
                    <Ionicons name="copy-outline" size={13} color={C.amber} style={{ marginRight: 8 }} />
                    <Text style={styles.redirectText} numberOfLines={1}>
                      Redirect URI: {webRedirect}
                    </Text>
                  </View>
                </PressScale>
                <Text style={T.tiny}>Sign-in uses PKCE, so no client secret is ever stored in the app.</Text>
              </View>
            ) : null}
          </Card>
        </FadeInSection>
        ) : null}

        {/* realtime server */}
        <FadeInSection delay={160}>
          <SectionTitle
            title="Realtime server"
            sub="Rooms sync over MQTT over secure WebSocket. The default public broker is free; you can point the app at your own EMQX or Mosquitto instance."
          />
          <Card style={{ gap: 12 }}>
            <Input
              value={settings.broker}
              onChangeText={(t) => setSettings({ ...settings, broker: t.trim() })}
              placeholder={DEFAULT_BROKER}
              icon="server-outline"
              keyboardType="url"
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Btn label="Restore default" icon="refresh-outline" variant="soft" onPress={() => setSettings({ ...settings, broker: DEFAULT_BROKER })} />
              </View>
              <View style={{ flex: 1 }}>
                <Btn label="Reset all" icon="warning-outline" variant="danger" onPress={() => setSettings({ ...settings, broker: DEFAULT_BROKER, driveWebId: '', driveNativeId: '' })} />
              </View>
            </View>
          </Card>
        </FadeInSection>

        {/* about */}
        <FadeInSection delay={220}>
        <Card style={{ gap: 10 }}>
          <View style={styles.rowSpread}>
            <Text style={T.h3}>About Cinevo</Text>
            <Badge text="v1.2.10" tone="violet" />
          </View>
          <Text style={T.small}>
            A cross-platform watch-party app — one codebase for iOS, Android and web. Playback syncs
            through an open protocol (MQTT over WSS) with the host as the single source of truth.
            YouTube plays for everyone with zero sign-in; Google Drive private files stream only for
            connected hosts.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Badge text="Expo + React Native" tone="neutral" />
            <Badge text="MQTT / EMQX" tone="green" />
            <Badge text="YouTube embed" tone="red" />
            <Badge text="expo-video" tone="violet" />
          </View>
        </Card>
        </FadeInSection>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  idRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  nameChip: {
    paddingHorizontal: 12,
    height: 30,
    borderRadius: 15,
    backgroundColor: C.panelStrong,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameChipText: { color: C.sub, fontSize: 12.5, fontWeight: '700' },
  colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  colorDotWrap: { alignItems: 'center' },
  colorDot: { width: 30, height: 30, borderRadius: 15 },
  colorCheck: { position: 'absolute', top: 9, left: 9 },
  rowSpread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  errorText: { color: C.red, fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  advRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  advText: { color: C.faint, fontSize: 12.5, fontWeight: '700', flex: 1 },
  redirectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,180,55,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.3)',
    borderRadius: R.m,
    paddingHorizontal: 12,
    height: 38,
  },
  redirectText: { flex: 1, color: C.amber, fontSize: 11.5, fontWeight: '700' },
  saverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    height: 36,
    borderRadius: R.pill,
    backgroundColor: C.panelStrong,
    borderWidth: 1,
    borderColor: C.borderStrong,
  },
  saverToggleOn: {
    backgroundColor: C.green,
    borderColor: C.green,
  },
});
