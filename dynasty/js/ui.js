/* ui.js — Painel de debug (botões e sliders) */
import { teleportNextCity } from './cities.js';
import { state } from './config.js';
import { teleportPOI } from './roads.js';
import { clamp } from './util.js';
import { rebuildChunks, resetWorld } from './world.js';

/* ============================================================
   UI DE DEBUG
   ============================================================ */
export function bindUI() {
  document.getElementById('btnApplySeed').onclick = () => {
    const v = document.getElementById('seedInput').value.trim();
    if (!v) return;
    state.worldSeed = v;
    resetWorld();
  };
  document.getElementById('btnNewSeed').onclick = () => {
    state.worldSeed = 'dynasty-' + Math.random().toString(36).slice(2, 8);
    document.getElementById('seedInput').value = state.worldSeed;
    resetWorld();
  };
  document.getElementById('btnToggleGrid').onclick = () => {
    state.showChunkGrid = !state.showChunkGrid;
    rebuildChunks();
  };
  const btnRiverCol = document.getElementById('btnToggleRiverCol');
  btnRiverCol.onclick = () => {
    state.riverCollision = !state.riverCollision;
    btnRiverCol.classList.toggle('active', state.riverCollision);
  };

  const slider = document.getElementById('speedSlider');
  const valueEl = document.getElementById('speedValue');
  function applySpeed(v) {
    state.speedMultiplier = clamp(Math.round(v), 1, 100);
    slider.value = state.speedMultiplier;
    valueEl.textContent = state.speedMultiplier.toFixed(0) + '×';
  }
  slider.addEventListener('input', e => applySpeed(parseFloat(e.target.value)));
  document.getElementById('speedQuick1').onclick = () => applySpeed(1);
  document.getElementById('speedQuick10').onclick = () => applySpeed(10);
  document.getElementById('speedQuick50').onclick = () => applySpeed(50);
  document.getElementById('speedQuick100').onclick = () => applySpeed(100);
  applySpeed(1);

  const brushSlider = document.getElementById('brushSizeSlider');
  const brushValue = document.getElementById('brushSizeValue');
  brushSlider.addEventListener('input', e => {
    state.brushSize = clamp(parseInt(e.target.value, 10), 1, 30);
    brushValue.textContent = state.brushSize;
  });

  const btnTree = document.getElementById('btnBrushTree');
  const btnRock = document.getElementById('btnBrushRock');
  const btnOff = document.getElementById('btnBrushOff');
  const note = document.getElementById('brushNote');
  function setBrush(mode) {
    state.brushMode = mode;
    btnTree.classList.toggle('active', mode === 'tree');
    btnRock.classList.toggle('active', mode === 'rock');
    btnOff.classList.toggle('active', mode === null);
    note.textContent = mode === 'tree'
      ? 'Pincel de ÁRVORE ativo. Clique em terra firme para adicionar árvores.'
      : mode === 'rock'
        ? 'Pincel de PEDRA ativo. Clique em terra firme para adicionar pedras.'
        : 'Pincel desligado.';
  }
  btnTree.onclick = () => setBrush('tree');
  btnRock.onclick = () => setBrush('rock');
  btnOff.onclick = () => setBrush(null);
  setBrush(null);

  document.getElementById('btnNextCity').onclick = () => { if (state.gameStarted) teleportNextCity(false); };
  document.getElementById('btnNextRiverCity').onclick = () => { if (state.gameStarted) teleportNextCity(true); };
  document.getElementById('btnNextFork').onclick = () => { if (state.gameStarted) teleportPOI('fork'); };
  document.getElementById('btnNextInn').onclick = () => { if (state.gameStarted) teleportPOI('inn'); };
  document.getElementById('btnClearPlaced').onclick = () => {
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
  };
}
