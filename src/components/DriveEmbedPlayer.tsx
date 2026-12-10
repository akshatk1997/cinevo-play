import React from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { driveEmbedUrl } from '../lib/utils';
import { DriveEmbedPlayerProps } from './DriveEmbedPlayer.types';

export function DriveEmbedPlayer({
  fileId,
  width,
  height,
  onReady,
  onError,
}: DriveEmbedPlayerProps): React.JSX.Element {
  return (
    <View style={[styles.wrap, { width, height }]}>
      <WebView
        source={{ uri: driveEmbedUrl(fileId) }}
        style={styles.web}
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        mediaPlaybackRequiresUserAction={false}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        sharedCookiesEnabled
        setSupportMultipleWindows={false}
        onLoadEnd={() => onReady?.()}
        onError={() => onError?.()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: '#000',
    overflow: 'hidden',
  },
  web: {
    flex: 1,
    backgroundColor: '#000',
  },
});
