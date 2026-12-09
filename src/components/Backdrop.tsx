import React, { useEffect } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

/** Full-screen cinematic backdrop: deep obsidian stage with warm marquee glows. */
export function Backdrop({ glow = true }: { glow?: boolean }): React.JSX.Element {
  const breathe = useSharedValue(0);

  useEffect(() => {
    if (!glow) return;
    breathe.value = withRepeat(
      withTiming(1, { duration: 4800, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
  }, [glow, breathe]);

  const topStyle = useAnimatedStyle(() => ({
    opacity: 0.8 + breathe.value * 0.2,
    transform: [{ scale: 1 + breathe.value * 0.08 }],
  }));

  const bottomStyle = useAnimatedStyle(() => ({
    opacity: 0.78 + (1 - breathe.value) * 0.22,
    transform: [{ scale: 1 + (1 - breathe.value) * 0.07 }],
  }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient colors={['#0C0C14', '#060609']} style={StyleSheet.absoluteFill} />
      {glow && (
        <>
          <Animated.View style={[styles.blob, styles.topRight, topStyle]}>
            <LinearGradient
              colors={['rgba(255,180,55,0.17)', 'rgba(255,138,61,0.06)', 'rgba(255,138,61,0)']}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          <Animated.View style={[styles.blob, styles.bottomLeft, bottomStyle]}>
            <LinearGradient
              colors={['rgba(167,139,250,0.15)', 'rgba(167,139,250,0)']}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(4,4,7,0.85)']}
            style={styles.fade}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  blob: {
    position: 'absolute',
    width: 480,
    height: 480,
    borderRadius: 240,
    overflow: 'hidden',
  },
  topRight: { top: -200, right: -150 },
  bottomLeft: { bottom: -220, left: -170 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 240 },
});
