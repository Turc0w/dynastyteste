// dialog.js — Janela de conversa com NPCs (tecla F), com escolhas de resposta
import { state } from './config.js';
import { pickDialogue } from './dialogues.js';

/* ============================================================
   JANELA DE DIÁLOGO — lê as conversas de dialogues.js
   F = conversar · 1…9 ou clique = escolher · Esc = sair
   ============================================================ */
const REACH = 3.5;

export function initDialog() {
  const mk = (tag, id, css) => { const e = document.createElement(tag); if (id) e.id = id; e.style.cssText = css || ''; return e; };
  const hint = mk('div', 'npcTalkHint', 'position:fixed;left:50%;bottom:24%;transform:translateX(-50%);z-index:20;display:none;pointer-events:none;font:700 16px system-ui,sans-serif;color:#fff;text-shadow:0 1px 4px #000,0 0 8px #000');
  const box = mk('div', 'npcDialog', 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);width:min(660px,92vw);z-index:30;display:none;background:rgba(14,18,28,.92);border:1px solid #3a4a6a;border-radius:10px;padding:12px 14px;font:15px system-ui,sans-serif;color:#e8ecf2');
  const title = mk('div', 'npcDlgTitle', 'font-weight:700;color:#c8ccd2;margin-bottom:8px');
  const text = mk('div', 'npcDlgText', 'line-height:1.45;margin-bottom:12px;min-height:44px');
  const list = mk('div', 'npcDlgChoices', 'display:flex;flex-direction:column;gap:6px');
  box.append(title, text, list); document.body.append(hint, box);

  let cur = null, dlg = null, choices = [];
  const ctx = () => ({ npc: cur, city: cur.city, flags: cur.data.flags, state });
  const fill = (s, n) => String(s).replace(/\{nome\}/g, n.name).replace(/\{oficio\}/g, n.role).replace(/\{cidade\}/g, n.city.name);
  const val = v => fill(typeof v === 'function' ? v(ctx()) : v, cur);

  function show(id) {
    const node = dlg.nodes[id];
    if (!node) { console.warn('Diálogo: nó inexistente "' + id + '"'); return close(); }
    if (node.enter) node.enter(ctx());
    text.textContent = val(node.text);
    choices = (node.choices || []).filter(c => !c.if || c.if(ctx()));
    if (!choices.length) choices = [{ text: 'Adeus.', end: true }];
    list.textContent = '';
    choices.forEach((c, i) => {
      const b = mk('button', '', 'text-align:left;padding:8px 10px;border-radius:6px;border:1px solid #3a4a6a;background:#18233a;color:#e8ecf2;font:inherit;cursor:pointer');
      b.textContent = (i + 1) + '. ' + val(c.text);
      b.onmouseenter = () => { b.style.background = '#22314f'; }; b.onmouseleave = () => { b.style.background = '#18233a'; };
      b.onclick = () => choose(i);
      list.appendChild(b);
    });
  }
  function choose(i) {
    const c = choices[i]; if (!c) return;
    if (c.do) c.do(ctx());
    if (c.end || !c.next) close(); else show(c.next);
  }
  function open(n) {
    cur = n; dlg = pickDialogue(n); n.rest = Infinity;                 // NPC para e olha para o jogador
    n.yaw = Math.atan2(state.playerPos.x - n.x, state.playerPos.z - n.z);
    for (const k in state.keys) state.keys[k] = false;
    title.textContent = `${n.name} — ${n.role} de ${n.city.name}`;
    box.style.display = 'block';
    show(dlg.start || 'oi');
  }
  function close() {
    if (!cur) return;
    const n = cur; cur = null; box.style.display = 'none';
    n.rest = n.path.length && n.pi < n.path.length ? 0 : 2;            // retoma a rotina
  }

  // Com a janela aberta, o teclado é só dela (o jogador não anda)
  addEventListener('keydown', e => {
    if (!cur) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (e.key === 'Escape') close();
    else if (/^[1-9]$/.test(e.key)) choose(+e.key - 1);
  }, true);
  addEventListener('keydown', e => {
    if (cur || e.key.toLowerCase() !== 'f' || e.repeat || document.activeElement?.tagName === 'INPUT') return;
    const n = window.NPC.nearest(state.playerPos, REACH);
    if (n && n.mesh.visible) { e.preventDefault(); n.interact(state.player); }
  });
  window.NPC.hooks.onInteract = open;

  setInterval(() => {
    if (cur) { hint.style.display = 'none'; if (Math.hypot(cur.x - state.playerPos.x, cur.z - state.playerPos.z) > REACH + 3) close(); return; }
    const n = window.NPC.nearest(state.playerPos, REACH), ok = n && n.mesh.visible;
    hint.textContent = ok ? 'Aperte F: Conversar com ' + n.name : ''; hint.style.display = ok ? 'block' : 'none';
  }, 100);
}
