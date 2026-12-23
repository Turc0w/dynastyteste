/* main.js - ponto de entrada: monta cena e mostra o menu inicial */
import { initScene } from './scene.js';
import { bindControls } from './controls.js';
import { bindUI } from './ui.js';
import { resetWorld } from './world.js';
import { animate } from './loop.js';
import './camera.js';                       // registra os atalhos Ctrl+1 / Ctrl+2
import { initSave, initSaveReset, applyPendingSave } from './save.js';
import { initNpcs } from './npcs.js';
import { initDialog } from './dialog.js';
import { initPlayerModel } from './player-model.js';
import { initDayNight } from './daynight.js';
import { initMinimap } from './minimap.js';
import { initMenu } from './menu.js';
import { state } from './config.js';

initScene();
bindControls();
bindUI();
initDayNight();
initMinimap();
initSave(); // lê save existente (se houver) para state.pendingSave

// Menu inicial: o jogo só começa ao confirmar no modo "Único jogador" ou coop.
initMenu({
  onStartGame(character, net) {
    if (state.gameStarted) return;
    state.gameStarted = true;
    state.menuActive = false;
    state.character = character || state.character;

    // Em coop, a seed da sala vem do servidor/menu e deve prevalecer.
    const s = state.pendingSave;
    if (!state.netEnabled && s && s.seed) {
      state.worldSeed = s.seed;
      const seedInput = document.getElementById('seedInput');
      if (seedInput) seedInput.value = s.seed;
    }

    resetWorld();
    applyPendingSave({ keepCharacter: true }); // aplica posição/tempo do save, mantendo personagem escolhido
    animate();

    // Recursos que dependem do mundo já criado
    initSaveReset();
    initNpcs();
    initDialog();                 // conversa com NPCs (F) — conteúdo em dialogues.js
    initPlayerModel();

    // garante nome no HUD após iniciar
    const nameEl = document.getElementById('hudCharName');
    if (nameEl) nameEl.textContent = state.character?.name || 'Viajante';
  }
});
