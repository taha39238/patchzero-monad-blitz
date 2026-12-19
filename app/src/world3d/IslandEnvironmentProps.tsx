import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { continentShoreRadius, getContinentHeight } from "./continentLayout";

const DISTANT_ISLANDS = [
  { angle: 0.42, dist: 270, radius: 34, height: 22, color: "#4e7c7b" },
  { angle: 1.48, dist: 315, radius: 44, height: 28, color: "#4b7578" },
  { angle: 2.55, dist: 285, radius: 29, height: 17, color: "#558280" },
  { angle: 3.72, dist: 340, radius: 48, height: 32, color: "#456e75" },
  { angle: 4.82, dist: 295, radius: 36, height: 21, color: "#4e7c7b" },
  { angle: 5.68, dist: 325, radius: 38, height: 25, color: "#4b7578" },
] as const;

function buildPalmSpots(): { x: number; y: number; z: number; rotY: number; scale: number; variant: 0 | 1 }[] {
  const spots: { x: number; y: number; z: number; rotY: number; scale: number; variant: 0 | 1 }[] = [];
  const count = 20;
  for (let i = 0; i < count; i++) {
    const theta = (i / count) * Math.PI * 2 + (i % 2 === 0 ? 0.09 : -0.07);
    const ratio = i % 3 === 0 ? 0.72 : 0.85;
    const r = continentShoreRadius(theta) * ratio;
    const x = Math.cos(theta) * r;
    const z = Math.sin(theta) * r;
    const y = getContinentHeight(x, z);
    spots.push({
      x,
      y,
      z,
      rotY: theta + (i * 1.37),
      scale: 0.88 + (i % 4) * 0.14,
      variant: i % 2 === 0 ? 0 : 1,
    });
  }
  return spots;
}

export function IslandEnvironmentProps() {
  const gltf = useGLTF("/models/nature_kit.glb");

  const palmSpots = useMemo(() => buildPalmSpots(), []);

  // Clone multi-primitive Palm trees cleanly for shadows & rich coastal silhouette
  const palmInstances = useMemo(() => {
    const palmA = gltf.scene.getObjectByName("PalmTree_A");
    const palmB = gltf.scene.getObjectByName("PalmTree_B");
    return palmSpots.map((s) => {
      const src = (s.variant === 0 ? palmA : palmB) ?? palmA ?? palmB;
      if (!src) return null;
      const clone = src.clone(true);
      clone.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
        }
      });
      return { ...s, obj: clone };
    });
  }, [gltf.scene, palmSpots]);

  // Rocks & driftwood via InstancedMesh
  const rockARef = useRef<THREE.InstancedMesh>(null);
  const rockBRef = useRef<THREE.InstancedMesh>(null);
  const driftwoodRef = useRef<THREE.InstancedMesh>(null);

  const { rockAGeo, rockAMat, rockBGeo, rockBMat, driftGeo, driftMat } = useMemo(() => {
    const rA = gltf.scene.getObjectByName("CoastalRock_A") as THREE.Mesh | undefined;
    const rB = gltf.scene.getObjectByName("CoastalRock_B") as THREE.Mesh | undefined;
    const dLog = gltf.scene.getObjectByName("DriftwoodLog") as THREE.Mesh | undefined;
    return {
      rockAGeo: rA?.geometry ?? new THREE.DodecahedronGeometry(1.2, 1),
      rockAMat: (rA?.material as THREE.Material) ?? new THREE.MeshStandardMaterial({ color: "#64748b", roughness: 0.9 }),
      rockBGeo: rB?.geometry ?? new THREE.DodecahedronGeometry(0.85, 1),
      rockBMat: (rB?.material as THREE.Material) ?? new THREE.MeshStandardMaterial({ color: "#78716c", roughness: 0.9 }),
      driftGeo: dLog?.geometry ?? new THREE.CylinderGeometry(0.2, 0.24, 3.0, 7),
      driftMat: (dLog?.material as THREE.Material) ?? new THREE.MeshStandardMaterial({ color: "#8c6d4f", roughness: 0.92 }),
    };
  }, [gltf.scene]);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (rockARef.current) {
      for (let i = 0; i < 16; i++) {
        const theta = (i / 16) * Math.PI * 2 + 0.18;
        const r = continentShoreRadius(theta) * (i % 2 === 0 ? 0.94 : 0.89);
        const x = Math.cos(theta) * r;
        const z = Math.sin(theta) * r;
        const y = getContinentHeight(x, z) - 0.18;
        dummy.position.set(x, y, z);
        dummy.rotation.set((i % 3) * 0.14, theta + i, 0);
        dummy.scale.setScalar(0.85 + (i % 4) * 0.24);
        dummy.updateMatrix();
        rockARef.current.setMatrixAt(i, dummy.matrix);
      }
      rockARef.current.instanceMatrix.needsUpdate = true;
      rockARef.current.computeBoundingSphere();
    }
    if (rockBRef.current) {
      for (let i = 0; i < 20; i++) {
        const theta = (i / 20) * Math.PI * 2 + 0.06;
        const r = continentShoreRadius(theta) * (0.88 + (i % 3) * 0.035);
        const x = Math.cos(theta) * r;
        const z = Math.sin(theta) * r;
        const y = getContinentHeight(x, z) - 0.1;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0.1, theta * 2, (i % 2) * 0.2);
        dummy.scale.setScalar(0.75 + (i % 3) * 0.28);
        dummy.updateMatrix();
        rockBRef.current.setMatrixAt(i, dummy.matrix);
      }
      rockBRef.current.instanceMatrix.needsUpdate = true;
      rockBRef.current.computeBoundingSphere();
    }
    if (driftwoodRef.current) {
      for (let i = 0; i < 10; i++) {
        const theta = (i / 10) * Math.PI * 2 + 0.33;
        const r = continentShoreRadius(theta) * 0.91;
        const x = Math.cos(theta) * r;
        const z = Math.sin(theta) * r;
        const y = getContinentHeight(x, z) - 0.05;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, theta + 0.9, 0);
        dummy.scale.setScalar(0.95 + (i % 2) * 0.25);
        dummy.updateMatrix();
        driftwoodRef.current.setMatrixAt(i, dummy.matrix);
      }
      driftwoodRef.current.instanceMatrix.needsUpdate = true;
      driftwoodRef.current.computeBoundingSphere();
    }
  }, []);

  // Gliding coastal seagulls circling high overhead (zero per-frame allocations)
  const gullRefs = useRef<(THREE.Group | null)[]>([]);
  const gullPrototype = useMemo(() => gltf.scene.getObjectByName("SeagullMesh") ?? null, [gltf.scene]);
  const gullClones = useMemo(() => {
    if (!gullPrototype) return [];
    return Array.from({ length: 14 }, (_, i) => ({
      obj: gullPrototype.clone(true),
      radius: 42 + (i % 5) * 14,
      altitude: 22 + (i % 4) * 5.5,
      speed: 0.14 + (i % 3) * 0.035,
      phase: (i / 14) * Math.PI * 2,
      scale: 0.9 + (i % 3) * 0.2,
    }));
  }, [gullPrototype]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < gullClones.length; i++) {
      const grp = gullRefs.current[i];
      if (!grp) continue;
      const g = gullClones[i];
      const ang = g.phase + t * g.speed;
      const x = Math.cos(ang) * g.radius;
      const z = Math.sin(ang) * g.radius;
      const y = g.altitude + Math.sin(t * 1.8 + g.phase) * 1.4;
      grp.position.set(x, y, z);
      grp.rotation.set(
        Math.sin(t * 2.4 + g.phase) * 0.08,
        -ang,
        Math.sin(t * 4.5 + g.phase) * 0.12
      );
    }
  });

  return (
    <group>
      {/* Stylized Coastal Palm Trees */}
      {palmInstances.map(
        (p, idx) =>
          p && (
            <primitive
              key={`palm-${idx}`}
              object={p.obj}
              position={[p.x, p.y - 0.15, p.z]}
              rotation={[0, p.rotY, 0]}
              scale={p.scale}
            />
          )
      )}

      {/* Shoreline Volcanic Boulders & Driftwood */}
      <instancedMesh ref={rockARef} args={[rockAGeo, rockAMat, 16]} castShadow receiveShadow />
      <instancedMesh ref={rockBRef} args={[rockBGeo, rockBMat, 20]} castShadow receiveShadow />
      <instancedMesh ref={driftwoodRef} args={[driftGeo, driftMat, 10]} castShadow receiveShadow />

      {/* Distant Archipelago Silhouette Peaks along Horizon */}
      {DISTANT_ISLANDS.map((isl, idx) => {
        const x = Math.cos(isl.angle) * isl.dist;
        const z = Math.sin(isl.angle) * isl.dist;
        return (
          <group key={`arch-${idx}`} position={[x, -1.5, z]} rotation={[0, isl.angle, 0]}>
            <mesh position={[0, isl.height * 0.35, 0]}>
              <coneGeometry args={[isl.radius, isl.height, 7]} />
              <meshStandardMaterial color={isl.color} roughness={0.95} metalness={0.0} />
            </mesh>
            <mesh position={[isl.radius * 0.55, isl.height * 0.2, isl.radius * 0.25]}>
              <coneGeometry args={[isl.radius * 0.65, isl.height * 0.65, 6]} />
              <meshStandardMaterial color={isl.color} roughness={0.95} metalness={0.0} />
            </mesh>
          </group>
        );
      })}

      {/* Circling Seagulls */}
      {gullClones.map((g, idx) => (
        <group
          key={`gull-${idx}`}
          ref={(el) => {
            gullRefs.current[idx] = el;
          }}
          scale={g.scale}
        >
          <primitive object={g.obj} />
        </group>
      ))}
    </group>
  );
}
