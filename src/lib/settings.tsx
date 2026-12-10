import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { loadArray, loadJSON, KEYS, saveJSON } from './storage';
import { DEFAULT_BROKER } from './realtime';
import { AVATAR_COLORS } from '../theme';
import { makeId, makeRoomCode } from './utils';
import { MediaSource, RecentRoom, SourceType } from './types';

export interface Profile {
  name: string;
  color: string;
}

export interface Settings {
  broker: string;
  driveWebId: string;
  driveNativeId: string;
  dataSaver: boolean;
}

export interface DriveState {
  connected: boolean;
  email: string | null;
}

interface SettingsContextValue {
  ready: boolean;
  profile: Profile;
  setProfile: (p: Profile) => void;
  settings: Settings;
  setSettings: (s: Settings) => void;
  drive: DriveState;
  setDrive: (d: DriveState) => void;
  recents: RecentRoom[];
  upsertRecent: (r: RecentRoom) => void;
  removeRecent: (code: string) => void;
  clearRecents: () => void;
  nextIdentity: () => { name: string; color: string };
}

const DEFAULT_PROFILE: Profile = { name: '', color: AVATAR_COLORS[0] };
const DEFAULT_SETTINGS: Settings = {
  broker: DEFAULT_BROKER,
  driveWebId: '',
  driveNativeId: '',
  dataSaver: false,
};
const DEFAULT_DRIVE: DriveState = { connected: false, email: null };

const SettingsContext = createContext<SettingsContextValue | null>(null);

const GUEST_ADJ = ['Midnight', 'Popcorn', 'Reel', 'Neon', 'Couch', 'Marquee', 'Turbo', 'Velvet'];

export function SettingsProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [ready, setReady] = useState(false);
  const [profile, setProfileState] = useState<Profile>(DEFAULT_PROFILE);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [drive, setDriveState] = useState<DriveState>(DEFAULT_DRIVE);
  const [recents, setRecentsState] = useState<RecentRoom[]>([]);

  useEffect(() => {
    (async () => {
      const [p, s, r] = await Promise.all([
        loadJSON<Profile>(KEYS.profile, DEFAULT_PROFILE),
        loadJSON<Settings>(KEYS.settings, DEFAULT_SETTINGS),
        loadArray<RecentRoom>(KEYS.recents),
      ]);
      setProfileState({ ...p, color: p.color || AVATAR_COLORS[0] });
      setSettingsState({ ...DEFAULT_SETTINGS, ...s });
      setRecentsState(r);
      setReady(true);
    })();
  }, []);

  const setProfile = useCallback((p: Profile) => {
    setProfileState(p);
    void saveJSON(KEYS.profile, p);
  }, []);

  const setSettings = useCallback((s: Settings) => {
    setSettingsState(s);
    void saveJSON(KEYS.settings, s);
  }, []);

  const setDrive = useCallback((d: DriveState) => {
    setDriveState(d);
  }, []);

  const persistRecents = useCallback((list: RecentRoom[]) => {
    setRecentsState(list.slice(0, 20));
    void saveJSON(KEYS.recents, list.slice(0, 20));
  }, []);

  const upsertRecent = useCallback(
    (r: RecentRoom) => {
      const without = recents.filter((x) => x.code !== r.code);
      persistRecents([r, ...without]);
    },
    [recents, persistRecents]
  );

  const removeRecent = useCallback(
    (code: string) => persistRecents(recents.filter((x) => x.code !== code)),
    [recents, persistRecents]
  );

  const clearRecents = useCallback(() => persistRecents([]), [persistRecents]);

  const nextIdentity = useCallback(() => {
    const n = makeId('u');
    return {
      name: `${GUEST_ADJ[n.length % GUEST_ADJ.length]}-${makeRoomCode(3)}`,
      color: AVATAR_COLORS[n.length % AVATAR_COLORS.length],
    };
  }, []);

  const value = useMemo(
    () => ({
      ready,
      profile,
      setProfile,
      settings,
      setSettings,
      drive,
      setDrive,
      recents,
      upsertRecent,
      removeRecent,
      clearRecents,
      nextIdentity,
    }),
    [ready, profile, settings, drive, recents, setProfile, setSettings, setDrive, upsertRecent, removeRecent, clearRecents, nextIdentity]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}

export type { MediaSource, SourceType };
