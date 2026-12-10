import React from 'react';
import { Alert, FlatList, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, T } from '../theme';
import { TabScreenProps } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { Badge, Btn, Card, EmptyState, FadeInSection, IconButton, PressScale } from '../components/ui';
import { Backdrop } from '../components/Backdrop';
import { RecentRoom } from '../lib/types';
import { sourceLabel, whenAgo } from '../lib/utils';

type Props = TabScreenProps<'Activity'>;

export function ActivityScreen({ navigation }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { recents, removeRecent, clearRecents } = useSettings();

  const confirmClear = (): void => {
    Alert.alert('Clear history?', 'Only this device is affected.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: clearRecents },
    ]);
  };

  const render = ({ item, index }: { item: RecentRoom; index: number }): React.JSX.Element => (
    <FadeInSection delay={Math.min(index * 60, 300)}>
    <Card style={styles.row}>
      <View style={styles.iconWrap}>
        <Ionicons
          name={
            item.sourceType === 'youtube'
              ? 'logo-youtube'
              : item.sourceType === 'drive'
              ? 'cloud-outline'
              : item.sourceType === 'local'
              ? 'folder-open-outline'
              : item.sourceType === 'url'
              ? 'play-outline'
              : 'people-outline'
          }
          size={17}
          color={C.amber}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={T.h3} numberOfLines={1}>
          {item.title || `Room ${item.code}`}
        </Text>
        <View style={styles.metaRow}>
          <View style={styles.codePill}>
            <Text style={styles.codeText}>{item.code}</Text>
          </View>
          <Badge text={item.role === 'host' ? 'HOST' : 'GUEST'} tone={item.role === 'host' ? 'amber' : 'violet'} />
          {item.sourceType ? <Text style={T.tiny}>{sourceLabel({ type: item.sourceType, src: '', title: '' })}</Text> : null}
        </View>
        <Text style={[T.tiny, { marginTop: 4 }]}>{whenAgo(item.at)}{item.pin ? ` · PIN protected` : ''}</Text>
      </View>
      <View style={{ gap: 8, alignItems: 'flex-end' }}>
        <PressScale onPress={() => navigation.navigate('Room', { code: item.code, pin: item.pin, role: item.role, source: item.source })}>
          <View style={styles.rejoinBtn}>
            <Ionicons name="play" size={13} color="#1D1406" style={{ marginRight: 5 }} />
            <Text style={styles.rejoinText}>{item.role === 'host' ? 'Reopen' : 'Rejoin'}</Text>
          </View>
        </PressScale>
        <IconButton icon="trash-outline" size={16} onPress={() => removeRecent(item.code)} style={{ width: 34, height: 34 }} />
      </View>
    </Card>
    </FadeInSection>
  );

  return (
    <View style={styles.root}>
      <Backdrop />
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <View>
          <Text style={T.h1}>Your rooms</Text>
          <Text style={[T.small, { marginTop: 4 }]}>Recent watch parties on this device.</Text>
        </View>
        {recents.length > 0 ? (
          <IconButton icon="trash-outline" color={C.red} onPress={confirmClear} />
        ) : null}
      </View>
      <FlatList
        data={recents}
        renderItem={render}
        keyExtractor={(r) => `${r.code}-${r.at}`}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: 30,
          gap: 12,
          maxWidth: 752,
          width: '100%',
          alignSelf: 'center',
        }}
        ListEmptyComponent={
          <EmptyState
            icon="time-outline"
            title="No rooms yet"
            note="Start a room or join a friend's code and it will show up here."
            action={
              <View style={{ gap: 10 }}>
                <Btn label="Start a room" icon="add" onPress={() => navigation.navigate('CreateRoom')} />
                <Btn label="Join with code" icon="key-outline" variant="ghost" onPress={() => navigation.navigate('JoinRoom')} />
              </View>
            }
          />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    maxWidth: 752,
    width: '100%',
    alignSelf: 'center',
  },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: 'rgba(255,180,55,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 5 },
  codePill: {
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.35)',
    borderRadius: 7,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  codeText: { color: C.amber, fontWeight: '800', fontSize: 11, letterSpacing: 2 },
  rejoinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.amber,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 32,
  },
  rejoinText: { color: '#1D1406', fontSize: 12, fontWeight: '800' },
});
