import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  ListRenderItem,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { C, R } from '../theme';
import { ChatMsg } from '../lib/types';

export const QUICK_REACTIONS = ['❤️', '😂', '🔥', '😮', '👏', '🍿'];
const GIF_URL_RE = /(https?:\/\/\S+?(?:\.gif(?:\?\S*)?|media\.tenor\.com\/\S+|c\.tenor\.com\/\S+|media\d*\.giphy\.com\/\S+))/i;

export function ChatPanel({
  messages,
  onSend,
  onReact,
  hideQuickRow,
}: {
  messages: ChatMsg[];
  onSend: (text: string, gifUrl?: string) => void;
  onReact: (emoji: string) => void;
  hideQuickRow?: boolean;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [showQuick, setShowQuick] = useState(false);

  const send = useCallback(() => {
    const t = text.trim();
    if (!t) return;
    const match = t.match(GIF_URL_RE);
    if (match) {
      const gifUrl = match[1];
      const rest = t.replace(match[1], '').trim();
      onSend(rest, gifUrl);
    } else {
      onSend(t);
    }
    setText('');
  }, [text, onSend]);

  const renderItem: ListRenderItem<ChatMsg> = ({ item }) => <Bubble msg={item} />;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
      keyboardVerticalOffset={0}
    >
      {!hideQuickRow ? (
        <View style={styles.loungeHeader}>
          <View style={styles.loungeDot} />
          <Text style={styles.loungeTitle}>Room chat</Text>
          <Text style={styles.loungeSub}>Supports Gboard GIFs</Text>
        </View>
      ) : null}

      {messages.length === 0 ? (
        <View style={styles.empty}>
          <View style={styles.emptyBadge}>
            <Ionicons name="chatbubbles-outline" size={18} color={C.amber} />
          </View>
          <Text style={styles.emptyText}>Say hi — everyone in the room sees messages & reactions live.</Text>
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
          {QUICK_REACTIONS.map((e) => (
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
      <View style={styles.inputRow}>
        <Pressable style={styles.round} onPress={() => setShowQuick((v) => !v)}>
          <Ionicons name={showQuick ? 'close' : 'happy-outline'} size={20} color={showQuick ? C.amber : C.sub} />
        </Pressable>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Message or paste GIF…"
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
  const opacity = useSharedValue(0);
  const ty = useSharedValue(6);

  useEffect(() => {
    const easing = Easing.out(Easing.cubic);
    opacity.value = withTiming(1, { duration: 150, easing });
    ty.value = withTiming(0, { duration: 150, easing });
  }, [opacity, ty]);

  const anim = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: ty.value }],
  }));

  const time = new Date(msg.at).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <Animated.View style={[styles.bubbleWrap, { borderLeftColor: msg.color }, anim]}>
      <View style={styles.bubbleHead}>
        <View style={[styles.dot, { backgroundColor: msg.color }]} />
        <Text style={[styles.name, { color: msg.color }]}>{msg.name}</Text>
        <Text style={styles.time}>{time}</Text>
      </View>
      {msg.gifUrl ? (
        <Image source={{ uri: msg.gifUrl }} style={styles.chatGif} contentFit="cover" />
      ) : null}
      {msg.text ? <Text style={styles.text}>{msg.text}</Text> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loungeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  loungeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.green },
  loungeTitle: { color: C.text, fontSize: 12.5, fontWeight: '800', letterSpacing: 0.3 },
  loungeSub: { marginLeft: 'auto', color: C.faint, fontSize: 10.5, fontWeight: '600' },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 12,
    overflow: 'hidden',
  },
  emptyBadge: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    color: C.faint,
    fontSize: 12.5,
    marginTop: 8,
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
    height: 40,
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
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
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
    backgroundColor: 'rgba(10,11,18,0.85)',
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
    backgroundColor: 'rgba(21,22,34,0.9)',
    borderWidth: 1,
    borderColor: C.border,
    borderLeftWidth: 3,
    borderRadius: R.m,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bubbleHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  dot: { width: 7, height: 7, borderRadius: 4, marginRight: 6 },
  name: { fontSize: 12.5, fontWeight: '800' },
  time: { fontSize: 10.5, color: C.faint, marginLeft: 'auto', fontWeight: '600' },
  text: { color: C.text, fontSize: 14.5, lineHeight: 20, fontWeight: '400' },
  chatGif: { width: 170, height: 110, borderRadius: R.m, marginTop: 6, backgroundColor: '#000' },
});
