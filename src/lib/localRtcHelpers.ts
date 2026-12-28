import type { RtcIceCandidateInit } from './types';

export const LOCAL_CHUNK_SIZE = 16384;
export const DC_HIGH_WATER = 393216;
export const DC_LOW_WATER = 131072;
export const OFFER_REUSE_MS = 2500;
export const CONNECT_STALE_MS = 12000;
export const NEED_RETRY_MS = 4500;

export interface DcControlMsg {
  meta?: boolean;
  done?: boolean;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  total?: number;
}

export function toIceInit(c: any): RtcIceCandidateInit {
  return {
    candidate: c.candidate,
    sdpMid: c.sdpMid ?? null,
    sdpMLineIndex: c.sdpMLineIndex ?? null,
  };
}

export function extForLocalFile(fileName?: string, mimeType?: string): string {
  const nameMatch = fileName?.match(/\.(mp4|webm|mov|mkv|m4v|3gp)$/i);
  if (nameMatch) return `.${nameMatch[1].toLowerCase()}`;
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('webm')) return '.webm';
  if (mime.includes('quicktime')) return '.mov';
  if (mime.includes('matroska') || mime.includes('mkv')) return '.mkv';
  return '.mp4';
}

export function parseDcControl(raw: unknown): DcControlMsg | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as DcControlMsg;
    if (parsed && (parsed.meta || parsed.done)) return parsed;
  } catch {
    /* ignore malformed control frame */
  }
  return null;
}

export async function toUint8Array(data: unknown): Promise<Uint8Array | null> {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    const buf = await data.arrayBuffer();
    return new Uint8Array(buf);
  }
  return null;
}

export function waitForDcLowWater(dc: any, isCancelled: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (isCancelled() || dc.readyState !== 'open' || (dc.bufferedAmount ?? 0) <= DC_HIGH_WATER) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        dc.onbufferedamountlow = null;
      } catch {
        /* ignore */
      }
      resolve();
    };
    const timer = setTimeout(finish, 60);
    try {
      dc.bufferedAmountLowThreshold = DC_LOW_WATER;
      dc.onbufferedamountlow = finish;
    } catch {
      /* fallback to timer */
    }
  });
}

export function formatTransferStatus(received: number, total: number, prefix: string): string {
  const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (total > 0) {
    const pct = Math.min(100, Math.round((received / total) * 100));
    return `${prefix} ${pct}% (${mb(received)} / ${mb(total)})`;
  }
  return `${prefix} ${mb(received)}`;
}
