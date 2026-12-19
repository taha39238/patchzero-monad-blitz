import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { type FpsInputState } from "./FirstPersonController";
import type { VacuumUpgradeLevels } from "./vacuumUpgrades";

interface FirstPersonVacuumViewmodelProps {
  fpsInputRef: React.MutableRefObject<FpsInputState>;
  overdriveActive: boolean;
  walkSpeedRef: React.MutableRefObject<number>;
  levels: VacuumUpgradeLevels;
  brushRadius: number;
  nozzleWorldPosRef: React.MutableRefObject<THREE.Vector3>;
  suctionTargetRef: React.MutableRefObject<{ x: number; y: number; z: number } | null>;
}

const STREAM_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uActive;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 pos = position;
    float wave = sin(uv.y * 12.0 - uTime * 14.0) * 0.04 * uActive;
    pos.x += wave;
    pos.z += cos(uv.y * 10.0 - uTime * 12.0) * 0.04 * uActive;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const STREAM_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uActive;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float flow = fract(vUv.y * 3.5 + uTime * 2.6);
    float streak = smoothstep(0.0, 0.25, flow) * (1.0 - smoothstep(0.45, 0.95, flow));
    float stripe = pow(abs(sin(vUv.x * 18.8495 + uTime * 3.0)), 3.0);
    float edgeFade = sin(vUv.y * 3.14159);
    float alpha = uActive * edgeFade * (0.07 + 0.16 * streak * stripe);
    gl_FragColor = vec4(uColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function FirstPersonVacuumViewmodel({
  fpsInputRef,
  overdriveActive,
  walkSpeedRef,
  levels,
  brushRadius,
  nozzleWorldPosRef,
  suctionTargetRef,
}: FirstPersonVacuumViewmodelProps) {
  const { camera } = useThree();
  const gltf = useGLTF("/models/fp_vacuum_nozzle.glb");

  const holderRef = useRef<THREE.Group>(null);
  const gunPivotRef = useRef<THREE.Group>(null);
  const turbineRef = useRef<THREE.Object3D | null>(null);
  const nozzleMouthRef = useRef<THREE.Object3D>(null);
  const streamMeshRef = useRef<THREE.Mesh>(null);
  const streamMatRef = useRef<THREE.ShaderMaterial>(null);
  const targetRingRef = useRef<THREE.Mesh>(null);

  const bobPhaseRef = useRef(0);
  const scratchTarget = useMemo(() => new THREE.Vector3(), []);
  const scratchMouth = useMemo(() => new THREE.Vector3(), []);
  const scratchMid = useMemo(() => new THREE.Vector3(), []);
  const scratchDir = useMemo(() => new THREE.Vector3(), []);
  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  const vacScene = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.renderOrder = 10;
      }
    });
    turbineRef.current = clone.getObjectByName("NozzleTurbine") ?? null;
    return clone;
  }, [gltf.scene]);

  const streamUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uActive: { value: 0 },
      uColor: { value: new THREE.Color("#eab308") },
    }),
    []
  );

  useEffect(() => {
    if (streamMatRef.current) {
      streamMatRef.current.uniforms.uColor.value.set(overdriveActive ? "#f59e0b" : "#eab308");
    }
  }, [overdriveActive]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const holder = holderRef.current;
    const pivot = gunPivotRef.current;
    if (!holder || !pivot) return;

    // Lock viewmodel group tightly to camera transform (no terrain clipping)
    holder.position.copy(camera.position);
    holder.quaternion.copy(camera.quaternion);

    // Natural FPS walk bob + vacuum suction micro-vibration
    const isVacuuming = fpsInputRef.current.isVacuuming;
    const speed = walkSpeedRef.current;
    bobPhaseRef.current += delta * (speed > 0.5 ? 7.5 : 1.8);
    const bobAmp = speed > 0.5 ? 0.014 : 0.0025;
    const vibX = isVacuuming ? (Math.sin(bobPhaseRef.current * 9.0) * 0.0025) : 0;
    const vibY = isVacuuming ? (Math.cos(bobPhaseRef.current * 11.0) * 0.0025) : 0;

    // Ergonomic lower-right FPS hand placement
    const widthScale = 1 + (levels.area - 1) * 0.075;
    pivot.position.set(
      0.27 + Math.sin(bobPhaseRef.current * 0.5) * bobAmp + vibX,
      -0.25 + Math.abs(Math.cos(bobPhaseRef.current)) * bobAmp * 1.15 + vibY,
      -0.44
    );
    pivot.rotation.set(
      isVacuuming ? 0.06 : 0.02,
      -0.11,
      isVacuuming ? Math.sin(bobPhaseRef.current * 7.0) * 0.012 : 0
    );
    pivot.scale.set(widthScale, 1 + (levels.power - 1) * 0.04, 1);

    if (turbineRef.current) {
      const spin = (isVacuuming ? 18 : 4) * (1 + (levels.speed - 1) * 0.35) * (overdriveActive ? 1.5 : 1);
      turbineRef.current.rotation.z += delta * spin;
    }

    // Export world-space mouth coordinates so sucked trash pieces enter directly into nozzle throat
    if (nozzleMouthRef.current) {
      nozzleMouthRef.current.getWorldPosition(nozzleWorldPosRef.current);
    }

    // Orient translucent scrolling airflow ribbon cone from target ground patch into nozzle lip
    if (streamMeshRef.current && streamMatRef.current) {
      streamMatRef.current.uniforms.uTime.value += delta;
      const targetAct = isVacuuming && suctionTargetRef.current ? 1.0 : 0.0;
      streamMatRef.current.uniforms.uActive.value = THREE.MathUtils.damp(
        streamMatRef.current.uniforms.uActive.value,
        targetAct,
        12,
        delta
      );

      if (suctionTargetRef.current && streamMatRef.current.uniforms.uActive.value > 0.02) {
        scratchMouth.copy(nozzleWorldPosRef.current);
        scratchTarget.set(
          suctionTargetRef.current.x,
          suctionTargetRef.current.y,
          suctionTargetRef.current.z
        );
        scratchDir.subVectors(scratchTarget, scratchMouth);
        const dist = scratchDir.length();
        if (dist > 0.25) {
          scratchMid.addVectors(scratchMouth, scratchTarget).multiplyScalar(0.5);
          streamMeshRef.current.visible = true;
          streamMeshRef.current.position.copy(scratchMid);
          streamMeshRef.current.scale.set(1, dist, 1);
          scratchDir.normalize();
          streamMeshRef.current.quaternion.setFromUnitVectors(upVec, scratchDir);
        } else {
          streamMeshRef.current.visible = false;
        }
      } else {
        streamMeshRef.current.visible = false;
      }
    }

    if (targetRingRef.current) {
      if (isVacuuming && suctionTargetRef.current) {
        targetRingRef.current.visible = true;
        targetRingRef.current.position.set(
          suctionTargetRef.current.x,
          suctionTargetRef.current.y + 0.08,
          suctionTargetRef.current.z
        );
        targetRingRef.current.scale.setScalar(brushRadius);
      } else {
        targetRingRef.current.visible = false;
      }
    }
  });

  return (
    <>
      <group ref={holderRef}>
        <group ref={gunPivotRef}>
          <primitive object={vacScene} />
          {/* Exact mouth anchor at front flared lip (-Z in Three.js viewmodel space) */}
          <object3D ref={nozzleMouthRef} position={[0, 0, -0.60]} />
        </group>
      </group>

      {/* Sleek translucent airflow ribbons from ground target straight into nozzle lip */}
      <mesh ref={streamMeshRef} visible={false} renderOrder={9}>
        <cylinderGeometry args={[0.55, 0.11, 1.0, 16, 8, true]} />
        <shaderMaterial
          ref={streamMatRef}
          uniforms={streamUniforms}
          vertexShader={STREAM_VERTEX}
          fragmentShader={STREAM_FRAGMENT}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Crisp ground suction footprint ring while sweeping */}
      <mesh ref={targetRingRef} rotation-x={-Math.PI / 2} visible={false} renderOrder={8}>
        <ringGeometry args={[0.88, 1.0, 32]} />
        <meshBasicMaterial
          color={overdriveActive ? "#f59e0b" : "#eab308"}
          transparent
          opacity={0.42}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}
