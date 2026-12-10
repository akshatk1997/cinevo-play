import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { MediaSource, SourceType } from './types';

export function makeId(prefix = 'id'): string {
  const u = Crypto.randomUUID ? Crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  return `${prefix}_${u}`;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeRoomCode(len = 6): string {
  const bytes = Crypto.getRandomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

export function makePin(): string {
  const b = Crypto.getRandomBytes(1);
  return String(1000 + (b[0] % 9000));
}

/** Extract a YouTube video id from any common URL shape (or a bare id). */
export function parseYouTubeId(raw: string): string | null {
  const url = raw.trim();
  if (!url) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(url)) return url;
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.split('/')[1];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (u.pathname.startsWith('/watch')) {
        const v = u.searchParams.get('v');
        return v && /^[a-zA-Z0-9_-]{11}$/.test(v) ? v : null;
      }
      const m = u.pathname.match(/\/(shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[2];
    }
  } catch {
    /* not a url */
  }
  return null;
}

/** Extract the file id from a Google Drive link. */
export function parseDriveFileId(raw: string): string | null {
  const url = raw.trim();
  if (!url) return null;
  if (/^[a-zA-Z0-9_-]{20,}$/.test(url)) return url;
  const patterns = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/,
    /[?&]id=([a-zA-Z0-9_-]{10,})/,
    /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]{10,})/,
    /drive\.google\.com\/uc\?id=([a-zA-Z0-9_-]{10,})/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

export function driveDirectUrl(fileId: string, accessToken?: string | null): string {
  if (accessToken) {
    return `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&access_token=${accessToken}`;
  }
  return `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`;
}

export function driveEmbedUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${fileId}/preview`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return 'Unknown size';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function youTubeThumb(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec % 60);
  const m = Math.floor((sec / 60) % 60);
  const h = Math.floor(sec / 3600);
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function whenAgo(at: number): string {
  const d = Date.now() - at;
  const min = Math.floor(d / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export interface SampleItem {
  id: string;
  title: string;
  note: string;
  video: string;
  poster: string;
}

/** Instant classics: public-domain films from Google's open sample bucket (CORS-friendly). */
export const SAMPLES: SampleItem[] = [
  {
    id: 'bigbuckbunny',
    title: 'Big Buck Bunny',
    note: 'The Blender Institute classic — a fluffy giant with a plan.',
    video: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
    poster: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/images/BigBuckBunny.jpg',
  },
  {
    id: 'sintel',
    title: 'Sintel',
    note: 'A lone warrior searches for her dragon. Gorgeous animation.',
    video: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4',
    poster: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/images/Sintel.jpg',
  },
  {
    id: 'tearsofsteel',
    title: 'Tears of Steel',
    note: 'Sci-fi short set against a future Amsterdam.',
    video: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
    poster: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/images/TearsOfSteel.jpg',
  },
  {
    id: 'elephantsdream',
    title: "Elephants Dream",
    note: 'The surreal machine world where it all began.',
    video: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
    poster: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/images/ElephantsDream.jpg',
  },
];

export interface ParsedInput {
  ok: boolean;
  error?: string;
  type?: SourceType;
  src?: string;
  id?: string;
  preview?: string;
  hint?: string;
}

export function parseMediaInput(type: SourceType, text: string): ParsedInput {
  const t = text.trim();
  if (!t) return { ok: false, error: 'Paste a link to get started.' };
  if (type === 'youtube') {
    const id = parseYouTubeId(t);
    if (!id) return { ok: false, error: 'That does not look like a YouTube link or video id.' };
    return { ok: true, type, src: id, id, preview: youTubeThumb(id) };
  }
  if (type === 'drive') {
    const id = parseDriveFileId(t);
    if (!id) return { ok: false, error: 'That does not look like a Google Drive file link.' };
    return {
      ok: true,
      type,
      src: driveDirectUrl(id),
      id,
      hint: 'Public files stream instantly. For private files, connect Google in Profile first.',
    };
  }
  if (/^https?:\/\/.+/i.test(t) && /\.(mp4|webm|m3u8|mov|mkv)(\?|$)/i.test(t)) {
    return { ok: true, type: 'url', src: t, hint: 'Direct video link detected.' };
  }
  return { ok: false, error: 'Enter a direct link ending in .mp4, .webm or .m3u8.' };
}

export function inviteUrl(code: string, pin?: string): string {
  const base = Platform.OS === 'web' && typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}`
    : 'https://cinevo.app/';
  const q = pin ? `?room=${code}&pin=${pin}` : `?room=${code}`;
  return `${base}${q}`;
}

export function parseInviteUrl(raw: string): { code: string; pin?: string } | null {
  if (!raw) return null;
  try {
    if (raw.includes('://')) {
      const u = new URL(raw.replace(/^cinevo:\/\//, 'https://cinevo.app/'));
      const path = u.pathname.split('/').filter(Boolean);
      let code: string | null = null;
      const qRoom = u.searchParams.get('room');
      if (qRoom) code = qRoom.toUpperCase();
      else if (path[0] === 'room' && path[1]) code = path[1].toUpperCase();
      if (!code || !/^[A-Z0-9]{6}$/.test(code)) return null;
      const pin = u.searchParams.get('pin') || undefined;
      return { code, pin: pin || undefined };
    }
    const m = raw.toUpperCase().match(/\b[A-Z0-9]{6}\b/);
    return m ? { code: m[0] } : null;
  } catch {
    return null;
  }
}

export function sourceLabel(s: MediaSource): string {
  if (s.type === 'youtube') return 'YouTube';
  if (s.type === 'drive') return 'Google Drive';
  if (s.type === 'local') return 'Local Play';
  return 'Direct link';
}
