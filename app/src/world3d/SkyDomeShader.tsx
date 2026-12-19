import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform float uCleanProgress;
  uniform float uTime;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.12);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = p * 2.04 + vec2(13.2, 7.8);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y, -0.2, 1.0);
    vec3 sunDir = normalize(vec3(0.45, 0.54, 0.36));

    // Vibrant sunlit tropical coastal sky -> deep azure zenith & crisp sunlit blue horizon
    vec3 zenithDirty = vec3(0.05, 0.30, 0.72);
    vec3 zenithClean = vec3(0.04, 0.36, 0.82);
    vec3 horizonDirty = vec3(0.46, 0.76, 0.94);
    vec3 horizonClean = vec3(0.50, 0.82, 0.98);

    vec3 zenith = mix(zenithDirty, zenithClean, uCleanProgress);
    vec3 horizon = mix(horizonDirty, horizonClean, uCleanProgress);

    float skyFactor = pow(max(h, 0.0), 0.52);
    vec3 col = mix(horizon, zenith, skyFactor);

    // Sun halo + glowing sun disc
    float sunDot = max(dot(dir, sunDir), 0.0);
    col += vec3(1.0, 0.92, 0.72) * pow(sunDot, 12.0) * 0.26;
    col += vec3(1.0, 0.96, 0.84) * smoothstep(0.9965, 0.9993, sunDot) * 1.25;

    // Drifting sunlit coastal cumulus clouds in upper hemisphere
    if (h > 0.03) {
      vec2 cloudUv = dir.xz / (h + 0.18) * 1.35 + vec2(uTime * 0.012, uTime * 0.005);
      float cShape = fbm(cloudUv);
      float cMask = smoothstep(0.50, 0.76, cShape) * smoothstep(0.03, 0.22, h);
      vec3 cloudBase = mix(vec3(0.84, 0.91, 0.96), vec3(1.0, 0.99, 0.95), smoothstep(0.50, 0.85, cShape));
      cloudBase += vec3(0.14, 0.10, 0.04) * pow(sunDot, 4.0);
      col = mix(col, cloudBase, cMask * 0.78);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function SkyDomeShader({ cleanPercent }: { cleanPercent: number }) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const smoothedRef = useRef(cleanPercent / 100);

  const uniforms = useMemo(
    () => ({
      uCleanProgress: { value: cleanPercent / 100 },
      uTime: { value: 0 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useFrame((_, delta) => {
    if (!matRef.current) return;
    matRef.current.uniforms.uTime.value += Math.min(delta, 0.05);
    const target = Math.max(0, Math.min(1, cleanPercent / 100));
    smoothedRef.current += (target - smoothedRef.current) * Math.min(1, delta * 2.0);
    matRef.current.uniforms.uCleanProgress.value = smoothedRef.current;
  });

  return (
    <mesh renderOrder={-2}>
      <sphereGeometry args={[520, 32, 24]} />
      <shaderMaterial
        ref={matRef}
        uniforms={uniforms}
        vertexShader={SKY_VERT}
        fragmentShader={SKY_FRAG}
        side={THREE.BackSide}
        depthWrite={false}
      />
    </mesh>
  );
}
