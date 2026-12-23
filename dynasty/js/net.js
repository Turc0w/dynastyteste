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
  sendTimer: null,
  lastSent: 0,
  sseConnected: false,
  postFails: 0,
  lastStatus: '',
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
  if (text === NET.lastStatus) {
    // ainda atualiza contadores no HUD
    state.netStatus = NET.status;
    state.netRoom = NET.room;
    state.netPlayers = NET.playersCount;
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
  r.target.set(Number(info.x) || 0, Number(info.y) || 0, Number(info.z) || 0);
  r.yaw = typeof info.yaw === 'number' ? info.yaw : (Number(info.yaw) || 0);
  r.lastSeen = performance.now();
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
    r.group.position.lerp(r.target, Math.min(1, dt * 10));

    const dx = r.group.position.x - prevX;
    const dz = r.group.position.z - prevZ;
    const moveAmount = Math.hypot(dx, dz);
    const moving = moveAmount > 0.0005;

    if (moving) {
      const targetHeading = Math.atan2(dx, dz);
      let a = targetHeading - r.heading;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      r.heading += a * Math.min(1, dt * 10);
    }

    if (r.pivot) {
      // Modelo 3D: gira o pivot (igual ao jogador local)
      r.pivot.rotation.y = r.heading + (MODEL_ROT_Y || 0);
      r.group.rotation.y = 0;
    } else {
      // Placeholder: usa yaw recebido da rede
      r.group.rotation.y = r.yaw || 0;
    }

    updateRemoteCharacterModel(r, dt, moveAmount);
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
  if (now - NET.lastSent < 120) return;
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
    if (!res.ok) throw new Error('HTTP ' + res.status);
    NET.postFails = 0;
    // Nao muda status aqui para evitar oscilacao; SSE/status principal cuida disso.
  } catch {
    NET.postFails++;
    // So mostra reconectando se falhar varias vezes seguidas (evita piscar)
    if (NET.postFails >= 3 && NET.sseConnected) {
      setStatus(`online: instavel (${NET.playersCount} na sala ${NET.room})`);
    } else if (NET.postFails >= 5 && !NET.sseConnected) {
      setStatus('online: reconectando...');
    }
  }
}

function connectStream() {
  if (NET.es) { try { NET.es.close(); } catch {} NET.es = null; }
  NET.sseConnected = false;
  const url = apiUrl(`/api/room/state?room=${encodeURIComponent(NET.room)}&token=${encodeURIComponent(NET.token)}`);
  const es = new EventSource(url);
  NET.es = es;
  es.onopen = () => {
    NET.sseConnected = true;
    NET.postFails = 0;
    setStatus(`online: conectado (${NET.room})`);
  };
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (!msg || !msg.players) return;
      NET.sseConnected = true;
      const ids = new Set();
      for (const p of msg.players) {
        ids.add(p.id);
        if (p.id !== NET.playerId) updateRemote(p.id, p);
      }
      for (const id of Array.from(NET.remotes.keys())) {
        if (!ids.has(id)) removeRemote(id);
      }
      NET.playersCount = msg.players.length || 1;
      state.netPlayers = NET.playersCount;
      setStatus(`online: ${NET.playersCount} jogador(es) na sala ${NET.room}`);
    } catch {}
  };
  es.onerror = () => {
    // EventSource tenta reconectar sozinho; evitar trocar status a cada erro rapido.
    if (NET.sseConnected) {
      NET.sseConnected = false;
      setStatus('online: reconectando...');
    }
  };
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
  NET.sendTimer = setInterval(sendState, 150);
  // envia uma vez imediatamente para registrar presenca rapido
  sendState().catch(() => {});
  window.addEventListener('beforeunload', () => {
    try {
      const payload = JSON.stringify({ room: NET.room, token: NET.token });
      if (navigator.sendBeacon) navigator.sendBeacon(apiUrl('/api/room/leave'), new Blob([payload], { type: 'application/json' }));
    } catch {}
  });
}

export function getNetState() {
  return { ...NET, remotesCount: NET.remotes.size };
}

export function isNetEnabled() { return NET.enabled; }
