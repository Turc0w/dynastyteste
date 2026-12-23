/* save.js — Salvar/carregar jogo e botão de apagar o save */
import { state } from './config.js';
import { updateStreaming } from './streaming.js';
import { worldHeight } from './terrain.js';

/* ============================================================
   SALVAR JOGO (portas de casas e estalagens)
   ============================================================ */
export function initSave() {
  const KEY = 'dynasty_save_v1', REACH = 3.2;
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:50%;bottom:18%;transform:translateX(-50%);z-index:20;display:none;pointer-events:none;font:700 16px system-ui,sans-serif;color:#fff;text-shadow:0 1px 4px #000,0 0 8px #000';
  document.body.appendChild(el);
  let flashUntil = 0;

  // Porta = frente de casa (cidades) ou de estalagem
  const nearDoor = () => {
    const px = state.playerPos.x, pz = state.playerPos.z;
    const test = it => Math.hypot(px - (it.x + Math.sin(it.yaw) * it.d / 2), pz - (it.z + Math.cos(it.yaw) * it.d / 2)) < REACH;
    for (const c of state.cityList) for (const it of c.items) if (it.t === 'house' && test(it)) return true;
    for (const list of state.worldItems.values()) for (const it of list) if (it.t === 'inn' && test(it)) return true;
    return false;
  };

  setInterval(() => {
    if (performance.now() < flashUntil) return;
    el.textContent = 'Aperte E: Salvar Jogo';
    el.style.display = (!state.menuActive && nearDoor()) ? 'block' : 'none';
  }, 100);

  addEventListener('keydown', e => {
    if (state.menuActive) return;
    if (e.key.toLowerCase() !== 'e' || e.repeat || document.activeElement?.tagName === 'INPUT' || !nearDoor()) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ seed: state.worldSeed, x: state.playerPos.x, z: state.playerPos.z,
        yaw: state.camYaw, pitch: state.camPitch, dist: state.camDist, time: state.time, character: state.character || null }));
      el.textContent = 'Jogo salvo!';
    } catch { el.textContent = 'Não foi possível salvar'; }
    el.style.display = 'block'; flashUntil = performance.now() + 1500;
  });

  // Lê o save ao abrir (aplicado depois, quando o jogador iniciar pelo menu)
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s) state.pendingSave = s;
  } catch {}
}

export function applyPendingSave({ keepCharacter = false } = {}) {
  const s = state.pendingSave;
  if (!s) return;
  try {
    // Em coop, não "teleporta" o jogador para a posição salva (evita conflitos estranhos no teste)
    const allowPosition = !state.netEnabled;
    if (allowPosition && typeof s.x === 'number' && typeof s.z === 'number') {
      state.playerPos.set(s.x, worldHeight(s.x, s.z), s.z);
      state.player.position.copy(state.playerPos);
    }
    if (typeof s.yaw === 'number') state.camYaw = s.yaw;
    if (typeof s.pitch === 'number') state.camPitch = s.pitch;
    if (typeof s.dist === 'number') state.camDist = s.dist;
    if (typeof s.time === 'number') state.time = s.time;
    if (!keepCharacter && s.character) state.character = s.character;
    updateStreaming(Infinity);
  } catch (e) { console.warn('Falha ao aplicar save:', e); }
  state.pendingSave = null;
}

// Botão: apagar jogo salvo (2 cliques para confirmar)
export function initSaveReset() {
  const b = document.createElement('button');
  b.className = 'secondary'; b.textContent = 'Apagar jogo salvo';
  let armed = null;
  b.onclick = () => {
    if (!armed) {
      b.textContent = 'Clique de novo para apagar';
      armed = setTimeout(() => { armed = null; b.textContent = 'Apagar jogo salvo'; }, 3000);
      return;
    }
    clearTimeout(armed); armed = null;
    try { localStorage.removeItem('dynasty_save_v1'); b.textContent = 'Save apagado'; }
    catch { b.textContent = 'Falha ao apagar'; }
    setTimeout(() => { b.textContent = 'Apagar jogo salvo'; }, 1500);
  };
  document.querySelector('.panel').appendChild(b);
}
