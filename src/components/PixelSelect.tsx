import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface PixelSelectOption {
  value: string;
  label: string;
  group?: string;
  disabled?: boolean;
}

interface PixelSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: PixelSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  menuMinWidth?: number;
  ariaLabel?: string;
}

export const PixelSelect: React.FC<PixelSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Selecionar...',
  disabled = false,
  className = '',
  menuMinWidth,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    openUp: boolean;
  }>({
    top: 0,
    left: 0,
    width: 180,
    maxHeight: 240,
    openUp: false,
  });

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value),
    [options, value]
  );

  const groupedSections = useMemo(() => {
    const sections: { group: string | null; items: PixelSelectOption[] }[] = [];
    for (const opt of options) {
      const grp = opt.group ?? null;
      const last = sections[sections.length - 1];
      if (last && last.group === grp) {
        last.items.push(opt);
      } else {
        sections.push({ group: grp, items: [opt] });
      }
    }
    return sections;
  }, [options]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUp = spaceBelow < 170 && spaceAbove > spaceBelow;
    const width = Math.max(rect.width, menuMinWidth || 0);
    const clampedLeft = Math.max(8, Math.min(rect.left, vw - width - 8));
    const maxHeight = Math.max(
      120,
      Math.min(280, openUp ? spaceAbove - 4 : spaceBelow - 4)
    );
    setCoords({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: clampedLeft,
      width,
      maxHeight,
      openUp,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: PointerEvent | MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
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

    const handleViewportChange = () => updatePosition();

    document.addEventListener('pointerdown', handleOutside, true);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open, menuMinWidth]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          if (disabled) return;
          setOpen((v) => !v);
        }}
        className={`flex items-center justify-between gap-2 text-left bg-[#060608] border border-white/15 rounded-[4px] px-2.5 h-8 text-xs text-white transition-colors hover:border-white/35 focus:outline-none focus:border-white disabled:opacity-45 cursor-pointer select-none ${className}`}
      >
        <span className="truncate">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform ${
            open ? 'rotate-180 text-white' : ''
          }`}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              transform: coords.openUp ? 'translateY(-100%)' : undefined,
            }}
            className="z-[9999] overflow-y-auto bg-[#09090D] border border-white/20 rounded-[4px] shadow-[0_14px_38px_rgba(0,0,0,0.85)] py-1 text-xs select-none"
          >
            {options.length === 0 ? (
              <div className="px-3 py-2 text-zinc-500 text-[11px]">
                Sem opções disponíveis
              </div>
            ) : (
              groupedSections.map((sec, secIdx) => (
                <div key={`${sec.group || 'ungrouped'}_${secIdx}`}>
                  {sec.group && (
                    <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-mono-tabular uppercase tracking-wider text-zinc-500 border-t first:border-t-0 border-white/8">
                      {sec.group}
                    </div>
                  )}
                  {sec.items.map((opt) => {
                    const isSelected = opt.value === value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onClick={() => {
                          if (opt.disabled) return;
                          onChange(opt.value);
                          setOpen(false);
                        }}
                        className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-40 ${
                          isSelected
                            ? 'bg-white text-[#070709] font-semibold'
                            : 'text-zinc-200 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>,
          document.body
        )}
    </>
  );
};
