# Pixel-Engine project memory

- Repo: `/workspace/Pixel-Engine` (GitHub `hydracpx21/Pixel-Engine`), branch `main`.
- Stack: React + Vite + Capacitor; PlayCanvas engine; Android app id `com.pixelengine.studio`.
- Android build (local):
  - SDK `/opt/android-sdk`; JDK 21 `/usr/lib/jvm/java-21-openjdk-amd64`.
  - Build web first: `bun run build` then `bunx cap sync android`.
  - `cd android && ANDROID_SDK_ROOT=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew assembleDebug -PappVersionCode=N -PappVersionName=X`
  - Output: `android/app/build/outputs/apk/debug/app-debug.apk` (debug-signed).
  - `aapt2` lives at `/opt/android-sdk/build-tools/37.0.0/aapt2`.
- Dev server: Vite on port 12000 (`bun run dev --port 12000`); static APK download can be served on 12001.
- GitHub push is blocked while `GITHUB_TOKEN` is invalid (401 Bad credentials); needs a fresh token.
- Branding is now **Pixel Studio Pictures** (app label, PM header, studio top bar, auth screen).
- Legal: `src/components/LegalModal.tsx` (Terms + Privacy, English default, Portuguese toggle);
  linked from About, mobile account tab and auth screen.
- The UI is still Portuguese-only. English as the original/default UI language is a pending,
  larger i18n refactor (no `t()` layer exists yet; strings are hardcoded in JSX).
