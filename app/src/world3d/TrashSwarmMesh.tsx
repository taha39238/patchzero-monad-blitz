import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  MAX_FLIGHT_PROPS,
  MAX_VISIBLE_PROPS,
  MESH_CRUSHED_CAN,
  MESH_PET_BOTTLE,
  MESH_PLASTIC_CHUNK,
  MESH_SCRAP_TIRE,
  type TrashFieldState,
} from "./trashFieldEngine";

const BOTTLE_COLORS = ["#38bdf8", "#0ea5e9", "#34d399", "#e0f2fe"] as const;
const CAN_COLORS = ["#ef4444", "#eab308", "#14b8a6", "#f4f1ea"] as const;
const CHUNK_COLORS = ["#eab308", "#fb923c", "#e2e8f0", "#22d3ee"] as const;
const SCRAP_COLORS = ["#475569", "#7c2d12", "#334155", "#57534e"] as const;

const BUCKET_CAPACITY = MAX_VISIBLE_PROPS + MAX_FLIGHT_PROPS;

function createCrushedBottleGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, -0.24),
    new THREE.Vector2(0.115, -0.23),
    new THREE.Vector2(0.125, -0.14),
    new THREE.Vector2(0.115, 0.04),
    new THREE.Vector2(0.088, 0.13),
    new THREE.Vector2(0.042, 0.19),
    new THREE.Vector2(0.045, 0.24),
    new THREE.Vector2(0.052, 0.255),
    new THREE.Vector2(0.001, 0.26),
  ];
  const geo = new THREE.LatheGeometry(pts, 8);
  geo.rotateZ(Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    if (x > -0.17 && x < 0.13) {
      y *= 0.56 + 0.14 * Math.sin(x * 26.0);
      z *= 1.16;
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createCrushedCanGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.11, 0.11, 0.34, 8, 3);
  geo.rotateZ(Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const waist = Math.max(0, 1 - Math.abs(x) / 0.16);
    y *= 1 - waist * 0.48;
    z *= 1 + waist * 0.24;
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createPlasticChunkGeometry(): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(0.22, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, pos.getX(i) * 1.25, pos.getY(i) * 0.58, pos.getZ(i) * 0.96);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createScrapTireGeometry(): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(0.24, 0.095, 6, 12);
  geo.rotateX(Math.PI / 2);
  return geo;
}

export function TrashSwarmMesh({ field }: { field: TrashFieldState }) {
  const bottleRef = useRef<THREE.InstancedMesh>(null);
  const canRef = useRef<THREE.InstancedMesh>(null);
  const chunkRef = useRef<THREE.InstancedMesh>(null);
  const scrapRef = useRef<THREE.InstancedMesh>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorScratch = useMemo(() => new THREE.Color(), []);

  const assets = useMemo(() => {
    return {
      bottleGeo: createCrushedBottleGeometry(),
      canGeo: createCrushedCanGeometry(),
      chunkGeo: createPlasticChunkGeometry(),
      scrapGeo: createScrapTireGeometry(),
      bottleMat: new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 0.08 }),
      canMat: new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.72 }),
      chunkMat: new THREE.MeshStandardMaterial({ roughness: 0.58, metalness: 0.14 }),
      scrapMat: new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.28 }),
    };
  }, []);

  useEffect(() => {
    return () => {
      assets.bottleGeo.dispose();
      assets.canGeo.dispose();
      assets.chunkGeo.dispose();
      assets.scrapGeo.dispose();
      assets.bottleMat.dispose();
      assets.canMat.dispose();
      assets.chunkMat.dispose();
      assets.scrapMat.dispose();
    };
  }, [assets]);

  useFrame(() => {
    const bMesh = bottleRef.current;
    const cMesh = canRef.current;
    const kMesh = chunkRef.current;
    const sMesh = scrapRef.current;
    if (!bMesh || !cMesh || !kMesh || !sMesh) return;

    let bCount = 0;
    let cCount = 0;
    let kCount = 0;
    let sCount = 0;

    // 1. Streaming static props around player
    for (let i = 0; i < field.streamCount; i++) {
      dummy.position.set(field.streamX[i], field.streamY[i], field.streamZ[i]);
      dummy.rotation.set(field.streamRotX[i], field.streamRotY[i], field.streamRotZ[i]);
      dummy.scale.setScalar(field.streamScale[i]);
      dummy.updateMatrix();

      const kind = field.streamKind[i];
      const ci = field.streamColor[i] & 3;
      if (kind === MESH_PET_BOTTLE && bCount < BUCKET_CAPACITY) {
        bMesh.setMatrixAt(bCount, dummy.matrix);
        colorScratch.set(BOTTLE_COLORS[ci]);
        bMesh.setColorAt(bCount, colorScratch);
        bCount++;
      } else if (kind === MESH_CRUSHED_CAN && cCount < BUCKET_CAPACITY) {
        cMesh.setMatrixAt(cCount, dummy.matrix);
        colorScratch.set(CAN_COLORS[ci]);
        cMesh.setColorAt(cCount, colorScratch);
        cCount++;
      } else if (kind === MESH_PLASTIC_CHUNK && kCount < BUCKET_CAPACITY) {
        kMesh.setMatrixAt(kCount, dummy.matrix);
        colorScratch.set(CHUNK_COLORS[ci]);
        kMesh.setColorAt(kCount, colorScratch);
        kCount++;
      } else if (kind === MESH_SCRAP_TIRE && sCount < BUCKET_CAPACITY) {
        sMesh.setMatrixAt(sCount, dummy.matrix);
        colorScratch.set(SCRAP_COLORS[ci]);
        sMesh.setColorAt(sCount, colorScratch);
        sCount++;
      }
    }

    // 2. Helical suction flight pieces flying into the handheld nozzle
    for (let i = 0; i < field.flightCount; i++) {
      dummy.position.set(field.flightX[i], field.flightY[i], field.flightZ[i]);
      dummy.rotation.set(field.flightRotX[i], field.flightRotY[i], 0);
      dummy.scale.setScalar(field.flightScale[i]);
      dummy.updateMatrix();

      const kind = field.flightKind[i];
      const ci = field.flightColor[i] & 3;
      if (kind === MESH_PET_BOTTLE && bCount < BUCKET_CAPACITY) {
        bMesh.setMatrixAt(bCount, dummy.matrix);
        colorScratch.set(BOTTLE_COLORS[ci]);
        bMesh.setColorAt(bCount, colorScratch);
        bCount++;
      } else if (kind === MESH_CRUSHED_CAN && cCount < BUCKET_CAPACITY) {
        cMesh.setMatrixAt(cCount, dummy.matrix);
        colorScratch.set(CAN_COLORS[ci]);
        cMesh.setColorAt(cCount, colorScratch);
        cCount++;
      } else if (kind === MESH_PLASTIC_CHUNK && kCount < BUCKET_CAPACITY) {
        kMesh.setMatrixAt(kCount, dummy.matrix);
        colorScratch.set(CHUNK_COLORS[ci]);
        kMesh.setColorAt(kCount, colorScratch);
        kCount++;
      } else if (sCount < BUCKET_CAPACITY) {
        sMesh.setMatrixAt(sCount, dummy.matrix);
        colorScratch.set(SCRAP_COLORS[ci]);
        sMesh.setColorAt(sCount, colorScratch);
        sCount++;
      }
    }

    bMesh.count = bCount;
    cMesh.count = cCount;
    kMesh.count = kCount;
    sMesh.count = sCount;

    bMesh.instanceMatrix.needsUpdate = true;
    cMesh.instanceMatrix.needsUpdate = true;
    kMesh.instanceMatrix.needsUpdate = true;
    sMesh.instanceMatrix.needsUpdate = true;
    if (bMesh.instanceColor) bMesh.instanceColor.needsUpdate = true;
    if (cMesh.instanceColor) cMesh.instanceColor.needsUpdate = true;
    if (kMesh.instanceColor) kMesh.instanceColor.needsUpdate = true;
    if (sMesh.instanceColor) sMesh.instanceColor.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh
        ref={bottleRef}
        args={[assets.bottleGeo, assets.bottleMat, BUCKET_CAPACITY]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={canRef}
        args={[assets.canGeo, assets.canMat, BUCKET_CAPACITY]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={chunkRef}
        args={[assets.chunkGeo, assets.chunkMat, BUCKET_CAPACITY]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={scrapRef}
        args={[assets.scrapGeo, assets.scrapMat, BUCKET_CAPACITY]}
        frustumCulled={false}
      />
    </group>
  );
}
