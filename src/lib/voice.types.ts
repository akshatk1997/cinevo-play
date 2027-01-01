import { OutMsg, VoicePeerState, WireMsg } from './types';

export interface VoiceStateSnapshot {
  joined: boolean;
  joining: boolean;
  muted: boolean;
  deafened: boolean;
  camOn: boolean;
  camBusy: boolean;
  facing: 'user' | 'environment';
  localSpeaking: boolean;
  localStreamUrl: string | null;
  localWebStream: unknown | null;
  error: string | null;
  peers: Record<string, VoicePeerState>;
}

export interface VoiceController {
  join: () => Promise<void>;
  leave: () => void;
  setMuted: (muted: boolean) => void;
  setDeafened: (deafened: boolean) => void;
  setCameraEnabled: (enabled: boolean) => Promise<void>;
  toggleCamera: () => Promise<void>;
  flipCamera: () => Promise<void>;
  setDataSaver: (enabled: boolean) => void;
  broadcastStateIfJoined: () => void;
  handleSignal: (msg: WireMsg) => void;
  syncParticipants: (activeIds: string[]) => void;
  destroy: () => void;
}

export type VoiceSendFn = (msg: OutMsg) => void;
export type VoiceUpdateFn = (snapshot: VoiceStateSnapshot) => void;

export const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function callLimits(dataSaver: boolean): {
  audioBitrate: number;
  videoBitrate: number;
  width: number;
  height: number;
  frameRate: number;
} {
  return dataSaver
    ? { audioBitrate: 24_000, videoBitrate: 220_000, width: 320, height: 240, frameRate: 15 }
    : { audioBitrate: 64_000, videoBitrate: 550_000, width: 480, height: 360, frameRate: 24 };
}
