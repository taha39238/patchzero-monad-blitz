import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { soundEngine } from "../audio/soundEngine";

export interface FpsInputState {
  moveX: number;
  moveZ: number;
  yaw: number;
  pitch: number;
  isVacuuming: boolean;
  autoVacuum: boolean;
  turbo: boolean;
  pointerLocked: boolean;
}

interface FirstPersonControllerProps {
  enabled: boolean;
  initialYaw: number;
  overdriveActive: boolean;
  mobileAutoVacuum?: boolean;
  inputRef: React.MutableRefObject<FpsInputState>;
  onPointerLockChange?: (locked: boolean) => void;
  onAutoVacuumChange?: (auto: boolean) => void;
  onTouchPadChange?: (ui: { active: boolean; ax: number; ay: number; kx: number; ky: number }) => void;
}

const MIN_PITCH = -1.18; // ~-68 deg (look down at ground trash)
const MAX_PITCH = 0.88; // ~+50 deg (look up at sky/horizon)

export function FirstPersonController({
  enabled,
  initialYaw,
  overdriveActive,
  mobileAutoVacuum,
  inputRef,
  onPointerLockChange,
  onAutoVacuumChange,
  onTouchPadChange,
}: FirstPersonControllerProps) {
  const { gl, camera } = useThree();
  const isTouchDevice = typeof window !== "undefined" && !window.matchMedia("(pointer: fine)").matches;
  const keysRef = useRef({
    w: false,
    s: false,
    a: false,
    d: false,
    shift: false,
    mouseVacuum: false,
    autoVacuum: isTouchDevice, // Desktop: hold Left Mouse (or toggle V); Mobile: touch vacuum button / default active
  });

  useEffect(() => {
    if (isTouchDevice && typeof mobileAutoVacuum === "boolean") {
      keysRef.current.autoVacuum = mobileAutoVacuum;
      inputRef.current.autoVacuum = mobileAutoVacuum;
    }
  }, [isTouchDevice, mobileAutoVacuum, inputRef]);

  // Mobile split-screen touch tracking: left half = 360 move pad, right half = look drag
  const moveTouchRef = useRef<{ id: number; startX: number; startY: number; curX: number; curY: number } | null>(null);
  const lookTouchRef = useRef<{ id: number; lastX: number; lastY: number } | null>(null);
  const emitTouch = (ui: { active: boolean; ax: number; ay: number; kx: number; ky: number }) => {
    onTouchPadChange?.(ui);
  };

  const initializedYawRef = useRef(false);
  useEffect(() => {
    if (!initializedYawRef.current || !enabled) {
      inputRef.current.yaw = initialYaw;
      inputRef.current.pitch = -0.26;
      initializedYawRef.current = true;
    }
  }, [initialYaw, inputRef, enabled]);

  useEffect(() => {
    const dom = gl.domElement;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "w" || e.key === "W" || e.key === "ArrowUp") keysRef.current.w = true;
      if (e.key === "s" || e.key === "S" || e.key === "ArrowDown") keysRef.current.s = true;
      if (e.key === "a" || e.key === "A" || e.key === "ArrowLeft") keysRef.current.a = true;
      if (e.key === "d" || e.key === "D" || e.key === "ArrowRight") keysRef.current.d = true;
      if (e.key === "Shift") keysRef.current.shift = true;
      if (e.key === "v" || e.key === "V") {
        keysRef.current.autoVacuum = !keysRef.current.autoVacuum;
        inputRef.current.autoVacuum = keysRef.current.autoVacuum;
        onAutoVacuumChange?.(keysRef.current.autoVacuum);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "w" || e.key === "W" || e.key === "ArrowUp") keysRef.current.w = false;
      if (e.key === "s" || e.key === "S" || e.key === "ArrowDown") keysRef.current.s = false;
      if (e.key === "a" || e.key === "A" || e.key === "ArrowLeft") keysRef.current.a = false;
      if (e.key === "d" || e.key === "D" || e.key === "ArrowRight") keysRef.current.d = false;
      if (e.key === "Shift") keysRef.current.shift = false;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!enabled) return;
      if (document.pointerLockElement === dom) {
        inputRef.current.yaw -= e.movementX * 0.0023;
        inputRef.current.pitch = Math.max(
          MIN_PITCH,
          Math.min(MAX_PITCH, inputRef.current.pitch - e.movementY * 0.0021)
        );
      } else if ((e.buttons & 1) !== 0 && lookTouchRef.current === null) {
        // Fallback drag-to-look when pointer lock isn't engaged on desktop
        inputRef.current.yaw -= e.movementX * 0.0032;
        inputRef.current.pitch = Math.max(
          MIN_PITCH,
          Math.min(MAX_PITCH, inputRef.current.pitch - e.movementY * 0.0028)
        );
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      soundEngine.unlock();
      if (!enabled) return;
      if (e.target !== dom) return;
      if (e.button === 0) {
        keysRef.current.mouseVacuum = true;
        if (
          typeof dom.requestPointerLock === "function" &&
          document.pointerLockElement !== dom &&
          window.matchMedia("(pointer: fine)").matches
        ) {
          try {
            Promise.resolve(dom.requestPointerLock()).catch(() => {
              /* ignore pointer lock refusal in restricted frames */
            });
          } catch {
            /* ignore synchronous pointer lock refusal */
          }
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) keysRef.current.mouseVacuum = false;
    };

    const onPointerLock = () => {
      const locked = document.pointerLockElement === dom;
      inputRef.current.pointerLocked = locked;
      onPointerLockChange?.(locked);
    };

    const onTouchStart = (e: TouchEvent) => {
      soundEngine.unlock();
      if (!enabled) return;
      const w = window.innerWidth || 390;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.clientX < w * 0.48 && !moveTouchRef.current) {
          moveTouchRef.current = {
            id: t.identifier,
            startX: t.clientX,
            startY: t.clientY,
            curX: t.clientX,
            curY: t.clientY,
          };
          emitTouch({ active: true, ax: t.clientX, ay: t.clientY, kx: 0, ky: 0 });
        } else if (t.clientX >= w * 0.48 && !lookTouchRef.current) {
          lookTouchRef.current = { id: t.identifier, lastX: t.clientX, lastY: t.clientY };
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!enabled) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (moveTouchRef.current && t.identifier === moveTouchRef.current.id) {
          moveTouchRef.current.curX = t.clientX;
          moveTouchRef.current.curY = t.clientY;
          const dx = t.clientX - moveTouchRef.current.startX;
          const dy = t.clientY - moveTouchRef.current.startY;
          const d = Math.hypot(dx, dy);
          const maxR = 44;
          const clampD = Math.min(maxR, d);
          const kx = d > 1 ? (dx / d) * clampD : 0;
          const ky = d > 1 ? (dy / d) * clampD : 0;
          emitTouch({
            active: true,
            ax: moveTouchRef.current.startX,
            ay: moveTouchRef.current.startY,
            kx,
            ky,
          });
        } else if (lookTouchRef.current && t.identifier === lookTouchRef.current.id) {
          const dx = t.clientX - lookTouchRef.current.lastX;
          const dy = t.clientY - lookTouchRef.current.lastY;
          lookTouchRef.current.lastX = t.clientX;
          lookTouchRef.current.lastY = t.clientY;
          inputRef.current.yaw -= dx * 0.0052;
          inputRef.current.pitch = Math.max(
            MIN_PITCH,
            Math.min(MAX_PITCH, inputRef.current.pitch - dy * 0.0046)
          );
        }
      }
    };

    const clearTouches = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (moveTouchRef.current && t.identifier === moveTouchRef.current.id) {
          moveTouchRef.current = null;
          emitTouch({ active: false, ax: 0, ay: 0, kx: 0, ky: 0 });
        }
        if (lookTouchRef.current && t.identifier === lookTouchRef.current.id) {
          lookTouchRef.current = null;
        }
      }
    };

    const onBlur = () => {
      keysRef.current.w = false;
      keysRef.current.s = false;
      keysRef.current.a = false;
      keysRef.current.d = false;
      keysRef.current.shift = false;
      keysRef.current.mouseVacuum = false;
      moveTouchRef.current = null;
      lookTouchRef.current = null;
      emitTouch({ active: false, ax: 0, ay: 0, kx: 0, ky: 0 });
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("pointerlockchange", onPointerLock);
    dom.addEventListener("touchstart", onTouchStart, { passive: true });
    dom.addEventListener("touchmove", onTouchMove, { passive: true });
    dom.addEventListener("touchend", clearTouches, { passive: true });
    dom.addEventListener("touchcancel", clearTouches, { passive: true });

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("pointerlockchange", onPointerLock);
      dom.removeEventListener("touchstart", onTouchStart);
      dom.removeEventListener("touchmove", onTouchMove);
      dom.removeEventListener("touchend", clearTouches);
      dom.removeEventListener("touchcancel", clearTouches);
    };
  }, [gl, enabled, inputRef, onPointerLockChange]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const k = keysRef.current;

    let mx = (k.d ? 1 : 0) - (k.a ? 1 : 0);
    let mz = (k.s ? 1 : 0) - (k.w ? 1 : 0);

    if (moveTouchRef.current) {
      const dx = moveTouchRef.current.curX - moveTouchRef.current.startX;
      const dy = moveTouchRef.current.curY - moveTouchRef.current.startY;
      const mag = Math.hypot(dx, dy);
      if (mag > 6) {
        const norm = Math.min(1, mag / 44);
        mx += (dx / mag) * norm;
        mz += (dy / mag) * norm;
      }
    }

    const mag = Math.hypot(mx, mz);
    if (mag > 1) {
      mx /= mag;
      mz /= mag;
    }

    inputRef.current.moveX = enabled ? mx : 0;
    inputRef.current.moveZ = enabled ? mz : 0;
    inputRef.current.turbo = enabled && (k.shift || overdriveActive);
    inputRef.current.autoVacuum = k.autoVacuum;
    inputRef.current.isVacuuming = enabled && (k.autoVacuum || k.mouseVacuum);

    const persp = camera as THREE.PerspectiveCamera;
    if (persp.isPerspectiveCamera) {
      const targetFov = inputRef.current.turbo ? 75 : 68;
      if (Math.abs(persp.fov - targetFov) > 0.05) {
        persp.fov = THREE.MathUtils.damp(persp.fov, targetFov, 8, delta);
        persp.updateProjectionMatrix();
      }
    }
  });

  return null;
}
