import { Platform } from 'react-native';
import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';

export const GOOGLE_DISCOVERY: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
};

export const DRIVE_SCOPES = [
  'openid',
  'profile',
  'email',
  'https://www.googleapis.com/auth/drive.readonly',
];

const K = {
  access: 'cinevo.drive.access.v1',
  refresh: 'cinevo.drive.refresh.v1',
  email: 'cinevo.drive.email.v1',
};

export interface StoredAccess {
  token: string;
  exp: number; // epoch ms
}

export interface DriveFileMeta {
  id: string;
  name?: string;
  mimeType?: string;
  size?: number;
}

async function storeSet(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
      }
    } catch {
      /* ignore private-mode storage restriction */
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function storeGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
    } catch {
      return null;
    }
    return null;
  }
  return SecureStore.getItemAsync(key);
}

async function storeDelete(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch {
      /* ignore */
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function saveDriveTokens(opts: {
  accessToken: string;
  expiresIn: number;
  refreshToken?: string | null;
  email?: string | null;
}): Promise<void> {
  const access: StoredAccess = {
    token: opts.accessToken,
    exp: Date.now() + Math.max(60, opts.expiresIn - 60) * 1000,
  };
  await storeSet(K.access, JSON.stringify(access));
  if (opts.refreshToken) await storeSet(K.refresh, opts.refreshToken);
  if (opts.email) await storeSet(K.email, opts.email);
}

export async function readDriveAccess(): Promise<StoredAccess | null> {
  try {
    const raw = await storeGet(K.access);
    return raw ? (JSON.parse(raw) as StoredAccess) : null;
  } catch {
    return null;
  }
}

export async function readDriveRefreshToken(): Promise<string | null> {
  try {
    return await storeGet(K.refresh);
  } catch {
    return null;
  }
}

export async function readDriveEmail(): Promise<string | null> {
  try {
    return await storeGet(K.email);
  } catch {
    return null;
  }
}

export async function clearDriveTokens(): Promise<void> {
  for (const key of [K.access, K.refresh, K.email]) {
    try {
      await storeDelete(key);
    } catch {
      /* ignore */
    }
  }
}

/** Returns a fresh access token, refreshing it if close to expiry. */
export async function ensureAccessToken(clientId: string): Promise<string | null> {
  const access = await readDriveAccess();
  if (access && access.exp > Date.now() + 30000) return access.token;
  if (!clientId) return null;
  const refresh = await readDriveRefreshToken();
  if (!refresh) return null;
  try {
    const refreshed = await AuthSession.refreshAsync(
      { clientId, refreshToken: refresh },
      GOOGLE_DISCOVERY
    );
    await saveDriveTokens({
      accessToken: refreshed.accessToken,
      expiresIn: refreshed.expiresIn ?? 3600,
      refreshToken: refreshed.refreshToken ?? refresh,
    });
    return refreshed.accessToken;
  } catch {
    return null;
  }
}

export async function fetchDriveUserInfo(token: string): Promise<string | null> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { email?: string };
    return j.email ?? null;
  } catch {
    return null;
  }
}

/** Fetch file title/size/mime metadata using an authorized Google Drive token. */
export async function fetchDriveFileMeta(fileId: string, token: string): Promise<DriveFileMeta | null> {
  if (!fileId || !token) return null;
  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return null;
    const j = (await res.json()) as { id?: string; name?: string; mimeType?: string; size?: string };
    return {
      id: j.id || fileId,
      name: j.name,
      mimeType: j.mimeType,
      size: j.size ? Number(j.size) : undefined,
    };
  } catch {
    return null;
  }
}
