import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  CENTER_TOWER_COLLIDER,
  WORLD_HALF_EXTENT,
  continentShoreRadius,
  getContinentHeight,
} from "./continentLayout";
import { MASK_SIZE, MAX_FLIGHT_PROPS, type TrashFieldState, worldToMaskCoord } from "./trashFieldEngine";

const TRASH_NODE_NAMES = [
  "Trash_PetBottle",
  "Trash_SodaCan",
  "Trash_TrashBag",
  "Trash_CardboardBox",
  "Trash_PlasticCrate",
  "Trash_MilkJug",
  "Trash_Tire",
  "Trash_BuoyBundle",
] as const;

const TRASH_PALETTES: readonly (readonly string[])[] = [
  ["#38bdf8", "#0ea5e9", "#67e8f9", "#e0f2fe"], // PET Bottles
  ["#ef4444", "#eab308", "#14b8a6", "#cbd5e1"], // Soda Cans
  ["#292524", "#1e293b", "#3f3f46", "#365314"], // Trash Bags
  ["#d9a76a", "#c28b4e", "#b87f44", "#e0b580"], // Cardboard Boxes
  ["#f97316", "#2563eb", "#16a34a", "#eab308"], // Plastic Crates
  ["#f8fafc", "#fef3c7", "#bae6fd", "#e2e8f0"], // Milk Jugs
  ["#1c1917", "#27272a", "#334155", "#44403c"], // Scrap Tires
  ["#f97316", "#dc2626", "#f59e0b", "#0284c7"], // Buoys & Floats
];

const ZERO_MATRIX_16 = new Float32Array(16);

function hash2D(ix: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function buildFallbackGeo(kind: number): THREE.BufferGeometry {
  if (kind === 0 || kind === 1) {
    const g = new THREE.CylinderGeometry(0.12, 0.12, 0.36, 7);
    g.rotateZ(Math.PI / 2);
    return g;
  }
  if (kind === 6) {
    const g = new THREE.TorusGeometry(0.22, 0.08, 6, 9);
    g.rotateX(Math.PI / 2);
    return g;
  }
  return new THREE.DodecahedronGeometry(0.22, 0);
}

interface GpuTrashFieldProps {
  field: TrashFieldState;
  maskTexture: THREE.DataTexture;
  suctionTargetRef: React.MutableRefObject<{ x: number; y: number; z: number } | null>;
  brushRadius: number;
  isVacuumingRef?: React.MutableRefObject<boolean>;
  denseCount?: number;
}

export function GpuTrashField({
  field,
  maskTexture,
  suctionTargetRef,
  brushRadius,
  denseCount,
}: GpuTrashFieldProps) {
  const gltf = useGLTF("/models/trash_kit.glb");

  const isMobile = typeof window !== "undefined" && window.innerWidth < 820;
  const totalInstances = denseCount ?? (isMobile ? 76_000 : 144_000);
  const perKindCount = Math.floor(totalInstances / 8);
  const scaleMult = isMobile ? 1.25 : 1.0;

  const uniforms = useMemo(
    () => ({
      uPzMaskTex: { value: maskTexture },
      uPzWorldHalf: { value: WORLD_HALF_EXTENT },
      uPzTime: { value: 0 },
      uPzSuctionPos: { value: new THREE.Vector3(0, -99, 0) },
      uPzBrushRadius: { value: brushRadius },
      uPzVacuumActive: { value: 0 },
    }),
    [maskTexture]
  );

  // Build 8 GPU-instanced geometries & shared PBR material with live mask vertex peeling + hard cutoff
  const { geometries, material, instanceData } = useMemo(() => {
    const geos = TRASH_NODE_NAMES.map((name, kind) => {
      const node = gltf.scene.getObjectByName(name) as THREE.Mesh | undefined;
      const geo = node?.geometry ? node.geometry.clone() : buildFallbackGeo(kind);
      return geo;
    });

    const mat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.46,
      metalness: 0.14,
    });
    mat.customProgramCacheKey = () => "patchzero-gpu-trash-v11";
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPzMaskTex = uniforms.uPzMaskTex;
      shader.uniforms.uPzWorldHalf = uniforms.uPzWorldHalf;
      shader.uniforms.uPzTime = uniforms.uPzTime;
      shader.uniforms.uPzSuctionPos = uniforms.uPzSuctionPos;
      shader.uniforms.uPzBrushRadius = uniforms.uPzBrushRadius;
      shader.uniforms.uPzVacuumActive = uniforms.uPzVacuumActive;

      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          /* glsl */ `
          #include <common>
          attribute vec4 aTrashMeta;
          uniform sampler2D uPzMaskTex;
          uniform float uPzWorldHalf;
          uniform float uPzTime;
          uniform vec3 uPzSuctionPos;
          uniform float uPzBrushRadius;
          uniform float uPzVacuumActive;

          float pzMoundOffset(vec2 xz, float trashVal) {
            float lump = 0.55 + 0.45 * sin(xz.x * 0.22) * cos(xz.y * 0.22);
            return trashVal * (0.06 + 0.12 * lump);
          }
        `
        )
        .replace(
          "#include <begin_vertex>",
          /* glsl */ `
          #include <begin_vertex>
          float pzVis = 1.0;
          float pzPull = 0.0;
          float pzMask = 1.0;
          vec2 pzInstXZ = vec2(0.0);
          #ifdef USE_INSTANCING
            pzInstXZ = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
            vec2 pzUv = clamp((pzInstXZ + vec2(uPzWorldHalf)) / (uPzWorldHalf * 2.0), 0.001, 0.999);
            pzMask = texture2D(uPzMaskTex, pzUv).r;
            pzVis = smoothstep(aTrashMeta.x, aTrashMeta.x + 0.16, pzMask);
            if (pzMask <= 0.08 || pzVis <= 0.08) {
              pzVis = 0.0;
              transformed = vec3(0.0);
            } else {
              float pzDist = length(pzInstXZ - uPzSuctionPos.xz);
              pzPull = uPzVacuumActive * (1.0 - smoothstep(0.0, uPzBrushRadius * 1.45, pzDist));
              transformed *= pzVis * (1.0 + pzPull * 0.16);
              if (pzPull > 0.01) {
                float vib = sin(uPzTime * 42.0 + aTrashMeta.y * 12.0) * 0.08 * pzPull;
                transformed.x += vib;
                transformed.z += cos(uPzTime * 38.0 + aTrashMeta.y * 9.0) * 0.08 * pzPull;
              }
            }
          #endif
        `
        )
        .replace(
          "#include <project_vertex>",
          /* glsl */ `
          vec4 mvPosition = vec4( transformed, 1.0 );
          #ifdef USE_BATCHING
            mvPosition = batchingMatrix * mvPosition;
          #endif
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
            if (pzVis > 0.0) {
              mvPosition.y += pzMoundOffset(pzInstXZ, pzMask) + aTrashMeta.w * pzVis + pzPull * 0.28;
            }
          #endif
          mvPosition = modelViewMatrix * mvPosition;
          if (pzVis <= 0.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          } else {
            gl_Position = projectionMatrix * mvPosition;
          }
        `
        );
    };

    // Deterministic stratified placement covering 100% of the 184m island in 3 vertical layers
    const matrices: Float32Array[] = Array.from({ length: 8 }, () => new Float32Array(perKindCount * 16));
    const colors: Float32Array[] = Array.from({ length: 8 }, () => new Float32Array(perKindCount * 3));
    const metas: Float32Array[] = Array.from({ length: 8 }, () => new Float32Array(perKindCount * 4));
    const texelOffsets: Int32Array[] = Array.from({ length: 8 }, () => new Int32Array(perKindCount));
    const counts = new Int32Array(8);

    const dummy = new THREE.Object3D();
    const colScratch = new THREE.Color();
    const minR = CENTER_TOWER_COLLIDER.r + 1.8;
    const totalToPlace = perKindCount * 8;
    const goldenAngle = 2.399963229728653;

    for (let i = 0; i < totalToPlace; i++) {
      const kind = i % 8;
      const idx = counts[kind];
      if (idx >= perKindCount) continue;

      const u = (i + 0.5) / totalToPlace;
      const jitterA = (hash2D(i, kind, field.seed + 11) - 0.5) * 0.08;
      const jitterR = (hash2D(i, kind, field.seed + 29) - 0.5) * 1.4;
      const theta = i * goldenAngle + jitterA;
      const sr = continentShoreRadius(theta) - 1.7;
      const r = Math.min(sr, Math.max(minR, Math.sqrt(minR * minR + u * (sr * sr - minR * minR)) + jitterR));

      const wx = Math.cos(theta) * r;
      const wz = Math.sin(theta) * r;
      const wy = getContinentHeight(wx, wz);

      // Skip instances outside clean shoreline mask
      const { mx, mz } = worldToMaskCoord(wx, wz);
      const texelOffset = (mz * MASK_SIZE + mx) * 4;
      const initMask = field.maskRgba[texelOffset] / 255;
      if (initMask < 0.08) continue;

      // 3 realistic ankle-to-knee layers sitting cleanly above terrain; threshold >= 0.10 so zero negative smoothstep edge
      const layerRoll = hash2D(i, kind, field.seed + 71);
      let threshold = 0.10;
      let layerLift = 0.05;
      if (layerRoll < 0.54) {
        threshold = 0.10 + hash2D(i, 1, field.seed) * 0.14;
        layerLift = 0.05 + hash2D(i, 2, field.seed) * 0.04;
      } else if (layerRoll < 0.84) {
        threshold = 0.34 + hash2D(i, 3, field.seed) * 0.18;
        layerLift = 0.12 + hash2D(i, 4, field.seed) * 0.07;
      } else {
        threshold = 0.60 + hash2D(i, 5, field.seed) * 0.18;
        layerLift = 0.21 + hash2D(i, 6, field.seed) * 0.10;
      }

      const baseScale = (0.64 + hash2D(i, kind, field.seed + 103) * 0.36) * scaleMult;
      dummy.position.set(wx, wy, wz);
      dummy.rotation.set(
        (hash2D(i, 11, field.seed) - 0.5) * 0.55,
        hash2D(i, 12, field.seed) * Math.PI * 2,
        (hash2D(i, 13, field.seed) - 0.5) * 0.55
      );
      dummy.scale.set(baseScale, baseScale * 0.82, baseScale);
      dummy.updateMatrix();
      dummy.matrix.toArray(matrices[kind], idx * 16);

      const pal = TRASH_PALETTES[kind];
      const palIdx = Math.floor(hash2D(i, kind, field.seed + 199) * pal.length) % pal.length;
      colScratch.set(pal[palIdx]);
      colors[kind][idx * 3] = colScratch.r;
      colors[kind][idx * 3 + 1] = colScratch.g;
      colors[kind][idx * 3 + 2] = colScratch.b;

      metas[kind][idx * 4] = threshold;
      metas[kind][idx * 4 + 1] = hash2D(i, 17, field.seed) * 6.283;
      metas[kind][idx * 4 + 2] = baseScale;
      metas[kind][idx * 4 + 3] = layerLift;
      texelOffsets[kind][idx] = texelOffset;

      counts[kind] = idx + 1;
    }

    geos.forEach((geo) => {
      geo.setAttribute("aTrashMeta", new THREE.InstancedBufferAttribute(new Float32Array(perKindCount * 4), 4));
    });

    return {
      geometries: geos,
      material: mat,
      instanceData: { matrices, colors, metas, texelOffsets, counts },
    };
  }, [gltf.scene, field.seed, perKindCount, scaleMult, uniforms]);

  useEffect(() => {
    return () => {
      geometries.forEach((g) => g.dispose());
      material.dispose();
    };
  }, [geometries, material]);

  const meshRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const activeCountsRef = useRef<Int32Array>(new Int32Array(8));
  const sweepCursorsRef = useRef<Int32Array>(new Int32Array(8));
  const workingOffsetsRef = useRef<Int32Array[]>([]);
  const workingThresholdsRef = useRef<Float32Array[]>([]);
  const lastTexVersionRef = useRef<number>(-1);
  const sweepRemainingRef = useRef<number>(0);

  useEffect(() => {
    const nextOffsets: Int32Array[] = [];
    const nextThresholds: Float32Array[] = [];
    for (let kind = 0; kind < 8; kind++) {
      const mesh = meshRefs.current[kind];
      const count = instanceData.counts[kind];
      const offCopy = new Int32Array(instanceData.texelOffsets[kind]);
      const thrCopy = new Float32Array(count);
      const srcMeta = instanceData.metas[kind];
      for (let i = 0; i < count; i++) {
        thrCopy[i] = srcMeta[i * 4];
      }
      nextOffsets.push(offCopy);
      nextThresholds.push(thrCopy);
      activeCountsRef.current[kind] = count;
      sweepCursorsRef.current[kind] = 0;

      if (!mesh) continue;
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.array.set(instanceData.matrices[kind].subarray(0, count * 16));
      mesh.instanceMatrix.needsUpdate = true;
      if (!mesh.instanceColor) {
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(perKindCount * 3), 3);
      }
      mesh.instanceColor.array.set(instanceData.colors[kind].subarray(0, count * 3));
      mesh.instanceColor.needsUpdate = true;

      const metaAttr = mesh.geometry.getAttribute("aTrashMeta") as THREE.InstancedBufferAttribute;
      metaAttr.array.set(srcMeta.subarray(0, count * 4));
      metaAttr.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    workingOffsetsRef.current = nextOffsets;
    workingThresholdsRef.current = nextThresholds;
    lastTexVersionRef.current = -1;
    sweepRemainingRef.current = perKindCount;
  }, [field, instanceData, perKindCount]);

  // Helical suction flight pool (220 items flying smoothly into nozzle throat)
  const flightRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const prevFlightCountsRef = useRef<Int32Array>(new Int32Array(8));
  const flightGeos = useMemo(() => {
    return TRASH_NODE_NAMES.map((name, kind) => {
      const node = gltf.scene.getObjectByName(name) as THREE.Mesh | undefined;
      return node?.geometry ? node.geometry.clone() : buildFallbackGeo(kind);
    });
  }, [gltf.scene]);
  const flightMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        roughness: 0.42,
        metalness: 0.16,
      }),
    []
  );

  useEffect(() => {
    return () => {
      flightGeos.forEach((g) => g.dispose());
      flightMat.dispose();
    };
  }, [flightGeos, flightMat]);

  const flightDummy = useMemo(() => new THREE.Object3D(), []);
  const flightColor = useMemo(() => new THREE.Color(), []);
  const flightCounts = useMemo(() => new Int32Array(8), []);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    uniforms.uPzTime.value += delta;
    uniforms.uPzBrushRadius.value = brushRadius;

    if (suctionTargetRef.current) {
      uniforms.uPzSuctionPos.value.set(
        suctionTargetRef.current.x,
        suctionTargetRef.current.y,
        suctionTargetRef.current.z
      );
      uniforms.uPzVacuumActive.value = THREE.MathUtils.damp(uniforms.uPzVacuumActive.value, 1.0, 14, delta);
    } else {
      uniforms.uPzVacuumActive.value = THREE.MathUtils.damp(uniforms.uPzVacuumActive.value, 0.0, 10, delta);
    }

    if (field.maskVersion !== lastTexVersionRef.current) {
      maskTexture.needsUpdate = true;
      field.maskDirty = false;
      lastTexVersionRef.current = field.maskVersion;
      sweepRemainingRef.current = perKindCount;
    }

    // Compact & zero out cleaned InstancedMesh slots permanently so nothing lingers at small scale
    if (sweepRemainingRef.current > 0) {
      const scanBatch = Math.min(2400, sweepRemainingRef.current);
      sweepRemainingRef.current -= scanBatch;

      for (let kind = 0; kind < 8; kind++) {
        const mesh = meshRefs.current[kind];
        const texOffsets = workingOffsetsRef.current[kind];
        const thresholds = workingThresholdsRef.current[kind];
        if (!mesh || !texOffsets || !thresholds) continue;

        let activeCount = activeCountsRef.current[kind];
        if (activeCount <= 0) {
          mesh.count = 0;
          mesh.visible = false;
          continue;
        }

        const mArr = mesh.instanceMatrix.array as Float32Array;
        const cArr = mesh.instanceColor?.array as Float32Array | undefined;
        const metaAttr = mesh.geometry.getAttribute("aTrashMeta") as THREE.InstancedBufferAttribute;
        const metaArr = metaAttr.array as Float32Array;

        let cursor = sweepCursorsRef.current[kind] % activeCount;
        let removedAny = false;
        const checks = Math.min(scanBatch, activeCount);

        for (let step = 0; step < checks && activeCount > 0; step++) {
          if (cursor >= activeCount) cursor = 0;
          const texOff = texOffsets[cursor];
          const threshByte = Math.max(20, Math.round(thresholds[cursor] * 255));
          if (field.maskRgba[texOff] <= threshByte) {
            const last = activeCount - 1;
            if (cursor !== last) {
              mArr.copyWithin(cursor * 16, last * 16, last * 16 + 16);
              if (cArr) cArr.copyWithin(cursor * 3, last * 3, last * 3 + 3);
              metaArr.copyWithin(cursor * 4, last * 4, last * 4 + 4);
              texOffsets[cursor] = texOffsets[last];
              thresholds[cursor] = thresholds[last];
            }
            mArr.set(ZERO_MATRIX_16, last * 16);
            activeCount = last;
            removedAny = true;
          } else {
            cursor += 1;
          }
        }

        sweepCursorsRef.current[kind] = activeCount > 0 ? cursor % activeCount : 0;
        if (removedAny) {
          activeCountsRef.current[kind] = activeCount;
          mesh.count = activeCount;
          mesh.visible = activeCount > 0;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          metaAttr.needsUpdate = true;
        }
      }
    }

    // Update tiny 220-slot helical flight meshes and clean vacated matrix slots
    flightCounts.fill(0);
    for (let i = 0; i < field.flightCount; i++) {
      const scale = field.flightScale[i];
      if (scale <= 0.08) continue;
      const kind = field.flightKind[i] % 8;
      const mesh = flightRefs.current[kind];
      if (!mesh) continue;
      const slot = flightCounts[kind];
      if (slot >= MAX_FLIGHT_PROPS) continue;

      flightDummy.position.set(field.flightX[i], field.flightY[i], field.flightZ[i]);
      flightDummy.rotation.set(field.flightRotX[i], field.flightRotY[i], 0);
      flightDummy.scale.setScalar(scale * 0.55);
      flightDummy.updateMatrix();
      mesh.setMatrixAt(slot, flightDummy.matrix);

      const pal = TRASH_PALETTES[kind];
      const ci = field.flightColor[i] % pal.length;
      flightColor.set(pal[ci]);
      mesh.setColorAt(slot, flightColor);
      flightCounts[kind] = slot + 1;
    }

    for (let k = 0; k < 8; k++) {
      const mesh = flightRefs.current[k];
      if (!mesh) continue;
      const nextCount = flightCounts[k];
      const prevCount = prevFlightCountsRef.current[k];
      if (nextCount < prevCount) {
        const mArr = mesh.instanceMatrix.array as Float32Array;
        for (let z = nextCount; z < prevCount; z++) {
          mArr.set(ZERO_MATRIX_16, z * 16);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
      mesh.count = nextCount;
      mesh.visible = nextCount > 0;
      if (nextCount > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      prevFlightCountsRef.current[k] = nextCount;
    }
  });

  return (
    <group>
      {geometries.map((geo, kind) => (
        <instancedMesh
          key={TRASH_NODE_NAMES[kind]}
          ref={(el) => {
            meshRefs.current[kind] = el;
          }}
          args={[geo, material, perKindCount]}
          frustumCulled={false}
          castShadow={false}
          receiveShadow={false}
        />
      ))}

      {flightGeos.map((geo, kind) => (
        <instancedMesh
          key={`flight-${TRASH_NODE_NAMES[kind]}`}
          ref={(el) => {
            flightRefs.current[kind] = el;
          }}
          args={[geo, flightMat, MAX_FLIGHT_PROPS]}
          frustumCulled={false}
        />
      ))}
    </group>
  );
}
