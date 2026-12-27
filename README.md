# MeetUp Mobile App

> Location-aware social and group meetup mobile client built with React Native and Expo for the **SE405.R11** final project (*Building a Friends Meetup Application with an Integrated Recommendation System*) at UIT – VNU-HCM.

- **Frontend Repository:** https://github.com/OopsNooob/Meet-Up-Mobile-App-FE
- **Backend Repository:** https://github.com/Bakaguya-sama/Meet-Up-Mobile-App-BE

---

## Tech Stack

- **Framework:** React Native `0.86.3` / [Expo](https://expo.dev/) SDK `57` (`expo ~57.0.25`) with React `19.2.3` and React Compiler (`reactCompiler: true`)
- **Routing & Navigation:** [Expo Router](https://docs.expo.dev/router/introduction/) (`~57.0.23`, file-based typed routes)
- **State Management:** [Zustand](https://github.com/pmndrs/zustand) v5 (`^5.0.15`)
- **Maps & Geolocation:** `react-native-maps` (`1.27.2`, Google Maps SDK for Android), `expo-location`
- **Real-time & Networking:** `socket.io-client` v4 (`^4.8.4`), Axios (`^1.20.0`), `expo-network`
- **Authentication & Security:** `expo-secure-store`, `@react-native-google-signin/google-signin` (`^17.0.0`), `expo-auth-session`, `expo-crypto`
- **Media, QR & Utilities:** `expo-image`, `expo-video`, `expo-image-picker`, `expo-image-manipulator`, `expo-camera`, `expo-media-library`, `expo-document-picker`, `expo-clipboard` (`~57.0.2`), `react-native-qrcode-svg`
- **Push Notifications:** `expo-notifications` (FCM v1, Android high-priority channel `default`, deep linking, VI/EN locale sync)
- **Internationalization (i18n) & UI:** `i18next` / `react-i18next` (bilingual **Vietnamese** & **English**), custom Light / Dark theme system, `lucide-react-native`

---

## Core Feature Modules

- **Authentication & Profile (`(auth)/*`, `profile/edit.tsx`):** Email/password registration and login, Google OAuth Sign-In, JWT access/refresh token rotation, avatar upload (Cloudinary), and long-term activity tag preferences.
- **Real-time Friend Map (`(tabs)/index.tsx`) & Location Privacy (`settings/location.tsx`, `settings/nearby.tsx`):** Live friend pins on Google Maps with freshness states (live, ~1 km approximate, stale >5 min, offline), sharing modes (`always`, `meetup_only`, `off`), auto-expiry timers, selected-friends audience control, and nearby-friend detection.
- **Friends, QR & Meetup Invite Links (`(tabs)/friends.tsx`, `friend/*`, `invite/[token].tsx`):** Paginated user search, searchable incoming/outgoing friend requests, static handle QR & temporary QR session scanning (`expo-camera`), and expiring meetup invite links with privacy-safe previews and explicit error states (cancelled, finalized, expired, invalid).
- **Meetup Lifecycle & Scheduling (`(tabs)/meetups.tsx`, `meetup/*`):** Searchable meetup list and invitations with multi-type filters, two place selection modes (**Group Recommendations** vs **Direct Google Places picker**), two scheduling modes (**Fixed Time** vs **Time Poll** voting and host finalization), per-meetup preferences with personal budget, and Gemini AI preference suggestion.
- **Smart Recommendations, Voting & AI Explanations (`meetup/[meetupId]/recommendations.tsx`, `vote.tsx`, `place/[placeId]/*`):** Group venue ranking (**Fair-Pareto**, **Min-Sum**, **Min-Max** ETA with Open-Meteo weather awareness and opening hours), list and multi-pin map views, group voting, place details with Google Maps deep links, and transparent AI venue explanations.
- **Direct 1-1 & Group Chat (`chat/[peerId].tsx`, `meetup/[meetupId]/chat.tsx`):** Real-time Socket.IO messaging with cursor pagination, validated image/document attachments with in-app downloads, GPS location cards, long-press action menu (copy text/link/location, open link), and clickable in-app/external deep links (`mobile://...`, `https://...`).
- **Moments & Friends Feed (`(tabs)/feed.tsx`, `meetup/[meetupId]/moments/*`, `meetup/[meetupId]/moments-media.tsx`, `moment/[postId].tsx`):** Mixed photo/video posts, audience visibility (`meetup_only` vs `meetup_and_friends`), edit/hide/unhide/delete, author filter modal, full-screen viewer with device download, likes, nested comment replies, and long-press copy / clickable links on both captions and comments.
- **Favorites, History & Admin (`favorites.tsx`, `history.tsx`, `admin/users.tsx`):** Searchable favorites and meetup history with multi-type filters, plus a role-guarded admin screen for managing user lock status.

---

## Project Structure

```text
Meet Up Mobile App/
├── app/                              # Expo Router file-based routes
│   ├── _layout.tsx                   # Root layout: ThemeProvider, Toast, AuthGuard, FCM, i18n
│   ├── +not-found.tsx
│   ├── (auth)/                       # Public routes: login.tsx, register.tsx
│   └── (app)/                        # Protected routes
│       ├── (tabs)/                   # 5 tabs: index (Map), meetups, friends, feed, profile
│       ├── chat/[peerId].tsx         # Direct 1-1 chat
│       ├── friend/                   # search, requests, qr, scan, add
│       ├── invite/[token].tsx        # Meetup invite link preview & accept
│       ├── meetup/                   # create, invitations, [meetupId]/{index,edit,preferences,
│       │                             #   time-poll,recommendations,vote,chat,moments,moments-media}
│       ├── moment/[postId].tsx       # Moment detail & nested comments
│       ├── place/[placeId]/          # index (Place detail), explanation (AI modal)
│       ├── profile/edit.tsx          # Profile & default activity preferences
│       ├── settings/                 # location.tsx, nearby.tsx
│       ├── favorites.tsx             # Saved favorite places
│       ├── history.tsx               # Completed meetup history
│       ├── admin/                    # Role-guarded: users.tsx (reports.tsx mock-gated)
│       └── dev/                      # __DEV__-only screens: auth.tsx, components.tsx
├── components/                       # Reusable UI & domain components
│   ├── admin/
│   ├── auth/
│   ├── common/                       # Screen, Button, LinkedText, TextActionSheet, Toast, etc.
│   ├── friend/
│   ├── map/
│   ├── meetup/                       # ChatBubble, ChatMessageActionSheet, InviteLinkSection, etc.
│   ├── moments/                      # MomentPostCard, MomentEditModal, MomentMediaViewerModal, etc.
│   ├── profile/
│   └── settings/
├── store/                            # Zustand v5 stores (auth, meetup, friends, location, moments, ...)
├── services/                         # Axios API clients, Socket.IO, media/download & mock services
├── hooks/                            # Custom hooks (useFCM, useSocket, useLocation, useTheme, ...)
├── utils/                            # Pure helpers (chatLinks, clipboard, qrPayload, meetup, ...)
├── locales/                          # Bilingual translations (vi.json, en.json) & i18n setup
├── theme/                            # Design tokens & Light/Dark color palettes
├── constants/                        # Typed route builders, deep links & meetup constants
├── types/                            # Shared TypeScript interfaces & API DTOs
├── docs/                             # Specifications, DBML schema & frontend guides
├── app.config.js                     # Dynamic Expo config (Maps key, Google Sign-In, FCM file)
├── app.json                          # Static Expo configuration metadata
└── eas.json                          # EAS Build profiles (development, preview, preview-mock, production)
```

---

## Prerequisites

- **Node.js:** v20.x or v22.x LTS
- **Package Manager:** `pnpm` v10 (`packageManager: pnpm@10.20.0`)
- **Android Development:**
  - Android Studio with Android SDK and Platform Tools (`adb`).
  - Android Emulator with **Google Play Services** (required for Google Maps & FCM), or a physical Android device with **USB Debugging** enabled.
- **Note:** Google Maps SDK, Google Sign-In, and FCM push notifications require a **development build** (`pnpm expo run:android` or EAS `development` APK) rather than Expo Go.

---

## Environment Setup

1. **Install dependencies:**
   ```bash
   pnpm install
   ```

2. **Create `.env` from `.env.example`:**
   ```powershell
   # PowerShell (Windows)
   Copy-Item .env.example .env
   ```
   ```bash
   # macOS / Linux
   cp .env.example .env
   ```

3. **Configure variables in `.env`** (ignored by Git — never commit real keys or secrets):

   | Variable | Required | Description |
   | --- | --- | --- |
   | `EXPO_PUBLIC_API_URL` | Yes | Backend REST/Socket base URL. Use `http://10.0.2.2:3000/api/v1` for Android Emulator, or `http://127.0.0.1:3000/api/v1` when using `adb reverse` (physical phone + Emulator together). |
   | `EXPO_PUBLIC_USE_MOCK_API` | Yes | `false` to connect to the live backend; `true` to run standalone UI with mock data. |
   | `GOOGLE_MAPS_API_KEY` | For Maps | Google Maps SDK for Android API key injected at build time by `app.config.js`. |
   | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | For Google OAuth | OAuth 2.0 **Web application** Client ID from Google Cloud. Leave empty to hide the Google button. |
   | `GOOGLE_IOS_URL_SCHEME` | iOS only | Reversed iOS OAuth Client ID (`com.googleusercontent.apps.xxx`). |
   | `EXPO_PUBLIC_WEB_API_URL` | Web only | Local proxy URL (default `http://localhost:3002/api/v1`) used with `pnpm run proxy:web`. |

   **Optional files / build-time variables:**
   - `google-services.json` (Android FCM): Place at the project root (or set `GOOGLE_SERVICES_JSON` in EAS). If missing, `app.config.js` skips it gracefully so builds still succeed without push notifications.
   - `EXPO_OWNER` / `EAS_PROJECT_ID`: Optional local overrides when building with a personal Expo account without editing `app.json`.

---

## Google Maps, Google Sign-In & Keystore Notes

- **Dynamic Injection:** `app.config.js` reads `GOOGLE_MAPS_API_KEY` from `.env` (local builds) or EAS Environment Variables (cloud builds) and falls back to a safe placeholder if unset so builds do not crash.
- **Google Cloud Console Restrictions:**
  - Enable **Maps SDK for Android** and restrict your Android key to package `com.anonymous.mobile` + your local keystore SHA-1 (or your CI/EAS keystore SHA-1).
  - For **Google Sign-In**, create an OAuth **Android** client using package `com.anonymous.mobile` and your debug keystore SHA-1, and ensure the **Web** client ID is configured in both `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (FE) and `GOOGLE_CLIENT_ID` / `GOOGLE_MOBILE_CLIENT_IDS` (BE).
- **Inspect your local debug keystore SHA-1:**
  ```bash
  keytool -list -v -keystore android/app/debug.keystore -alias androiddebugkey -storepass android -keypass android
  ```
- **Caution:** Do **not** run `pnpm expo prebuild --clean` if you have a customized local `android/app/debug.keystore` or manually synced native config you want to keep.

---

## Running & Building

### Local Development (Android)

```bash
# 1. Compile native Android dev build and install on Emulator/device
pnpm expo run:android

# Or pick a specific device (uses device model name, e.g. SM_S936B)
pnpm expo run:android -d

# 2. Start Metro bundler for subsequent JS/TS reloads
pnpm start --dev-client
```

### Multi-Device USB + Emulator Port Forwarding (`adb reverse`)

When `EXPO_PUBLIC_API_URL=http://127.0.0.1:3000/api/v1`, run `adb reverse` after plugging in a phone or restarting the emulator:

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices -l | Select-String '^\S+\s+device\b' | ForEach-Object {
  $d = ($_ -split '\s+')[0]
  & $adb -s $d reverse tcp:8081 tcp:8081
  & $adb -s $d reverse tcp:3000 tcp:3000
  & $adb -s $d reverse --list
}
```

### Quality Checks & Web Mode

```bash
pnpm typecheck          # TypeScript check (tsc --noEmit)
pnpm lint               # ESLint check (expo lint)
pnpm run web            # Start Expo web client
pnpm run proxy:web      # Local CORS proxy for web development
```

### EAS Build Profiles (`eas.json`)

| Profile | Artifact | Mock API | Target Backend |
| --- | --- | --- | --- |
| `development` | APK (dev client) | `false` | Local / EAS env |
| `preview` | APK (internal) | `false` | Production reference API |
| `preview-mock` | APK (internal) | `true` | Offline mock mode |
| `production` | App Bundle (`.aab`) | `false` | Production reference API |

```bash
npx eas build --platform android --profile preview
```

### Developer-Only Routes (`/dev`)

The routes `/dev/auth` and `/dev/components` are guarded by `<Stack.Protected guard={__DEV__}>` in `app/(app)/_layout.tsx` and are not accessible in release builds.

---

## Related Documentation

- [Project Documentation Overview (`docs/README.md`)](docs/README.md)
- [Requirements & Functional Specification (`docs/02_nghiep_vu_va_dac_ta.md`)](docs/02_nghiep_vu_va_dac_ta.md)
- [Database Schema (`docs/06_database_schema.dbml`)](docs/06_database_schema.dbml)
- [Location Privacy API (`docs/11_location_privacy_api.md`)](docs/11_location_privacy_api.md)
- [Frontend Assignment Matrix (`docs/MeetUp_Frontend_Assignment.md`)](docs/MeetUp_Frontend_Assignment.md)
- [Backend Repository (`Meet-Up-Mobile-App-BE`)](https://github.com/Bakaguya-sama/Meet-Up-Mobile-App-BE)

---

## License

Developed for academic and research purposes (SE405.R11 – University of Information Technology, VNU-HCM).
