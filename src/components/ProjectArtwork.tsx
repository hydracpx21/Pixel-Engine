import React from 'react';
import { ProjectTemplateId } from '../types/engine';

export const PixelLogoMark: React.FC<{ className?: string }> = ({
  className = 'w-8 h-8',
}) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Geometric faceted P mark matching the reference silhouette */}
    <path
      d="M14 10H41L54 21L44 37H25L18 54H8L19 25H37L41 19H11L14 10Z"
      fill="currentColor"
    />
    <path d="M23 29H36L31 37H20L23 29Z" fill="currentColor" opacity="0.45" />
  </svg>
);

export const HeroCastleBackdrop: React.FC = () => (
  <svg
    viewBox="0 0 1200 320"
    preserveAspectRatio="xMidYMid slice"
    xmlns="http://www.w3.org/2000/svg"
    className="w-full h-full object-cover"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="skyGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#091020" />
        <stop offset="45%" stopColor="#1e407a" />
        <stop offset="80%" stopColor="#5b93d6" />
        <stop offset="100%" stopColor="#9ed0f5" />
      </linearGradient>
      <linearGradient id="cloudGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.88" />
        <stop offset="100%" stopColor="#94b8e6" stopOpacity="0.2" />
      </linearGradient>
      <linearGradient id="leftFade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#050507" stopOpacity="1" />
        <stop offset="32%" stopColor="#050507" stopOpacity="0.96" />
        <stop offset="56%" stopColor="#050507" stopOpacity="0.45" />
        <stop offset="100%" stopColor="#050507" stopOpacity="0.05" />
      </linearGradient>
    </defs>

    <rect width="1200" height="320" fill="url(#skyGrad)" />

    {/* Dramatic illuminated clouds */}
    <path
      d="M440 160 Q520 75 610 115 Q685 50 770 105 Q845 35 940 90 Q1030 60 1120 125 L1200 125 L1200 220 L440 220 Z"
      fill="url(#cloudGrad)"
    />
    <ellipse cx="960" cy="88" rx="160" ry="42" fill="#e0f2fe" opacity="0.45" />

    {/* Distant blue mountain range */}
    <path
      d="M360 320 L490 190 L570 225 L695 140 L800 195 L930 135 L1065 205 L1160 155 L1200 185 L1200 320 Z"
      fill="#1b3054"
    />

    {/* Midground Citadel & Spires */}
    <g fill="#2b4570">
      <rect x="765" y="110" width="22" height="120" />
      <polygon points="762,110 776,68 790,110" />
      <rect x="794" y="88" width="28" height="142" />
      <polygon points="790,88 808,34 826,88" fill="#3a598a" />
      <rect x="828" y="122" width="18" height="108" />
      <polygon points="825,122 837,82 849,122" />
      <rect x="740" y="150" width="125" height="75" fill="#22385c" />
      <polygon points="740,150 752,125 765,150" />
      <polygon points="848,150 858,120 868,150" />
    </g>
    {/* Lit castle highlight edges */}
    <g fill="#7bb0ea" opacity="0.55">
      <rect x="808" y="92" width="8" height="130" />
      <rect x="777" y="114" width="5" height="100" />
      <rect x="752" y="164" width="4" height="14" rx="2" fill="#fde68a" />
      <rect x="803" y="138" width="5" height="16" rx="2" fill="#fde68a" />
      <rect x="836" y="160" width="4" height="12" rx="2" fill="#fde68a" />
    </g>

    {/* Foreground Cliffs & Valley */}
    <path
      d="M320 320 L480 235 L650 250 L820 205 L970 235 L1100 185 L1200 220 L1200 320 Z"
      fill="#0d1e2b"
    />

    {/* Pine Trees Silhouette */}
    <g fill="#08171c">
      <polygon points="1095,320 1122,195 1149,320" />
      <polygon points="1135,320 1168,165 1200,320" />
      <polygon points="1055,320 1076,228 1098,320" />
      <polygon points="560,320 578,245 596,320" />
      <polygon points="592,320 612,232 632,320" />
      <polygon points="440,320 462,215 484,320" />
    </g>

    {/* Left-to-right obsidian fade for crisp typography contrast */}
    <rect width="1200" height="320" fill="url(#leftFade)" />
  </svg>
);

export const ProjectCardArtwork: React.FC<{
  template: ProjectTemplateId;
  seed?: number;
}> = ({ template }) => {
  if (template === 'game_2d') {
    // Night Cityscape Moonlit 2D Scene
    return (
      <svg
        viewBox="0 0 320 180"
        className="w-full h-full object-cover"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="nightSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#090d24" />
            <stop offset="65%" stopColor="#1d2c5e" />
            <stop offset="100%" stopColor="#3b4d8a" />
          </linearGradient>
          <radialGradient id="moonGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="55%" stopColor="#c7d2fe" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="320" height="180" fill="url(#nightSky)" />
        <circle cx="215" cy="52" r="46" fill="url(#moonGlow)" />
        <circle cx="215" cy="52" r="21" fill="#f8fafc" />
        {/* Stars */}
        <circle cx="42" cy="30" r="1" fill="#fff" opacity="0.8" />
        <circle cx="98" cy="22" r="1.2" fill="#fff" opacity="0.6" />
        <circle cx="148" cy="40" r="1" fill="#fff" opacity="0.7" />
        <circle cx="280" cy="26" r="1.1" fill="#fff" opacity="0.8" />
        {/* City skyline */}
        <g fill="#0b1026">
          <rect x="10" y="75" width="32" height="105" />
          <rect x="46" y="55" width="28" height="125" />
          <rect x="78" y="88" width="26" height="92" />
          <rect x="108" y="65" width="34" height="115" />
          <rect x="148" y="96" width="25" height="84" />
          <rect x="186" y="78" width="38" height="102" />
          <rect x="230" y="48" width="32" height="132" />
          <rect x="268" y="82" width="42" height="98" />
        </g>
        {/* Lit Windows */}
        <g fill="#93c5fd" opacity="0.65">
          <rect x="52" y="65" width="4" height="5" />
          <rect x="62" y="65" width="4" height="5" />
          <rect x="52" y="78" width="4" height="5" />
          <rect x="115" y="75" width="5" height="5" />
          <rect x="125" y="75" width="5" height="5" />
          <rect x="238" y="60" width="4" height="6" />
          <rect x="248" y="74" width="4" height="6" />
          <rect x="276" y="92" width="5" height="5" />
        </g>
        {/* Water reflection */}
        <rect x="0" y="148" width="320" height="32" fill="#060917" opacity="0.75" />
        <rect x="195" y="156" width="40" height="2" rx="1" fill="#c7d2fe" opacity="0.45" />
        <rect x="202" y="164" width="26" height="2" rx="1" fill="#c7d2fe" opacity="0.3" />
      </svg>
    );
  }

  if (template === 'physics_platformer') {
    // Floating Platformer Islands & Rings
    return (
      <svg
        viewBox="0 0 320 180"
        className="w-full h-full object-cover"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="platSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0c4a6e" />
            <stop offset="60%" stopColor="#0284c7" />
            <stop offset="100%" stopColor="#7dd3fc" />
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#platSky)" />
        {/* Clouds */}
        <g fill="#ffffff" opacity="0.85">
          <ellipse cx="62" cy="54" rx="28" ry="12" />
          <ellipse cx="82" cy="48" rx="20" ry="11" />
          <ellipse cx="268" cy="68" rx="34" ry="13" />
          <ellipse cx="250" cy="60" rx="22" ry="10" />
        </g>
        {/* Floating Island 1 */}
        <polygon points="36,118 112,118 96,154 52,154" fill="#78350f" />
        <rect x="32" y="108" width="84" height="14" rx="4" fill="#22c55e" />
        {/* Floating Island 2 */}
        <polygon points="154,132 276,132 254,174 176,174" fill="#78350f" />
        <rect x="148" y="120" width="134" height="16" rx="4" fill="#16a34a" />
        {/* Top Island */}
        <polygon points="108,58 172,58 160,82 120,82" fill="#78350f" />
        <rect x="104" y="50" width="72" height="11" rx="3" fill="#22c55e" />
        {/* Golden Collectible Rings */}
        <circle cx="140" cy="34" r="10" stroke="#fbbf24" strokeWidth="4" fill="none" />
        <circle cx="215" cy="96" r="12" stroke="#fbbf24" strokeWidth="4.5" fill="none" />
        <circle cx="72" cy="88" r="9" stroke="#fbbf24" strokeWidth="3.5" fill="none" />
      </svg>
    );
  }

  if (template === 'empty') {
    // Golden Sunset Outpost
    return (
      <svg
        viewBox="0 0 320 180"
        className="w-full h-full object-cover"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="sunsetSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1e1b4b" />
            <stop offset="50%" stopColor="#9a3412" />
            <stop offset="100%" stopColor="#fbbf24" />
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#sunsetSky)" />
        <circle cx="96" cy="112" r="24" fill="#fef08a" opacity="0.9" />
        <path d="M0 135 L95 118 L185 130 L270 112 L320 125 L320 180 L0 180 Z" fill="#1c1917" />
        {/* Outpost Tower */}
        <rect x="188" y="42" width="34" height="98" fill="#292524" />
        <rect x="174" y="92" width="64" height="48" fill="#1c1917" />
        <rect x="200" y="56" width="10" height="22" fill="#38bdf8" opacity="0.85" />
        {/* Pines */}
        <polygon points="24,180 42,108 60,180" fill="#09090b" />
        <polygon points="52,180 68,122 84,180" fill="#09090b" />
        <polygon points="264,180 282,115 300,180" fill="#09090b" />
      </svg>
    );
  }

  // Default: terrain_sandbox (Vibrant Alpine 3D Valley)
  return (
    <svg
      viewBox="0 0 320 180"
      className="w-full h-full object-cover"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="alpineSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1d4ed8" />
          <stop offset="65%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#dbeafe" />
        </linearGradient>
      </defs>
      <rect width="320" height="180" fill="url(#alpineSky)" />
      {/* Clouds */}
      <ellipse cx="80" cy="44" rx="45" ry="14" fill="#fff" opacity="0.7" />
      <ellipse cx="240" cy="36" rx="52" ry="15" fill="#fff" opacity="0.65" />
      {/* Distant Mountains */}
      <path d="M0 135 L65 82 L120 110 L185 68 L245 104 L320 75 L320 180 L0 180 Z" fill="#334155" />
      {/* Citadel Spire */}
      <rect x="176" y="46" width="16" height="42" fill="#475569" />
      <polygon points="174,46 184,22 194,46" fill="#64748b" />
      {/* Green Rolling Hills */}
      <path d="M0 142 Q90 112 180 136 T320 128 L320 180 L0 180 Z" fill="#15803d" />
      <path d="M0 156 Q120 135 230 155 T320 148 L320 180 L0 180 Z" fill="#166534" />
      {/* Foreground Pines */}
      <polygon points="18,180 38,100 58,180" fill="#064e3b" />
      <polygon points="258,180 282,92 306,180" fill="#064e3b" />
    </svg>
  );
};
