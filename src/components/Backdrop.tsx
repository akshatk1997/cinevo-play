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

/** Full-screen cinematic backdrop: deep obsidian stage with breathing ambient cinema glows. */
export function Backdrop({ glow = true }: { glow?: boolean }): React.JSX.Element {
  const breathe = useSharedValue(0);

  useEffect(() => {
    if (!glow) return;
    breathe.value = withRepeat(
      withTiming(1, { duration: 5200, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
  }, [glow, breathe]);

  const topStyle = useAnimatedStyle(() => ({
    opacity: 0.8 + breathe.value * 0.2,
    transform: [
      { scale: 1 + breathe.value * 0.09 },
      { translateY: breathe.value * 12 },
    ],
  }));

  const bottomStyle = useAnimatedStyle(() => ({
    opacity: 0.78 + (1 - breathe.value) * 0.22,
    transform: [
      { scale: 1 + (1 - breathe.value) * 0.08 },
      { translateX: (1 - breathe.value) * 10 },
    ],
  }));

  const midStyle = useAnimatedStyle(() => ({
    opacity: 0.5 + breathe.value * 0.3,
    transform: [{ scale: 0.96 + breathe.value * 0.08 }],
  }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient colors={['#0D0D18', '#050508']} style={StyleSheet.absoluteFill} />
      {glow && (
        <>
          <Animated.View style={[styles.blob, styles.topRight, topStyle]}>
            <LinearGradient
              colors={['rgba(255,180,55,0.20)', 'rgba(255,132,56,0.07)', 'rgba(255,132,56,0)']}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          <Animated.View style={[styles.midOrb, styles.centerLeft, midStyle]}>
            <LinearGradient
              colors={['rgba(56,189,248,0.09)', 'rgba(56,189,248,0)']}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          <Animated.View style={[styles.blob, styles.bottomLeft, bottomStyle]}>
            <LinearGradient
              colors={['rgba(167,139,250,0.16)', 'rgba(167,139,250,0)']}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(4,4,7,0.88)']}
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
    width: 500,
    height: 500,
    borderRadius: 250,
    overflow: 'hidden',
  },
  midOrb: {
    position: 'absolute',
    width: 340,
    height: 340,
    borderRadius: 170,
    overflow: 'hidden',
  },
  topRight: { top: -210, right: -150 },
  centerLeft: { top: '34%', left: -170 },
  bottomLeft: { bottom: -220, right: -160 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 240 },
});
