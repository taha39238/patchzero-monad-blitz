export function isFullscreenActive(): boolean {
  if (typeof document === "undefined") return false;
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/i.test(navigator.userAgent);
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.("(display-mode: standalone)").matches === true || Boolean(nav.standalone);
}

export async function requestGameFullscreen(lockLandscape = false): Promise<boolean> {
  if (typeof document === "undefined") return false;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    if (typeof el.requestFullscreen === "function") {
      await el.requestFullscreen({ navigationUI: "hide" } as FullscreenOptions);
    } else if (typeof el.webkitRequestFullscreen === "function") {
      await el.webkitRequestFullscreen();
    } else {
      return false;
    }
    if (lockLandscape && typeof screen !== "undefined") {
      const ori = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      await ori?.lock?.("landscape").catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

export async function toggleGameFullscreen(
  lockLandscape = false
): Promise<"entered" | "exited" | "ios_immersive" | "unsupported"> {
  if (typeof document === "undefined") return "unsupported";
  const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
  if (isFullscreenActive()) {
    try {
      if (typeof doc.exitFullscreen === "function") await doc.exitFullscreen();
      else if (typeof doc.webkitExitFullscreen === "function") await doc.webkitExitFullscreen();
    } catch {
      /* ignore */
    }
    return "exited";
  }
  const ok = await requestGameFullscreen(lockLandscape);
  if (ok) return "entered";
  return isIosDevice() ? "ios_immersive" : "unsupported";
}
