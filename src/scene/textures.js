// Original procedural textures drawn on canvas. No reference imagery is used.
import * as THREE from 'three';

function canvasTexture(size, draw, repeat = [1, 1], srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

// Seeded noise so the textures are deterministic.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export const textures = {
  brick: () => canvasTexture(512, (g, s) => {
    const r = rng(7);
    g.fillStyle = '#8f4a33'; g.fillRect(0, 0, s, s);
    const bw = 64, bh = 24;
    for (let row = 0; row * bh < s; row++) {
      for (let col = -1; col * bw < s + bw; col++) {
        const x = col * bw + (row % 2 ? bw / 2 : 0);
        const tone = 120 + Math.floor(r() * 40);
        g.fillStyle = `rgb(${tone + 20},${Math.floor(tone * 0.5)},${Math.floor(tone * 0.36)})`;
        g.fillRect(x + 2, row * bh + 2, bw - 4, bh - 4);
      }
    }
  }, [2, 2]),
  render: () => canvasTexture(256, (g, s) => {
    const r = rng(3);
    g.fillStyle = '#f2eee6'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2500; i++) {
      const v = 230 + Math.floor(r() * 22);
      g.fillStyle = `rgba(${v},${v - 4},${v - 10},0.35)`;
      g.fillRect(r() * s, r() * s, 2, 2);
    }
  }, [3, 3]),
  tile: () => canvasTexture(512, (g, s) => {
    const r = rng(11);
    g.fillStyle = '#d9d3c8'; g.fillRect(0, 0, s, s);
    const n = 4, cell = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = 214 + Math.floor(r() * 12);
      g.fillStyle = `rgb(${v},${v - 3},${v - 9})`;
      g.fillRect(i * cell + 3, j * cell + 3, cell - 6, cell - 6);
    }
  }, [4, 4]),
  timber: () => canvasTexture(512, (g, s) => {
    const r = rng(5);
    g.fillStyle = '#b98a5e'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      const v = Math.floor(r() * 30) - 15;
      g.strokeStyle = `rgba(${120 + v},${80 + v},${40 + v},0.45)`;
      g.lineWidth = 1 + r() * 2;
      g.beginPath();
      const y = r() * s;
      g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + r() * 10, s * 0.6, y - r() * 10, s, y);
      g.stroke();
    }
  }, [2, 2]),
  ground: () => canvasTexture(512, (g, s) => {
    const r = rng(17);
    g.fillStyle = '#7d8a6a'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 6000; i++) {
      const v = Math.floor(r() * 60);
      g.fillStyle = `rgba(${90 + v},${100 + v},${70 + v / 2},0.5)`;
      g.fillRect(r() * s, r() * s, 3, 3);
    }
  }, [60, 60]),
  asphalt: () => canvasTexture(256, (g, s) => {
    const r = rng(23);
    g.fillStyle = '#4b4f55'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1500; i++) {
      const v = Math.floor(r() * 40);
      g.fillStyle = `rgba(${70 + v},${72 + v},${78 + v},0.6)`;
      g.fillRect(r() * s, r() * s, 2, 2);
    }
  }, [20, 20]),
  plate13: () => canvasTexture(256, (g, s) => {
    g.fillStyle = '#2b2a27'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#d7b27a'; g.font = 'bold 170px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('13', s / 2, s / 2 + 8);
  }, [1, 1]),
};
