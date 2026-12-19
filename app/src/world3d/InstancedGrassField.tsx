import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  CENTER_TOWER_COLLIDER,
  WORLD_HALF_EXTENT,
  continentShoreRadius,
  getContinentHeight,
} from "./continentLayout";

function hash2D(ix: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/** 3-blade curved grass tuft (9 triangles, clean UV.y 0->1 for wind bend & color gradient). */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const angles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
  for (let b = 0; b < 3; b++) {
    const a = angles[b];
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const leanX = Math.cos(a + 0.45) * 0.07;
    const leanZ = Math.sin(a + 0.45) * 0.07;

    const w0 = 0.036;
    const w1 = 0.020;
    const h1 = 0.13;
    const h2 = 0.27;

    // Quad base -> mid (2 tris)
    const p0x = -sinA * w0, p0z = cosA * w0;
    const p1x = sinA * w0, p1z = -cosA * w0;
    const m0x = -sinA * w1 + leanX * 0.35, m0z = cosA * w1 + leanZ * 0.35;
    const m1x = sinA * w1 + leanX * 0.35, m1z = -cosA * w1 + leanZ * 0.35;
    const tx = leanX, tz = leanZ;

    // Tri 1
    positions.push(p0x, 0, p0z, p1x, 0, p1z, m1x, h1, m1z);
    uvs.push(0, 0, 1, 0, 1, 0.5);
    // Tri 2
    positions.push(p0x, 0, p0z, m1x, h1, m1z, m0x, h1, m0z);
    uvs.push(0, 0, 1, 0.5, 0, 0.5);
    // Tri 3 (tip)
    positions.push(m0x, h1, m0z, m1x, h1, m1z, tx, h2, tz);
    uvs.push(0, 0.5, 1, 0.5, 0.5, 1.0);

    for (let k = 0; k < 9; k++) {
      normals.push(0, 1, 0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

interface InstancedGrassFieldProps {
  seed: number;
  maskTexture: THREE.DataTexture;
  denseCount?: number;
}

export function InstancedGrassField({ seed, maskTexture, denseCount }: InstancedGrassFieldProps) {
  const isMobile = typeof window !== "undefined" && window.innerWidth < 820;
  const tuftCount = denseCount ?? (isMobile ? 24_000 : 64_000);
  const scaleMult = isMobile ? 1.28 : 1.0;

  const uniforms = useMemo(
    () => ({
      uPzMaskTex: { value: maskTexture },
      uPzWorldHalf: { value: WORLD_HALF_EXTENT },
      uPzTime: { value: 0 },
    }),
    [maskTexture]
  );

  const { geometry, material, matrices, colors } = useMemo(() => {
    const geo = createGrassTuftGeometry();
    const mat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    mat.customProgramCacheKey = () => "patchzero-instanced-grass-v8";
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPzMaskTex = uniforms.uPzMaskTex;
      shader.uniforms.uPzWorldHalf = uniforms.uPzWorldHalf;
      shader.uniforms.uPzTime = uniforms.uPzTime;

      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          /* glsl */ `
          #include <common>
          attribute vec4 aGrassMeta;
          uniform sampler2D uPzMaskTex;
          uniform float uPzWorldHalf;
          uniform float uPzTime;
          varying float vGrassTip;
          varying float vGrassFlower;
        `
        )
        .replace(
          "#include <begin_vertex>",
          /* glsl */ `
          #include <begin_vertex>
          vGrassTip = uv.y;
          vGrassFlower = aGrassMeta.w;
          #ifdef USE_INSTANCING
            vec2 pzInstXZ = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
            vec2 pzUv = clamp((pzInstXZ + vec2(uPzWorldHalf)) / (uPzWorldHalf * 2.0), 0.001, 0.999);
            float pzMask = texture2D(uPzMaskTex, pzUv).r;
            // Emerge cleanly once trash peels below 0.24
            float grow = 1.0 - smoothstep(0.03, 0.24, pzMask);
            if (grow <= 0.01) {
              transformed = vec3(0.0);
            } else {
              transformed.y *= grow * aGrassMeta.x;
              transformed.xz *= (0.45 + 0.55 * grow);
              float bend = uv.y * uv.y;
              float gust = sin(pzInstXZ.x * 0.22 + pzInstXZ.y * 0.17 + uPzTime * 2.3 + aGrassMeta.y) * 0.08
                         + cos(pzInstXZ.y * 0.45 - uPzTime * 3.1 + aGrassMeta.y) * 0.035;
              transformed.x += gust * bend;
              transformed.z += gust * 0.55 * bend;
            }
          #endif
        `
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          /* glsl */ `
          #include <common>
          varying float vGrassTip;
          varying float vGrassFlower;
        `
        )
        .replace(
          "#include <color_fragment>",
          /* glsl */ `
          #include <color_fragment>
          vec3 rootCol = vec3(0.08, 0.30, 0.11);
          vec3 tipCol = vec3(0.36, 0.72, 0.20);
          vec3 bladeGrad = mix(rootCol, tipCol, smoothstep(0.0, 1.0, vGrassTip));
          if (vGrassFlower > 0.5 && vGrassTip > 0.74) {
            bladeGrad = mix(bladeGrad, vec3(0.98, 0.88, 0.30), (vGrassTip - 0.74) * 3.8);
          }
          diffuseColor.rgb *= bladeGrad;
        `
        );
    };

    const mats = new Float32Array(tuftCount * 16);
    const cols = new Float32Array(tuftCount * 3);
    const metas = new Float32Array(tuftCount * 4);

    const dummy = new THREE.Object3D();
    const colScratch = new THREE.Color();
    const minR = CENTER_TOWER_COLLIDER.r + 1.2;
    const goldenAngle = 2.399963229728653;

    for (let i = 0; i < tuftCount; i++) {
      const u = (i + 0.5) / tuftCount;
      const theta = i * goldenAngle + (hash2D(i, 7, seed) - 0.5) * 0.1;
      const maxGrassR = continentShoreRadius(theta) * 0.86;
      const r = minR + Math.sqrt(u) * (maxGrassR - minR);
      const wx = Math.cos(theta) * r;
      const wz = Math.sin(theta) * r;
      const wy = getContinentHeight(wx, wz);

      dummy.position.set(wx, wy - 0.02, wz);
      dummy.rotation.set(0, hash2D(i, 19, seed) * Math.PI * 2, 0);
      const s = (0.78 + hash2D(i, 31, seed) * 0.42) * scaleMult;
      dummy.scale.set(s, 1, s);
      dummy.updateMatrix();
      dummy.matrix.toArray(mats, i * 16);

      // Subtle meadow color variation
      const shade = 0.84 + hash2D(i, 43, seed) * 0.32;
      colScratch.setRGB(shade, 0.92 + hash2D(i, 47, seed) * 0.16, shade * 0.9);
      cols[i * 3] = colScratch.r;
      cols[i * 3 + 1] = colScratch.g;
      cols[i * 3 + 2] = colScratch.b;

      const edgeTaper = r > maxGrassR * 0.88 ? 0.65 : 1.0;
      metas[i * 4] = (0.68 + hash2D(i, 61, seed) * 0.44) * edgeTaper;
      metas[i * 4 + 1] = hash2D(i, 73, seed) * Math.PI * 2;
      metas[i * 4 + 2] = hash2D(i, 89, seed);
      metas[i * 4 + 3] = hash2D(i, 97, seed) > 0.93 ? 1.0 : 0.0;
    }

    geo.setAttribute("aGrassMeta", new THREE.InstancedBufferAttribute(metas, 4));
    return { geometry: geo, material: mat, matrices: mats, colors: cols };
  }, [seed, tuftCount, scaleMult, uniforms]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  const meshRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.count = tuftCount;
    mesh.instanceMatrix.array.set(matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices, colors, tuftCount]);

  useFrame((_, rawDelta) => {
    uniforms.uPzTime.value += Math.min(rawDelta, 0.05);
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, tuftCount]}
      frustumCulled={false}
      receiveShadow
    />
  );
}
