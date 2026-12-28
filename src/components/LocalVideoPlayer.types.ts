import { OutMsg, WireMsg } from '../lib/types';

export interface LocalVideoPlayerRef {
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  isSeekable: () => boolean;
  unMute: () => void;
  handleSignal: (msg: WireMsg) => void;
  requestStreamIfGuest: () => void;
}

export interface LocalVideoPlayerProps {
  uri: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  width: number;
  height: number;
  isHost: boolean;
  canControl?: boolean;
  me: string;
  dataSaver: boolean;
  sendSignal: (msg: OutMsg) => void;
  onReady?: (duration: number) => void;
  onTimeUpdate?: (pos: number, duration: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onSeek?: (pos: number) => void;
  onAutoplayMuted?: (muted: boolean) => void;
  onError?: () => void;
  onStreamStatus?: (status: string) => void;
}
