import { OutMsg, VoicePeerState, WireMsg } from './types';

export interface VoiceStateSnapshot {
  joined: boolean;
  joining: boolean;
  muted: boolean;
  deafened: boolean;
  localSpeaking: boolean;
  error: string | null;
  peers: Record<string, VoicePeerState>;
}

export interface VoiceController {
  join: () => Promise<void>;
  leave: () => void;
  setMuted: (muted: boolean) => void;
  setDeafened: (deafened: boolean) => void;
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
];
