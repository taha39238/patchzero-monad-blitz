import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  WORLD_HALF_EXTENT,
  continentShoreRadius,
  getContinentHeight,
} from "./continentLayout";
import type { TrashFieldState } from "./trashFieldEngine";

interface TrashIslandTerrainProps {
  field: TrashFieldState;
  maskTexture: THREE.DataTexture;
}

export function TrashIslandTerrain({ field, maskTexture }: TrashIslandTerrainProps) {
  const geometry = useMemo(() => {
    const rings = 88;
    const sectors = 144;
    const maxU = 1.09;
    const positions: number[] = [0, getContinentHeight(0, 0), 0];
    const indices: number[] = [];

    for (let ri = 1; ri <= rings; ri++) {
      const u = (ri / rings) * maxU;
      for (let si = 0; si < sectors; si++) {
        const theta = (si / sectors) * Math.PI * 2;
        const sr = continentShoreRadius(theta);
        const r = u * sr;
        const x = r * Math.cos(theta);
        const z = r * Math.sin(theta);
        const y = getContinentHeight(x, z);
        positions.push(x, y, z);
      }
    }

    for (let si = 0; si < sectors; si++) {
      const nxt = (si + 1) % sectors;
      indices.push(0, 1 + nxt, 1 + si);
    }

    for (let ri = 0; ri < rings - 1; ri++) {
      const rowStart = 1 + ri * sectors;
      const nextRowStart = 1 + (ri + 1) * sectors;
      for (let si = 0; si < sectors; si++) {
        const nxt = (si + 1) % sectors;
        const v1 = rowStart + si;
        const v2 = rowStart + nxt;
        const v3 = nextRowStart + nxt;
        const v4 = nextRowStart + si;
        indices.push(v1, v3, v4, v1, v2, v3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }, []);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const uniforms = useMemo(
    () => ({
      uPzMaskTex: { value: maskTexture },
      uPzWorldHalf: { value: WORLD_HALF_EXTENT },
      uPzTime: { value: 0 },
    }),
    [maskTexture]
  );

  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    mat.customProgramCacheKey = () => "patchzero-pbr-terrain-v9";
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPzMaskTex = uniforms.uPzMaskTex;
      shader.uniforms.uPzWorldHalf = uniforms.uPzWorldHalf;
      shader.uniforms.uPzTime = uniforms.uPzTime;

      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          /* glsl */ `
          #include <common>
          uniform sampler2D uPzMaskTex;
          uniform float uPzWorldHalf;
          varying vec3 vPzWorldPos;
          varying float vPzTrash;
          varying float vPzShoreRatio;

          float pzSampleTrash(vec2 xz) {
            vec2 uv = (xz + vec2(uPzWorldHalf)) / (uPzWorldHalf * 2.0);
            return texture2D(uPzMaskTex, clamp(uv, 0.001, 0.999)).r;
          }

          float pzMoundOffset(vec2 xz, float trashVal) {
            float lump = 0.55 + 0.45 * sin(xz.x * 0.22) * cos(xz.y * 0.22);
            return trashVal * (0.06 + 0.12 * lump);
          }
        `
        )
        .replace(
          "#include <beginnormal_vertex>",
          /* glsl */ `
          #include <beginnormal_vertex>
          vec2 pzNormXZ = (modelMatrix * vec4(position, 1.0)).xz;
          float pzEps = 0.75;
          float pzHL = pzMoundOffset(pzNormXZ - vec2(pzEps, 0.0), pzSampleTrash(pzNormXZ - vec2(pzEps, 0.0)));
          float pzHR = pzMoundOffset(pzNormXZ + vec2(pzEps, 0.0), pzSampleTrash(pzNormXZ + vec2(pzEps, 0.0)));
          float pzHD = pzMoundOffset(pzNormXZ - vec2(0.0, pzEps), pzSampleTrash(pzNormXZ - vec2(0.0, pzEps)));
          float pzHU = pzMoundOffset(pzNormXZ + vec2(0.0, pzEps), pzSampleTrash(pzNormXZ + vec2(0.0, pzEps)));
          objectNormal = normalize(objectNormal + vec3(pzHL - pzHR, 2.0 * pzEps, pzHD - pzHU) * 0.48);
        `
        )
        .replace(
          "#include <begin_vertex>",
          /* glsl */ `
          #include <begin_vertex>
          vec4 pzWp = modelMatrix * vec4(transformed, 1.0);
          float pzTrashVal = pzSampleTrash(pzWp.xz);
          float pzBump = pzMoundOffset(pzWp.xz, pzTrashVal);
          transformed.y += pzBump;
          pzWp.y += pzBump;
          vPzWorldPos = pzWp.xyz;
          vPzTrash = pzTrashVal;
          float pzTheta = atan(pzWp.z, pzWp.x);
          float pzShoreR = 92.0 + 4.6 * sin(3.0 * pzTheta + 0.4) + 2.8 * cos(5.0 * pzTheta - 0.7) + 1.5 * sin(7.0 * pzTheta + 1.2);
          vPzShoreRatio = length(pzWp.xz) / max(1.0, pzShoreR);
        `
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          /* glsl */ `
          #include <common>
          uniform sampler2D uPzMaskTex;
          uniform float uPzWorldHalf;
          varying vec3 vPzWorldPos;
          varying float vPzTrash;
          varying float vPzShoreRatio;

          float pzHash21(vec2 p) {
            p = fract(p * vec2(234.34, 435.345));
            p += dot(p, p + 34.23);
            return fract(p.x * p.y);
          }

          float pzNoise2(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(pzHash21(i), pzHash21(i + vec2(1.0, 0.0)), f.x),
              mix(pzHash21(i + vec2(0.0, 1.0)), pzHash21(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }
        `
        )
        .replace(
          "#include <color_fragment>",
          /* glsl */ `
          #include <color_fragment>
          vec2 pzUv = (vPzWorldPos.xz + vec2(uPzWorldHalf)) / (uPzWorldHalf * 2.0);
          float pzTrash = texture2D(uPzMaskTex, clamp(pzUv, 0.001, 0.999)).r;

          float sandRipple = sin(vPzWorldPos.x * 2.4 + pzNoise2(vPzWorldPos.xz * 0.85) * 3.1) * 0.5 + 0.5;
          float sandGrain = pzNoise2(vPzWorldPos.xz * 8.5) * 0.65 + pzNoise2(vPzWorldPos.xz * 21.0) * 0.35;
          float grassMacro = pzNoise2(vPzWorldPos.xz * 0.12);
          float grassTuft = pzNoise2(vPzWorldPos.xz * 3.2) * 0.6 + pzNoise2(vPzWorldPos.xz * 10.5) * 0.4;

          // Rich sunlit beach sand -> deep coastal emerald meadow (calibrated linear RGB under ACESFilmic)
          vec3 wetSand = mix(vec3(0.24, 0.19, 0.12), vec3(0.32, 0.26, 0.17), sandGrain);
          vec3 warmSand = mix(vec3(0.46, 0.37, 0.22), vec3(0.58, 0.48, 0.30), sandGrain * 0.68 + sandRipple * 0.32);

          vec3 meadowDeep = vec3(0.035, 0.15, 0.042);
          vec3 meadowRich = vec3(0.065, 0.23, 0.055);
          vec3 meadowSun = vec3(0.115, 0.31, 0.072);
          vec3 meadowSoil = mix(meadowDeep, mix(meadowRich, meadowSun, grassMacro), grassTuft);

          float beachToGrass = smoothstep(0.93, 0.80, vPzShoreRatio);
          float wetBlend = smoothstep(0.94, 1.02, vPzShoreRatio);
          vec3 cleanCol = mix(warmSand, meadowSoil, beachToGrass);
          cleanCol = mix(cleanCol, wetSand, wetBlend);

          // Natural ambient occlusion under resting 3D trash (zero pale/white staining!)
          vec3 surfaceCol = cleanCol * (1.0 - smoothstep(0.05, 0.35, pzTrash) * 0.18);

          diffuseColor.rgb *= surfaceCol;
        `
        );
    };
    return mat;
  }, [uniforms]);

  useEffect(() => () => material.dispose(), [material]);

  const lastMaskVersionRef = useRef(-1);
  useFrame((_, delta) => {
    uniforms.uPzTime.value += delta;
    if (field.maskVersion !== lastMaskVersionRef.current) {
      maskTexture.needsUpdate = true;
      lastMaskVersionRef.current = field.maskVersion;
    }
  });

  return <mesh geometry={geometry} material={material} receiveShadow />;
}
