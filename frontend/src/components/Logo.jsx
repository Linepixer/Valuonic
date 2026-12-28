const BARS = [
  { x: 20, y: 20, height: 70, fill: '#e2e8f0' },
  { x: 46, y: 55, height: 60, fill: '#94a3b8' },
  { x: 72, y: 90, height: 50, fill: '#334155' },
  { x: 98, y: 50, height: 75, fill: '#059669' },
  { x: 124, y: 10, height: 100, fill: 'url(#logo-tallest-bar)' },
];

// Same drawing as public/logo.svg, inline because the parts of an <img> can't be animated.
// It plays its entry every time it is mounted: entering the app, the landing page or the login, not between tabs.
export default function Logo({ className = '', style }) {
  return (
    <svg className={`logo ${className}`.trim()} style={style} viewBox="115 45 630 145" role="img" aria-label="Valuonic">
      <defs>
        <linearGradient id="logo-tallest-bar" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#6ee7b7" />
        </linearGradient>
      </defs>
      <g transform="translate(95, 48)">
        {BARS.map((bar, index) => (
          <rect key={bar.x} className="logo-bar" style={{ '--bar': index }} width="16" rx="8" {...bar} />
        ))}
        <circle className="logo-dot" cx="132" cy="10" r="5" fill="#ffffff" />
        {/* The system font is what the image has always shown: an <img> can't use the page's web fonts. */}
        <text className="logo-name" x="185" y="96" fontFamily="system-ui, sans-serif" fontSize="80" fontWeight="800" fill="#ffffff" letterSpacing="-0.8">
          Valuonic<tspan fill="#10b981">.</tspan>
        </text>
        <path className="logo-spark" d="M132 -24 Q134 8 166 10 Q134 12 132 44 Q130 12 98 10 Q130 8 132 -24Z" fill="#ffffff" />
      </g>
    </svg>
  );
}
