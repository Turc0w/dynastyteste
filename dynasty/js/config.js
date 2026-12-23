/* config.js - Constantes do mundo e o objeto `state` global */
import * as THREE from 'three';

/* ============================================================
   CONFIGURAÇÃO
   ============================================================ */
export const CHUNK_SIZE = 64;
export const STREAM_RADIUS = 2;
export const MAX_LOADED_CHUNKS = 48;
export const WORLD_LIMIT = 4096;
export const CHUNK_SEGMENTS = 48;
export const SKIRT_DEPTH = 6;

/* Nível global da água */
export const SEA_LEVEL = 2;

/* Cota da borda do rio (margem): acima disso o relevo só sobe */
export const RIVER_BANK_HEIGHT = 3.0;

export const CAM_MIN = 1.5;
export const CAM_MAX = 90;
export const BASE_SPEED = 1.5;

export const state = {
  worldSeed: 'mundo',
  playerPos: new THREE.Vector3(0, 0, 0),
  keys: {},
  camYaw: Math.PI / 4,
  camPitch: Math.PI / 4,
  camDist: 55,
  dragging: false,
  lastX: 0, lastY: 0,
  showChunkGrid: false,
  riverCollision: true,
  speedMultiplier: 1,
  time: 10, timeSpeed: 1, timePaused: false,   // hora do jogo (0-24) e ritmo do ciclo dia/noite
  brushSize: 1,
  chunks: new Map(),
  placedGroup: null,
  placedObjects: [],
  brushMode: null,
  rivers: [],
  cityCache: new Map(),
  cityList: [],
  cityIdx: -1,
  cityFixed: false,
  roadGrid: new Map(),
  worldItems: new Map(),
  roadBridges: [],
  roadNet: null,
  poiIdx: { fork: -1, inn: -1 },
  waterMesh: null,
  player: null,
  camera: null,
  scene: null,
  renderer: null,
  clock: null,
  raycaster: null,
  pointer: new THREE.Vector2(),
  // Menu / personagem
  gameStarted: false,
  menuActive: true,
  character: null,
  // Coop / rede local
  netEnabled: false,
  netRoom: '',
  netPlayerId: '',
  netPlayers: 1,
  netStatus: 'offline',
};
