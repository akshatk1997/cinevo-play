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
  await SecureStore.setItemAsync(K.access, JSON.stringify(access));
  if (opts.refreshToken) await SecureStore.setItemAsync(K.refresh, opts.refreshToken);
  if (opts.email) await SecureStore.setItemAsync(K.email, opts.email);
}

export async function readDriveAccess(): Promise<StoredAccess | null> {
  try {
    const raw = await SecureStore.getItemAsync(K.access);
    return raw ? (JSON.parse(raw) as StoredAccess) : null;
  } catch {
    return null;
  }
}

export async function readDriveRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(K.refresh);
  } catch {
    return null;
  }
}

export async function readDriveEmail(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(K.email);
  } catch {
    return null;
  }
}

export async function clearDriveTokens(): Promise<void> {
  for (const key of [K.access, K.refresh, K.email]) {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      /* ignore */
    }
  }
}

/** Returns a fresh access token, refreshing it if close to expiry. */
export async function ensureAccessToken(clientId: string): Promise<string | null> {
  if (!clientId) return null;
  const access = await readDriveAccess();
  if (access && access.exp > Date.now() + 30000) return access.token;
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
