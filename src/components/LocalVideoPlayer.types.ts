import { OutMsg, WireMsg } from '../lib/types';

export interface LocalVideoPlayerRef {
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  unMute: () => void;
  handleSignal: (msg: WireMsg) => void;
  requestStreamIfGuest: () => void;
}

export interface LocalVideoPlayerProps {
  uri: string;
  fileName?: string;
  fileSize?: number;
  width: number;
  height: number;
  isHost: boolean;
  me: string;
  dataSaver: boolean;
  sendSignal: (msg: OutMsg) => void;
  onReady?: (duration: number) => void;
  onTimeUpdate?: (pos: number, duration: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onAutoplayMuted?: (muted: boolean) => void;
  onError?: () => void;
  onStreamStatus?: (status: string) => void;
}
