import React, { useCallback, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  ListRenderItem,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { C, R } from '../theme';
import { ChatMsg } from '../lib/types';

const QUICK = ['❤️', '😂', '🔥', '😮', '👏', '🍿'];
const GIFS = [
  { label: 'Laugh', url: 'https://media.giphy.com/media/10JhviFuU2gWD6/giphy.gif' },
  { label: 'Love', url: 'https://media.giphy.com/media/l4pTdcifPZLpDjL1e/giphy.gif' },
  { label: 'Fire', url: 'https://media.giphy.com/media/3o7abB06u9bNzA8lu8/giphy.gif' },
  { label: 'Clap', url: 'https://media.giphy.com/media/l3q2XhfQ8oCkm1Ts4/giphy.gif' },
  { label: 'Shocked', url: 'https://media.giphy.com/media/l3q2K5jinAlChoCLS/giphy.gif' },
  { label: 'Party', url: 'https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif' },
];

export function ChatPanel({
  messages,
  onSend,
  onReact,
}: {
  messages: ChatMsg[];
  onSend: (text: string, gifUrl?: string) => void;
  onReact: (emoji: string) => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [showQuick, setShowQuick] = useState(false);
  const [showGifs, setShowGifs] = useState(false);

  const send = useCallback(() => {
    const t = text.trim();
    if (!t) return;
    onSend(t);
    setText('');
  }, [text, onSend]);

  const renderItem: ListRenderItem<ChatMsg> = ({ item }) => <Bubble msg={item} />;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
      keyboardVerticalOffset={0}
    >
      {messages.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="chatbubbles-outline" size={20} color={C.faint} />
          <Text style={styles.emptyText}>Say hi — everyone in the room sees this instantly.</Text>
        </View>
      ) : (
        <FlatList
          data={[...messages].reverse()}
          renderItem={renderItem}
          keyExtractor={(m) => m.id}
          inverted
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingVertical: 10, paddingHorizontal: 14 }}
          showsVerticalScrollIndicator={false}
        />
      )}
      {showQuick ? (
        <View style={styles.quickRow}>
          {QUICK.map((e) => (
            <Pressable
              key={e}
              style={styles.quickBtn}
              onPress={() => {
                onReact(e);
                setShowQuick(false);
              }}
            >
              <Text style={{ fontSize: 20 }}>{e}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {showGifs ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.gifBar} contentContainerStyle={{ gap: 8, paddingHorizontal: 4 }}>
          {GIFS.map((g) => (
            <Pressable
              key={g.label}
              style={styles.gifCard}
              onPress={() => {
                onSend('', g.url);
                setShowGifs(false);
              }}
            >
              <Image source={{ uri: g.url }} style={styles.gifThumb} contentFit="cover" />
              <Text style={styles.gifLabel}>{g.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.inputRow}>
        <Pressable
          style={styles.round}
          onPress={() => {
            setShowQuick((v) => !v);
            setShowGifs(false);
          }}
        >
          <Ionicons name={showQuick ? 'close' : 'happy-outline'} size={20} color={showQuick ? C.amber : C.sub} />
        </Pressable>
        <Pressable
          style={styles.round}
          onPress={() => {
            setShowGifs((v) => !v);
            setShowQuick(false);
          }}
        >
          <Text style={{ color: showGifs ? C.amber : C.sub, fontSize: 11, fontWeight: '800' }}>GIF</Text>
        </Pressable>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Message the room"
          placeholderTextColor={C.faint}
          style={styles.input}
          returnKeyType="send"
          onSubmitEditing={send}
          blurOnSubmit={false}
        />
        <Pressable style={[styles.round, styles.send]} onPress={send} disabled={!text.trim()}>
          <Ionicons name="send" size={17} color={text.trim() ? '#1D1406' : C.faint} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

function Bubble({ msg }: { msg: ChatMsg }): React.JSX.Element {
  const time = new Date(msg.at).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <View style={styles.bubbleWrap}>
      <View style={styles.bubbleHead}>
        <View style={[styles.dot, { backgroundColor: msg.color }]} />
        <Text style={[styles.name, { color: msg.color }]}>{msg.name}</Text>
        <Text style={styles.time}>{time}</Text>
      </View>
      {msg.gifUrl ? (
        <Image source={{ uri: msg.gifUrl }} style={styles.chatGif} contentFit="cover" />
      ) : null}
      {msg.text ? <Text style={styles.text}>{msg.text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  emptyText: {
    color: C.faint,
    fontSize: 12.5,
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 17,
  },
  quickRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingBottom: 6,
    gap: 6,
  },
  quickBtn: {
    flex: 1,
    height: 42,
    borderRadius: R.m,
    backgroundColor: C.panelStrong,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 8,
  },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.panelStrong,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  send: { backgroundColor: C.amber, borderColor: C.amber },
  input: {
    flex: 1,
    color: C.text,
    fontSize: 14.5,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: R.pill,
    paddingHorizontal: 16,
    minHeight: 40,
    maxHeight: 90,
    paddingVertical: 8,
  },
  bubbleWrap: {
    marginBottom: 10,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: R.m,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bubbleHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 7 },
  name: { fontSize: 12.5, fontWeight: '800' },
  time: { fontSize: 10.5, color: C.faint, marginLeft: 8, fontWeight: '600' },
  text: { color: C.text, fontSize: 14.5, lineHeight: 20, fontWeight: '400' },
  chatGif: { width: 170, height: 110, borderRadius: R.m, marginTop: 6, backgroundColor: '#000' },
  gifBar: { maxHeight: 92, marginBottom: 8 },
  gifCard: { alignItems: 'center', gap: 3 },
  gifThumb: { width: 84, height: 64, borderRadius: R.s, backgroundColor: '#000', borderWidth: 1, borderColor: C.border },
  gifLabel: { color: C.sub, fontSize: 10, fontWeight: '700' },
});
