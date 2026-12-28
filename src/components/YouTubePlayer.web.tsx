import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { YouTubePlayerProps, YouTubePlayerRef, YTState } from './YouTubePlayer.types';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
    __cinevoYtCallbacks?: Array<() => void>;
  }
}

function loadYouTubeApi(cb: () => void): void {
  if (typeof window === 'undefined') return;
  if (window.YT && window.YT.Player) {
    cb();
    return;
  }
  if (!window.__cinevoYtCallbacks) {
    window.__cinevoYtCallbacks = [];
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      const list = window.__cinevoYtCallbacks || [];
      window.__cinevoYtCallbacks = [];
      list.forEach((fn) => fn());
    };
    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  }
  window.__cinevoYtCallbacks.push(cb);
}

function mapYtCode(code: number): YTState {
  switch (code) {
    case 0:
      return 'ended';
    case 1:
      return 'playing';
    case 2:
      return 'paused';
    case 3:
      return 'buffering';
    case 5:
      return 'video cued';
    default:
      return 'unstarted';
  }
}

export const YouTubePlayer = forwardRef<YouTubePlayerRef, YouTubePlayerProps>(
  function YouTubePlayer(
    { videoId, width, height, play, isHost, dataSaver, onReady, onChangeState, onError, onAutoplayMuted },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<any>(null);
    const readyRef = useRef(false);
    const playRef = useRef(play);
    playRef.current = play;
    const isHostRef = useRef(isHost);
    isHostRef.current = isHost;
    const callbacksRef = useRef({ onReady, onChangeState, onError, onAutoplayMuted });
    callbacksRef.current = { onReady, onChangeState, onError, onAutoplayMuted };
    const autoplayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastLoadedVideoRef = useRef<string>(videoId);

    const triggerPlayWithFallback = () => {
      const p = playerRef.current;
      if (!p || !readyRef.current) return;
      try {
        p.playVideo();
      } catch {
        /* ignore */
      }
      if (autoplayTimerRef.current) clearTimeout(autoplayTimerRef.current);
      autoplayTimerRef.current = setTimeout(() => {
        const cur = playerRef.current;
        if (!cur || !playRef.current || !readyRef.current) return;
        try {
          const st = cur.getPlayerState?.();
          // If browser autoplay policy blocked unmuted playVideo(), mute & start playing in sync
          if (st !== 1 && st !== 3) {
            cur.mute?.();
            cur.playVideo?.();
            callbacksRef.current.onAutoplayMuted?.(true);
          }
        } catch {
          /* ignore */
        }
      }, 600);
    };

    useImperativeHandle(
      ref,
      () => ({
        seekTo: (seconds, allowSeekAhead = true) => {
          if (!readyRef.current) return;
          try {
            playerRef.current?.seekTo?.(seconds, allowSeekAhead);
          } catch {
            /* ignore */
          }
        },
        setQuality: (quality: string) => {
          if (!readyRef.current) return;
          try {
            playerRef.current?.setPlaybackQuality?.(quality);
          } catch {
            /* ignore */
          }
        },
        getCurrentTime: async () => {
          if (!readyRef.current) return 0;
          try {
            const t = playerRef.current?.getCurrentTime?.();
            return typeof t === 'number' && Number.isFinite(t) ? t : 0;
          } catch {
            return 0;
          }
        },
        getDuration: async () => {
          if (!readyRef.current) return 0;
          try {
            const d = playerRef.current?.getDuration?.();
            return typeof d === 'number' && Number.isFinite(d) ? d : 0;
          } catch {
            return 0;
          }
        },
        playVideo: () => {
          triggerPlayWithFallback();
        },
        pauseVideo: () => {
          if (autoplayTimerRef.current) clearTimeout(autoplayTimerRef.current);
          if (!readyRef.current) return;
          try {
            playerRef.current?.pauseVideo?.();
          } catch {
            /* ignore */
          }
        },
        unMute: () => {
          if (!readyRef.current) return;
          try {
            playerRef.current?.unMute?.();
            playerRef.current?.setVolume?.(100);
            callbacksRef.current.onAutoplayMuted?.(false);
          } catch {
            /* ignore */
          }
        },
      }),
      []
    );

    useEffect(() => {
      let disposed = false;
      readyRef.current = false;
      lastLoadedVideoRef.current = videoId;

      loadYouTubeApi(() => {
        if (disposed || !containerRef.current || !window.YT?.Player) return;
        const mountEl = document.createElement('div');
        mountEl.style.width = '100%';
        mountEl.style.height = '100%';
        containerRef.current.innerHTML = '';
        containerRef.current.appendChild(mountEl);

        playerRef.current = new window.YT.Player(mountEl, {
          width: '100%',
          height: '100%',
          videoId,
          playerVars: {
            playsinline: 1,
            rel: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            controls: 1,
            disablekb: isHostRef.current ? 0 : 1,
            fs: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (disposed) return;
              readyRef.current = true;
              if (dataSaver) {
                try {
                  playerRef.current?.setPlaybackQuality?.('small');
                } catch {
                  /* ignore */
                }
              }
              callbacksRef.current.onReady?.();
              if (playRef.current) {
                triggerPlayWithFallback();
              }
            },
            onStateChange: (ev: { data: number }) => {
              if (disposed) return;
              const mapped = mapYtCode(ev.data);
              if (mapped === 'playing' && autoplayTimerRef.current) {
                clearTimeout(autoplayTimerRef.current);
              }
              callbacksRef.current.onChangeState?.(mapped);
            },
            onError: (ev: { data: number }) => {
              if (disposed) return;
              callbacksRef.current.onError?.(String(ev.data));
            },
          },
        });
      });

      return () => {
        disposed = true;
        readyRef.current = false;
        if (autoplayTimerRef.current) clearTimeout(autoplayTimerRef.current);
        try {
          playerRef.current?.destroy?.();
        } catch {
          /* ignore */
        }
        playerRef.current = null;
      };
      // Mount once per container lifecycle; videoId changes handled below
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      if (!readyRef.current || !playerRef.current || lastLoadedVideoRef.current === videoId) return;
      lastLoadedVideoRef.current = videoId;
      try {
        if (playRef.current) {
          playerRef.current.loadVideoById({ videoId });
          triggerPlayWithFallback();
        } else {
          playerRef.current.cueVideoById({ videoId });
        }
      } catch {
        /* ignore */
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [videoId]);

    useEffect(() => {
      if (!readyRef.current || !playerRef.current) return;
      try {
        playerRef.current.setPlaybackQuality?.(dataSaver ? 'small' : 'default');
      } catch {
        /* ignore */
      }
    }, [dataSaver]);

    useEffect(() => {
      if (!readyRef.current || !playerRef.current) return;
      if (play) {
        triggerPlayWithFallback();
      } else {
        if (autoplayTimerRef.current) clearTimeout(autoplayTimerRef.current);
        try {
          playerRef.current.pauseVideo?.();
        } catch {
          /* ignore */
        }
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [play]);

    return (
      <div
        ref={containerRef}
        style={{
          width,
          height,
          backgroundColor: '#000',
          overflow: 'hidden',
        }}
      />
    );
  }
);

export type { YouTubePlayerProps, YouTubePlayerRef, YTState };
