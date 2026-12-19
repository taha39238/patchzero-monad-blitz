import { useGLTF } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { soundEngine } from "../audio/soundEngine";
import {
  ZERO_ADDRESS,
  runnerColorFromAddress,
  type ArenaSnapshot,
  type CleanBrushStamp,
  type TelemetryRunner,
} from "../oceanClient";
import { FirstPersonController, type FpsInputState } from "./FirstPersonController";
import { FirstPersonVacuumViewmodel } from "./FirstPersonVacuumViewmodel";
import { GpuTrashField } from "./GpuTrashField";
import { InstancedGrassField } from "./InstancedGrassField";
import { IslandEnvironmentProps } from "./IslandEnvironmentProps";
import { OceanWaterShader } from "./OceanWaterShader";
import { PlayerRunner } from "./PlayerRunner";
import { SkyDomeShader } from "./SkyDomeShader";
import { TrashIslandTerrain } from "./TrashIslandTerrain";
import {
  CHUNK_COUNT,
  WORLD_HALF_EXTENT,
  chunkIdToWorldCenter,
  continentShoreRadius,
  getContinentHeight,
  getPlayerSpawnPoint,
  resolveContinentMovement,
} from "./continentLayout";
import { createMaritimeEnvTexture } from "./proceduralMaterials";
import {
  computeVacuumTargetPoint,
  applyCleanStamps,
  createTrashField,
  createTrashMaskTexture,
  getTrashSurfaceHeight,
  stepTrashField,
  syncRemoteChunks,
  type TrashFieldState,
} from "./trashFieldEngine";
import {
  DEFAULT_UPGRADE_LEVELS,
  getVacuumStats,
  type VacuumUpgradeLevels,
} from "./vacuumUpgrades";

export interface FloatingPopup {
  id: string;
  text: string;
  color: string;
  createdAt: number;
}

export type StageCameraMode = "overview" | "follow" | "fps";

interface IslandSceneProps {
  mode: "play" | "stage" | "showcase";
  snapshot: ArenaSnapshot | null;
  runnerIds: string[];
  telemetryMapRef: React.MutableRefObject<Map<string, TelemetryRunner>>;
  stageCamMode?: StageCameraMode;
  spectateTargetId?: string | null;
  remoteStampsRef?: React.MutableRefObject<CleanBrushStamp[]>;
  remoteStampResetVersion?: number;
  localPlayerId?: string;
  spawnSlot?: number;
  captainName?: string;
  localColor?: string;
  overdriveActive?: boolean;
  rushActive?: boolean;
  rushZoneCenter?: { x: number; z: number };
  canMove?: boolean;
  mobileAutoVacuum?: boolean;
  vacuumLevels?: VacuumUpgradeLevels;
  onAutoVacuumChange?: (auto: boolean) => void;
  onUnitsCollected?: (units: number, creditsEarned: number) => void;
  onChunkCommit?: (chunkId: number, units: number) => void;
  onTelemetryTick?: (
    x: number,
    z: number,
    yaw: number,
    vx: number,
    vz: number,
    speed: number,
    vacuuming: boolean,
    stamps?: CleanBrushStamp[]
  ) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onFieldProgress?: (cleaned: number, total: number) => void;
}

function MaritimeIBLRig() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const envTex = createMaritimeEnvTexture(gl);
    scene.environment = envTex;
    scene.environmentIntensity = 0.85;
    return () => {
      if (scene.environment === envTex) {
        scene.environment = null;
      }
      envTex.dispose();
    };
  }, [gl, scene]);
  return null;
}

function ShorelineBoomRing() {
  const boomRef = useRef<THREE.InstancedMesh>(null);
  const boomMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#eab308",
        roughness: 0.45,
        metalness: 0.25,
      }),
    []
  );

  useEffect(() => () => boomMat.dispose(), [boomMat]);

  useEffect(() => {
    if (!boomRef.current) return;
    const dummy = new THREE.Object3D();
    const count = 96;
    for (let i = 0; i < count; i++) {
      const theta = (i / count) * Math.PI * 2;
      const r = continentShoreRadius(theta) + 0.85;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      dummy.position.set(x, 0.16, z);
      dummy.rotation.set(0, -theta, Math.PI / 2);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      boomRef.current.setMatrixAt(i, dummy.matrix);
    }
    boomRef.current.instanceMatrix.needsUpdate = true;
    boomRef.current.computeBoundingSphere();
  }, []);

  return (
    <instancedMesh
      ref={boomRef}
      args={[undefined, undefined, 96]}
      material={boomMat}
      castShadow
      receiveShadow
    >
      <cylinderGeometry args={[0.34, 0.34, 3.2, 8]} />
    </instancedMesh>
  );
}

function CentralSponsorTower({
  topSponsorName,
  topSponsorMon,
  naturePct,
  unlockPct,
}: {
  topSponsorName: string;
  topSponsorMon: string;
  naturePct: number;
  unlockPct: number;
}) {
  const drumRef = useRef<THREE.Group>(null);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const pulseMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const prevKeyRef = useRef<string | null>(null);
  const pulseAgeRef = useRef<number>(99);
  const [bannerTex, setBannerTex] = useState<THREE.CanvasTexture | null>(null);

  const labelText = (topSponsorName || "MONAD BLITZ").trim().toUpperCase() || "MONAD BLITZ";
  const subText = `${topSponsorMon || "0.100"} MON · %${naturePct} DOĞA · %${unlockPct} AÇILDI`;

  useEffect(() => {
    const key = `${labelText}:${topSponsorMon}`;
    if (prevKeyRef.current !== null && prevKeyRef.current !== key) {
      pulseAgeRef.current = 0;
    }
    prevKeyRef.current = key;
  }, [labelText, topSponsorMon]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Deep maritime steel slate background
    ctx.fillStyle = "#0e151d";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle vertical technical grid stripes
    ctx.fillStyle = "rgba(255, 255, 255, 0.03)";
    for (let x = 0; x < canvas.width; x += 64) {
      ctx.fillRect(x, 0, 2, canvas.height);
    }

    // Top & bottom industrial amber/cyan borders
    ctx.fillStyle = "#eab308";
    ctx.fillRect(0, 0, canvas.width, 14);
    ctx.fillStyle = "#22d3ee";
    ctx.fillRect(0, canvas.height - 14, canvas.width, 14);

    // Left/right seam accent markers (align cleanly at 180deg repeat seams)
    ctx.fillStyle = "#eab308";
    ctx.fillRect(10, 24, 8, canvas.height - 48);
    ctx.fillRect(canvas.width - 18, 24, 8, canvas.height - 48);

    // Top micro eyebrow
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#facc15";
    ctx.font = "700 26px 'Space Grotesk', system-ui, sans-serif";
    ctx.fillText("★  ANA SPONSOR · ORTA KULE  ★", canvas.width / 2, 52);

    // Auto-fitted bold sponsor name
    let fontSize = 74;
    const maxW = 900;
    while (fontSize > 32) {
      ctx.font = `800 ${fontSize}px 'Space Grotesk', system-ui, sans-serif`;
      if (ctx.measureText(labelText).width <= maxW) break;
      fontSize -= 4;
    }
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(labelText, canvas.width / 2, 132);

    // Bottom live escrow metrics
    ctx.fillStyle = "#38bdf8";
    ctx.font = "600 28px 'IBM Plex Mono', monospace";
    ctx.fillText(subText, canvas.width / 2, 206);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(2, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    setBannerTex(tex);
    return () => {
      tex.dispose();
    };
  }, [labelText, subText, topSponsorMon]);

  useFrame((_, delta) => {
    if (drumRef.current) {
      drumRef.current.rotation.y += delta * 0.35;
    }
    if (pulseAgeRef.current < 1.8) {
      pulseAgeRef.current += delta;
      const t = Math.min(1, pulseAgeRef.current / 1.8);
      if (pulseRingRef.current && pulseMatRef.current) {
        pulseRingRef.current.visible = true;
        const s = 1 + t * 2.6;
        pulseRingRef.current.scale.set(s, 1, s);
        pulseRingRef.current.position.y = 12.2 + t * 6.8;
        pulseMatRef.current.opacity = (1 - t) * 0.78;
      }
    } else if (pulseRingRef.current) {
      pulseRingRef.current.visible = false;
    }
  });

  return (
    <group>
      {/* Steel mast extension rising directly from central Hub mast */}
      <mesh position={[0, 14.1, 0]} castShadow>
        <cylinderGeometry args={[0.24, 0.3, 5.2, 10]} />
        <meshStandardMaterial color="#64748b" metalness={0.78} roughness={0.36} />
      </mesh>

      {/* Top beacon finial */}
      <mesh position={[0, 16.75, 0]}>
        <sphereGeometry args={[0.42, 12, 8]} />
        <meshStandardMaterial
          color="#22d3ee"
          emissive="#22d3ee"
          emissiveIntensity={2.0}
          roughness={0.2}
        />
      </mesh>

      {/* Rotating 360-degree LED Sponsor Drum */}
      <group ref={drumRef} position={[0, 14.2, 0]}>
        {/* Structural steel top & bottom collar rings */}
        <mesh position={[0, 1.56, 0]} castShadow>
          <cylinderGeometry args={[3.48, 3.48, 0.26, 8]} />
          <meshStandardMaterial color="#273240" metalness={0.72} roughness={0.45} />
        </mesh>
        <mesh position={[0, -1.56, 0]} castShadow>
          <cylinderGeometry args={[3.48, 3.48, 0.26, 8]} />
          <meshStandardMaterial color="#273240" metalness={0.72} roughness={0.45} />
        </mesh>
        {/* Solid dark inner core */}
        <mesh>
          <cylinderGeometry args={[3.22, 3.22, 2.86, 24]} />
          <meshStandardMaterial color="#0b1118" roughness={0.75} metalness={0.3} />
        </mesh>
        {/* Curved 360 LED display surface */}
        {bannerTex && (
          <mesh>
            <cylinderGeometry args={[3.36, 3.36, 2.85, 32, 1, true]} />
            <meshStandardMaterial
              map={bannerTex}
              emissiveMap={bannerTex}
              emissive="#ffffff"
              emissiveIntensity={0.68}
              roughness={0.34}
              metalness={0.1}
            />
          </mesh>
        )}
      </group>

      {/* Takeover pulse ring when a new sponsor claims the central tower */}
      <mesh ref={pulseRingRef} position={[0, 12.2, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[3.2, 3.85, 32]} />
        <meshBasicMaterial
          ref={pulseMatRef}
          color="#eab308"
          transparent
          opacity={0}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function SalvageHub({
  cleanPercent,
  topSponsorName,
  topSponsorMon,
  naturePct,
  unlockPct,
}: {
  cleanPercent: number;
  topSponsorName?: string;
  topSponsorMon?: string;
  naturePct?: number;
  unlockPct?: number;
}) {
  const gltf = useGLTF("/models/salvage_hub.glb");
  const radarRef = useRef<THREE.Object3D | null>(null);

  const scene = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
      }
    });
    radarRef.current = clone.getObjectByName("HubRadar") ?? null;
    return clone;
  }, [gltf.scene]);

  useFrame((_, delta) => {
    if (radarRef.current) {
      radarRef.current.rotation.y += delta * 1.4;
    }
  });

  const baseY = useMemo(() => getContinentHeight(0, 0) - 1.15, []);

  return (
    <group position={[0, baseY, 0]}>
      <primitive object={scene} />
      <CentralSponsorTower
        topSponsorName={topSponsorName || "Monad Blitz"}
        topSponsorMon={topSponsorMon || "0.100"}
        naturePct={naturePct ?? 65}
        unlockPct={unlockPct ?? 0}
      />
      {cleanPercent >= 85 && (
        <mesh position={[0, 18, 0]}>
          <cylinderGeometry args={[0.35, 1.8, 22, 16, 1, true]} />
          <meshBasicMaterial
            color="#eab308"
            transparent
            opacity={0.2}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}

/** Vertical salvage beacon beams pulsing into the sky on /stage whenever chunks finish on-chain. */
function StageChunkBeams({ chunkOwners }: { chunkOwners: string[] }) {
  const MAX_BEAMS = 24;
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const prevOwnersRef = useRef<string[]>(Array(CHUNK_COUNT).fill(ZERO_ADDRESS));
  const beams = useMemo(
    () =>
      Array.from({ length: MAX_BEAMS }, () => ({
        x: 0,
        z: 0,
        age: 1,
        color: "#eab308",
      })),
    []
  );
  const cursorRef = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colScratch = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    const prev = prevOwnersRef.current;
    const isInitial = prev.every((p) => p === ZERO_ADDRESS);
    for (let i = 0; i < Math.min(CHUNK_COUNT, chunkOwners.length); i++) {
      const nextOwner = chunkOwners[i] ?? ZERO_ADDRESS;
      if (prev[i] === ZERO_ADDRESS && nextOwner !== ZERO_ADDRESS && !isInitial) {
        const pt = chunkIdToWorldCenter(i);
        const b = beams[cursorRef.current];
        b.x = pt.x;
        b.z = pt.z;
        b.age = 0;
        b.color = runnerColorFromAddress(nextOwner);
        cursorRef.current = (cursorRef.current + 1) % MAX_BEAMS;
      }
      prev[i] = nextOwner;
    }
  }, [chunkOwners, beams]);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    let dirtyCol = false;
    for (let i = 0; i < MAX_BEAMS; i++) {
      const b = beams[i];
      if (b.age >= 1) {
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      b.age = Math.min(1, b.age + delta / 1.5);
      const scaleXZ = 1.0 - b.age * 0.65;
      const scaleY = Math.sin(b.age * Math.PI) * 1.15;
      dummy.position.set(b.x, 12 * scaleY, b.z);
      dummy.scale.set(scaleXZ, scaleY, scaleXZ);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      colScratch.set(b.color);
      mesh.setColorAt(i, colScratch);
      dirtyCol = true;
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (dirtyCol && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, MAX_BEAMS]} frustumCulled={false}>
      <cylinderGeometry args={[0.45, 2.0, 24, 12, 1, true]} />
      <meshBasicMaterial transparent opacity={0.42} side={THREE.DoubleSide} depthWrite={false} />
    </instancedMesh>
  );
}

/** 3D Golden + Monad Purple beacon rendered on the island during the last-30s 2x RUSH finale. */
function RushGoldenBeacon({
  active,
  center = { x: 0, z: -26 },
}: {
  active: boolean;
  center?: { x: number; z: number };
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const gemRef = useRef<THREE.Mesh>(null);
  const beamRef = useRef<THREE.Mesh>(null);
  const baseY = useMemo(() => getContinentHeight(center.x, center.z) + 0.28, [center.x, center.z]);

  useFrame((state, delta) => {
    if (!active) return;
    const t = state.clock.elapsedTime;
    if (ringRef.current) {
      ringRef.current.rotation.z += delta * 1.1;
      const pulse = 1 + Math.sin(t * 4.5) * 0.06;
      ringRef.current.scale.set(pulse, pulse, 1);
    }
    if (gemRef.current) {
      gemRef.current.rotation.y += delta * 2.2;
      gemRef.current.position.y = 5.4 + Math.sin(t * 3.2) * 0.55;
    }
    if (beamRef.current) {
      const mat = beamRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.22 + Math.sin(t * 5.0) * 0.07;
    }
  });

  if (!active) return null;

  return (
    <group position={[center.x, baseY, center.z]}>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.2, 0]}>
        <torusGeometry args={[7.2, 0.24, 12, 48]} />
        <meshStandardMaterial
          color="#f5c431"
          emissive="#eab308"
          emissiveIntensity={1.6}
          roughness={0.25}
          metalness={0.5}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.14, 0]}>
        <ringGeometry args={[5.8, 6.7, 48]} />
        <meshBasicMaterial color="#836ef9" transparent opacity={0.45} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh ref={beamRef} position={[0, 22, 0]}>
        <cylinderGeometry args={[1.1, 3.6, 44, 24, 1, true]} />
        <meshBasicMaterial color="#f5c431" transparent opacity={0.26} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh ref={gemRef} position={[0, 5.4, 0]}>
        <octahedronGeometry args={[1.55, 0]} />
        <meshStandardMaterial
          color="#836ef9"
          emissive="#a78bfa"
          emissiveIntensity={1.4}
          roughness={0.2}
          metalness={0.6}
        />
      </mesh>
    </group>
  );
}

function PlayWorld({
  snapshot,
  runnerIds,
  telemetryMapRef,
  remoteStampsRef,
  remoteStampResetVersion = 0,
  localPlayerId,
  spawnSlot,
  overdriveActive,
  rushActive = false,
  rushZoneCenter,
  canMove,
  mobileAutoVacuum,
  vacuumLevels,
  sunLightRef,
  fpsInputRef,
  onAutoVacuumChange,
  onUnitsCollected,
  onChunkCommit,
  onTelemetryTick,
  onPointerLockChange,
  onTouchPadChange,
  onFieldProgress,
}: Omit<IslandSceneProps, "mode"> & {
  sunLightRef: React.MutableRefObject<THREE.DirectionalLight | null>;
  fpsInputRef: React.MutableRefObject<FpsInputState>;
  onTouchPadChange: (ui: { active: boolean; ax: number; ay: number; kx: number; ky: number }) => void;
}) {
  const { camera } = useThree();
  const hasMovedRef = useRef(false);
  const initialSpawn = useMemo(
    () => getPlayerSpawnPoint(localPlayerId || "local", spawnSlot),
    [localPlayerId, spawnSlot]
  );

  const playerPosRef = useRef(new THREE.Vector3(initialSpawn.x, initialSpawn.y, initialSpawn.z));
  useEffect(() => {
    if (!canMove && !hasMovedRef.current) {
      playerPosRef.current.set(initialSpawn.x, initialSpawn.y, initialSpawn.z);
    }
  }, [initialSpawn, canMove]);
  const velocityRef = useRef({ vx: 0, vz: 0 });
  const walkSpeedRef = useRef(0);
  const bobPhaseRef = useRef(0);
  const lastRoundRef = useRef<number>(snapshot?.roundId ?? 1);
  const lastTelemetryRef = useRef(0);
  const lastProgressEmitRef = useRef(0);
  const pendingStampsRef = useRef<CleanBrushStamp[]>([]);
  const lastStampPosRef = useRef<{ x: number; z: number } | null>(null);
  const lastAppliedStampSeqRef = useRef(0);
  const baselineChunksRef = useRef<number[] | null>(null);

  const nozzleWorldPosRef = useRef(new THREE.Vector3(initialSpawn.x, initialSpawn.y + 1.4, initialSpawn.z));
  const suctionTargetRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const scratchSuctionTarget = useMemo(() => ({ x: 0, y: 0, z: 0 }), []);
  const pendingUiRef = useRef({ units: 0, credits: 0, lastFlushMs: 0 });

  const eulerScratch = useMemo(() => new THREE.Euler(0, 0, 0, "YXZ"), []);
  const aimDirScratch = useMemo(() => new THREE.Vector3(0, 0, -1), []);

  const roundId = snapshot?.roundId ?? 1;
  const field = useMemo(() => createTrashField(roundId), [roundId, remoteStampResetVersion]);
  const maskTexture = useMemo(() => createTrashMaskTexture(field), [field]);
  useEffect(() => () => maskTexture.dispose(), [maskTexture]);

  useEffect(() => {
    lastAppliedStampSeqRef.current = 0;
    baselineChunksRef.current = null;
    pendingStampsRef.current = [];
    lastStampPosRef.current = null;
  }, [field]);

  useEffect(() => {
    onFieldProgress?.(field.cleanedUnits, field.totalTrashUnits);
  }, [field, onFieldProgress]);

  useEffect(() => {
    if (snapshot && snapshot.roundId !== lastRoundRef.current) {
      lastRoundRef.current = snapshot.roundId;
      pendingUiRef.current.units = 0;
      pendingUiRef.current.credits = 0;
    }
  }, [snapshot]);

  useEffect(() => {
    if (!remoteStampsRef || !snapshot?.chunkCleared) return;
    if (baselineChunksRef.current === null) {
      baselineChunksRef.current = [...snapshot.chunkCleared];
      return;
    }
    const deltas = snapshot.chunkCleared.map((v, i) => Math.max(0, v - (baselineChunksRef.current?.[i] ?? 0)));
    if (deltas.some((d) => d > 0)) {
      syncRemoteChunks(field, deltas);
    }
  }, [field, snapshot?.chunkCleared, remoteStampsRef]);

  const vacuumStats = useMemo(
    () => getVacuumStats(vacuumLevels ?? DEFAULT_UPGRADE_LEVELS, Boolean(overdriveActive)),
    [vacuumLevels, overdriveActive]
  );

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const pos = playerPosRef.current;

    if (remoteStampsRef?.current && remoteStampsRef.current.length > 0) {
      const myId = localPlayerId?.toLowerCase();
      let maxSeq = lastAppliedStampSeqRef.current;
      const incoming: CleanBrushStamp[] = [];
      for (let i = 0; i < remoteStampsRef.current.length; i++) {
        const st = remoteStampsRef.current[i];
        const seq = st.seq ?? i + 1;
        if (seq <= lastAppliedStampSeqRef.current) continue;
        if (seq > maxSeq) maxSeq = seq;
        // Skip our own echoed stamps so local trash stays for stepTrashField credit/sound accrual
        if (st.sender && myId && st.sender === myId) continue;
        incoming.push(st);
      }
      lastAppliedStampSeqRef.current = maxSeq;
      if (incoming.length > 0) {
        applyCleanStamps(field, incoming);
      }
    }

    if (!canMove) {
      // Pre-join live coastal showcase sweep right over the 3D garbage island
      const t = state.clock.elapsedTime * 0.14;
      const r = 56;
      camera.position.set(Math.cos(t) * r, 16.5, Math.sin(t) * r);
      camera.lookAt(0, 3.0, 0);
      walkSpeedRef.current = 0;
      suctionTargetRef.current = null;
      return;
    }
    hasMovedRef.current = true;

    const inp = fpsInputRef.current;
    const yaw = inp.yaw;
    const pitch = inp.pitch;

    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    const worldInX = rightX * inp.moveX + fwdX * -inp.moveZ;
    const worldInZ = rightZ * inp.moveX + fwdZ * -inp.moveZ;

    const baseMove = inp.turbo ? 11.8 : inp.isVacuuming ? 6.4 : 8.8;
    const maxSpeed = baseMove * vacuumStats.moveSpeedBonus;
    velocityRef.current.vx = THREE.MathUtils.damp(velocityRef.current.vx, worldInX * maxSpeed, 14, delta);
    velocityRef.current.vz = THREE.MathUtils.damp(velocityRef.current.vz, worldInZ * maxSpeed, 14, delta);

    const resolved = resolveContinentMovement(
      pos.x,
      pos.z,
      velocityRef.current.vx * delta,
      velocityRef.current.vz * delta
    );
    const actualDx = resolved.x - pos.x;
    const actualDz = resolved.z - pos.z;
    const actualSpeed = delta > 0.0001 ? Math.hypot(actualDx, actualDz) / delta : 0;
    if (delta > 0.0001 && resolved.hitObstacle) {
      velocityRef.current.vx = actualDx / delta;
      velocityRef.current.vz = actualDz / delta;
    }

    const surfaceY = getTrashSurfaceHeight(field, resolved.x, resolved.z);
    pos.set(resolved.x, surfaceY, resolved.z);
    walkSpeedRef.current = actualSpeed;

    bobPhaseRef.current += delta * (actualSpeed > 0.4 ? 8.2 : 1.2);
    const stepBob = actualSpeed > 0.4 ? Math.sin(bobPhaseRef.current) * 0.048 : 0;
    const vacJitter = inp.isVacuuming ? Math.sin(state.clock.elapsedTime * 34) * 0.0028 : 0;

    camera.position.set(
      pos.x,
      THREE.MathUtils.damp(camera.position.y, pos.y + 1.78 + stepBob + vacJitter, 18, delta),
      pos.z
    );
    eulerScratch.set(pitch, yaw, 0, "YXZ");
    camera.quaternion.setFromEuler(eulerScratch);

    aimDirScratch.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

    const clearedThisFrame = stepTrashField(field, {
      delta,
      playerX: pos.x,
      playerY: pos.y,
      playerZ: pos.z,
      aimDirX: aimDirScratch.x,
      aimDirY: aimDirScratch.y,
      aimDirZ: aimDirScratch.z,
      nozzleX: nozzleWorldPosRef.current.x,
      nozzleY: nozzleWorldPosRef.current.y,
      nozzleZ: nozzleWorldPosRef.current.z,
      stats: vacuumStats,
      isVacuuming: inp.isVacuuming,
      onUnitsCollected: (units, credits) => {
        pendingUiRef.current.units += units;
        pendingUiRef.current.credits += credits;
        soundEngine.playTrashPop(Math.min(1, field.flightCount / 18));
      },
      onChunkCommit: (cid, units) => {
        onChunkCommit?.(cid, units);
      },
    });

    if (inp.isVacuuming) {
      const tp = computeVacuumTargetPoint(
        pos.x,
        pos.y,
        pos.z,
        aimDirScratch.x,
        aimDirScratch.y,
        aimDirScratch.z,
        vacuumStats.intakeRadius
      );
      scratchSuctionTarget.x = tp.x;
      scratchSuctionTarget.y = tp.y;
      scratchSuctionTarget.z = tp.z;
      suctionTargetRef.current = scratchSuctionTarget;

      const prevStamp = lastStampPosRef.current;
      const dist = prevStamp ? Math.hypot(tp.x - prevStamp.x, tp.z - prevStamp.z) : 99;
      if (clearedThisFrame > 0 && dist >= 0.45) {
        lastStampPosRef.current = { x: tp.x, z: tp.z };
        if (pendingStampsRef.current.length < 32) {
          pendingStampsRef.current.push({
            x: Number(tp.x.toFixed(2)),
            z: Number(tp.z.toFixed(2)),
            r: Number(vacuumStats.brushRadius.toFixed(2)),
          });
        }
      }
    } else {
      suctionTargetRef.current = null;
    }

    soundEngine.setVacuumLoad(
      clearedThisFrame > 0 || field.flightCount > 0 ? 1.0 : inp.isVacuuming ? 0.35 : 0.06
    );

    const nowMs = performance.now();
    if (
      pendingUiRef.current.units > 0 &&
      (nowMs - pendingUiRef.current.lastFlushMs >= 95 || !inp.isVacuuming)
    ) {
      const u = pendingUiRef.current.units;
      const c = pendingUiRef.current.credits;
      pendingUiRef.current.units = 0;
      pendingUiRef.current.credits = 0;
      pendingUiRef.current.lastFlushMs = nowMs;
      onUnitsCollected?.(u, c);
    }

    if (nowMs - lastProgressEmitRef.current > 240) {
      lastProgressEmitRef.current = nowMs;
      onFieldProgress?.(field.cleanedUnits, field.totalTrashUnits);
    }

    if (onTelemetryTick && nowMs - lastTelemetryRef.current > 120) {
      lastTelemetryRef.current = nowMs;
      const batch =
        pendingStampsRef.current.length > 0 ? pendingStampsRef.current.splice(0, 16) : undefined;
      onTelemetryTick(
        pos.x,
        pos.z,
        yaw + Math.PI,
        velocityRef.current.vx,
        velocityRef.current.vz,
        actualSpeed,
        inp.isVacuuming,
        batch
      );
    }

    if (sunLightRef.current) {
      sunLightRef.current.position.set(pos.x + 34, 62, pos.z + 26);
      sunLightRef.current.target.position.set(pos.x, 0, pos.z);
      sunLightRef.current.target.updateMatrixWorld();
    }
  });

  const cleanPercent = snapshot?.cleanPercent ?? 0;
  const remoteIds = useMemo(
    () =>
      runnerIds
        .filter((id) => id.toLowerCase() !== (localPlayerId ?? "").toLowerCase())
        .slice(0, 20),
    [runnerIds, localPlayerId]
  );

  return (
    <>
      <FirstPersonController
        enabled={Boolean(canMove)}
        initialYaw={initialSpawn.yaw}
        overdriveActive={Boolean(overdriveActive)}
        mobileAutoVacuum={mobileAutoVacuum}
        inputRef={fpsInputRef}
        onPointerLockChange={onPointerLockChange}
        onAutoVacuumChange={onAutoVacuumChange}
        onTouchPadChange={onTouchPadChange}
      />
      {canMove && (
        <FirstPersonVacuumViewmodel
          fpsInputRef={fpsInputRef}
          overdriveActive={Boolean(overdriveActive)}
          walkSpeedRef={walkSpeedRef}
          levels={vacuumLevels ?? DEFAULT_UPGRADE_LEVELS}
          brushRadius={vacuumStats.brushRadius}
          nozzleWorldPosRef={nozzleWorldPosRef}
          suctionTargetRef={suctionTargetRef}
        />
      )}

      <SkyDomeShader cleanPercent={cleanPercent} />
      <MaritimeIBLRig />
      <TrashIslandTerrain field={field} maskTexture={maskTexture} />
      <GpuTrashField
        field={field}
        maskTexture={maskTexture}
        suctionTargetRef={suctionTargetRef}
        brushRadius={vacuumStats.brushRadius}
      />
      <InstancedGrassField seed={roundId} maskTexture={maskTexture} />
      <IslandEnvironmentProps />
      <ShorelineBoomRing />
      <SalvageHub
        cleanPercent={cleanPercent}
        topSponsorName={snapshot?.topSponsorName}
        topSponsorMon={snapshot?.topSponsorMon ?? snapshot?.bountyMon}
        naturePct={snapshot?.natureFundBps ? Math.round(snapshot.natureFundBps / 100) : 65}
        unlockPct={snapshot?.unlockProgressPct ?? cleanPercent}
      />
      <OceanWaterShader cleanPercent={cleanPercent} />
      <RushGoldenBeacon active={rushActive} center={rushZoneCenter} />

      {remoteIds.map((id, i) => {
        const r = telemetryMapRef.current.get(id);
        return (
          <PlayerRunner
            key={id}
            id={id}
            x={r?.x ?? 0}
            y={getContinentHeight(r?.x ?? 0, r?.z ?? 0)}
            z={r?.z ?? -18}
            yaw={r?.yaw ?? 0}
            telemetryMapRef={telemetryMapRef}
            localPosRef={playerPosRef}
            castShadows={false}
            name={r?.name ?? "Operatör"}
            color={r?.color ?? "#eab308"}
            overdrive={Boolean(r?.overdrive)}
            phaseOffset={i * 0.9}
          />
        );
      })}
    </>
  );
}

function StageWorld({
  snapshot,
  runnerIds,
  telemetryMapRef,
  showcaseMode = false,
  stageCamMode = "overview",
  spectateTargetId = null,
  rushActive = false,
  rushZoneCenter,
  remoteStampsRef,
  remoteStampResetVersion = 0,
  onFieldProgress,
}: {
  snapshot: ArenaSnapshot | null;
  runnerIds: string[];
  telemetryMapRef: React.MutableRefObject<Map<string, TelemetryRunner>>;
  showcaseMode?: boolean;
  stageCamMode?: StageCameraMode;
  spectateTargetId?: string | null;
  rushActive?: boolean;
  rushZoneCenter?: { x: number; z: number };
  remoteStampsRef?: React.MutableRefObject<CleanBrushStamp[]>;
  remoteStampResetVersion?: number;
  onFieldProgress?: (cleaned: number, total: number) => void;
}) {
  const { camera } = useThree();
  const orbitRef = useRef(0.62);
  const smoothedLookRef = useRef(new THREE.Vector3(0, 2, 0));
  const camTargetPosScratch = useMemo(() => new THREE.Vector3(), []);
  const camLookAtScratch = useMemo(() => new THREE.Vector3(), []);
  const lastAppliedStampSeqRef = useRef(0);
  const lastProgressEmitRef = useRef(0);
  const baselineChunksRef = useRef<number[] | null>(null);
  const lastRunnerTrailMsRef = useRef<Map<string, number>>(new Map());
  const roundId = snapshot?.roundId ?? 1;
  const field = useMemo(() => createTrashField(roundId), [roundId, remoteStampResetVersion]);
  const maskTexture = useMemo(() => createTrashMaskTexture(field), [field]);
  useEffect(() => () => maskTexture.dispose(), [maskTexture]);

  useEffect(() => {
    lastAppliedStampSeqRef.current = 0;
    baselineChunksRef.current = null;
    lastRunnerTrailMsRef.current.clear();
    onFieldProgress?.(field.cleanedUnits, field.totalTrashUnits);
  }, [field, onFieldProgress]);

  const spectateSuctionRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const spectateSuctionScratch = useMemo(() => ({ x: 0, y: 0, z: 0 }), []);

  useEffect(() => {
    if (showcaseMode || !snapshot?.chunkCleared) return;
    if (baselineChunksRef.current === null) {
      baselineChunksRef.current = [...snapshot.chunkCleared];
      return;
    }
    const deltas = snapshot.chunkCleared.map((v, i) => Math.max(0, v - (baselineChunksRef.current?.[i] ?? 0)));
    if (deltas.some((d) => d > 0)) {
      syncRemoteChunks(field, deltas);
    }
  }, [field, showcaseMode, snapshot?.chunkCleared]);

  const activeTargetId =
    !showcaseMode && stageCamMode !== "overview"
      ? (spectateTargetId && telemetryMapRef.current.has(spectateTargetId)
          ? spectateTargetId
          : runnerIds[0] ?? null)
      : null;

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    if (!showcaseMode) {
      if (remoteStampsRef?.current && remoteStampsRef.current.length > 0) {
        let maxSeq = lastAppliedStampSeqRef.current;
        const incoming: CleanBrushStamp[] = [];
        for (let i = 0; i < remoteStampsRef.current.length; i++) {
          const st = remoteStampsRef.current[i];
          const seq = st.seq ?? i + 1;
          if (seq <= lastAppliedStampSeqRef.current) continue;
          if (seq > maxSeq) maxSeq = seq;
          incoming.push(st);
        }
        lastAppliedStampSeqRef.current = maxSeq;
        if (incoming.length > 0) {
          applyCleanStamps(field, incoming);
        }
      }

      // Live 60fps runner ahead-of-nozzle trail carving so FPS İzle & Yakın Takip show instant continuous cleaning
      const nowPerf = state.clock.elapsedTime;
      const trailBatch: CleanBrushStamp[] = [];
      for (const r of telemetryMapRef.current.values()) {
        if (!r.vacuuming) continue;
        const prevT = lastRunnerTrailMsRef.current.get(r.id) ?? -99;
        if (nowPerf - prevT >= 0.16) {
          lastRunnerTrailMsRef.current.set(r.id, nowPerf);
          trailBatch.push({
            x: r.x + Math.sin(r.yaw) * 2.1,
            z: r.z + Math.cos(r.yaw) * 2.1,
            r: 1.55,
          });
        }
      }
      if (trailBatch.length > 0) {
        applyCleanStamps(field, trailBatch);
      }

      if (onFieldProgress && nowPerf - lastProgressEmitRef.current > 0.35) {
        lastProgressEmitRef.current = nowPerf;
        onFieldProgress(field.cleanedUnits, field.totalTrashUnits);
      }
    }

    const activeTarget = activeTargetId ? telemetryMapRef.current.get(activeTargetId) : undefined;

    if (activeTarget) {
      const groundY = getContinentHeight(activeTarget.x, activeTarget.z);
      const fwdX = Math.sin(activeTarget.yaw);
      const fwdZ = Math.cos(activeTarget.yaw);
      const rightX = Math.cos(activeTarget.yaw);
      const rightZ = -Math.sin(activeTarget.yaw);

      if (activeTarget.vacuuming) {
        spectateSuctionScratch.x = activeTarget.x + fwdX * 2.3;
        spectateSuctionScratch.y = groundY + 0.15;
        spectateSuctionScratch.z = activeTarget.z + fwdZ * 2.3;
        spectateSuctionRef.current = spectateSuctionScratch;
      } else {
        spectateSuctionRef.current = null;
      }

      const distBack = stageCamMode === "fps" ? 1.85 : 7.6;
      const sideOff = stageCamMode === "fps" ? 0.68 : 1.15;
      const heightOff = stageCamMode === "fps" ? 2.05 : 3.9;
      const lookAhead = stageCamMode === "fps" ? 6.0 : 2.6;
      const lookY = stageCamMode === "fps" ? 0.72 : 1.35;

      camTargetPosScratch.set(
        activeTarget.x - fwdX * distBack + rightX * sideOff,
        groundY + heightOff,
        activeTarget.z - fwdZ * distBack + rightZ * sideOff
      );
      camLookAtScratch.set(
        activeTarget.x + fwdX * lookAhead,
        groundY + lookY,
        activeTarget.z + fwdZ * lookAhead
      );

      camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetPosScratch.x, 7.5, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetPosScratch.y, 7.5, delta);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetPosScratch.z, 7.5, delta);
      smoothedLookRef.current.x = THREE.MathUtils.damp(smoothedLookRef.current.x, camLookAtScratch.x, 9, delta);
      smoothedLookRef.current.y = THREE.MathUtils.damp(smoothedLookRef.current.y, camLookAtScratch.y, 9, delta);
      smoothedLookRef.current.z = THREE.MathUtils.damp(smoothedLookRef.current.z, camLookAtScratch.z, 9, delta);
      camera.lookAt(smoothedLookRef.current);
      return;
    }

    spectateSuctionRef.current = null;
    orbitRef.current += delta * (showcaseMode ? 0.065 : 0.085);
    const radius = showcaseMode ? 94 : 96;
    const height = showcaseMode ? 36 : 44;
    camTargetPosScratch.set(
      Math.cos(orbitRef.current) * radius,
      height,
      Math.sin(orbitRef.current) * radius
    );
    camLookAtScratch.set(0, showcaseMode ? 2.5 : 1.5, 0);

    camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetPosScratch.x, 4.5, delta);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetPosScratch.y, 4.5, delta);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetPosScratch.z, 4.5, delta);
    smoothedLookRef.current.x = THREE.MathUtils.damp(smoothedLookRef.current.x, camLookAtScratch.x, 5, delta);
    smoothedLookRef.current.y = THREE.MathUtils.damp(smoothedLookRef.current.y, camLookAtScratch.y, 5, delta);
    smoothedLookRef.current.z = THREE.MathUtils.damp(smoothedLookRef.current.z, camLookAtScratch.z, 5, delta);
    camera.lookAt(smoothedLookRef.current);
  });

  const cleanPercent = showcaseMode ? Math.max(12, snapshot?.cleanPercent ?? 12) : (snapshot?.cleanPercent ?? 0);
  const chunkOwners = useMemo(
    () => snapshot?.chunkOwners ?? Array(CHUNK_COUNT).fill(ZERO_ADDRESS),
    [snapshot?.chunkOwners]
  );

  return (
    <>
      <SkyDomeShader cleanPercent={cleanPercent} />
      <MaritimeIBLRig />
      <TrashIslandTerrain field={field} maskTexture={maskTexture} />
      <GpuTrashField
        field={field}
        maskTexture={maskTexture}
        suctionTargetRef={spectateSuctionRef}
        brushRadius={1.55}
      />
      <InstancedGrassField seed={roundId} maskTexture={maskTexture} />
      <IslandEnvironmentProps />
      <ShorelineBoomRing />
      <SalvageHub
        cleanPercent={cleanPercent}
        topSponsorName={snapshot?.topSponsorName}
        topSponsorMon={snapshot?.topSponsorMon ?? snapshot?.bountyMon}
        naturePct={snapshot?.natureFundBps ? Math.round(snapshot.natureFundBps / 100) : 65}
        unlockPct={snapshot?.unlockProgressPct ?? cleanPercent}
      />
      <OceanWaterShader cleanPercent={cleanPercent} />
      {!showcaseMode && <StageChunkBeams chunkOwners={chunkOwners} />}
      {!showcaseMode && <RushGoldenBeacon active={rushActive} center={rushZoneCenter} />}

      {runnerIds.map((id, i) => {
        const r = telemetryMapRef.current.get(id);
        const isWatchedFps = stageCamMode === "fps" && id === activeTargetId;
        return (
          <PlayerRunner
            key={id}
            id={id}
            x={r?.x ?? 0}
            y={getContinentHeight(r?.x ?? 0, r?.z ?? 0)}
            z={r?.z ?? 0}
            yaw={r?.yaw ?? 0}
            telemetryMapRef={telemetryMapRef}
            name={r?.name ?? "Operatör"}
            color={r?.color ?? "#eab308"}
            overdrive={Boolean(r?.overdrive)}
            phaseOffset={i * 0.7}
            showBeacon={!showcaseMode && !isWatchedFps}
            hideNameplate={isWatchedFps}
          />
        );
      })}
    </>
  );
}

export function IslandScene(props: IslandSceneProps) {
  const cleanRatio = (props.snapshot?.cleanPercent ?? 0) / 100;
  const fogCol = cleanRatio > 0.5 ? "#8ed2f7" : "#82c9f0";
  const sunLightRef = useRef<THREE.DirectionalLight | null>(null);
  const fpsInputRef = useRef<FpsInputState>({
    moveX: 0,
    moveZ: 0,
    yaw: 0,
    pitch: -0.26,
    isVacuuming: false,
    autoVacuum: false,
    turbo: false,
    pointerLocked: false,
  });
  const [touchPad, setTouchPad] = useState<{
    active: boolean;
    ax: number;
    ay: number;
    kx: number;
    ky: number;
  }>({ active: false, ax: 0, ay: 0, kx: 0, ky: 0 });
  const shadowSpan = props.mode === "play" ? 42 : Math.round(WORLD_HALF_EXTENT * 1.12);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <Canvas
        shadows="percentage"
        dpr={props.mode === "play" ? [1, 1.5] : [1, 2]}
        camera={{
          position: props.mode === "play" ? [0, 14, 52] : props.mode === "showcase" ? [68, 36, 68] : [0, 58, 122],
          fov: props.mode === "play" ? 68 : 46,
          near: props.mode === "play" ? 0.12 : 0.9,
          far: 650,
        }}
        gl={{
          powerPreference: "high-performance",
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        style={{ width: "100%", height: "100%", touchAction: "none" }}
        onPointerDown={() => soundEngine.unlock()}
      >
        <color attach="background" args={[fogCol]} />
        <fog attach="fog" args={[fogCol, 270, 660]} />
        <hemisphereLight args={["#bae6fd", "#4a3f32", 0.62]} />
        <directionalLight
          ref={sunLightRef}
          position={[44, 72, 34]}
          intensity={2.9}
          color="#fff1d0"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-normalBias={0.03}
          shadow-bias={-0.0002}
          shadow-camera-near={5}
          shadow-camera-far={340}
          shadow-camera-left={-shadowSpan}
          shadow-camera-right={shadowSpan}
          shadow-camera-top={shadowSpan}
          shadow-camera-bottom={-shadowSpan}
        />
        <directionalLight position={[-42, 26, -36]} intensity={0.55} color="#7dd3fc" />

        <Suspense fallback={null}>
          {props.mode === "play" ? (
            <PlayWorld
              snapshot={props.snapshot}
              runnerIds={props.runnerIds}
              telemetryMapRef={props.telemetryMapRef}
              remoteStampsRef={props.remoteStampsRef}
              remoteStampResetVersion={props.remoteStampResetVersion}
              localPlayerId={props.localPlayerId}
              spawnSlot={props.spawnSlot}
              captainName={props.captainName}
              localColor={props.localColor}
              overdriveActive={props.overdriveActive}
              rushActive={props.rushActive}
              rushZoneCenter={props.rushZoneCenter}
              canMove={props.canMove}
              mobileAutoVacuum={props.mobileAutoVacuum}
              vacuumLevels={props.vacuumLevels}
              sunLightRef={sunLightRef}
              fpsInputRef={fpsInputRef}
              onAutoVacuumChange={props.onAutoVacuumChange}
              onUnitsCollected={props.onUnitsCollected}
              onChunkCommit={props.onChunkCommit}
              onTelemetryTick={props.onTelemetryTick}
              onPointerLockChange={props.onPointerLockChange}
              onTouchPadChange={setTouchPad}
              onFieldProgress={props.onFieldProgress}
            />
          ) : (
            <StageWorld
              snapshot={props.snapshot}
              runnerIds={props.runnerIds}
              telemetryMapRef={props.telemetryMapRef}
              showcaseMode={props.mode === "showcase"}
              stageCamMode={props.stageCamMode}
              spectateTargetId={props.spectateTargetId}
              rushActive={props.rushActive}
              rushZoneCenter={props.rushZoneCenter}
              remoteStampsRef={props.remoteStampsRef}
              remoteStampResetVersion={props.remoteStampResetVersion}
              onFieldProgress={props.onFieldProgress}
            />
          )}
        </Suspense>
      </Canvas>

      {/* Mobile split-screen left-half invisible thumb-pad visual indicator */}
      {props.mode === "play" && props.canMove && touchPad.active && (
        <div
          className="fps-touch-ring"
          style={{
            left: touchPad.ax - 44,
            top: touchPad.ay - 44,
          }}
        >
          <div
            className="fps-touch-knob"
            style={{
              transform: `translate(${touchPad.kx}px, ${touchPad.ky}px)`,
            }}
          />
        </div>
      )}
    </div>
  );
}

useGLTF.preload("/models/salvage_hub.glb");
useGLTF.preload("/models/fp_vacuum_nozzle.glb");
useGLTF.preload("/models/trash_kit.glb");
useGLTF.preload("/models/nature_kit.glb");
