import React from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import { C } from '../theme';

/** Full-screen cinematic backdrop: deep obsidian stage with warm marquee glows. */
export function Backdrop({ glow = true }: { glow?: boolean }): React.JSX.Element {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient colors={['#0C0C14', '#060609']} style={StyleSheet.absoluteFill} />
      {glow && (
        <>
          <LinearGradient
            colors={['rgba(255,180,55,0.17)', 'rgba(255,138,61,0.06)', 'rgba(255,138,61,0)']}
            style={[styles.blob, styles.topRight]}
          />
          <LinearGradient
            colors={['rgba(167,139,250,0.15)', 'rgba(167,139,250,0)']}
            style={[styles.blob, styles.bottomLeft]}
          />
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
  },
  topRight: { top: -200, right: -150 },
  bottomLeft: { bottom: -220, left: -170 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 240 },
});
