// roads.js — Estradas (A*), bifurcações, placas, pontes e estalagens
import * as THREE from 'three';
import { BUILDING_SCALE, CRATE_MAT, MM, POST_MAT, boxM, buildBridge, buildHouse, distSeg, localToWorld, riverInfoAt } from './cities.js';
import { CHUNK_SIZE, RIVER_BANK_HEIGHT, WORLD_LIMIT, state } from './config.js';
import { updateStreaming } from './streaming.js';
import { seedHash, worldHeight } from './terrain.js';
import { makeRng } from './util.js';

/* ============================================================
   ESTRADAS
   ============================================================ */
export const ROAD_HW = 1.8, ROAD_G = 12;
export const _hc = new Map();
export function gh(i, j) {
  const k = (i + 600) * 2048 + (j + 600);
  let h = _hc.get(k);
  if (h === undefined) { h = worldHeight(i * ROAD_G, j * ROAD_G); _hc.set(k, h); }
  return h;
}
export class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(f, k) {
    const a = this.a; a.push([f, k]); let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}
// A* em grade: evita água (custo alto), declives e outras cidades
export function roadAStar(S, E, avoid) {
  const lim = Math.floor((WORLD_LIMIT - 60) / ROAD_G), key = (i, j) => (i + 600) * 2048 + (j + 600);
  const dec = k => [Math.floor(k / 2048) - 600, (k % 2048) - 600];
  const si = Math.round(S.x / ROAD_G), sj = Math.round(S.z / ROAD_G), gi = Math.round(E.x / ROAD_G), gj = Math.round(E.z / ROAD_G);
  const open = new Heap(), g = new Map(), par = new Map(), closed = new Set();
  const sk = key(si, sj), gk = key(gi, gj);
  g.set(sk, 0); open.push(Math.hypot(gi - si, gj - sj) * ROAD_G, sk);
  let guard = 0;
  while (open.size && guard++ < 60000) {
    const k = open.pop()[1];
    if (closed.has(k)) continue;
    closed.add(k);
    if (k === gk) break;
    const [i, j] = dec(k), h1 = gh(i, j), g0 = g.get(k);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (Math.abs(ni) > lim || Math.abs(nj) > lim) continue;
      const nk = key(ni, nj); if (closed.has(nk)) continue;
      const d = ROAD_G * (di && dj ? 1.414 : 1), h2 = gh(ni, nj);
      let m = 1 + 3 * Math.abs(h2 - h1) / d + (h2 < RIVER_BANK_HEIGHT - 0.05 ? 10 : 0);
      for (const a of avoid) if (Math.hypot(ni * ROAD_G - a.x, nj * ROAD_G - a.z) < a.r) { m += 12; break; }
      const ng = g0 + d * m;
      if (ng < (g.get(nk) ?? Infinity)) { g.set(nk, ng); par.set(nk, k); open.push(ng + Math.hypot(gi - ni, gj - nj) * ROAD_G, nk); }
    }
  }
  if (!closed.has(gk)) return null;
  const path = [];
  for (let k = gk; k !== undefined; k = par.get(k)) { const [i, j] = dec(k); path.push({ x: i * ROAD_G, z: j * ROAD_G }); if (k === sk) break; }
  return path.reverse();
}
export function chaikin(p, n) {
  for (let it = 0; it < n; it++) {
    const o = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      o.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    o.push(p[p.length - 1]); p = o;
  }
  return p;
}
export function resample(p, step) {
  const out = [{ x: p[0].x, z: p[0].z }]; let need = step;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); let pos = 0;
    while (L - pos >= need) { pos += need; out.push({ x: a.x + (b.x - a.x) * pos / L, z: a.z + (b.z - a.z) * pos / L }); need = step; }
    need -= L - pos;
  }
  const last = p[p.length - 1], q = out[out.length - 1];
  if (Math.hypot(last.x - q.x, last.z - q.z) > 0.5) out.push({ x: last.x, z: last.z });
  return out;
}
// Traça a estrada, suaviza e coloca ponte onde ela cruza água
export function makeRoadPath(S, E, avoid) {
  const raw = roadAStar(S, E, avoid);
  const pts = resample(chaikin(raw ? [S, ...raw.slice(1, -1), E] : [S, E], 3), 4);
  const wet = pts.map(q => worldHeight(q.x, q.z) < RIVER_BANK_HEIGHT - 0.05);
  const runs = [], bridges = [];
  let cur = [], i = 0;
  while (i < pts.length) {
    if (!wet[i]) { cur.push(pts[i]); i++; continue; }
    let j = i; while (j + 1 < pts.length && wet[j + 1]) j++;
    const s = Math.max(0, i - 1), e = Math.min(pts.length - 1, j + 1);
    if (!cur.length) cur.push(pts[s]);
    runs.push(cur);
    const dx = pts[e].x - pts[s].x, dz = pts[e].z - pts[s].z, L = Math.hypot(dx, dz) || 1;
    bridges.push({ t: 'bridge', x: (pts[s].x + pts[e].x) / 2, z: (pts[s].z + pts[e].z) / 2, yaw: Math.atan2(dx / L, dz / L), len: L + 3 });
    cur = [pts[e]]; i = e + 1;
  }
  runs.push(cur);
  return { pts, runs, bridges };
}

export function addSegToGrid(sg) {
  const pad = sg.hw + 3;
  const i0 = Math.floor((Math.min(sg.x0, sg.x1) - pad) / CHUNK_SIZE), i1 = Math.floor((Math.max(sg.x0, sg.x1) + pad) / CHUNK_SIZE);
  const j0 = Math.floor((Math.min(sg.z0, sg.z1) - pad) / CHUNK_SIZE), j1 = Math.floor((Math.max(sg.z0, sg.z1) + pad) / CHUNK_SIZE);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const k = i + ',' + j; if (!state.roadGrid.has(k)) state.roadGrid.set(k, []);
    state.roadGrid.get(k).push(sg);
  }
}
export function putWorldItem(it) {
  const k = Math.floor(it.x / CHUNK_SIZE) + ',' + Math.floor(it.z / CHUNK_SIZE);
  if (!state.worldItems.has(k)) state.worldItems.set(k, []);
  state.worldItems.get(k).push(it);
}
export function onRoad(wx, wz) {
  const l = state.roadGrid.get(Math.floor(wx / CHUNK_SIZE) + ',' + Math.floor(wz / CHUNK_SIZE));
  return !!l && l.some(sg => distSeg(wx, wz, sg) < sg.hw + 2.5);
}
export function registerEdge(e) {
  for (const run of e.runs) for (let i = 0; i < run.length - 1; i++)
    addSegToGrid({ x0: run[i].x, z0: run[i].z, x1: run[i + 1].x, z1: run[i + 1].z, hw: ROAD_HW });
  for (const b of e.bridges) {
    putWorldItem(b);
    state.roadBridges.push({ cx: b.x, cz: b.z, dx: Math.sin(b.yaw), dz: Math.cos(b.yaw), len: b.len });
  }
}

export const _signMats = new Map();
export function signMat(name) {
  if (_signMats.has(name)) return _signMats.get(name);
  let m;
  if (typeof document !== 'undefined' && document.createElement) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const cx = cv.getContext('2d');
    cx.fillStyle = '#e3cf9c'; cx.fillRect(0, 0, 256, 64);
    cx.strokeStyle = '#5b3d24'; cx.lineWidth = 6; cx.strokeRect(3, 3, 250, 58);
    cx.fillStyle = '#3b2614'; cx.font = 'bold 30px sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillText(name, 128, 34);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
  } else m = MM(0xe3cf9c);
  _signMats.set(name, m);
  return m;
}
export function buildSign(it) {
  const g = new THREE.Group(), y = worldHeight(it.x, it.z); g.position.set(it.x, y, it.z);
  g.add(boxM(0.18, 3.4, 0.18, POST_MAT, 0, 1.7, 0));
  it.arms.forEach((a, i) => {
    const arm = new THREE.Group(); arm.position.y = 3.0 - i * 0.5; arm.rotation.y = Math.atan2(-a.dz, a.dx);
    arm.add(boxM(1.8, 0.4, 0.08, signMat(a.name), 1.0, 0, 0));
    g.add(arm);
  });
  return g;
}
export function buildInnExtras(g, it) {
  const gp = localToWorld(it, 0, it.d / 2), gd = worldHeight(gp.x, gp.z);
  g.add(boxM(0.12, 3.2, 0.12, POST_MAT, it.w * 0.42, gd + 1.6, it.d / 2 + 1.3));
  g.add(boxM(1.2, 0.8, 0.08, MM(0xd9b45a), it.w * 0.42, gd + 2.7, it.d / 2 + 1.3));
  g.add(boxM(0.9, 0.9, 0.9, CRATE_MAT, -it.w * 0.3, gd + 0.45, it.d / 2 + 1.0));
  g.add(boxM(0.7, 0.7, 0.7, CRATE_MAT, -it.w * 0.3 + 1.0, gd + 0.35, it.d / 2 + 0.9));
}
export function addWorldItemsToChunk(group, cx, cz) {
  const list = state.worldItems.get(cx + ',' + cz); if (!list) return;
  for (const it of list) {
    if (it.t === 'bridge') group.add(buildBridge(it));
    else if (it.t === 'sign') group.add(buildSign(it));
    else if (it.t === 'inn') group.add(buildHouse(it, it.stone));
  }
}
export function nearInn(wx, wz) {
  return !!state.roadNet && state.roadNet.innList.some(i => Math.hypot(wx - i.x, wz - i.z) < i.R + 2);
}

export function buildRoadNetwork(cities) {
  state.roadGrid = new Map(); state.worldItems = new Map(); state.roadBridges = []; _hc.clear();
  const net = { edges: [], forks: [], innList: [] }; state.roadNet = net; state.poiIdx = { fork: -1, inn: -1 };
  if (cities.length < 2) return;
  const rng = makeRng(seedHash() ^ 0x70ad5), S = BUILDING_SCALE;
  const gateFor = (c, to) => c.gates.reduce((b, g) => Math.hypot(g.x - to.x, g.z - to.z) < Math.hypot(b.x - to.x, b.z - to.z) ? g : b);
  const avoidFor = (...skip) => cities.filter(c => !skip.includes(c)).map(c => ({ x: c.x, z: c.z, r: c.radius + 8 }));

  // 1) Ligação garantida entre todas as cidades: árvore geradora mínima
  const inT = new Set([0]), mstPairs = new Set();
  while (inT.size < cities.length) {
    let best = null;
    for (const i of inT) for (let j = 0; j < cities.length; j++) {
      if (inT.has(j)) continue;
      const d = Math.hypot(cities[i].x - cities[j].x, cities[i].z - cities[j].z);
      if (!best || d < best.d) best = { i, j, d };
    }
    inT.add(best.j); mstPairs.add(best.i + '-' + best.j);
    const a = cities[best.i], b = cities[best.j];
    const road = makeRoadPath(gateFor(a, b), gateFor(b, a), avoidFor(a, b));
    const e = { a, b, ...road, main: true }; net.edges.push(e); registerEdge(e);
  }

  // 2) Bifurcações: ramais que saem de uma estrada existente rumo a outra cidade (escolha de caminho)
  const extra = [];
  for (let i = 0; i < cities.length; i++) for (let j = i + 1; j < cities.length; j++)
    if (!mstPairs.has(i + '-' + j)) extra.push({ a: cities[i], b: cities[j], d: Math.hypot(cities[i].x - cities[j].x, cities[i].z - cities[j].z) });
  extra.sort((p, q) => p.d - q.d);
  const hosts = net.edges.filter(e => e.main);
  for (const pr of extra) {
    if (net.forks.length >= 3) break;
    for (const target of [pr.b, pr.a]) {
      let best = null;
      for (const h of hosts) {
        if (h.a === target || h.b === target) continue;
        for (const run of h.runs) for (let k = 4; k < run.length - 4; k++) {
          const p = run[k];
          if (cities.some(c => Math.hypot(p.x - c.x, p.z - c.z) < c.radius + 30)) continue;
          if (net.forks.some(f => Math.hypot(p.x - f.x, p.z - f.z) < 70)) continue;
          const d = Math.hypot(p.x - target.x, p.z - target.z);
          if (d >= 80 && (!best || d < best.d)) best = { h, run, k, p, d };
        }
      }
      if (!best) continue;
      const J = best.p, T = gateFor(target, J);
      const road = makeRoadPath(J, T, avoidFor(target));
      const e = { a: null, b: target, ...road, main: false }; net.edges.push(e); registerEdge(e);
      const dir = (arr, k, sgn) => { const q = arr[Math.max(0, Math.min(arr.length - 1, k + sgn * 4))], l = Math.hypot(q.x - J.x, q.z - J.z) || 1; return { dx: (q.x - J.x) / l, dz: (q.z - J.z) / l }; };
      const fw = dir(best.run, best.k, 1), bw = dir(best.run, best.k, -1), br = dir(road.runs[0], 0, 1);
      const side = Math.sign(-fw.dz * br.dx + fw.dx * br.dz) || 1;   // lado do ramal em relação à estrada
      const pos = { x: J.x + (-fw.dz) * side * (ROAD_HW + 1.2), z: J.z + fw.dx * side * (ROAD_HW + 1.2) };
      const sign = { t: 'sign', x: pos.x, z: pos.z, arms: [
        { ...fw, name: best.h.b.name }, { ...bw, name: best.h.a.name }, { ...br, name: target.name }] };
      putWorldItem(sign);
      net.forks.push({ x: J.x, z: J.z, sign });
      break;
    }
  }

  // 3) Estalagens à beira das estradas longas
  const placeInn = (e, force) => {
    const ground = e.runs.flat();
    if (ground.length < 40) return false;
    for (let tries = 0; tries < 14; tries++) {
      const k = Math.floor(ground.length * (0.3 + rng() * 0.4)), p = ground[k], q = ground[Math.min(ground.length - 1, k + 2)], r0 = ground[Math.max(0, k - 2)];
      const l = Math.hypot(q.x - r0.x, q.z - r0.z) || 1, tx = (q.x - r0.x) / l, tz = (q.z - r0.z) / l;
      const side = rng() < 0.5 ? 1 : -1, nx = -tz * side, nz = tx * side;
      const w = 9 * S, d = 7 * S, off = ROAD_HW + 1.2 + d / 2, R = Math.hypot(w, d) / 2;
      const x = p.x + nx * off, z = p.z + nz * off, yaw = Math.atan2(-nx, -nz);
      const co = Math.cos(yaw), si = Math.sin(yaw);
      let lo = Infinity, hi = -Infinity;
      for (const [sx, sz] of [[-1,-1],[1,-1],[1,1],[-1,1],[0,0]]) {
        const lx = sx * w / 2, lz = sz * d / 2, h = worldHeight(x + lx * co + lz * si, z - lx * si + lz * co);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      if (lo < RIVER_BANK_HEIGHT - 0.05 || hi - lo > 2.2 * S) continue;
      const segs = state.roadGrid.get(Math.floor(x / CHUNK_SIZE) + ',' + Math.floor(z / CHUNK_SIZE)) || [];
      if (segs.some(sg => distSeg(x, z, sg) < sg.hw + R * 0.7)) continue;
      if (cities.some(c => Math.hypot(x - c.x, z - c.z) < c.radius + R + 5)) continue;
      if (net.forks.some(f => Math.hypot(x - f.x, z - f.z) < R + 25)) continue;
      if (net.innList.some(i => Math.hypot(x - i.x, z - i.z) < 80)) continue;
      const ri = riverInfoAt(x, z);
      const inn = { t: 'inn', x, z, yaw, w, d, R, hall: true, floors: 2, wallH: 3.6 * S, roofH: 2.4 * S, ci: Math.floor(rng() * 6), chim: true, stone: !!ri && ri.D < 80 };
      putWorldItem(inn); net.innList.push({ x, z, R, px: p.x, pz: p.z });   // px/pz: ponto da estrada em frente
      return true;
    }
    return false;
  };
  for (const e of net.edges) { if (e.runs.flat().length > 60 && rng() < 0.3) placeInn(e, false); }
  if (!net.innList.length) for (const e of [...net.edges].sort((p, q) => q.pts.length - p.pts.length)) if (placeInn(e, true)) break;

  // 4) Casas que ficaram no caminho de uma estrada são removidas da cidade
  for (const c of cities) {
    c.items = c.items.filter(it => {
      if (it.t !== 'house') return true;
      const R = Math.hypot(it.w, it.d) * 0.5, ci = Math.floor(it.x / CHUNK_SIZE), cj = Math.floor(it.z / CHUNK_SIZE);
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++)
        for (const sg of state.roadGrid.get(i + ',' + j) || []) if (distSeg(it.x, it.z, sg) < sg.hw + R * 0.6) return false;
      return true;
    });
    c.houseCount = c.items.filter(i => i.t === 'house').length;
  }
}
export function teleportPOI(kind) {
  const net = state.roadNet, note = document.getElementById('cityNote');
  const list = net ? (kind === 'fork' ? net.forks : net.innList) : [];
  if (!list.length) { note.textContent = kind === 'fork' ? 'Nenhuma bifurcação nesta seed.' : 'Nenhuma estalagem nesta seed.'; return; }
  const idx = (state.poiIdx[kind] + 1) % list.length; state.poiIdx[kind] = idx;
  const p = list[idx], px = kind === 'fork' ? p.x : p.px, pz = kind === 'fork' ? p.z : p.pz;
  state.playerPos.set(px, 0, pz);
  state.playerPos.y = worldHeight(px, pz);
  updateStreaming(Infinity);
  note.textContent = (kind === 'fork' ? 'Bifurcação' : 'Estalagem') + ` ${idx + 1}/${list.length}`;
}
