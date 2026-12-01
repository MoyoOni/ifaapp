# Ìlú Àṣẹ — Native Capability & Mobile UX Audit

**Status:** accepted as the working product and engineering specification (owner review, November 24, 2026), with the owner decisions in §0 applied. Nothing in this document is implemented. No application code, theme or navigation was changed to produce it.
**Audited:** branch `feat/mobile-native-feel` at `5cac7ed`, clean working tree, November 24, 2026.
**Method:** read the committed code (frontend, backend, `ios/`, `android/`, Prisma schema), plus the iOS simulator build made the same day. Statements about behaviour are from code reading unless marked *verified*.

---

## 0. Owner decisions (November 24, 2026)

These are settled and override any earlier recommendation in this document.

| # | Decision |
|---|---|
| OD-1 | **Bottom navigation: five destinations** — Home · Explore · Community · *role-specific fourth tab* · Me. Positions 1, 2, 3 and 5 never change. |
| OD-2 | **Fourth tab by role:** Client → **Calendar** · Practitioner (Babalawo) → **Calendar** · Vendor → **Shop** · Admin / Advisory Board → **Queue** · Visitor (signed out) → **Calendar** (public events only). |
| OD-3 | It is called **Calendar**, not "Bookings", while consultations remain paused. |
| OD-4 | **Consultations and 1:1 messaging stay paused.** This project does not un-pause them; that needs its own approval. |
| OD-5 | **Inbox is not exposed** (no top-bar entry, no tab) while messaging is paused. |
| OD-6 | **The native app gets its own app shell.** The website's navigation and theme do not change. |
| OD-7 | **Brand preserved:** existing colours, typography (Inter, Fraunces), logo, imagery and visual identity. |
| OD-8 | **Deferred:** NFC, contact-book access (including the contact picker), Apple Watch / Wear OS. |
| OD-9 | **iOS push:** ordinary push via **FCM**, subject to verifying the Capacitor Firebase Messaging plugin and its iOS integration at install time; **direct APNs** for Live Activities. |
| OD-10 | **Offline scope:** non-sensitive read cache + a reliable upload queue. No offline payments, no offline administrative operations. |
| OD-11 | **Video:** Agora remains the preferred infrastructure *if* consultations resume. |
| OD-12 | **Build order principle:** the app experience (shell, navigation, screens) comes before advanced phone integrations; camera, notifications, widgets and navigation are built in separate milestones, each with its own tests. |
| OD-13 | **Release dependency:** the five backend session-security findings (🔴 in `ILUASE_V1_BACKLOG.md`) must be fixed before a native release. The production forum-socket failure is tracked separately (RT-01) because every live feature depends on it. |

---

## 1. Executive assessment

**The app today is a well-wrapped website, not yet a native app.** The Capacitor 8 shell is sound: it builds and runs on the iPhone 17 simulator (iOS 26.5), tokens live in the Keychain/Keystore, and there is native handling for the back button, keyboard, status bar, splash and haptics. Beyond that shell, **no device capability is in use**. Camera and Device plugins are installed but camera is called nowhere; push notifications are wired in code but switched off (`VITE_PUSH_ENABLED`), have no Firebase/APNs configuration, and request permission at login. The iOS app declares **no** privacy usage strings and **no** entitlements; the Android manifest asks only for `INTERNET`. Android has never been built.

**The backend is further along than the app.** It already has multi-device push registration (`DeviceToken`, register/deregister endpoints, FCM sending with invalid-token clean-up), per-category push preferences (`NotificationPreferences`), S3 uploads with signed URLs, image optimisation, an Agora token service for video calls, a Socket.IO messaging gateway, events, mentorship and a daily Yoruba word.

**Four facts reshape the brief and need an owner decision before work starts:**

1. **Consultations and 1:1 messaging are paused platform-wide** (`ConsultationsPausedPage` / `MessagesPausedPage` on every consultation, booking and messages route — see `CLAUDE.md` and `MVP_PIVOT_BACKLOG.md`). The originally proposed Bookings tab, the Inbox, voice *messages*, live audio/video consultations, a "My consultations" widget and consultation Live Activities all depend on paused features. **Resolved by OD-2–OD-5:** the fourth tab is Calendar (events + mentorship), the Inbox stays hidden, and the paused items are designed but not built in this project.
2. **Push on iOS will not work with the current backend as built.** `@capacitor/push-notifications` returns a raw **APNs** token on iOS; the backend sends only through **FCM** (`firebase-admin` `sendEachForMulticast`). **Resolved by OD-9:** the app obtains FCM tokens on iOS through the Capacitor Firebase Messaging plugin (`@capacitor-firebase/messaging` — npm on Nov 24: v8.6.0, Apache-2.0, peer `@capacitor/core >=8.0.0`, last published Oct 31, 2026; its iOS/SPM integration still to be verified at install), and the backend adds a direct APNs path only for Live Activities.
3. **Device signing, push, App Groups (widgets), Associated Domains (universal links), Live Activities and TestFlight need a paid Apple Developer Program membership.** The current enrolment is as an **organisation**, which requires a D-U-N-S number (pending per the backlog). A D-U-N-S number is *not* needed for an individual/sole-proprietor enrolment — but then the App Store shows the person's legal name as the seller instead of the Ìlú Àṣẹ entity. The organisation route is kept (the entity should be the publisher); see §8 for what the wait does and doesn't block.
4. **Android is blocked on Android Studio** (the JDK comes with it; a separate JDK download was blocked earlier). Capacitor 8 needs Android Studio 2025.2.1+. Until it is installed no Android claim in this document can be verified.

**First milestone — M0 "Platform foundation" (§11):** Android building and running; a native capability layer (`lib/native/*`) with one permission model; pinned plugin versions; push permission moved to on-demand; the iOS camera-permission investigation on a real device; Android edge-to-edge insets; deep-link routing. **Then M1 — the app shell and bottom navigation** (native only). Media, notifications, widgets and device services follow, in that order (OD-12).

---

## 2. Current implementation inventory

### 2.1 Capacitor & native packages (frontend/package.json)

| Package | Version | Used in code? | Notes |
|---|---|---|---|
| `@capacitor/core` / `ios` / `android` | 8.5.3 (core is a devDependency) | yes | CLI 8.4.1 (pin deferred, see backlog) |
| `@capacitor/app` | 8.1.2 | yes — `backButton` in `lib/native.ts` | **no `appUrlOpen` listener → no deep links** |
| `@capacitor/haptics` | 8.0.2 | yes — `tapHaptic()` | |
| `@capacitor/keyboard` | 8.0.6 | yes | |
| `@capacitor/status-bar` | 8.0.4 | yes | |
| `@capacitor/splash-screen` | 8.0.2 | yes | |
| `@aparajita/capacitor-secure-storage` | 8.0.1 | yes — `token-store.ts` | Keychain `afterFirstUnlockThisDeviceOnly`, no iCloud sync |
| `@capacitor/camera` | ^8.2.0 (caret) | **no — zero imports** | installed only |
| `@capacitor/device` | ^8.0.2 (caret) | yes — push registration only | |
| `@capacitor/push-notifications` | ^8.1.1 (caret) | yes — `lib/firebase-messaging.ts` | gated off by `VITE_PUSH_ENABLED !== 'true'` |
| `firebase` (web SDK) | ^12.11.0 | yes — web push via service worker | no Firebase config set |
| `socket.io-client` | ^4.7.5 | yes — `lib/socket.ts` (forum live viewers) | connects to `VITE_API_URL`, auth from `localStorage 'token'` (never set); handshake 400 on production (regression run, Nov 24) |

Caret ranges on three Capacitor plugins contradict the project rule (`--save-exact` for Capacitor packages). **Custom native plugins: none.** Only `AppDelegate.swift` (iOS) and `MainActivity.java` (Android) exist, both template.

### 2.2 iOS project (`frontend/ios/App`)

- **Targets:** 1 (`App`). No widget, notification-service, share or intents extensions.
- **Bundle ID** `com.iluase.app`; **deployment target iOS 15.0**; version 1.0 (1); **automatic signing, no team set**.
- **SPM** (`CapApp-SPM/Package.swift`): capacitor-swift-pm 8.5.3 + the 9 plugins above.
- **Entitlements:** none (no `.entitlements` file) → no push, App Groups, Associated Domains, Sign in with Apple.
- **Info.plist privacy strings:** **none.** Any camera, microphone, photo-add, location, contacts, calendar, Face ID or NFC use will be rejected by review and, for camera/microphone, **terminates the app at runtime**.
- **Unconfirmed risk — requires a real-device test, not an established bug:** `onboarding-view.tsx` (lines 579, 924) and `vendor-product-form.tsx` (326) use `<input type="file" accept="…">`. In WKWebView an image file input can offer *Take Photo*; iOS terminates apps that access the camera without `NSCameraUsageDescription`. Whether that happens here (and whether WKWebView offers the camera for these `accept` values at all) has **not been reproduced** — the simulator has no camera. Tracked as NF-03; do not record it as a production crash unless reproduced.
- No background modes, no `UIApplicationSupportsIndirectInputEvents` etc.; orientation settings are template.

### 2.3 Android project (`frontend/android`)

- Namespace / applicationId `com.iluase.app`; **minSdk 24, compile/target 36**; versionCode 1 / 1.0.
- Gradle modules: `capacitor-android` + the 9 plugin modules.
- `google-services.json` **absent** → the Google Services plugin isn't applied (push can't work; the code comment notes `register()` would crash natively).
- **Manifest:** `INTERNET` only; `MainActivity` `singleTask`; FileProvider declared. **No** `POST_NOTIFICATIONS` (needed on API 33+), no intent filters for deep links / App Links, no `queries` for camera intents.
- targetSdk 36 forces edge-to-edge; **no Android safe-area handling** in CSS yet (backlog item).
- **Never built or run** (no Android Studio on the build Mac).

### 2.4 JavaScript native wrappers

- `lib/native.ts` — the right pattern (no-ops on web): `tapHaptic`, `initNativeShell` (back button, keyboard, status bar, splash). 
- `lib/token-store.ts` — secure token storage (native) / localStorage Bearer (web). **Website stays Bearer; `WEB_COOKIE_SESSIONS = false` must not change** (see `lib/session-config.ts`).
- `lib/firebase-messaging.ts` — web FCM + native push in one file; `registerPushNotifications()` is called **on every login/register/quick access** (`use-auth.tsx:142/178/204`) and from `use-push-notifications.ts` → it **requests notification permission at login**, which violates the "ask when needed" rule. Tap handling only `console.log`s (no routing).
- Platform calls are not yet spread across components (good) — only `lib/` imports Capacitor plugins.

### 2.5 Backend support that already exists

| Area | What exists | Gaps |
|---|---|---|
| Push | `DeviceToken` (token unique, platform, active; indexed by user), `POST /notifications/register-device-token` + deregister, `PushNotificationService.sendToUser` via FCM multicast, invalid-token deactivation, typed senders (booking, message, order, guidance plan) | **FCM only** (no APNs path), no notification categories/actions/thread IDs, no deep-link payload contract, no badge counts, no Live Activity tokens |
| Preferences | `NotificationPreferences` (`pushReminder/Messages/Followup/Forum/Circles`, `emailMarketing` opt-in) | no per-channel mapping to OS channels/categories; no quiet hours |
| Notifications | `Notification` model (`type`, `pushSent`), `/notifications` page | no unread-count endpoint designed for badges/widgets (verify), no history paging contract |
| Media | S3 service + signed URLs, `FileInterceptor` uploads (images, documents, marketplace digital files), image optimisation | **multipart through the API** (no direct-to-S3 presigned PUT), no resumable/multipart upload, no audio/video transcoding, no per-upload status for background reconciliation |
| Real-time | Socket.IO `messaging` namespace gateway | client sends no real token; production handshake fails (400) |
| Video | `video-call` module: Agora RTC token per appointment | consultations paused; no Agora client SDK in the app |
| Content | events, mentorship, academy (lesson player with audio), daily Yoruba word (`/recommendations/daily-word/yoruba`), weekly Odù thread (forum) | no "widget feed" endpoint (small, public-safe payload) |
| Links | `GET /public/resolve/:slug` (profile slugs) | **no `apple-app-site-association`, no `assetlinks.json`** |

### 2.6 What works vs. merely installed (summary)

- **Works (verified on iOS simulator, Nov 23–24):** shell, splash, status bar, keyboard handling, haptics, secure token storage + migration, Bearer auth against production, bottom-sheet dialogs, tab cross-fade, cold-start loader.
- **Installed, not working end to end:** camera (unused), push (off, no config, iOS token mismatch), device (only feeds push).
- **Not present:** everything else in §3.

---

## 3. Capability matrix (iOS / Android)

Legend — **Status:** ✅ implemented & tested · 🟡 installed/partial · ⛔ not present · ⏸ blocked by paused product feature. **Needs:** P = maintained plugin · S = custom Swift · K = custom Kotlin · B = backend · X = external account/credentials · OS = OS-restricted.

| # | Capability | iOS status | Android status | Needs | Parity notes |
|---|---|---|---|---|---|
| 1 | Photo capture | ⛔ (plugin unused, no usage string) | ⛔ | P (`@capacitor/camera`), B (direct upload) | equivalent |
| 1 | Photo library pick | 🟡 via `<input type=file>` (no permission needed with PHPicker) | 🟡 via file input (Android photo picker) | P | equivalent; prefer system pickers (no broad media permission) |
| 1 | Video capture/pick | ⛔ | ⛔ | P/S/K (camera plugin is photo-centric), B (transcode) | equivalent with native code |
| 1 | Crop / compress | ⛔ | ⛔ | JS (canvas) or P | equivalent |
| 1 | QR / barcode scan | ⛔ | ⛔ | P (ML Kit / Vision based) | equivalent; consider Google code scanner on Android (no camera permission) |
| 2 | Audio recording (voice notes) | ⛔ | ⛔ | P or S/K (AVAudioRecorder / MediaRecorder), B (storage, transcode) | equivalent; interruption handling differs |
| 2 | Audio playback (incl. background, lock-screen controls) | 🟡 HTML `<audio>` in lesson player/narrator; no background, no Now Playing | 🟡 same | S/K (AVAudioSession + MPNowPlayingInfoCenter / MediaSession + foreground service) | equivalent; Android needs a foreground service for background playback |
| 2 | Live audio/video consultations | ⏸ consultations paused; backend Agora tokens exist | ⏸ | P (Agora Capacitor/native SDK) or S/K, X (Agora), B | equivalent; CallKit (iOS) / ConnectionService (Android) optional |
| 3 | Remote push | 🟡 code present, off, **APNs≠FCM token** | 🟡 code present, off, no `google-services.json` | P, X (Firebase, APNs key), B | equivalent once tokens unify |
| 3 | Local notifications | ⛔ | ⛔ | P (`@capacitor/local-notifications`) | equivalent |
| 3 | Categories/channels, actions, grouping, badges | ⛔ | ⛔ | P + S/K for rich actions; B payload contract | iOS categories ≈ Android channels+actions; badges: iOS numeric, Android dot/launcher-dependent |
| 3 | Notification service extension (rich media, decrypt) | ⛔ | n/a (handled in app) | S | iOS-only concept |
| 4 | Home Screen widgets | ⛔ | ⛔ | S (WidgetKit) / K (Glance), X (App Group), B (widget feed) | equivalent intent, different tech |
| 4 | Lock Screen widgets | ⛔ | n/a (Android has no equivalent lock-screen widgets on modern versions) | S | iOS-only |
| 4 | Interactive widgets | ⛔ | ⛔ | S (App Intents, iOS 17+) / K (Glance actions) | equivalent |
| 4 | Live Activities / Dynamic Island | ⛔ | n/a → ongoing notification / Live Updates (Android 16 "progress-centric" notifications) | S (ActivityKit), B (APNs push-to-update), X | **not parity** — Android analogue is an ongoing notification |
| 5 | Launcher shortcuts | ⛔ | ⛔ | S (UIApplicationShortcutItem) / K (ShortcutManager) | equivalent |
| 6 | Biometrics (app lock, confirm sensitive actions) | ⛔ | ⛔ | P (maintained biometric plugin) or S/K (LocalAuthentication / BiometricPrompt) | equivalent; must not replace server auth |
| 7 | Files: save/download/preview/share | 🟡 downloads via browser links; no native save/preview | 🟡 | P (`@capacitor/filesystem`, `@capacitor/share`), S/K preview (QuickLook / intent) | equivalent |
| 7 | Native share sheet | 🟡 `navigator.share` in 3 files (works in WKWebView; Android WebView support varies) | 🟡 | P (`@capacitor/share`) | equivalent via plugin |
| 7 | Receive shares into the app (share extension) | ⛔ | ⛔ | S (Share Extension) / K (intent filter) | equivalent, deferred |
| 8 | Calendar (add event) | ⛔ | ⛔ | P (add-to-calendar via EventKitUI / insert intent — no full calendar read access) or `.ics` download | equivalent; prefer write-only UI flows |
| 8 | Contacts (invite) | ⛔ | ⛔ | system contact picker (no blanket permission) | **deferred (OD-8)**; if revived: picker only, never upload the address book |
| 8 | Location (nearby temples/events) | ⛔ | ⛔ | P (`@capacitor/geolocation`), B (geo queries) | equivalent; when-in-use only |
| 9 | Offline cache, upload queue, background sync | ⛔ | ⛔ | P (Background Runner / WorkManager), S/K, B (resumable uploads, idempotency) | **not parity** — OS limits differ (§7) |
| 10 | Siri / Shortcuts / Spotlight / Action Button (App Intents) | ⛔ | n/a → App Actions / shortcuts | S, X | iOS richer; Android equivalent is shortcuts/App Actions |
| 11 | Deep links (custom scheme, Universal Links / App Links) | ⛔ (no listener, no AASA, no entitlement) | ⛔ (no intent filters, no assetlinks) | P (`@capacitor/app`), S/K config, B (well-known files), X (team ID, signing SHA-256) | equivalent |
| 11 | Notification → screen routing | ⛔ (tap handler only logs) | ⛔ | JS + B payload | equivalent |
| 12 | Haptics | ✅ | ⚪ unverified (Android never run) | — | |
| 12 | Screen reader, Dynamic Type/font scale, reduced motion | 🟡 web semantics partly done (dialog roles), no Dynamic Type mapping | 🟡 | CSS (`-apple-system-body`/`rem` scaling), audits | equivalent targets, different mechanisms |
| 12 | Safe areas | ✅ iOS (`contentInset: 'always'`) | ⛔ (edge-to-edge, no insets) | CSS `env()` / plugin | |
| 13 | NFC | ⛔ | ⛔ | S (Core NFC — read NDEF only, entitlement) / K | **deferred (OD-8)**; limited on iOS |
| 14 | Apple Watch / Wear OS | ⛔ | ⛔ | S / K (separate apps) | **deferred (OD-8)**; extension point only |

**Parity rule applied:** a row is "equivalent" only where both OSes can deliver the same user outcome; it is not parity just because a JS method exists on both.

---

## 4. Plugin & dependency recommendations

Rules: official `@capacitor/*` first; community plugins only if actively maintained for Capacitor 8, MIT/Apache licensed, SPM-compatible on iOS; exact versions (`--save-exact`); one wrapper per capability in `lib/native/`. **Nothing below is installed yet; each must be re-checked for Capacitor 8 compatibility, last release date and licence at install time.**

| Need | Recommendation | Why |
|---|---|---|
| Camera / photos | keep `@capacitor/camera` (pin exact) | already installed, official |
| Files | `@capacitor/filesystem` | official |
| Share out | `@capacitor/share` | official; replaces `navigator.share` inconsistency on Android |
| Local notifications | `@capacitor/local-notifications` | official |
| Push (iOS FCM token) | **`@capacitor-firebase/messaging`** (Capawesome) — decided (OD-9). npm Nov 24: v8.6.0, Apache-2.0, peer `@capacitor/core >=8.0.0`, published Oct 31, 2026. Verify at install: SPM support in Capacitor 8 iOS, Firebase iOS SDK size, and that it can replace `@capacitor/push-notifications` without two plugins handling the same notifications | one backend path (FCM) for both platforms |
| Geolocation | `@capacitor/geolocation` | official |
| Background tasks | `@capacitor/background-runner` (iOS ~30 s per run, Android ≤10 min, OS-scheduled) | official; limits documented |
| Network status | `@capacitor/network` | official; drives offline UI and queue flush |
| Preferences (non-secret cache) | `@capacitor/preferences` | official; **never tokens** |
| Barcode/QR | a maintained ML Kit/Vision scanner plugin (verify licence; ML Kit has Google terms) | official camera plugin doesn't scan |
| Biometrics | a maintained Capacitor 8 biometric plugin, or ~150 lines of Swift/Kotlin | evaluate; custom may be simpler and auditable |
| Audio recording | evaluate maintained recorder plugin vs custom Swift/Kotlin | interruption/route handling usually needs native control |
| Calendar | add-to-calendar via native UI (custom thin plugin) or `.ics` | avoids full calendar permission |
| Live video | Agora native SDK via plugin/custom | only if consultations are un-paused |
| Widgets, Live Activities, App Intents, Glance, shortcuts | **custom native code** (no plugin) | platform frameworks |

Also: remove the caret ranges on `camera`, `device`, `push-notifications`; keep CLI/core alignment (8.4.1 → 8.5.3 deferred).

---

## 5. Custom Swift / Kotlin work

| ID | Work | Platform | Size |
|---|---|---|---|
| S-1 | Widget extension (WidgetKit): small/medium/large + Lock Screen accessory families; reads App Group cache | iOS | L |
| S-2 | App Intents: interactive widget buttons (iOS 17+), Shortcuts/Siri phrases, Spotlight entities (temples, threads), Action Button | iOS | L |
| S-3 | Live Activities (ActivityKit) for events in progress; push-to-update tokens (no consultations — paused) | iOS | M (+B) |
| S-4 | Notification Service Extension (images in notifications) and categories/actions registration | iOS | M |
| S-5 | Audio: AVAudioSession, background playback, Now Playing, recorder with interruption recovery (if no plugin) | iOS | M |
| S-6 | Add-to-calendar (EventKitUI) thin plugin | iOS | S |
| S-7 | Bridge plugin: write widget/LA data to App Group; reload timelines | iOS | S |
| K-1 | Glance widgets + `GlanceAppWidgetReceiver`, DataStore cache | Android | L |
| K-2 | Notification channels, actions, grouping; ongoing/progress notifications (Live Activity analogue) | Android | M |
| K-3 | Launcher shortcuts (static + dynamic + pinned) | Android | S |
| K-4 | WorkManager upload/sync workers | Android | M |
| K-5 | Media playback foreground service + MediaSession | Android | M |
| K-6 | App Links intent filters + bridge plugin for widget data | Android | S |

The iOS app's deployment target can stay 15.0; extensions set their own (WidgetKit interactivity needs 17.0, Live Activities 16.1, Lock Screen widgets 16.0) with feature checks in the app.

---

## 6. Backend work

| ID | Change | Notes |
|---|---|---|
| B-1 | **Push token model completion:** add `provider` (`fcm` \| `apns`), `appVersion`, `lastSeenAt`, `deviceId` (stable per install) to `DeviceToken`; rotate on re-register; deregister on logout (exists) and on account deletion (verify cascade) | Prisma migration → **needs explicit OK** |
| B-2 | **APNs sender** (token-based auth `.p8`) for **Live Activities only**; ordinary iOS push uses FCM tokens (OD-9) | required for WG-07 |
| B-3 | **Notification payload contract:** `{ category, threadId, deepLink, badge, collapseKey, data }`; map `NotificationPreferences` → categories/channels; quiet hours optional | one schema for push, local and in-app |
| B-4 | **Unread counts endpoint** for badges/widgets (`GET /notifications/counts`) | cheap, cacheable |
| B-5 | **Deep-link registry:** canonical app paths for thread, temple, product, event, circle, profile slug; `/.well-known/apple-app-site-association` + `assetlinks.json` served from iluase.com (nginx/CloudFront) | needs Apple team ID + Android signing SHA-256 |
| B-6 | **Direct-to-S3 uploads:** presigned PUT / multipart (resumable) with an `Upload` record (`pending → uploaded → processed`), idempotency key from the client, size/type limits, virus/abuse checks, EXIF/location stripping for images | enables background upload reconciliation |
| B-7 | **Audio/video processing:** server-side transcode (e.g. AAC/m4a for voice; H.264 MP4 for video) + duration/size caps | queue via BullMQ (exists) |
| B-8 | **Widget feed:** `GET /app/widget-feed` → small, **non-sensitive** JSON (daily word, featured item, next public event, unread *count* only); short-lived signed or public data; no tokens in widget storage | widgets refresh on OS schedule |
| B-9 | **Live Activity token registration** and update pushes | depends on B-2 |
| B-10 | **Socket auth fix:** accept the real Bearer token; correct URL on web/native | forum live viewers currently fail |
| B-11 | Device/session list + remote revoke ("signed-in devices") | pairs with the backend session-security fixes in 🔴 |
| B-12 | Geo queries for temples/events (`near=lat,lng&radius`) if location ships | only coarse location stored server-side, if at all |

**Dependency on open security work:** the five 🔴 backend session-security findings (Redis revocation fails open, non-atomic rotation, etc.) affect native sessions equally and should be fixed before devices are registered at scale.

---

## 7. Permissions, privacy, store policy and background limits

**Principle:** request each permission at the moment of use, after an in-app explanation screen ("Ìlú Àṣẹ uses your microphone to record your voice note"), with a graceful path on denial (explain + link to Settings). Never on first launch. Never request a permission whose feature isn't shipped.

| Permission | iOS key | Android | When requested | Denial path |
|---|---|---|---|---|
| Camera | `NSCameraUsageDescription` | `CAMERA` (only if capturing in-app; system camera intent needs none) | tapping "Take photo/Scan" | offer library picker |
| Photo library (read) | none if PHPicker; `NSPhotoLibraryUsageDescription` only for full access | none with Android photo picker | — | n/a |
| Save to photos | `NSPhotoLibraryAddUsageDescription` | none (MediaStore) | saving media | share sheet instead |
| Microphone | `NSMicrophoneUsageDescription` | `RECORD_AUDIO` | first record tap | text post instead |
| Notifications | runtime prompt | `POST_NOTIFICATIONS` (API 33+) | after a meaningful action (e.g. "Remind me" on an event, first follow), or Settings | in-app notification list still works |
| Location (when in use) | `NSLocationWhenInUseUsageDescription` | `ACCESS_COARSE_LOCATION` (fine only if needed) | "Near me" filter | manual city search |
| Calendar | prefer EventKitUI add (no full access on iOS 17+: `NSCalendarsWriteOnlyAccessUsageDescription`) | insert intent (no permission) | "Add to calendar" | `.ics` download |
| Contacts — *deferred (OD-8)* | none with `CNContactPickerViewController` | contact picker intent (no `READ_CONTACTS`) | "Invite a friend" | share link |
| Face ID | `NSFaceIDUsageDescription` | `USE_BIOMETRIC` | enabling app lock | PIN/device passcode fallback |
| NFC — *deferred (OD-8)* | `NFCReaderUsageDescription` + entitlement | `NFC` | scanning a tag | QR instead |
| Background audio | `UIBackgroundModes: audio` | foreground service type `mediaPlayback` | when playback starts | — |
| Background fetch/processing | `BGTaskSchedulerPermittedIdentifiers` | WorkManager (no permission) | — | — |

**Store policy:** App Store requires accurate privacy nutrition labels and a privacy manifest (`PrivacyInfo.xcprivacy`, required-reason APIs); in-app account deletion (exists); Sign in with Apple if Google sign-in ships on iOS (backlog: needs a migration + Apple org account). Google Play requires the Data safety form, the photo/video permission policy (use the photo picker), and foreground-service type declarations.

**Background reality:** no permanent background process on either OS. iOS: Background Runner/BGTaskScheduler runs are short (~30 s) and OS-scheduled; `URLSession` background transfers are the reliable way to finish uploads. Android: WorkManager (constraints, retries), ≤10 min per Background Runner invocation; foreground services only for user-visible work (playback, active upload) and must declare a type. Force-quit on iOS stops background work until the user reopens the app.

**Privacy specifics for this community:** spiritual practice is sensitive. Widgets and lock-screen surfaces show **no** personal spiritual content by default (counts and public content only, user opt-in for more); notification previews default to generic text for messages/consultations ("New message") with an opt-in for previews; strip EXIF/GPS from uploaded photos; recordings are private by default.

**Security rules (non-negotiable):** no access/refresh tokens in App Group / widget / Glance storage or notification payloads; biometrics gate the local app UI only (server auth unchanged); deep links never carry credentials; website stays Bearer with `WEB_COOKIE_SESSIONS = false`.

---

## 8. External prerequisites

| Item | Needed for | Owner action |
|---|---|---|
| **Android Studio 2025.2.1+** (bundled JDK) + SDK 36 + an API 36 emulator | everything Android | install on the build Mac |
| **Apple Developer Program membership (paid)** + team ID | signing on device, TestFlight/App Store, push, App Groups, Associated Domains, widgets/Live Activities on device | **organisation enrolment in progress** (D-U-N-S required for organisations only). An individual/sole-proprietor enrolment needs no D-U-N-S but lists the person's legal name as App Store seller. **Kept as organisation** so the Ìlú Àṣẹ entity is the publisher; don't change the account type without weighing that. **Not blocked meanwhile:** all simulator work (M0, M1 and much of M2/M4 UI), Android entirely, backend work. **Blocked until membership is active:** real-device install beyond a free Personal Team (7-day profiles, no push/App Groups/Associated Domains), push/APNs keys, widgets sharing data via App Groups on device, universal links, TestFlight. |
| APNs auth key (`.p8`), key ID, team ID | push, Live Activities | after the Apple account |
| **Firebase project**: iOS app + Android app, `google-services.json`, `GoogleService-Info.plist`, service-account credentials for the backend (already read from env by `PushNotificationService`) | push | create project; store secrets on the box (not in git) |
| Android upload/app signing key + Play Console | release, App Links SHA-256 | create; never commit keystores |
| App Group ID (e.g. `group.com.iluase.app`) and extension bundle IDs (`com.iluase.app.widgets`, `.notification-service`, `.intents`) | widgets, LA, intents | register in the Apple portal |
| Associated Domains: `applinks:iluase.com`, `applinks:www.iluase.com` | universal links | + AASA file served from production (prod change → explicit OK) |
| Google OAuth native client IDs (iOS, Android SHA-1) | native Google sign-in | backend side done (`GOOGLE_NATIVE_CLIENT_IDS`) |
| Agora account/App Certificate | live video — only if consultations resume (OD-4, OD-11) | not needed for this project |
| Media storage budget (S3 + transcoding) | audio/video | cost decision |

---

## 9. Shared TypeScript capability interface

One folder, one import surface, no plugin imports in React components (enforced by an ESLint `no-restricted-imports` rule):

```
frontend/src/lib/native/
  index.ts            // re-exports; feature flags; isNativeApp
  permissions.ts      // ensure(kind, rationale) → 'granted' | 'denied' | 'blocked'; openSettings()
  media.ts            // takePhoto(), pickPhotos(), captureVideo(), compress(), scanCode()
  audio.ts            // recorder (start/pause/resume/stop → Draft), player (play, rate, background)
  uploads.ts          // enqueue(file, target) → UploadJob; observe(); resumes after restart
  notifications.ts    // requestOnDemand(context), register(), onTap(route), setBadge(), local schedule
  links.ts            // parse(url) → AppRoute; listen(); outgoing share URLs
  share.ts            // shareContent({title, url, files?})
  files.ts            // save(), preview(), download()
  calendar.ts         // addEvent({title, start, end, location, url})
  location.ts         // currentCoarse()
  biometrics.ts       // isAvailable(), confirm(reason)
  widgets.ts          // publish(widgetFeed) → App Group / Glance; never secrets
  haptics.ts          // (move tapHaptic here)
  shell.ts            // current initNativeShell()
```

- Each function has a **web implementation** (file input, `navigator.share`, `.ics`, no-op) so the website keeps working and unit tests run in jsdom.
- Each returns typed results with explicit `denied`/`unsupported` states — components render fallbacks rather than branching on platform.
- Feature flags per capability (`nativeFeatures.notifications`, …) so a capability can ship to one platform first.
- `token-store.ts` and `session-config.ts` stay as they are; `notifications.register()` reads the Bearer token through `api`, never directly.

---

## 10. Mobile UX, navigation and visual design

### 10.1 Evidence from the current app

- 127 routes; five roles (Client, Babalawo/practitioner, Vendor, Admin, Advisory Board) with separate navigation lists (`shared/config/navigation.ts`).
- A phone tab bar already exists (`sidebar-layout.tsx` `getMobileBottomTabs`, below `lg`): **Client** Home · Temples · Find Guide · Circles · More; **Babalawo** Home · Temple · Seekers · More; **Vendor** and **Admin** Home · Profile · More; **visitor** Home · Temples · Circles · Forum · More. "More" opens the full sidebar list — that's where depth currently hides (13 client items).
- Live (not paused): forum, circles, temples, academy (with audio lessons), marketplace + orders + downloads, wallet, events, mentorship bookings, notifications page, storytelling, remembrance wall, wellbeing/community care, daily Yoruba word, weekly Odù thread.
- Paused: consultations (all booking routes) and 1:1 messages.
- **Calendar data that exists (verified in `schema.prisma` and controllers):** `Event` has `startDate`/`endDate`/`registrationDeadline`, with `EventRegistration` and `GET /events/user/:userId/registrations` — real dated items. `MentorshipBooking` has **no session date or time** (only `sessionsTotal/Held/Confirmed`, free-text `meetingDetails`/`meetingLink`, status) — it can be listed, not placed on a date. **The academy has no schedule** (no session or cohort dates on `Course`/`Lesson`/`Enrollment`), so Academy stays in Explore.

### 10.2 Recommended information architecture (five destinations)

Decided (OD-1–OD-5):

| Tab | Label | Contents |
|---|---|---|
| 1 | **Home** | personal dashboard, daily content |
| 2 | **Explore** | discovery: temples, practitioners ("Find a guide"), events, **academy**, marketplace |
| 3 | **Community** | forum, circles, storytelling, remembrance wall, community care |
| 4 | **Calendar** (role-specific — §10.3) | **registered and upcoming events** (dated) + **mentorship bookings** (undated: status and sessions remaining). Consultations would join here only if separately un-paused (OD-4). The academy has no schedule and is not in Calendar. |
| 5 | **Me** | profile, wallet, orders, downloads, subscription/Devoted, settings, privacy, tech help |

Global, in the top app bar on primary screens: **Search** and **Notifications** (bell + unread dot). **No Inbox** while messaging is paused (OD-5).

**Calendar limitation:** a mentorship booking has no date, so it can't appear on a day or offer "Add to calendar". Giving it one needs a schema change (session date/time per booking — a Prisma migration, which needs explicit approval) and a scheduling flow; logged as decision D8. Until then Calendar = dated events + an undated "Mentorship" section.

No sixth tab: Marketplace and Academy are discovery content (Explore); Wallet is personal (Profile). Promote Marketplace to a tab only if analytics show it is a top-3 destination — no data for that exists in the repo.

### 10.3 Role-specific tabs (same five slots, role-appropriate content)

| Role | Home | Explore | Community | 4th tab | Me |
|---|---|---|---|---|---|
| Visitor (signed out) | landing + sign-in prompt | ✓ | ✓ (read-only) | **Calendar** — public upcoming events (`/events`) | → sign in |
| Client | `/client/dashboard` | ✓ | ✓ | **Calendar** — my event registrations + upcoming events + my mentorship bookings (`/mentorship`) | ✓ |
| Practitioner (Babalawo) | `/practitioner/dashboard` (Practice Center) | ✓ | ✓ | **Calendar** — events + mentorship bookings with seekers (`/mentorship`, undated) | ✓ + service offerings, temple connection |
| Vendor | `/vendor/dashboard` | ✓ | ✓ | **Shop** — orders (`/vendor/orders`, `/vendor/orders/:orderId`), inventory (`/vendor/products`), payouts/earnings (`/vendor/payouts`, `/vendor/earnings`), support (`/vendor/support`) | ✓ + insights (`/vendor/insights`) |
| Admin / Advisory Board | `/admin` | ✓ | ✓ | **Queue** — verification (`/admin/verification`), content moderation (`/admin/content`), quality (`/admin/quality`), vendor review (`/admin/vendors`), withdrawals (`/admin/withdrawals`); each item shown only to the admin sub-roles allowed to act on it. Advisory Board: `/admin/advisory-board` | ✓ |

The fourth slot is the only one that changes by role; positions 1, 2, 3 and 5 are stable so muscle memory carries across roles.

### 10.4 Feature-to-tab mapping

| Existing route(s) | Tab | Entry point |
|---|---|---|
| `/client/dashboard`, `/personal-dashboard`, `/practitioner/dashboard`, `/vendor/dashboard`, `/admin` | Home | root of tab |
| `/temples`, `/client/temples`, `/babalawo` (find guide), `/events`, `/events/:slug`, `/academy`, `/marketplace`, `/marketplace/:productId`, `/marketplace/bundles/:bundleId`, `/vendors`, `/yoruba-glossary`, `/yoruba-word/:wordId` | Explore | sections + search |
| `/forum`, `/forum/:threadId`, `/forum/pathways`, `/circles`, `/circles/:slug`, `/pods`, `/storytelling`, `/remembrance-wall`, `/wellbeing`, `/directory`, `/community/mentorship` | Community | segmented control (Forum · Circles · More) |
| `/events` (registered + upcoming, dated), `/mentorship` (bookings, undated) | Calendar (Client, Practitioner; Visitor: events only) | agenda list |
| `/vendor/orders`, `/vendor/orders/:orderId`, `/vendor/products` (+ `/vendor/products/add`, `/vendor/products/edit/:productId`), `/vendor/payouts`, `/vendor/earnings`, `/vendor/support` | Shop (Vendor) | segmented: Orders · Inventory · Payouts |
| `/admin/verification`, `/admin/content`, `/admin/quality`, `/admin/vendors`, `/admin/withdrawals`, `/admin/advisory-board` | Queue (Admin / Advisory) | sub-role-filtered list |
| `/profile`, `/wallet`, `/my-orders`, `/my-downloads`, `/subscription/manage`, `/settings`, `/notifications` (also bell), `/tech-help`, privacy/GDPR | Me | grouped list |
| `/client/consultations` ⏸, `/booking/:babalawoId` ⏸, `/messages` ⏸ | **not exposed** (OD-4, OD-5) | |
| `/onboarding`, `/login`, `/signup`, legal pages | outside tabs (full-screen) | |

### 10.5 Navigation behaviour specification

- **Per-tab stacks with `BrowserRouter`:** React Router keeps one history. Implement tab stacks as state: remember each tab's last path + scroll position (sessionStorage-backed map); tapping a tab restores its last path; tapping the **active** tab pops to its root (and scrolls to top). Pushes inside a tab use the existing `navigateWithTransition(…, 'push')`.
- **Android back:** pop within the current tab; at a tab root go to Home; at Home root, exit (existing `backButton` handler extended). Close sheets/dialogs first.
- **Deep links:** `links.parse()` maps a URL to `{ tab, path }`; select the tab, then push the path onto that tab's stack (so back returns to the tab root, not out of the app).
- **Visibility:** the bar is shown on all primary and secondary screens of a tab; hidden only for full-screen flows (camera, recorder, checkout payment step, onboarding, video call) — never hidden by arbitrary conditions.
- **Keyboard:** bar hides while the keyboard is open (already handled via `Keyboard` events) and inputs scroll into view.
- **Sheets/modals:** use the existing `ui/dialog.tsx` (bottom sheet <640px); sheets sit above the bar; back/Escape closes the sheet first.
- **Large screens:** ≥ 768 px (iPad, foldables, tablets) use a **navigation rail** (icons + labels, left); ≥ 1024 px keep the existing desktop sidebar.

### 10.6 Home dashboard specification (client)

Order by relevance; each section hides when empty (no fabricated content — `CLAUDE.md` principle 5):

1. **Greeting** — "Ẹ káàárọ̀, Adé" (time-of-day Yoruba greeting) + avatar → Profile.
2. **Today** card — daily Yoruba word (existing endpoint) and the weekly Odù thread link.
3. **Next up** — the next registered event (dated); otherwise an active mentorship booking (undated). No consultations (paused).
4. **Your community** — followed temples and circles (horizontal cards), latest activity.
5. **Continue learning** — last academy lesson with progress.
6. **Announcements** — existing `AnnouncementBanner` content, dismissible.
7. **Shortcuts** — 4 max, role-aware (e.g. "Find a guide", "Marketplace", "Wallet", "Remembrance wall"). Nothing that leads to a paused feature.

Babalawo/Vendor/Admin Home keep their existing dashboards, restyled into the same card system.

### 10.7 Text wireframes

```
HOME                                   EXPLORE
┌────────────────────────────────┐     ┌────────────────────────────────┐
│ Ìlú Àṣẹ          🔍  🔔•        │     │ Explore           🔍  🔔        │
├────────────────────────────────┤     ├────────────────────────────────┤
│ Ẹ káàárọ̀, Adé            (◯)   │     │ [ Search temples, guides… ]    │
│ ┌ TODAY ─────────────────────┐ │     │ Temples ▸  Guides ▸  Events ▸  │
│ │ Word: Àṣẹ — "power, so be  │ │     │ ┌ Featured temple ───────────┐ │
│ │ it"            Odù of week▸│ │     │ └────────────────────────────┘ │
│ └────────────────────────────┘ │     │ Upcoming events   (cards ⇢)    │
│ NEXT UP                        │     │ Academy           (cards ⇢)    │
│ ▢ Ẹbọ teaching · Sat 10:00   ▸ │     │ Marketplace       (cards ⇢)    │
│ YOUR COMMUNITY  (cards ⇢)      │     │ Near me (opt-in)  📍            │
│ CONTINUE LEARNING  ▬▬▬▭ 60%    │     │                                │
│ [Find guide][Market][Wallet]   │     │                                │
├────────────────────────────────┤     ├────────────────────────────────┤
│ ⌂ Home ⌕ Explore ◎ Community   │     │  ⌂    ⌕•    ◎    ▦    ☺        │
│ ▦ Calendar ☺ Me  (one row)     │     └────────────────────────────────┘
└────────────────────────────────┘

COMMUNITY                              CALENDAR
┌────────────────────────────────┐     ┌────────────────────────────────┐
│ Community       ＋  🔍  🔔      │     │ Calendar               🔔       │
│ [ Forum | Circles | More ]     │     │ [ Upcoming | Past ]            │
│ ┌ thread card ───────────────┐ │     │ SAT 29 NOV                     │
│ │ 🔮 Odù of the Week · 12 ↩  │ │     │ ▢ Ẹbọ teaching 10:00  [＋Cal]  │
│ └────────────────────────────┘ │     │ MENTORSHIP (no dates yet)      │
│ ┌ thread card ───────────────┐ │     │ ▢ Bàbá F. · 2 of 4 sessions  ▸ │
│ └────────────────────────────┘ │     │ (no consultations — paused)    │
│        (pull to refresh)       │     │                                │
└────────────────────────────────┘     └────────────────────────────────┘

PROFILE (ME)                           INBOX — NOT BUILT while messaging is paused (OD-5)
┌────────────────────────────────┐     ┌────────────────────────────────┐
│ Me                      ⚙      │     │ ‹ Inbox            ✎            │
│ (◯) Adé Ọ̀ṣun · Seeker          │     │ [ Messages | Notifications ]   │
│ ── Wallet  ₦12,000           ▸ │     │ ● Bàbá F. — "See you Sat…" 2m  │
│ ── Orders & downloads        ▸ │     │ ○ Circle: Grief — 3 new        │
│ ── Devoted membership        ▸ │     │   (swipe: mark read / mute)    │
│ ── Notifications & privacy   ▸ │     └────────────────────────────────┘
│ ── Security (Face ID lock)   ▸ │
│ ── Help · Sign out            │      CONTENT DETAIL (thread)
└────────────────────────────────┘     ┌────────────────────────────────┐
                                       │ ‹ Forum      ⇪ share  ⋯        │
                                       │ 🔮 Odù of the Week: Ọ̀fún       │
                                       │ by Ìlú Àṣẹ · 2 d · 3 viewing   │
                                       │ body …                         │
                                       │ replies …                      │
                                       │ [ Reply…            🎙  📷 ➤ ] │
                                       │ (tab bar stays; composer above)│
                                       └────────────────────────────────┘
```

### 10.8 Design system (brand preserved)

**Keep exactly:** palette tokens in `index.css` (primary emerald `142 76% 36%`, highlight amber `45 100% 51%`, light/dark backgrounds), Inter (sans) + Fraunces (serif display), logo and imagery, `#252423` splash. **No new theme, no generic Material/iOS template.**

Reusable mobile components to build/standardise (in `shared/components/mobile/`):

| Component | Spec |
|---|---|
| `AppBar` | large title (Fraunces) collapsing to inline on scroll; trailing actions max 3 (search, bell, contextual); 44 pt targets |
| `TabBar` | 5 items, icon + short label, active = primary colour + filled icon, badge dot/number (cap 99+), respects `safe-area-inset-bottom` |
| `NavRail` | tablet variant of TabBar |
| `Card` / `SectionHeader` | one radius scale (12/16), one shadow scale (existing `shadow-elevation-*`), section header with "See all ›" |
| `ListRow` | leading icon/avatar, title/subtitle, trailing value/chevron, swipe actions (native only) |
| `Segmented` | for Forum/Circles, Upcoming/Past |
| `Sheet` | existing `ui/dialog.tsx` |
| `EmptyState` / `ErrorState` / `Skeleton` | one illustration style, retry button; skeletons already exist on 5 busy screens |
| `PullToRefresh` | feeds, lists |
| `Composer` | text + mic + camera + send; grows with keyboard |
| `Recorder` / `AudioPlayer` | waveform, timer, pause/resume, playback rate 1×/1.5×/2×, draft restore |
| `PermissionPrimer` | full-sheet explanation before an OS prompt |
| `FAB` | only where a single primary create action exists (e.g. "New thread"), never on Home |

**Touch & type:** min 44×44 pt targets; body ≥ 16 px; support Dynamic Type/font scale by sizing in `rem` and mapping the root size from the OS text-size setting (iOS: `-apple-system-body`; Android: WebView text zoom follows system font scale — verify); respect `prefers-reduced-motion` (disable view transitions/sheet springs).

### 10.9 iOS / Android behavioural differences

| Topic | iOS | Android |
|---|---|---|
| Back | swipe-from-edge on pushed screens (add for in-app stacks) | system back button/gesture (`backButton`) |
| Title | large collapsing titles | standard top app bar, title left |
| Sheets | grabber, detents | bottom sheets with drag handle |
| Haptics | light impact on tab change, selection | `HapticFeedbackConstants`-like light taps; respect "touch feedback" setting |
| Insets | notch/Dynamic Island/home indicator (`contentInset`) | edge-to-edge status/nav bars → CSS `env(safe-area-inset-*)` (to build) |
| Badges | app icon number | launcher dot; channel-based |
| Lock surfaces | Lock Screen widgets, Live Activities | ongoing notifications |

### 10.10 Screens needing adaptation vs new screens

**Adapt (restyle into the card/list system, keep logic):** client/practitioner/vendor/admin dashboards, temples list/detail, circles, forum list/thread (composer), marketplace list/detail/checkout, academy list/lesson player, events list/detail, mentorship, wallet, orders/downloads, notifications list, settings, profile, onboarding (already full-screen).

**New mobile-specific:** app shell (AppBar + TabBar + per-tab stacks + NavRail), Explore hub, Calendar agenda, Shop hub (vendor), Queue hub (admin), Me hub, PermissionPrimer, Recorder + audio playback, camera/scan screens, upload queue/progress, notification settings per category, device/security (app lock, signed-in devices), widget configuration (iOS "Edit widget" / Android configure activity). *Not built:* Inbox (OD-5).

### 10.11 Website protection

- The new shell renders **only when `isNativeApp`** at first. The desktop website and the responsive mobile website keep `sidebar-layout.tsx` and today's phone tab bar unchanged.
- Shared screens get the new card/list components, but layout changes that affect desktop go behind breakpoints already in use; regression = the 16-check Playwright suite on desktop + phone widths before every merge.
- **Decided (OD-6): the website keeps its navigation and theme.** Any future adoption of the shell by the mobile website would be a separate decision and release.
- Native capabilities have web fallbacks (§9), so shared components never break on the website.

---

## 11. Dependency-ordered phases

Principle (OD-12): the app experience comes before the advanced phone integrations, and each milestone ships and is tested on its own. Sizes are single-engineer planning estimates, not commitments.

| Milestone | Goal | Backlog IDs (§12) | Gate to start | Rough size |
|---|---|---|---|---|
| **M0 — Platform foundation** | Android builds and runs; capability layer; permissions model; deep links; iOS camera-permission investigation | NF-01…NF-08 | Android Studio installed (NF-01 only); the rest can start now | 2–3 wks |
| **M1 — The app experience** | Native app shell: bottom navigation (5 destinations, role-specific 4th tab), per-tab stacks, Home, Explore, Community, Calendar / Shop / Queue, Me, tablet rail, mobile component kit | UX-01…UX-09 | M0 (NF-04, NF-07) | 3–5 wks |
| **M2 — Camera, microphone and media** | Photos, crop/compress, video, audio recording, audio player, QR, direct + resumable uploads, drafts | MD-01…MD-08 (+B-6, B-7) | M1; storage/transcode budget (D6) | 3–5 wks |
| **M3 — Notifications** | Real push on both platforms (FCM; APNs path for LA later), local reminders, categories/channels, controls, badges, notification routing | NT-01…NT-08 (+B-1…B-5) | M1; Firebase project; paid Apple membership for iOS device push | 3–4 wks |
| **M4 — Widgets & OS integration** | iOS Home/Lock Screen/interactive widgets, Android Glance widgets, shortcuts, App Intents/Spotlight, Live Activities + Android ongoing notifications | WG-01…WG-07 (+B-8, B-9) | M3; App Group (paid membership) | 4–6 wks |
| **M5 — Device services** | Biometric app lock, add-to-calendar (events), location (near me), offline read cache, background uploads | DS-01…DS-06 | M2 (uploads), M1 | 3–4 wks |
| **M6 — Advanced capabilities & release** | Release readiness (privacy manifests, store forms, accessibility, device matrix, performance); advanced items only when their product gates open | RL-01…RL-07, AD-01…AD-04 | each prior milestone; **RL-05 backend security fixes are a hard gate for any store release** | 2+ wks, ongoing |

Cross-cutting, tracked separately: **RT-01** (production forum socket) — needed before any live/real-time UI (forum viewers, live updates).

---

## 12. Implementation backlog

> **Progress (Nov 24, 2026):** M0 done except NF-01 (blocked: Android Studio) and the NF-03 real-device check; NF-02 implemented but unverified. M1: UX-01–09 implemented (shell visuals pending a simulator run with the Mac unlocked). MD-01: onboarding avatar done; vendor photos blocked on B-6. M2: MD-02 (avatar), MD-04 recorder + drafts (not wired — needs storage), MD-05 player (native lessons) done; MD-03/06/07 blocked on owner decisions; MD-08 not started. Live status per ID: `NATIVE_IMPLEMENTATION_PROGRESS.md`.

Priority: **P0** required for the first native store release · **P1** high · **P2** later / gated. "Website unchanged" means the 16-check Playwright regression passes on desktop and phone widths and `WEB_COOKIE_SESSIONS` is still `false`.

### M0 — Platform foundation

| ID | Item | Pri | Depends on | Acceptance criteria |
|---|---|---|---|---|
| NF-01 | Install Android Studio (≥ 2025.2.1, bundled JDK); build debug APK; run on API 36 emulator | P0 | owner install | app launches; sign-in against production with a simulator-address test account (deleted afterwards); back button, keyboard, status bar, splash verified; results logged |
| NF-02 | Android edge-to-edge safe-area insets | P0 | NF-01 | no content under status/navigation bars on API 36 with gesture and 3-button navigation |
| NF-03 | **iOS camera-permission investigation** on a real iPhone: does any file input offer *Take Photo*, and does choosing it terminate the app? Then add the needed usage strings for reachable capabilities | P0 | real iPhone (free Personal Team is enough) | outcome recorded as reproduced / not reproduced; after the fix, choosing *Take Photo* (if offered) doesn't crash; strings reviewed for tone |
| NF-04 | `lib/native/` capability layer skeleton + `permissions.ts` + ESLint rule banning `@capacitor/*` imports outside it | P0 | — | web fallbacks unit-tested; lint fails if a component imports a plugin |
| NF-05 | Pin `@capacitor/camera`, `device`, `push-notifications` to exact versions | P0 | — | no caret ranges on `@capacitor/*` |
| NF-06 | Stop requesting push permission at login; add `notifications.requestOnDemand()` (prompt only after a primer from a meaningful action) | P0 | NF-04 | fresh install + login shows no OS prompt |
| NF-07 | Deep-link routing: `appUrlOpen` → `links.parse` → tab + path; custom scheme first (universal/App Links in NT/B-5) | P0 | NF-04 | `iluase://forum/<threadId>` opens the thread in Community; back returns to Community root; paused routes never targeted |
| NF-08 | Device test matrix + per-milestone checklist in `docs/active/` | P0 | — | matrix committed |

### M1 — The app experience

| ID | Item | Pri | Depends on | Acceptance criteria |
|---|---|---|---|---|
| UX-01 | Encode OD-1–OD-5 as a typed tab config per role (Home · Explore · Community · Calendar/Shop/Queue · Me); Inbox absent | P0 | — | unit test per role asserts the five tabs and their targets; no tab or shortcut points at a paused route |
| UX-02 | App shell (native only): AppBar, TabBar, per-tab stacks (last path + scroll), active tab pops to root, Android back rules (§10.5), safe areas | P0 | UX-01, NF-07 | tab switching restores screen and scroll; back behaves per §10.5; **website unchanged** |
| UX-03 | Mobile component kit (§10.8) incl. dark mode, reduced motion, 44 pt targets | P0 | — | components unit-tested; visual check against brand tokens (no new colours/fonts) |
| UX-04 | Home (client) per §10.6; role dashboards restyled into the card system | P0 | UX-03 | sections hide when empty; no fabricated data; nothing links to paused features |
| UX-05 | Explore hub (temples, guides, events, academy, marketplace) + search entry | P0 | UX-03 | all listed routes reachable within 2 taps |
| UX-06 | Community hub (Forum · Circles · More) | P0 | UX-03 | — |
| UX-07 | **Calendar** agenda: registered/upcoming events (dated) + mentorship bookings (undated section) | P0 | UX-03 | events grouped by date from `startDate`; mentorship shows status + sessions remaining; no consultations |
| UX-08 | **Shop** (vendor) and **Queue** (admin/advisory) hubs | P1 | UX-03 | Queue items filtered by admin sub-role (no 403 on tap) |
| UX-09 | Me hub; tablet navigation rail ≥ 768 px | P1 | UX-03 | iPad/tablet shows rail; no stretched phone layout |

### M2 — Camera, microphone and media

| ID | Item | Pri | Depends on | Acceptance criteria |
|---|---|---|---|---|
| MD-01 | `media.takePhoto/pickPhotos` + PermissionPrimer; replace file inputs in onboarding/product forms on native | P0 | NF-03, NF-04 | denial path works; EXIF/GPS stripped before upload |
| MD-02 | Crop + compress | P1 | MD-01 | avatars ≤ 2 MB, posts ≤ 5 MB |
| MD-03 | Direct-to-S3 resumable uploads + `Upload` records (B-6) | P0 | migration approval | kill app mid-upload → resumes or reconciles on next launch; no duplicate post |
| MD-04 | Audio recorder with drafts and interruption recovery | P1 | MD-03 | survives an incoming call; draft restored after force-quit |
| MD-05 | Audio player: background playback + lock-screen controls (academy lessons, narrator) | P1 | S-5 / K-5 | continues when locked; rate 1–2× |
| MD-06 | Audio posts in forum replies (not 1:1 messages — paused) | P1 | MD-04 | — |
| MD-07 | Video capture/pick + server transcode (B-7) | P2 | MD-03, D6 | — |
| MD-08 | QR scan (event links, check-in) | P2 | NF-04 | — |

### M3 — Notifications

| ID | Item | Pri | Depends on | Acceptance criteria |
|---|---|---|---|---|
| NT-01 | Verify and install `@capacitor-firebase/messaging` (SPM, Capacitor 8, replaces `@capacitor/push-notifications` cleanly); configure Firebase (iOS + Android) | P0 | Firebase project; paid Apple membership for iOS device | test push reaches a real iPhone and the Android emulator |
| NT-02 | `DeviceToken` additions + rotation/deregistration on logout and deletion (B-1) | P0 | migration approval | logout removes token; deleted account has none |
| NT-03 | Payload contract, categories/channels, actions (B-3) | P0 | NT-01 | each category toggled by preferences; actions open the right screen |
| NT-04 | Tap → route incl. cold start; universal links / App Links + well-known files (B-5) | P0 | NF-07; prod change approval for well-known files | tapping a forum-reply push from killed state opens the thread |
| NT-05 | Badges + unread counts (B-4) | P1 | NT-03 | badge matches unread count |
| NT-06 | Local reminders for registered events | P1 | NF-04 | fires offline. **Best effort, not exact** (decided November 30, 2026): aims for two hours before (approved December 1, 2026; was one hour); Android may deliver any time in the following hour, later under battery saving or Doze, so it normally arrives before the start, but manufacturers' battery managers can be stricter and nothing is guaranteed; never early. **Can also be lost:** if the phone is off, or restarts, between the due time and delivery (up to an hour), the plugin never shows it (8.3.1 treats a past one-time reminder as fired); force-stopped or background-restricted apps may not deliver it either (measured on an API 36 emulator; no real phone). **In-app catch-up** (approved December 1, 2026): on opening the app, one notice per member and event for a reminder whose time has passed, if they are still registered and the event hasn't ended (with no end date: hasn't started). Worded as an event notice, never as a missed notification; kept in the app's own record, never `getPending()`; cleared on leaving, sign-out and account change. Text must promise no time. No exact-alarm permission (`SCHEDULE_EXACT_ALARM` removed; `USE_EXACT_ALARM` not allowed) |
| NT-07 | Notification settings per category; previews hidden by default for private content | P0 | NT-03 | — |
| NT-08 | iOS Notification Service Extension (images) | P2 | NT-03 | — |

### M4 — Widgets & OS integration

| ID | Item | Pri | Depends on | Acceptance criteria |
|---|---|---|---|---|
| WG-01 | App Group + widget data bridge (S-7 / K-6) + widget feed (B-8) | P1 | NT-01, paid membership | widget storage inspected in a test: **no tokens**, public/non-sensitive data only |
| WG-02 | iOS widgets: Daily Yoruba word (S/M), Next event (M), Community activity count (S); Lock Screen: daily word, next event | P1 | WG-01 | timelines refresh; taps deep-link |
| WG-03 | Interactive widget actions (iOS 17+) | P2 | WG-02 | — |
| WG-04 | Android Glance widgets (same set) | P1 | WG-01, NF-01 | resizable; taps deep-link |
| WG-05 | Launcher shortcuts (both): new forum post, Calendar, Explore search | P1 | NF-07 | — |
| WG-06 | App Intents / Spotlight (temples, threads, events) / Siri phrases | P2 | NF-07 | — |
| WG-07 | Live Activities for events in progress (APNs, B-2/B-9) + Android ongoing notification | P2 | NT-01, B-2 | — |

### M5 — Device services

| ID | Item | Pri | Depends on | Acceptance criteria |
|---|---|---|---|---|
| DS-01 | Biometric app lock (opt-in, re-lock after N minutes) | P1 | NF-04 | server auth unchanged; passcode fallback |
| DS-02 | Add **events** to the device calendar (write-only; mentorship needs D8 first) | P1 | UX-07 | no full-calendar permission requested |
| DS-03 | Location "Near me" (when in use, coarse) + B-12 | P2 | UX-05 | works with denial (city search) |
| DS-04 | Offline read cache (non-sensitive) + offline banner (OD-10) | P1 | NF-04 | last-viewed feeds readable offline; no payments/admin offline |
| DS-05 | Background upload completion (URLSession background / WorkManager) | P1 | MD-03 | upload finishes after backgrounding |
| DS-06 | Share-in (share extension / intent filter) | P2 | MD-03 | — |

### M6 — Advanced capabilities & release

| ID | Item | Pri | Depends on | Acceptance criteria |
|---|---|---|---|---|
| RL-01 | Privacy manifest (`PrivacyInfo.xcprivacy`), App Store privacy labels, Play Data safety | P0 | features in the release | review passes |
| RL-02 | Accessibility audit (VoiceOver/TalkBack, text size, contrast, reduced motion) | P0 | M1 | no critical issues |
| RL-03 | Device matrix run (§13) per release | P0 | NF-08 | all P0 rows pass |
| RL-04 | Sign in with Apple, if Google sign-in ships on iOS | P0 (iOS store) | migration approval + paid membership | — |
| **RL-05** | **Backend session-security fixes** (the five 🔴 findings: Redis revocation fails open, `revokeSession` swallows errors, non-atomic rotation, infra errors → 401, end-impersonation revokes nothing) | **P0 — hard gate for any store release** | backend task | each finding fixed with tests |
| RL-06 | Performance/battery: cold start, memory, background usage | P1 | — | — |
| RL-07 | Store listings, screenshots, review notes (paused features explained) | P0 | — | — |
| AD-01 | Live audio/video (Agora) | P2 | **consultations un-paused (separate approval)** | — |
| AD-02 | NFC check-in | deferred (OD-8) | — | — |
| AD-03 | Contacts invite (picker) | deferred (OD-8) | — | — |
| AD-04 | Apple Watch / Wear OS | deferred (OD-8) | — | — |

### Tracked separately

| ID | Item | Pri | Acceptance criteria |
|---|---|---|---|
| **RT-01** | **Production forum socket failure:** the thread page connects to `wss://iluase.com/socket.io` and the handshake returns 400 (seen in the Nov 24 regression run); `lib/socket.ts` sends `localStorage 'token'`, which is never set, and derives its URL from `VITE_API_URL`. Investigate the production cause (proxy/CloudFront WebSocket routing, namespace, auth) and fix with B-10 | P1 — blocks any live/real-time UI | forum "viewing now" and new-post updates work on iluase.com and in both apps; an authenticated socket carries the Bearer token |

---

## 13. Acceptance criteria & platform test matrix

Every phase re-runs: unit tests (frontend + backend), `tsc`, the 16-check web regression (website must not change), and the native checklist below.

| Scenario | iPhone sim (iOS 26) | Real iPhone | Android emu (API 36) | Real Android | Notes |
|---|---|---|---|---|---|
| Fresh install → login → relaunch keeps session | ✓ | ✓ | ✓ | ✓ | Bearer, Keychain/Keystore |
| Upgrade install (old version → new) keeps session | — | ✓ | ✓ | ✓ | |
| Every permission: grant / deny / "don't ask again" / revoked in Settings | partial (no camera) | ✓ | ✓ | ✓ | |
| Camera, mic, QR | ✗ (no camera) | ✓ | ✓ (virtual camera) | ✓ | |
| Push: foreground / background / killed; tap routing | ✗ (sim push limited) | ✓ | ✓ | ✓ | |
| Widgets add/refresh/tap | ✓ | ✓ | ✓ | ✓ | |
| Offline + flaky network (Network Link Conditioner / emulator throttling) | ✓ | ✓ | ✓ | ✓ | |
| Interrupted upload (kill, airplane mode) | ✓ | ✓ | ✓ | ✓ | |
| Incoming call during recording/playback | — | ✓ | ✓ (simulated) | ✓ | |
| VoiceOver/TalkBack, largest text size, reduced motion, dark mode | ✓ | ✓ | ✓ | ✓ | |
| Small (iPhone SE / 5" Android) + tablet (iPad / tablet emu) | ✓ | — | ✓ | — | |
| Battery/background usage over 24 h | — | ✓ | — | ✓ | |

---

## 14. Decisions log, open decisions and limitations

### Settled (see §0)

| # | Topic | Outcome |
|---|---|---|
| D1 | Paused consultations & messaging | stay paused (OD-4); Inbox hidden (OD-5); 4th tab Calendar (OD-3) |
| D2 | iOS push path | FCM via `@capacitor-firebase/messaging` (verify at install), APNs only for Live Activities (OD-9) |
| D3 | Native shell on the mobile website | no — native app only; website navigation and theme unchanged (OD-6) |
| D4 | Contacts, NFC, Watch/Wear OS | deferred (OD-8) |
| D5 | Live video vendor | Agora, only if consultations resume (OD-11) |
| D7 | Offline scope | non-sensitive read cache + upload queue; no offline payments/admin (OD-10) |

### Still open

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D6 | Media storage & transcode | S3 + managed transcoding / BullMQ worker on the box | decide from expected volume before MD-07; the t3.small box can't transcode video at scale |
| D8 | **Mentorship sessions have no dates** | keep undated in Calendar / add per-session date+time (Prisma migration + scheduling UI) | keep undated for M1; schedule-able sessions are a separate product change needing migration approval |
| D9 | Apple Developer account type | stay organisation (D-U-N-S) / switch to individual | **stay organisation** so the Ìlú Àṣẹ entity is the App Store seller; use simulator + free Personal Team meanwhile |

### Limitations

| # | Limitation | Handling |
|---|---|---|
| L1 | Background work is OS-scheduled and time-limited; force-quit on iOS stops it | design for resume-on-open |
| L2 | The simulator can't test the camera or real push on iOS | real iPhone required for NF-03, M2 and M3 sign-off |
| L3 | Android has never run; every Android row here is unverified | NF-01 first |
| L4 | Production forum socket fails (400) | **RT-01**, tracked separately; blocks live UI |
| L5 | Five backend session-security findings are open | **RL-05**, hard gate for any native store release (OD-13) |
| L6 | iOS camera crash risk is unconfirmed | NF-03 decides; not recorded as a production bug unless reproduced |

---

## 15. First implementation milestone and owner prerequisites

**Next: M0 — Platform foundation**, then **M1 — the app shell and bottom navigation**.

M0 order: NF-04 (capability layer) → NF-05 (pin versions) → NF-06 (on-demand push permission) → NF-07 (deep links) → NF-08 (test matrix) — all startable now — and, as soon as Android Studio is installed, NF-01 (Android running) → NF-02 (Android insets). NF-03 (camera investigation) needs a real iPhone; a free Personal Team signing is enough for that test.

**M0 exit criteria:** both platforms build and run from the same commit; no permission prompt on first launch or login; no plugin import outside `lib/native/`; a custom-scheme deep link opens the right tab and screen; NF-03 outcome recorded; the website's 16-check regression and both unit suites pass; `WEB_COOKIE_SESSIONS` still `false`.

**Owner prerequisites, in the order they unblock work:**

1. **Android Studio ≥ 2025.2.1** on the build Mac (bundled JDK; no separate JDK needed) with the API 36 SDK and an emulator — unblocks NF-01/NF-02 and all Android work.
2. **A real iPhone** for NF-03 (free Personal Team signing is enough for that test).
3. **Apple Developer Program, organisation enrolment** (D-U-N-S in progress) — keep the organisation route (D9). Unblocks device push, App Groups/widgets on device, universal links, TestFlight (M3, M4). Does not block M0/M1.
4. **Firebase project** (iOS + Android apps, `google-services.json`, `GoogleService-Info.plist`, backend service account) — unblocks M3.
5. **APNs auth key** — after the Apple membership; needed for Live Activities (WG-07) and as the FCM↔APNs credential.
6. **Approvals that will come up:** Prisma migrations (B-1 device tokens, B-6 uploads, D8 if chosen, RL-04 Apple sign-in); production changes for the well-known link files (B-5); the backend session-security fixes (RL-05) before any store release.
