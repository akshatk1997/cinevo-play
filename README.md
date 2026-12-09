# Cinevo — press play, together.

A production-ready, cross-platform **watch party platform**: one codebase that runs as a native iOS/Android app **and** as a website, with the exact same experience. Start a room from any YouTube or Google Drive link, share a 6-character room code, and everyone watches the same second of the movie — no accounts for guests, ever.

---

## The master prompt (for Claude Code or any AI builder)

> Build **Cinevo**, a cross-platform watch-party platform (one Expo + React Native + TypeScript codebase running on iOS, Android and web with identical UX), in the spirit of Hearo:
>
> **Core flow**
> 1. The **host** opens the app/website, presses “Start a room”, and picks a source: a **YouTube link** (works instantly, zero sign-in for anyone), a **Google Drive file link** (public files stream instantly; private files require the host to sign in with Google), a direct `.mp4/.m3u8` link, or one of the built-in “instant classics” (public-domain films) for testing.
> 2. The app creates a room with a **6-character code** (optional 4-digit PIN for privacy). The host is the single source of truth for playback.
> 3. The host shares the code or invite link. **Guests join with just the code** — on phone or web — with **no sign-in, no install** (web) and get the video state pushed to them.
> 4. Playback is **perfectly synced**: play/pause/seek/skip ±10s happen on the host device and are mirrored to everyone within ~2s; guests auto re-seek when they drift more than 2.5s, and can manually “re-sync”.
> 5. The room includes **live chat**, **floating emoji reactions** (broadcast to everyone), a **presence roster** (host is crowned; heartbeats + pruning), buffering/error states, a “tap to enable sound” hint for web autoplay policies, and a **leave/room-ended** flow.
>
> **Sync engine**: rooms are MQTT topics (`cinevo/v1/{CODE}[-PIN]`) on an open-source broker (EMQX public broker by default, Mosquitto/EMQX self-host supported via an in-app server setting). Host heartbeats publish `{playing, pos, ts, src}` every 2s plus instant `action` messages for play/pause/seek; guests apply them with drift correction. Presence heartbeats every 4s, prune after 12s. Hello/state handshake lets late joiners catch up.
>
> **Players**: YouTube via `react-native-youtube-iframe` (WebView iframe; embed API used for sync, no API key); Drive/direct files via `expo-video` (ExoPlayer/AVPlayer/HTML5) with the public Drive `uc?export=download` trick, and the Drive API `alt=media&access_token=…` URL for connected hosts.
>
> **Google sign-in (host only)**: `expo-auth-session` with **PKCE** (no client secret in the app), scopes `openid profile email drive.readonly`, refresh tokens stored in SecureStore, access tokens refreshed on demand, connected status shown in Profile. OAuth client IDs are user-supplied in Profile → Google Drive access (the app shows the exact redirect URI to register). Guests never see this flow.
>
> **App structure**: bottom tabs (Home / Rooms history / Profile) + native stack modals (Create room, Join room, Room as full-screen). Room history persisted locally (AsyncStorage); tokens in SecureStore; profile (name + avatar color) local-first. Deep links: `?room=CODE&pin=PIN` and `cinevo://room/CODE`.
>
> **Design**: “midnight cinema” — near-black stage `#07070B`, warm amber marquee accent `#FFAE3B`, violet secondary, glassy cards (1px hairline borders, 20–26px radii), soft glows, light haptics on native, generous spacing, custom press-scale micro-interactions (Reanimated), pulsing LIVE badge, floating reactions layer. Fully dark-themed, status-bar aware, safe-area padded.
>
> Ship it production-ready: strict TypeScript, no placeholders, real error/empty/loading states everywhere, and a README documenting self-hosting the broker and creating Google OAuth clients.

---

## Feature map

| Feature | Host | Guest |
| --- | --- | --- |
| YouTube streaming | ✅ no sign-in | ✅ no sign-in |
| Google Drive (public file) | ✅ no sign-in | ✅ no sign-in |
| Google Drive (private file) | ✅ requires Google sign-in | ✅ no sign-in |
| Direct mp4/m3u8 links | ✅ | ✅ |
| Instant classics (open-source test films) | ✅ | ✅ |
| Play / pause / seek / ±10s | ✅ | auto-mirrored (+ manual re-sync) |
| Chat, reactions, presence | ✅ | ✅ |
| Room PIN | ✅ | ✅ (enter on join) |
| Invite link / deep link | ✅ | ✅ |

## Stack (all open source / free)

- **Expo SDK 57 + React Native + TypeScript** — one codebase → iOS, Android, web
- **MQTT over WSS** — `mqtt.js` client; default broker `wss://broker.emqx.io:8084/mqtt` (EMQX public test broker, free). Self-host EMQX or Mosquitto and change the URL in Profile → Realtime server
- **react-native-youtube-iframe + react-native-webview** — YouTube embed, no API key
- **expo-video** — Drive/direct video (ExoPlayer on Android, AVPlayer on iOS, HTML5 on web)
- **expo-auth-session** — Google sign-in with PKCE (host only)
- **react-native-reanimated** — press-scale, pulsing live dot, floating reactions
- **AsyncStorage / expo-secure-store** — local history / OAuth tokens

## Run locally

```bash
npm install
npx expo start          # press w for web, i / a for simulators, or scan QR with Expo Go
npx expo export --platform all   # static web + native JS bundles
```

## Production notes

1. **Realtime server.** The default EMQX public broker is great for demos. For production, run your own (both are open source):
   ```bash
   docker run -d -p 8084:8084 -p 1883:1883 emqx/emqx
   ```
   Then set `wss://your-domain:8084/mqtt` in Profile → Realtime server (persisted per device).

2. **Google OAuth (for private Drive files).** In [Google Cloud Console](https://console.cloud.google.com) (free): enable the Google Drive API → OAuth consent screen (External) → create a **Web application** client (for the website) and an **iOS / Android** client (for the app). Paste the client IDs into Profile → Google Drive access → Setup, and register the redirect URI the app shows you. Sign-in uses PKCE, so no secret is needed or stored.

3. **Drive file tips.** Public files (“Anyone with the link”) stream via the direct URL. Very large files may be throttled by Drive’s download interstitial; connected hosts automatically fall back to the authenticated Drive API URL.

4. **Deploy the website** with any static host (the web export is a static bundle). The native app builds with EAS (`eas build`) using the same code and syncs with the same rooms.

## Protocol (for contributors)

Messages are JSON on topic `cinevo/v1/{CODE}[-PIN]`:

- `hello` → guest asks for state; host replies with `state`
- `state {playing,pos,ts,src}` → host heartbeat every 2s
- `action {kind: play|pause|seek, pos}` → host-initiated, applied instantly by guests
- `chat {id,name,color,text,at}`, `react {emoji}`, `presence {name,color,isHost}`, `bye`

Drift rule: guests re-seek when `|local − host| > 2.5s`.
