/**
 * Login scene: one continuous picture across the whole screen. A big plane flies out of
 * green paper-cut hills; its tail reaches the wave edge. The right side stays clear.
 */
const EDGE =
  'M0 0H905C868 120 975 235 930 365S842 560 925 680 900 810 942 906H0Z';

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
          <feDropShadow dx="0" dy="-8" stdDeviation="9" floodColor="#06180f" floodOpacity="0.35" />
        </filter>
        <path
          id="ps-cloud"
          d="M0 70c-24 0-40-16-40-36 0-22 18-36 40-34 4-28 30-46 58-38 14-26 56-30 74-4 30-12 62 8 60 38 24 2 38 20 34 40-3 18-18 34-40 34z"
        />
      </defs>

      {/* Soft shadow of the green edge on the page */}
      <path d={EDGE} transform="translate(16 0)" fill="#0f2a1f" opacity="0.28" filter="url(#ps-blur)" />

      <g clipPath="url(#ps-edge)">
        <rect width="1920" height="906" fill="url(#ps-sky)" />
        <g filter="url(#ps-lift)">
          <path d="M0 235C230 175 420 305 640 255S1000 115 1100 205V906H0Z" fill="#23694a" />
        </g>
        <g filter="url(#ps-lift)">
          <path d="M0 455C260 385 450 545 700 485S1000 365 1100 435V906H0Z" fill="#2c8157" />
        </g>
        <g filter="url(#ps-lift)">
          <path d="M0 690C240 630 460 760 720 700S1000 640 1100 690V906H0Z" fill="#389565" />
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

      {/* Plane shadow, then the plane */}
      <g transform="translate(615 453) scale(1.1)">
        <g transform="translate(26 40)" fill="#04120a" opacity="0.32" filter="url(#ps-blur)">
          {SHAPES}
        </g>
      </g>
      <g transform="translate(615 453) scale(1.1)">
        <path d="M232-28 300-140 345-134 322-28Z" fill="url(#ps-wing)" />
        <path d="M232 28 300 140 345 134 322 28Z" fill="url(#ps-wing)" />
        <path d="M-70-28 80-345 135-338 120-28Z" fill="url(#ps-wing)" />
        <path d="M-70 28 80 345 135 338 120 28Z" fill="url(#ps-wing)" />
        <g fill="none" stroke="#9dbcab" strokeWidth="2.5" strokeLinejoin="round">
          <path d="M118-34 132-335M100-34 111-250" />
          <path d="M118 34 132 335M100 34 111 250" />
          <path d="M-40-30 95-330" />
          <path d="M-40 30 95 330" />
        </g>
        <g id="ps-eng">
          <rect x="-24" y="-150" width="92" height="40" rx="20" fill="url(#ps-eng)" />
          <ellipse cx="-22" cy="-130" rx="7" ry="19" fill="#5e8671" />
          <rect x="22" y="-244" width="84" height="36" rx="18" fill="url(#ps-eng)" />
          <ellipse cx="24" cy="-226" rx="6.5" ry="17" fill="#5e8671" />
        </g>
        <use href="#ps-eng" transform="scale(1 -1)" />
        <path
          d="M-330 0C-330-22-290-34-230-34H240C300-32 335-14 340 0 335 14 300 32 240 34H-230C-290 34-330 22-330 0Z"
          fill="url(#ps-body)"
        />
        <path d="M205-7H336L346 0 336 7H205Z" fill="#a9c8b7" />
        <path
          d="M-318-9C-306-15-284-17-262-18V18C-284 17-306 15-318 9-322 5-322-5-318-9Z"
          fill="#1f4a37"
        />
        <path d="M-300-8-270-12" stroke="#4f8a6d" strokeWidth="2.5" strokeLinecap="round" fill="none" />
        <g
          stroke="#1f4a37"
          strokeOpacity="0.7"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="0.1 11"
          fill="none"
        >
          <path d="M-230-23H200" />
          <path d="M-230 23H200" />
        </g>
      </g>
    </svg>
  );
}
