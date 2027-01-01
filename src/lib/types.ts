export type SourceType = 'youtube' | 'drive' | 'url' | 'local';

export interface MediaSource {
  type: SourceType;
  /** youtube -> videoId, drive/url/local -> streaming url or local uri */
  src: string;
  title: string;
  /** Google Drive file id when type === 'drive' */
  driveId?: string;
  /** Local file metadata when type === 'local' */
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  viewerControls?: boolean;
}

export interface ChatMsg {
  id: string;
  from: string;
  name: string;
  color: string;
  text: string;
  gifUrl?: string;
  at: number;
}

export interface Participant {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  last: number;
}

export interface RecentRoom {
  code: string;
  pin?: string;
  title: string;
  role: 'host' | 'guest';
  sourceType: SourceType | null;
  source?: MediaSource;
  at: number;
}

export type RoomRole = 'host' | 'guest';

export interface RoomParams {
  code: string;
  pin?: string;
  role: RoomRole;
  source?: MediaSource;
}

export type ChannelStatus = 'idle' | 'connecting' | 'online' | 'offline';

export interface VoicePeerState {
  joined: boolean;
  muted: boolean;
  camOn: boolean;
  facing?: 'user' | 'environment';
  speaking: boolean;
  connected: boolean;
  streamUrl?: string | null;
  webStream?: unknown | null;
}

export interface RtcIceCandidateInit {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}

export type WireMsg = (
  | { t: 'hello'; from: string; name: string; color: string }
  | { t: 'presence'; from: string; name: string; color: string; isHost: boolean }
  | { t: 'clock-ping'; from: string; t0: number }
  | { t: 'clock-pong'; from: string; to: string; t0: number; serverTs: number }
  | { t: 'state'; from: string; playing: boolean; pos: number; ts: number; src: MediaSource | null }
  | { t: 'action'; from: string; kind: 'play' | 'pause' | 'seek'; pos: number; ts?: number }
  | { t: 'chat'; from: string; id: string; name: string; color: string; text: string; gifUrl?: string; at: number }
  | { t: 'react'; from: string; emoji: string }
  | { t: 'voice-state'; from: string; joined: boolean; muted: boolean; cam?: boolean; facing?: 'user' | 'environment' }
  | {
      t: 'rtc';
      from: string;
      to: string;
      kind: 'offer' | 'answer' | 'ice' | 'bye';
      sdp?: string;
      candidate?: RtcIceCandidateInit;
    }
  | {
      t: 'local-rtc';
      from: string;
      to?: string;
      kind: 'ready' | 'need' | 'offer' | 'answer' | 'ice' | 'bye';
      sdp?: string;
      candidate?: RtcIceCandidateInit;
      fileName?: string;
      fileSize?: number;
      mimeType?: string;
      mode?: 'stream' | 'transfer';
    }
  | { t: 'bye'; from: string }
) & { pin?: string };

/** A WireMsg without the auto-attached pin (distributes over the union). */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type OutMsg = DistributiveOmit<WireMsg, 'pin'>;
