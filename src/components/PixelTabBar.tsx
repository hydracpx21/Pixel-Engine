import React from 'react';

export interface PixelTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  badge?: string | number;
  disabled?: boolean;
  title?: string;
}

interface PixelTabBarProps<T extends string = string> {
  items: readonly PixelTabItem<T>[];
  activeId: T | null;
  onSelect: (id: T) => void;
  variant?: 'top' | 'bottom' | 'dock' | 'compact';
  className?: string;
}

/**
 * Pixel Engine architectural tab rail:
 * Sharp 1px structural dividers, recessed obsidian track, 2px white edge indicator,
 * and geometric pixel marker — no browser curves, pills, or decorative glow.
 */
export function PixelTabBar<T extends string = string>({
  items,
  activeId,
  onSelect,
  variant = 'top',
  className = '',
}: PixelTabBarProps<T>) {
  const isBottom = variant === 'bottom';
  const isDock = variant === 'dock';
  const isCompact = variant === 'compact';

  const trackClass =
    variant === 'top'
      ? 'h-full flex items-stretch bg-[#050507] border-x border-white/10 divide-x divide-white/8'
      : isBottom
      ? 'h-full flex items-stretch bg-[#050507] border-r border-white/10 divide-x divide-white/8'
      : isDock
      ? 'flex items-stretch bg-[#060609] border border-white/12 divide-x divide-white/8 overflow-x-auto'
      : 'flex items-stretch bg-[#050507] border border-white/12 divide-x divide-white/8';

  return (
    <div role="tablist" className={`${trackClass} ${className}`}>
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeId === item.id;
        const edgeClass = active
          ? 'bg-[#131318] text-white'
          : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#0B0B0F]';

        const sizeClass = isDock
          ? 'h-7 px-2.5 text-[11px] gap-1.5'
          : isCompact
          ? 'h-8 px-2.5 text-[11px] gap-1.5'
          : isBottom
          ? 'h-full px-3 text-[11px] gap-1.5'
          : 'h-full px-3.5 text-xs gap-2';

        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            onClick={() => onSelect(item.id)}
            title={item.title || item.label}
            className={`relative flex items-center justify-center whitespace-nowrap shrink-0 transition-all duration-200 ease-out active:scale-[0.97] cursor-pointer disabled:opacity-35 select-none ${sizeClass} ${edgeClass} ${
              active ? 'font-semibold' : 'font-normal'
            }`}
          >
            {active && (
              <span
                aria-hidden="true"
                className={`px-tab-indicator absolute left-0 right-0 h-[2px] bg-white pointer-events-none ${
                  isBottom ? 'top-0' : 'bottom-0'
                }`}
              />
            )}
            {active && !isCompact && (
              <span
                aria-hidden="true"
                className="w-1 h-1 bg-white shrink-0 transition-transform duration-200 scale-100"
              />
            )}
            {Icon && (
              <Icon
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                  active ? 'scale-105 text-white' : 'scale-100'
                }`}
              />
            )}
            <span>{item.label}</span>
            {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
              <span className="text-[10px] font-mono-tabular text-zinc-300 opacity-80">
                [{item.badge}]
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
