/**
 * Login scene: one continuous picture across the whole screen. A big drone hovers over the
 * green paper-cut hills. The right side stays clear.
 */
const EDGE = 'M0 0H905C868 120 975 235 930 365S842 560 925 680 900 810 942 906H0Z';

const SHAPES = (
  <>
    <path d="M-330 0C-330-22-290-34-230-34H240C300-32 335-14 340 0 335 14 300 32 240 34H-230C-290 34-330 22-330 0Z" />
    <path d="M-70-28 80-345 135-338 120-28Z" />
    <path d="M-70 28 80 345 135 338 120 28Z" />
    <path d="M232-28 300-140 345-134 322-28Z" />
    <path d="M232 28 300 140 345 134 322 28Z" />
  </>
);

function Cloud({ x, y, s = 1, o = 0.2 }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      opacity={o}
      fill="#fff"
      d="M0 70c-24 0-40-16-40-36 0-22 18-36 40-34 4-28 30-46 58-38 14-26 56-30 74-4 30-12 62 8 60 38 24 2 38 20 34 40-3 18-18 34-40 34z"
    />
  );
}

export function PlaneScene({ className }) {
  return (
    <svg
      viewBox="0 0 1920 906"
      preserveAspectRatio="xMidYMid slice"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id="ps-edge">
          <path d={EDGE} />
        </clipPath>
        <linearGradient id="ps-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#256f4b" />
          <stop offset="1" stopColor="#1a5238" />
        </linearGradient>
        <linearGradient id="ps-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#bcd5c7" />
          <stop offset="0.28" stopColor="#ffffff" />
          <stop offset="0.72" stopColor="#ffffff" />
          <stop offset="1" stopColor="#b3cfbf" />
        </linearGradient>
        <linearGradient id="ps-wing" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.7" stopColor="#e9f3ed" />
          <stop offset="1" stopColor="#bcd6c8" />
        </linearGradient>
        <linearGradient id="ps-eng" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9dbcab" />
          <stop offset="0.35" stopColor="#ffffff" />
          <stop offset="1" stopColor="#9dbcab" />
        </linearGradient>
        <radialGradient id="ps-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="0.55" stopColor="#ffffff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <filter id="ps-blur" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
        <filter id="ps-smoke" x="-30%" y="-60%" width="160%" height="220%">
          <feGaussianBlur stdDeviation="26" />
        </filter>
        <filter id="ps-lift" x="-10%" y="-10%" width="120%" height="120%">
          <feDropShadow
            dx="0"
            dy="-8"
            stdDeviation="9"
            floodColor="#06180f"
            floodOpacity="0.35"
          />
        </filter>
        <linearGradient id="dr-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#dcebe2" />
          <stop offset="1" stopColor="#9dbcab" />
        </linearGradient>
        <linearGradient id="dr-arm" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#eef6f1" />
          <stop offset="1" stopColor="#8fb09f" />
        </linearGradient>
        <linearGradient id="dr-dark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2f4a3c" />
          <stop offset="1" stopColor="#0c1f16" />
        </linearGradient>
        <filter id="ps-rotor" x="-10%" y="-100%" width="120%" height="300%">
          <feGaussianBlur stdDeviation="2.5" />
        </filter>
        <path
          id="ps-cloud"
          d="M0 70c-24 0-40-16-40-36 0-22 18-36 40-34 4-28 30-46 58-38 14-26 56-30 74-4 30-12 62 8 60 38 24 2 38 20 34 40-3 18-18 34-40 34z"
        />
      </defs>

      {/* Soft shadow of the green edge on the page */}
      <path
        d={EDGE}
        transform="translate(16 0)"
        fill="#0f2a1f"
        opacity="0.28"
        filter="url(#ps-blur)"
      />

      <g clipPath="url(#ps-edge)">
        <rect width="1920" height="906" fill="url(#ps-sky)" />
        <g filter="url(#ps-lift)">
          <path
            d="M0 235C230 175 420 305 640 255S1000 115 1100 205V906H0Z"
            fill="#23694a"
          />
        </g>
        <g filter="url(#ps-lift)">
          <path
            d="M0 455C260 385 450 545 700 485S1000 365 1100 435V906H0Z"
            fill="#2c8157"
          />
        </g>
        <g filter="url(#ps-lift)">
          <path
            d="M0 690C240 630 460 760 720 700S1000 640 1100 690V906H0Z"
            fill="#389565"
          />
        </g>

        <Cloud x={560} y={40} s={1.15} o={0.17} />
        <Cloud x={30} y={430} s={0.9} o={0.15} />
        <Cloud x={50} y={740} s={1.3} o={0.3} />
        <Cloud x={560} y={770} s={1.2} o={0.28} />

        <g
          fill="none"
          stroke="#fff"
          strokeOpacity="0.8"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray="1 13"
        >
          <path d="M-20 360C140 360 250 290 390 270" />
          <path d="M-20 870C150 800 160 700 300 712S450 800 600 760 790 740 900 805" />
        </g>
      </g>

      {/* Ground shadow */}
      <ellipse
        cx="520"
        cy="770"
        rx="250"
        ry="26"
        fill="#04120a"
        opacity="0.35"
        filter="url(#ps-blur)"
      />

      {/* The drone: hovering, rotors blurred */}
      <g transform="translate(570 450)">
        <animateTransform
          attributeName="transform"
          type="translate"
          values="570 450;570 432;570 450"
          dur="4.5s"
          repeatCount="indefinite"
        />
        <g transform="scale(0.9)">
          {/* Landing legs */}
          <g fill="none" stroke="url(#dr-dark)" strokeWidth="9" strokeLinecap="round">
            <path d="M-70 95C-120 130-140 170-130 215" />
            <path d="M70 95C120 130 140 170 130 215" />
            <path d="M-130 215h-34M130 215h34" strokeWidth="11" />
          </g>

          {/* Rear arms and motors (smaller, higher) */}
          {[-1, 1].map((d) => (
            <g key={`r${d}`}>
              <path
                d={`M${d * 40} -10 L${d * 215} -92`}
                stroke="url(#dr-arm)"
                strokeWidth="26"
                strokeLinecap="round"
              />
              <rect
                x={d * 215 - 22}
                y="-132"
                width="44"
                height="52"
                rx="12"
                fill="url(#dr-dark)"
              />
              <ellipse
                cx={d * 215}
                cy="-136"
                rx="92"
                ry="12"
                fill="#fff"
                opacity="0.22"
                filter="url(#ps-rotor)"
              >
                <animate
                  attributeName="rx"
                  values="92;70;92"
                  dur="0.22s"
                  repeatCount="indefinite"
                />
              </ellipse>
              <path
                d={`M${d * 215 - 92} -136H${d * 215 + 92}`}
                stroke="#0e2a1f"
                strokeWidth="4"
                strokeLinecap="round"
                opacity="0.8"
              />
            </g>
          ))}

          {/* Body */}
          <path
            d="M-92 -6C-92-58-50-84 0-84S92-58 92-6C92 38 60 70 0 74-60 70-92 38-92-6Z"
            fill="url(#dr-body)"
          />
          <path
            d="M-60-52C-30-72 30-72 60-52"
            stroke="#fff"
            strokeOpacity="0.7"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M-70 4H70"
            stroke="#2f7a55"
            strokeWidth="5"
            strokeLinecap="round"
            opacity="0.9"
          />
          <circle cx="0" cy="-34" r="9" fill="#9be7bf" />
          <circle cx="0" cy="-34" r="4" fill="#fff" />
          <path
            d="M-58 30h24M34 30h24"
            stroke="#1f4a37"
            strokeWidth="5"
            strokeLinecap="round"
            opacity="0.7"
          />

          {/* Camera gimbal */}
          <rect x="-20" y="68" width="40" height="22" rx="8" fill="url(#dr-dark)" />
          <circle cx="0" cy="106" r="26" fill="url(#dr-dark)" />
          <circle cx="0" cy="106" r="15" fill="#06180f" />
          <circle cx="0" cy="106" r="8" fill="#3fbf87" />
          <circle cx="-3" cy="102" r="3" fill="#fff" />

          {/* Front arms and motors (larger, lower) */}
          {[-1, 1].map((d) => (
            <g key={`f${d}`}>
              <path
                d={`M${d * 70} 14 L${d * 262} 52`}
                stroke="url(#dr-arm)"
                strokeWidth="32"
                strokeLinecap="round"
              />
              <rect
                x={d * 262 - 28}
                y="-2"
                width="56"
                height="64"
                rx="14"
                fill="url(#dr-dark)"
              />
              <rect
                x={d * 262 - 28}
                y="-2"
                width="56"
                height="12"
                rx="6"
                fill="#3fbf87"
                opacity="0.8"
              />
              <ellipse
                cx={d * 262}
                cy="-8"
                rx="112"
                ry="15"
                fill="#fff"
                opacity="0.26"
                filter="url(#ps-rotor)"
              >
                <animate
                  attributeName="rx"
                  values="112;84;112"
                  dur="0.2s"
                  repeatCount="indefinite"
                />
              </ellipse>
              <path
                d={`M${d * 262 - 112} -8H${d * 262 + 112}`}
                stroke="#0e2a1f"
                strokeWidth="5"
                strokeLinecap="round"
                opacity="0.8"
              />
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
