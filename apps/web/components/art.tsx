/**
 * Original illustrations for Obol, drawn as inline SVG so they need no
 * network and scale cleanly. All are decorative; each takes a `title` for
 * screen readers.
 */
const INK = "#1b2a38";
const CARD = "#fffdf8";

/** An upright tile with a side and a top, in cabinet projection. */
function Slab({ x, y, tone, delay, children }: { x: number; y: number; tone: string; delay: number; children: React.ReactNode }) {
  const w = 86, h = 132, d = 22, k = 0.55;
  return (
    <g transform={`translate(${x} ${y})`}>
      {/* The animated group is separate: a CSS transform would replace the translate above. */}
      <g className="slab" style={{ animationDelay: `${delay}ms` }}>
      <polygon points={`${w},0 ${w + d},${-d * k} ${w + d},${h - d * k} ${w},${h}`} fill={tone} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <polygon points={`0,0 ${d},${-d * k} ${w + d},${-d * k} ${w},0`} fill="#e7e0d0" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <rect width={w} height={h} fill={CARD} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      {children}
      </g>
    </g>
  );
}

/** Landing artwork: five invoice tiles in a rising row, a coin hopping along them. */
export function TilesArt({ title }: { title: string }) {
  return (
    <svg className="art" viewBox="0 0 520 420" role="img" aria-label={title}>
      <ellipse cx="270" cy="372" rx="230" ry="26" fill="#1b2a38" opacity="0.08" />
      <Slab x={24} y={236} delay={80} tone="#2e6b4f">
        <rect x="16" y="18" width="54" height="8" rx="4" fill={INK} />
        <rect x="16" y="36" width="38" height="6" rx="3" fill="#b9b1a0" />
        <rect x="16" y="50" width="46" height="6" rx="3" fill="#b9b1a0" />
        <rect x="16" y="64" width="30" height="6" rx="3" fill="#b9b1a0" />
        <rect x="16" y="94" width="54" height="20" rx="4" fill="#e0a526" stroke={INK} strokeWidth="2" />
      </Slab>
      <Slab x={98} y={206} delay={200} tone="#e0a526">
        <g fill={INK}>
          <rect x="18" y="26" width="22" height="22" /><rect x="46" y="26" width="22" height="22" /><rect x="18" y="54" width="22" height="22" />
          <rect x="24" y="32" width="10" height="10" fill={CARD} /><rect x="52" y="32" width="10" height="10" fill={CARD} /><rect x="24" y="60" width="10" height="10" fill={CARD} />
          <rect x="46" y="54" width="9" height="9" /><rect x="59" y="67" width="9" height="9" /><rect x="46" y="67" width="9" height="9" opacity=".5" />
        </g>
        <rect x="18" y="94" width="50" height="6" rx="3" fill="#b9b1a0" />
      </Slab>
      <Slab x={172} y={176} delay={320} tone="#c2542d">
        <text x="43" y="62" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontWeight="500" fontSize="44" fill="#c2542d">W</text>
        <rect x="14" y="80" width="58" height="6" rx="3" fill={INK} /><rect x="14" y="92" width="58" height="6" rx="3" fill={INK} opacity=".55" />
        <rect x="14" y="104" width="34" height="6" rx="3" fill={INK} opacity=".3" />
      </Slab>
      <Slab x={246} y={146} delay={440} tone="#2f7f86">
        <path d="M22 74h42v34H22z" fill="#2f7f86" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
        <path d="M30 74V58a13 13 0 0 1 26 0v16" fill="none" stroke={INK} strokeWidth="2.5" />
        <circle cx="43" cy="90" r="5" fill={CARD} stroke={INK} strokeWidth="2" />
      </Slab>
      <Slab x={320} y={116} delay={560} tone="#2e6b4f">
        <circle cx="43" cy="62" r="26" fill="#2e6b4f" stroke={INK} strokeWidth="2" />
        <path d="M31 62l9 9 16-18" fill="none" stroke={CARD} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="20" y="102" width="46" height="6" rx="3" fill="#b9b1a0" />
      </Slab>
      <g className="coin">
        <ellipse cx="68" cy="208" rx="17" ry="17" fill="#e0a526" stroke={INK} strokeWidth="2" />
        <ellipse cx="68" cy="208" rx="9" ry="9" fill="none" stroke={INK} strokeWidth="2" />
      </g>
      <g className="bob">
        <path d="M430 70l14 26h-28z" fill="#c2542d" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="470" cy="150" r="9" fill="#e0a526" stroke={INK} strokeWidth="2" />
        <rect x="52" y="120" width="16" height="16" fill="#2f7f86" stroke={INK} strokeWidth="2" transform="rotate(14 60 128)" />
      </g>
    </svg>
  );
}

const QUADS = [
  { d: "M200 200V40A160 160 0 0 1 360 200Z", fill: "#e0a526" },
  { d: "M200 200H360A160 160 0 0 1 200 360Z", fill: "#c2542d" },
  { d: "M200 200V360A160 160 0 0 1 40 200Z", fill: "#2f7f86" },
  { d: "M200 200H40A160 160 0 0 1 200 40Z", fill: "#2e6b4f" },
];

/** "How it works" artwork: one table, four parts of a payment, seen from above.
 *  Clockwise from top left the colours match the numbered steps beside it. */
export function TableArt({ title }: { title: string }) {
  return (
    <svg className="art" viewBox="0 0 400 400" role="img" aria-label={title}>
      <circle cx="206" cy="210" r="164" fill="#1b2a38" opacity="0.1" />
      {QUADS.map((q) => (
        <path key={q.fill} className="wedge" d={q.d} fill={q.fill} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      ))}
      <g fill="none" stroke={CARD} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M112 96h34v44h-34zM120 110h18M120 122h12" />
        <path d="M262 100h12v12h-12zM286 100h12v12h-12zM262 124h12v12h-12zM288 126v10M298 124v2" stroke={INK} />
        <path d="M262 272a22 22 0 1 0 44 0a22 22 0 1 0-44 0M284 262v20M276 272h16" />
        <path d="M104 282l14 14 26-30" />
      </g>
      <g className="spin-in">
        <circle cx="200" cy="200" r="46" fill={CARD} stroke={INK} strokeWidth="2.5" />
        <text x="200" y="196" textAnchor="middle" fontFamily="IBM Plex Sans, sans-serif" fontWeight="700" fontSize="15" fill={INK}>No memo.</text>
        <text x="200" y="214" textAnchor="middle" fontFamily="IBM Plex Sans, sans-serif" fontSize="12" fill="#5d6873">Ever.</text>
      </g>
    </svg>
  );
}

/** Small signal mark used while a page waits for a payment. */
export function Signal() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2f7f86" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M8.5 16.5a5 5 0 0 1 7 0" />
      <path d="M5.5 13a9.5 9.5 0 0 1 13 0" />
      <path d="M2.5 9.5a14 14 0 0 1 19 0" />
      <circle cx="12" cy="20" r="1.5" fill="#2f7f86" stroke="none" />
    </svg>
  );
}

/** Empty-state mark: a tile waiting for its first invoice. */
export function EmptyArt() {
  return (
    <svg width="120" height="110" viewBox="0 0 130 120" aria-hidden="true" className="bob" style={{ margin: "0 auto", display: "block" }}>
      <ellipse cx="62" cy="108" rx="46" ry="7" fill="#1b2a38" opacity="0.08" />
      <polygon points="78,14 96,4 96,88 78,98" fill="#e0a526" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <polygon points="18,14 36,4 96,4 78,14" fill="#e7e0d0" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <rect x="18" y="14" width="60" height="84" fill={CARD} stroke={INK} strokeWidth="2" strokeDasharray="6 5" />
      <path d="M48 44v24M36 56h24" stroke={INK} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
