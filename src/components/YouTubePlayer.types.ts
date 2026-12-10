export type YTState = 'unstarted' | 'ended' | 'playing' | 'paused' | 'buffering' | 'video cued';

export interface YouTubePlayerRef {
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => Promise<number>;
  getDuration: () => Promise<number>;
  playVideo: () => void;
  pauseVideo: () => void;
  unMute: () => void;
  setQuality?: (quality: string) => void;
}

export interface YouTubePlayerProps {
  videoId: string;
  width: number;
  height: number;
  play: boolean;
  isHost: boolean;
  dataSaver?: boolean;
  onReady?: () => void;
  onChangeState?: (state: YTState) => void;
  onError?: (err: string) => void;
  onAutoplayMuted?: (muted: boolean) => void;
}
