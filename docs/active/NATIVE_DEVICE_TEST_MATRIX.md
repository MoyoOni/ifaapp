# Native app — device test matrix (audit NF-08)

Use this for every native milestone. Record each run in `NATIVE_IMPLEMENTATION_PROGRESS.md` with the device, OS, build commit and result. **Never record a simulator run as a real-device run.**

## Targets

| Target | Minimum for sign-off | Notes |
|---|---|---|
| iOS Simulator | iPhone 17 / iOS 26.x, plus one small (iPhone SE-class) and one iPad | no camera, no real push |
| Real iPhone | required for camera (NF-03, M2), push (M3), widgets on device (M4) | free Personal Team signing is enough for local installs (7-day profiles, no push/App Groups) |
| Android emulator | Pixel-class, **API 36**, gesture nav **and** 3-button nav | needs Android Studio ≥ 2025.2.1 (bundled JDK) + an API 36 system image |
| Real Android phone | before any store release | |

## Every milestone

| # | Check | Pass when |
|---|---|---|
| 1 | Fresh install → sign in (simulator-address test account) → kill → relaunch | still signed in; tokens only in Keychain/Keystore (none in localStorage) |
| 2 | First launch and login | **no** OS permission prompt of any kind |
| 3 | Five tabs per role (Client, Babalawo, Vendor, Admin, visitor) | labels/positions per audit OD-1/OD-2; no paused feature reachable |
| 4 | Tab memory | open a thread in Community → switch tab → come back: same thread, same scroll; tap Community again → back to its root |
| 5 | Android back | pops inside the tab → tab root → Home → exits; closes an open sheet first |
| 6 | Deep link `iluase://forum/<threadId>` (cold and warm) | opens in Community; `iluase://messages/x` lands on Home |
| 7 | Safe areas | nothing under the notch/Dynamic Island/home indicator (iOS) or status/navigation bars (Android) |
| 8 | Keyboard | focused field stays visible; tab bar hidden behind keyboard doesn't cover inputs |
| 9 | Dark mode, largest text size, reduced motion | readable, no clipped labels, no view transitions with reduced motion |
| 10 | Website unchanged | 16-check Playwright regression 16/16 on the same commit |

## Capability checks (as each ships)

| Capability | Grant | Deny | Blocked (Settings) |
|---|---|---|---|
| Camera / photos | photo arrives, EXIF/GPS stripped | library picker offered | explanation + link to Settings |
| Notifications | primer → OS prompt → device registered (`DeviceToken` row, platform IOS/ANDROID) | app keeps working; in-app list still shows | explanation |
| Microphone (M2) | records, survives an incoming call | text alternative | explanation |

## Commands

```bash
# iOS (Node 22)
cd frontend && . ~/.nvm/nvm.sh && nvm use 22
VITE_API_URL=https://iluase.com/api npm run build && npx cap sync ios
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination 'id=<SIM_UDID>' build
xcrun simctl install booted <path>/App.app && xcrun simctl launch booted com.iluase.app
xcrun simctl openurl booted 'iluase://forum/<threadId>'   # shows "Open in Ìlú Àṣẹ?" — tap Open

# Android (after Android Studio is installed)
cd frontend && npx cap sync android && (cd android && ./gradlew assembleDebug)
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -a android.intent.action.VIEW -d 'iluase://forum/<threadId>' com.iluase.app
```

Note (Nov 24, 2026): with the Mac's session locked, the iOS Simulator can't create app windows (`scene-creation-failed` for every app, Safari included). Run visual checks with the Mac unlocked.
