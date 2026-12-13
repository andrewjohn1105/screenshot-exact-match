import * as THREE from "three";

function createCanvas(
  width: number,
  height: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable");
  }
  return [canvas, ctx];
}

/** Procedural crushed-stone ballast texture (sRGB color space). */
export function createBallastTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = "#2b2826";
  ctx.fillRect(0, 0, 256, 256);

  // Deterministic pseudo-random gravel speckles so every render is crisp & reproducible
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 2400; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1 + rand() * 2.4;
    const shade = Math.floor(34 + rand() * 38);
    ctx.fillStyle = `rgb(${shade + 4}, ${shade}, ${shade - 3})`;
    ctx.fillRect(x, y, r, r);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(24, 6);
  texture.anisotropy = maxAnisotropy;
  return texture;
}

/** Procedural brushed concrete platform deck texture with subtle expansion joints. */
export function createPlatformDeckTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);
  ctx.fillStyle = "#4d5260";
  ctx.fillRect(0, 0, 512, 256);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 3200; i++) {
    const x = rand() * 512;
    const y = rand() * 256;
    const v = Math.floor(66 + rand() * 22);
    ctx.fillStyle = `rgba(${v}, ${v + 3}, ${v + 10}, 0.45)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Concrete paver / expansion joint lines
  ctx.strokeStyle = "rgba(32, 36, 46, 0.5)";
  ctx.lineWidth = 2;
  for (let x = 0; x <= 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(14, 2);
  texture.anisotropy = maxAnisotropy;
  return texture;
}

/** Procedural yellow tactile safety strip texture with raised stud dots. */
export function createTactileStripTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 64);
  ctx.fillStyle = "#eab308";
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = "#ca8a04";
  for (let x = 8; x < 256; x += 16) {
    for (let y = 10; y < 64; y += 16) {
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.repeat.set(55, 1);
  texture.anisotropy = maxAnisotropy;
  return texture;
}

/** Soft radial shadow plane texture to anchor coaches, locomotive, and props flush on ground. */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, "rgba(6, 9, 18, 0.65)");
  grad.addColorStop(0.55, "rgba(6, 9, 18, 0.28)");
  grad.addColorStop(1, "rgba(6, 9, 18, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Soft warm amber perimeter halo texture for realistic LED board light bloom (keeps screen face clear). */
export function createLedBloomGlowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 128);
  const grad = ctx.createRadialGradient(128, 64, 48, 128, 64, 126);
  grad.addColorStop(0, "rgba(255, 186, 42, 0.36)");
  grad.addColorStop(0.55, "rgba(255, 152, 20, 0.18)");
  grad.addColorStop(1, "rgba(255, 130, 0, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  // Keep inner display screen completely clear of additive haze
  ctx.clearRect(20, 16, 216, 96);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Cleanly disposes all geometries, materials, and attached texture maps under an Object3D. */
export function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();

  const mapKeys = [
    "map",
    "alphaMap",
    "aoMap",
    "bumpMap",
    "displacementMap",
    "emissiveMap",
    "envMap",
    "lightMap",
    "metalnessMap",
    "normalMap",
    "roughnessMap",
    "specularMap",
  ] as const;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !disposedGeometries.has(mesh.geometry)) {
      mesh.geometry.dispose();
      disposedGeometries.add(mesh.geometry);
    }

    const materialProp = mesh.material;
    if (!materialProp) return;
    const mats = Array.isArray(materialProp) ? materialProp : [materialProp];
    for (const mat of mats) {
      if (!mat || disposedMaterials.has(mat)) continue;
      for (const key of mapKeys) {
        const tex = (mat as unknown as Record<string, unknown>)[key];
        if (tex instanceof THREE.Texture && !disposedTextures.has(tex)) {
          tex.dispose();
          disposedTextures.add(tex);
        }
      }
      mat.dispose();
      disposedMaterials.add(mat);
    }
  });
}
