import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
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

function hashSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function FloatingEmoji({ item, onDone }: FloatingProps): React.JSX.Element {
  const { left, drift, scale } = useMemo(() => {
    const r1 = hashSeed(item.id);
    const r2 = hashSeed(`${item.id}_d`);
    const r3 = hashSeed(`${item.id}_s`);
    return {
      left: 16 + r1 * 68,
      drift: (r2 - 0.5) * 86,
      scale: 0.9 + r3 * 0.55,
    };
  }, [item.id]);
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
