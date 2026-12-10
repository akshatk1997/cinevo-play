import { Platform } from 'react-native';
import { driveDirectUrl, driveEmbedUrl } from './utils';

export interface ResolvedDriveMedia {
  streamUrl: string;
  embedUrl: string;
  /** True when direct binary video headers were confirmed; false if embed fallback is safer. */
  directConfirmed: boolean;
}

function extractDriveConfirmUrl(html: string, fallbackId: string): string | null {
  try {
    const actionMatch = html.match(/action="([^"]+)"/i);
    const actionBase = actionMatch ? actionMatch[1].replace(/&amp;/g, '&') : 'https://drive.usercontent.google.com/download';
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

/**
 * Resolves a Google Drive file ID into a directly streamable URL on Native
 * (bypassing Google Drive's virus-scan HTML interstitial on large public files),
 * while providing Google's official `/preview` embed URL as fallback.
 */
export async function resolvePlayableDriveUrl(
  fileId: string,
  accessToken?: string | null
): Promise<ResolvedDriveMedia> {
  const initialDirect = driveDirectUrl(fileId, accessToken);
  const embedUrl = driveEmbedUrl(fileId);

  if (Platform.OS === 'web') {
    return {
      streamUrl: initialDirect,
      embedUrl,
      directConfirmed: false,
    };
  }

  try {
    const res = await fetch(initialDirect, {
      method: 'GET',
      headers: {
        Range: 'bytes=0-1023',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
      },
      redirect: 'follow',
    });

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && !ct.includes('text/html')) {
      return {
        streamUrl: res.url || initialDirect,
        embedUrl,
        directConfirmed: true,
      };
    }

    if (ct.includes('text/html')) {
      const html = await res.text();
      const confirmedUrl = extractDriveConfirmUrl(html, fileId);
      if (confirmedUrl) {
        const probe = await fetch(confirmedUrl, {
          method: 'GET',
          headers: { Range: 'bytes=0-511' },
          redirect: 'follow',
        });
        const pct = (probe.headers.get('content-type') || '').toLowerCase();
        if (probe.ok && !pct.includes('text/html')) {
          return {
            streamUrl: probe.url || confirmedUrl,
            embedUrl,
            directConfirmed: true,
          };
        }
      }
    }
  } catch {
    /* network probe failed; fall through with embed fallback ready */
  }

  return {
    streamUrl: initialDirect,
    embedUrl,
    directConfirmed: false,
  };
}
