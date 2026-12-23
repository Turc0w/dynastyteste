// streaming.js — Carregamento/descarregamento de chunks ao redor do jogador
import { disposeChunk } from './merge.js';
import { buildChunk } from './chunks.js';
import { CHUNK_SIZE, MAX_LOADED_CHUNKS, STREAM_RADIUS, state } from './config.js';
import { chunkKey } from './util.js';

/* ============================================================
   STREAMING
   ============================================================ */
export function updateStreaming(budget = 2) {
  const px = state.playerPos.x, pz = state.playerPos.z;
  const ccx = Math.floor(px / CHUNK_SIZE), ccz = Math.floor(pz / CHUNK_SIZE);

  const missing = [];
  for (let dz = -STREAM_RADIUS; dz <= STREAM_RADIUS; dz++) {
    for (let dx = -STREAM_RADIUS; dx <= STREAM_RADIUS; dx++) {
      const cx = ccx + dx, cz = ccz + dz;
      const entry = state.chunks.get(chunkKey(cx, cz));
      if (entry) entry.lastUsed = performance.now();
      else missing.push({ cx, cz, d: dx * dx + dz * dz });
    }
  }
  missing.sort((a, b) => a.d - b.d);
  for (let i = 0; i < missing.length && i < budget; i++) {
    const { cx, cz } = missing[i];
    const group = buildChunk(cx, cz);
    state.scene.add(group);
    state.chunks.set(chunkKey(cx, cz), { group, cx, cz, lastUsed: performance.now() });
  }

  const loaded = [...state.chunks.entries()];
  if (loaded.length > MAX_LOADED_CHUNKS) {
    loaded.sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    const toRemove = loaded.slice(0, loaded.length - MAX_LOADED_CHUNKS);
    for (const [key, entry] of toRemove) {
      state.scene.remove(entry.group);
      disposeChunk(entry.group);
      state.chunks.delete(key);
    }
  }
}
