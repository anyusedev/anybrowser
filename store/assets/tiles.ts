import { join } from 'node:path';
import type { Browser } from 'playwright';
import { lisbonArt, markSvg } from './art.ts';
import { colorOf, displayStack, documentHtml, ICON_URI, PRODUCT_NAME, pointerHtml, TONES, type Size } from './frame.ts';
import { renderStill } from './render.ts';

export const SMALL_TILE: Size = { width: 440, height: 280 };
export const MARQUEE: Size = { width: 1400, height: 560 };
export const STORE_ICON: Size = { width: 128, height: 128 };
const STORE_ICON_ARTWORK = 96;
const GROUPS = [
  { color: 'blue', tabs: [74, 52, 64] },
  { color: 'purple', tabs: [56, 70] },
  { color: 'orange', tabs: [66, 48] },
];

const tileStyles = (size: Size) => `
  body.tile { width: ${size.width}px; height: ${size.height}px; background: ${TONES.indigo}; color: #fff; }
  .tile h1 { white-space: nowrap; letter-spacing: -0.035em; line-height: 1; }
  .lockup { position: absolute; }
  .lockup .mark { display: block; }
  .tile .window { position: absolute; margin: 0; }
  .tile .bar { height: 40px; }
  .tile .bar u { flex: 1; height: 22px; margin: 0 40px 0 12px; border-radius: 11px; background: #fff; }
  .tile .body { height: 100%; }
  .tile .tabs { width: 268px; gap: 14px; padding: 18px 16px; }
  .tile .group { border-radius: 14px; padding: 11px; display: flex; flex-direction: column; gap: 8px; }
  .tile .group b { width: 84px; height: 14px; border-radius: 7px; background: #fff; }
  .tile .group span { height: 30px; border-radius: 8px; background: rgba(255, 255, 255, 0.94); display: flex; align-items: center; gap: 10px; padding: 0 10px; }
  .tile .group i { width: 14px; height: 14px; border-radius: 4px; }
  .tile .group u { height: 8px; border-radius: 4px; background: #cfcbdc; }
  .tile .scenery { flex: 1; background: #fffdf9; }
  .tile .scenery svg { display: block; width: 100%; height: 350px; }
  .tile .pointer em { padding: 7px 9px; line-height: 0; border-radius: 5px 15px 15px 15px; }
  .tile .pointer em .mark { width: 20px; height: 24px; }
  body.icon-page { background: transparent; }
  .icon { width: ${STORE_ICON.width}px; height: ${STORE_ICON.height}px; display: flex; align-items: center; justify-content: center; background: transparent; }
  .icon img { width: ${STORE_ICON_ARTWORK}px; height: ${STORE_ICON_ARTWORK}px; }
  h1 { font-family: ${displayStack('en')}; }
`;

const tileDocument = (size: Size, content: string, bodyClass = 'tile') =>
  documentHtml({ languageTag: 'en', layout: { ...size, stageTop: 0 }, content, extraStyles: tileStyles(size) }).replace('<body>', `<body class="${bodyClass}">`);

const sketchedTabs = () =>
  GROUPS.map((group) => {
    const tabs = group.tabs.map((width) => `<span><i style="background: ${colorOf(group.color)}"></i><u style="width: ${width}%"></u></span>`).join('');
    return `<div class="group" style="background: ${colorOf(group.color)}"><b></b>${tabs}</div>`;
  }).join('');

const browserSketch = (style: string) =>
  `<section class="window" style="${style}"><div class="bar"><i></i><i></i><i></i><u></u></div><div class="body"><div class="tabs">${sketchedTabs()}</div><div class="scenery">${lisbonArt()}</div></div></section>`;

const agentPointer = (x: number, y: number, scale: number) => pointerHtml('agent', markSvg(), `transform: translate(${x}px, ${y}px) scale(${scale}); transform-origin: 0 0`);

const smallTile = () =>
  tileDocument(
    SMALL_TILE,
    `<div class="lockup" style="left: 28px; top: 26px"><h1 style="font-size: 58px">${PRODUCT_NAME}</h1></div>
     ${browserSketch('left: 28px; top: 108px; width: 760px; height: 420px; transform: scale(0.62); transform-origin: 0 0')}
     ${agentPointer(172, 176, 1.7)}`,
  );

const marquee = () =>
  tileDocument(
    MARQUEE,
    `<div class="lockup" style="left: 72px; top: 158px">${markSvg().replace('<svg ', '<svg style="width: 88px; height: 105px" ')}<h1 style="font-size: 104px; margin: 34px 0 0 -4px">${PRODUCT_NAME}</h1></div>
     ${browserSketch('left: 672px; top: 62px; width: 800px; height: 560px')}
     ${agentPointer(868, 318, 2.1)}`,
  );

const storeIcon = () => tileDocument(STORE_ICON, `<div class="icon"><img src="${ICON_URI}" alt="" /></div>`, 'icon-page');

export async function renderPromoImages(browser: Browser, directory: string) {
  const images = [
    { file: 'small-promo-tile-440x280.png', size: SMALL_TILE, html: smallTile() },
    { file: 'marquee-promo-tile-1400x560.png', size: MARQUEE, html: marquee() },
    { file: 'store-icon-128.png', size: STORE_ICON, html: storeIcon(), transparent: true },
  ];
  const written: Array<{ file: string; overflowing: string[] }> = [];
  for (const image of images) {
    const file = join(directory, image.file);
    const overflowing = await renderStill(browser, { html: image.html, size: image.size, languageTag: 'en', file, omitBackground: image.transparent });
    written.push({ file, overflowing });
  }
  return written;
}
