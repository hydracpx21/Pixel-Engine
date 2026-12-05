import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pipette, RotateCcw, X } from 'lucide-react';

interface PixelColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  disabled?: boolean;
  label?: string;
  showHex?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const STUDIO_SWATCHES = [
  '#ffffff',
  '#d8dce3',
  '#9ca3af',
  '#4b5563',
  '#1f2937',
  '#0a0a0c',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#a855f7',
  '#ec4899',
  '#926239',
  '#b45309',
];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function normalizeHexColor(input: string, fallback = '#d8dce3'): string {
  const cleaned = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[0];
    const g = cleaned[1];
    const b = cleaned[2];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHexColor(hex);
  const num = parseInt(norm.slice(1), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (c: number) =>
    clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsv(
  r: number,
  g: number,
  b: number
): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}

function hsvToRgb(
  h: number,
  s: number,
  v: number
): { r: number; g: number; b: number } {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (hh < 60) {
    rn = c;
    gn = x;
  } else if (hh < 120) {
    rn = x;
    gn = c;
  } else if (hh < 180) {
    gn = c;
    bn = x;
  } else if (hh < 240) {
    gn = x;
    bn = c;
  } else if (hh < 300) {
    rn = x;
    bn = c;
  } else {
    rn = c;
    bn = x;
  }
  return {
    r: Math.round((rn + m) * 255),
    g: Math.round((gn + m) * 255),
    b: Math.round((bn + m) * 255),
  };
}

export const PixelColorPicker: React.FC<PixelColorPickerProps> = ({
  value,
  onChange,
  disabled = false,
  label = 'Seletor de Cor',
  showHex = false,
  size = 'sm',
  className = '',
}) => {
  const safeHex = useMemo(() => normalizeHexColor(value || '#d8dce3'), [value]);
  const [open, setOpen] = useState(false);
  const [initialHex, setInitialHex] = useState(safeHex);
  const [hsv, setHsv] = useState(() => {
    const rgb = hexToRgb(safeHex);
    return rgbToHsv(rgb.r, rgb.g, rgb.b);
  });
  const [hexDraft, setHexDraft] = useState(safeHex.toUpperCase());

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const svRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);

  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 40,
    left: 40,
  });

  // Sync external color prop changes cleanly (preserving hue when s=0 or v=0)
  useEffect(() => {
    setHexDraft(safeHex.toUpperCase());
    const rgb = hexToRgb(safeHex);
    const next = rgbToHsv(rgb.r, rgb.g, rgb.b);
    setHsv((prev) => ({
      h: next.s < 0.001 || next.v < 0.001 ? prev.h : next.h,
      s: next.s,
      v: next.v,
    }));
  }, [safeHex]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = 248;
    const popH = Math.min(312, window.innerHeight - 16);
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Prefer opening to the left if inside a right sidebar, or below if plenty of vertical space
    let left = rect.left;
    if (rect.left + popW > vw - 10) {
      left = rect.right - popW;
    }
    if (left < 10) {
      left = Math.max(8, Math.min(vw - popW - 8, rect.left - popW - 8));
    }

    let top = rect.bottom + 6;
    if (top + popH > vh - 8) {
      if (rect.top - popH - 6 >= 8) {
        top = rect.top - popH - 6;
      } else {
        // On compact landscape phones, place beside the trigger vertically centered
        top = clamp(rect.top - popH * 0.35, 8, Math.max(8, vh - popH - 8));
        if (rect.left - popW - 10 >= 8) {
          left = rect.left - popW - 10;
        } else if (rect.right + popW + 10 <= vw - 8) {
          left = rect.right + 10;
        }
      }
    }

    setCoords({
      top: clamp(top, 8, Math.max(8, vh - popH - 8)),
      left: clamp(left, 8, Math.max(8, vw - popW - 8)),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (triggerRef.current?.contains(t) || popoverRef.current?.contains(t)) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleResize = () => updatePosition();

    document.addEventListener('pointerdown', handleOutside, true);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleResize, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleResize, true);
    };
  }, [open, updatePosition]);

  const emitHsv = useCallback(
    (nextH: number, nextS: number, nextV: number) => {
      const h = ((nextH % 360) + 360) % 360;
      const s = clamp(nextS, 0, 1);
      const v = clamp(nextV, 0, 1);
      setHsv({ h, s, v });
      const { r, g, b } = hsvToRgb(h, s, v);
      const hex = rgbToHex(r, g, b);
      setHexDraft(hex.toUpperCase());
      onChange(hex);
    },
    [onChange]
  );

  const handleSvPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = svRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const s = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const v = clamp(1 - (clientY - rect.top) / Math.max(1, rect.height), 0, 1);
      emitHsv(hsv.h, s, v);
    },
    [emitHsv, hsv.h]
  );

  const handleHuePointer = useCallback(
    (clientX: number) => {
      const el = hueRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      emitHsv(ratio * 360, hsv.s, hsv.v);
    },
    [emitHsv, hsv.s, hsv.v]
  );

  const currentRgb = useMemo(
    () => hsvToRgb(hsv.h, hsv.s, hsv.v),
    [hsv.h, hsv.s, hsv.v]
  );
  const pureHueHex = useMemo(() => {
    const { r, g, b } = hsvToRgb(hsv.h, 1, 1);
    return rgbToHex(r, g, b);
  }, [hsv.h]);

  const swatchDim =
    size === 'xs'
      ? 'w-5 h-5'
      : size === 'md'
      ? 'w-8 h-7'
      : 'w-6 h-6';

  const supportsEyeDropper =
    typeof window !== 'undefined' && 'EyeDropper' in window;

  const handleEyeDropper = async () => {
    try {
      const Ctor = (
        window as unknown as {
          EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
        }
      ).EyeDropper;
      if (!Ctor) return;
      const res = await new Ctor().open();
      if (res?.sRGBHex) {
        const norm = normalizeHexColor(res.sRGBHex, safeHex);
        onChange(norm);
      }
    } catch {
      // user cancelled eyedropper
    }
  };

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (!open) setInitialHex(safeHex);
          setOpen((v) => !v);
        }}
        title={`${label}: ${safeHex.toUpperCase()}`}
        aria-label={label}
        aria-expanded={open}
        className={`${swatchDim} shrink-0 rounded-[4px] border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed relative overflow-hidden ${
          open
            ? 'border-white ring-1 ring-white/45'
            : 'border-white/25 hover:border-white/60'
        }`}
        style={{ backgroundColor: safeHex }}
      >
        <span className="sr-only">{safeHex}</span>
      </button>

      {showHex && (
        <input
          type="text"
          disabled={disabled}
          value={hexDraft}
          onChange={(e) => {
            const raw = e.target.value.toUpperCase();
            setHexDraft(raw);
            const cleaned = raw.trim().replace(/^#/, '');
            if (/^[0-9A-F]{6}$/.test(cleaned)) {
              onChange(`#${cleaned.toLowerCase()}`);
            }
          }}
          onBlur={() => {
            const norm = normalizeHexColor(hexDraft, safeHex);
            setHexDraft(norm.toUpperCase());
            if (norm !== safeHex) onChange(norm);
          }}
          spellCheck={false}
          className="w-[74px] h-6 px-1.5 rounded-[3px] bg-[#060609] border border-white/15 focus:border-white/50 focus:outline-none font-mono-tabular text-[10px] text-zinc-100 uppercase disabled:opacity-45"
        />
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={label}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: 248,
              maxHeight: 'calc(100dvh - 16px)',
            }}
            className="z-[9999] bg-[#0B0B10] border border-white/20 rounded-md shadow-2xl shadow-black/80 text-zinc-100 select-none overflow-y-auto flex flex-col"
          >
            {/* Studio Header */}
            <div className="h-7 px-2.5 bg-[#07070A] border-b border-white/10 flex items-center justify-between shrink-0">
              <span className="text-[11px] font-display font-semibold text-white truncate">
                {label}
              </span>
              <div className="flex items-center gap-1">
                {supportsEyeDropper && (
                  <button
                    type="button"
                    onClick={handleEyeDropper}
                    title="Conta-gotas"
                    className="w-5 h-5 rounded-[2px] text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                  >
                    <Pipette className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onChange(initialHex)}
                  title="Restaurar cor anterior"
                  className="w-5 h-5 rounded-[2px] text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  title="Fechar"
                  className="w-5 h-5 rounded-[2px] text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="p-2.5 flex flex-col gap-2.5">
              {/* 2D HSV Saturation/Value Square */}
              <div
                ref={svRef}
                onPointerDown={(e) => {
                  e.preventDefault();
                  (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                  handleSvPointer(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if ((e.buttons & 1) === 0 && e.pointerType === 'mouse') return;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    handleSvPointer(e.clientX, e.clientY);
                  }
                }}
                onPointerUp={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                style={{
                  backgroundColor: pureHueHex,
                  backgroundImage:
                    'linear-gradient(to top, #000000, rgba(0,0,0,0)), linear-gradient(to right, #ffffff, rgba(255,255,255,0))',
                  touchAction: 'none',
                }}
                className="relative w-full h-32 rounded-[4px] border border-white/20 cursor-crosshair overflow-hidden"
              >
                <div
                  style={{
                    left: `${hsv.s * 100}%`,
                    top: `${(1 - hsv.v) * 100}%`,
                    backgroundColor: safeHex,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.85)] pointer-events-none"
                />
              </div>

              {/* Hue Spectrum Bar + Before/After Preview */}
              <div className="flex items-center gap-2">
                <div className="w-9 h-5 rounded-[3px] border border-white/20 overflow-hidden flex shrink-0">
                  <button
                    type="button"
                    onClick={() => onChange(initialHex)}
                    title={`Anterior: ${initialHex.toUpperCase()}`}
                    style={{ backgroundColor: initialHex }}
                    className="w-1/2 h-full cursor-pointer"
                  />
                  <div
                    style={{ backgroundColor: safeHex }}
                    title={`Atual: ${safeHex.toUpperCase()}`}
                    className="w-1/2 h-full"
                  />
                </div>

                <div
                  ref={hueRef}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                    handleHuePointer(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if ((e.buttons & 1) === 0 && e.pointerType === 'mouse') return;
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      handleHuePointer(e.clientX);
                    }
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                  style={{
                    backgroundImage:
                      'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
                    touchAction: 'none',
                  }}
                  className="relative flex-1 h-4 rounded-[3px] border border-white/20 cursor-ew-resize"
                >
                  <div
                    style={{ left: `${(hsv.h / 360) * 100}%` }}
                    className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-5 rounded-[2px] bg-white border border-black/80 shadow pointer-events-none"
                  />
                </div>
              </div>

              {/* HEX + RGB Numeric Inputs */}
              <div className="grid grid-cols-12 gap-1.5 items-center">
                <div className="col-span-5 flex flex-col gap-0.5">
                  <span className="text-[9px] text-zinc-500 font-mono-tabular uppercase">
                    HEX
                  </span>
                  <input
                    type="text"
                    value={hexDraft}
                    spellCheck={false}
                    onChange={(e) => {
                      const raw = e.target.value.toUpperCase();
                      setHexDraft(raw);
                      const cleaned = raw.trim().replace(/^#/, '');
                      if (/^[0-9A-F]{6}$/.test(cleaned)) {
                        onChange(`#${cleaned.toLowerCase()}`);
                      }
                    }}
                    onBlur={() => {
                      const norm = normalizeHexColor(hexDraft, safeHex);
                      setHexDraft(norm.toUpperCase());
                      if (norm !== safeHex) onChange(norm);
                    }}
                    className="w-full h-6 px-1.5 rounded-[3px] bg-[#060609] border border-white/15 focus:border-white/50 focus:outline-none font-mono-tabular text-[10px] text-white uppercase"
                  />
                </div>
                {(
                  [
                    { key: 'r', label: 'R', val: currentRgb.r },
                    { key: 'g', label: 'G', val: currentRgb.g },
                    { key: 'b', label: 'B', val: currentRgb.b },
                  ] as const
                ).map((ch) => (
                  <div key={ch.key} className="col-span-2 flex flex-col gap-0.5">
                    <span className="text-[9px] text-zinc-500 font-mono-tabular text-center">
                      {ch.label}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={255}
                      value={ch.val}
                      onChange={(e) => {
                        const n = clamp(parseInt(e.target.value, 10) || 0, 0, 255);
                        const nextRgb = { ...currentRgb, [ch.key]: n };
                        const hex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
                        onChange(hex);
                      }}
                      className="w-full h-6 px-0.5 rounded-[3px] bg-[#060609] border border-white/15 focus:border-white/50 focus:outline-none font-mono-tabular text-[10px] text-zinc-100 text-center"
                    />
                  </div>
                ))}
                <div className="col-span-1 flex flex-col gap-0.5 items-center">
                  <span className="text-[9px] text-zinc-500 font-mono-tabular">
                    H
                  </span>
                  <span className="text-[9px] font-mono-tabular text-zinc-400 leading-6">
                    {Math.round(hsv.h)}°
                  </span>
                </div>
              </div>

              {/* Studio PBR Palette Swatches */}
              <div className="pt-1.5 border-t border-white/10">
                <div className="grid grid-cols-9 gap-1">
                  {STUDIO_SWATCHES.map((sw) => {
                    const isActive = sw.toLowerCase() === safeHex.toLowerCase();
                    return (
                      <button
                        key={sw}
                        type="button"
                        onClick={() => onChange(sw)}
                        title={sw.toUpperCase()}
                        style={{ backgroundColor: sw }}
                        className={`h-4 rounded-[2px] border cursor-pointer transition-transform hover:scale-110 ${
                          isActive
                            ? 'border-white ring-1 ring-white'
                            : 'border-white/20'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
