import * as THREE from "three";

export interface ContinentMaterialKit {
  containerMaterials: THREE.MeshStandardMaterial[];
  groundMaterial: THREE.MeshStandardMaterial;
  reclaimedDeckMaterial: THREE.MeshStandardMaterial;
  boomMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
}

function buildContainerVariant(
  baseHex: string,
  darkHex: string,
  codeText: string,
  seed: number,
  texturesToDispose: THREE.Texture[]
): THREE.MeshStandardMaterial {
  const size = 512;
  const rng = makeRng(seed);

  const [colCanvas, colCtx] = createCanvas(size, size);
  const [bumpCanvas, bumpCtx] = createCanvas(size, size);
  const [roughCanvas, roughCtx] = createCanvas(size, size);

  // Base metallic paint + corrugated vertical ribs
  colCtx.fillStyle = baseHex;
  colCtx.fillRect(0, 0, size, size);

  bumpCtx.fillStyle = "#808080";
  bumpCtx.fillRect(0, 0, size, size);

  roughCtx.fillStyle = "#787878"; // ~0.47 roughness
  roughCtx.fillRect(0, 0, size, size);

  const ribCount = 24;
  const ribW = size / ribCount;
  for (let i = 0; i < ribCount; i++) {
    const x = i * ribW;
    const grad = colCtx.createLinearGradient(x, 0, x + ribW, 0);
    grad.addColorStop(0.0, "rgba(0,0,0,0.30)");
    grad.addColorStop(0.25, "rgba(255,255,255,0.12)");
    grad.addColorStop(0.55, "rgba(0,0,0,0.02)");
    grad.addColorStop(0.85, "rgba(0,0,0,0.28)");
    grad.addColorStop(1.0, "rgba(0,0,0,0.18)");
    colCtx.fillStyle = grad;
    colCtx.fillRect(x, 30, ribW, size - 60);

    const bGrad = bumpCtx.createLinearGradient(x, 0, x + ribW, 0);
    bGrad.addColorStop(0.0, "#383838");
    bGrad.addColorStop(0.35, "#dedede");
    bGrad.addColorStop(0.7, "#b5b5b5");
    bGrad.addColorStop(1.0, "#383838");
    bumpCtx.fillStyle = bGrad;
    bumpCtx.fillRect(x, 30, ribW, size - 60);
  }

  // Heavy top & bottom structural steel rails
  colCtx.fillStyle = darkHex;
  colCtx.fillRect(0, 0, size, 32);
  colCtx.fillRect(0, size - 32, size, 32);
  colCtx.fillRect(0, 0, 22, size);
  colCtx.fillRect(size - 22, 0, 22, size);

  bumpCtx.fillStyle = "#f0f0f0";
  bumpCtx.fillRect(0, 0, size, 32);
  bumpCtx.fillRect(0, size - 32, size, 32);

  // Weathering rust streaks & salt oxidation patches
  for (let i = 0; i < 65; i++) {
    const rx = rng() * size;
    const ry = rng() * size;
    const rw = 6 + rng() * 28;
    const rh = 12 + rng() * 68;
    colCtx.fillStyle = i % 3 === 0 ? "rgba(104, 48, 22, 0.34)" : "rgba(25, 30, 36, 0.22)";
    colCtx.fillRect(rx, ry, rw, rh);

    roughCtx.fillStyle = "rgba(235, 235, 235, 0.72)"; // rougher rusted areas
    roughCtx.fillRect(rx, ry, rw, rh);
  }

  // Edge scratches
  for (let i = 0; i < 40; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    colCtx.strokeStyle = "rgba(203, 213, 225, 0.28)";
    colCtx.lineWidth = 1.5;
    colCtx.beginPath();
    colCtx.moveTo(sx, sy);
    colCtx.lineTo(sx + (rng() - 0.5) * 42, sy + (rng() - 0.5) * 14);
    colCtx.stroke();
  }

  // Stenciled cargo ID & hazard corner mark
  colCtx.fillStyle = "rgba(241, 245, 249, 0.78)";
  colCtx.font = "700 22px monospace";
  colCtx.fillText(codeText, 38, 72);
  colCtx.fillStyle = "rgba(245, 158, 11, 0.85)";
  colCtx.fillRect(size - 92, size - 68, 54, 16);

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;

  texturesToDispose.push(map, bumpMap, roughnessMap);

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.08,
    roughnessMap,
    roughness: 0.78,
    metalness: 0.56,
  });
}

function buildContinentGroundMaterial(
  texturesToDispose: THREE.Texture[]
): THREE.MeshStandardMaterial {
  const size = 1024;
  const rng = makeRng(90421);
  const [colCanvas, colCtx] = createCanvas(size, size);
  const [bumpCanvas, bumpCtx] = createCanvas(size, size);
  const [roughCanvas, roughCtx] = createCanvas(size, size);

  // Sunlit weathered coastal timber/composite boardwalk base
  colCtx.fillStyle = "#5c5145";
  colCtx.fillRect(0, 0, size, size);

  bumpCtx.fillStyle = "#7c7c7c";
  bumpCtx.fillRect(0, 0, size, size);

  roughCtx.fillStyle = "#c8c8c8";
  roughCtx.fillRect(0, 0, size, size);

  // Clean horizontal boardwalk planks with warm subtle wood variation
  const plankH = 32;
  for (let y = 0; y < size; y += plankH) {
    const tone = 82 + Math.floor(rng() * 18);
    colCtx.fillStyle = `rgb(${tone + 12}, ${tone + 4}, ${tone - 6})`;
    colCtx.fillRect(0, y + 1, size, plankH - 2);
    colCtx.fillStyle = "rgba(32, 26, 20, 0.52)";
    colCtx.fillRect(0, y, size, 2);

    bumpCtx.fillStyle = "#969696";
    bumpCtx.fillRect(0, y + 2, size, plankH - 4);
    bumpCtx.fillStyle = "#3c3c3c";
    bumpCtx.fillRect(0, y, size, 2);
  }

  // Subtle plank joints & weathered grain specks
  for (let i = 0; i < 650; i++) {
    const dx = rng() * size;
    const dy = rng() * size;
    const dw = 10 + rng() * 28;
    const dh = 2 + rng() * 4;
    colCtx.fillStyle = i % 2 === 0 ? "rgba(255, 245, 230, 0.08)" : "rgba(30, 24, 18, 0.14)";
    colCtx.fillRect(dx, dy, dw, dh);
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 1);
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 1);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 1);

  texturesToDispose.push(map, bumpMap, roughnessMap);

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.14,
    roughnessMap,
    roughness: 0.84,
    metalness: 0.08,
  });
}

function buildReclaimedDeckMaterial(
  texturesToDispose: THREE.Texture[]
): THREE.MeshStandardMaterial {
  const size = 256;
  const [colCanvas, colCtx] = createCanvas(size, size);
  const [bumpCanvas, bumpCtx] = createCanvas(size, size);

  colCtx.fillStyle = "#182430";
  colCtx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = "#909090";
  bumpCtx.fillRect(0, 0, size, size);

  // Hex / technical deck seam grid
  colCtx.strokeStyle = "rgba(148, 163, 184, 0.32)";
  colCtx.lineWidth = 2;
  bumpCtx.strokeStyle = "#404040";
  bumpCtx.lineWidth = 3;

  const step = 32;
  for (let x = 0; x <= size; x += step) {
    colCtx.beginPath();
    colCtx.moveTo(x, 0);
    colCtx.lineTo(x, size);
    colCtx.stroke();
    bumpCtx.beginPath();
    bumpCtx.moveTo(x, 0);
    bumpCtx.lineTo(x, size);
    bumpCtx.stroke();
  }
  for (let y = 0; y <= size; y += step) {
    colCtx.beginPath();
    colCtx.moveTo(0, y);
    colCtx.lineTo(size, y);
    colCtx.stroke();
    bumpCtx.beginPath();
    bumpCtx.moveTo(0, y);
    bumpCtx.lineTo(size, y);
    bumpCtx.stroke();
  }

  // Corner deck bolts
  colCtx.fillStyle = "rgba(226, 232, 240, 0.55)";
  for (let x = 16; x < size; x += 64) {
    for (let y = 16; y < size; y += 64) {
      colCtx.fillRect(x - 2, y - 2, 4, 4);
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  texturesToDispose.push(map, bumpMap);

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.04,
    roughness: 0.36,
    metalness: 0.68,
  });
}

export function createContinentMaterialKit(): ContinentMaterialKit {
  const textures: THREE.Texture[] = [];
  const containerMaterials = [
    buildContainerVariant("#b84a1c", "#4d1e0b", "MND-401", 101, textures),
    buildContainerVariant("#0f6b64", "#083632", "PATCH-02", 202, textures),
    buildContainerVariant("#334155", "#141c27", "SLVG-08", 303, textures),
    buildContainerVariant("#a86c14", "#472c07", "PAC-19", 404, textures),
    buildContainerVariant("#8f1d32", "#3b0a14", "HAZ-99", 505, textures),
  ];
  const groundMaterial = buildContinentGroundMaterial(textures);
  const reclaimedDeckMaterial = buildReclaimedDeckMaterial(textures);
  const boomMaterial = new THREE.MeshStandardMaterial({
    color: "#ea580c",
    roughness: 0.38,
    metalness: 0.15,
  });

  return {
    containerMaterials,
    groundMaterial,
    reclaimedDeckMaterial,
    boomMaterial,
    dispose: () => {
      for (const t of textures) t.dispose();
      for (const m of containerMaterials) m.dispose();
      groundMaterial.dispose();
      reclaimedDeckMaterial.dispose();
      boomMaterial.dispose();
    },
  };
}

/** Generates a crisp coastal sky/ocean PMREM environment map for PBR reflections without external HDRIs. */
export function createMaritimeEnvTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  // Sky gradient dome
  const skyGeo = new THREE.SphereGeometry(40, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      void main() {
        float h = normalize(vPos).y;
        vec3 zenith = vec3(0.14, 0.48, 0.84);
        vec3 horizon = vec3(0.76, 0.92, 0.99);
        vec3 nadir = vec3(0.06, 0.24, 0.36);
        vec3 col = h >= 0.0
          ? mix(horizon, zenith, pow(h, 0.65))
          : mix(horizon * 0.45, nadir, pow(-h, 0.5));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  envScene.add(skyMesh);

  // Warm sun reflection disc + cool fill card
  const sunGeo = new THREE.PlaneGeometry(14, 14);
  const sunMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 3.2, 2.5), side: THREE.DoubleSide });
  const sunCard = new THREE.Mesh(sunGeo, sunMat);
  sunCard.position.set(18, 22, 16);
  sunCard.lookAt(0, 0, 0);
  envScene.add(sunCard);

  const rimGeo = new THREE.PlaneGeometry(20, 8);
  const rimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.5, 1.8), side: THREE.DoubleSide });
  const rimCard = new THREE.Mesh(rimGeo, rimMat);
  rimCard.position.set(-20, 10, -18);
  rimCard.lookAt(0, 0, 0);
  envScene.add(rimCard);

  const target = pmrem.fromScene(envScene, 0.04);
  skyGeo.dispose();
  skyMat.dispose();
  sunGeo.dispose();
  sunMat.dispose();
  rimGeo.dispose();
  rimMat.dispose();
  pmrem.dispose();

  return target.texture;
}
