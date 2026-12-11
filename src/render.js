// All drawing and DOM rendering. The map is canvas; the interface is DOM.
import {
  PROVINCES, PROVINCE_BY_ID, MAP_W, MAP_H, RIDGE, COASTLINE, RIVER,
} from '../data/provinces.js';
import { HOUSE_BY_ID, HOUSE_LIST, HOUSES } from '../data/houses.js';
import {
  SEASON_BLURB, TERRAIN, ECONOMY, LOYALTY, DIPLOMACY, GOODWILL, MODES,
} from '../data/balance.js';
import { tracePolygon, pointInPolygon, hash2 } from './map.js';
import {
  provinceOf, seasonOf, yearOf, totals, loyaltyFactors, loyaltyPreview,
  computeBattle, checkIrrigate, checkRecruit, checkMarch, maxAttackTroops,
  getRelation, isAllied, staticProvince, summary, recruitCost, marchFoodCost,
  goodwillGain, modeOf, seasonsLeft, playerPlace,
} from './state.js';

const SERIF = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,"Times New Roman",serif';
const SANS = 'ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';

export const view = {
  canvas: null, ctx: null, w: 0, h: 0, dpr: 1, scale: 1, ox: 0, oy: 0, staticCanvas: null,
};

const SEASON_TINT = {
  Spring: 'rgba(126,182,110,0.10)',
  Summer: 'rgba(255,218,120,0.10)',
  Autumn: 'rgba(220,146,54,0.15)',
  Winter: 'rgba(198,222,238,0.22)',
};
const SEASON_DOT = { Spring: '#6f9e63', Summer: '#d0a33a', Autumn: '#b9712a', Winter: '#8fa9bd' };
const TERRAIN_TINT = { plains: '#bac686', river: '#8fb7b5', hills: '#bda885', coast: '#a9c6c3', desert: '#dcc493' };
const TERRAIN_INK = { plains: '#5a6435', river: '#3f6b6d', hills: '#6a5734', coast: '#3d666b', desert: '#8a6a34' };

// ------------------------------------------------------------------ colour
const rgbCache = new Map();
function hexToRgb(hex) {
  if (rgbCache.has(hex)) return rgbCache.get(hex);
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, rgb);
  return rgb;
}
function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}
function provinceColour(owner, terrain) {
  const base = owner ? HOUSE_BY_ID[owner].color : '#b9a888';
  return mix(base, TERRAIN_TINT[terrain] || '#cbbd9d', 0.4);
}
function loyaltyColour(v) {
  if (v < LOYALTY.defectBelow) return '#a33b2a';
  if (v < 60) return '#b8862f';
  return '#3f6f45';
}
function fmt(n, dp = 1) {
  if (!Number.isFinite(n)) return '—';
  const r = Math.round(n * 10 ** dp) / 10 ** dp;
  return Number.isInteger(r) ? String(r) : r.toFixed(dp);
}
function commas(n) { return Number(n).toLocaleString('en-US'); }
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ------------------------------------------------------------------ glyphs
const GLYPHS = {
  bolt: '<path d="M23 3 L7 23 h10 l-3 14 L31 17 H20 Z"/>',
  ring: '<circle cx="20" cy="20" r="9.5" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="20" cy="20" r="2.8"/>',
  rhombus: '<path d="M20 3.5 L34 20 L20 36.5 L6 20 Z" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M20 11 L27.5 20 L20 29 L12.5 20 Z"/>',
  peak: '<path d="M4 33 L15 9 L22 23 L27 14 L36 33 Z" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M15 9 L19.5 21 L10.5 21 Z"/>',
  wave: '<path d="M5 13 q6 -6 12 0 t12 0" fill="none" stroke="currentColor" stroke-width="2.8"/><path d="M5 21 q6 -6 12 0 t12 0" fill="none" stroke="currentColor" stroke-width="2.8"/><path d="M5 29 q6 -6 12 0 t12 0" fill="none" stroke="currentColor" stroke-width="2.8"/>',
  gate: '<path d="M9 34 V17 a11 11 0 0 1 22 0 V34" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M15 34 V19 a5 5 0 0 1 10 0 v15" fill="none" stroke="currentColor" stroke-width="2.4"/>',
};
export function glyphSvg(glyph, size = 40, color = 'currentColor') {
  return `<svg viewBox="0 0 40 40" width="${size}" height="${size}" style="color:${color};display:block" fill="currentColor" aria-hidden="true">${GLYPHS[glyph] || GLYPHS.ring}</svg>`;
}
function bannerSvg(house, w = 30, h = 38) {
  return `<svg class="banner" viewBox="0 0 30 38" width="${w}" height="${h}" aria-hidden="true">
    <path d="M2.5 1.5h25v25.5l-12.5 9-12.5-9Z" fill="${house.color}" stroke="rgba(255,255,255,.3)" stroke-width="1"/>
    <g transform="translate(5 5) scale(0.5)" style="color:#fbf2dc">${GLYPHS[house.glyph] || GLYPHS.ring}</g>
  </svg>`;
}

function drawGlyph(ctx, glyph, x, y, size, color) {
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 40, size / 40);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (glyph === 'bolt') {
    ctx.moveTo(23, 3); ctx.lineTo(7, 23); ctx.lineTo(17, 23); ctx.lineTo(14, 37); ctx.lineTo(31, 17); ctx.lineTo(20, 17); ctx.closePath(); ctx.fill();
  } else if (glyph === 'ring') {
    ctx.arc(20, 20, 9.5, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(20, 20, 2.8, 0, Math.PI * 2); ctx.fill();
  } else if (glyph === 'rhombus') {
    ctx.moveTo(20, 3.5); ctx.lineTo(34, 20); ctx.lineTo(20, 36.5); ctx.lineTo(6, 20); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(20, 11); ctx.lineTo(27.5, 20); ctx.lineTo(20, 29); ctx.lineTo(12.5, 20); ctx.closePath(); ctx.fill();
  } else if (glyph === 'peak') {
    ctx.moveTo(4, 33); ctx.lineTo(15, 9); ctx.lineTo(22, 23); ctx.lineTo(27, 14); ctx.lineTo(36, 33); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(15, 9); ctx.lineTo(19.5, 21); ctx.lineTo(10.5, 21); ctx.closePath(); ctx.fill();
  } else if (glyph === 'wave') {
    for (let i = 0; i < 3; i++) {
      const yy = 13 + i * 8;
      ctx.beginPath(); ctx.moveTo(5, yy); ctx.quadraticCurveTo(11, yy - 6, 17, yy); ctx.quadraticCurveTo(23, yy + 6, 29, yy); ctx.stroke();
    }
  } else {
    ctx.moveTo(9, 34); ctx.lineTo(9, 17); ctx.arc(20, 17, 11, Math.PI, 0); ctx.lineTo(31, 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(15, 34); ctx.lineTo(15, 19); ctx.arc(20, 19, 5, Math.PI, 0); ctx.lineTo(25, 34); ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ canvas fit
export function mountRender() {
  view.canvas = document.getElementById('map');
  view.ctx = view.canvas.getContext('2d');
  const overlay = document.getElementById('map-overlay');
  overlay.innerHTML = '<div id="banner-slot"></div><div id="overlay-report"></div>';
  if (!document.getElementById('end-root')) {
    const end = document.createElement('div');
    end.id = 'end-root';
    document.getElementById('app').appendChild(end);
  }
  const stage = document.getElementById('stage');
  const ro = new ResizeObserver(() => resize());
  ro.observe(stage);
  resize();
  return view;
}

export function resize() {
  const canvas = view.canvas;
  if (!canvas) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  view.w = w; view.h = h; view.dpr = dpr;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const narrow = w <= 980;
  const padX = narrow ? 8 : 18;
  const padTop = narrow ? 10 : 22;
  const padBottom = narrow ? 10 : 22;
  const sheet = narrow && window.innerWidth <= 980 && !(window.innerHeight <= 500 && window.innerWidth >= 560);
  const usableH = h - (sheet ? 44 : 0);
  const availW = w - padX * 2;
  const availH = usableH - padTop - padBottom;
  const scale = Math.max(0.1, Math.min(availW / MAP_W, availH / MAP_H));
  view.scale = scale;
  // Held sideways, the map sits to the right so the guide and report have room beside it.
  const sideways = window.innerHeight <= 500 && window.innerWidth >= 560 && window.innerWidth <= 980;
  view.ox = sideways ? w - MAP_W * scale - 8 : (w - MAP_W * scale) / 2;
  view.oy = padTop + (availH - MAP_H * scale) / 2;
  buildStatic();
}

function buildStatic() {
  const { w, h, dpr, scale, ox, oy } = view;
  if (!w || !h) return;
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);

  // parchment field
  const bg = g.createRadialGradient(w * 0.44, h * 0.34, Math.min(w, h) * 0.1, w * 0.5, h * 0.55, Math.max(w, h) * 0.82);
  bg.addColorStop(0, '#f8efdb');
  bg.addColorStop(0.55, '#efe0bf');
  bg.addColorStop(1, '#dfc9a1');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  // paper grain and faint stains (deterministic)
  for (let i = 0; i < 3600; i++) {
    const x = hash2(i, 11) * w;
    const y = hash2(i, 23) * h;
    const a = 0.015 + hash2(i, 37) * 0.04;
    g.fillStyle = `rgba(116,86,44,${a})`;
    g.fillRect(x, y, 1, 1);
  }
  for (let i = 0; i < 7; i++) {
    const x = hash2(i, 51) * w;
    const y = hash2(i, 67) * h;
    const r = 60 + hash2(i, 79) * 150;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(150,112,58,0.055)');
    rg.addColorStop(1, 'rgba(150,112,58,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  // frame
  g.strokeStyle = 'rgba(120,90,48,.35)';
  g.lineWidth = 1;
  g.strokeRect(10.5, 10.5, w - 21, h - 21);
  g.strokeStyle = 'rgba(120,90,48,.16)';
  g.strokeRect(15.5, 15.5, w - 31, h - 31);

  g.save();
  g.translate(ox, oy);
  g.scale(scale, scale);

  drawSea(g);
  drawMountains(g);
  drawCompass(g);

  g.restore();
  view.staticCanvas = c;
}

function drawSea(g) {
  // sea polygon: left of the coastline
  g.beginPath();
  g.moveTo(-40, -40);
  g.lineTo(COASTLINE[0][0], COASTLINE[0][1]);
  for (let i = 1; i < COASTLINE.length; i++) g.lineTo(COASTLINE[i][0], COASTLINE[i][1]);
  g.lineTo(-40, MAP_H + 40);
  g.closePath();
  const grad = g.createLinearGradient(0, 0, 240, MAP_H);
  grad.addColorStop(0, '#8db8ba');
  grad.addColorStop(0.5, '#6ba0a6');
  grad.addColorStop(1, '#4f8590');
  g.fillStyle = grad;
  g.fill();

  // gentle sea texture
  g.save();
  g.clip();
  for (let i = 0; i < 90; i++) {
    const x = -10 + hash2(i, 5) * 190;
    const y = 40 + hash2(i, 9) * (MAP_H - 60);
    const len = 8 + hash2(i, 13) * 18;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + len * 0.5, y - 3.2, x + len, y);
    g.strokeStyle = `rgba(238,244,236,${0.10 + hash2(i, 17) * 0.12})`;
    g.lineWidth = 1.4;
    g.stroke();
  }
  g.restore();

  // shoreline
  g.beginPath();
  g.moveTo(COASTLINE[0][0], COASTLINE[0][1]);
  for (let i = 1; i < COASTLINE.length; i++) g.lineTo(COASTLINE[i][0], COASTLINE[i][1]);
  g.strokeStyle = 'rgba(244,233,208,0.85)';
  g.lineWidth = 7;
  g.lineJoin = 'round';
  g.stroke();
  g.strokeStyle = 'rgba(70,52,32,0.35)';
  g.lineWidth = 1.4;
  g.stroke();
}

function drawMountains(g) {
  // ridge interpolation helper
  const ridgeYAt = (x) => {
    for (let i = 0; i < RIDGE.length - 1; i++) {
      const a = RIDGE[i], b = RIDGE[i + 1];
      if (x >= a[0] && x <= b[0]) {
        const t = (x - a[0]) / (b[0] - a[0]);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return RIDGE[RIDGE.length - 1][1];
  };
  // three layers, back to front
  const layers = [
    { count: 15, spread: 96, hmin: 70, hmax: 132, colour: '#b9ab96', edge: 'rgba(84,66,44,.18)' },
    { count: 19, spread: 74, hmin: 48, hmax: 104, colour: '#a99a83', edge: 'rgba(84,66,44,.26)' },
    { count: 24, spread: 56, hmin: 26, hmax: 74, colour: '#94836c', edge: 'rgba(70,52,32,.4)' },
  ];
  g.save();
  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const x = 20 + (i + 0.5) * (880 / layer.count) + (hash2(i, 91) - 0.5) * 24;
      const baseY = ridgeYAt(x) + 8;
      const hh = layer.hmin + hash2(i, 97) * (layer.hmax - layer.hmin);
      const ww = layer.spread * (0.62 + hash2(i, 101) * 0.6);
      const peakX = x + (hash2(i, 103) - 0.5) * 12;
      const shade = hash2(i, 107);
      g.beginPath();
      g.moveTo(x - ww / 2, baseY);
      g.lineTo(peakX, baseY - hh);
      g.lineTo(x + ww / 2, baseY);
      g.closePath();
      g.fillStyle = layer.colour;
      g.fill();
      // sunlit face
      g.beginPath();
      g.moveTo(x - ww / 2, baseY);
      g.lineTo(peakX, baseY - hh);
      g.lineTo(peakX + ww * 0.1, baseY);
      g.closePath();
      g.fillStyle = `rgba(255,246,222,${0.10 + shade * 0.12})`;
      g.fill();
      // ridge edge
      g.beginPath();
      g.moveTo(peakX, baseY - hh);
      g.lineTo(x + ww / 2, baseY);
      g.strokeStyle = layer.edge;
      g.lineWidth = 1.1;
      g.stroke();
    }
  }
  // soft haze at the base of the range
  const haze = g.createLinearGradient(0, 120, 0, 210);
  haze.addColorStop(0, 'rgba(250,240,216,0)');
  haze.addColorStop(1, 'rgba(250,240,216,0.35)');
  g.fillStyle = haze;
  g.fillRect(0, 110, MAP_W, 110);
  g.restore();
}

function drawCompass(g) {
  const x = 62, y = 300, r = 34;
  g.save();
  g.translate(x, y);
  g.globalAlpha = 0.62;
  g.strokeStyle = '#2f463f';
  g.lineWidth = 1.1;
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(0, 0, r - 4.5, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#2f463f';
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate((i * Math.PI) / 2);
    g.beginPath(); g.moveTo(0, -r + 3); g.lineTo(4.5, -4); g.lineTo(0, -9); g.lineTo(-4.5, -4); g.closePath(); g.fill();
    g.restore();
  }
  g.beginPath(); g.arc(0, 0, 2.4, 0, Math.PI * 2); g.fill();
  g.font = `600 9px ${SERIF}`;
  g.textAlign = 'center';
  g.fillText('N', 0, -r - 7);
  g.restore();
}

// ------------------------------------------------------------------ screen/world
export function eventToWorld(clientX, clientY) {
  const rect = view.canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left - view.ox) / view.scale,
    y: (clientY - rect.top - view.oy) / view.scale,
  };
}

// ------------------------------------------------------------------ map draw
function textLabel(ctx, text, x, y, size, colour, opts = {}) {
  const { weight = 600, halo = 'rgba(249,240,220,0.92)', spacing = 0.08, font = SERIF, baseline = 'middle' } = opts;
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = baseline;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * spacing}px`;
  if (halo) {
    ctx.lineWidth = Math.max(2, size * 0.34);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = halo;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawTerrainMarks(ctx, p, index) {
  const cap = p.capital;
  const capi = { x: cap[0], y: cap[1] };
  const ink = TERRAIN_INK[p.terrain];
  ctx.save();
  tracePolygon(ctx, p.points);
  ctx.clip();
  ctx.strokeStyle = rgba(ink, 0.32);
  ctx.fillStyle = rgba(ink, 0.18);
  ctx.lineCap = 'round';
  const marks = 5;
  for (let i = 0; i < marks; i++) {
    const ang = index * 1.31 + i * 1.71;
    const rad = 46 + hash2(index, i) * 26;
    const x = capi.x + Math.cos(ang) * rad * 1.5;
    const y = capi.y + Math.sin(ang) * rad;
    if (!pointInPolygon(x, y, p.points)) continue;
    if (Math.abs(x - capi.x) < 55 && Math.abs(y - capi.y) < 46) continue;
    if (p.terrain === 'plains') {
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(x + k * 3.2, y + 4);
        ctx.quadraticCurveTo(x + k * 5.5, y - 3, x + k * 7, y - 6);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    } else if (p.terrain === 'hills') {
      ctx.beginPath();
      ctx.moveTo(x - 11, y + 3);
      ctx.quadraticCurveTo(x, y - 12, x + 11, y + 3);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 5, y + 5);
      ctx.quadraticCurveTo(x + 1, y - 4, x + 7, y + 5);
      ctx.strokeStyle = rgba(ink, 0.16);
      ctx.stroke();
      ctx.strokeStyle = rgba(ink, 0.32);
    } else if (p.terrain === 'coast' || p.terrain === 'river') {
      for (let k = 0; k < 2; k++) {
        ctx.beginPath();
        ctx.moveTo(x - 9, y + k * 5);
        ctx.quadraticCurveTo(x - 4, y - 3 + k * 5, x, y + k * 5);
        ctx.quadraticCurveTo(x + 4, y + 3 + k * 5, x + 9, y + k * 5);
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(x - 13, y + 3);
      ctx.quadraticCurveTo(x, y - 7, x + 13, y + 3);
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + 9, y - 7, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function smoothPath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const xc = (pts[i][0] + pts[i + 1][0]) / 2;
    const yc = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
}

function drawRiver(ctx) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  smoothPath(ctx, RIVER);
  ctx.strokeStyle = 'rgba(74,103,105,0.45)';
  ctx.lineWidth = 15;
  ctx.stroke();
  smoothPath(ctx, RIVER);
  ctx.strokeStyle = '#96c1c2';
  ctx.lineWidth = 10.5;
  ctx.stroke();
  smoothPath(ctx, RIVER);
  ctx.strokeStyle = 'rgba(238,250,248,0.65)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();
}

function drawShield(ctx, x, y, w, h, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h * 0.58);
  ctx.quadraticCurveTo(x + w, y + h, x + w / 2, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h * 0.58);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 0.8; ctx.stroke(); }
}

function drawLand(app, ts) {
  const ctx = view.ctx;
  const st = app.state;
  const scale = view.scale;
  const S = 1 / scale; // one screen pixel in world units
  const season = seasonOf(st);
  const pulse = 0.5 + 0.5 * Math.sin(ts / 520);

  // fills
  for (let i = 0; i < PROVINCES.length; i++) {
    const p = PROVINCES[i];
    const dyn = provinceOf(st, p.id);
    tracePolygon(ctx, p.points);
    ctx.fillStyle = provinceColour(dyn.owner, p.terrain);
    ctx.fill();
    // soft top light
    const box = p.points.reduce((a, q) => ({ x0: Math.min(a.x0, q[0]), x1: Math.max(a.x1, q[0]), y0: Math.min(a.y0, q[1]), y1: Math.max(a.y1, q[1]) }), { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 });
    const lg = ctx.createLinearGradient(0, box.y0, 0, box.y1);
    lg.addColorStop(0, 'rgba(255,250,236,0.20)');
    lg.addColorStop(0.55, 'rgba(255,250,236,0)');
    lg.addColorStop(1, 'rgba(60,42,22,0.10)');
    tracePolygon(ctx, p.points);
    ctx.fillStyle = lg;
    ctx.fill();
  }

  // terrain marks
  for (let i = 0; i < PROVINCES.length; i++) drawTerrainMarks(ctx, PROVINCES[i], i);

  // border wash
  for (const p of PROVINCES) {
    tracePolygon(ctx, p.points);
    ctx.strokeStyle = 'rgba(250,242,222,0.55)';
    ctx.lineWidth = Math.max(2, 5 * S);
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  // ink borders
  for (const p of PROVINCES) {
    const dyn = provinceOf(st, p.id);
    tracePolygon(ctx, p.points);
    ctx.strokeStyle = dyn.owner ? 'rgba(58,42,24,0.62)' : 'rgba(72,56,34,0.34)';
    ctx.lineWidth = Math.max(0.9, 1.4 * S);
    ctx.setLineDash(dyn.owner ? [] : [5 * S, 4 * S]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawRiver(ctx);

  // hover
  if (app.hover && app.hover !== app.selected) {
    const p = PROVINCES.find((x) => x.id === app.hover);
    if (p) {
      tracePolygon(ctx, p.points);
      ctx.strokeStyle = 'rgba(255,248,228,0.85)';
      ctx.lineWidth = Math.max(1.2, 2.2 * S);
      ctx.stroke();
    }
  }

  // valid march targets
  if (app.march && app.targets) {
    for (const id of app.targets) {
      const p = PROVINCES.find((x) => x.id === id);
      if (!p) continue;
      tracePolygon(ctx, p.points);
      ctx.fillStyle = `rgba(255,222,140,${0.14 + pulse * 0.14})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255,236,176,${0.6 + pulse * 0.35})`;
      ctx.lineWidth = Math.max(1.4, 2.6 * S);
      ctx.setLineDash([7 * S, 5 * S]);
      ctx.lineDashOffset = -ts / 90;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // selection
  if (app.selected) {
    const p = PROVINCES.find((x) => x.id === app.selected);
    if (p) {
      ctx.save();
      ctx.shadowColor = 'rgba(255,214,130,0.95)';
      ctx.shadowBlur = 20 * S;
      tracePolygon(ctx, p.points);
      ctx.strokeStyle = '#f5d489';
      ctx.lineWidth = Math.max(2.2, 3.6 * S);
      ctx.stroke();
      ctx.restore();
      tracePolygon(ctx, p.points);
      ctx.strokeStyle = `rgba(255,248,224,${0.5 + pulse * 0.4})`;
      ctx.lineWidth = Math.max(0.8, 1.2 * S);
      ctx.setLineDash([4 * S, 6 * S]);
      ctx.lineDashOffset = ts / 120;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // season light
  ctx.fillStyle = SEASON_TINT[season];
  ctx.fillRect(0, 0, MAP_W, MAP_H);

  // markers
  for (let i = 0; i < PROVINCES.length; i++) {
    drawProvinceBadge(ctx, app, PROVINCES[i], i, S);
  }
}

function drawProvinceBadge(ctx, app, p, index, S) {
  const st = app.state;
  const dyn = provinceOf(st, p.id);
  const owner = dyn.owner;
  const info = owner ? HOUSE_BY_ID[owner] : null;
  const cap = p.capital;
  const cx = cap[0];
  const cy = cap[1];
  const compact = view.w < 560;
  const tiny = view.scale < 0.37; // phone held sideways
  const nameSize = (tiny ? 8.5 : 11.5) * S;
  const markerR = 7.4 * S;
  const colour = info ? info.color : '#9c8b6d';
  const ink = info ? info.ink : '#5c4d38';

  // capital badge
  ctx.beginPath();
  ctx.ellipse(cx, cy + markerR * 0.95, markerR * 1.15, markerR * 0.42, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(50,34,16,.16)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, markerR, 0, Math.PI * 2);
  ctx.fillStyle = '#f9f0da';
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.6 * S;
  ctx.stroke();
  drawGlyph(ctx, info ? info.glyph : 'ring', cx, cy, markerR * 1.25, ink);

  // name
  textLabel(ctx, p.name.toUpperCase(), cx, cy - markerR - 12 * S, nameSize, '#3b2c1a', { spacing: tiny ? 0 : compact ? 0.06 : 0.11 });

  // loyalty gauge
  // Held land shows loyalty. Free land shows its goodwill toward the player.
  const loy = owner ? dyn.loyalty : (dyn.goodwill || 0);
  const loyColour = owner ? loyaltyColour(loy) : '#3f6f45';
  const ringX = cx - 23 * S;
  const ringY = cy + markerR + 13 * S;
  const rr = 6.2 * S;
  ctx.beginPath();
  ctx.arc(ringX, ringY, rr, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(60,44,24,.22)';
  ctx.lineWidth = 2.6 * S;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ringX, ringY, rr, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * loy) / 100);
  ctx.strokeStyle = loyColour;
  ctx.lineWidth = 2.6 * S;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ringX, ringY, 1.5 * S, 0, Math.PI * 2);
  ctx.fillStyle = loyColour;
  ctx.fill();

  // troop shield
  const label = String(dyn.troops);
  ctx.font = `700 ${10.5 * S}px ${SANS}`;
  const tw = ctx.measureText(label).width;
  const bw = Math.max(24 * S, tw + 12 * S);
  const bh = 15 * S;
  const bx = cx + 7 * S - bw / 2;
  const by = ringY - bh / 2;
  drawShield(ctx, bx, by, bw, bh, ink, 'rgba(255,248,230,.55)');
  ctx.fillStyle = '#f8eed6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${10.5 * S}px ${SANS}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.fillText(label, bx + bw / 2, by + bh * 0.44);

  // selection ring / target tick
  if (app.hover === p.id) {
    textLabel(ctx, p.name.toUpperCase(), cx, cy - markerR - 12 * S, nameSize, '#2a1e10', { spacing: 0.11 });
  }
}

// Short map effects: a march arrow and a glow on provinces that changed hands.
const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const effects = [];
export function addEffect(fx) {
  if (reduceMotion()) return;
  effects.push({ start: performance.now(), dur: 900, ...fx });
  if (effects.length > 24) effects.shift();
}
function drawEffects(ctx, ts, S) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const fx = effects[i];
    const t = (ts - fx.start) / fx.dur;
    if (t >= 1) { effects.splice(i, 1); continue; }
    if (t < 0) continue;
    if (fx.kind === 'march') {
      const a = PROVINCE_BY_ID[fx.from].capital; const b = PROVINCE_BY_ID[fx.to].capital;
      const u = 1 - (1 - t) * (1 - t);
      const x = a[0] + (b[0] - a[0]) * u; const y = a[1] + (b[1] - a[1]) * u;
      ctx.save();
      ctx.globalAlpha = 1 - t * 0.6;
      ctx.strokeStyle = fx.color; ctx.lineWidth = 5 * S; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(x, y); ctx.stroke();
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      ctx.translate(x, y); ctx.rotate(ang);
      ctx.fillStyle = fx.color; ctx.beginPath(); ctx.moveTo(12 * S, 0); ctx.lineTo(-6 * S, -8 * S); ctx.lineTo(-6 * S, 8 * S); ctx.closePath(); ctx.fill();
      ctx.restore();
    } else {
      const p = PROVINCE_BY_ID[fx.id];
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.75;
      tracePolygon(ctx, p.points);
      ctx.fillStyle = fx.color; ctx.fill();
      if (fx.text) {
        ctx.globalAlpha = 1 - t;
        textLabel(ctx, fx.text, p.capital[0], p.capital[1] - (34 + t * 24) * S, 15 * S, '#2a1e10', {});
      }
      ctx.restore();
    }
  }
}

function drawHoverCard(app) {
  const { ctx, w, h } = view;
  if (!app.hover || !app.hoverAt || app.modal || app.march) return;
  const st = app.state;
  const p = provinceOf(st, app.hover);
  const owner = p.owner ? HOUSE_BY_ID[p.owner] : null;
  const lines = [
    PROVINCE_BY_ID[p.id].name,
    owner ? owner.name : 'Free province',
    `${p.troops} soldiers · ${owner ? `loyalty ${Math.round(p.loyalty)}` : `goodwill ${Math.round(p.goodwill || 0)}`}`,
  ];
  ctx.save();
  ctx.font = `600 13px ${SANS}`;
  const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 24;
  const bh = 64;
  const x = Math.min(w - bw - 6, Math.max(6, app.hoverAt.x + 14));
  const y = Math.min(h - bh - 6, Math.max(6, app.hoverAt.y + 14));
  ctx.fillStyle = 'rgba(36,27,18,0.94)';
  ctx.strokeStyle = owner ? owner.color : '#a4885a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, bw, bh, 8); else ctx.rect(x, y, bw, bh);
  ctx.fill(); ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillStyle = '#f6ecd6'; ctx.font = `700 14px ${SERIF}`; ctx.fillText(lines[0], x + 12, y + 8);
  ctx.fillStyle = '#d9c8a5'; ctx.font = `12px ${SANS}`; ctx.fillText(lines[1], x + 12, y + 27);
  ctx.fillText(lines[2], x + 12, y + 43);
  ctx.restore();
}

export function drawScene(app, ts) {
  const { ctx, w, h, dpr } = view;
  if (!ctx || !w) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (view.staticCanvas) ctx.drawImage(view.staticCanvas, 0, 0, w, h);
  if (app.screen !== 'game' || !app.state) return;
  ctx.save();
  ctx.translate(view.ox, view.oy);
  ctx.scale(view.scale, view.scale);
  drawLand(app, ts);
  drawEffects(ctx, ts, 1 / view.scale);
  ctx.restore();
  drawHoverCard(app);
}

// ------------------------------------------------------------------ DOM: top bar
function topbarHTML(app) {
  const st = app.state;
  const h = HOUSE_BY_ID[st.playerHouse];
  const t = totals(st, st.playerHouse);
  const season = seasonOf(st);
  const year = yearOf(st);
  const tax = st.houses[st.playerHouse].tax;
  const taxBtns = Object.entries(ECONOMY.tax).map(([key, v]) => {
    const title = `${v.label} tax: ${v.rate}× population in gold each Autumn, loyalty ${v.loyalty >= 0 ? '+' : ''}${v.loyalty}.`;
    return `<button data-act="setTax" data-tax="${key}" class="${tax === key ? 'on' : ''}" title="${esc(title)}">${v.label}</button>`;
  }).join('');
  const menu = app.menuOpen ? `
    <div class="menu-pop" data-menu>
      <button data-act="toggleSound"><span>${app.muted ? 'Sound off' : 'Sound on'}</span><span class="k">${app.muted ? 'muted' : 'on'}</span></button>
      <button data-act="toggleAutoplay"><span>Auto-play my house</span><span class="k">${st.autoplay ? 'on' : 'off'}</span></button>
      <div class="sep"></div>
      <button data-act="openDiplomacy"><span>Friends and rivals</span></button>
      <button data-act="openHelp"><span>How to play</span></button>
      <button data-act="toTitle"><span>Title screen</span></button>
    </div>` : '';
  return `
    <div class="brand">
      ${bannerSvg(h)}
      <div>
        <div class="hname">${esc(h.name)}</div>
        <div class="hsub">${esc(goalText(st))}</div>
      </div>
    </div>
    <div class="res-group">
      <div class="res gold"><span class="ico"></span><span class="num${st.houses[st.playerHouse].gold < 0 ? ' neg' : ''}">${Math.round(st.houses[st.playerHouse].gold)}</span><span class="lbl">gold</span></div>
      <div class="res food"><span class="ico"></span><span class="num${st.houses[st.playerHouse].food < 0 ? ' neg' : ''}">${Math.round(st.houses[st.playerHouse].food)}</span><span class="lbl">food</span></div>
    </div>
    <div class="season-pill"><span class="dot" style="background:${SEASON_DOT[season]}"></span>${season} · Year ${year}${Number.isFinite(modeOf(st).years) && st.phase === 'playing' ? ` of ${modeOf(st).years}` : ''}</div>
    <div class="land-pill" title="Provinces you hold, out of 14">${t.provinces}<small>/14<b style="font-weight:400"> provinces</b></small></div>
    <div class="tax-wrap"><span class="cap">Tax</span><div class="tax" role="group" aria-label="Tax rate">${taxBtns}</div></div>
    <div class="top-actions">
      <button class="btn ghost sm diplo-btn" data-act="openDiplomacy">Friends &amp; rivals</button>
      <button class="btn primary" data-act="endSeason" ${app.busy ? 'disabled' : ''}>End ${season} <span aria-hidden="true">▸</span></button>
      <div class="menu">
        <button class="icon-btn" data-act="toggleMenu" aria-label="Menu" aria-expanded="${app.menuOpen}">⋯</button>
        ${menu}
      </div>
    </div>`;
}

function goalText(st) {
  if (st.phase === 'endless') return 'Keep ruling';
  if (!Number.isFinite(modeOf(st).years)) return 'Unite all 14';
  const left = seasonsLeft(st);
  const place = playerPlace(st);
  return `${place === 1 ? 'In the lead' : `Place ${place}`} · ${left} season${left === 1 ? '' : 's'} left`;
}

function renderTopbar(app) {
  const el = document.getElementById('topbar');
  if (!el) return;
  if (app.screen !== 'game' || !app.state) { el.innerHTML = ''; el.style.display = 'none'; return; }
  el.style.display = '';
  el.innerHTML = topbarHTML(app);
}

// ------------------------------------------------------------------ DOM: side
function loyaltyBlockHTML(app, p) {
  if (!p.owner) {
    const g = Math.round(p.goodwill || 0);
    const gain = goodwillGain(app.state, p.id);
    const touching = staticProvince(p.id).neighbours.some((id) => provinceOf(app.state, id).owner === app.state.playerHouse);
    const years = gain ? Math.ceil((GOODWILL.joinAt - g) / gain) : 0;
    return `<div class="loyalty">
      <div class="loyalty-top"><span class="k">Goodwill toward you</span><span class="v">${g}<small style="font-size:11px;color:#7b6a52"> / ${GOODWILL.joinAt}</small></span></div>
      <div class="meter"><i style="width:${g}%;background:#3f6f45"></i></div>
      <div class="forecast-line">${touching
        ? (gain
          ? `A free province. Next Autumn it gains <b>+${gain}</b> goodwill because your land next door is loyal. At 100 it joins you with no battle${years ? ` (about ${years} year${years === 1 ? '' : 's'} at this rate)` : ''}.`
          : `A free province. It is watching how you rule. Get your provinces next door to ${GOODWILL.midLoyalty} loyalty or more and it will start to trust you. Light tax helps.`)
        : 'A free province. It can join you in peace once you hold land next to it and rule that land well.'}</div>
    </div>`;
  }
  const factors = loyaltyFactors(app.state, p.id);
  const delta = factors.reduce((s, f) => s + f.value, 0);
  const preview = loyaltyPreview(app.state, p.id);
  const willDefect = preview != null && preview < LOYALTY.defectBelow;
  const factorRows = factors.map((f) => `
    <li><span>${esc(f.label)}</span><b class="${f.value > 0 ? 'pos' : f.value < 0 ? 'neg' : ''}">${f.value > 0 ? '+' : ''}${f.value}</b></li>`).join('');
  return `<div class="loyalty">
    <div class="loyalty-top"><span class="k">Loyalty</span><span class="v">${Math.round(p.loyalty)}<small style="font-size:11px;color:#7b6a52"> / 100</small></span></div>
    <div class="meter"><i style="width:${p.loyalty}%;background:${loyaltyColour(p.loyalty)}"></i><span class="tick" style="left:${LOYALTY.defectBelow}%"></span></div>
    <ul class="factors">${factorRows}</ul>
    <div class="forecast-line ${willDefect ? 'warn' : ''}">
      ${willDefect
        ? `Warning: next Autumn loyalty drops below ${LOYALTY.defectBelow} and this province leaves you. To stop it: lower the tax, irrigate, or save more food.`
        : `Next Autumn: ${preview} (${delta >= 0 ? '+' : ''}${delta}). Below ${LOYALTY.defectBelow}, a province leaves you for a neighbour.`}
    </div>
  </div>`;
}

const ORDER_ICONS = {
  irrigate: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M8 2.2c2.4 2.9 3.6 4.5 3.6 6.1a3.6 3.6 0 0 1-7.2 0C4.4 6.7 5.6 5.1 8 2.2Z"/><path d="M6.5 8.7c.2.7.9 1.2 1.7 1.2"/></svg>',
  recruit: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 13.5 9.5 6.5"/><path d="M8 3.2 12.8 8"/><path d="M11 1.6 14.4 5 12.2 7.2 8.8 3.8Z"/><path d="M3.2 10.2 5.8 12.8"/></svg>',
  march: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8h10"/><path d="M8.2 3.8 12.4 8l-4.2 4.2"/></svg>',
};

function orderButton({ act, label, cost, icon, disabled, reason, active }) {
  return `<button class="order ${active ? 'active' : ''}" data-act="${act}" ${disabled ? 'disabled' : ''} title="${esc(disabled && reason ? reason : label)}">
    <span><span class="oname">${esc(label)}</span><div class="ocost">${esc(disabled && reason ? reason : cost)}</div></span>
    <span class="oicon">${ORDER_ICONS[icon] || ''}</span>
  </button>`;
}

function provincePanel(app) {
  const st = app.state;
  const p = app.selected ? provinceOf(st, app.selected) : null;
  if (!p) {
    return `<div class="panel">
      <div class="panel-h"><h2>Province</h2></div>
      <div class="empty"><b>Pick a province.</b>Tap one on the map to see it and give orders. On a keyboard, use the arrow keys.</div>
      <div class="divider"></div>
      <div class="hint"><b style="color:#4c3d2a">Orders</b><br>Irrigate (dig water channels) for bigger harvests. Recruit soldiers to protect your land. March to take more. Soldiers cost less in Spring.</div>
    </div>`;
  }
  const stat = staticProvince(p.id);
  const owner = p.owner ? HOUSE_BY_ID[p.owner] : null;
  const mine = p.owner === st.playerHouse;
  const colour = owner ? owner.color : '#b9a888';
  const terrain = TERRAIN[stat.terrain];
  const pct = Math.round(p.loyalty);
  const orders = mine ? orderPanel(app, p) : '';
  const neighbours = stat.neighbours.map((id) => staticProvince(id).name).join(' · ');
  const strikingFrom = mine ? '' : strikeFromHTML(app, p);
  return `<div class="panel" id="province-panel">
    <div class="panel-h"><h2>Province</h2><span class="tag">${esc(terrain.label)}</span></div>
    <div class="prov-head">
      <div class="prov-color" style="background:${colour}"></div>
      <div class="prov-title">
        <h3>${esc(stat.name)}</h3>
        <div class="sub">${owner ? esc(owner.name) : 'Free province'}${mine ? ' · your land' : ''}</div>
      </div>
    </div>
    <div class="stat-grid">
      <div class="stat"><span>Population</span><b>${p.population}</b></div>
      <div class="stat"><span>Troops</span><b>${p.troops}</b></div>
      <div class="stat"><span>Irrigation</span><b>${p.irrigation}<small> / ${ECONOMY.irrigationMax}</small></b></div>
      <div class="stat"><span>Loyalty</span><b style="color:${loyaltyColour(pct)}">${Math.round(p.loyalty)}</b></div>
    </div>
    ${loyaltyBlockHTML(app, p)}
    <div class="hint" style="margin-bottom:2px"><b style="color:#4c3d2a;font-size:10px;letter-spacing:.1em;text-transform:uppercase">Borders</b><br>${esc(neighbours)}</div>
    ${strikingFrom}
    ${orders}
  </div>`;
}

function strikeFromHTML(app, p) {
  const st = app.state;
  const mineAdj = staticProvince(p.id).neighbours.filter((id) => provinceOf(st, id).owner === st.playerHouse);
  if (!mineAdj.length) return '';
  const names = mineAdj.map((id) => staticProvince(id).name).join(', ');
  return `<div class="hint" style="margin-top:8px;padding:7px 9px;background:#f3e7ca;border-radius:7px">You can march on ${esc(staticProvince(p.id).name)} from ${esc(names)}.</div>`;
}

function orderPanel(app, p) {
  const st = app.state;
  const irr = checkIrrigate(st, p.id);
  const rec = checkRecruit(st, p.id);
  const march = checkMarch(st, p.id);
  const inMarch = app.march && app.march.fromId === p.id;
  const max = maxAttackTroops(st, p.id);
  const rCost = recruitCost(st);
  const spring = seasonOf(st) === 'Spring';
  return `<div class="orders">
    ${orderButton({ act: 'irrigate', label: 'Irrigate', icon: 'irrigate', cost: `${ECONOMY.irrigationCost} gold · bigger harvests · once a year`, disabled: !irr.ok, reason: irr.reason })}
    ${orderButton({ act: 'recruit', label: `Recruit ${ECONOMY.recruitTroops} troops`, icon: 'recruit', cost: `${rCost} gold${spring ? ' · Spring −20%' : ''} · needs ${ECONOMY.recruitFoodMin} food`, disabled: !rec.ok, reason: rec.reason })}
    ${orderButton({ act: 'march', label: inMarch ? 'Choose a neighbour' : 'March / attack', icon: 'march', cost: `leave ${ECONOMY.leaveBehind} behind · 0.2 food per troop`, disabled: !march.ok || max < 1, reason: march.reason, active: inMarch })}
    ${inMarch ? `<button class="btn" data-act="cancelMarch" style="width:100%">Cancel march</button>` : ''}
  </div>`;
}

function diplomacyPanel(app) {
  const st = app.state;
  const me = st.playerHouse;
  const rows = HOUSE_LIST.filter((h) => h.id !== me).map((h) => {
    const hs = st.houses[h.id];
    const rel = getRelation(st, me, h.id);
    const allied = isAllied(st, me, h.id);
    const dead = !hs.alive;
    const pct = ((rel + 100) / 200) * 100;
    const positive = rel >= 0;
    const gold = st.houses[me].gold;
    const canGift = !dead && gold >= DIPLOMACY.giftCost && rel < DIPLOMACY.max;
    const canAlly = !dead && !allied && rel >= DIPLOMACY.allianceThreshold;
    return `<div class="diplo-row" ${dead ? 'style="opacity:.45"' : ''}>
      <div class="diplo-top">
        <span class="diplo-dot" style="background:${h.color}"></span>
        <span class="diplo-name">${esc(h.name)}</span>
        ${allied ? '<span class="ally-chip">Ally</span>' : `<span class="diplo-temp">${esc(h.temperament.label)}</span>`}
      </div>
      <div class="rel">
        <div class="rel-track"><span class="mid"></span><i class="${positive ? '' : 'neg'}" style="left:${positive ? 50 : pct}%;width:${Math.abs(rel) / 2}%"></i></div>
        <span class="rel-num">${rel > 0 ? '+' : ''}${rel}</span>
      </div>
      <div class="diplo-actions">
        <button class="btn" data-act="gift" data-house="${h.id}" ${canGift ? '' : 'disabled'} title="Gift ${DIPLOMACY.giftCost} gold for +${DIPLOMACY.giftRelation} relation">Gift ${DIPLOMACY.giftCost}g</button>
        <button class="btn" data-act="alliance" data-house="${h.id}" ${canAlly ? '' : 'disabled'} title="${allied ? 'Allied' : `Alliance needs relation +${DIPLOMACY.allianceThreshold}`}">${allied ? 'Allied' : 'Alliance'}</button>
      </div>
    </div>`;
  }).join('');
  return `<div class="panel" id="diplomacy-panel">
    <div class="panel-h"><h2>Friends &amp; rivals</h2></div>
    <p class="hint">A gift costs ${DIPLOMACY.giftCost} gold and makes a house like you more (+${DIPLOMACY.giftRelation}). At +${DIPLOMACY.allianceThreshold} you can become allies: allies never attack each other. Break that promise and they never forgive you.</p>
    <div style="margin-top:8px">${rows}</div>
  </div>`;
}

function renderSide(app) {
  const el = document.getElementById('side');
  const content = document.getElementById('side-content');
  if (!el || !content) return;
  if (app.screen !== 'game' || !app.state) { el.style.display = 'none'; return; }
  el.style.display = '';
  const scroll = el.scrollTop;
  content.innerHTML = provincePanel(app) + diplomacyPanel(app);
  el.scrollTop = scroll;
}

// ------------------------------------------------------------------ DOM: overlays
function renderOverlay(app) {
  const slot = document.getElementById('overlay-report');
  if (!slot) return;
  let html = '';
  if (app.report) html += reportHTML(app);
  else if (app.tutorialVisible) html += tutorialHTML(app);
  slot.innerHTML = html;
}

export const GOALS = [
  { key: 'irrigate', text: 'Irrigate your home (dig water channels). Spring is the best time.' },
  { key: 'recruit', text: 'Recruit 50 soldiers. They cost less in Spring.' },
  { key: 'forecast', text: 'Press March, then tap a province next to yours to see a battle forecast. You can cancel it.' },
  { key: 'endSeason', text: 'End the season with the green button, or press Space.' },
  { key: 'harvest', text: 'Reach Autumn and read your harvest in the season report.' },
];
function tutorialHTML(app) {
  const done = app.goals || {};
  const doneCount = GOALS.filter((g) => done[g.key]).length;
  const next = GOALS.find((g) => !done[g.key]);
  if (!next) return '';
  const dots = GOALS.map((g) => `<i class="${done[g.key] ? 'on' : ''}"></i>`).join('');
  return `<div class="tut" role="status" aria-label="Your first year">
    <div class="tk"><span>Your first year · ${doneCount} of ${GOALS.length} done</span><button class="x" data-act="tutorialClose" aria-label="Hide the guide">×</button></div>
    <p><b>Next:</b> ${esc(next.text)}</p>
    <div class="trow"><div class="steps">${dots}</div><button class="btn sm" data-act="openHelp">How to play</button></div>
  </div>`;
}

function battleFormulaHTML(b) {
  const seasonPart = b.season === 'Autumn' ? '0.90 (Autumn: fighters go home for the harvest)' : '1.00 (Spring and Summer)';
  const rows = [
    `Attacker strength = ${b.attackerTroops} troops × ${seasonPart} = <b>${fmt(b.attackerStrength)}</b>`,
    `Defender strength = ${b.defenderTroops} troops × (1 + ${fmt(b.defence, 2)} ${b.terrain} defence) = <b>${fmt(b.defenderStrength)}</b>`,
  ];
  if (b.equal) rows.push('Equal strength: the defender keeps the province.');
  rows.push(b.attackerWins ? 'Outcome: attacker wins.' : 'Outcome: defender holds the province.');
  rows.push(`Loser losses = round down(${b.loserTroops} × 0.40) = <b>${b.loserLosses}</b>`);
  rows.push(`Winner losses = round down(${b.winnerTroops} × 0.20 × ${fmt(b.loserStrength)}/${fmt(b.winnerStrength)}) = <b>${b.winnerLosses}</b>`);
  return `<div class="formula">${rows.join('\n')}</div>`;
}

function battleBodyHTML(app, b) {
  const atk = HOUSE_BY_ID[b.attackerId];
  const def = b.defenderId ? HOUSE_BY_ID[b.defenderId] : null;
  const attackerWon = b.attackerWins;
  const atkLosses = attackerWon ? b.winnerLosses : b.loserLosses;
  const defLosses = attackerWon ? b.loserLosses : b.winnerLosses;
  return `    <div class="battle-houses">
      <span class="battle-side"><span class="dot" style="background:${atk.color}"></span>${esc(atk.name)}</span>
      <span class="vs">attacks</span>
      <span class="battle-side"><span class="dot" style="background:${def ? def.color : '#b9a888'}"></span>${esc(def ? def.name : 'the free province')}</span>
    </div>
    <div style="font-size:12px;color:#7b6a52;margin-bottom:8px">${esc(b.provinceName)} · ${esc(b.season)} · Year ${b.year}</div>
    <div class="battle-line"><span>Attacker troops</span><b>${b.attackerTroops}</b></div>
    <div class="battle-line"><span>Defender troops</span><b>${b.defenderTroops}</b></div>
    <div class="battle-line"><span>Attacker strength</span><b>${fmt(b.attackerStrength)}</b></div>
    <div class="battle-line"><span>Defender strength</span><b>${fmt(b.defenderStrength)}</b></div>
    <details class="maths"><summary>Show the maths</summary>${battleFormulaHTML(b)}</details>
    <div class="verdict ${attackerWon ? 'win' : 'lose'}" style="margin-top:10px">
      <span><b>${attackerWon ? `${esc(atk.short)} takes ${esc(b.provinceName)}.` : 'The defender holds.'}</b><br>
      ${esc(atk.short)} loses ${atkLosses} troops; ${esc(def ? def.short : 'the free province')} loses ${defLosses}.
      ${attackerWon ? `${b.survivors} soldiers stay to guard ${esc(b.provinceName)}.` : `${b.survivors} soldiers go back to ${esc(staticProvince(b.fromId || b.provinceId).name)}.`}</span>
    </div>
    ${b.brokeAlliance ? '<div class="verdict lose" style="margin-top:8px"><b>You broke your promise.</b> That house now distrusts you completely (−100).</div>' : ''}`;
}

function joinPhrases(list) {
  if (!list.length) return 'gave no orders';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

function reportHTML(app) {
  const r = app.report;
  if (!r) return '';
  const st = app.state;
  const seasonName = r.season;
  const myColour = HOUSE_BY_ID[st.playerHouse].color;
  const playerLine = st.autoplay ? '' : `<div class="ai-line"><span class="sw" style="background:${myColour}"></span><span><b>${esc(HOUSE_BY_ID[st.playerHouse].name)} (your hand):</b> ${esc(joinPhrases(r.playerLine || []))}.</span></div>`;
  const aiLines = r.ai.map((a) => {
    const h = HOUSE_BY_ID[a.houseId];
    return `<div class="ai-line"><span class="sw" style="background:${h.color}"></span><span>${esc(a.text)}</span></div>`;
  }).join('');
  const me = totals(st, st.playerHouse);
  const eco = r.economy.find((e) => e.houseId === st.playerHouse);
  const ecoBlock = eco ? `<h4>Your Autumn</h4>
    <div class="battle-line"><span>Harvest into the store</span><b>+${eco.harvest} food</b></div>
    <div class="battle-line"><span>Taxes collected</span><b>+${eco.tax} gold</b></div>
    ${eco.trade ? `<div class="battle-line"><span>Coast trade</span><b>+${eco.trade} gold</b></div>` : ''}
    <div class="battle-line"><span>Store after the harvest</span><b>${Math.round(eco.foodAfter)} food</b></div>` : '';
  const shortage = r.shortage.filter((s) => s.houseId === st.playerHouse).map((s) => {
    return `<p>Hunger in ${esc(PROVINCE_BY_ID[s.provinceId].name)}: ${s.populationLost} people lost. The store is empty.</p>`;
  }).join('');
  const winter = (r.winter || []).find((w) => w.houseId === st.playerHouse);
  const winterBlock = winter ? `<h4>Winter</h4>
    <div class="battle-line"><span>People and troops fed</span><b>${Math.round(winter.need)} food</b></div>
    <div class="battle-line"><span>Store at the thaw</span><b>${Math.round(winter.after)} food</b></div>` : '';
  const defects = r.defections.map((d) => {
    const prov = PROVINCE_BY_ID[d.provinceId].name;
    const from = HOUSE_BY_ID[d.fromOwner].name;
    const to = d.toOwner ? HOUSE_BY_ID[d.toOwner].name : 'no house';
    const mine = d.fromOwner === st.playerHouse;
    return `<p${mine ? ' style="color:#8e3b2c"' : ''}>${esc(prov)} left ${esc(from)} and joined ${d.toOwner ? esc(to) : 'the free provinces'}.</p>`;
  }).join('');
  const joins = (r.joins || []).map((j) => `<p style="color:#2c4f30"><b>${esc(PROVINCE_BY_ID[j.provinceId].name)}</b> trusts the way you rule and joined your house. No battle needed.</p>`).join('');
  const battles = r.battles.map((b) => `<details style="margin-bottom:6px">
      <summary style="cursor:pointer;font-size:12px">${esc(b.attackerName)} ${b.attackerWins ? 'took' : 'failed at'} ${esc(b.provinceName)}</summary>
      <div style="padding:7px 0 2px">${battleBodyHTML(app, b)}</div>
    </details>`).join('');
  const notes = r.notes.length ? `<h4>Notes</h4>${r.notes.map((n) => `<p>${esc(n)}</p>`).join('')}` : '';
  const loy = r.loyalty.filter((l) => l.houseId === st.playerHouse && l.delta !== 0).slice(0, 4)
    .map((l) => `<div class="battle-line"><span>${esc(PROVINCE_BY_ID[l.provinceId].name)} loyalty</span><b>${l.delta > 0 ? '+' : ''}${l.delta}</b></div>`).join('');
  return `<div class="report-card" role="dialog" aria-label="Season report">
    <div class="report-head">
      <div class="rt"><h3>End of ${esc(seasonName)}</h3><div class="rs">Year ${r.year} · ${me.provinces} province${me.provinces === 1 ? '' : 's'} held</div></div>
      <button class="close-x" data-act="dismissReport" aria-label="Close report">×</button>
    </div>
    <div class="report-body">
      <h4>The houses</h4>
      ${playerLine}${aiLines || '<p>The valley is quiet.</p>'}
      ${joins ? `<h4>Joined you in peace</h4>${joins}` : ''}
      ${defects ? `<h4>Provinces that changed sides</h4>${defects}` : ''}
      ${ecoBlock}
      ${winterBlock}
      ${loy ? `<h4>Loyalty this Autumn</h4>${loy}` : ''}
      ${shortage ? `<h4>Hunger</h4>${shortage}` : ''}
      ${battles ? `<h4>Battles</h4>${battles}` : ''}
      ${notes}
    </div>
    <div class="report-foot"><button class="btn" data-act="dismissReport">Continue</button></div>
  </div>`;
}

// ------------------------------------------------------------------ DOM: modal
function forecastHTML(app) {
  const f = app.forecast;
  const st = app.state;
  const from = staticProvince(f.fromId);
  const to = staticProvince(f.toId);
  const target = provinceOf(st, f.toId);
  const friendly = f.kind === 'move';
  const defName = target.owner ? HOUSE_BY_ID[target.owner].name : 'the free province';
  const max = maxAttackTroops(st, f.fromId);
  const allied = !friendly && target.owner && isAllied(st, st.playerHouse, target.owner);
  return `<div class="overlay" data-act="backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-label="${friendly ? 'March orders' : 'Battle forecast'}">
      <div class="modal-head">
        <h2>${friendly ? 'March to' : 'Battle forecast ·'} ${esc(to.name)}</h2>
        <div class="sub">${esc(from.name)} ${friendly ? 'to your own province' : `against ${esc(defName)}`} · ${esc(seasonOf(st))}</div>
      </div>
      <div class="modal-body">
        <div class="troop-pick">
          <div style="flex:1">
            <div class="lbl">Troops to ${friendly ? 'move' : 'send'}</div>
            <input id="troop-range" type="range" min="1" max="${Math.max(1, max)}" value="${f.troops}" step="1" aria-label="Troops to send" />
            <div class="replace-note">You keep ${ECONOMY.leaveBehind} behind in ${esc(from.name)}. Food is charged when you confirm.</div>
          </div>
          <div class="num" id="f-troops">${f.troops}</div>
        </div>
        ${friendly ? `<div class="verdict win" style="margin-top:10px"><span><b>A friendly march.</b> No battle. The soldiers join the ones at ${esc(to.name)}.<span id="f-move-note"></span></span></div>` : `
        <div class="forecast-grid">
          <div class="side-card"><h4>Attacker</h4><div class="big" id="f-atk">—</div><div class="sml" id="f-atk-note"></div></div>
          <div class="side-card"><h4>Defender</h4><div class="big" id="f-def">—</div><div class="sml" id="f-def-note"></div></div>
        </div>
        <div class="verdict" id="f-verdict"></div>
        <details class="maths"><summary>Show the maths</summary><div class="formula" id="f-formula"></div></details>`}
        ${allied ? '<div class="verdict lose" style="margin-top:8px"><b>This house is your ally.</b> Attacking breaks your promise and drops their trust to −100.</div>' : ''}
      </div>
      <div class="modal-foot">
        <button class="btn" data-act="cancelModal">Cancel</button>
        <button class="btn primary" data-act="confirmAttack">${friendly ? 'March' : 'Confirm attack'}</button>
      </div>
    </div>
  </div>`;
}

function battleModalHTML(app) {
  const b = app.modal.battle;
  return `<div class="overlay">
    <div class="modal wide" role="dialog" aria-modal="true" aria-label="Battle report">
      <div class="modal-head">
        <h2>Battle of ${esc(b.provinceName)}</h2>
        <div class="sub">${esc(b.season)} · Year ${b.year} · battle report</div>
      </div>
      <div class="modal-body">${battleBodyHTML(app, b)}</div>
      <div class="modal-foot"><button class="btn primary" data-act="dismissBattle">Continue</button></div>
    </div>
  </div>`;
}

function proposalHTML(app) {
  const proposals = app.modal.proposals;
  const p = proposals[0];
  const h = HOUSE_BY_ID[p.houseId];
  const rel = getRelation(app.state, app.state.playerHouse, p.houseId);
  const more = proposals.length > 1 ? `<p class="hint" style="margin-top:8px">${proposals.length - 1} more house${proposals.length > 2 ? 's' : ''} wait${proposals.length === 2 ? 's' : ''} on an answer.</p>` : '';
  return `<div class="overlay">
    <div class="modal" role="dialog" aria-modal="true" aria-label="Alliance proposal">
      <div class="modal-head">
        <h2>${esc(h.name)} proposes an alliance</h2>
        <div class="sub">${esc(h.temperament.label)} · likes you +${rel}</div>
      </div>
      <div class="modal-body">
        <p>They want to be friends. Allies never attack each other. If you attack an ally, you break your promise and they stop trusting you.</p>
        ${more}
      </div>
      <div class="modal-foot">
        <button class="btn" data-act="declineProposal">Decline</button>
        <button class="btn primary" data-act="acceptProposal">Accept alliance</button>
      </div>
    </div>
  </div>`;
}

function confirmNewHTML(app) {
  return `<div class="overlay">
    <div class="modal" role="dialog" aria-modal="true" aria-label="New campaign">
      <div class="modal-head"><h2>Start a new game?</h2><div class="sub">This erases your saved game</div></div>
      <div class="modal-body"><p>Your saved game will be deleted. You can't get it back.</p></div>
      <div class="modal-foot">
        <button class="btn" data-act="cancelModal">Keep my game</button>
        <button class="btn danger" data-act="confirmNewCampaign">Erase and begin</button>
      </div>
    </div>
  </div>`;
}

const WORDS = [
  ['Province', 'One of the 14 areas on the map.'],
  ['Loyalty', 'How much a province trusts you, from 0 to 100. Below 30, it leaves you.'],
  ['Irrigate', 'Dig water channels so the land grows more food.'],
  ['Recruit', 'Train new soldiers.'],
  ['Free province', 'A province that belongs to no house yet.'],
  ['Goodwill', 'How much a free province likes the way you rule. At 100 it joins you in peace.'],
  ['Alliance', 'A promise between two houses never to attack each other.'],
];
function helpHTML() {
  return `<div class="overlay" data-act="backdrop">
    <div class="modal wide" role="dialog" aria-modal="true" aria-label="How to play">
      <div class="modal-head"><h2>How to play</h2><div class="sub">Rule with justice and the land will trust you</div></div>
      <div class="modal-body help">
        <ol>
          <li><b>Pick a province</b> to see it and give orders.</li>
          <li><b>Irrigate</b> for more food, <b>recruit</b> soldiers, and choose a fair <b>tax</b>.</li>
          <li><b>March</b> to take a province. The forecast shows the result first: the stronger side always wins, never luck.</li>
          <li><b>Rule well</b> and free provinces next door will join you with no battle.</li>
          <li><b>Autumn</b> brings the harvest, taxes and loyalty changes. <b>Winter</b> eats your food, and no one may attack.</li>
        </ol>
        <p><b>Arcade valley:</b> hold the most provinces after ${MODES.arcade.years} years. <b>Long reign:</b> unite all 14.</p>
        <p><b>Your grade</b> adds up land, loyalty, winters with no hunger, and provinces that never left you.</p>
        <h4>Words to know</h4>
        <dl class="words">${WORDS.map(([w, d]) => `<dt>${esc(w)}</dt><dd>${esc(d)}</dd>`).join('')}</dl>
        <h4>Keyboard</h4>
        <p>Arrow keys: move between provinces · <b>I</b> irrigate · <b>R</b> recruit · <b>M</b> march, then arrows and <b>Enter</b> to choose · <b>Space</b> end season · <b>Esc</b> close</p>
      </div>
      <div class="modal-foot"><button class="btn primary" data-act="closeHelp">Got it</button></div>
    </div>
  </div>`;
}

function endCheckHTML(app) {
  const items = app.modal.items;
  return `<div class="overlay" data-act="backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-label="Before you end the season">
      <div class="modal-head"><h2>Before you end ${esc(seasonOf(app.state))}</h2><div class="sub">You can still do these</div></div>
      <div class="modal-body">
        <ul class="left">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <label class="dont"><input type="checkbox" id="no-remind" /> Don't remind me again</label>
      </div>
      <div class="modal-foot">
        <button class="btn" data-act="cancelModal">Go back</button>
        <button class="btn primary" data-act="endSeasonNow">End ${esc(seasonOf(app.state))}</button>
      </div>
    </div>
  </div>`;
}

function modalSig(app) {
  if (!app.modal) return '';
  if (app.modal.type === 'forecast') return `forecast:${app.forecast.fromId}:${app.forecast.toId}:${app.forecast.kind}`;
  if (app.modal.type === 'battle') return `battle:${app.modal.battle.id}`;
  if (app.modal.type === 'proposal') return `proposal:${app.modal.proposals[0].houseId}`;
  return app.modal.type;
}

function renderModal(app) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  const sig = modalSig(app);
  if (root.dataset.sig === sig) {
    if (app.modal && app.modal.type === 'forecast') updateForecastNumbers(app);
    return;
  }
  root.dataset.sig = sig;
  let html = '';
  if (app.modal) {
    if (app.modal.type === 'forecast') html = forecastHTML(app);
    else if (app.modal.type === 'battle') html = battleModalHTML(app);
    else if (app.modal.type === 'proposal') html = proposalHTML(app);
    else if (app.modal.type === 'confirmNew') html = confirmNewHTML(app);
    else if (app.modal.type === 'help') html = helpHTML();
    else if (app.modal.type === 'endCheck') html = endCheckHTML(app);
  }
  root.innerHTML = html;
  if (app.modal && app.modal.type === 'forecast') updateForecastNumbers(app);
  const first = root.querySelector('.modal-foot .btn.primary') || root.querySelector('.modal .btn');
  if (first) first.focus({ preventScroll: true });
}

export function updateForecastNumbers(app) {
  const f = app.forecast;
  if (!f) return;
  const st = app.state;
  const to = provinceOf(st, f.toId);
  const terrain = staticProvince(f.toId).terrain;
  const b = computeBattle({
    attackerTroops: f.troops,
    defenderTroops: to.troops,
    terrain,
    season: seasonOf(st),
  });
  const atk = document.getElementById('f-atk');
  if (f.kind === 'move') {
    const numEl = document.getElementById('f-troops');
    if (numEl) numEl.textContent = f.troops;
    const cost = marchFoodCost(f.troops, seasonOf(st));
    const enough = st.houses[st.playerHouse].food + 1e-9 >= cost;
    const note = document.getElementById('f-move-note');
    if (note) note.textContent = ` Food cost ${fmt(cost)}.${enough ? '' : ' Not enough food.'}`;
    const btn = document.querySelector('[data-act="confirmAttack"]');
    if (btn) btn.disabled = !enough || f.troops < 1;
    return;
  }
  if (!atk) return;
  document.getElementById('f-troops').textContent = f.troops;
  document.getElementById('f-atk').textContent = fmt(b.attackerStrength);
  document.getElementById('f-def').textContent = fmt(b.defenderStrength);
  document.getElementById('f-atk-note').textContent = `${f.troops} troops × ${fmt(b.attackModifier, 2)} season`;
  document.getElementById('f-def-note').textContent = `${to.troops} troops × (1 + ${fmt(b.defence, 2)}) ${TERRAIN[terrain].label.toLowerCase()} bonus`;
  const verdict = document.getElementById('f-verdict');
  const food = marchFoodCost(f.troops, seasonOf(st));
  const enoughFood = st.houses[st.playerHouse].food + 1e-9 >= food;
  if (b.attackerWins) {
    verdict.className = 'verdict win';
    verdict.innerHTML = `<span><b>Attacker wins.</b> Forecast losses: ${b.winnerLosses} of yours, ${b.loserLosses} of theirs. Food cost ${fmt(food)}.</span>`;
  } else {
    verdict.className = 'verdict lose';
    verdict.innerHTML = `<span><b>${b.equal ? 'Equal strength: the defender holds.' : 'The defender holds.'}</b> Forecast losses: ${b.loserLosses} of yours, ${b.winnerLosses} of theirs. Food cost ${fmt(food)}.</span>`;
  }
  const rows = [
    `Attacker strength = ${f.troops} × ${fmt(b.attackModifier, 2)} season = ${fmt(b.attackerStrength)}`,
    `Defender strength = ${to.troops} × (1 + ${fmt(b.defence, 2)} ${TERRAIN[terrain].label.toLowerCase()}) = ${fmt(b.defenderStrength)}`,
    `Loser losses = round down(${b.loserTroops} × 0.40) = ${b.loserLosses}`,
    `Winner losses = round down(${b.winnerTroops} × 0.20 × ${fmt(b.loserStrength)}/${fmt(b.winnerStrength)}) = ${b.winnerLosses}`,
    b.attackerWins ? 'Higher strength wins. The winner keeps the province.' : 'Higher strength wins. Equal strength favours the defender.',
  ];
  if (!enoughFood) rows.push('NOT ENOUGH FOOD. The march will be refused.');
  document.getElementById('f-formula').textContent = rows.join('\n');
  const confirmBtn = document.querySelector('[data-act="confirmAttack"]');
  if (confirmBtn) confirmBtn.disabled = !enoughFood || f.troops < 1;
}

// ------------------------------------------------------------------ DOM: title
function renderTitle(app) {
  const root = document.getElementById('title-root');
  if (!root) return;
  if (app.screen !== 'title') { root.innerHTML = ''; return; }
  const cards = HOUSES.map((h) => {
    const temp = h.temperament;
    const sel = app.pick === h.id;
    return `<button class="house-card ${sel ? 'sel' : ''}" data-act="pickHouse" data-house="${h.id}" style="--hc:${h.color}" aria-pressed="${sel}">
      <div class="hc-top">
        <span class="hc-glyph">${glyphSvg(h.glyph, 38, h.color)}</span>
        <span><span class="hc-name">${esc(h.short)}</span><div class="hc-temp">${esc(temp.label)}</div></span>
        <span class="hc-diff d-${esc((h.difficulty || 'Medium').toLowerCase())}">${esc(h.difficulty || 'Medium')}</span>
      </div>
      <div class="hc-blurb">${esc(temp.blurb)}</div>
      <div class="hc-motto">“${esc(h.motto)}”</div>
      <div class="hc-foot"><span class="hc-home"><i></i>${esc(PROVINCE_BY_ID[h.home].name)}</span><span>${esc(TERRAIN[PROVINCE_BY_ID[h.home].terrain].label)}</span></div>
    </button>`;
  }).join('');
  const saved = app.hasSave;
  root.innerHTML = `<div class="title-screen">
    <div class="title-inner">
      <div class="title-kicker">A game of seasons, land and trust</div>
      <h1 class="title-h1">Just Rule</h1>
      <div class="title-line"><span class="orn"></span></div>
      <p class="title-sub">One valley. Six houses. Can you rule it fairly?</p>
      <p class="title-rule">Fair taxes and full food stores keep your people loyal. Greed makes them leave. Rule well and free provinces join you in peace. Every battle is decided by strength, never by luck.</p>
      <div class="mode-pick" role="radiogroup" aria-label="Game length">${Object.values(MODES).map((m) => `<button class="mode ${app.mode === m.id ? 'sel' : ''}" role="radio" aria-checked="${app.mode === m.id}" data-act="pickMode" data-mode="${m.id}"><b>${esc(m.label)}</b><span>${esc(m.blurb)}</span></button>`).join('')}</div>
      <div class="pick-head"><h2>Choose your house</h2><span class="pick-sub">The computer plays the other five, each in its own style.</span></div>
      <div class="house-grid">${cards}</div>
      <div class="title-bar">
      <div class="pick-bar">
        <div class="pick-note"><b>${esc(HOUSE_BY_ID[app.pick].name)}</b> starts in ${esc(PROVINCE_BY_ID[HOUSE_BY_ID[app.pick].home].name)}. Difficulty: <b>${esc(HOUSE_BY_ID[app.pick].difficulty || 'Medium')}</b>. “${esc(HOUSE_BY_ID[app.pick].motto)}”</div>
        <div class="spacer"></div>
        <button class="btn primary" data-act="beginCampaign" style="padding:11px 20px;font-size:14px">Start ${esc(MODES[app.mode].label)}</button>
      </div>
      <div class="title-actions">
        ${saved ? '<button class="btn" data-act="continueCampaign">Continue saved game</button>' : ''}
        <button class="btn ghost" style="color:#4c3d2a;border-color:#a4885a;background:rgba(255,255,255,.35)" data-act="openHelp">How to play</button>
      </div>
      </div>
      <div class="title-foot">One turn is one season: Spring, Summer, Autumn, Winter.<br>Soldiers cost less in Spring. Autumn brings the harvest and taxes. No one may attack in Winter.</div>
    </div>
  </div>`;
}

// ------------------------------------------------------------------ DOM: end
function renderEnd(app) {
  const root = document.getElementById('end-root');
  if (!root) return;
  if (!app.end) { root.innerHTML = ''; return; }
  const st = app.state;
  const s = summary(st);
  const win = app.end === 'won';
  const name = esc(HOUSE_BY_ID[st.playerHouse].name);
  const all = s.provinces === PROVINCES.length;
  const ord = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];
  const kicker = win ? (all ? 'The valley is one' : 'Time is up: you lead the valley') : (s.timeUp ? 'Time is up' : 'The game is over');
  const title = win ? (all ? 'One valley, ruled with justice.' : 'Your house holds the most land.') : (s.timeUp ? `You finished ${ord[s.place] || `${s.place}th`}.` : 'You have no provinces left.');
  const line = win
    ? (all ? `${name} united all ${PROVINCES.length} provinces in ${s.years} year${s.years === 1 ? '' : 's'}.` : `After ${s.years} years, ${name} holds ${s.provinces} of ${PROVINCES.length} provinces.`)
    : (s.timeUp ? `After ${s.years} years, ${name} holds ${s.provinces} of ${PROVINCES.length} provinces. Look at your score to see what to do better next time.` : 'Try again: keep taxes fair, store food for Winter, and guard the land next to strong houses.');
  const rows = s.score.parts.map((p) => `<li><span class="sp-l"><b>${esc(p.label)}</b><small>${esc(p.note)}</small></span><span class="sp-bar"><i style="width:${Math.round(100 * p.points / p.max)}%"></i></span><span class="sp-n">${p.points}<small>/${p.max}</small></span></li>`).join('');
  const titles = s.titles.map((t) => `<span class="title-chip" title="${esc(t.note)}">${esc(t.name)}</span>`).join('');
  root.innerHTML = `<div class="end-screen">
    <div class="end-card" role="dialog" aria-modal="true" aria-label="End of the game">
      <div class="end-kicker">${kicker}</div>
      <h2 class="end-title">${title}</h2>
      <p class="end-line">${line}</p>
      <div class="end-grade">
        <div class="grade">${win ? s.grade : '—'}</div>
        <div class="end-total"><b>${s.score.total}</b><small>/100</small><span>${win ? esc(s.gradeNote) : 'A win earns a grade.'}</span></div>
      </div>
      ${titles ? `<div class="title-chips">${titles}</div>` : ''}
      <ul class="score-parts">${rows}</ul>
      <div class="sum-grid">
        <div><span>Years</span><b>${s.years}</b></div>
        <div><span>Provinces</span><b>${s.provinces}</b></div>
        <div><span>Joined in peace</span><b>${s.joined}</b></div>
        <div><span>Battles won</span><b>${s.wins}/${s.battles}</b></div>
      </div>
      <div class="end-btns">
        ${win && !s.timeUp ? '<button class="btn primary" data-act="keepGoverning">Keep ruling</button>' : ''}
        <button class="btn ${win && !s.timeUp ? '' : 'primary'}" data-act="ruleAgain">Play again</button>
        <button class="btn" data-act="toTitle">Title screen</button>
      </div>
    </div>
  </div>`;
}

// ------------------------------------------------------------------ DOM: misc
export function render(app) {
  renderTopbar(app);
  renderSide(app);
  renderOverlay(app);
  renderModal(app);
  renderTitle(app);
  renderEnd(app);
  if (app.screen === 'game') {
    const el = document.getElementById('side');
    if (el) el.classList.toggle('open', !!app.sheetOpen && !!app.state);
  }
}

export function showSeasonBanner(state) {
  const slot = document.getElementById('banner-slot');
  if (!slot) return;
  const season = seasonOf(state);
  slot.innerHTML = `<div class="season-banner"><div class="inner">
    <span class="sdot" style="background:${SEASON_DOT[season]}"></span>
    <span><span class="sname">${season}</span> <span class="syear" style="margin-left:7px">Year ${yearOf(state)}</span></span>
    <span class="sblurb">${esc(SEASON_BLURB[season])}</span>
  </div></div>`;
  const el = slot.querySelector('.season-banner');
  if (el) {
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(showSeasonBanner._t);
    showSeasonBanner._t = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { if (el.parentElement) el.parentElement.innerHTML = ''; }, 600);
    }, 3600);
  }
}

let toastTimer = null;
export function toast(message, bad = false) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast${bad ? ' bad' : ''}`;
  el.textContent = message;
  root.innerHTML = '';
  root.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.remove(); }, 3000);
}

export { fmt, loyaltyColour };
