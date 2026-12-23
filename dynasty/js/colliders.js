// colliders.js — Colisores de árvores, pedras, casas e estalagens
import * as THREE from 'three';
import { citiesAround, walkable } from './cities.js';
import { CHUNK_SIZE, state } from './config.js';
import { chunkKey, clamp } from './util.js';

/* ============================================================
   COLISORES (árvores, pedras, poços, casas e estalagens)
   ============================================================ */
export function buildColliders(group, cx, cz) {
  const out = [], ox = cx * CHUNK_SIZE, oz = cz * CHUNK_SIZE;
  const inChunk = it => it.x >= ox && it.x < ox + CHUNK_SIZE && it.z >= oz && it.z < oz + CHUNK_SIZE;
  const box = it => ({ x: it.x, z: it.z, hw: it.w / 2, hd: it.d / 2, c: Math.cos(it.yaw), s: Math.sin(it.yaw) });
  for (const o of group.children) {
    const p = o.userData.placeholder;
    if (p === 'tree') out.push({ x: o.position.x, z: o.position.z, r: 0.45 });              // só o tronco
    else if (p === 'rock') {
      const b = new THREE.Box3().setFromObject(o);
      out.push({ x: o.position.x, z: o.position.z, r: (b.max.x - b.min.x) * 0.4 });
    }
  }
  for (const c of citiesAround(ox + CHUNK_SIZE / 2, oz + CHUNK_SIZE / 2)) for (const it of c.items) {
    if (!inChunk(it)) continue;
    if (it.t === 'house') out.push(box(it));
    else if (it.t === 'well') out.push({ x: it.x, z: it.z, r: 1.1 });
  }
  for (const it of state.worldItems.get(cx + ',' + cz) || []) if (it.t === 'inn') out.push(box(it));
  return out;
}
export function nearColliders(pos) {
  const cx = Math.floor(pos.x / CHUNK_SIZE), cz = Math.floor(pos.z / CHUNK_SIZE), list = [];
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const e = state.chunks.get(chunkKey(cx + dx, cz + dz));
    if (e && e.group.userData.colliders) list.push(...e.group.userData.colliders);
  }
  return list;
}
export function pushOutColliders(pos, cols) {
  const PR = 0.5, ox = pos.x, oz = pos.z;   // PR = raio do jogador
  for (const k of cols) {
    if (k.r !== undefined) {                 // círculo
      const dx = pos.x - k.x, dz = pos.z - k.z, d = Math.hypot(dx, dz), min = k.r + PR;
      if (d >= min) continue;
      if (d > 1e-6) { pos.x += dx / d * (min - d); pos.z += dz / d * (min - d); } else pos.x += min;
    } else {                                 // retângulo orientado (prédio)
      const dx = pos.x - k.x, dz = pos.z - k.z;
      const lx = dx * k.c - dz * k.s, lz = dx * k.s + dz * k.c;
      const ex = lx - clamp(lx, -k.hw, k.hw), ez = lz - clamp(lz, -k.hd, k.hd), d = Math.hypot(ex, ez);
      if (d >= PR) continue;
      let px, pz;
      if (d > 1e-6) { px = ex / d * (PR - d); pz = ez / d * (PR - d); }
      else {                                 // dentro: sai pela face mais próxima
        const gx = k.hw - Math.abs(lx), gz = k.hd - Math.abs(lz);
        if (gx < gz) { px = (lx < 0 ? -1 : 1) * (gx + PR); pz = 0; } else { px = 0; pz = (lz < 0 ? -1 : 1) * (gz + PR); }
      }
      pos.x += px * k.c + pz * k.s;
      pos.z += -px * k.s + pz * k.c;
    }
  }
  if (state.riverCollision && !walkable(pos.x, pos.z)) { pos.x = ox; pos.z = oz; }   // não empurra para dentro d'água
}
