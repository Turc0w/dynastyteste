// npcs.js — NPCs: rotinas, nomes e API
import * as THREE from 'three';
import { localToWorld } from './cities.js';
import { nearColliders, pushOutColliders } from './colliders.js';
import { CHUNK_SIZE, state } from './config.js';
import { seedHash, worldHeight } from './terrain.js';
import { chunkKey, clamp, hash2, makeRng } from './util.js';

/* ============================================================
   NPCs (um grupo por cidade, com rotina entre pontos de interesse)
   ============================================================ */
export function initNpcs() {
  const SPEED = 1.6, ARRIVE = 0.7, STUCK_SECS = 3;
  const FIRST = ['Ara','Bran','Cael','Dara','Edric','Fen','Gala','Hanna','Iris','Joren','Kael','Lira','Marek','Nira','Oren','Pia','Quen','Rhea','Soren','Tala','Ulric','Vera','Wend','Yara','Zeno'];
  const LAST = ['do Vale','Ferreiro','Moleiro','Tecelão','da Colina','Barqueiro','Lenhador','do Moinho','Pastor','da Ponte','Carvoeiro','Oleiro'];
  const ROLES = ['morador','artesão','pescador','lavrador','mercador'];            // ← futuras funções
  const MAT = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, emissive: 0x20242a, metalness: 0.5, roughness: 0.4 });   // prata
  const BODY = new THREE.CylinderGeometry(0.26, 0.32, 1.1, 10), HEAD = new THREE.SphereGeometry(0.22, 10, 8);
  const pick = (rng, a) => a[Math.floor(rng() * a.length)];
  const toWorld = (c, lx, lz) => ({ x: c.x + c.u.x * lx + c.v.x * lz, z: c.z + c.u.z * lx + c.v.z * lz });
  const toLocal = (c, p) => ({ lx: (p.x - c.x) * c.u.x + (p.z - c.z) * c.u.z, lz: (p.x - c.x) * c.v.x + (p.z - c.z) * c.v.z });
  const ring = (c, ang) => { const r = Math.max(3, c.plazaR * 0.6); return { x: c.x + Math.cos(ang) * r, z: c.z + Math.sin(ang) * r }; };
  const plazaPoi = (c, kind, ang) => ({ kind, ...ring(c, ang), axis: 'plaza', ang });

  // API pública para implementações futuras (diálogo, comércio, missões...)
  const api = window.NPC = {
    all: [],
    hooks: { onArrive(npc, poi) {}, onInteract(npc, player) {} },   // ← preencha aqui
    nearest(pos, r = 3) {
      let best = null, bd = r;
      for (const n of api.all) { const d = Math.hypot(n.x - pos.x, n.z - pos.z); if (d < bd) { bd = d; best = n; } }
      return best;
    },
  };

  // Pontos de interesse da cidade: portas das casas (frente), cais ou poço/praça
  function makePOIs(c) {
    const homes = [], dockIt = c.items.find(i => i.t === 'dock');
    for (const it of c.items) if (it.t === 'house') {
      const P = { x: it.x + Math.sin(it.yaw) * (it.d / 2 + 1.2), z: it.z + Math.cos(it.yaw) * (it.d / 2 + 1.2) };
      const { lx, lz } = toLocal(c, P), main = Math.abs(lz) < Math.abs(lx);
      const att = main ? toWorld(c, lx, 0) : toWorld(c, 0, lz);       // ponto na rua (eixo) de onde se chega à porta
      homes.push({ kind: 'home', ...P, att, axis: main ? 'main' : 'cross', side: Math.sign(main ? lx : lz) || 1, ang: Math.atan2(att.z - c.z, att.x - c.x) });
    }
    let dock = null;
    if (dockIt) {
      const P = localToWorld(dockIt, 0, -dockIt.len / 2 - 0.8), { lx } = toLocal(c, P), att = toWorld(c, lx, 0);
      dock = { kind: 'water', ...P, att, axis: 'main', side: Math.sign(lx) || 1, ang: Math.atan2(att.z - c.z, att.x - c.x) };
    }
    return { homes, dock };
  }
  // Caminho pelas ruas; entre ruas diferentes contorna a praça em arco (evita o poço)
  function pathBetween(c, a, b) {
    const pts = [];
    if (a.axis !== 'plaza') pts.push(a.att);
    if (!(a.axis !== 'plaza' && a.axis === b.axis && a.side === b.side)) {
      const d = Math.atan2(Math.sin(b.ang - a.ang), Math.cos(b.ang - a.ang)), n = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 6)));
      for (let i = 0; i <= n; i++) pts.push(ring(c, a.ang + d * i / n));
    }
    if (b.axis !== 'plaza') pts.push(b.att);
    pts.push({ x: b.x, z: b.z });
    return pts;
  }
  function label(name) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const g = cv.getContext('2d'); if (!g) return null;
    g.fillStyle = 'rgba(20,24,30,.65)'; g.fillRect(0, 12, 256, 40);
    g.fillStyle = '#e8ecf2'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 128, 32);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.scale.set(2.4, 0.6, 1); s.position.y = 2.1;
    return s;
  }

  function makeNpcs(c) {
    const rng = makeRng(hash2(Math.round(c.x), Math.round(c.z), seedHash() ^ 0x2c9)), P = makePOIs(c);
    if (!P.homes.length) return [];
    const jit = p => ({ ...p, x: p.x + (rng() - 0.5) * 1.2, z: p.z + (rng() - 0.5) * 1.2 });
    const out = [], count = clamp(Math.round(c.houseCount / 3), 2, 8);
    for (let i = 0; i < count; i++) {
      const hA = pick(rng, P.homes); let hB = pick(rng, P.homes);
      for (let t = 0; t < 6 && hB === hA && P.homes.length > 1; t++) hB = pick(rng, P.homes);
      // rotina: água (poço/cais) → casa → centro → outra casa → ...
      const route = [P.dock ? jit(P.dock) : plazaPoi(c, 'water', rng() * Math.PI * 2), jit(hA), plazaPoi(c, 'center', rng() * Math.PI * 2), jit(hB)];
      const cur = Math.floor(rng() * 4), name = pick(rng, FIRST) + ' ' + pick(rng, LAST);
      const mesh = new THREE.Group();
      const body = new THREE.Mesh(BODY, MAT); body.position.y = 0.75; body.castShadow = true;
      const head = new THREE.Mesh(HEAD, MAT); head.position.y = 1.5; head.castShadow = true;
      mesh.add(body, head);
      const lb = label(name); if (lb) mesh.add(lb);
      out.push({
        id: c.name + '-' + i, name, role: pick(rng, ROLES), city: c, route, cur, next: cur, path: [], pi: 0,
        rest: rng() * 6, x: route[cur].x, z: route[cur].z, yaw: rng() * 6.28, lx0: 0, lz0: 0, stuck: 0, skips: 0,
        rng: makeRng(hash2(i, Math.round(c.x), seedHash() ^ 0x77)), mesh, label: lb,
        // espaço para futuras implementações:
        data: { dialogue: { greeting: null, lines: [], tree: null }, inventory: [], flags: {} },
        interact(player) { api.hooks.onInteract(this, player); },
      });
    }
    return out;
  }

  function startLeg(n) {
    n.next = (n.cur + 1) % n.route.length;
    n.path = pathBetween(n.city, n.route[n.cur], n.route[n.next]); n.pi = 0; n.stuck = 0; n.lx0 = n.x; n.lz0 = n.z;
  }
  function arrive(n) { n.cur = n.next; n.path = []; n.rest = 4 + n.rng() * 8; api.hooks.onArrive(n, n.route[n.cur]); }
  function walk(n, dt) {
    const t = n.path[n.pi], dx = t.x - n.x, dz = t.z - n.z, d = Math.hypot(dx, dz);
    if (d < ARRIVE) { n.pi++; if (n.pi >= n.path.length) arrive(n); return false; }
    const s = Math.min(SPEED * dt, d); n.x += dx / d * s; n.z += dz / d * s;
    const q = { x: n.x, z: n.z }; pushOutColliders(q, nearColliders(q)); n.x = q.x; n.z = q.z;   // contorna casas, árvores e pedras
    let da = Math.atan2(dx, dz) - n.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); n.yaw += da * Math.min(1, dt * 8);
    n.stuck += dt;
    if (Math.hypot(n.x - n.lx0, n.z - n.lz0) > 0.6) { n.lx0 = n.x; n.lz0 = n.z; n.stuck = 0; }
    else if (n.stuck > STUCK_SECS) { n.x = t.x; n.z = t.z; n.pi++; n.stuck = 0; n.skips++; if (n.pi >= n.path.length) arrive(n); }
    return true;
  }
  function update(n, dt) {
    const p = state.playerPos, dist = Math.hypot(n.x - p.x, n.z - p.z);
    const loaded = state.chunks.has(chunkKey(Math.floor(n.x / CHUNK_SIZE), Math.floor(n.z / CHUNK_SIZE)));
    n.mesh.visible = loaded && dist < 220;
    if (!loaded) return;                                                // só se move onde o chunk está carregado
    let moving = false;
    if (n.rest > 0) { n.rest -= dt; if (n.rest <= 0) startLeg(n); }
    else if (n.pi < n.path.length) moving = walk(n, dt);
    n.mesh.position.set(n.x, worldHeight(n.x, n.z) + (moving ? Math.abs(Math.sin(performance.now() * 0.008)) * 0.06 : 0), n.z);
    n.mesh.rotation.y = n.yaw;
    if (n.label) n.label.visible = dist < 30;
  }

  let lastList = null, last = performance.now();
  function rebuild() {
    for (const n of api.all) {
      state.scene.remove(n.mesh);
      if (n.label) { n.label.material.map.dispose(); n.label.material.dispose(); }
    }
    api.all = [];
    for (const c of state.cityList) for (const n of makeNpcs(c)) { state.scene.add(n.mesh); n.mesh.visible = false; api.all.push(n); }
  }
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (state.cityList !== lastList) { lastList = state.cityList; rebuild(); }   // nova seed → novas cidades → novos NPCs
    for (const n of api.all) update(n, dt);
  }
  requestAnimationFrame(loop);
}
