// minimap.js â€” Minimapa rotativo (com cidades, estradas, rios) e bÃºssola
import { WORLD_LIMIT, state } from './config.js';
import { riverCenterZAt } from './terrain.js';

/* ============================================================
   MINIMAPA + BÃšSSOLA        (tecla M: local â†’ regional â†’ mundo â†’ oculto)
   Norte = âˆ’Z (a frente da cÃ¢mera quando yaw = 0); leste = +X.
   ============================================================ */
const SIZE = 200, ZOOMS = [500, 1600, 4200], NAMES = ['local', 'regional', 'mundo'];
const CW = 340, CH = 34, CSPAN = 120;
let mapG, compG, mapCv, compCv, zoom = 0, hidden = false, layers = null, builtFor = null, lastDraw = 0;

function buildLayer(px, roadW, riverMin) {
  const cv = document.createElement('canvas'); cv.width = cv.height = px;
  const g = cv.getContext('2d'); if (!g) return null;
  const L = WORLD_LIMIT, mp = px / (2 * L), P = (x, z) => [(x + L) * mp, (z + L) * mp];
  g.fillStyle = '#26371f'; g.fillRect(0, 0, px, px);
  for (const c of state.cityList) { const [x, z] = P(c.x, c.z); g.fillStyle = 'rgba(150,120,70,.45)'; g.beginPath(); g.arc(x, z, Math.max(c.radius * mp, 2), 0, 6.283); g.fill(); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const r of state.rivers) {
    g.strokeStyle = '#3d78b8'; g.lineWidth = Math.max(r.width * mp, riverMin); g.beginPath();
    for (let x = -L; x <= L; x += 32) { const [X, Z] = P(x, riverCenterZAt(r, x)); x === -L ? g.moveTo(X, Z) : g.lineTo(X, Z); }
    g.stroke();
  }
  g.strokeStyle = '#b99b63'; g.lineWidth = roadW;
  for (const e of state.roadNet.edges) for (const run of e.runs) {
    g.beginPath(); run.forEach((p, i) => { const [X, Z] = P(p.x, p.z); i ? g.lineTo(X, Z) : g.moveTo(X, Z); }); g.stroke();
  }
  g.strokeStyle = '#efe0b0'; g.lineWidth = roadW * 1.3;       // pontes
  for (const e of state.roadNet.edges) for (const b of e.bridges) {
    const dx = Math.sin(b.yaw) * b.len / 2, dz = Math.cos(b.yaw) * b.len / 2, [x0, z0] = P(b.x - dx, b.z - dz), [x1, z1] = P(b.x + dx, b.z + dz);
    g.beginPath(); g.moveTo(x0, z0); g.lineTo(x1, z1); g.stroke();
  }
  return { cv, mp };
}

function drawCompass(bearing) {
  const g = compG; g.clearRect(0, 0, CW, CH);
  g.fillStyle = 'rgba(10,14,22,.62)'; g.fillRect(0, 0, CW, CH);
  g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const LBL = { 0: 'N', 45: 'NE', 90: 'L', 135: 'SE', 180: 'S', 225: 'SO', 270: 'O', 315: 'NO' };
  for (let a = Math.floor((bearing - CSPAN / 2) / 15) * 15; a <= bearing + CSPAN / 2; a += 15) {
    const x = CW / 2 + (a - bearing) * CW / CSPAN, n = ((a % 360) + 360) % 360, lbl = LBL[n];
    g.strokeStyle = lbl ? '#e8ecf2' : '#8895ad'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, CH - (lbl ? 12 : 7)); g.lineTo(x, CH - 2); g.stroke();
    if (lbl) { g.fillStyle = lbl === 'N' ? '#ff6b5e' : '#e8ecf2'; g.fillText(lbl, x, 11); }
    else if (n % 30 === 0) { g.fillStyle = '#8895ad'; g.font = '10px sans-serif'; g.fillText(String(n), x, 12); g.font = 'bold 12px sans-serif'; }
  }
  g.fillStyle = '#ffd166'; g.beginPath(); g.moveTo(CW / 2 - 5, 0); g.lineTo(CW / 2 + 5, 0); g.lineTo(CW / 2, 7); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'right'; g.font = '11px sans-serif'; g.fillText(Math.round(bearing) + 'Â°', CW - 6, 10);
}

export function initMinimap() {
  const css = 'position:fixed;z-index:15;pointer-events:none;';
  mapCv = document.createElement('canvas'); mapCv.width = mapCv.height = SIZE;
  mapCv.style.cssText = css + 'left:12px;bottom:12px;border-radius:50%;box-shadow:0 2px 10px #000a';
  compCv = document.createElement('canvas'); compCv.width = CW; compCv.height = CH;
  compCv.style.cssText = css + 'top:10px;left:50%;transform:translateX(-50%);border-radius:6px;overflow:hidden';
  document.body.append(mapCv, compCv);
  mapG = mapCv.getContext('2d'); compG = compCv.getContext('2d');
  addEventListener('keydown', e => {
    const key = (e.key || '').toLowerCase(); if (key !== 'm' || e.repeat || e.ctrlKey || document.activeElement?.tagName === 'INPUT') return;
    if (hidden) { hidden = false; zoom = 0; } else if (++zoom >= ZOOMS.length) { hidden = true; zoom = 0; }
    mapCv.style.display = hidden ? 'none' : 'block';
  });
}

// Chamada a cada quadro pelo loop (desenha a ~20 quadros/s)
export function updateMinimap(now) {
  if (!mapG || !compG || now - lastDraw < 50 || !state.roadNet) return;
  lastDraw = now;
  const yaw = state.camYaw, px = state.playerPos.x, pz = state.playerPos.z;
  drawCompass(((-yaw * 180 / Math.PI) % 360 + 360) % 360);
  if (hidden) return;

  if (builtFor !== state.roadNet) {                          // refaz as camadas estÃ¡ticas quando o mundo muda
    builtFor = state.roadNet;
    const fine = buildLayer(2048, 4, 2), coarse = buildLayer(512, 3, 2);
    layers = fine && coarse ? { fine, coarse } : null;
  }
  if (!layers) return;
  const g = mapG, R = ZOOMS[zoom], half = SIZE / 2, ppu = half / R;      // px do canvas por unidade do mundo
  const lay = R <= 2000 ? layers.fine : layers.coarse, f = ppu / lay.mp;
  g.clearRect(0, 0, SIZE, SIZE);
  g.save(); g.beginPath(); g.arc(half, half, half, 0, 6.283); g.clip();
  g.fillStyle = '#0d1410'; g.fillRect(0, 0, SIZE, SIZE);
  g.translate(half, half); g.rotate(yaw); g.scale(f, f);
  g.drawImage(lay.cv, -(px + WORLD_LIMIT) * lay.mp, -(pz + WORLD_LIMIT) * lay.mp);
  g.restore();

  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const toScr = (x, z) => { const dx = x - px, dz = z - pz; return [(dx * cs - dz * sn) * ppu, (dx * sn + dz * cs) * ppu]; };   // mundo â†’ tela (rotacionado)
  const mark = (x, z, draw, label, pin) => {
    let [sx, sy] = toScr(x, z); const d = Math.hypot(sx, sy), edge = d > half - 9;
    if (edge && !pin) return;                                  // sÃ³ cidades ficam presas na borda, como setas
    if (edge) { sx *= (half - 9) / d; sy *= (half - 9) / d; }
    g.save(); g.translate(half + sx, half + sy); draw(edge); g.restore();
    if (label && !edge && zoom < 2) { g.fillStyle = '#fff'; g.font = '10px sans-serif'; g.textAlign = 'center'; g.fillText(label, half + sx, half + sy - 7); }
  };
  const byDist = [...state.cityList].sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz));
  byDist.forEach((c, i) => mark(c.x, c.z, edge => { g.fillStyle = c.kind === 'river' ? '#6fd3ff' : '#ffd166'; g.strokeStyle = '#000'; g.beginPath(); g.arc(0, 0, edge ? 3 : 4, 0, 6.283); g.fill(); g.stroke(); }, c.name, i < 3));          // sÃ³ as 3 cidades mais prÃ³ximas viram setas na borda
  if (zoom < 2) {
    for (const i of state.roadNet.innList) mark(i.x, i.z, () => { g.fillStyle = '#ff8c42'; g.fillRect(-3, -3, 6, 6); });
    for (const k of state.roadNet.forks) mark(k.x, k.z, () => { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -4); g.lineTo(4, 0); g.lineTo(0, 4); g.lineTo(-4, 0); g.fill(); });
  }
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.5;                  // jogador (sempre apontando para cima)
  g.beginPath(); g.moveTo(half, half - 7); g.lineTo(half + 5, half + 6); g.lineTo(half, half + 3); g.lineTo(half - 5, half + 6); g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = '#3a4a6a'; g.lineWidth = 3; g.beginPath(); g.arc(half, half, half - 1.5, 0, 6.283); g.stroke();
  g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';  // pontos cardeais giram com o mapa
  for (const [t, vx, vz, col] of [['N', 0, -1, '#ff6b5e'], ['L', 1, 0, '#e8ecf2'], ['S', 0, 1, '#e8ecf2'], ['O', -1, 0, '#e8ecf2']])
    { g.fillStyle = col; g.fillText(t, half + (vx * cs - vz * sn) * (half - 11), half + (vx * sn + vz * cs) * (half - 11)); }
  const lab = NAMES[zoom] + ' Â· raio ' + R;
  g.font = '10px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(half - 38, SIZE - 36, 76, 14);
  g.fillStyle = '#c8d0e0'; g.fillText(lab, half, SIZE - 29); g.textBaseline = 'alphabetic';
}

