import { Platform } from 'react-native';
import { driveDirectUrl, driveEmbedUrl } from './utils';

export type DriveQualityKey = 'auto' | 'hd1080' | 'hd720' | 'large' | 'medium' | 'small';
export type DriveStreamTier = 'original' | 'hd1080' | 'hd720' | 'large' | 'medium' | 'small';

export interface DriveStreamCandidate {
  url: string;
  headers?: Record<string, string>;
  label: string;
}

export interface ResolvedDriveMedia {
  streamUrl: string;
  headers?: Record<string, string>;
  embedUrl: string;
  /** True when direct or adaptive MP4 streams were confirmed; false if embed fallback is safer. */
  directConfirmed: boolean;
  qualities: Partial<Record<DriveStreamTier, DriveStreamCandidate>>;
  title?: string;
}

const PROBE_TIMEOUT_MS = 9000;
const DRIVE_UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS) : null;
  try {
    return await fetch(url, {
      ...init,
      signal: controller?.signal,
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Parse one or more `Set-Cookie` headers into `jar` without breaking date commas. */
export function absorbSetCookies(res: Response, jar: Map<string, string>): void {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawList: string[] = [];
  if (typeof getSetCookie === 'function') {
    rawList.push(...getSetCookie.call(res.headers));
  } else {
    const single = res.headers.get('set-cookie');
    if (single) {
      rawList.push(...single.split(/,\s*(?=[^\s;=,]+=)/g));
    }
  }
  for (const cookieStr of rawList) {
    const first = cookieStr.split(';')[0]?.trim();
    if (!first) continue;
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const k = first.slice(0, eq).trim();
    const v = first.slice(eq + 1).trim();
    if (k) jar.set(k, v);
  }
}

export function formatCookieHeader(jar: Map<string, string>): string | undefined {
  if (jar.size === 0) return undefined;
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

export function extractDriveConfirmUrl(html: string, fallbackId: string): string | null {
  try {
    const actionMatch = html.match(/action=["']([^"']+)["']/i);
    const linkMatch = html.match(/href=["']([^"']*confirm=[^"']+)["']/i);
    if (!actionMatch && linkMatch) {
      const href = linkMatch[1].replace(/&amp;/g, '&');
      return href.startsWith('http') ? href : `https://drive.google.com${href.startsWith('/') ? '' : '/'}${href}`;
    }
    const actionBase = actionMatch
      ? actionMatch[1].replace(/&amp;/g, '&')
      : 'https://drive.usercontent.google.com/download';
    const params = new URLSearchParams();
    const inputRe = /<input[^>]+type=["']hidden["'][^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = inputRe.exec(html)) !== null) {
      const tag = m[0];
      const nameM = tag.match(/name=["']([^"']+)["']/i);
      const valM = tag.match(/value=["']([^"']*)["']/i);
      if (nameM && valM) {
        params.set(nameM[1], valM[1]);
      }
    }
    if (!params.has('id')) params.set('id', fallbackId);
    if (!params.has('export')) params.set('export', 'download');
    if (!params.has('confirm')) params.set('confirm', 't');
    const sep = actionBase.includes('?') ? '&' : '?';
    return `${actionBase}${sep}${params.toString()}`;
  } catch {
    return null;
  }
}

const ITAG_TO_TIER: Record<number, { tier: DriveStreamTier; label: string }> = {
  37: { tier: 'hd1080', label: '1080p MP4' },
  22: { tier: 'hd720', label: '720p MP4' },
  59: { tier: 'large', label: '480p MP4' },
  18: { tier: 'medium', label: '360p MP4' },
};

/** Parse Google Drive's `fmt_stream_map` (`itag|url,...`) into playable quality tiers. */
export function parseFmtStreamMap(
  fmtStreamMap: string,
  headers?: Record<string, string>
): Partial<Record<DriveStreamTier, DriveStreamCandidate>> {
  const out: Partial<Record<DriveStreamTier, DriveStreamCandidate>> = {};
  if (!fmtStreamMap) return out;
  for (const entry of fmtStreamMap.split(',')) {
    const sep = entry.indexOf('|');
    if (sep <= 0) continue;
    const itag = Number(entry.slice(0, sep));
    const rawUrl = entry.slice(sep + 1).trim();
    const mapped = ITAG_TO_TIER[itag];
    if (mapped && /^https?:\/\//i.test(rawUrl)) {
      out[mapped.tier] = {
        url: rawUrl,
        headers,
        label: mapped.label,
      };
    }
  }
  return out;
}

/** Pick the cleanest Drive stream tier for the requested quality + Data Saver setting. */
export function pickDriveStreamForQuality(
  resolved: ResolvedDriveMedia | null | undefined,
  quality: DriveQualityKey,
  dataSaver: boolean
): DriveStreamCandidate | null {
  if (!resolved) return null;
  const q = resolved.qualities;
  let order: DriveStreamTier[];
  if (quality === 'auto') {
    order = dataSaver
      ? ['large', 'medium', 'hd720', 'small', 'original', 'hd1080']
      : ['original', 'hd1080', 'hd720', 'large', 'medium', 'small'];
  } else {
    const fallbacks: Record<Exclude<DriveQualityKey, 'auto'>, DriveStreamTier[]> = {
      hd1080: ['hd1080', 'original', 'hd720', 'large', 'medium'],
      hd720: ['hd720', 'large', 'hd1080', 'original', 'medium'],
      large: ['large', 'medium', 'hd720', 'original'],
      medium: ['medium', 'large', 'hd720', 'original'],
      small: ['small', 'medium', 'large', 'original'],
    };
    order = fallbacks[quality];
  }
  for (const tier of order) {
    const hit = q[tier];
    if (hit) return hit;
  }
  return resolved.streamUrl
    ? { url: resolved.streamUrl, headers: resolved.headers, label: 'Auto' }
    : null;
}

async function isPlayableBinaryResponse(res: Response): Promise<boolean> {
  if (!res.ok) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json')) return false;
  try {
    const head = (await res.clone().text()).slice(0, 64).trim().toLowerCase();
    if (head.startsWith('<!doctype') || head.startsWith('<html')) return false;
  } catch {
    /* binary or clone unsupported; rely on content-type */
  }
  return true;
}

async function probeDirectDownload(
  fileId: string,
  accessToken?: string | null
): Promise<{ candidate: DriveStreamCandidate; cookies: Map<string, string> } | null> {
  const cookies = new Map<string, string>();
  const baseHeaders: Record<string, string> = {
    Range: 'bytes=0-1023',
    'User-Agent': DRIVE_UA,
  };

  if (accessToken) {
    try {
      const apiUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
      const res = await fetchWithTimeout(apiUrl, {
        method: 'GET',
        headers: { ...baseHeaders, Authorization: `Bearer ${accessToken}` },
        redirect: 'follow',
      });
      if (await isPlayableBinaryResponse(res)) {
        return {
          candidate: {
            url: res.url || apiUrl,
            headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': DRIVE_UA },
            label: 'Original (OAuth)',
          },
          cookies,
        };
      }
    } catch {
      /* continue with public download probes */
    }
  }

  const candidateUrls = [
    driveDirectUrl(fileId),
    `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(fileId)}`,
  ];

  for (const url of candidateUrls) {
    try {
      const cookieHdr = formatCookieHeader(cookies);
      const res = await fetchWithTimeout(url, {
        method: 'GET',
        headers: cookieHdr ? { ...baseHeaders, Cookie: cookieHdr } : baseHeaders,
        redirect: 'follow',
      });
      absorbSetCookies(res, cookies);

      if (await isPlayableBinaryResponse(res)) {
        const finalCookie = formatCookieHeader(cookies);
        return {
          candidate: {
            url: res.url || url,
            headers: finalCookie ? { Cookie: finalCookie, 'User-Agent': DRIVE_UA } : { 'User-Agent': DRIVE_UA },
            label: 'Original',
          },
          cookies,
        };
      }

      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || res.ok) {
        const html = await res.text();
        const confirmedUrl = extractDriveConfirmUrl(html, fileId);
        if (confirmedUrl) {
          const confirmCookie = formatCookieHeader(cookies);
          const probe = await fetchWithTimeout(confirmedUrl, {
            method: 'GET',
            headers: confirmCookie
              ? { ...baseHeaders, Range: 'bytes=0-511', Cookie: confirmCookie }
              : { ...baseHeaders, Range: 'bytes=0-511' },
            redirect: 'follow',
          });
          absorbSetCookies(probe, cookies);
          if (await isPlayableBinaryResponse(probe)) {
            const finalCookie = formatCookieHeader(cookies);
            return {
              candidate: {
                url: probe.url || confirmedUrl,
                headers: finalCookie ? { Cookie: finalCookie, 'User-Agent': DRIVE_UA } : { 'User-Agent': DRIVE_UA },
                label: 'Original',
              },
              cookies,
            };
          }
        }
      }
    } catch {
      /* try next direct endpoint */
    }
  }

  return null;
}

async function probeAdaptiveVideoInfo(
  fileId: string
): Promise<{ qualities: Partial<Record<DriveStreamTier, DriveStreamCandidate>>; title?: string } | null> {
  const endpoints = [
    `https://drive.google.com/get_video_info?docid=${encodeURIComponent(fileId)}`,
    `https://drive.google.com/u/0/get_video_info?docid=${encodeURIComponent(fileId)}`,
  ];
  const jar = new Map<string, string>();
  for (const url of endpoints) {
    try {
      const res = await fetchWithTimeout(url, {
        method: 'GET',
        headers: { 'User-Agent': DRIVE_UA },
        redirect: 'follow',
      });
      absorbSetCookies(res, jar);
      if (!res.ok) continue;
      const raw = await res.text();
      if (!raw || raw.trim().startsWith('<')) continue;
      const params = new URLSearchParams(raw);
      if (params.get('status') !== 'ok') continue;
      const fmtMap = params.get('fmt_stream_map') || params.get('url_encoded_fmt_stream_map') || '';
      const cookieHeader = formatCookieHeader(jar);
      const headers: Record<string, string> = cookieHeader
        ? { Cookie: cookieHeader, 'User-Agent': DRIVE_UA }
        : { 'User-Agent': DRIVE_UA };
      const qualities = parseFmtStreamMap(fmtMap, headers);
      if (Object.keys(qualities).length > 0) {
        return { qualities, title: params.get('title') || undefined };
      }
    } catch {
      /* ignore unavailable transcoded streams */
    }
  }
  return null;
}

/**
 * Resolves a Google Drive file ID into playable stream URLs on Native (direct binary with cookie/confirm
 * resolution + adaptive MP4 streams from `get_video_info`) and OAuth/direct URLs on Web.
 */
export async function resolvePlayableDriveUrl(
  fileId: string,
  accessToken?: string | null,
  preferredQuality: DriveQualityKey = 'auto',
  dataSaver = false
): Promise<ResolvedDriveMedia> {
  const initialDirect = driveDirectUrl(fileId, accessToken);
  const embedUrl = driveEmbedUrl(fileId);

  if (Platform.OS === 'web') {
    const hasOAuth = Boolean(accessToken);
    return {
      streamUrl: initialDirect,
      embedUrl,
      directConfirmed: hasOAuth,
      qualities: hasOAuth ? { original: { url: initialDirect, label: 'Original' } } : {},
    };
  }

  const [directRes, infoRes] = await Promise.allSettled([
    probeDirectDownload(fileId, accessToken),
    probeAdaptiveVideoInfo(fileId),
  ]);

  const direct = directRes.status === 'fulfilled' ? directRes.value : null;
  const info = infoRes.status === 'fulfilled' ? infoRes.value : null;

  const qualities: Partial<Record<DriveStreamTier, DriveStreamCandidate>> = {
    ...(info?.qualities ?? {}),
    ...(direct ? { original: direct.candidate } : {}),
  };

  const hasAny = Object.keys(qualities).length > 0;
  const baseResult: ResolvedDriveMedia = {
    streamUrl: initialDirect,
    embedUrl,
    directConfirmed: hasAny,
    qualities,
    title: info?.title,
  };

  const picked = pickDriveStreamForQuality(baseResult, preferredQuality, dataSaver);
  if (picked) {
    baseResult.streamUrl = picked.url;
    baseResult.headers = picked.headers;
  }

  return baseResult;
}
