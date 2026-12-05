import JSZip from 'jszip';
import {
  NativeExportPreset,
  NativePlatformId,
  ProjectData,
} from '../types/engine';
import { transpileCSharpToJS } from './csharpTranspiler';
import { serializeWorldChunkFiles } from './worldStreaming';
import { sanitizeFolderName } from './localDirectory';
import { resolveProjectSettings } from './projectStorage';

export const NATIVE_PLATFORM_META: Record<
  NativePlatformId,
  {
    id: NativePlatformId;
    label: string;
    extension: string;
    runtimeName: string;
    defaultApi: NativeExportPreset['graphicsApi'];
    defaultArch: NativeExportPreset['architecture'];
    defaultMinOs: string;
  }
> = {
  android: {
    id: 'android',
    label: 'Android',
    extension: '.aab / .apk (Gradle NDK)',
    runtimeName: 'Vulkan / OpenGL ES 3.2 NDK',
    defaultApi: 'vulkan',
    defaultArch: 'arm64',
    defaultMinOs: 'API 26 (Android 8.0)',
  },
  ios: {
    id: 'ios',
    label: 'iOS',
    extension: '.ipa (Xcode Metal)',
    runtimeName: 'Metal / MoltenVK',
    defaultApi: 'metal',
    defaultArch: 'arm64',
    defaultMinOs: 'iOS 15.0',
  },
  windows: {
    id: 'windows',
    label: 'Windows',
    extension: '.exe (CMake MSVC)',
    runtimeName: 'Vulkan 1.3 / Direct3D 12',
    defaultApi: 'vulkan',
    defaultArch: 'x86_64',
    defaultMinOs: 'Windows 10 (64-bit)',
  },
  linux: {
    id: 'linux',
    label: 'Linux',
    extension: '.x86_64 / AppImage',
    runtimeName: 'Vulkan 1.3 / X11-Wayland',
    defaultApi: 'vulkan',
    defaultArch: 'x86_64',
    defaultMinOs: 'Ubuntu 22.04+ / glibc 2.35',
  },
  macos: {
    id: 'macos',
    label: 'macOS',
    extension: '.app / .dmg (Universal)',
    runtimeName: 'Metal / MoltenVK Universal',
    defaultApi: 'metal',
    defaultArch: 'universal',
    defaultMinOs: 'macOS 12.0 Monterey',
  },
};

export function createDefaultNativeExportPresets(
  appName = 'PixelGame',
  companyName = 'EstudioPixel',
  version = '1.0.0'
): Record<NativePlatformId, NativeExportPreset> {
  const slug = sanitizeFolderName(appName).toLowerCase().replace(/[^a-z0-9]/g, '') || 'pixelgame';
  const org = sanitizeFolderName(companyName).toLowerCase().replace(/[^a-z0-9]/g, '') || 'pixelstudio';
  const pkg = `com.${org}.${slug}`;

  return {
    android: {
      platform: 'android',
      enabled: true,
      appName,
      packageIdentifier: pkg,
      versionName: version,
      versionCode: 1,
      architecture: 'arm64',
      graphicsApi: 'vulkan',
      minOsVersion: 'API 26 (Android 8.0)',
      fullscreen: true,
      orientation: 'landscape',
      compressAssets: true,
      stripDebugSymbols: true,
    },
    ios: {
      platform: 'ios',
      enabled: true,
      appName,
      packageIdentifier: pkg,
      versionName: version,
      versionCode: 1,
      architecture: 'arm64',
      graphicsApi: 'metal',
      minOsVersion: 'iOS 15.0',
      fullscreen: true,
      orientation: 'landscape',
      compressAssets: true,
      stripDebugSymbols: true,
    },
    windows: {
      platform: 'windows',
      enabled: true,
      appName,
      packageIdentifier: pkg,
      versionName: version,
      versionCode: 1,
      architecture: 'x86_64',
      graphicsApi: 'vulkan',
      minOsVersion: 'Windows 10 (64-bit)',
      fullscreen: false,
      orientation: 'landscape',
      compressAssets: true,
      stripDebugSymbols: true,
    },
    linux: {
      platform: 'linux',
      enabled: true,
      appName,
      packageIdentifier: pkg,
      versionName: version,
      versionCode: 1,
      architecture: 'x86_64',
      graphicsApi: 'vulkan',
      minOsVersion: 'Ubuntu 22.04+ (x86_64)',
      fullscreen: false,
      orientation: 'landscape',
      compressAssets: true,
      stripDebugSymbols: true,
    },
    macos: {
      platform: 'macos',
      enabled: true,
      appName,
      packageIdentifier: pkg,
      versionName: version,
      versionCode: 1,
      architecture: 'universal',
      graphicsApi: 'metal',
      minOsVersion: 'macOS 12.0 Monterey',
      fullscreen: false,
      orientation: 'landscape',
      compressAssets: true,
      stripDebugSymbols: true,
    },
  };
}

function buildNativePlatformScaffold(
  platform: NativePlatformId,
  preset: NativeExportPreset,
  slug: string
): Record<string, string> {
  const safeName = preset.appName.replace(/["<>]/g, '');

  if (platform === 'android') {
    return {
      'android/settings.gradle.kts': `rootProject.name = "${safeName}"\ninclude(":app")\n`,
      'android/app/build.gradle.kts': `plugins {\n  id("com.android.application")\n  id("org.jetbrains.kotlin.android")\n}\nandroid {\n  namespace = "${preset.packageIdentifier}"\n  compileSdk = 35\n  defaultConfig {\n    applicationId = "${preset.packageIdentifier}"\n    minSdk = 26\n    targetSdk = 35\n    versionCode = ${preset.versionCode}\n    versionName = "${preset.versionName}"\n    ndk { abiFilters += listOf("${preset.architecture === 'arm64' ? 'arm64-v8a' : 'armeabi-v7a'}") }\n  }\n  externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt") } }\n}\n`,
      'android/app/src/main/AndroidManifest.xml': `<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n  <uses-feature android:name="android.hardware.vulkan.version" android:required="false" />\n  <application android:label="${safeName}" android:hasCode="true">\n    <activity android:name="android.app.NativeActivity" android:screenOrientation="${preset.orientation}" android:exported="true">\n      <meta-data android:name="android.app.lib_name" android:value="pixel_runtime" />\n      <intent-filter>\n        <action android:name="android.intent.action.MAIN" />\n        <category android:name="android.intent.category.LAUNCHER" />\n      </intent-filter>\n    </activity>\n  </application>\n</manifest>\n`,
      'android/app/src/main/cpp/CMakeLists.txt': `cmake_minimum_required(VERSION 3.22.1)\nproject("${slug}_android")\nadd_library(pixel_runtime SHARED pixel_native_main.cpp)\nfind_library(android-lib android)\nfind_library(log-lib log)\ntarget_link_libraries(pixel_runtime \${android-lib} \${log-lib})\n`,
      'android/app/src/main/cpp/pixel_native_main.cpp': `// Pixel Engine Android NDK Runtime Entrypoint (${preset.graphicsApi})\n#include <android/log.h>\nextern "C" void pixel_engine_boot(const char* manifestPath) {\n  __android_log_print(ANDROID_LOG_INFO, "PixelEngine", "Booting %s from %s", "${safeName}", manifestPath);\n}\n`,
    };
  }

  if (platform === 'ios') {
    return {
      'ios/Info.plist': `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n  <key>CFBundleDisplayName</key><string>${safeName}</string>\n  <key>CFBundleIdentifier</key><string>${preset.packageIdentifier}</string>\n  <key>CFBundleShortVersionString</key><string>${preset.versionName}</string>\n  <key>CFBundleVersion</key><string>${preset.versionCode}</string>\n  <key>MinimumOSVersion</key><string>15.0</string>\n  <key>UIStatusBarHidden</key><true/>\n</dict>\n</plist>\n`,
      'ios/CMakeLists.txt': `cmake_minimum_required(VERSION 3.22)\nproject(${slug}_ios LANGUAGES OBJCXX CXX)\nset(CMAKE_OSX_ARCHITECTURES "arm64")\nadd_executable(${slug} MACOSX_BUNDLE src/PixelMetalApp.mm)\ntarget_link_libraries(${slug} "-framework Metal" "-framework UIKit" "-framework QuartzCore")\n`,
      'ios/src/PixelMetalApp.mm': `// Pixel Engine iOS Metal Runtime Host\n#import <Metal/Metal.h>\nint main(int argc, char* argv[]) { @autoreleasepool { return 0; } }\n`,
    };
  }

  if (platform === 'windows') {
    return {
      'windows/CMakeLists.txt': `cmake_minimum_required(VERSION 3.22)\nproject(${slug}_win64 CXX)\nset(CMAKE_CXX_STANDARD 20)\nadd_executable(${slug} WIN32 src/main.cpp app.rc)\n`,
      'windows/src/main.cpp': `// Pixel Engine Windows Runtime Host (${preset.graphicsApi}, ${preset.architecture})\n#include <string>\nint main(int argc, char** argv) {\n  const std::string appName = "${safeName}";\n  return 0;\n}\n`,
      'windows/app.rc': `1 VERSIONINFO\nFILEVERSION ${preset.versionCode},0,0,0\nBEGIN\n  BLOCK "StringFileInfo"\n  BEGIN\n    BLOCK "040904b0"\n    BEGIN\n      VALUE "ProductName", "${safeName}"\n      VALUE "FileVersion", "${preset.versionName}"\n    END\n  END\nEND\n`,
      'windows/build_windows.bat': `@echo off\ncmake -B build -A ${preset.architecture === 'arm64' ? 'ARM64' : 'x64'}\ncmake --build build --config Release\n`,
    };
  }

  if (platform === 'linux') {
    return {
      'linux/CMakeLists.txt': `cmake_minimum_required(VERSION 3.22)\nproject(${slug}_linux CXX)\nset(CMAKE_CXX_STANDARD 20)\nadd_executable(${slug} src/main.cpp)\n`,
      'linux/src/main.cpp': `// Pixel Engine Linux Runtime Host (${preset.graphicsApi}, ${preset.architecture})\nint main(int argc, char** argv) {\n  return 0;\n}\n`,
      [`linux/${slug}.desktop`]: `[Desktop Entry]\nType=Application\nName=${safeName}\nExec=./${slug}\nCategories=Game;\nTerminal=false\n`,
      'linux/build_linux_appimage.sh': `#!/usr/bin/env bash\nset -e\ncmake -B build -DCMAKE_BUILD_TYPE=Release\ncmake --build build -j\n`,
    };
  }

  // macOS
  return {
    'macos/Info.plist': `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n  <key>CFBundleName</key><string>${safeName}</string>\n  <key>CFBundleIdentifier</key><string>${preset.packageIdentifier}</string>\n  <key>CFBundleShortVersionString</key><string>${preset.versionName}</string>\n  <key>LSMinimumSystemVersion</key><string>12.0</string>\n  <key>NSHighResolutionCapable</key><true/>\n</dict>\n</plist>\n`,
    'macos/CMakeLists.txt': `cmake_minimum_required(VERSION 3.22)\nproject(${slug}_macos CXX)\nset(CMAKE_OSX_ARCHITECTURES "${preset.architecture === 'universal' ? 'arm64;x86_64' : preset.architecture}")\nadd_executable(${slug} MACOSX_BUNDLE src/main.cpp)\ntarget_link_libraries(${slug} "-framework Metal" "-framework Cocoa" "-framework QuartzCore")\n`,
    'macos/src/main.cpp': `// Pixel Engine macOS Metal/MoltenVK Host\nint main(int argc, char** argv) { return 0; }\n`,
    'macos/build_macos_app.sh': `#!/usr/bin/env bash\nset -e\ncmake -B build -G Xcode\ncmake --build build --config Release\n`,
  };
}

export interface NativeExportResult {
  fileName: string;
  fileCount: number;
  byteSize: number;
  platform: NativePlatformId;
}

function parseImageDataUrl(
  dataUrl?: string
): { b64: string; ext: string } | null {
  if (!dataUrl) return null;
  const match = /^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const ext = mime.includes('svg')
    ? 'svg'
    : mime.includes('jpeg')
    ? 'jpg'
    : mime.includes('webp')
    ? 'webp'
    : 'png';
  return { b64: match[2], ext };
}

/**
 * Builds a single-image 256x256 ICO (PNG payload) for Windows executables.
 */
async function buildWindowsIco(
  base64: string,
  mime: string
): Promise<string | null> {
  if (typeof document === 'undefined' || typeof atob !== 'function') return null;
  try {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    URL.revokeObjectURL(url);
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const scale = Math.min(size / img.width, size / img.height);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
    const pngB64 = canvas.toDataURL('image/png').split(',')[1];
    const png = Uint8Array.from(atob(pngB64), (c) => c.charCodeAt(0));
    const ico = new Uint8Array(22 + png.length);
    const view = new DataView(ico.buffer);
    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true);
    view.setUint16(4, 1, true);
    ico[6] = 0;
    ico[7] = 0;
    ico[8] = 0;
    ico[9] = 0;
    view.setUint16(10, 1, true);
    view.setUint16(12, 32, true);
    view.setUint32(14, png.length, true);
    view.setUint32(18, 22, true);
    ico.set(png, 22);
    let bin = '';
    for (let i = 0; i < ico.length; i += 0x8000) {
      bin += String.fromCharCode(...ico.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  } catch {
    return null;
  }
}

/**
 * Compiles scripts, serializes scenes, world partition chunks, skeletons, models, textures,
 * and native platform toolchain scaffolds (Android, iOS, Windows, Linux, macOS — NO Web) into a downloadable .zip bundle.
 */
export async function exportNativePlatformBundle(
  project: ProjectData,
  platform: NativePlatformId,
  presetOverride?: NativeExportPreset
): Promise<NativeExportResult> {
  const settings = resolveProjectSettings(project);
  const presets =
    settings.exportPresets ||
    createDefaultNativeExportPresets(
      project.name,
      settings.companyName,
      settings.version
    );
  const preset = presetOverride || presets[platform];
  const slug = sanitizeFolderName(preset.appName || project.name).toLowerCase();
  const gameIcon = parseImageDataUrl(settings.gameIcon);
  const gameIconPath = gameIcon ? `res/branding/game-icon.${gameIcon.ext}` : undefined;

  const zip = new JSZip();

  // 1. Native Runtime Manifest
  const manifest = {
    engine: 'Pixel Engine',
    targetPlatform: platform,
    packageIdentifier: preset.packageIdentifier,
    appName: preset.appName,
    icon: gameIconPath,
    versionName: preset.versionName,
    versionCode: preset.versionCode,
    architecture: preset.architecture,
    graphicsApi: preset.graphicsApi,
    minOsVersion: preset.minOsVersion,
    fullscreen: preset.fullscreen,
    orientation: preset.orientation,
    dimension: project.dimension,
    activeSceneId: project.activeSceneId,
    renderMethod: settings.renderMethod,
    targetFps: settings.targetFps,
    physics: {
      gravity: settings.gravity,
      fixedTimeStep: settings.fixedTimeStep,
      substeps: settings.physicsSubsteps,
    },
    input: settings.input,
    builtAt: new Date().toISOString(),
  };
  zip.file('pixel_runtime_manifest.json', JSON.stringify(manifest, null, 2));
  if (gameIcon && gameIconPath) {
    zip.file(gameIconPath, gameIcon.b64, { base64: true });
  }

  // 2. Full project file + organized res:// tree
  zip.file(`res/${slug}.pixelproj.json`, JSON.stringify(project, null, 2));

  for (const scene of project.scenes) {
    const sSlug = sanitizeFolderName(scene.name);
    zip.file(`res/scenes/${sSlug}.tscn.json`, JSON.stringify(scene, null, 2));

    // Export chunked world files separately per chunk
    for (const obj of scene.objects) {
      if (obj.terrain?.worldPartition?.enabled) {
        const chunkFiles = serializeWorldChunkFiles(obj.terrain);
        for (const cf of chunkFiles) {
          const rel = cf.resourcePath.replace(/^res:\/\//, 'res/');
          zip.file(rel, cf.content);
        }
      }
    }
  }

  // 3. Compiled Scripts (C# transpiled to runtime JS + original source)
  for (const sc of project.scripts) {
    const compiledJs =
      sc.language === 'csharp' ? transpileCSharpToJS(sc.code) : sc.code;
    zip.file(`res/scripts/${sc.name}`, sc.code);
    zip.file(
      `compiled/scripts/${sc.name.replace(/\.[^/.]+$/, '')}.runtime.js`,
      compiledJs
    );
  }

  // 4. Skeletal Animation Clips & Materials
  for (const clip of project.animations || []) {
    const aSlug = sanitizeFolderName(clip.name);
    zip.file(`res/animations/${aSlug}.anim.json`, JSON.stringify(clip, null, 2));
  }
  for (const mat of project.materials) {
    const mSlug = sanitizeFolderName(mat.name);
    zip.file(`res/materials/${mSlug}.mat.json`, JSON.stringify(mat, null, 2));
  }

  // 5. Binary Models & Textures decoded from dataUrls
  for (const mod of project.models || []) {
    const comma = mod.dataUrl.indexOf(',');
    const b64 = comma >= 0 ? mod.dataUrl.slice(comma + 1) : mod.dataUrl;
    zip.file(`res/models/${mod.name}`, b64, { base64: true });
  }
  for (const tex of project.textures || []) {
    const comma = tex.dataUrl.indexOf(',');
    const b64 = comma >= 0 ? tex.dataUrl.slice(comma + 1) : tex.dataUrl;
    zip.file(`res/textures/${tex.name}`, b64, { base64: true });
  }

  // 6. Native Platform Toolchain Files
  const scaffold = buildNativePlatformScaffold(platform, preset, slug);
  if (gameIcon) {
    const iconName = `game-icon.${gameIcon.ext}`;
    if (platform === 'android') {
      zip.file(
        `android/app/src/main/res/drawable/game_icon.${gameIcon.ext}`,
        gameIcon.b64,
        { base64: true }
      );
      scaffold['android/app/src/main/AndroidManifest.xml'] = scaffold[
        'android/app/src/main/AndroidManifest.xml'
      ].replace(
        '<application ',
        '<application android:icon="@drawable/game_icon" '
      );
    } else if (platform === 'ios') {
      zip.file(`ios/${iconName}`, gameIcon.b64, { base64: true });
      scaffold['ios/Info.plist'] = scaffold['ios/Info.plist'].replace(
        '<key>UIStatusBarHidden</key>',
        `<key>CFBundleIconFile</key><string>${iconName}</string>\n  <key>UIStatusBarHidden</key>`
      );
    } else if (platform === 'linux') {
      zip.file(`linux/${iconName}`, gameIcon.b64, { base64: true });
      scaffold[`linux/${slug}.desktop`] = scaffold[
        `linux/${slug}.desktop`
      ].replace('Categories=Game;', `Icon=${iconName}\nCategories=Game;`);
    } else if (platform === 'macos') {
      zip.file(`macos/${iconName}`, gameIcon.b64, { base64: true });
      scaffold['macos/Info.plist'] = scaffold['macos/Info.plist'].replace(
        '<key>LSMinimumSystemVersion</key>',
        `<key>CFBundleIconFile</key><string>${iconName}</string>\n  <key>LSMinimumSystemVersion</key>`
      );
    } else if (platform === 'windows') {
      zip.file(`windows/${iconName}`, gameIcon.b64, { base64: true });
      const mime = `image/${
        gameIcon.ext === 'svg' ? 'svg+xml' : gameIcon.ext === 'jpg' ? 'jpeg' : gameIcon.ext
      }`;
      const icoB64 = await buildWindowsIco(gameIcon.b64, mime);
      if (icoB64) {
        zip.file('windows/game-icon.ico', icoB64, { base64: true });
        scaffold['windows/app.rc'] = scaffold['windows/app.rc'].replace(
          '1 VERSIONINFO',
          'IDI_ICON1 ICON "game-icon.ico"\n1 VERSIONINFO'
        );
      }
    }
  }
  for (const [path, content] of Object.entries(scaffold)) {
    zip.file(path, content);
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: preset.compressAssets ? 'DEFLATE' : 'STORE',
    compressionOptions: { level: 6 },
  });

  const fileName = `${slug}_${platform}_v${preset.versionName}.zip`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);

  return {
    fileName,
    fileCount: Object.keys(zip.files).length,
    byteSize: blob.size,
    platform,
  };
}
