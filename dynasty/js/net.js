/* net.js - Multiplayer online (sala + sincronizacao de jogadores) */
import * as THREE from 'three';
import { state } from './config.js';
import { attachRemoteCharacterModel, updateRemoteCharacterModel, MODEL_ROT_Y } from './player-model.js';

const NET = {
  enabled: false,
  room: '',
  playerId: '',
  token: '',
  serverUrl: '',
  status: 'offline',
  playersCount: 1,
  remotes: new Map(), // id -> remote
  es: null,
  pollTimer: null,
  sendTimer: null,
  lastSent: 0,
  sseConnected: false, // usado como "conectado ao servidor" (poll/SSE)
  postFails: 0,
  pollFails: 0,
  lastStatus: '',
  lastSseMsgAt: 0,
  lastSseOpenAt: 0,
  watchdogTimer: null,
  _visBound: false,
  lastPostOkAt: 0,
  _polling: false,
};

const SERVER_KEY = 'dynasty_net_server_v1';

function normalizeServerUrl(url) {
  let v = String(url || '').trim();
  if (!v) return window.location.origin;
  // permite digitar so host:porta
  if (!/^https?:\/\//i.test(v)) v = 'http://' + v;
  v = v.replace(/\/+$/, '');
  return v;
}

export function getSavedServerUrl() {
  try {
    const saved = localStorage.getItem(SERVER_KEY);
    if (saved) return normalizeServerUrl(saved);
  } catch {}
  return window.location.origin;
}

export function saveServerUrl(url) {
  const v = normalizeServerUrl(url);
  try { localStorage.setItem(SERVER_KEY, v); } catch {}
  return v;
}

function apiUrl(path) {
  const base = NET.serverUrl || getSavedServerUrl();
  return base + path;
}

function setStatus(text) {
  // atualiza contadores no HUD mesmo se texto repetir
  if (text === NET.lastStatus) {
    state.netStatus = NET.status;
    state.netRoom = NET.room;
    state.netPlayers = NET.playersCount;
    const el2 = document.getElementById('hudRoom');
    if (el2) el2.textContent = NET.room || '-';
    return;
  }
  NET.lastStatus = text;
  NET.status = text;
  state.netStatus = text;
  state.netRoom = NET.room;
  state.netPlayers = NET.playersCount;
  const el = document.getElementById('hudNet');
  if (el) el.textContent = text;
  const el2 = document.getElementById('hudRoom');
  if (el2) el2.textContent = NET.room || '-';
}

function makeNameSprite(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 64);
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(18, 12, 220, 40);
  ctx.fillStyle = '#ffffff';
  ctx.fillText((name || 'Jogador').slice(0, 18), 128, 33);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.6, 0.65, 1);
  sprite.position.y = 2.35;
  sprite.userData.isNameTag = true;
  return sprite;
}

function ensureRemote(id, info) {
  let r = NET.remotes.get(id);
  if (r) return r;
  const group = new THREE.Group();
  const color = new THREE.Color(info.color || '#66ccff');
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 0.9, 4, 8), bodyMat);
  body.position.y = 0.85;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.05, 8, 20),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.1 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.05;
  group.add(ring);
  const nameSprite = makeNameSprite(info.name || 'Jogador');
  group.add(nameSprite);
  group.position.set(info.x || 0, info.y || 0, info.z || 0);
  state.scene.add(group);
  r = {
    group,
    body,
    ring,
    nameSprite,
    target: new THREE.Vector3(info.x || 0, info.y || 0, info.z || 0),
    lastPos: new THREE.Vector3(info.x || 0, info.y || 0, info.z || 0),
    yaw: typeof info.yaw === 'number' ? info.yaw : (Number(info.yaw) || 0),
    heading: typeof info.yaw === 'number' ? info.yaw : (Number(info.yaw) || 0),
    lastSeen: performance.now(),
    name: info.name || '',
    model: null,
    pivot: null,
    modelCtrl: null,
    modelLoading: false,
    _moving: false,
    _running: false,
    _removed: false,
    // anti-jitter/piscada
    _lastSnapAt: 0,
    _lastSnapPos: new THREE.Vector3(info.x || 0, info.y || 0, info.z || 0),
    _snapVel: new THREE.Vector3(),
    _lastMoveAt: performance.now(),
    _animSpeed: 0,
  };
  NET.remotes.set(id, r);
  // Carrega o modelo 3D em segundo plano (mantem placeholder ate carregar)
  attachRemoteCharacterModel(r).catch(() => {});
  return r;
}

function removeRemote(id) {
  const r = NET.remotes.get(id);
  if (!r) return;
  r._removed = true;
  state.scene.remove(r.group);
  r.group.traverse(obj => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        obj.material.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
      } else {
        if (obj.material.map) obj.material.map.dispose();
        obj.material.dispose();
      }
    }
  });
  NET.remotes.delete(id);
}

function updateRemote(id, info) {
  if (!NET.enabled || id === NET.playerId) return;
  const r = ensureRemote(id, info);
  const nowMs = performance.now();
  const nx = Number(info.x) || 0;
  const ny = Number(info.y) || 0;
  const nz = Number(info.z) || 0;
  const prev = r._lastSnapPos;
  const dtSnap = r._lastSnapAt ? Math.max(0.05, (nowMs - r._lastSnapAt) / 1000) : 0;

  // ignora snapshots duplicados muito proximos (podem causar "anda e volta")
  if (dtSnap > 0) {
    const ageMs = nowMs - r._lastSnapAt;
    if (ageMs < 30) return;
  }

  // atualiza velocidade estimada (suavizada) para extrapolar entre polls
  if (dtSnap > 0) {
    const vx = (nx - prev.x) / dtSnap;
    const vz = (nz - prev.z) / dtSnap;
    const vy = (ny - prev.y) / dtSnap;
    // suavizacao mais forte para evitar picos de velocidade (que acionam animacao de corrida)
    r._snapVel.x = THREE.MathUtils.lerp(r._snapVel.x, vx, 0.25);
    r._snapVel.y = THREE.MathUtils.lerp(r._snapVel.y, vy, 0.25);
    r._snapVel.z = THREE.MathUtils.lerp(r._snapVel.z, vz, 0.25);
  }

  // detecta teleporte real (respawn/reset) para nao "deslizar" por metade do mapa
  const curDist = Math.hypot(nx - r.target.x, nz - r.target.z);
  if (curDist > 25) {
    r.group.position.set(nx, ny, nz);
    r.target.set(nx, ny, nz);
    r._snapVel.set(0, 0, 0);
    r._animSpeed = 0;
  } else {
    r.target.set(nx, ny, nz);
  }

  r._lastSnapPos.set(nx, ny, nz);
  r._lastSnapAt = nowMs;
  r.yaw = typeof info.yaw === 'number' ? info.yaw : (Number(info.yaw) || 0);
  r.lastSeen = nowMs;

  const newName = info.name || 'Jogador';
  if (newName !== r.name) {
    r.name = newName;
    r.group.remove(r.nameSprite);
    if (r.nameSprite.material.map) r.nameSprite.material.map.dispose();
    r.nameSprite.material.dispose();
    r.nameSprite = makeNameSprite(newName);
    r.group.add(r.nameSprite);
  }
  // Placeholder usa cor; quando modelo 3D carregar, a capsula fica oculta.
  if (info.color && r.body?.material?.color) {
    r.body.material.color.set(info.color);
  }
}

function pruneRemotes() {
  const now = performance.now();
  for (const [id, r] of NET.remotes.entries()) {
    // tolerancia maior para evitar "piscar" em oscilacoes de rede
    if (now - r.lastSeen > 12000) removeRemote(id);
  }
}

export function updateNet(dt) {
  if (!NET.enabled) return;
  // interpolacao suave dos remotos + animacao do modelo
  for (const r of NET.remotes.values()) {
    const prevX = r.group.position.x;
    const prevZ = r.group.position.z;

    // segue o ultimo snapshot suavemente (sem extrapolacao agressiva = menos "pisca")
    r.target.copy(r._lastSnapPos);

    const distToTarget = r.group.position.distanceTo(r.target);
    // snap apenas para teleporte real; caso contrario suaviza (evita "piscada"/saltos)
    if (distToTarget > 30) {
      r.group.position.copy(r.target);
    } else {
      const lerpFactor = Math.min(1, dt * (distToTarget > 1.5 ? 10 : 7));
      r.group.position.lerp(r.target, lerpFactor);

      // deadzone para jitter pequeno (micro tremor de rede)
      const remain = r.group.position.distanceTo(r.target);
      if (remain < 0.02) r.group.position.copy(r.target);
    }

    const dx = r.group.position.x - prevX;
    const dz = r.group.position.z - prevZ;
    const moveAmount = Math.hypot(dx, dz);

    // velocidade visual (suavizada) para animacao estavel
    const rawSpeed = dt > 0 ? (moveAmount / dt) : 0;
    r._animSpeed = THREE.MathUtils.lerp(r._animSpeed || 0, rawSpeed, 0.18);
    const speed = r._animSpeed;
    const moving = speed > 0.45;
    if (moving) r._lastMoveAt = performance.now();
    const movingVisual = (performance.now() - (r._lastMoveAt || 0)) < 220 && speed > 0.2;

    // gira so quando ha deslocamento real visivel
    if (moveAmount > 0.01) {
      const targetHeading = Math.atan2(dx, dz);
      let a = targetHeading - r.heading;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      r.heading += a * Math.min(1, dt * 8);
    }

    if (r.pivot) {
      // Modelo 3D: gira o pivot (igual ao jogador local)
      r.pivot.rotation.y = r.heading + (MODEL_ROT_Y || 0);
      r.group.rotation.y = 0;
    } else {
      // Placeholder: usa yaw recebido da rede
      r.group.rotation.y = r.yaw || 0;
    }

    // animacao por velocidade suavizada (com limiar de corrida mais alto)
    // evita que correcao de rede dispare corrida
    let animAmount = 0;
    if (movingVisual) {
      const runThreshold = 5.2; // mais alto para evitar corrida falsa por jitter
      // player-model remoto: walk quando >0.001, run quando >3.5*dt
      animAmount = (speed > runThreshold ? 4.2 : 1.2) * dt;
    }
    updateRemoteCharacterModel(r, dt, animAmount);
    r.lastPos.copy(r.group.position);
  }
  pruneRemotes();
}

async function api(path, body) {
  const res = await fetch(apiUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

async function sendState() {
  if (!NET.enabled || !NET.token || !NET.room) return;
  const now = performance.now();
  if (now - NET.lastSent < 90) return;
  NET.lastSent = now;
  const payload = {
    room: NET.room,
    token: NET.token,
    x: state.playerPos.x,
    y: state.playerPos.y,
    z: state.playerPos.z,
    yaw: state.camYaw,
    name: state.character?.name || 'Viajante',
    color: state.character?.color || '#4aa3ff',
  };
  try {
    const res = await fetch(apiUrl('/api/room/update'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const msg = data.error || ('HTTP ' + res.status);
      // erros definitivos: sala caiu/reiniciou ou token invalido
      if (res.status === 404 || /sala/i.test(String(msg))) {
        NET.postFails++;
        setStatus(`online: sala ${NET.room} nao encontrada (servidor reiniciou?) - crie outra sala`);
        console.warn('[net] update falhou:', msg);
        return;
      }
      if (res.status === 403) {
        NET.postFails++;
        setStatus('online: sessao invalida na sala - entre novamente');
        console.warn('[net] update falhou:', msg);
        return;
      }
      throw new Error(msg);
    }
    NET.postFails = 0;
    NET.lastPostOkAt = performance.now();
    // Se o POST respondeu ok mas o snapshot/poll atrasou (aba em segundo plano/rede),
    // evita manter status preso em "reconectando".
    const sinceSnap = performance.now() - (NET.lastSseMsgAt || 0);
    if (sinceSnap > 7000 && NET.pollFails < 3) {
      setStatus(`online: conectado (${NET.room})`);
    }  } catch (e) {
    NET.postFails++;
    if (NET.postFails === 3 || NET.postFails === 10) console.warn('[net] falha ao enviar estado:', e?.message || e);
    const sinceSseMsg = performance.now() - (NET.lastSseMsgAt || 0);
    const sseHealthy = NET.sseConnected && sinceSseMsg < 5000;
    if (!sseHealthy && NET.postFails >= 6) {
      setStatus('online: reconectando...');
    } else if (NET.postFails >= 6 && sseHealthy) {
      setStatus(`online: ${NET.playersCount} jogador(es) na sala ${NET.room} (envio instavel)`);
    }
  }
}

function handleRoomSnapshot(msg) {
  if (!msg || !msg.players) return;
  NET.sseConnected = true;
  NET.lastSseMsgAt = performance.now();
  NET.pollFails = 0;
  const ids = new Set();
  for (const p of msg.players) {
    ids.add(p.id);
    if (p.id !== NET.playerId) updateRemote(p.id, p);
  }
  // Nao remover imediatamente quem sumiu de 1 snapshot (evita "piscar").
  // O pruneRemotes remove por timeout se realmente saiu/desconectou.
  NET.playersCount = msg.players.length || 1;
  state.netPlayers = NET.playersCount;
  setStatus(`online: ${NET.playersCount} jogador(es) na sala ${NET.room}`);
}

async function pollStateOnce() {
  if (!NET.enabled || !NET.room || !NET.token) return;
  if (NET._polling) return;
  NET._polling = true;
  try {
    const url = apiUrl(`/api/room/state?room=${encodeURIComponent(NET.room)}&token=${encodeURIComponent(NET.token)}&mode=poll`);
    const res = await fetch(url, { method: 'GET', cache: 'no-store' });
    const msg = await res.json().catch(() => ({}));
    if (!res.ok || msg.ok === false) {
      const err = msg.error || ('HTTP ' + res.status);
      if (res.status === 404 || /sala/i.test(String(err))) {
        setStatus(`online: sala ${NET.room} nao encontrada (servidor reiniciou?) - crie outra sala`);
        return;
      }
      if (res.status === 403) {
        setStatus('online: sessao invalida na sala - entre novamente');
        return;
      }
      throw new Error(err);
    }
    handleRoomSnapshot(msg);
  } catch (e) {
    NET.pollFails++;
    if (NET.pollFails === 3 || NET.pollFails === 10) console.warn('[net] poll falhou:', e?.message || e);
    NET.sseConnected = false;
    if (NET.pollFails >= 3) setStatus('online: reconectando...');
  } finally {
    NET._polling = false;
  }
}

function schedulePoll(delay = 200) {
  if (NET.pollTimer) { clearTimeout(NET.pollTimer); NET.pollTimer = null; }
  if (!NET.enabled) return;
  NET.pollTimer = setTimeout(async () => {
    await pollStateOnce();
    // loop resiliente (nao depende de setInterval ser "vivo")
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    schedulePoll(hidden ? 2000 : 200);
  }, delay);
}

function connectStream() {
  // Polling e mais compativel que SSE em hosts/proxies e evita "instavel" falso.
  if (NET.pollTimer) { clearTimeout(NET.pollTimer); NET.pollTimer = null; }
  if (NET.es) { try { NET.es.close(); } catch {} NET.es = null; }
  NET.sseConnected = false;
  pollStateOnce().finally(() => schedulePoll(200));
}

export async function createCoopRoom({ name, color, seed, serverUrl }) {
  NET.serverUrl = saveServerUrl(serverUrl || getSavedServerUrl());
  const data = await api('/api/room/create', { name, color, seed });
  NET.enabled = true;
  NET.room = data.room;
  NET.playerId = data.playerId;
  NET.token = data.token;
  NET.postFails = 0;
  state.netEnabled = true;
  state.netRoom = NET.room;
  state.netPlayerId = NET.playerId;
  setStatus(`online: sala ${NET.room} criada`);
  connectStream();
  startSending();
  return data;
}

export async function joinCoopRoom({ room, name, color, serverUrl }) {
  NET.serverUrl = saveServerUrl(serverUrl || getSavedServerUrl());
  const data = await api('/api/room/join', { room, name, color });
  NET.enabled = true;
  NET.room = data.room;
  NET.playerId = data.playerId;
  NET.token = data.token;
  NET.postFails = 0;
  state.netEnabled = true;
  state.netRoom = NET.room;
  state.netPlayerId = NET.playerId;
  setStatus(`online: conectado a sala ${NET.room}`);
  connectStream();
  startSending();
  return data;
}

function startSending() {
  if (NET.sendTimer) clearInterval(NET.sendTimer);
  NET.sendTimer = setInterval(sendState, 100);
  // envia uma vez imediatamente para registrar presenca rapido
  sendState().catch(() => {});
  window.addEventListener('beforeunload', () => {
    try {
      const payload = JSON.stringify({ room: NET.room, token: NET.token });
      if (navigator.sendBeacon) navigator.sendBeacon(apiUrl('/api/room/leave'), new Blob([payload], { type: 'application/json' }));
    } catch {}
  });

  // Se a aba ficar em segundo plano por muito tempo, alguns navegadores desaceleram timers.
  // Ao voltar, força um sync imediato.
  if (!NET._visBound) {
    NET._visBound = true;
    const resume = () => {
      if (!NET.enabled) return;
      sendState().catch(() => {});
      pollStateOnce().catch(() => {});
      // reinicia loop de polling caso o timer tenha sido throttled/perdido
      schedulePoll(0);
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') resume();
    });
    window.addEventListener('focus', resume);
    window.addEventListener('pageshow', resume);
  }

  // Watchdog: se por algum motivo os timers pararem/atrasarem muito, retoma.
  if (NET.watchdogTimer) clearInterval(NET.watchdogTimer);
  NET.watchdogTimer = setInterval(() => {
    if (!NET.enabled) return;
    const since = performance.now() - (NET.lastSseMsgAt || 0);
    if (since > 8000) {
      // sem snapshot recente: tenta poll imediato
      pollStateOnce().catch(() => {});
    }
  }, 5000);
}

export function getNetState() {
  return { ...NET, remotesCount: NET.remotes.size };
}

export function isNetEnabled() { return NET.enabled; }
