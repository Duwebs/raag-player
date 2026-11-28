import React, { useId } from 'react';

export interface RaagLogoProps {
  size?: number;
  animated?: boolean;
  withWordmark?: boolean;
  contained?: boolean;
  drawOnMount?: boolean;
  className?: string;
}

/**
 * Signature Raag Player emblem:
 * Faceted Royal Purple rounded play triangle (#6D28D9 -> #8B5CF6) with
 * crisp white symmetrical stag head & antlers framing 7 vertical soundwave bars.
 */
export const RAAG_PLAY_TRIANGLE_PATH =
  'M 18 22 Q 18 11 28 16.8 L 78 44.2 Q 88 50 78 55.8 L 28 83.2 Q 18 89 18 78 Z';

const LEFT_ANTLER_PATH =
  'M 45.8 48.2 C 39.8 44.2 31.2 39.2 25.0 29.8 C 23.6 27.6 23.2 24.8 24.4 22.0 C 24.8 21.1 25.8 21.3 25.7 22.4 C 25.4 25.2 26.8 28.0 29.2 31.0 C 29.1 28.1 29.6 25.4 30.8 23.1 C 31.3 22.3 32.2 22.6 31.9 23.6 C 31.4 26.2 31.5 29.4 33.2 32.6 C 34.1 29.7 35.5 27.2 37.4 25.5 C 38.0 25.0 38.7 25.6 38.3 26.5 C 37.2 28.8 36.8 32.0 38.2 35.6 C 39.5 33.9 40.9 32.6 42.3 32.0 C 43.0 31.8 43.4 32.5 42.9 33.2 C 41.8 34.8 41.8 37.6 43.6 41.2 L 47.4 47.0 Z';

const LEFT_EAR_OUTER = 'M 43.4 50.0 Q 37.0 47.5 32.4 48.5 Q 35.6 53.3 41.6 54.0 Z';
const LEFT_EAR_INNER = 'M 41.8 50.8 Q 37.6 49.1 34.7 49.7 Q 37.1 52.6 41.0 53.0 Z';

const WAVE_BARS: ReadonlyArray<{ x: number; y1: number; y2: number; delayMs: number }> = [
  { x: 35.7, y1: 24.5, y2: 30.5, delayMs: 0 },
  { x: 40.3, y1: 20.4, y2: 35.4, delayMs: 110 },
  { x: 44.9, y1: 16.0, y2: 39.8, delayMs: 220 },
  { x: 49.5, y1: 12.2, y2: 43.4, delayMs: 330 },
  { x: 54.1, y1: 18.8, y2: 36.6, delayMs: 220 },
  { x: 58.7, y1: 16.4, y2: 34.8, delayMs: 110 },
  { x: 63.3, y1: 22.6, y2: 32.2, delayMs: 0 },
];

export const RaagLogo: React.FC<RaagLogoProps> = ({
  size = 48,
  animated = false,
  withWordmark = false,
  contained = true,
  drawOnMount = false,
  className = '',
}) => {
  const baseId = useId().replace(/:/g, '');
  const clipId = `raag-clip-${baseId}`;
  const triGradId = `raag-tri-${baseId}`;
  const waveGradId = `raag-wave-${baseId}`;
  const radiusStyle = contained ? { borderRadius: Math.round(size * 0.24) } : undefined;

  return (
    <div className={`inline-flex flex-col items-center justify-center select-none ${className}`}>
      <div
        className={`relative flex items-center justify-center shrink-0 overflow-hidden ${
          contained
            ? 'bg-[#F8F7FC] border border-[#E5DFFB] shadow-[0_6px_20px_rgba(109,40,217,0.16)]'
            : ''
        }`}
        style={{
          width: size,
          height: size,
          ...radiusStyle,
        }}
      >
        <svg
          viewBox="0 0 100 100"
          width={size}
          height={size}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="Raag Player logo"
        >
          <defs>
            <clipPath id={clipId}>
              <path d={RAAG_PLAY_TRIANGLE_PATH} />
            </clipPath>
            <linearGradient id={triGradId} x1="18" y1="14" x2="84" y2="62" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#7C3AED" />
              <stop offset="52%" stopColor="#6D28D9" />
              <stop offset="100%" stopColor="#5B21B6" />
            </linearGradient>
            <linearGradient id={waveGradId} x1="49.5" y1="12" x2="49.5" y2="44" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#A78BFA" />
              <stop offset="48%" stopColor="#DDD6FE" />
              <stop offset="100%" stopColor="#FFFFFF" />
            </linearGradient>
          </defs>

          {/* Faceted Royal Purple Play Triangle */}
          <g clipPath={`url(#${clipId})`}>
            <rect x="0" y="0" width="100" height="100" fill={`url(#${triGradId})`} />
            {/* Upper-left highlight facet */}
            <polygon points="16,10 38,68 14,50" fill="#8B5CF6" opacity="0.55" />
            {/* Lower-left crisp lavender bevel facets */}
            <polygon points="15,28 40,92 14,94" fill="#C4B5FD" opacity="0.92" />
            <polygon points="16,44 31,90 16,90" fill="#DDD6FE" opacity="0.72" />
            {/* Diagonal right crystal shard */}
            <polygon points="48,74 86,44 88,68 38,90" fill="#8B5CF6" opacity="0.38" />
            <polygon points="36,88 55,66 72,62 42,92" fill="#A78BFA" opacity="0.48" />
          </g>

          {/* Soft tapered neck collar blending smoothly into lower edge */}
          <path
            d="M 45.2 61.5 L 53.8 61.5 C 55.2 65.5 57.5 69.5 60.2 73.8 Q 49.5 80 38.8 73.8 C 41.5 69.5 43.8 65.5 45.2 61.5 Z"
            fill="#DDD6FE"
            opacity="0.78"
            clipPath={`url(#${clipId})`}
          />

          {/* 7 Vertical Rounded Soundwave Bars framed by antlers */}
          <g>
            {WAVE_BARS.map((bar, idx) => (
              <line
                key={idx}
                x1={bar.x}
                y1={bar.y1}
                x2={bar.x}
                y2={bar.y2}
                stroke={`url(#${waveGradId})`}
                strokeWidth="3.0"
                strokeLinecap="round"
                style={{
                  transformOrigin: `${bar.x}px ${(bar.y1 + bar.y2) / 2}px`,
                  animationDelay: animated || drawOnMount ? `${bar.delayMs}ms` : undefined,
                }}
                className={
                  animated || drawOnMount
                    ? 'animate-[raag-bar-breathe_1.4s_ease-in-out_infinite]'
                    : undefined
                }
              />
            ))}
          </g>

          {/* Branching Symmetrical Antlers with crisp subtle violet edge contrast */}
          <path d={LEFT_ANTLER_PATH} fill="#FFFFFF" stroke="#7C3AED" strokeWidth="0.65" strokeLinejoin="round" />
          <g transform="translate(99 0) scale(-1 1)">
            <path d={LEFT_ANTLER_PATH} fill="#EDE9FE" stroke="#8B5CF6" strokeWidth="0.65" strokeLinejoin="round" />
          </g>

          {/* Stag Ears */}
          <path d={LEFT_EAR_OUTER} fill="#FFFFFF" stroke="#5B21B6" strokeWidth="0.9" strokeLinejoin="round" />
          <path d={LEFT_EAR_INNER} fill="#C4B5FD" />
          <g transform="translate(99 0) scale(-1 1)">
            <path d={LEFT_EAR_OUTER} fill="#FFFFFF" stroke="#5B21B6" strokeWidth="0.9" strokeLinejoin="round" />
            <path d={LEFT_EAR_INNER} fill="#C4B5FD" />
          </g>

          {/* Crisp White Stag Head Silhouette */}
          <path
            d="M 49.5 47.2 C 54.0 47.2 57.8 49.6 58.3 53.0 C 58.6 55.2 56.2 58.2 55.0 60.4 C 54.4 61.8 54.3 65.2 52.8 66.8 C 51.6 68.0 50.6 68.6 49.5 68.6 C 48.4 68.6 47.4 68.0 46.2 66.8 C 44.7 65.2 44.6 61.8 44.0 60.4 C 42.8 58.2 40.4 55.2 40.7 53.0 C 41.2 49.6 45.0 47.2 49.5 47.2 Z"
            fill="#FFFFFF"
            stroke="#5B21B6"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />

          {/* Cheek & Forehead Contour Details */}
          <path d="M 42.8 53.6 L 46.8 54.8 L 46.2 56.8 Z" fill="#C4B5FD" opacity="0.65" />
          <path d="M 56.2 53.6 L 52.2 54.8 L 52.8 56.8 Z" fill="#C4B5FD" opacity="0.65" />
          {/* Expressive Eyes */}
          <ellipse cx="44.8" cy="54.7" rx="1.6" ry="0.9" transform="rotate(14 44.8 54.7)" fill="#4C1D95" />
          <ellipse cx="54.2" cy="54.7" rx="1.6" ry="0.9" transform="rotate(-14 54.2 54.7)" fill="#4C1D95" />
          {/* Bridge & Muzzle */}
          <path d="M 47.2 61.8 Q 49.5 60.8 51.8 61.8 L 51.0 64.5 L 48.0 64.5 Z" fill="#EDE9FE" />
          {/* Nose & Chin */}
          <path
            d="M 47.3 63.4 Q 49.5 62.6 51.7 63.4 L 50.7 66.0 Q 49.5 66.7 48.3 66.0 Z"
            fill="#5B21B6"
          />
          <path d="M 47.9 67.2 Q 49.5 68.0 51.1 67.2" stroke="#5B21B6" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      </div>

      {withWordmark && (
        <span className="mt-3 text-[13px] font-bold tracking-[0.28em] text-[#2E1065] uppercase pl-[0.28em]">
          RAAG
        </span>
      )}
    </div>
  );
};
