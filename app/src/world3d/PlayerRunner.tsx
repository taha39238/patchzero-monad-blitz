import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { TelemetryRunner } from "../oceanClient";
import { StylizedRunnerMesh, type RunnerRigRefs } from "./StylizedRunnerMesh";
import { getContinentHeight } from "./continentLayout";

export interface LiveTransform {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
}

interface PlayerRunnerProps {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  liveTransformRef?: React.MutableRefObject<LiveTransform>;
  telemetryMapRef?: React.MutableRefObject<Map<string, TelemetryRunner>>;
  vacuumingRef?: React.MutableRefObject<boolean>;
  name: string;
  color: string;
  overdrive: boolean;
  isLocal?: boolean;
  castShadows?: boolean;
  localPosRef?: React.MutableRefObject<THREE.Vector3>;
  suctionTargetRef?: React.MutableRefObject<{ x: number; y: number; z: number } | null>;
  nozzleWorldPosRef?: React.MutableRefObject<THREE.Vector3>;
  vacuumRadius?: number;
  phaseOffset?: number;
  showBeacon?: boolean;
  hideNameplate?: boolean;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const PUFF_COUNT = 14;

function createNameplateTexture(name: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 56;
  const ctx = canvas.getContext("2d")!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(15, 23, 35, 0.88)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.32)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(4, 6, 248, 44, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(28, 28, 7.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f8fafc";
  ctx.font = "600 22px system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "middle";
  const label = name.length > 13 ? `${name.slice(0, 12)}…` : name;
  ctx.fillText(label, 46, 29);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function PlayerRunner({
  id,
  x,
  y,
  z,
  yaw,
  liveTransformRef,
  telemetryMapRef,
  vacuumingRef,
  name,
  color,
  overdrive,
  isLocal = false,
  castShadows = true,
  localPosRef,
  suctionTargetRef,
  nozzleWorldPosRef,
  vacuumRadius = 4.5,
  phaseOffset = 0,
  showBeacon = false,
  hideNameplate = false,
}: PlayerRunnerProps) {
  const rootRef = useRef<THREE.Group>(null);
  const rigRef = useRef<RunnerRigRefs>({
    pelvis: null,
    torso: null,
    head: null,
    leftHip: null,
    leftKnee: null,
    rightHip: null,
    rightKnee: null,
    leftArm: null,
    rightArm: null,
    turbine: null,
    vacuumGun: null,
  });

  const coneRef = useRef<THREE.Group>(null);
  const coneMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const torusMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const areaRingRef = useRef<THREE.Mesh>(null);
  const areaRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const beamRef = useRef<THREE.Mesh>(null);
  const puffMeshRef = useRef<THREE.InstancedMesh>(null);

  const clockRef = useRef(phaseOffset);
  const prevStepSignRef = useRef(1);
  const smoothedSpeedRef = useRef(0);

  // Pre-allocated footstep dust ring buffer (0 GC inside useFrame)
  const puffData = useMemo(
    () => ({
      px: new Float32Array(PUFF_COUNT),
      py: new Float32Array(PUFF_COUNT),
      pz: new Float32Array(PUFF_COUNT),
      age: new Float32Array(PUFF_COUNT).fill(1),
      cursor: 0,
    }),
    []
  );

  const scratchTarget = useMemo(() => new THREE.Vector3(), []);
  const scratchNozzle = useMemo(() => new THREE.Vector3(), []);
  const scratchSuction = useMemo(() => new THREE.Vector3(), []);
  const scratchMid = useMemo(() => new THREE.Vector3(), []);
  const puffDummy = useMemo(() => new THREE.Object3D(), []);

  const nameplateTexture = useMemo(
    () => (isLocal ? null : createNameplateTexture(name, color)),
    [isLocal, name, color]
  );

  useEffect(() => {
    return () => {
      nameplateTexture?.dispose();
    };
  }, [nameplateTexture]);

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const nowMs = performance.now();

    let tx = x;
    let ty = y;
    let tz = z;
    let tyaw = yaw;
    let curSpeed = 0;
    let isVac = Boolean(vacuumingRef?.current);
    let isOver = overdrive;

    if (isLocal && liveTransformRef) {
      tx = liveTransformRef.current.x;
      ty = liveTransformRef.current.y;
      tz = liveTransformRef.current.z;
      tyaw = liveTransformRef.current.yaw;
      curSpeed = liveTransformRef.current.speed;
    } else if (telemetryMapRef) {
      const latest = telemetryMapRef.current.get(id);
      if (latest) {
        const ageSec = Math.min(0.28, Math.max(0, (nowMs - latest.updatedAt) / 1000));
        tx = latest.x + (latest.vx ?? 0) * ageSec;
        tz = latest.z + (latest.vz ?? 0) * ageSec;
        ty = getContinentHeight(tx, tz);
        tyaw = latest.yaw;
        curSpeed = latest.speed ?? Math.hypot(latest.vx ?? 0, latest.vz ?? 0);
        isVac = latest.vacuuming;
        isOver = latest.overdrive;
      }
    }

    smoothedSpeedRef.current = THREE.MathUtils.damp(smoothedSpeedRef.current, curSpeed, 12, delta);
    const spd = smoothedSpeedRef.current;
    const moving = spd > 0.35;
    const strideRatio = Math.min(1, spd / 8.5);

    if (moving) {
      clockRef.current += delta * Math.min(20, 7.2 + spd * 1.28);
    }
    const t = clockRef.current;
    const idleT = state.clock.elapsedTime * 2.4 + phaseOffset;

    if (rootRef.current) {
      if (!isLocal && localPosRef) {
        const distToLocal = Math.hypot(
          tx - localPosRef.current.x,
          tz - localPosRef.current.z
        );
        const visible = distToLocal <= 58;
        rootRef.current.visible = visible;
        if (!visible) return;
      } else {
        rootRef.current.visible = true;
      }

      scratchTarget.set(tx, ty, tz);
      if (isLocal) {
        rootRef.current.position.copy(scratchTarget);
        rootRef.current.rotation.y = tyaw;
      } else {
        const alpha = 1 - Math.exp(-12 * delta);
        rootRef.current.position.lerp(scratchTarget, alpha);
        const curY = rootRef.current.rotation.y;
        let diff = ((tyaw - curY + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (diff < -Math.PI) diff += Math.PI * 2;
        rootRef.current.rotation.y = curY + diff * alpha;
      }
    }

    // Articulated running gait with pelvis bob, forward lean, counter-twist, and knee bend
    const rig = rigRef.current;
    const stepSin = Math.sin(t);
    const stepCos = Math.cos(t);

    if (rig.pelvis) {
      rig.pelvis.position.y = moving
        ? 0.84 + Math.abs(stepSin) * 0.11 * strideRatio
        : 0.84 + Math.sin(idleT) * 0.018;
      rig.pelvis.position.x = moving ? stepCos * 0.04 * strideRatio : 0;
    }

    if (rig.torso) {
      rig.torso.rotation.x = THREE.MathUtils.damp(
        rig.torso.rotation.x,
        moving ? 0.22 * strideRatio : 0.04,
        12,
        delta
      );
      rig.torso.rotation.y = THREE.MathUtils.damp(
        rig.torso.rotation.y,
        moving ? -stepSin * 0.15 * strideRatio : 0,
        14,
        delta
      );
      rig.torso.rotation.z = THREE.MathUtils.damp(
        rig.torso.rotation.z,
        moving ? stepCos * 0.06 * strideRatio : 0,
        12,
        delta
      );
    }

    if (rig.head) {
      rig.head.rotation.x = THREE.MathUtils.damp(
        rig.head.rotation.x,
        moving ? -0.14 * strideRatio : Math.sin(idleT * 0.8) * 0.03,
        10,
        delta
      );
    }

    const hipAmp = 0.82 * strideRatio;
    if (rig.leftHip && rig.rightHip) {
      rig.leftHip.rotation.x = THREE.MathUtils.damp(
        rig.leftHip.rotation.x,
        moving ? stepSin * hipAmp : 0,
        16,
        delta
      );
      rig.rightHip.rotation.x = THREE.MathUtils.damp(
        rig.rightHip.rotation.x,
        moving ? -stepSin * hipAmp : 0,
        16,
        delta
      );
    }

    if (rig.leftKnee && rig.rightKnee) {
      const leftKneeBend = moving ? Math.max(0, -stepCos) * 1.15 * strideRatio : 0.05;
      const rightKneeBend = moving ? Math.max(0, stepCos) * 1.15 * strideRatio : 0.05;
      rig.leftKnee.rotation.x = THREE.MathUtils.damp(rig.leftKnee.rotation.x, leftKneeBend, 16, delta);
      rig.rightKnee.rotation.x = THREE.MathUtils.damp(rig.rightKnee.rotation.x, rightKneeBend, 16, delta);
    }

    if (rig.leftArm) {
      rig.leftArm.rotation.x = THREE.MathUtils.damp(
        rig.leftArm.rotation.x,
        moving ? -stepSin * 0.72 * strideRatio : 0.12,
        14,
        delta
      );
    }

    if (rig.vacuumGun) {
      rig.vacuumGun.position.z =
        0.24 + (isVac ? Math.sin(idleT * 18) * 0.015 : 0);
    }

    if (rig.turbine) {
      rig.turbine.rotation.z += delta * (isOver ? 22 : isVac ? 15 : 5);
    }

    // Spawn & update local footstep dust puffs when boots strike ground
    if (isLocal && puffMeshRef.current) {
      const curSign = stepSin >= 0 ? 1 : -1;
      if (moving && spd > 2.2 && curSign !== prevStepSignRef.current) {
        const c = puffData.cursor;
        const side = curSign > 0 ? 0.16 : -0.16;
        puffData.px[c] = tx + Math.cos(tyaw) * side;
        puffData.py[c] = ty + 0.12;
        puffData.pz[c] = tz - Math.sin(tyaw) * side;
        puffData.age[c] = 0;
        puffData.cursor = (c + 1) % PUFF_COUNT;
      }
      prevStepSignRef.current = curSign;

      for (let i = 0; i < PUFF_COUNT; i++) {
        if (puffData.age[i] >= 1) {
          puffDummy.scale.setScalar(0);
          puffDummy.updateMatrix();
          puffMeshRef.current.setMatrixAt(i, puffDummy.matrix);
          continue;
        }
        puffData.age[i] = Math.min(1, puffData.age[i] + delta / 0.36);
        const a = puffData.age[i];
        const sc = (1 - a) * (0.22 + a * 0.25);
        puffDummy.position.set(puffData.px[i], puffData.py[i] + a * 0.35, puffData.pz[i]);
        puffDummy.scale.setScalar(sc);
        puffDummy.updateMatrix();
        puffMeshRef.current.setMatrixAt(i, puffDummy.matrix);
      }
      puffMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    const areaScale = Math.max(0.95, vacuumRadius / 4.5);

    if (coneRef.current) {
      coneRef.current.rotation.z += delta * (isOver ? 12 : isVac ? 8 : 3);
      const pulse = 1 + Math.sin(idleT * 2.2) * (isVac || isOver ? 0.14 : 0.04);
      const zScale = (isVac || isOver ? 1.25 : 0.9) * areaScale;
      const xyScale = pulse * Math.min(2.2, 0.95 + (areaScale - 1) * 0.72);
      coneRef.current.scale.set(xyScale, xyScale, zScale);
      coneRef.current.position.z = 1.48 + (areaScale - 1) * 0.52;
    }

    if (coneMatRef.current) {
      coneMatRef.current.opacity = isVac || isOver ? 0.32 : 0.12;
    }
    if (torusMatRef.current) {
      torusMatRef.current.opacity = isVac || isOver ? 0.65 : 0.28;
    }
    if (areaRingRef.current) {
      const ringScale = vacuumRadius * 0.76;
      areaRingRef.current.scale.set(ringScale, ringScale, 1);
      areaRingRef.current.position.z = vacuumRadius * 0.28;
    }
    if (areaRingMatRef.current) {
      areaRingMatRef.current.opacity = isVac || isOver ? 0.52 : 0.24;
    }

    if (rootRef.current) {
      scratchNozzle
        .set(0.38, 0.92, 1.04)
        .applyAxisAngle(UP_AXIS, rootRef.current.rotation.y)
        .add(rootRef.current.position);
      if (nozzleWorldPosRef) {
        nozzleWorldPosRef.current.copy(scratchNozzle);
      }
    }

    const sTarget = suctionTargetRef?.current;
    if (beamRef.current && sTarget && rootRef.current) {
      scratchSuction.set(sTarget.x, sTarget.y + 0.38, sTarget.z);
      scratchMid.copy(scratchNozzle).lerp(scratchSuction, 0.5);
      const dist = scratchNozzle.distanceTo(scratchSuction);
      beamRef.current.position.copy(scratchMid);
      beamRef.current.lookAt(scratchSuction);
      beamRef.current.scale.set(1, 1, Math.max(0.2, dist));
      beamRef.current.visible = true;
    } else if (beamRef.current) {
      beamRef.current.visible = false;
    }
  });

  const vortexColor = overdrive ? "#f59e0b" : "#14b8a6";

  return (
    <>
      <group ref={rootRef} position={[x, y, z]} rotation={[0, yaw, 0]}>
        <StylizedRunnerMesh color={color} castShadows={castShadows} rigRef={rigRef} />

        {/* Cyclone Vacuum Cone extending forward (+Z) from nozzle */}
        <group ref={coneRef} position={[0.38, 0.92, 1.48]}>
          <mesh rotation-x={Math.PI / 2}>
            <coneGeometry args={[overdrive ? 0.98 : 0.65, overdrive ? 2.1 : 1.5, 16, 1, true]} />
            <meshBasicMaterial
              ref={coneMatRef}
              color={vortexColor}
              transparent
              opacity={0.14}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, 0, 0.45]}>
            <torusGeometry args={[overdrive ? 0.64 : 0.44, 0.045, 8, 20]} />
            <meshBasicMaterial ref={torusMatRef} color={vortexColor} transparent opacity={0.35} />
          </mesh>
        </group>

        {/* Local Vacuum Ground Suction Area Ring */}
        {isLocal && (
          <mesh
            ref={areaRingRef}
            rotation-x={-Math.PI / 2}
            position={[0, 0.22, vacuumRadius * 0.28]}
            scale={[vacuumRadius * 0.76, vacuumRadius * 0.76, 1]}
          >
            <ringGeometry args={[0.93, 1.0, 36]} />
            <meshBasicMaterial
              ref={areaRingMatRef}
              color={vortexColor}
              transparent
              opacity={0.24}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        )}

        {/* Overdrive Aura Ground Ring */}
        {overdrive && (
          <mesh rotation-x={Math.PI / 2} position={[0, 0.24, 0]}>
            <ringGeometry args={[0.88, 1.24, 24]} />
            <meshBasicMaterial color="#f59e0b" transparent opacity={0.78} side={THREE.DoubleSide} />
          </mesh>
        )}

        {/* Zero-DOM WebGL Sprite Nameplate for Remote Players */}
        {!isLocal && !hideNameplate && nameplateTexture && (
          <sprite position={[0, 2.55, 0]} scale={[2.9, 0.64, 1]}>
            <spriteMaterial map={nameplateTexture} transparent depthTest={false} />
          </sprite>
        )}

        {/* Aerial Locator Pillar for Stage Overview Visibility */}
        {showBeacon && (
          <mesh position={[0, 7.8, 0]}>
            <cylinderGeometry args={[0.10, 0.34, 9.2, 8, 1, true]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={0.28}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        )}
      </group>

      {/* Footstep Dust Puffs (local player) */}
      {isLocal && (
        <instancedMesh
          ref={puffMeshRef}
          args={[undefined, undefined, PUFF_COUNT]}
          frustumCulled={false}
        >
          <sphereGeometry args={[0.35, 8, 6]} />
          <meshBasicMaterial color="#f8fafc" transparent opacity={0.55} depthWrite={false} />
        </instancedMesh>
      )}

      {/* Dynamic Tractor Beam connecting Nozzle to active target */}
      <mesh ref={beamRef} visible={false}>
        <cylinderGeometry args={[0.11, 0.24, 1, 10, 1, true]} />
        <meshBasicMaterial
          color={overdrive ? "#f59e0b" : "#14b8a6"}
          transparent
          opacity={0.58}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}
