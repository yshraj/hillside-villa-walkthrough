// Frees the CPU copies of static GPU data (Phase 8). After a vertex buffer or a compressed texture has been uploaded, the
// JavaScript copy is only needed to upload it again after a lost WebGL context (the app reloads in that case, main.js) or
// to raycast it on the CPU. Raycasts happen against the house while the table-top props are being placed, and against the
// doors on every click, so geometry is released only when the caller says the first is done, and never for the second.
const INTERACTIVE = /^(DOOR|HANDLE|GARAGE|SLIDER|GATE)_/;

const interactive = (o) => {
  for (let n = o; n; n = n.parent) if (INTERACTIVE.test(n.name)) return true;
  return false;
};
const buffersOf = (g) => [...Object.values(g.attributes), ...(g.index ? [g.index] : [])].map((a) => (a.isInterleavedBufferAttribute ? a.data : a));
const drop = function () { this.array = null; };
const uploadKey = (t) => [t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.anisotropy, t.colorSpace, t.flipY, t.format, t.type].join();

// Call before the first frame that draws `root` (the upload callbacks must be in place). Compressed textures free their
// transcoded mip data as soon as they are uploaded. Returns releaseGeometry(), to call once nothing raycasts the house.
export function armRelease(root) {
  const keep = new Set();
  const buffers = new Set();
  const bySource = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (interactive(o) || !o.geometry.boundingSphere || !o.geometry.boundingBox) for (const b of buffersOf(o.geometry)) keep.add(b);
    for (const b of buffersOf(o.geometry)) buffers.add(b);
    for (const m of [].concat(o.material)) {
      for (const t of Object.values(m)) {
        if (!t?.isCompressedTexture) continue;
        if (!bySource.has(t.source)) bySource.set(t.source, new Set());
        bySource.get(t.source).add(t);
      }
    }
  });
  for (const textures of bySource.values()) {
    // textures that share pixels but are sampled differently are uploaded separately: each needs the data
    if (new Set([...textures].map(uploadKey)).size > 1) continue;
    for (const t of textures) {
      t.onUpdate = () => { for (const mip of t.mipmaps) mip.data = null; t.onUpdate = null; };
    }
  }
  for (const b of keep) buffers.delete(b);
  const uploaded = new Set();
  for (const b of buffers) b.onUpload(function () { uploaded.add(this); });
  return function releaseGeometry() {
    for (const b of buffers) {
      if (uploaded.has(b)) b.array = null;
      else b.onUpload(drop);
    }
    return { buffers: buffers.size, kept: keep.size };
  };
}
