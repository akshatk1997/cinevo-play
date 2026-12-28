import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import YoutubeIframe, { PLAYER_STATES, YoutubeIframeRef } from 'react-native-youtube-iframe';
import { YouTubePlayerProps, YouTubePlayerRef, YTState } from './YouTubePlayer.types';

export const YouTubePlayer = forwardRef<YouTubePlayerRef, YouTubePlayerProps>(
  function YouTubePlayer({ videoId, width, height, play, isHost: _isHost, onReady, onChangeState, onError }, ref) {
    const innerRef = useRef<YoutubeIframeRef | null>(null);
    const [playOverride, setPlayOverride] = useState<boolean | null>(null);
    const effectivePlay = playOverride !== null ? playOverride : play;

    useImperativeHandle(
      ref,
      () => ({
        seekTo: (seconds, allowSeekAhead = true) => {
          innerRef.current?.seekTo(seconds, allowSeekAhead);
        },
        getCurrentTime: async () => {
          return (await innerRef.current?.getCurrentTime()) ?? 0;
        },
        getDuration: async () => {
          return (await innerRef.current?.getDuration()) ?? 0;
        },
        playVideo: () => {
          setPlayOverride(true);
          setTimeout(() => setPlayOverride(null), 300);
        },
        pauseVideo: () => {
          setPlayOverride(false);
          setTimeout(() => setPlayOverride(null), 300);
        },
        unMute: () => {
          /* Native WebView handles sound directly */
        },
      }),
      []
    );

    const mapState = (s: PLAYER_STATES): YTState => {
      switch (s) {
        case PLAYER_STATES.PLAYING:
          return 'playing';
        case PLAYER_STATES.PAUSED:
          return 'paused';
        case PLAYER_STATES.ENDED:
          return 'ended';
        case PLAYER_STATES.BUFFERING:
          return 'buffering';
        case PLAYER_STATES.VIDEO_CUED:
          return 'video cued';
        default:
          return 'unstarted';
      }
    };

    return (
      <YoutubeIframe
        ref={innerRef}
        height={height}
        width={width}
        videoId={videoId}
        play={effectivePlay}
        useLocalHTML
        baseUrlOverride="https://akshatk1997.github.io/cinevo-play/"
        onReady={onReady}
        onError={onError}
        onChangeState={(s: PLAYER_STATES) => onChangeState?.(mapState(s))}
        initialPlayerParams={{
          preventFullScreen: true,
          rel: false,
          iv_load_policy: 3,
          color: 'white',
          controls: true,
        }}
        webViewProps={{
          allowsInlineMediaPlayback: true,
          mediaPlaybackRequiresUserAction: false,
          javaScriptEnabled: true,
          domStorageEnabled: true,
          thirdPartyCookiesEnabled: true,
          mixedContentMode: 'always',
          setSupportMultipleWindows: false,
          originWhitelist: ['*'],
          onShouldStartLoadWithRequest: (req: { url?: string }) => {
            const url = req?.url || '';
            return (
              url.startsWith('about:') ||
              url.startsWith('data:') ||
              url.startsWith('https://akshatk1997.github.io') ||
              url.startsWith('https://www.youtube.com') ||
              url.startsWith('https://www.youtube-nocookie.com') ||
              url.startsWith('https://m.youtube.com') ||
              url.startsWith('https://youtu.be')
            );
          },
        }}
      />
    );
  }
);

export type { YouTubePlayerProps, YouTubePlayerRef, YTState };
