import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, R } from '../theme';
import { Avatar } from './ui';
import { CamBubbleViewProps } from './CamBubbleView.types';

export function CamBubbleView({
  name,
  color,
  isMe,
  isHost,
  speaking,
  muted,
  camOn,
  mirror,
  webStream,
  hideVideo,
  expanded,
  onPress,
}: CamBubbleViewProps): React.JSX.Element {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const label = isMe ? 'You' : name;
  const hasStream = camOn && Boolean(webStream) && !hideVideo;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (hasStream && webStream instanceof MediaStream) {
      if (el.srcObject !== webStream) {
        el.srcObject = webStream;
      }
      el.muted = true; // audio plays through dedicated WebRTC <audio> element; video element stays muted
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [hasStream, webStream]);

  if (hasStream) {
    const w = expanded ? 92 : 58;
    const vh = expanded ? 96 : 56;
    return (
      <Pressable
        onPress={onPress}
        style={[
          styles.camCard,
          { width: w },
          speaking && styles.cardSpeaking,
          !speaking && isHost && styles.cardHost,
        ]}
      >
        <div
          style={{
            width: w - 2,
            height: vh,
            backgroundColor: '#0B0B12',
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
              transform: mirror ? 'scaleX(-1)' : undefined,
            }}
          />
        </div>
        <View style={styles.footerBar}>
          {isHost ? <Ionicons name="star" size={9} color={C.amber} /> : null}
          <Text style={styles.footerName} numberOfLines={1}>
            {label}
          </Text>
          {muted ? (
            <Ionicons name="mic-off" size={9} color={C.red} />
          ) : speaking ? (
            <View style={styles.speakDot} />
          ) : null}
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable onPress={onPress} disabled={!onPress}>
      <View style={[styles.friendCol, speaking && styles.cardSpeaking]}>
        <View style={styles.avatarWrap}>
          <Avatar name={name} color={color} size={28} ring={speaking} />
          {isHost ? (
            <View style={styles.hostStarBadge}>
              <Ionicons name="star" size={9} color="#1D1406" />
            </View>
          ) : null}
          {muted ? (
            <View style={styles.mutedDotBadge}>
              <Ionicons name="mic-off" size={8} color="#fff" />
            </View>
          ) : null}
          {camOn ? (
            <View style={styles.camLiveBadge}>
              <Ionicons name="videocam" size={8} color="#fff" />
            </View>
          ) : null}
        </View>
        <Text style={styles.friendNameBelow} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  camCard: {
    borderRadius: 12,
    backgroundColor: 'rgba(10,11,18,0.92)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 4,
    height: 18,
    backgroundColor: 'rgba(12,13,20,0.96)',
  },
  footerName: {
    color: C.text,
    fontSize: 9.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  speakDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.green,
  },
  friendCol: {
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: R.m,
    backgroundColor: 'rgba(10,10,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    minWidth: 44,
  },
  cardSpeaking: {
    borderColor: C.green,
    backgroundColor: 'rgba(16,40,28,0.88)',
  },
  cardHost: {
    borderColor: 'rgba(255,180,55,0.55)',
  },
  avatarWrap: { position: 'relative' },
  hostStarBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: C.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mutedDotBadge: {
    position: 'absolute',
    bottom: -2,
    right: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: C.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  camLiveBadge: {
    position: 'absolute',
    bottom: -2,
    left: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: C.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendNameBelow: { color: C.text, fontSize: 9.5, fontWeight: '700', maxWidth: 48, textAlign: 'center' },
});
