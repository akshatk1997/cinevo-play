export interface DriveEmbedPlayerRef {
  play: () => void;
  pause: () => void;
  seekTo: (sec: number) => void;
  getCurrentTime: () => Promise<number>;
}

export interface DriveEmbedPlayerProps {
  fileId: string;
  width: number;
  height: number;
  isHost?: boolean;
  onReady?: () => void;
  onPlayingChange?: (playing: boolean) => void;
  onTimeUpdate?: (pos: number, duration: number) => void;
  onSeek?: (pos: number) => void;
  onError?: () => void;
}
