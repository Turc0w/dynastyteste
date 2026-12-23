/* controls.js — Teclado e mouse */
import { placeAtCursor } from './brush.js';
import { CAM_MAX, CAM_MIN, state } from './config.js';
import { clamp } from './util.js';

/* ============================================================
   CONTROLES
   ============================================================ */
export function bindControls() {
  addEventListener('keydown', e => {
    if (state.menuActive) return; // bloqueia gameplay no menu
    state.keys[e.key.toLowerCase()] = true;
  });
  addEventListener('keyup', e => { state.keys[e.key.toLowerCase()] = false; });

  const dom = state.renderer.domElement;
  dom.addEventListener('contextmenu', e => e.preventDefault());
  dom.addEventListener('mousedown', e => {
    if (state.menuActive) return;
    if (e.button === 2) { state.dragging = true; state.lastX = e.clientX; state.lastY = e.clientY; }
    if (e.button === 0 && state.brushMode) placeAtCursor(e);
  });
  addEventListener('mouseup', e => { if (e.button === 2) state.dragging = false; });
  addEventListener('mousemove', e => {
    if (!state.dragging || state.menuActive) return;
    const dx = e.clientX - state.lastX, dy = e.clientY - state.lastY;
    state.lastX = e.clientX; state.lastY = e.clientY;
    state.camYaw -= dx * 0.005;
    state.camPitch = clamp(state.camPitch + dy * 0.005, 0.1, 1.4);
  });
  dom.addEventListener('wheel', e => {
    if (state.menuActive) return;
    e.preventDefault();
    state.camDist = clamp(state.camDist + e.deltaY * 0.05, CAM_MIN, CAM_MAX);
  }, { passive: false });

  addEventListener('resize', () => {
    state.camera.aspect = innerWidth / innerHeight;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(innerWidth, innerHeight);
  });
}
