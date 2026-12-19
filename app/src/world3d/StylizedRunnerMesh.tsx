import { useMemo } from "react";
import * as THREE from "three";

export interface RunnerRigRefs {
  pelvis: THREE.Group | null;
  torso: THREE.Group | null;
  head: THREE.Group | null;
  leftHip: THREE.Group | null;
  leftKnee: THREE.Group | null;
  rightHip: THREE.Group | null;
  rightKnee: THREE.Group | null;
  leftArm: THREE.Group | null;
  rightArm: THREE.Group | null;
  turbine: THREE.Group | null;
  vacuumGun: THREE.Group | null;
}

interface SharedGeos {
  pelvis: THREE.BufferGeometry;
  torso: THREE.BufferGeometry;
  vest: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  capCrown: THREE.BufferGeometry;
  capBrim: THREE.BufferGeometry;
  visor: THREE.BufferGeometry;
  thigh: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
  boot: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  forearm: THREE.BufferGeometry;
  glove: THREE.BufferGeometry;
  backpack: THREE.BufferGeometry;
  tank: THREE.BufferGeometry;
  turbineHub: THREE.BufferGeometry;
  turbineBlade: THREE.BufferGeometry;
  hose: THREE.BufferGeometry;
  vacBody: THREE.BufferGeometry;
  vacCanister: THREE.BufferGeometry;
  vacPellet: THREE.BufferGeometry;
  vacBell: THREE.BufferGeometry;
}

let cachedGeos: SharedGeos | null = null;

function getSharedGeos(): SharedGeos {
  if (cachedGeos) return cachedGeos;

  const thigh = new THREE.CapsuleGeometry(0.11, 0.24, 4, 8);
  thigh.translate(0, -0.18, 0);

  const shin = new THREE.CylinderGeometry(0.09, 0.08, 0.34, 8);
  shin.translate(0, -0.17, 0);

  const boot = new THREE.BoxGeometry(0.21, 0.14, 0.34);
  boot.translate(0, -0.05, 0.05);

  const upperArm = new THREE.CapsuleGeometry(0.085, 0.22, 4, 8);
  upperArm.translate(0, -0.16, 0);

  const forearm = new THREE.CapsuleGeometry(0.075, 0.2, 4, 8);
  forearm.translate(0, -0.14, 0);

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, 0.08, -0.32),
    new THREE.Vector3(0.22, -0.14, -0.22),
    new THREE.Vector3(0.32, -0.24, 0.1),
  ]);
  const hose = new THREE.TubeGeometry(hoseCurve, 10, 0.045, 7, false);

  const vacBell = new THREE.CylinderGeometry(0.18, 0.09, 0.24, 12, 1, true);
  vacBell.rotateX(Math.PI / 2);

  const vacBody = new THREE.CylinderGeometry(0.095, 0.11, 0.44, 10);
  vacBody.rotateX(Math.PI / 2);

  const vacCanister = new THREE.CylinderGeometry(0.14, 0.14, 0.26, 12);
  vacCanister.rotateX(Math.PI / 2);

  cachedGeos = {
    pelvis: new THREE.CylinderGeometry(0.24, 0.26, 0.22, 10),
    torso: new THREE.CylinderGeometry(0.31, 0.24, 0.56, 10),
    vest: new THREE.BoxGeometry(0.56, 0.38, 0.42),
    head: new THREE.SphereGeometry(0.25, 14, 12),
    capCrown: new THREE.SphereGeometry(0.265, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    capBrim: new THREE.BoxGeometry(0.36, 0.04, 0.24),
    visor: new THREE.BoxGeometry(0.36, 0.11, 0.14),
    thigh,
    shin,
    boot,
    upperArm,
    forearm,
    glove: new THREE.SphereGeometry(0.09, 8, 6),
    backpack: new THREE.BoxGeometry(0.46, 0.52, 0.24),
    tank: new THREE.CylinderGeometry(0.1, 0.1, 0.5, 10),
    turbineHub: new THREE.CylinderGeometry(0.06, 0.06, 0.08, 8),
    turbineBlade: new THREE.BoxGeometry(0.04, 0.22, 0.02),
    hose,
    vacBody,
    vacCanister,
    vacPellet: new THREE.SphereGeometry(0.042, 6, 5),
    vacBell,
  };
  return cachedGeos;
}

const SHARED_MATERIALS = {
  vest: new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.52, metalness: 0.2 }),
  accent: new THREE.MeshStandardMaterial({ color: "#f59e0b", roughness: 0.32, metalness: 0.25 }),
  skin: new THREE.MeshStandardMaterial({ color: "#f3c6a5", roughness: 0.65, metalness: 0.02 }),
  boot: new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.66, metalness: 0.2 }),
  visor: new THREE.MeshStandardMaterial({
    color: "#38bdf8",
    roughness: 0.12,
    metalness: 0.45,
    emissive: "#0284c7",
    emissiveIntensity: 0.35,
  }),
  metal: new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.25, metalness: 0.78 }),
  hose: new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.65, metalness: 0.18 }),
  canister: new THREE.MeshStandardMaterial({
    color: "#e0f2fe",
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.44,
  }),
  pelletA: new THREE.MeshStandardMaterial({ color: "#38bdf8", roughness: 0.3 }),
  pelletB: new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.3 }),
  pelletC: new THREE.MeshStandardMaterial({ color: "#22c55e", roughness: 0.3 }),
};

const SUIT_MAT_CACHE = new Map<string, THREE.MeshStandardMaterial>();
function getSuitMaterial(color: string): THREE.MeshStandardMaterial {
  let mat = SUIT_MAT_CACHE.get(color);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.38,
      metalness: 0.14,
    });
    SUIT_MAT_CACHE.set(color, mat);
  }
  return mat;
}

export function StylizedRunnerMesh({
  color,
  castShadows,
  rigRef,
}: {
  color: string;
  castShadows: boolean;
  rigRef: React.MutableRefObject<RunnerRigRefs>;
}) {
  const geos = useMemo(() => getSharedGeos(), []);
  const suitMat = useMemo(() => getSuitMaterial(color), [color]);

  return (
    <group
      ref={(el) => {
        rigRef.current.pelvis = el;
      }}
      position={[0, 0.84, 0]}
    >
      {/* Pelvis / Utility Belt */}
      <mesh geometry={geos.pelvis} material={SHARED_MATERIALS.vest} castShadow={castShadows} />
      <mesh
        position={[0, 0.09, 0]}
        scale={[1.05, 0.45, 1.05]}
        geometry={geos.pelvis}
        material={SHARED_MATERIALS.accent}
      />

      {/* Articulated Torso + Cap Head + Twin-Tank Vacuum Pack */}
      <group
        ref={(el) => {
          rigRef.current.torso = el;
        }}
        position={[0, 0.12, 0]}
      >
        <mesh
          position={[0, 0.28, 0]}
          geometry={geos.torso}
          material={suitMat}
          castShadow={castShadows}
          receiveShadow={castShadows}
        />
        <mesh
          position={[0, 0.34, 0]}
          geometry={geos.vest}
          material={SHARED_MATERIALS.vest}
          castShadow={castShadows}
        />

        {/* Stylized Head with Bright Cap & Tinted Visor */}
        <group
          ref={(el) => {
            rigRef.current.head = el;
          }}
          position={[0, 0.72, 0.02]}
        >
          <mesh geometry={geos.head} material={SHARED_MATERIALS.skin} castShadow={castShadows} />
          <mesh
            position={[0, 0.05, 0]}
            geometry={geos.capCrown}
            material={suitMat}
            castShadow={castShadows}
          />
          <mesh
            position={[0, 0.09, 0.22]}
            rotation-x={0.12}
            geometry={geos.capBrim}
            material={SHARED_MATERIALS.accent}
            castShadow={castShadows}
          />
          <mesh position={[0, 0.01, 0.2]} geometry={geos.visor} material={SHARED_MATERIALS.visor} />
        </group>

        {/* Twin-Canister Vacuum Backpack + Spinning Impeller */}
        <group position={[0, 0.34, -0.26]}>
          <mesh geometry={geos.backpack} material={SHARED_MATERIALS.vest} castShadow={castShadows} />
          <mesh
            position={[-0.12, 0.04, -0.08]}
            geometry={geos.tank}
            material={SHARED_MATERIALS.metal}
            castShadow={castShadows}
          />
          <mesh
            position={[0.12, 0.04, -0.08]}
            geometry={geos.tank}
            material={SHARED_MATERIALS.metal}
            castShadow={castShadows}
          />
          <group
            ref={(el) => {
              rigRef.current.turbine = el;
            }}
            position={[0, 0.04, -0.17]}
          >
            <mesh
              rotation-x={Math.PI / 2}
              geometry={geos.turbineHub}
              material={SHARED_MATERIALS.accent}
            />
            <mesh geometry={geos.turbineBlade} material={SHARED_MATERIALS.metal} />
            <mesh
              rotation-z={Math.PI / 2}
              geometry={geos.turbineBlade}
              material={SHARED_MATERIALS.metal}
            />
          </group>
        </group>

        {/* Flexible Hose */}
        <mesh position={[0.04, 0.26, 0.02]} geometry={geos.hose} material={SHARED_MATERIALS.hose} />

        {/* Left Arm */}
        <group
          ref={(el) => {
            rigRef.current.leftArm = el;
          }}
          position={[-0.36, 0.5, 0]}
        >
          <mesh geometry={geos.upperArm} material={suitMat} castShadow={castShadows} />
          <group position={[0, -0.28, 0]} rotation-x={-0.65}>
            <mesh geometry={geos.forearm} material={SHARED_MATERIALS.skin} />
            <mesh position={[0, -0.26, 0]} geometry={geos.glove} material={SHARED_MATERIALS.accent} />
          </group>
        </group>

        {/* Right Arm + Handheld Industrial Vacuum */}
        <group
          ref={(el) => {
            rigRef.current.rightArm = el;
          }}
          position={[0.36, 0.48, 0.04]}
          rotation-x={-0.55}
        >
          <mesh geometry={geos.upperArm} material={suitMat} castShadow={castShadows} />
          <group
            ref={(el) => {
              rigRef.current.vacuumGun = el;
            }}
            position={[0.02, -0.28, 0.24]}
            rotation-x={0.48}
          >
            <mesh geometry={geos.vacBody} material={SHARED_MATERIALS.vest} castShadow={castShadows} />
            {/* Transparent Collection Canister with Colored Trash Pellets */}
            <mesh position={[0, 0.02, 0.04]} geometry={geos.vacCanister} material={SHARED_MATERIALS.canister} />
            <mesh position={[-0.04, 0.04, 0.03]} geometry={geos.vacPellet} material={SHARED_MATERIALS.pelletA} />
            <mesh position={[0.05, 0.01, 0.07]} geometry={geos.vacPellet} material={SHARED_MATERIALS.pelletB} />
            <mesh position={[0.01, -0.03, -0.01]} geometry={geos.vacPellet} material={SHARED_MATERIALS.pelletC} />
            {/* Flared Intake Nozzle */}
            <mesh position={[0, 0, 0.34]} geometry={geos.vacBell} material={SHARED_MATERIALS.metal} />
            <mesh
              position={[0, 0, 0.22]}
              scale={[1.15, 0.35, 1.15]}
              geometry={geos.vacCanister}
              material={SHARED_MATERIALS.accent}
            />
          </group>
        </group>
      </group>

      {/* Articulated Left Leg (Hip + Knee + Boot) */}
      <group
        ref={(el) => {
          rigRef.current.leftHip = el;
        }}
        position={[-0.14, -0.06, 0]}
      >
        <mesh geometry={geos.thigh} material={suitMat} castShadow={castShadows} />
        <group
          ref={(el) => {
            rigRef.current.leftKnee = el;
          }}
          position={[0, -0.34, 0]}
        >
          <mesh geometry={geos.shin} material={SHARED_MATERIALS.vest} castShadow={castShadows} />
          <mesh
            position={[0, -0.35, 0]}
            geometry={geos.boot}
            material={SHARED_MATERIALS.boot}
            castShadow={castShadows}
          />
        </group>
      </group>

      {/* Articulated Right Leg (Hip + Knee + Boot) */}
      <group
        ref={(el) => {
          rigRef.current.rightHip = el;
        }}
        position={[0.14, -0.06, 0]}
      >
        <mesh geometry={geos.thigh} material={suitMat} castShadow={castShadows} />
        <group
          ref={(el) => {
            rigRef.current.rightKnee = el;
          }}
          position={[0, -0.34, 0]}
        >
          <mesh geometry={geos.shin} material={SHARED_MATERIALS.vest} castShadow={castShadows} />
          <mesh
            position={[0, -0.35, 0]}
            geometry={geos.boot}
            material={SHARED_MATERIALS.boot}
            castShadow={castShadows}
          />
        </group>
      </group>
    </group>
  );
}
