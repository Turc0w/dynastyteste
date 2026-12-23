/* hud.js - HUD de debug */
import { citiesAround } from './cities.js';
import { CHUNK_SIZE, SEA_LEVEL, state } from './config.js';

/* ============================================================
   HUD
   ============================================================ */
export function updateHUD() {
  const px = state.playerPos.x, pz = state.playerPos.z;
  const cx = Math.floor(px / CHUNK_SIZE), cz = Math.floor(pz / CHUNK_SIZE);
  document.getElementById('hudSeed').textContent = state.worldSeed;
  const nameEl = document.getElementById('hudCharName');
  if (nameEl) nameEl.textContent = state.character?.name || '-';
  const roomEl = document.getElementById('hudRoom');
  if (roomEl) roomEl.textContent = state.netRoom || '—';
  const netEl = document.getElementById('hudNet');
  if (netEl) netEl.textContent = state.netStatus || (state.netEnabled ? 'coop' : 'offline');
  document.getElementById('hudPos').textContent = `${px.toFixed(0)}, ${state.playerPos.y.toFixed(1)}, ${pz.toFixed(0)}`;
  document.getElementById('hudChunk').textContent = `${cx}, ${cz}`;
  document.getElementById('hudLoaded').textContent = state.chunks.size;
  document.getElementById('hudRivers').textContent = state.rivers.length;
  let cityTxt = '-';
  for (const c of citiesAround(px, pz)) if (Math.hypot(px - c.x, pz - c.z) < c.radius + 10) { cityTxt = c.name + ' (' + c.houseCount + ')'; break; }
  document.getElementById('hudCity').textContent = cityTxt;
  const y = state.playerPos.y;
  document.getElementById('hudLevel').textContent = y > SEA_LEVEL ? `terra (${y.toFixed(1)})` : `água (${y.toFixed(1)})`;
  document.getElementById('hudSpeed').textContent = state.speedMultiplier + '×';
}
