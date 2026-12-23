// cities.js — Geração e construção das cidades, casas, poço, ponte e cais
import * as THREE from 'three';
import { CHUNK_SIZE, RIVER_BANK_HEIGHT, SEA_LEVEL, WORLD_LIMIT, state } from './config.js';
import { buildInnExtras, buildRoadNetwork, gh, nearInn, onRoad } from './roads.js';
import { updateStreaming } from './streaming.js';
import { riverCenterZAt, seedHash, worldHeight } from './terrain.js';
import { clamp, hash2, makeRng } from './util.js';

/* ============================================================
   CIDADES
   ============================================================ */
export const CITY_CELL = 512, STREET_HW = 2.2, BRIDGE_Y = 3.15;
export const MAX_CITIES = 12;          // total de cidades por seed, de qualquer tipo
export const BUILDING_SCALE = 1.3;    // modificador de tamanho dos prédios
export const MM = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, ...extra });
export const WALL_MATS = [0x9a6b3f, 0x8a5e36, 0xa67847].map(c => MM(c));
export const ROOF_MATS = [0x5b3d24, 0x4d3320].map(c => MM(c));
export const STONE_MATS = [0x8d8f8a, 0x7b7e79].map(c => MM(c));
export const DOOR_MAT = MM(0x3b2614), WIN_MAT = MM(0xf2d98a, { emissive: 0x6a5320, emissiveIntensity: 0.5 });
WIN_MAT.userData.keep = true;      // o merge de chunks mantém este material (o ciclo dia/noite anima o brilho)
export const DECK_MAT = MM(0x8a6a42), POST_MAT = MM(0x5b3d24), CRATE_MAT = MM(0x9c7a4a);
export const BOAT_MAT = MM(0x6e4a2a), WELLW_MAT = MM(0x1f4a6e);
export const _dirt = new THREE.Color(0x8c7650);
export const NAME_A = ['Al','Bra','Cor','Dun','El','Fen','Gar','Hal','Is','Kar','Lor','Mor','Nor','Or','Pen','Ral','Sel','Tor','Ul','Vel','New','Crest'];
export const NAME_B = ['dor','ham','wick','burg','vale','ford','mont','stead','by','haven','fall'];
export const KIND_LABEL = { river: 'ribeirinha', near: 'à beira-rio', far: 'interior' };

export function boxM(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
export function gableGeo(w, d, h, o) {
  const x = w / 2 + o, z = d / 2 + o;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-x,0,-z, x,0,-z, x,0,z, -x,0,z, -x,h,0, x,h,0], 3));
  g.setIndex([3,2,5, 3,5,4, 1,0,4, 1,4,5, 0,3,4, 2,1,5]);
  const ng = g.toNonIndexed(); ng.computeVertexNormals();
  return ng;
}
export function distSeg(px, pz, r) {
  const dx = r.x1 - r.x0, dz = r.z1 - r.z0, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((px - r.x0) * dx + (pz - r.z0) * dz) / l2, 0, 1) : 0;
  return Math.hypot(px - (r.x0 + dx * t), pz - (r.z0 + dz * t));
}
export function riverInfoAt(wx, wz) {
  let best = null, bd = Infinity;
  for (const r of state.rivers) {
    const d = Math.abs(wz - riverCenterZAt(r, wx));
    if (d < bd) { bd = d; best = r; }
  }
  return best ? { r: best, D: bd - best.width * 0.5 } : null;
}
export function riverFrame(r, x0, side) {
  const f = riverCenterZAt(r, x0), df = (riverCenterZAt(r, x0 + 1) - riverCenterZAt(r, x0 - 1)) / 2;
  const l = Math.hypot(1, df), tx = 1 / l, tz = df / l;
  return { R: { x: x0, z: f }, u: { x: tx, z: tz }, v: { x: -tz * side, z: tx * side } };
}
export function siteOK(x, z, rad) {
  if (Math.abs(x) > WORLD_LIMIT - 100 || Math.abs(z) > WORLD_LIMIT - 100) return false;
  for (let i = 0; i < 9; i++) {
    const a = (i / 8) * Math.PI * 2, rr = i === 8 ? 0 : rad;
    if (worldHeight(x + Math.cos(a) * rr, z + Math.sin(a) * rr) < RIVER_BANK_HEIGHT - 0.05) return false;
  }
  return true;
}

export function getCity(ix, iz) {
  const k = ix + ',' + iz;
  if (!state.cityCache.has(k)) {
    if (state.cityFixed) return null;
    state.cityCache.set(k, makeCity(ix, iz));
  }
  return state.cityCache.get(k);
}
export function citiesAround(wx, wz) {
  const ix = Math.floor(wx / CITY_CELL), iz = Math.floor(wz / CITY_CELL), out = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const c = getCity(ix + dx, iz + dz); if (c) out.push(c);
  }
  return out;
}
export function inCityZone(wx, wz) {
  return citiesAround(wx, wz).some(c => Math.hypot(wx - c.x, wz - c.z) < c.radius) || onRoad(wx, wz) || nearInn(wx, wz);
}
export function roadStrength(wx, wz, list, rs) {
  let k = 0;
  for (const sg of rs) k = Math.max(k, clamp((sg.hw + 0.5 - distSeg(wx, wz, sg)) / 1.0, 0, 1));
  for (const c of list) {
    if (Math.hypot(wx - c.x, wz - c.z) > c.radius + 6) continue;
    for (const rd of c.roads) k = Math.max(k, clamp((rd.hw + 0.5 - distSeg(wx, wz, rd)) / 1.0, 0, 1));
  }
  return k;
}
export function collectCities() {
  // Gera todos os candidatos, sorteia MAX_CITIES (embaralhamento determinístico pela seed) e descarta o resto
  state.cityFixed = false; state.cityCache = new Map();
  const m = Math.floor(WORLD_LIMIT / CITY_CELL), all = [];
  for (let ix = -m; ix < m; ix++) for (let iz = -m; iz < m; iz++) {
    const c = makeCity(ix, iz); if (c) all.push({ k: ix + ',' + iz, c });
  }
  const rng = makeRng(seedHash() ^ 0x5e1ec7);
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  const keep = all.slice(0, MAX_CITIES);
  for (let ix = -m; ix < m; ix++) for (let iz = -m; iz < m; iz++) state.cityCache.set(ix + ',' + iz, null);
  for (const e of keep) state.cityCache.set(e.k, e.c);
  state.cityFixed = true;
  const sorted = keep.map(e => e.c).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  buildRoadNetwork(sorted);
  return sorted;
}
export function bridgeAt(x, z) {
  const inB = b => { const rx = x - b.cx, rz = z - b.cz; return Math.abs(rx * b.dx + rz * b.dz) <= b.len / 2 && Math.abs(-rx * b.dz + rz * b.dx) <= 1.7; };
  for (const c of citiesAround(x, z)) if (c.bridge && inB(c.bridge)) return BRIDGE_Y;
  for (const b of state.roadBridges) if (inB(b)) return BRIDGE_Y;
  return null;
}
export function walkable(x, z) { return worldHeight(x, z) > SEA_LEVEL + 0.05 || bridgeAt(x, z) !== null; }

export function makeCity(ix, iz) {
  const rng = makeRng(hash2(ix, iz, seedHash() ^ 0xc17e5));
  const presence = rng();
  const px = (ix + 0.12 + rng() * 0.76) * CITY_CELL, pz = (iz + 0.12 + rng() * 0.76) * CITY_CELL;
  const snapRoll = rng(), sideRoll = rng(), tierRoll = rng(), angRoll = rng();
  const n = tierRoll < 0.4 ? 4 + Math.floor(rng() * 5) : tierRoll < 0.82 ? 9 + Math.floor(rng() * 10) : 19 + Math.floor(rng() * 14);
  const ri = riverInfoAt(px, pz);
  if (presence > (ri && ri.D < 220 ? 0.9 : 0.5)) return null;   // mais povoado perto de rios
  let kind = 'far', C = { x: px, z: pz }, u, v, river = null, bridge = null;

  if (ri && (ri.D < 28 || (ri.D < 220 && snapRoll < 0.5))) {
    // Cidade ribeirinha: ruas paralelas ao rio, rua transversal levando à ponte
    kind = 'river';
    const r = ri.r, half = r.width * 0.5, Dc = half + 3 + 18;
    const firstSide = ri.D < 28 ? (pz >= riverCenterZAt(r, px) ? 1 : -1) : (sideRoll < 0.5 ? 1 : -1);
    for (const side of [firstSide, -firstSide]) {
      const fr = riverFrame(r, px, side);
      const cc = { x: fr.R.x + fr.v.x * Dc, z: fr.R.z + fr.v.z * Dc };
      const far = { x: fr.R.x - fr.v.x * (half + 8), z: fr.R.z - fr.v.z * (half + 8) };
      if (siteOK(cc.x, cc.z, 14) && worldHeight(far.x, far.z) >= RIVER_BANK_HEIGHT - 0.05) {
        C = cc; u = fr.u; v = fr.v; river = { half, Dc, R: fr.R }; break;
      }
    }
    if (!river) return null;
  } else {
    if (ri && ri.D < 220 && snapRoll < 0.85) {   // vila próxima ao rio, sem encostar nele
      const f0 = riverCenterZAt(ri.r, px), side = pz >= f0 ? 1 : -1;
      C = { x: px, z: f0 + side * (ri.r.width * 0.5 + 40 + rng() * 30) };
    }
    if (!siteOK(C.x, C.z, 16)) return null;
    const ri2 = riverInfoAt(C.x, C.z);
    if (ri2 && ri2.D < 80) {
      // Perto do rio: alinhada ao curso d'água, como vilas ribeirinhas reais
      kind = 'near';
      const fr = riverFrame(ri2.r, C.x, C.z >= riverCenterZAt(ri2.r, C.x) ? 1 : -1); u = fr.u; v = fr.v;
    } else {
      // Longe do rio: ruas seguem as curvas de nível (perpendiculares à subida)
      const gx = worldHeight(px + 4, pz) - worldHeight(px - 4, pz), gz = worldHeight(px, pz + 4) - worldHeight(px, pz - 4);
      const gl = Math.hypot(gx, gz);
      if (gl > 0.15) v = { x: gx / gl, z: gz / gl };
      else { const a = angRoll * Math.PI * 2; v = { x: Math.cos(a), z: Math.sin(a) }; }
      u = { x: -v.z, z: v.x };
    }
  }

  const S = BUILDING_SCALE;
  const plazaR = (n >= 19 ? 7 : n >= 9 ? 5.5 : 4) * 1.25;
  const L = clamp((8 + n * 1.1) * S, 18, 60), crossHW = 2.0;
  const axes = [{ P0: C, d: u, nrm: v, aMin: -L, aMax: L }];
  if (river) axes.push({ P0: C, d: v, nrm: u, aMin: -(river.Dc - (river.half + 3)), aMax: n >= 9 ? L * 0.5 : 6 });
  else if (n >= 12) axes.push({ P0: C, d: v, nrm: u, aMin: -L * 0.7, aMax: L * 0.7 });
  const roads = [{ x0: C.x, z0: C.z, x1: C.x, z1: C.z, hw: plazaR }];   // praça
  axes.forEach((ax, i) => roads.push({
    x0: C.x + ax.d.x * ax.aMin, z0: C.z + ax.d.z * ax.aMin, x1: C.x + ax.d.x * ax.aMax, z1: C.z + ax.d.z * ax.aMax,
    hw: i === 0 ? STREET_HW : crossHW,
  }));

  const gates = [];   // pontas das ruas principais: por aqui as estradas entram na cidade
  axes.forEach((ax, i) => {
    for (const sgn of [1, -1]) {
      if (river && i === 1 && sgn < 0) continue;   // ponta que leva à ponte
      const a = sgn > 0 ? ax.aMax : ax.aMin, gx = C.x + ax.d.x * a, gz = C.z + ax.d.z * a;
      if (worldHeight(gx, gz) >= RIVER_BANK_HEIGHT - 0.05) gates.push({ x: gx, z: gz });
    }
  });
  if (!gates.length) gates.push({ x: C.x + u.x * L, z: C.z + u.z * L });
  const items = [];
  if (river) {
    const { half, R } = river;
    // Ponte: atravessa o rio no prolongamento da rua transversal
    const bl = 2 * (half + 4);
    items.push({ t: 'bridge', x: R.x, z: R.z, yaw: Math.atan2(v.x, v.z), len: bl });
    bridge = { cx: R.x, cz: R.z, dx: v.x, dz: v.z, len: bl };
    roads.push({ x0: R.x - v.x * (half + 3), z0: R.z - v.z * (half + 3), x1: R.x - v.x * (half + 12), z1: R.z - v.z * (half + 12), hw: crossHW });
    // Cais: ao lado da praça, avançando sobre a água
    const da = (rng() < 0.5 ? 1 : -1) * (plazaR + 9);
    const kEnd = Math.max(half * 0.35, half + 2 - 9), len = half + 2 - kEnd, kMid = (half + 2 + kEnd) / 2;
    items.push({ t: 'dock', x: R.x + u.x * da + v.x * kMid, z: R.z + u.z * da + v.z * kMid, yaw: Math.atan2(-v.x, -v.z), len });
    roads.push({ x0: C.x + u.x * da, z0: C.z + u.z * da, x1: R.x + u.x * da + v.x * (half + 2), z1: R.z + u.z * da + v.z * (half + 2), hw: 1.3 });
  }

  // Casas enfileiradas ao longo das ruas, de frente para a rua, crescendo do centro para fora
  const cands = [];

  axes.forEach((ax, ai) => {
    for (const dir of [1, -1]) {
      for (const sg of [1, -1]) {
        let a = dir * (plazaR + 0.8);

        while (dir > 0 ? a < ax.aMax : a > ax.aMin) {
          const w = (4 + rng() * 2.4) * S;
          const d = (4 + rng() * 1.5) * S;

          // Desalinhamento da fachada:
          // 1) recuo lateral (empurra a casa levemente mais perto ou mais longe da rua)
          const perpOffset = (rng() - 30) * 0.8 * S; // ex.: -0.4*S a +0.4*S
          // 2) leve giro no eixo vertical (em radianos, ~ -4.5° a +4.5°)
          const yawJitter = (rng() - 200.5) * 0.16;

          cands.push({
            ax,
            a: a + dir * w / 2,
            sg,
            w,
            d,
            perpOffset,
            yawJitter,
            score: Math.abs(a) + ai * 3 + rng() * 6,
          });

          a += dir * (w + 0.8 + rng() * 1.4);
        }
      }
    }
  });
  
  cands.sort((p, q) => p.score - q.score);
  const hi0 = n >= 14 ? cands.findIndex(c => c.ax === axes[0]) : -1;   // salão junto à praça
  if (hi0 >= 0) { Object.assign(cands[hi0], { w: 8 * S, d: 6.5 * S, hall: true }); cands.unshift(cands.splice(hi0, 1)[0]); }

  const placed = [];
  for (const c of cands) {
    if (placed.length >= n) break;
    const off = STREET_HW + 1.2 + c.d / 2;
    const x = c.ax.P0.x + c.ax.d.x * c.a + c.ax.nrm.x * c.sg * off;
    const z = c.ax.P0.z + c.ax.d.z * c.a + c.ax.nrm.z * c.sg * off;
    const yaw = Math.atan2(-c.ax.nrm.x * c.sg, -c.ax.nrm.z * c.sg) + (rng() - 0.5) * 0.08;
    const R = Math.hypot(c.w, c.d) * 0.5;
    if (placed.some(p => Math.hypot(p.x - x, p.z - z) < (p.R + R) * 0.85)) continue;
    if (roads.some(rd => distSeg(x, z, rd) < rd.hw + R * 0.7)) continue;
    const co = Math.cos(yaw), si = Math.sin(yaw);
    let lo = Infinity, hi = -Infinity;
    for (const [sx, sz] of [[-1,-1],[1,-1],[1,1],[-1,1],[0,0]]) {
      const lx = sx * c.w / 2, lz = sz * c.d / 2;
      const h = worldHeight(x + lx * co + lz * si, z - lx * si + lz * co);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (lo < RIVER_BANK_HEIGHT - 0.05 || hi - lo > 2.2 * S) continue;
    placed.push({ x, z, R });
    items.push({ t: 'house', x, z, yaw, w: c.w, d: c.d, hall: !!c.hall,
      wallH: (c.hall ? 3.4 : 2.2 + rng() * 0.6) * S, roofH: (c.hall ? 2.2 : 1.1 + rng() * 0.5) * S,
      ci: Math.floor(rng() * 6), chim: rng() < 0.55 });
  }
  if (placed.length < 3) return null;
  if (kind === 'far') items.push({ t: 'well', x: C.x, z: C.z });   // cidades distantes do rio têm poço

  let radius = plazaR;
  for (const rd of roads) radius = Math.max(radius, Math.hypot(rd.x1 - C.x, rd.z1 - C.z) + 4, Math.hypot(rd.x0 - C.x, rd.z0 - C.z) + 4);
  for (const p of placed) radius = Math.max(radius, Math.hypot(p.x - C.x, p.z - C.z) + p.R + 3);
  const name = NAME_A[Math.floor(rng() * NAME_A.length)] + NAME_B[Math.floor(rng() * NAME_B.length)];
  return { x: C.x, z: C.z, u, v, plazaR, kind, name, houseCount: placed.length, radius, roads, items, bridge, gates };
}

export function localToWorld(it, lx, lz) {
  const c = Math.cos(it.yaw), s = Math.sin(it.yaw);
  return { x: it.x + lx * c + lz * s, z: it.z - lx * s + lz * c };
}
export function buildHouse(it, stone) {
  const S = BUILDING_SCALE;
  const g = new THREE.Group(); g.position.set(it.x, 0, it.z); g.rotation.y = it.yaw;
  let gmin = Infinity, gmax = -Infinity;
  for (const [sx, sz] of [[-1,-1],[1,-1],[1,1],[-1,1],[0,0]]) {
    const p = localToWorld(it, sx * it.w / 2, sz * it.d / 2), h = worldHeight(p.x, p.z);
    gmin = Math.min(gmin, h); gmax = Math.max(gmax, h);
  }
  const y0 = gmin - 0.3, wm = WALL_MATS[it.ci % 3];
  let top;
  if (stone) {      // perto do rio: base de pedra + paredes de madeira
    const bt = gmax + 0.8 * S;
    g.add(boxM(it.w, bt - y0, it.d, STONE_MATS[it.ci % 2], 0, (y0 + bt) / 2, 0));
    top = bt + it.wallH;
    g.add(boxM(it.w - 0.12, it.wallH, it.d - 0.12, wm, 0, bt + it.wallH / 2, 0));
  } else {          // longe do rio: tudo de madeira
    top = gmax + it.wallH;
    g.add(boxM(it.w, top - y0, it.d, wm, 0, (y0 + top) / 2, 0));
  }
  const roof = new THREE.Mesh(gableGeo(it.w, it.d, it.roofH, 0.35 * S), ROOF_MATS[it.ci % 2]);
  roof.position.y = top; roof.castShadow = true; g.add(roof);   // telhado de madeira
  const pd = localToWorld(it, 0, it.d / 2), gd = worldHeight(pd.x, pd.z);
  g.add(boxM(0.9 * S, 1.7 * S, 0.12, DOOR_MAT, 0, gd + 0.85 * S, it.d / 2 + 0.03));
  const rows = it.floors === 2 ? [0.28, 0.72] : [0.45], xs = it.t === 'inn' ? [-0.36, -0.18, 0.18, 0.36] : [-0.28, 0.28];
  for (const fr of rows) for (const fx of xs) {
    g.add(boxM(0.7 * S, 0.6 * S, 0.1, WIN_MAT, fx * it.w, top - it.wallH * fr, it.d / 2 + 0.03));
  }
  if (it.t === 'inn') buildInnExtras(g, it);
  if (it.chim) g.add(boxM(0.55 * S, 1.4 * S, 0.55 * S, STONE_MATS[0], it.w * 0.3, top + it.roofH * 0.5 + 0.5 * S, 0));
  return g;
}
export function buildWell(it) {
  const g = new THREE.Group(), y = worldHeight(it.x, it.z); g.position.set(it.x, y, it.z);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.0, 0.95, 14), STONE_MATS[0]);
  ring.position.y = 0.475; ring.castShadow = true; g.add(ring);
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.75, 14), WELLW_MAT);
  water.rotation.x = -Math.PI / 2; water.position.y = 0.97; g.add(water);
  for (const sx of [-1, 1]) g.add(boxM(0.14, 1.9, 0.14, POST_MAT, sx * 0.9, 1.35, 0));
  g.add(boxM(2.1, 0.14, 0.14, POST_MAT, 0, 2.3, 0));
  const roof = new THREE.Mesh(gableGeo(2.0, 1.7, 0.7, 0.15), ROOF_MATS[0]);
  roof.position.y = 2.37; roof.castShadow = true; g.add(roof);
  return g;
}
export function buildBridge(it) {
  const g = new THREE.Group(); g.position.set(it.x, 0, it.z); g.rotation.y = it.yaw;
  const L = it.len;
  g.add(boxM(3.4, 0.3, L, DECK_MAT, 0, BRIDGE_Y - 0.15, 0));
  const nPost = Math.ceil(L / 2.4);
  for (const sx of [-1, 1]) {
    g.add(boxM(0.12, 0.12, L, POST_MAT, sx * 1.6, BRIDGE_Y + 0.95, 0));
    for (let i = 0; i <= nPost; i++) g.add(boxM(0.16, 1.0, 0.16, POST_MAT, sx * 1.6, BRIDGE_Y + 0.5, -L / 2 + (L / nPost) * i));
  }
  const nP = Math.max(4, Math.round(L / 10));
  for (let pi = 1; pi < nP; pi++) {     // pilares até o leito do rio
    const f = pi / nP - 0.5;
    const p = localToWorld(it, 0, f * L), gh = worldHeight(p.x, p.z);
    if (gh < BRIDGE_Y - 0.8) {
      const yb = gh - 0.4, yt = BRIDGE_Y - 0.3;
      g.add(boxM(3.0, yt - yb, 0.8, STONE_MATS[1], 0, (yb + yt) / 2, f * L));
    }
  }
  return g;
}
export function buildDock(it) {
  const g = new THREE.Group(); g.position.set(it.x, 0, it.z); g.rotation.y = it.yaw;
  const L = it.len, p0 = localToWorld(it, 0, -L / 2);
  const y = Math.max(3.05, worldHeight(p0.x, p0.z) + 0.05);
  g.add(boxM(2.4, 0.2, L, DECK_MAT, 0, y, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) {
    const p = localToWorld(it, sx * 1.1, sz * (L / 2 - 0.2)), gh = Math.min(worldHeight(p.x, p.z), y - 0.5);
    g.add(boxM(0.22, y - gh + 0.4, 0.22, POST_MAT, sx * 1.1, (y + gh - 0.4) / 2, sz * (L / 2 - 0.2)));
  }
  for (const sx of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.45, 8), POST_MAT);
    b.position.set(sx * 1.0, y + 0.32, L / 2 - 0.3); b.castShadow = true; g.add(b);
  }
  g.add(boxM(0.8, 0.8, 0.8, CRATE_MAT, 0.6, y + 0.5, -L / 2 + 1.0));
  g.add(boxM(0.7, 0.7, 0.7, CRATE_MAT, -0.5, y + 0.45, -L / 2 + 0.9));
  g.add(boxM(1.3, 0.5, 3.4, BOAT_MAT, 2.2, SEA_LEVEL + 0.05, L / 2 - 1.2));   // barco atracado
  return g;
}
export function addCityToChunk(group, ox, oz) {
  for (const c of citiesAround(ox + CHUNK_SIZE / 2, oz + CHUNK_SIZE / 2)) {
    for (const it of c.items) {
      if (it.x < ox || it.x >= ox + CHUNK_SIZE || it.z < oz || it.z >= oz + CHUNK_SIZE) continue;
      if (it.t === 'house') group.add(buildHouse(it, c.kind !== 'far'));
      else if (it.t === 'well') group.add(buildWell(it));
      else if (it.t === 'bridge') group.add(buildBridge(it));
      else group.add(buildDock(it));
    }
  }
}
export function teleportNextCity(riverOnly) {
  const list = state.cityList, note = document.getElementById('cityNote');
  let idx = state.cityIdx, found = -1;
  for (let i = 0; i < list.length; i++) {
    idx = (idx + 1) % list.length;
    if (!riverOnly || list[idx].kind === 'river') { found = idx; break; }
  }
  if (found < 0) { note.textContent = riverOnly ? 'Nenhuma cidade ribeirinha nesta seed.' : 'Nenhuma cidade neste mundo.'; return; }
  const c = list[found]; state.cityIdx = found;
  const off = c.plazaR * 0.5 + 1.5;
  state.playerPos.set(c.x + c.u.x * off, 0, c.z + c.u.z * off);
  state.playerPos.y = worldHeight(state.playerPos.x, state.playerPos.z);
  updateStreaming(Infinity);
  note.textContent = `${c.name} · ${KIND_LABEL[c.kind]} · ${c.houseCount} prédios (${found + 1}/${list.length})`;
}
