// assets.js — Placeholders de árvore/pedra e paletas de bioma
import * as THREE from 'three';

/* ============================================================
   PLACEHOLDERS EDITÁVEIS
   ============================================================ */
export const ASSETS = {
  tree: {
    build: (rng, palette) => {
      const g = new THREE.Group();
      const trunkH = 1.8 + rng() * 0.6;
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.3, trunkH, 6),
        new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 1 })
      );
      trunk.position.y = trunkH / 2; trunk.castShadow = true; g.add(trunk);
      const crown = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.5 + rng() * 0.5, 0),
        new THREE.MeshStandardMaterial({ color: palette.crown, roughness: 0.9 })
      );
      crown.position.y = trunkH + 1.1; crown.castShadow = true; g.add(crown);
      return g;
    },
  },
  rock: {
    build: (rng, palette) => {
      const g = new THREE.Group();
      const size = 0.8 + rng() * 0.8;
      const rock = new THREE.Mesh(
        new THREE.IcosahedronGeometry(size, 0),
        new THREE.MeshStandardMaterial({ color: palette.rock, roughness: 1 })
      );
      rock.scale.y = 0.7;
      rock.position.y = size * 0.35;
      rock.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      rock.castShadow = true; g.add(rock);
      return g;
    },
  },
};
export const BIOME_PALETTES = {
  plains:    { crown: 0x4f7a3a, rock: 0x8c8a82 },
  forest:    { crown: 0x2f5a2f, rock: 0x7a7f74 },
  highlands: { crown: 0x3a5a3a, rock: 0x8a8e92 },
  village:   { crown: 0x3f6a30, rock: 0x969a94 },
};
export function pickPalette(rng) {
  const keys = Object.keys(BIOME_PALETTES);
  return BIOME_PALETTES[keys[Math.floor(rng() * keys.length)]];
}
