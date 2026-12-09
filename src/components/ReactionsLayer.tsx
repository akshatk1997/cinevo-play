import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

export interface ReactionBurst {
  id: string;
  emoji: string;
}

interface FloatingProps {
  item: ReactionBurst;
  onDone: (id: string) => void;
}

function FloatingEmoji({ item, onDone }: FloatingProps): React.JSX.Element {
  const left = useMemo(() => 18 + Math.random() * 64, []);
  const drift = useMemo(() => (Math.random() - 0.5) * 90, []);
  const scale = useMemo(() => 0.9 + Math.random() * 0.6, []);
  const t = useSharedValue(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    t.value = withTiming(1, { duration: 2100, easing: Easing.out(Easing.quad) });
    timer.current = setTimeout(() => onDone(item.id), 2200);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(t.value, [0, 1], [0, -250]) },
      { translateX: t.value * drift },
      { scale: interpolate(t.value, [0, 0.25, 1], [0.5, scale, scale * 0.9]) },
    ],
    opacity: interpolate(t.value, [0, 0.15, 0.8, 1], [0, 1, 0.9, 0]),
  }));

  return (
    <Animated.Text style={[styles.emoji, { left: `${left}%` }, style]}>
      {item.emoji}
    </Animated.Text>
  );
}

export function ReactionsLayer({
  bursts,
  onDone,
}: {
  bursts: ReactionBurst[];
  onDone: (id: string) => void;
}): React.JSX.Element {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {bursts.map((b) => (
        <FloatingEmoji key={b.id} item={b} onDone={onDone} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  emoji: {
    position: 'absolute',
    bottom: 14,
    fontSize: 30,
  },
});
