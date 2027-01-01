import React, { forwardRef, useCallback, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { driveEmbedUrl } from '../lib/utils';
import { DriveEmbedPlayerProps, DriveEmbedPlayerRef } from './DriveEmbedPlayer.types';

interface WebViewHandle {
  injectJavaScript?: (script: string) => void;
}

const BridgedWebView = WebView as unknown as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebViewHandle> }
>;

const DRIVE_BRIDGE_JS = `
(function () {
  if (window.__cinevoDriveBridge) return;
  window.__cinevoDriveBridge = true;
  var boundVideo = null;
  var suppressUntil = 0;

  function post(payload) {
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    } catch (e) {}
  }

  function findVideo() {
    var v = document.querySelector('video');
    if (v) return v;
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) {
      try {
        var doc = frames[i].contentDocument;
        var fv = doc && doc.querySelector('video');
        if (fv) return fv;
      } catch (e) {}
    }
    return null;
  }

  function bind() {
    var v = findVideo();
    if (!v || v === boundVideo) return;
    boundVideo = v;
    post({ t: 'ready', duration: isFinite(v.duration) ? v.duration : 0 });

    v.addEventListener('play', function () {
      if (Date.now() < suppressUntil) return;
      post({ t: 'play', pos: v.currentTime || 0 });
    });
    v.addEventListener('pause', function () {
      if (Date.now() < suppressUntil) return;
      post({ t: 'pause', pos: v.currentTime || 0 });
    });
    v.addEventListener('seeked', function () {
      if (Date.now() < suppressUntil) return;
      post({ t: 'seek', pos: v.currentTime || 0 });
    });
    v.addEventListener('loadedmetadata', function () {
      post({ t: 'ready', duration: isFinite(v.duration) ? v.duration : 0 });
    });
  }

  setInterval(function () {
    bind();
    if (boundVideo) {
      post({
        t: 'time',
        pos: boundVideo.currentTime || 0,
        duration: isFinite(boundVideo.duration) ? boundVideo.duration : 0,
        playing: !boundVideo.paused
      });
    }
  }, 500);

  window.__cinevoDrive = {
    play: function () {
      var v = findVideo();
      if (!v) return;
      suppressUntil = Date.now() + 700;
      try {
        var p = v.play();
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
    },
    pause: function () {
      var v = findVideo();
      if (!v) return;
      suppressUntil = Date.now() + 700;
      try { v.pause(); } catch (e) {}
    },
    seek: function (sec) {
      var v = findVideo();
      if (!v) return;
      suppressUntil = Date.now() + 900;
      try { v.currentTime = Number(sec) || 0; } catch (e) {}
    }
  };
})();
true;
`;

/**
 * Fallback Google Drive player via Android WebView with injected `<video>` DOM bridge
 * so host/guest Play, Pause, and Seek stay synced even when Drive blocks direct binary streams.
 */
export const DriveEmbedPlayer = forwardRef<DriveEmbedPlayerRef, DriveEmbedPlayerProps>(
  function DriveEmbedPlayer(
    { fileId, width, height, isHost = false, onReady, onPlayingChange, onTimeUpdate, onSeek, onError },
    ref
  ): React.JSX.Element {
    const webRef = useRef<WebViewHandle | null>(null);
    const lastPosRef = useRef(0);
    const canInteract = isHost;

    useImperativeHandle(ref, () => ({
      play: () => {
        webRef.current?.injectJavaScript?.('window.__cinevoDrive && window.__cinevoDrive.play(); true;');
      },
      pause: () => {
        webRef.current?.injectJavaScript?.('window.__cinevoDrive && window.__cinevoDrive.pause(); true;');
      },
      seekTo: (sec: number) => {
        const s = Number.isFinite(sec) ? Math.max(0, sec) : 0;
        lastPosRef.current = s;
        webRef.current?.injectJavaScript?.(`window.__cinevoDrive && window.__cinevoDrive.seek(${s}); true;`);
      },
      getCurrentTime: async () => lastPosRef.current,
    }));

    const onMessage = useCallback(
      (ev: WebViewMessageEvent) => {
        try {
          const msg = JSON.parse(ev.nativeEvent.data) as {
            t?: string;
            pos?: number;
            duration?: number;
          };
          if (typeof msg.pos === 'number' && Number.isFinite(msg.pos)) {
            lastPosRef.current = msg.pos;
          }
          if (msg.t === 'ready') {
            onReady?.();
          } else if (msg.t === 'play') {
            onPlayingChange?.(true);
          } else if (msg.t === 'pause') {
            onPlayingChange?.(false);
          } else if (msg.t === 'seek' && typeof msg.pos === 'number') {
            onSeek?.(msg.pos);
          } else if (msg.t === 'time' && typeof msg.pos === 'number') {
            onTimeUpdate?.(msg.pos, msg.duration ?? 0);
          }
        } catch {
          /* ignore non-JSON WebView messages */
        }
      },
      [onPlayingChange, onReady, onSeek, onTimeUpdate]
    );

    return (
      <View
        style={[styles.wrap, { width, height }]}
        pointerEvents={canInteract ? 'auto' : 'none'}
      >
        <BridgedWebView
          ref={webRef}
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
          injectedJavaScript={DRIVE_BRIDGE_JS}
          onMessage={onMessage}
          onLoadEnd={() => onReady?.()}
          onError={() => onError?.()}
        />
      </View>
    );
  }
);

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
