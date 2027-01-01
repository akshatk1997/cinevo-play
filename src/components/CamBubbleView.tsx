import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, R } from '../theme';
import { Avatar } from './ui';
import { CamBubbleViewProps } from './CamBubbleView.types';

function loadRtcView(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-webrtc')?.RTCView ?? null;
  } catch {
    return null;
  }
}

const RtcVideoView = loadRtcView();

export function CamBubbleView({
  name,
  color,
  isMe,
  isHost,
  speaking,
  muted,
  camOn,
  mirror,
  streamUrl,
  zOrder = 1,
  hideVideo,
  expanded,
  onPress,
}: CamBubbleViewProps): React.JSX.Element {
  const showRtc = Boolean(RtcVideoView && camOn && streamUrl && !hideVideo);
  const label = isMe ? 'You' : name;

  if (showRtc && streamUrl && RtcVideoView) {
    const w = expanded ? 86 : 56;
    const vh = expanded ? 92 : 56;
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
        <View style={[styles.videoBox, { width: w - 2, height: vh }]}>
          <RtcVideoView
            streamURL={streamUrl}
            style={StyleSheet.absoluteFill}
            objectFit="cover"
            mirror={Boolean(mirror)}
            zOrder={zOrder}
          />
        </View>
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
  videoBox: {
    backgroundColor: '#0B0B12',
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
