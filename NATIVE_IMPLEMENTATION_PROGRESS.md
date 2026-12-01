# Native app — implementation progress

Spec: `NATIVE_CAPABILITY_AUDIT.md` (backlog IDs below). Test plan: `docs/active/NATIVE_DEVICE_TEST_MATRIX.md`.
Branch `feat/mobile-native-feel`, base commit `5cac7ed`. **Everything below is uncommitted** (no commit/push/deploy authorised).
Last updated: November 24, 2026.

## Read this first (handover)

- **Website:** unchanged. 16-check Playwright regression **16/16** and Bearer probe **10/10** on this working tree, re-run after the second pass (local production build + throwaway Postgres/Redis). `WEB_COOKIE_SESSIONS` is still `false`; the production web build contains no `X-Auth-Transport`.
- **Unit tests:** frontend **530/530** (95 files); backend notifications + GDPR suites **106/106** after the final corrections (last full backend run: 1,460 passed / 0 failed / 77 skipped, pre-existing); both tsc clean; `tsc` clean on both; frontend production build OK.
- **Git:** only the `lib/native.ts → lib/native/shell.ts` rename is staged (from `git mv`); everything else is unstaged. Inspect both `git diff --cached` and `git diff` (plus untracked files) before any commit.
- **iOS:** simulator **build** succeeds with all changes. **UI screenshots of the new shell are NOT verified**: with the Mac session locked (owner away), the simulator can't create any app window (`scene-creation-failed` for Safari too). The `iluase://` scheme is verified registered (iOS showed "Open in Ìlú Àṣẹ?").
- **Android:** **blocked** — no Android Studio, no JDK, no system image/AVD (SDK platforms 36/36.1 exist at `~/Library/Android/sdk`). Nothing Android is verified.
- **Next task:** with the Mac unlocked, run matrix checks 1–9 in the iOS simulator on the native shell, including the new member Home and the onboarding photo sheet (sign in with a simulator-address test account, then delete it). Then install Android Studio and do NF-01/NF-02. Owner decision pending: B-6 (vendor product photo upload endpoint).

## Status

Legend: **Code** = implemented · **Unit** = covered by automated tests (jsdom/Node) · **Browser** = verified in real Chromium · **Sim** = verified in the iOS Simulator · **Device** = verified on a real phone · ⛔ = blocked. A blank cell means *not done* — never assumed.

| ID | Item | Code | Unit | Browser | Sim | Device | Notes / blocker |
|---|---|---|---|---|---|---|---|
| NF-01 | Android build & emulator | — | — | — | — | — | ⛔ needs Android Studio ≥ 2025.2.1 (+ API 36 image) |
| NF-02 | Android edge-to-edge insets | ✅ | — | — | — | — | Android-only CSS; unverified until NF-01 |
| NF-03 | iOS camera usage strings | ✅ | — | — | build ✅ | — | crash-risk investigation needs a **real iPhone** |
| NF-04 | `lib/native/` capability layer + lint rule | ✅ | ✅ | — | — | — | 0 plugin imports outside `src/lib` |
| NF-05 | Pin Capacitor plugins | ✅ | — | — | — | — | lockfile consistent |
| NF-06 | No permission prompt at login | ✅ | ✅ | — | — | — | |
| NF-07 | `iluase://` deep links | ✅ | ✅ | — | scheme registration ✅ | — | in-app navigation after "Open" not yet seen on screen |
| NF-08 | Device test matrix | ✅ | — | — | — | — | `docs/active/NATIVE_DEVICE_TEST_MATRIX.md` |
| UX-01 | Role tab config | ✅ | ✅ | — | — | — | all 6 account types |
| UX-02 | Native shell (tabs, memory, back, links, rail) | ✅ | ✅ | — | ⛔ | — | Sim UI blocked: locked Mac session (`scene-creation-failed` for every app) |
| UX-03 | Mobile component kit | ✅ | ✅ | — | ⛔ | — | incl. ErrorState (role=alert, retry), SkeletonRows (aria-busy), PhotoSourceSheet |
| UX-04 | Member Home `/app/home` | ✅ | ✅ | — | ⛔ | — | behaviour tests on real response shapes: next-up selection, mentorship fallback, empty, loading, error+retry, members-only route |
| UX-05 | Explore hub + global search | ✅ | ✅ | — | ⛔ | — | query carried into search, each result type → existing route, reopen starts empty |
| UX-06…09 | Community, Calendar, Shop/Queue, Me, rail | ✅ | ✅ (routes/guards) | — | ⛔ | — | all 46 hub/Home links are real routes; role-only rows render only for that role |
| MD-01 | Photo → onboarding avatar | ✅ | ✅ | ✅ EXIF/GPS strip | ⛔ | — | **fails closed** (see below); website file input unchanged |
| MD-01 | Photo → vendor product images | — | — | — | — | — | ⛔ owner decision **B-6** (no upload endpoint; new storage path) — not started by instruction |
| NT-02 | Token ownership + logout deregistration | ✅ | ✅ (backend+client) | — | — | — | |
| NT-03 | Push payload contract | ✅ backend | ✅ (backend) | — | — | — | `push-payload.ts`: deep link (`safeLink`: relative in-app paths only, paused features → /notifications), category + Android channel, APNs badge (= unread count) + thread grouping, **private kinds (messages, consultations, guidance) never show content on the lock screen**. Fixed: Android used Flutter's `FLUTTER_NOTIFICATION_CLICK` click action — no such activity in a Capacitor app, so tapping did nothing. App creates the 5 matching Android channels at launch |
| NT-02 (+) | Erasure stops pushes | ✅ backend | ✅ | — | — | — | GDPR erasure deactivates all the member's device tokens (they stayed active) |
| NT-04 | Tap → screen | ✅ | ✅ | — | — | — | push + reminder taps → `emitAppLink` → tab + screen; universal links blocked (Apple team ID, prod well-known files) |
| NT-05 | Badges / unread | ✅ backend badge; in-app bell count | ✅ | — | — | — | app-icon badge set by the push itself (APNs); no badge plugin installed |
| NT-06 | Event reminders (local) | ✅ | ✅ | — | build ✅ | — | `@capacitor/local-notifications` 8.3.1 (official, MIT, exact pin). Calendar → Reminders: "Remind me" aims for two hours before registered events (one hour until December 1, 2026) (best effort: inexact alarms since November 30, 2026, may arrive late, and is lost if the phone is off or restarts between due time and delivery); opening the app then shows an in-app catch-up notice (`event-catch-up.ts`), works offline; permission asked on tap only. Android `POST_NOTIFICATIONS` declared (needed on 13+; push plugin doesn't declare it) |
| NT-07 | Notification preferences | ✅ existing screen | — | — | — | — | `features/settings/notification-settings-section.tsx` (Me → Settings); private-preview default enforced server-side |
| NT-08 | iOS Notification Service Extension | — | — | — | — | — | ⛔ Apple account / extension target |
| NT-01 | Push delivery | groundwork | ✅ guard | — | — | — | ⛔ no Firebase project / `google-services.json` / iOS Firebase plugin. **Push does not work yet.** |
| MD-02 | Crop + compress | ✅ avatar | ✅ | ✅ | — | — | avatar: automatic centre-crop to 256px square + JPEG compress (existing resize, now also on the native path); photos capped at 2048px. Interactive crop only matters for product photos (blocked, B-6) |
| MD-03 | Resumable direct-to-S3 uploads | — | — | — | — | — | ⛔ needs a Prisma migration (`Upload` records) + storage decision — owner approval |
| MD-04 | Voice recorder + drafts | ✅ | ✅ | ✅ | — | — | `lib/native/audio.ts` (MediaRecorder; AAC/MP4 on Apple, Opus elsewhere; pause/resume; level meter; 5-min cap; device-only IndexedDB drafts) + `AudioRecorder` (backgrounding stops and keeps a draft; draft restored next time; blocked mic explained). **Chromium (fake mic):** 2,004 ms recorded with 1 s paused excluded, 25 KB decodes to 1.94 s, draft save→reload→delete works. **Not wired to any screen**: audio needs storage (B-6/B-7). Mic permission NOT yet declared in Info.plist/AndroidManifest (no shipped feature uses it) — add when a screen ships recording |
| MD-05 | Audio player | ✅ | ✅ | — | build ✅ | — | `AudioPlayer`: ±15 s, speed 1–2×, resume position, lock-screen/headphone controls (Media Session). Used for academy **audio lessons in the app only** (website keeps `<audio controls>`). iOS `UIBackgroundModes: audio` added (lesson audio already ships). Android background playback needs K-5 (foreground service) to be guaranteed — unverified |
| MD-06 | Audio posts in forum replies | — | — | — | — | — | ⛔ needs audio storage (B-6/B-7). 1:1 voice messages stay off (messaging paused) |
| MD-07 | Video capture + transcode | — | — | — | — | — | ⛔ needs D6 (storage/transcode cost decision) + MD-03 |
| MD-08 | QR scan | — | — | — | — | — | not started (P2; needs a scanner plugin review) |
| WG-05 | Quick actions / launcher shortcuts | ✅ | — | — | build ✅ | — | iOS Home Screen quick actions (Explore, My calendar, Forum; warm + cold launch) and Android static shortcuts (`res/xml/shortcuts.xml`) → `iluase://` links |
| WG-06 | Siri / Shortcuts / Spotlight / Action Button | ✅ | — | — | build ✅ | — | App Intents (iOS 16+) in the app target: Open my calendar, Explore, Open the forum — verified in the built app's `Metadata.appintents` |
| WG-01–04, 07 | Widgets, Live Activities, Android ongoing | — | — | — | — | — | ⛔ need a widget extension target + App Group (paid Apple account) and APNs; Android Glance needs a JDK to build. Widget payload rules already enforced in `lib/native/widgets.ts` |
| DS-01 | Biometric app lock | — | — | — | — | — | deferred: candidate plugin (`@aparajita/capacitor-biometric-auth` 10.0.0) declares no Capacitor peer — compatibility unconfirmed, not installed |
| DS-02 | Add to device calendar (native) | — | — | — | — | — | not started (website .ics works; native needs a calendar plugin review) |
| DS-04 | Offline read cache | ✅ | ✅ | — | — | — | app only; allow-list of public queries (daily word, upcoming events) via TanStack dehydrate/hydrate, 24 h max age; nothing personal cached |
| DS-03/05/06 | Location, background upload, share-in | — | — | — | — | — | DS-03 P2; DS-05 needs MD-03; DS-06 P2 |
| RL-01 | Privacy manifest | ✅ draft | — | — | build ✅ | — | `ios/App/App/PrivacyInfo.xcprivacy` added to the app target (bundled in the build). **Owner must check it matches App Store Connect answers.** Play Data safety form: owner |
| RL-02 | Accessibility (shell + hubs) | ✅ | — | ✅ WebKit | — | — | WebKit, iPhone 14 size, 5 screens: every control named, shell targets ≥ 44pt, no images without alt, one h1 each. VoiceOver/TalkBack on devices still owed |
| RL-05 | Backend session-security fixes | — | — | — | — | — | open — **hard gate for any store release** |
| Shell in a real engine | Native shell rendered in WebKit (dev preview flag) | — | — | ✅ | — | — | iPhone 14 size, signed in as a member: 5 tabs, right active tab/title, no horizontal overflow, tab memory (thread restored, re-tap → root), app-bar search opens. Found + fixed: Home greeting tone marks broke in the serif face (now Inter) |

## What changed and why

### M0
- **NF-05** `frontend/package.json`, `package-lock.json`: `@capacitor/camera` 8.2.0, `device` 8.0.2, `push-notifications` 8.1.1 pinned exactly (installed versions; lockfile already matched). `npx prisma generate` re-run after `npm install`.
- **NF-04** `frontend/src/lib/native/` (new): `platform.ts`, `types.ts` (`granted|prompt|denied|blocked|unsupported`), `permissions.ts`, `links.ts`, `share.ts`, `media.ts`, `calendar.ts` (.ics on web), `widgets.ts` (payload safety rule: no token/session/message/email keys), `unsupported-capabilities.ts` (audio, files, location, biometrics → honest `unsupported`), `index.ts`. `lib/native.ts` moved to `lib/native/shell.ts` (`git mv`); it now sets `html.platform-ios|android`, starts deep-link listening, and exposes `setBackHandler`. `.eslintrc.cjs`: `@capacitor/*`, `@aparajita/*`, `@capacitor-firebase/*` imports banned outside `src/lib/**` (0 violations in `src`).
- **NF-06** `frontend/src/lib/firebase-messaging.ts`: `registerPushNotifications()` (called at login) now **never prompts** — it re-registers only if permission is already granted; new `requestPushNotifications()` for a member's own action (Me → "Turn on notifications", after a primer). Also fixed:
  - native registration sent `platform: 'ios'|'android'`, which the API's enum (`IOS|ANDROID|WEB`) rejected → **every native registration would have failed**;
  - native logout never deregistered the device; web deregistration was sent after the session was cleared (401). Now the access token is captured synchronously and sent explicitly;
  - notification taps route through `emitAppLink` instead of `console.log`.
- **Backend (non-production code, no migration)** `notifications/push/push-notification.service.ts`, `notifications.controller.ts`: re-registering a token now **moves it to the member signing in** (it stayed with the previous member, so their notifications would reach the next person on that phone); deregistration is scoped to the caller's own tokens. New `push-notification.service.spec.ts` (3 tests).
- **NF-03** `frontend/ios/App/App/Info.plist`: `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription` (member-facing wording); `CFBundleURLTypes` scheme `iluase`. PlistBuddy only re-indented two existing lines (bytes of the app name unchanged).
- **NF-07** `frontend/android/app/src/main/AndroidManifest.xml`: `iluase://` VIEW/BROWSABLE intent filter; storage permissions only for old Android (`maxSdkVersion` 32/29) per `@capacitor/camera`. `lib/native/links.ts`: allow-list of in-app paths; paused routes (`/messages`, `/booking`, consultations) and foreign hosts → Home; cold-start links held until the router subscribes.
- **NF-02** `frontend/src/index.css`: `--app-inset-*` variables; Android-only (`html.platform-android`) body padding and pinned-bar offsets from Capacitor 8 SystemBars' `--safe-area-inset-*`. iOS keeps `contentInset: 'always'` (no double inset). The website never has the class.

### M1
- `frontend/src/shared/components/app-shell/`: `tab-config.ts` (five tabs; 4th = Calendar/Shop/Queue by role; path→tab ownership; dashboards always Home), `tab-stacks.ts` (last path + scroll per tab in sessionStorage, cleared when the member changes), `use-native-shell.ts` (native only; dev builds can preview with `localStorage.native_shell_preview = '1'`), `native-app-shell.tsx` (app bar with search + bell/unread count, bottom tabs / rail ≥ 768 px, Android back rules, deep-link routing).
- `frontend/src/routes/page-wrappers.tsx`: `LayoutWrapper` renders the native shell in the app, `SidebarLayout` on the website (unchanged).
- `frontend/src/App.tsx`: `/app/explore|community|calendar|shop|queue|me` registered **only when the native shell renders** (website gains no routes); Shop/Queue/Me guarded by role/auth.
- `frontend/src/features/app-hubs/`: hubs over existing endpoints only (`/events?upcoming=true`, `/events/user/:id/registrations`, `/mentorship/bookings`); sections hide when empty; no paused feature anywhere; Me has the notification primer → on-demand permission.
- `frontend/src/shared/components/mobile/mobile-kit.tsx`: first mobile components (brand tokens only).

### Hardening pass (Nov 24, second review)
- **Metadata removal fails closed.** `reencodeWithoutMetadata` now throws `ImageProcessingError` when it can't decode/re-encode (no canvas, corrupt file, empty output) instead of returning the original; `takePhoto/pickPhoto` return `{ status: 'error', message: 'image-processing-failed' }` with no image, and the sheet explains it ("we remove location details before anything is uploaded"). Tests prove the original can't come back.
- **Real GPS fixture verified:** `sharp` wrote a 4032×3024 JPEG with a proper EXIF GPS IFD (decoded back: tags 0x1–0x4, latitude 6° 31′ 28″); the actual `reencodeWithoutMetadata` from `media.ts`, run in Chromium, produced a 2048×1536 JPEG with **no EXIF APP1 segment and no EXIF at all** (marker walk + sharp). (`mdls`/`mdimport` couldn't read the scratchpad files, so they were not used as evidence.) WKWebView on a device: not yet verified.
- **PhotoSourceSheet** can't stay busy: `try/finally` around the capability call; unexpected throws become a message.
- **Home community** shows an error with retry when its data fails (it used to vanish silently).
- **Tests added:** `native-home.test.tsx` (5), `search-modal.test.tsx` (6), sheet (+2), media (+3).
- **Change review:** staged = only the 100% rename `lib/native.ts → lib/native/shell.ts`; its content changes (+21/−3) and all other work are unstaged; 21 untracked files/folders; no `.env`, keys, keystores, Firebase config or build output in the working tree.

### Privacy & lifecycle hardening pass (after the M2–M6 review)
- **Push payload privacy (fixed, highest priority).** `buildMulticast` no longer forwards any caller data: the data payload is exactly `{ link, category, notificationId }` (test smuggles sensitive fields in and asserts they're absent from the whole serialised payload). The `data` field was removed from `PushNotificationPayload`. **Unknown/missing types now default to `private`** (generic lock-screen text). Also found: the five `PushNotificationService` helpers (booking ×2, new message, order, guidance plan) passed **no type**, so they fell to "account" and would have shown e.g. "Message from <name>: <preview>" on the lock screen — each now declares its type (MESSAGE/APPOINTMENT/GUIDANCE_PLAN private, ORDER public), tested per helper. All push paths checked: only `NotificationService.createNotification` and these helpers call `sendToUser` (payments/wallet mention the service only in comments).
- **Event reminders.** Lock screen shows generic "Event reminder — Tap to check the time of an event you registered for" (no time promised: delivery can be late); the event lives in internal data (re-validated on tap). `reconcileEventReminders()` (run when Calendar loads) cancels reminders for events the member left or that disappeared, and reschedules moved ones (cancels if moved into the past or permission is no longer granted — never prompts). One id per event, so re-scheduling replaces. An in-app explanation appears before the OS prompt. Tests: duplicates, cancel, expired, changed date, denial, tap, primer UI.
- **Recorder (still unconnected).** MediaRecorder construction/start failures and failed stops release the microphone; a pending start blocks a second tap; drafts are **member-scoped** (`ownerId::place`), expire after 7 days, and other members' / expired drafts are purged when the recorder opens and never returned (**verified in Chromium's real IndexedDB**: B can't load A's draft; B's open purges it; expired is deleted). Preview object URLs released on unmount. Background save is documented as best-effort until tested on an iPhone. No microphone permission strings added.
- **Audio player.** Position stored under a stable `lesson:<id>` key; no id → nothing stored; the URL (which may be signed) is never used in a key (tested with an `X-Amz-Signature` URL). Website `<audio>` unchanged.
- **Offline cache.** Exact-key allow-list (no prefix collisions — tested with `['daily-yoruba-word', userId]` etc.); each query expires 24 h after its own `dataUpdatedAt`; entries are re-checked against the allow-list on restore; empty/expired caches removed.
- **Verification:** frontend 519/519, backend 1,446/0 failed, both tsc clean, web + iOS builds OK, website regression **16/16**, Bearer probe **10/10**, cookie flag false.

### Final hardening pass (push images, reminder & audio lifecycle, source review)
- **Push images:** no caller supplies `imageUrl` today, but it now fails closed: images only for an explicit public allow-list (`TEMPLE, FORUM_REPLY, MENTION, ORDER, LOW_STOCK`) and only `https:`; private, account and unknown types never carry one (tests inspect the whole serialised payload for any image field).
- **Reminders are per member:** reminder id = hash(member + event) (no collisions between accounts on one device); each stores its owner. Reconciliation (Calendar, against the signed-in member's own registrations) cancels another member's reminders, events they left, and events that have **already started even if the date didn't change**; moved events are rescheduled. **Logout cancels every event reminder** (`use-auth` → `cancelAllEventReminders`, a no-op on the website). Tests: unchanged-but-started, member switch with identical event lists, unregister, logout, no cross-account id collision.
- **Audio:** `cancel()` releases the microphone in `finally` (test: `MediaRecorder.stop()` throws). Changing member or place immediately cancels the previous recording, revokes its preview, clears the UI and bumps a generation counter so a pending start or stop from before can't attach to — or save for — the new member (tests: switch mid-recording, start completing after a switch, unmount). Recorder still unconnected; iOS background persistence still unverified.
- **Flaky test fixed:** `photo-source-sheet` "never stays busy" asserted before React re-rendered (failed once under full-suite load); now waits for the same condition. Two consecutive full runs: 527/527.
- **Source review — what was actually done:** `git diff --check` and `git diff --cached --check` clean; the staged change is only the 100% rename `lib/native.ts → lib/native/shell.ts` (content changes to it are unstaged); every changed tracked file listed and confirmed to belong to this work (`Package.swift`/`package-lock.json` changes come from adding `@capacitor/local-notifications` and exact pins). **No dedicated secret scanner is installed** (gitleaks, trufflehog and detect-secrets all absent); a **regex-based content scan** (AWS/Google/Stripe-live/Slack/GitHub key shapes, private-key headers, JWT shapes, quoted password/secret/api-key assignments) over all 73 changed + untracked files found nothing, and a scan for `console.log`, `debugger`, `.only` and local machine paths found nothing. This heuristic scan is **not** equivalent to a dedicated secret scanner, and the review was automated checks plus targeted reading — not a line-by-line re-read of every diff.
- **Verification:** frontend 527/527, backend 1,460/0 failed (77 skipped, pre-existing), both tsc clean, web + iOS builds OK, website regression **16/16**, Bearer probe **10/10**, cookie flag false, no `X-Auth-Transport` in the web build.
- **Git (end of pass):** staged = the rename only; unstaged = 28 tracked files (+523/−106); untracked = 45 files. Nothing staged, reset, discarded or committed by this pass.

### Final corrections (implementation frozen after this)
- **Reminder rescheduling:** reconciliation now decides from the *current* registration — not this member's / no longer registered → cancel; current date already passed → cancel; current future date differs from the stored one → reschedule, **even when the old stored date has passed** (regression test: Monday passed, moved to Friday → old cancelled, Friday reminder scheduled, no permission prompt).
- **Recorder unmount during startup:** unmount now invalidates the generation; a microphone grant that arrives after unmount cancels its handle at once (tracks released), with no draft saved and nothing attached (tests: pending permission + late grant; unmount mid-recording).
- **Push images:** allow-list reduced to `TEMPLE` and `FORUM_REPLY`; `MENTION`, `ORDER`, `LOW_STOCK` excluded for this release (tests inspect the whole payload; the image appears only in `notification.imageUrl` for the two allowed types).
- **Feature development frozen.** Remaining work is verification and owner decisions (below).

### Verification freshness (be exact)
- After the final corrections: frontend **530/530**; backend notifications + GDPR **106/106**; both tsc clean; `git diff --check` clean.
- **Not re-run after the final corrections:** the full backend suite (last full run, before them: 1,460 passed / 0 failed / 77 skipped) and the website regression + Bearer probe (last: 16/16, 10/10). Re-run all three before any commit.
- Source review so far = automated checks + targeted reading, not a line-by-line review; the regex content scan is **not** a dedicated secret scanner. Both still owed before a commit.

### Release-review privacy items (push images — feature unused today, no callers supply `imageUrl`)
- **`FORUM_REPLY` images:** a reply isn't automatically public — some threads are personal or spiritually sensitive. Before enabling, make image eligibility depend on the thread's actual visibility (and sacred/private categories), not the notification type alone.
- **Image hosts:** `https:` protects transport but doesn't prove a trusted source. Before enabling, restrict push images to approved Ìlú Àṣẹ storage/CDN domains.
- Until both are done, keep push images unused.

**Status:** feature implementation **frozen** · code-tested · iOS app builds · **not device-verified** · Android not built · push not operational · **not release-ready**.

### Outstanding — physical devices & owner (nothing further is buildable here)
1. Android Studio ≥ 2025.2.1 → first Android build + emulator (API 36, gesture + 3-button nav): back button, insets, photo picker, deep links, shortcuts, channels, reminders.
2. Unlocked Mac → iOS simulator interaction with the native shell (matrix checks 1–9).
3. Real iPhone → camera (incl. NF-03 crash-risk check), microphone (recorder still unconnected), background audio, permission prompts/denials, lock-screen reminder text.
4. VoiceOver and TalkBack passes.
5. Firebase project + Apple organisation membership + APNs key → real push delivery (iOS via the Firebase plugin, still to verify/install).
6. Review the draft `PrivacyInfo.xcprivacy` against App Store Connect answers; Play Data safety form.
7. Decisions: B-6 (image/audio storage), MD-03 (uploads migration), D6 (video), Yoruba heading typography.
8. Backend session-security fixes (RL-05) — gate for any store release.

### Exact verification status (no overstatement)
- **iOS:** native **build** verified; browser-engine behaviour verified in **WebKit** (not the Capacitor app); simulator interaction and real-device behaviour **outstanding**.
- **Android:** XML/config groundwork only — **no Android build or runtime verification**.
- **Push delivery:** **not working yet** (no Firebase project / APNs; iOS Firebase plugin not installed).
- **Widgets & Live Activities:** **not implemented.**
- **Offline cache:** automated tests pass; offline behaviour on a device **not verified**.
- **Privacy manifest:** included in the iOS build; **draft — owner review required**.
- **Accessibility:** a limited DOM audit in WebKit (names, targets, alt, headings) — **not** an accessibility certification; VoiceOver and TalkBack testing **outstanding**.
- **Serif/Yoruba tone-mark issue:** recorded as an owner typography decision (backlog); not changed site-wide.

### Git status (end of hardening pass)
Staged: only the 100% rename `frontend/src/lib/native.ts → frontend/src/lib/native/shell.ts`. Unstaged: 27 tracked files (+520/−106). Untracked: 31 files/folders. No `.env`, keys, keystores, Firebase config or build output in the tree. Nothing committed or pushed.

### Tests added
- `src/lib/native/native-capabilities.test.ts` (deep links incl. paused/foreign/cold start, permission mapping, .ics, widget safety, share fallback, unsupported stubs)
- `src/lib/firebase-messaging.test.ts` (no prompt at login, on-demand prompt, IOS platform, logout deregistration with captured token, tap → route)
- `src/shared/components/app-shell/app-shell.test.tsx` (tab config per role, ownership, tab memory, rendered shell: tabs/unread, tab restore + pop-to-root, Android back, visitor)
- `backend/src/notifications/push/push-notification.service.spec.ts`

## Known limitations / follow-ups

- Navigation review (pass 2): **every `/admin/*` screen now selects Queue** except the role's own dashboard (`/admin`, `/admin/dashboard` for Admin; `/admin/advisory-board` for Advisory). Tests cover Client/Practitioner/Vendor/Admin/Advisory/Visitor mappings, paused routes (never a tab), and a route test checks **every link in the hubs and Home (46) is a real route in `App.tsx`** and every tab root exists for every role. Role guards on linked routes checked (role-specific rows only render for that role).
- Push is **not operational**: Firebase/APNs not configured (`google-services.json` absent; iOS needs the Firebase iOS plugin). The groundwork (on-demand permission, ownership, deregistration, APNs guard) is unit-tested only.
- Shell visuals unverified on any device (simulator blocked by locked session; Android unavailable).
- Vendor product photos: blocked on B-6 (see table). Video, microphone and audio deliberately not started (image workflow first).
- Android verification still owed for: back-button rules, SystemBars insets (gesture + 3-button), photo picker, deep-link intent filter, haptics/keyboard/status bar/splash.
- Share uses `navigator.share` (not available in Android WebView → copies the link); `@capacitor/share` would fix that (official plugin; not yet installed).
- Pre-existing lint error unrelated to this work: `routes/page-wrappers.tsx` hard-coded `text-stone-500` (present in `HEAD`).
- Regression run note: one extra console error on "session survives reload" didn't reproduce on a dedicated rerun.
- Open, unchanged: five backend session-security findings (RL-05, release gate); production forum socket 400 (RT-01).

## Blocked — owner actions

1. Install **Android Studio ≥ 2025.2.1** (+ API 36 system image, an emulator).
2. Unlock the Mac (or be present) for simulator UI checks.
3. Real iPhone for NF-03 / camera.
4. Later: Apple organisation membership, Firebase project, APNs key (M3/M4).
