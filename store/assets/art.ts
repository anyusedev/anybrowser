export const AGENT_COLOR = '#ff5c26';
export const INK = '#12121a';
const MARK_PATH = 'M34 102 L64 26 L94 102 M45 76 H83';

export const markSvg = (options: { className?: string; color?: string } = {}) =>
  `<svg class="${options.className ?? 'mark'}" viewBox="22 14 84 100" aria-hidden="true"><path d="${MARK_PATH}" fill="none" stroke="${options.color ?? '#fff'}" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export const arrowSvg = (color: string) =>
  `<svg class="arrow" viewBox="0 0 28 32" width="28" height="32" aria-hidden="true"><path d="M3 2.5 L24.5 15.5 L14.6 18 L10 28 Z" fill="${color}" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/></svg>`;

const WALLS = ['#fff4e2', '#f6b7a0', '#f2c14e', '#a9cfd6', '#fff4e2', '#e98a6b', '#cfe0c3'];
const ROOF = '#c2492f';
const ROOF_SHADE = '#a83b25';

function house(x: number, base: number, width: number, height: number, wall: string) {
  const top = base - height;
  const columns = Math.max(2, Math.floor(width / 26));
  const rows = Math.max(1, Math.floor((height - 14) / 34));
  const gap = width / (columns + 1);
  const windows = Array.from({ length: rows * columns }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return `<rect x="${(x + gap * (column + 1) - 5).toFixed(1)}" y="${top + 14 + row * 34}" width="10" height="17" rx="1.5" fill="#2b4a66"/>`;
  });
  return `<rect x="${x}" y="${top}" width="${width}" height="${height}" fill="${wall}"/><path d="M${x - 5} ${top} L${x + width / 2} ${top - 22} L${x + width + 5} ${top} Z" fill="${ROOF}"/><path d="M${x + width / 2} ${top - 22} L${x + width + 5} ${top} L${x + width / 2} ${top} Z" fill="${ROOF_SHADE}"/>${windows.join('')}`;
}

function houses(base: number, offset: number, widths: number[], heights: number[]) {
  let x = offset;
  return widths
    .map((width, index) => {
      const drawn = house(x, base, width, heights[index % heights.length]!, WALLS[(index * 3 + widths.length) % WALLS.length]!);
      x += width;
      return drawn;
    })
    .join('');
}

export const lisbonArt = () => `<svg viewBox="0 0 960 440" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <rect width="960" height="440" fill="#ffd9a3"/>
  <rect width="960" height="150" fill="#ffc98a"/>
  <circle cx="470" cy="150" r="84" fill="#ff7a3d"/>
  <path d="M0 250 Q160 150 330 215 T660 190 T960 235 V440 H0 Z" fill="#e59a72"/>
  <path d="M130 196 v-46 h14 v10 h12 v-10 h14 v10 h12 v-10 h14 v10 h12 v-10 h14 v46 Z" fill="#c97a57"/>
  ${houses(318, -14, [74, 62, 86, 66, 78, 70, 88, 64, 80, 72, 84, 70, 90], [92, 118, 84, 126, 100, 78, 112])}
  ${houses(384, -40, [92, 80, 104, 84, 96, 88, 108, 82, 98, 90, 100], [78, 96, 66, 104, 74, 90])}
  <rect y="384" width="960" height="56" fill="#59506b"/>
  <rect y="384" width="960" height="7" fill="#7b7190"/>
  <rect y="414" width="960" height="3" fill="#8f86a3"/><rect y="427" width="960" height="3" fill="#8f86a3"/>
  <g transform="translate(372 304)">
    <path d="M108 -22 L92 -44 M108 -22 L124 -44" stroke="${INK}" stroke-width="3"/>
    <rect x="22" y="-24" width="172" height="12" rx="5" fill="#f4f1ea"/>
    <rect x="0" y="-14" width="216" height="118" rx="14" fill="#ffc21a"/>
    <rect x="0" y="52" width="216" height="9" fill="#fff"/>
    ${[16, 64, 112, 160].map((x) => `<rect x="${x}" y="4" width="40" height="38" rx="5" fill="#23405c"/><path d="M${x + 6} 36 L${x + 24} 8 h8 L${x + 14} 36 Z" fill="#4a6d8c"/>`).join('')}
    <text x="108" y="88" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="24" fill="${INK}">28</text>
    <circle cx="20" cy="82" r="8" fill="#fff6d6"/><circle cx="196" cy="82" r="8" fill="#ff7a3d"/>
    <rect x="26" y="102" width="164" height="12" fill="${INK}"/>
    <circle cx="58" cy="116" r="13" fill="${INK}"/><circle cx="158" cy="116" r="13" fill="${INK}"/>
    <circle cx="58" cy="116" r="5" fill="#8f86a3"/><circle cx="158" cy="116" r="5" fill="#8f86a3"/>
  </g>
</svg>`;

const PASTA = [0, 24, 48, 72, 96, 120, 144, 168].map(
  (turn) => `<ellipse rx="96" ry="38" fill="none" stroke="${turn % 48 ? '#f7c95c' : '#eeb23a'}" stroke-width="11" transform="rotate(${turn})"/>`,
);

const BASIL = [
  [-30, -34, 20],
  [22, -44, -40],
  [44, 18, 70],
  [-46, 24, -15],
].map(([x, y, turn]) => `<g transform="translate(${x} ${y}) rotate(${turn})"><path d="M-22 0 Q0 -20 22 0 Q0 20 -22 0 Z" fill="#2f8f4e"/><path d="M-16 0 H16" stroke="#1f6e39" stroke-width="2.5"/></g>`);

export const pastaArt = () => `<svg viewBox="0 0 960 440" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect width="960" height="440" fill="#c8321f"/>
  ${Array.from({ length: 12 }, (_, index) => `<rect x="${index * 80}" width="40" height="440" fill="#b62a18"/>`).join('')}
  <ellipse cx="488" cy="238" rx="186" ry="186" fill="#8f1e10"/>
  <circle cx="480" cy="220" r="186" fill="#fffaf0"/><circle cx="480" cy="220" r="140" fill="#f3e9d7"/>
  <g transform="translate(480 220)">${PASTA.join('')}
    <circle cx="-8" cy="-4" r="17" fill="#e5412b"/><circle cx="54" cy="-22" r="15" fill="#e5412b"/><circle cx="-62" cy="-14" r="15" fill="#e5412b"/><circle cx="8" cy="52" r="16" fill="#e5412b"/>
    ${BASIL.join('')}
  </g>
  <g fill="#fffaf0"><rect x="204" y="96" width="11" height="270" rx="5.5"/><path d="M186 50 h9 v56 h7 v-56 h15 v56 h7 v-56 h9 v66 q0 18 -18 20 h-11 q-18 -2 -18 -20 Z"/></g>
</svg>`;

export const chartArt = () => `<svg viewBox="0 0 960 440" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect width="960" height="440" fill="#e2f4f1"/>
  ${[120, 190, 150, 240, 210, 300].map((height, index) => `<rect x="${170 + index * 106}" y="${380 - height}" width="70" height="${height}" rx="8" fill="${index === 5 ? '#0f7c86' : '#8fd0cf'}"/>`).join('')}
  <rect x="130" y="380" width="700" height="4" fill="#0f7c86"/>
</svg>`;

const SHUTTERS = [130, 330, 530, 730].map(
  (x) => `<rect x="${x}" y="110" width="100" height="160" rx="50" fill="#2b4a66"/><rect x="${x}" y="190" width="100" height="80" fill="#2b4a66"/><rect x="${x - 34}" y="122" width="30" height="148" rx="4" fill="#1f8a70"/><rect x="${x + 104}" y="122" width="30" height="148" rx="4" fill="#1f8a70"/><path d="M${x + 50} 110 V270 M${x} 190 H${x + 100}" stroke="#fff4e2" stroke-width="5"/>`,
);

export const hotelArt = () => `<svg viewBox="0 0 960 440" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect width="960" height="440" fill="#f2a58a"/><rect width="960" height="62" fill="${ROOF}"/><rect y="62" width="960" height="12" fill="${ROOF_SHADE}"/>
  ${SHUTTERS.join('')}
  <rect y="330" width="960" height="110" fill="#fff4e2"/><rect y="330" width="960" height="10" fill="#e0cfb4"/>
  ${[140, 340, 540, 740].map((x) => `<rect x="${x - 20}" y="282" width="120" height="26" rx="5" fill="#a83b25"/>${[0, 24, 48, 72].map((shift, index) => `<circle cx="${x - 2 + shift}" cy="${274 - (index % 2) * 9}" r="14" fill="${index % 2 ? '#ffc21a' : '#2f8f4e'}"/>`).join('')}`).join('')}
</svg>`;

export const trayArt = () => `<svg viewBox="0 0 960 440" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect width="960" height="440" fill="#1f6e5a"/><rect x="246" y="62" width="468" height="330" rx="36" fill="#13483b"/>
  <rect x="246" y="48" width="468" height="330" rx="36" fill="#3a3744"/><rect x="270" y="72" width="420" height="282" rx="22" fill="#57536a"/>
  ${[[330, 130], [470, 110], [610, 140], [390, 230], [540, 225], [640, 290], [330, 305], [470, 320]].map(([x, y], index) => `<circle cx="${x}" cy="${y}" r="${34 + (index % 3) * 4}" fill="${['#ff8a3d', '#e5412b', '#ffc21a', '#7ccf6a'][index % 4]}"/><circle cx="${x}" cy="${y}" r="17" fill="#fff" opacity="0.28"/>`).join('')}
  ${[[400, 165, 30], [560, 170, -40], [425, 285, 70], [590, 335, 15], [350, 200, -60]].map(([x, y, turn]) => `<path transform="translate(${x} ${y}) rotate(${turn})" d="M-26 0 Q0 -22 26 0 Q0 22 -26 0 Z" fill="#7ccf6a"/>`).join('')}
</svg>`;

export const reportArt = () => `<svg viewBox="0 0 960 440" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect width="960" height="440" fill="#e2f4f1"/><circle cx="480" cy="220" r="140" fill="#8fd0cf"/>
  <path d="M480 220 V80 A140 140 0 0 1 601 290 Z" fill="#0f7c86"/><path d="M480 220 L601 290 A140 140 0 0 1 410 341 Z" fill="#f26b1d"/><circle cx="480" cy="220" r="66" fill="#e2f4f1"/>
</svg>`;

export const gardenArt = () => {
  const pots = [
    { x: 118, color: '#e2683c', leaf: '#2f9e63' },
    { x: 330, color: '#ffc21a', leaf: '#1c7a4c' },
    { x: 542, color: '#f29bb0', leaf: '#3fae6f' },
    { x: 754, color: '#5b6ee8', leaf: '#1c7a4c' },
  ];
  const leaves = (color: string, order: number) =>
    [-58, -28, 0, 28, 58].map((turn) => `<path transform="rotate(${turn})" d="M0 0 C-30 -52 -24 -${112 + (order % 2) * 26} 0 -${142 + (order % 2) * 26} C24 -${112 + (order % 2) * 26} 30 -52 0 0 Z" fill="${color}"/>`).join('');
  return `<svg viewBox="0 0 872 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <rect width="872" height="300" fill="#d3f0dc"/><circle cx="690" cy="76" r="42" fill="#ffd45c"/><rect y="270" width="872" height="30" fill="#8a5a3c"/>
  ${pots.map(({ x, color, leaf }, order) => `<g transform="translate(${x} 196)">${leaves(leaf, order)}<path d="M-52 -6 H52 L40 74 H-40 Z" fill="${color}"/><rect x="-58" y="-14" width="116" height="22" rx="6" fill="${color}"/><rect x="-58" y="2" width="116" height="6" fill="#14352a" opacity="0.14"/></g>`).join('')}
</svg>`;
};
