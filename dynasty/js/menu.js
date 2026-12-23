/* menu.js - Tela inicial, criação/seleção de personagem e fluxo de início */
import { state } from './config.js';
import { createCoopRoom, joinCoopRoom, getSavedServerUrl, saveServerUrl } from './net.js';

const CHAR_KEY = 'dynasty_character_v1';

function loadCharacter() {
  try { return JSON.parse(localStorage.getItem(CHAR_KEY) || 'null'); } catch { return null; }
}
function saveCharacter(data) {
  try { localStorage.setItem(CHAR_KEY, JSON.stringify(data)); } catch {}
}

function qs(id) { return document.getElementById(id); }
function show(el) { if (el) el.hidden = false; }
function hide(el) { if (el) el.hidden = true; }

export function initMenu({ onStartGame }) {
  const menu = qs('mainMenu');
  const charScreen = qs('charScreen');
  const coopScreen = qs('coopScreen');
  const hud = document.querySelector('.hud');
  const panel = document.querySelector('.panel');
  const footer = document.querySelector('.footer');
  const nameInput = qs('charName');
  const colorInput = qs('charColor');
  const avatar = qs('charAvatar');
  const previewName = qs('charPreviewName');
  const slots = () => Array.from(document.querySelectorAll('.char-slot'));
  let selectedSlot = 0;

  // estado inicial: mostra menu, esconde jogo UI
  show(menu); hide(charScreen); hide(coopScreen);
  if (hud) hud.style.display = 'none';
  if (panel) panel.style.display = 'none';
  if (footer) footer.style.display = 'none';

  // carrega personagem salvo (ou vindo do save do jogo)
  const saved = loadCharacter() || state.pendingSave?.character || null;
  if (saved) {
    if (nameInput) nameInput.value = saved.name || '';
    if (colorInput) colorInput.value = saved.color || '#4aa3ff';
    selectedSlot = Number.isFinite(saved.slot) ? saved.slot : 0;
  }
  function getCharacter() {
    const name = (nameInput?.value || '').trim() || 'Viajante';
    const color = colorInput?.value || '#4aa3ff';
    return { name, color, slot: selectedSlot };
  }
  function syncAvatar() {
    const { color, name } = getCharacter();
    if (avatar) {
      avatar.style.background = `linear-gradient(180deg, ${color}, #1a2540)`;
      const initial = avatar.querySelector('.char-avatar-initial');
      if (initial) initial.textContent = name.charAt(0).toUpperCase() || 'V';
    }
    if (previewName) previewName.textContent = name;
    // espelha no coop
    const coopName = qs('coopName'); if (coopName && !coopName.dataset.touched) coopName.value = name;
    const coopColor = qs('coopColor'); if (coopColor && !coopColor.dataset.touched) coopColor.value = color;
  }
  function syncSlots() {
    slots().forEach((s, i) => s.classList.toggle('active', i === selectedSlot));
  }
  if (nameInput) nameInput.addEventListener('input', syncAvatar);
  if (colorInput) colorInput.addEventListener('input', syncAvatar);
  slots().forEach((s, i) => s.addEventListener('click', () => { selectedSlot = i; syncSlots(); syncAvatar(); }));
  syncAvatar();
  syncSlots();

  // música placeholder (sem arquivo real por enquanto)
  const musicBtn = qs('btnMusicToggle');
  const music = qs('bgMusic');
  let musicOn = false;
  function setMusic(on) {
    musicOn = on;
    if (musicBtn) {
      musicBtn.classList.toggle('active', on);
      musicBtn.setAttribute('aria-pressed', String(on));
      musicBtn.innerHTML = `<span class="btn-icon">♪</span>${on ? 'Música: ligada (placeholder)' : 'Música: desligada'}`;
    }
    if (music) {
      // Placeholder: quando um arquivo for definido em music.src, isto tocará.
      if (on && music.getAttribute('src')) { music.play().catch(() => {}); }
      else { music.pause(); }
    }
  }
  if (musicBtn) musicBtn.addEventListener('click', () => setMusic(!musicOn));
  setMusic(false);

  function showNotice(msg) {
    const n = qs('menuNotice');
    if (!n) return;
    n.textContent = msg;
    n.hidden = false;
    clearTimeout(n._t);
    n._t = setTimeout(() => { n.hidden = true; }, 2600);
  }

  function startWithCharacter(character, net = null) {
    saveCharacter(character);
    state.character = character;
    hide(charScreen); hide(menu); hide(coopScreen);
    if (hud) hud.style.display = '';
    if (panel) panel.style.display = '';
    if (footer) footer.style.display = '';
    const nameEl = qs('hudCharName');
    if (nameEl) nameEl.textContent = character.name;
    if (typeof onStartGame === 'function') onStartGame(character, net);
  }

  // navegação
  qs('btnSinglePlayer').addEventListener('click', () => { hide(menu); show(charScreen); syncAvatar(); });
  qs('btnBackMenu').addEventListener('click', () => { hide(charScreen); show(menu); });
  qs('btnBackMenuFromCoop').addEventListener('click', () => { hide(coopScreen); show(menu); });

  qs('btnOptions').addEventListener('click', () => showNotice('Opções em desenvolvimento. Em breve!'));
  qs('btnCredits').addEventListener('click', () => showNotice('Créditos em desenvolvimento. Em breve!'));

  // Coop (online)
  qs('btnCoop').addEventListener('click', () => {
    hide(menu); show(coopScreen);
    const coopName = qs('coopName'); if (coopName) coopName.value = (nameInput?.value || '').trim() || 'Viajante';
    const coopColor = qs('coopColor'); if (coopColor) coopColor.value = colorInput?.value || '#4aa3ff';
    const coopSeed = qs('coopSeed'); if (coopSeed && !coopSeed.value) coopSeed.value = state.worldSeed || 'dynasty-001';
    const coopServer = qs('coopServer'); if (coopServer) coopServer.value = getSavedServerUrl();
    const st = qs('coopStatus'); if (st) st.textContent = 'Status: pronto para conectar (informe a URL do servidor online).';
  });

  const coopNameInput = qs('coopName');
  const coopColorInput = qs('coopColor');
  if (coopNameInput) coopNameInput.addEventListener('input', () => { coopNameInput.dataset.touched = '1'; });
  if (coopColorInput) coopColorInput.addEventListener('input', () => { coopColorInput.dataset.touched = '1'; });

  function setCoopStatus(msg, isError = false) {
    const st = qs('coopStatus');
    if (!st) return;
    st.textContent = msg;
    st.style.borderColor = isError ? '#a85a5a' : '#3a4f78';
    st.style.color = isError ? '#ffd6d6' : '#cfe0ff';
  }

  function getServerUrl() {
    const raw = (qs('coopServer')?.value || '').trim();
    const url = saveServerUrl(raw || window.location.origin);
    const input = qs('coopServer'); if (input) input.value = url;
    return url;
  }

  async function handleCreateRoom() {
    try {
      setCoopStatus('Criando sala online...');
      const serverUrl = getServerUrl();
      const name = (qs('coopName')?.value || '').trim() || 'Viajante';
      const color = qs('coopColor')?.value || '#4aa3ff';
      const seed = (qs('coopSeed')?.value || '').trim() || (state.worldSeed || 'dynasty-001');
      const data = await createCoopRoom({ name, color, seed, serverUrl });
      state.worldSeed = data.seed || seed;
      const seedInput = document.getElementById('seedInput'); if (seedInput) seedInput.value = state.worldSeed;
      startWithCharacter({ name, color, slot: selectedSlot }, { mode: 'host', room: data.room, seed: state.worldSeed, serverUrl });
      showNotice(`Sala criada: ${data.room}. Compartilhe este código.`);
    } catch (e) {
      setCoopStatus('Erro ao criar sala: ' + (e.message || e), true);
    }
  }

  async function handleJoinRoom() {
    try {
      const room = (qs('coopRoomCode')?.value || '').trim().toUpperCase();
      if (!room) { setCoopStatus('Informe o código da sala para entrar.', true); return; }
      setCoopStatus('Entrando na sala online...');
      const serverUrl = getServerUrl();
      const name = (qs('coopName')?.value || '').trim() || 'Viajante';
      const color = qs('coopColor')?.value || '#4aa3ff';
      const data = await joinCoopRoom({ room, name, color, serverUrl });
      state.worldSeed = data.seed || state.worldSeed;
      const seedInput = document.getElementById('seedInput'); if (seedInput) seedInput.value = state.worldSeed;
      startWithCharacter({ name, color, slot: selectedSlot }, { mode: 'join', room: data.room, seed: state.worldSeed, serverUrl });
      showNotice(`Conectado à sala ${data.room}.`);
    } catch (e) {
      setCoopStatus('Erro ao entrar na sala: ' + (e.message || e), true);
    }
  }

  qs('btnCreateRoom').addEventListener('click', handleCreateRoom);
  qs('btnJoinRoom').addEventListener('click', handleJoinRoom);

  // iniciar jogo (modo único jogador)
  qs('btnStartGame').addEventListener('click', () => {
    const character = getCharacter();
    startWithCharacter(character, null);
  });

  // expõe para que o HUD possa mostrar o nome ao carregar direto (futuro)
  state.character = saved || { name: 'Viajante', color: '#4aa3ff', slot: 0 };
}
