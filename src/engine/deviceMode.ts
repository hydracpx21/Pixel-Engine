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
