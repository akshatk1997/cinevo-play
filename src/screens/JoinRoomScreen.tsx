import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { C, T } from '../theme';
import { StackScreenProps } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { Badge, Btn, Card, FadeInSection, IconButton, Input, PressScale } from '../components/ui';
import { Backdrop } from '../components/Backdrop';
import { parseInviteUrl } from '../lib/utils';

type Props = StackScreenProps<'JoinRoom'>;

export function JoinRoomScreen({ navigation, route }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { recents, upsertRecent } = useSettings();
  const [code, setCode] = useState((route.params?.code ?? '').toUpperCase());
  const [pin, setPin] = useState(route.params?.pin ?? '');
  const [focused, setFocused] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const valid = /^[A-Z0-9]{6}$/.test(code);

  const paste = async (): Promise<void> => {
    try {
      const s = await Clipboard.getStringAsync();
      if (!s) return;
      const p = parseInviteUrl(s);
      if (p) {
        setCode(p.code);
        if (p.pin) setPin(p.pin);
        setError(null);
      } else {
        setError('Clipboard does not contain a room code.');
      }
    } catch {
      /* clipboard unavailable */
    }
  };

  const join = (): void => {
    if (!valid) return;
    upsertRecent({
      code,
      pin: pin || undefined,
      title: 'Room ' + code,
      role: 'guest',
      sourceType: null,
      at: Date.now(),
    });
    navigation.replace('Room', { code, pin: pin || undefined, role: 'guest' });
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
              <Text style={T.h1}>Join a room</Text>
            </View>
            <View style={{ width: 40 }} />
          </View>

          <FadeInSection delay={50}>
          <Card style={{ gap: 14, paddingVertical: 22 }}>
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Ionicons name="ticket-outline" size={22} color={C.amber} />
              <Text style={T.h3}>Enter the 6-character code</Text>
              <Text style={T.small}>Your friend gets it on the room screen.</Text>
            </View>
            <Input
              value={code}
              onChangeText={(t) => {
                setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
                setError(null);
              }}
              placeholder="ABC123"
              autoCapitalize="characters"
              textAlign="center"
              style={[styles.codeInput, valid && styles.codeInputValid]}
              keyboardType="ascii-capable"
              onFocus={() => setFocused('code')}
              onBlur={() => setFocused(null)}
              focused={focused === 'code'}
              returnKey="go"
            />
            <Input
              value={pin}
              onChangeText={(t) => setPin(t.replace(/[^0-9]/g, '').slice(0, 4))}
              placeholder="PIN · only if the host set one"
              icon="lock-closed-outline"
              keyboardType="number-pad"
              maxLength={4}
              textAlign="center"
              onFocus={() => setFocused('pin')}
              onBlur={() => setFocused(null)}
              focused={focused === 'pin'}
            />
            {error ? <Badge text={error} tone="red" /> : null}
            <Btn label="Join room" icon="enter-outline" size="lg" disabled={!valid} onPress={join} />
            <PressScale onPress={paste}>
              <View style={styles.pasteRow}>
                <Ionicons name="clipboard-outline" size={13} color={C.amber} style={{ marginRight: 6 }} />
                <Text style={styles.pasteText}>Paste invite</Text>
              </View>
            </PressScale>
          </Card>
          </FadeInSection>

          {recents.length > 0 ? (
            <FadeInSection delay={120}>
            <Card style={{ gap: 10 }}>
              <Text style={T.h3}>Your recent rooms</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {recents.slice(0, 6).map((r) => (
                  <PressScale key={r.code + r.at} onPress={() => { setCode(r.code); setPin(r.pin ?? ''); }}>
                    <View style={styles.recentChip}>
                      <Text style={styles.recentChipText}>{r.code}</Text>
                    </View>
                  </PressScale>
                ))}
              </View>
            </Card>
            </FadeInSection>
          ) : null}

          <FadeInSection delay={180}>
          <Card style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <Ionicons name="information-circle-outline" size={18} color={C.violet} />
              <Text style={[T.h3, { fontSize: 14 }]}>Guests never sign in</Text>
            </View>
            <Text style={T.small}>
              The host picks the video and controls playback. You just need the code — and the same
              second as everyone else is guaranteed by the room.
            </Text>
          </Card>
          </FadeInSection>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  codeInput: {
    minHeight: 62,
  },
  codeInputValid: { borderColor: C.amber, backgroundColor: 'rgba(255,180,55,0.07)' },
  pasteRow: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,180,55,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.3)',
  },
  pasteText: { color: C.amber, fontSize: 12.5, fontWeight: '700' },
  recentChip: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.panelStrong,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentChipText: { color: C.text, fontWeight: '800', fontSize: 13, letterSpacing: 2.5 },
});
