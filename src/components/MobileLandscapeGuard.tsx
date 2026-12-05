import React, { useState } from 'react';
import { RotateCw, Smartphone } from 'lucide-react';
import { requestLandscapeOrientation } from '../engine/deviceMode';
import { PixelLogoMark } from './ProjectArtwork';

interface MobileLandscapeGuardProps {
  isPortrait: boolean;
  children: React.ReactNode;
}

/**
 * Forces landscape orientation on Mobile devices.
 * Attempts native Screen Orientation API lock (`landscape`) on demand and blocks
 * portrait usage with a clean rotation gate until the device is horizontal.
 */
export const MobileLandscapeGuard: React.FC<MobileLandscapeGuardProps> = ({
  isPortrait,
  children,
}) => {
  const [locking, setLocking] = useState(false);

  const handleLock = async () => {
    setLocking(true);
    try {
      await requestLandscapeOrientation();
    } finally {
      setLocking(false);
    }
  };

  return (
    <>
      {children}
      {isPortrait && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Modo Paisagem Obrigatório"
          className="fixed inset-0 z-[100] bg-[#050508] text-white flex flex-col items-center justify-center p-6 text-center select-none"
        >
          <div className="flex items-center gap-2 mb-8 opacity-90">
            <PixelLogoMark className="w-5 h-5 text-white" />
            <span className="font-display text-xs font-bold tracking-[0.18em]">
              PIXEL ENGINE
            </span>
          </div>

          <div className="relative w-20 h-20 rounded-2xl bg-[#0E0E14] border border-white/15 flex items-center justify-center mb-6">
            <Smartphone className="w-9 h-9 text-white -rotate-90 transition-transform duration-500" />
            <RotateCw className="w-4 h-4 text-zinc-300 absolute -top-1.5 -right-1.5 bg-[#050508] rounded-full p-0.5 border border-white/20" />
          </div>

          <h1 className="font-display text-lg font-semibold text-white mb-2 max-w-xs">
            Gire o dispositivo para o modo paisagem
          </h1>
          <p className="text-xs text-zinc-400 max-w-xs leading-relaxed mb-6">
            A versão Mobile da Pixel Engine opera exclusivamente na horizontal
            para exibir a viewport 2D/3D, Árvore de Cena, Inspetor e Depurador
            sem cortes.
          </p>

          <button
            type="button"
            disabled={locking}
            onClick={() => void handleLock()}
            className="h-10 px-5 rounded-[4px] bg-white text-[#070709] text-xs font-semibold hover:bg-zinc-200 inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <RotateCw className={`w-3.5 h-3.5 ${locking ? 'animate-spin' : ''}`} />
            {locking ? 'Rotacionando...' : 'Ativar Modo Paisagem'}
          </button>
        </div>
      )}
    </>
  );
};
