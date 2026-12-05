# Pixel-Engine project memory

- Repo: `/workspace/Pixel-Engine` (GitHub `hydracpx21/Pixel-Engine`), branch `main`.
- Stack: React + Vite + Capacitor; PlayCanvas engine; Android app id `com.pixelengine.studio`.
- Branding: **Pixel Engine** everywhere (app label, PM header, studio top bar, auth screen).
  Old "Pixel Studio Pictures" remains only in generated `android/app/build/` artifacts.
- UI language: **English only** (source strings are English; no i18n layer). Keep new strings English.
- Android build (local):
  - SDK `/opt/android-sdk`; JDK 21 `/usr/lib/jvm/java-21-openjdk-amd64`.
  - Build web first: `bun run build` then `bunx cap sync android`.
  - `cd android && ANDROID_SDK_ROOT=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew assembleDebug -PappVersionCode=N -PappVersionName=X`
  - Output: `android/app/build/outputs/apk/debug/app-debug.apk` (debug-signed).
  - `aapt2` lives at `/opt/android-sdk/build-tools/37.0.0/aapt2`.
- Dev server: Vite on port 12000 (`bun run dev --port 12000`); static APK download on 12001.
- GitHub push may fail with 401 if `GITHUB_TOKEN` is stale; retry with refreshed secret.
- Legal: `src/components/LegalModal.tsx` (Terms + Privacy, English), linked from About/mobile/auth.
- Game icon (`settings.gameIcon`, PNG data URL) must reach every export target; see
  `src/engine/nativeExporter.ts` and `2026-12-05.md` (Windows needs a real `.ico` in `app.rc`).
- Checks: `npx tsc --noEmit` and `npm run build` both clean (build ≈ 3 s, ~4.26 MB bundle).
