// world.js — Reset do mundo / reconstrução de chunks
import { disposeChunk } from './merge.js';
import { collectCities } from './cities.js';
import { SEA_LEVEL, state } from './config.js';
import { updateStreaming } from './streaming.js';
import { rebuildRivers, worldHeight } from './terrain.js';
import { ensureWaterPlane } from './water.js';

/* ============================================================
   RESET DE MUNDO
   ============================================================ */
export function clearChunks() {
  for (const [, entry] of state.chunks) {
    state.scene.remove(entry.group);
    disposeChunk(entry.group);
  }
  state.chunks.clear();
}
export function clearPlacedObjects() {
  for (const o of state.placedObjects) {
    state.placedGroup.remove(o);
    o.traverse(c => {
      if (c.geometry) c.geometry.dispose();
      if (c.material) {
        if (Array.isArray(c.material)) c.material.forEach(m => m.dispose());
        else c.material.dispose();
      }
    });
  }
  state.placedObjects = [];
}
export function rebuildChunks() {
  clearChunks();
  updateStreaming(Infinity);
}
export function resetWorld() {
  clearChunks();
  clearPlacedObjects();
  rebuildRivers();            // rios primeiro: o spawn depende deles
  state.cityCache = new Map();
  state.cityList = collectCities();
  state.cityIdx = -1;
  const rn = state.roadNet;
  document.getElementById('cityNote').textContent = state.cityList.length + ' cidades · ' + (rn ? rn.edges.length : 0) + ' estradas · ' + (rn ? rn.forks.length : 0) + ' bifurcações · ' + (rn ? rn.innList.length : 0) + ' estalagens.';

  // Nasce em terra firme, fora da vala do rio
  state.playerPos.set(0, 0, 0);
  let tries = 0;
  while (worldHeight(state.playerPos.x, state.playerPos.z) <= SEA_LEVEL + 0.3 && tries < 400) {
    state.playerPos.x += 4;
    tries++;
  }
  state.playerPos.y = worldHeight(state.playerPos.x, state.playerPos.z);
  state.player.position.copy(state.playerPos);

  ensureWaterPlane();
  updateStreaming(Infinity);
}
