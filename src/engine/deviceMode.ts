import { useEffect, useState } from 'react';

export type EnginePlatformMode = 'pc' | 'mobile';

export function detectDevicePlatform(): EnginePlatformMode {
  if (typeof window === 'undefined') return 'pc';

  const nav = navigator as Navigator & {
    userAgentData?: { mobile?: boolean };
  };
  const uaMobileHint = nav.userAgentData?.mobile === true;
  const uaMobileRegex =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent || ''
    );
  const coarsePointer =
    window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasTouchPoints = (navigator.maxTouchPoints ?? 0) > 0;
  const smallViewport =
    window.innerWidth < 880 ||
    (window.innerHeight < 560 && (coarsePointer || hasTouchPoints));

  if (
    uaMobileHint ||
    uaMobileRegex ||
    (coarsePointer && window.innerWidth < 1100) ||
    smallViewport
  ) {
    return 'mobile';
  }
  return 'pc';
}

/**
 * Automatically locks the application to the detected hardware platform
 * ('pc' on desktop, 'mobile' on phones/tablets) with no manual switching.
 */
export function useLockedPlatformMode(): EnginePlatformMode {
  const [platformMode] = useState<EnginePlatformMode>(() => {
    try {
      localStorage.removeItem('pixel_engine_platform_pref_v1');
    } catch {
      // ignore storage errors
    }
    return detectDevicePlatform();
  });

  return platformMode;
}

/**
 * Automatically enters native fullscreen on both PC and Mobile without any manual toggle button.
 * Falls back cleanly on initial load and guarantees fullscreen activation on the first user gesture
 * when browser security policies require an interaction.
 */
export function useAutoFullscreen(): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const tryEnterFullscreen = () => {
      try {
        const doc = document as Document & {
          webkitFullscreenElement?: Element | null;
        };
        if (doc.fullscreenElement || doc.webkitFullscreenElement) return;

        const el = document.documentElement as HTMLElement & {
          webkitRequestFullscreen?: () => Promise<void> | void;
        };
        if (el.requestFullscreen) {
          const p = el.requestFullscreen();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {});
          }
        } else if (el.webkitRequestFullscreen) {
          const p = el.webkitRequestFullscreen();
          if (p && typeof (p as Promise<void>).catch === 'function') {
            (p as Promise<void>).catch(() => {});
          }
        }
      } catch {
        // Ignore browser iframe / gesture restrictions
      }
    };

    tryEnterFullscreen();

    const onUserGesture = () => {
      tryEnterFullscreen();
    };

    window.addEventListener('pointerdown', onUserGesture, {
      passive: true,
      capture: true,
    });
    window.addEventListener('keydown', onUserGesture, {
      passive: true,
      capture: true,
    });
    window.addEventListener('touchend', onUserGesture, {
      passive: true,
      capture: true,
    });

    return () => {
      window.removeEventListener('pointerdown', onUserGesture, {
        capture: true,
      });
      window.removeEventListener('keydown', onUserGesture, {
        capture: true,
      });
      window.removeEventListener('touchend', onUserGesture, {
        capture: true,
      });
    };
  }, []);
}

/**
 * Attempts to enter fullscreen and lock screen orientation to landscape on mobile browsers.
 */
export async function requestLandscapeOrientation(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
    };
    if (!doc.fullscreenElement && !doc.webkitFullscreenElement) {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (el.requestFullscreen) {
        await el.requestFullscreen().catch(() => {});
      } else if (el.webkitRequestFullscreen) {
        await Promise.resolve(el.webkitRequestFullscreen()).catch(() => {});
      }
    }
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orientation && typeof orientation.lock === 'function') {
      await orientation.lock('landscape');
      return true;
    }
  } catch {
    // Some browsers (e.g. iOS Safari or non-fullscreen iframe) disallow programmatic lock
  }
  return false;
}

/**
 * Tracks whether the viewport is portrait on mobile devices and attempts
 * to lock orientation to landscape automatically and on first user interaction.
 */
export function useMobileLandscapeLock(platformMode: EnginePlatformMode): boolean {
  const [isPortrait, setIsPortrait] = useState<boolean>(() => {
    if (typeof window === 'undefined' || platformMode !== 'mobile') return false;
    return window.innerHeight > window.innerWidth;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || platformMode !== 'mobile') {
      setIsPortrait(false);
      return;
    }

    const update = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    update();

    void requestLandscapeOrientation();

    const onGesture = () => {
      void requestLandscapeOrientation();
    };

    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    screen.orientation?.addEventListener?.('change', update);
    window.addEventListener('touchend', onGesture, { passive: true, once: true });
    window.addEventListener('pointerdown', onGesture, { passive: true, once: true });

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      screen.orientation?.removeEventListener?.('change', update);
      window.removeEventListener('touchend', onGesture);
      window.removeEventListener('pointerdown', onGesture);
    };
  }, [platformMode]);

  return isPortrait;
}

