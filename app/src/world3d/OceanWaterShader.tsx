import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

interface OceanWaterShaderProps {
  cleanPercent: number;
}

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying float vWaveHeight;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    float r = length(worldPos.xz);
    float wave1 = sin(worldPos.x * 0.11 + uTime * 1.35) * cos(worldPos.z * 0.10 + uTime * 1.05) * 0.24;
    float wave2 = sin(r * 0.24 - uTime * 1.75) * 0.12;
    float h = wave1 + wave2;
    worldPos.y += h;
    vWaveHeight = h;
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uCleanProgress;
  varying vec3 vWorldPos;
  varying float vWaveHeight;

  void main() {
    float r = length(vWorldPos.xz);
    float theta = atan(vWorldPos.z, vWorldPos.x);

    // Matches continentShoreRadius(theta) in continentLayout.ts (base radius 92m)
    float shoreR =
      92.0 +
      4.6 * sin(3.0 * theta + 0.4) +
      2.8 * cos(5.0 * theta - 0.7) +
      1.5 * sin(7.0 * theta + 1.2);

    float distFromShore = r - shoreR;

    // Crisp tropical coastal turquoise -> vibrant pelagic cobalt ocean
    vec3 dirtyShallow = vec3(0.08, 0.56, 0.56);
    vec3 dirtyMid = vec3(0.05, 0.36, 0.52);
    vec3 dirtyDeep = vec3(0.03, 0.20, 0.40);

    vec3 cleanShallow = vec3(0.08, 0.76, 0.72);
    vec3 cleanMid = vec3(0.04, 0.48, 0.72);
    vec3 cleanDeep = vec3(0.02, 0.22, 0.48);

    vec3 shallowCol = mix(dirtyShallow, cleanShallow, uCleanProgress);
    vec3 midCol = mix(dirtyMid, cleanMid, uCleanProgress);
    vec3 deepCol = mix(dirtyDeep, cleanDeep, uCleanProgress);

    float shallowMix = smoothstep(0.0, 28.0, distFromShore);
    float deepMix = smoothstep(28.0, 150.0, distFromShore);
    vec3 waterCol = mix(shallowCol, midCol, shallowMix);
    waterCol = mix(waterCol, deepCol, deepMix);

    // Crisp sunlit shoreline surf foam
    float shoreMask = smoothstep(-1.0, 0.3, distFromShore);
    float foamPulse = sin(distFromShore * 1.4 - uTime * 2.4) * 0.5 + 0.5;
    float innerFoam = shoreMask * (1.0 - smoothstep(0.0, 3.6, distFromShore)) * 0.88;
    float outerRipple = smoothstep(1.8, 3.8, distFromShore) * (1.0 - smoothstep(3.8, 8.6, distFromShore)) * foamPulse * 0.45;
    float foam = clamp(innerFoam + outerRipple, 0.0, 1.0);

    // Sky Fresnel reflection & warm sun specular sparkle
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(vec3(0.0, 1.0, 0.0), viewDir), 0.0), 3.2);
    vec3 skyReflect = vec3(0.55, 0.84, 0.98);
    waterCol = mix(waterCol, skyReflect, fresnel * 0.36);

    float crest = smoothstep(0.14, 0.36, vWaveHeight) * (0.18 + 0.22 * uCleanProgress);
    vec3 sunDir = normalize(vec3(0.45, 0.65, 0.36));
    vec3 halfVec = normalize(sunDir + viewDir);
    float spec = pow(max(dot(vec3(0.0, 1.0, 0.0), halfVec), 0.0), 80.0) * (0.38 + 0.45 * uCleanProgress);

    vec3 foamCol = vec3(0.96, 0.99, 1.0);
    vec3 finalCol = mix(waterCol, foamCol, foam * 0.85);
    finalCol += vec3(0.36, 0.92, 0.96) * crest;
    finalCol += vec3(1.0, 0.97, 0.86) * spec;

    // Distant coastal horizon blend (pushed far out so water stays vibrant)
    float horizonFade = smoothstep(290.0, 470.0, r);
    vec3 horizonCol = mix(vec3(0.46, 0.76, 0.94), vec3(0.50, 0.82, 0.98), uCleanProgress);
    finalCol = mix(finalCol, horizonCol, horizonFade);

    gl_FragColor = vec4(finalCol, 0.98);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function OceanWaterShader({ cleanPercent }: OceanWaterShaderProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const smoothedClean = useRef(cleanPercent / 100);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uCleanProgress: { value: cleanPercent / 100 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useFrame((_, delta) => {
    if (!matRef.current) return;
    matRef.current.uniforms.uTime.value += delta;
    const target = Math.max(0, Math.min(1, cleanPercent / 100));
    smoothedClean.current += (target - smoothedClean.current) * Math.min(1, delta * 2.5);
    matRef.current.uniforms.uCleanProgress.value = smoothedClean.current;
  });

  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, -0.08, 0]} receiveShadow>
      <planeGeometry args={[980, 980, 128, 128]} />
      <shaderMaterial
        ref={matRef}
        uniforms={uniforms}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        transparent
      />
    </mesh>
  );
}
