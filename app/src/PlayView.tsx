import {
  Award,
  Coins,
  Compass,
  Dices,
  ExternalLink,
  Gauge,
  HeartHandshake,
  Home,
  Info,
  Magnet,
  Maximize,
  Maximize2,
  Minimize,
  Play,
  Sprout,
  Users,
  Volume2,
  VolumeX,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatEther } from "viem";
import { soundEngine } from "./audio/soundEngine";
import {
  NATURE_FUND_FULL_LABEL,
  NATURE_FUND_NAME,
  NATURE_FUND_TOOLTIP,
  estimateSaplings,
} from "./config/brand";
import {
  MONAD_EXPLORER_URL,
  OceanPlayerClient,
  fetchArenaSnapshot,
  fetchClaimableMon,
  fetchPlayerPayout,
  fetchRoomState,
  fetchTrophyMetadata,
  getOrCreateBurnerAccount,
  getSavedCaptainName,
  getSavedSpawnSlot,
  joinRoomApi,
  postTelemetry,
  runnerColorFromAddress,
  saveCaptainName,
  subscribeArenaEvents,
  type AppInfo,
  type ArenaSnapshot,
  type CleanBrushStamp,
  type RoomState,
  type TelemetryRunner,
  type TrophyMetadata,
} from "./oceanClient";
import { EcoPassportSection } from "./components/EcoPassportSection";
import { HowToPlayModal } from "./components/HowToPlayModal";
import { useWallet } from "./wallet/WalletContext";
import { shortAddress, sweepSessionRewardsToWallet } from "./wallet/walletManager";
import {
  isFullscreenActive,
  isStandalonePwa,
  requestGameFullscreen,
  toggleGameFullscreen,
} from "./utils/fullscreen";
import { IslandScene, type FloatingPopup } from "./world3d/IslandScene";
import { chunkCoordLabel } from "./world3d/continentLayout";
import {
  DEFAULT_UPGRADE_LEVELS,
  MAX_UPGRADE_LEVEL,
  getUpgradeCost,
  getVacuumStats,
  type VacuumUpgradeKey,
  type VacuumUpgradeLevels,
} from "./world3d/vacuumUpgrades";

interface PlayViewProps {
  appInfo: AppInfo;
  onGoHome: () => void;
}

const UPGRADE_ITEMS: { key: VacuumUpgradeKey; label: string; hotkey: string }[] = [
  { key: "area", label: "Ağız", hotkey: "1" },
  { key: "speed", label: "Hız", hotkey: "2" },
  { key: "power", label: "Güç", hotkey: "3" },
];

const SUIT_COLORS = [
  "#eab308",
  "#16a34a",
  "#38bdf8",
  "#f97316",
  "#22d3ee",
  "#fb7185",
] as const;

const RANDOM_OPERATIVES = [
  "TurboMartı",
  "KaptanKıyı",
  "MaviDalga",
  "GüneşAvcı",
  "AltınKum",
  "SüperVakum",
  "MercanEko",
  "SafirTekne",
  "PoyrazTim",
  "SahilKartalı",
] as const;

export function PlayView({ appInfo, onGoHome }: PlayViewProps) {
  const {
    externalAddress,
    externalBalanceMon,
    openModal,
    sponsorRoundExternal,
    donateToNatureFundExternal,
    refreshBalance,
  } = useWallet();

  const urlParams = useMemo(() => {
    if (typeof window === "undefined") return new URLSearchParams();
    return new URLSearchParams(window.location.search);
  }, []);

  const isTipMode = useMemo(() => {
    if (typeof window === "undefined") return false;
    return (
      window.location.pathname.startsWith("/tip") ||
      window.location.pathname.startsWith("/sponsor") ||
      urlParams.get("tip") === "1"
    );
  }, [urlParams]);

  const isSoloMode = useMemo(() => urlParams.get("solo") === "1", [urlParams]);

  const account = useMemo(() => getOrCreateBurnerAccount(), []);
  const defaultColor = useMemo(() => runnerColorFromAddress(account.address), [account.address]);
  const playerRef = useRef<OceanPlayerClient | null>(null);
  if (!playerRef.current) {
    playerRef.current = new OceanPlayerClient(account);
  }

  const [pinInput, setPinInput] = useState<string>(() => urlParams.get("pin") || "");
  const [captainName, setCaptainName] = useState<string>(
    () => getSavedCaptainName() || RANDOM_OPERATIVES[Math.floor(Math.random() * RANDOM_OPERATIVES.length)]
  );
  const [selectedColor, setSelectedColor] = useState<string>(defaultColor);
  const [spawnSlot, setSpawnSlot] = useState<number | undefined>(() => getSavedSpawnSlot());

  const [joinedRoom, setJoinedRoom] = useState<boolean>(false);
  const [soloEntered, setSoloEntered] = useState<boolean>(false);
  const [gasReady, setGasReady] = useState<boolean>(false);
  const [joining, setJoining] = useState<boolean>(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [room, setRoom] = useState<RoomState | null>(null);
  const [snapshot, setSnapshot] = useState<ArenaSnapshot | null>(null);
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted);
  const [pointerLocked, setPointerLocked] = useState<boolean>(false);
  const [autoVacuumUi, setAutoVacuumUi] = useState<boolean>(() =>
    typeof window !== "undefined" ? !window.matchMedia("(pointer: fine)").matches : false
  );
  const [mobileAutoVac, setMobileAutoVac] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isFullscreenActive());
  const [immersiveMode, setImmersiveMode] = useState<boolean>(false);
  const [iosSwipeGuide, setIosSwipeGuide] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [credits, setCredits] = useState<number>(0);
  const [localCleanedUnits, setLocalCleanedUnits] = useState<number>(0);
  const [fieldProgress, setFieldProgress] = useState<{ cleaned: number; total: number }>({
    cleaned: 0,
    total: 204_800,
  });
  const [upgradeLevels, setUpgradeLevels] = useState<VacuumUpgradeLevels>(DEFAULT_UPGRADE_LEVELS);
  const [overdriveUntil, setOverdriveUntil] = useState<number>(0);
  const [overdriveActive, setOverdriveActive] = useState<boolean>(false);
  const [comboMultiplier, setComboMultiplier] = useState<number>(1.0);
  const [preparingSession, setPreparingSession] = useState<boolean>(false);
  const [sseConnected, setSseConnected] = useState<boolean>(true);
  const [lastSpeedMs, setLastSpeedMs] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [popups, setPopups] = useState<FloatingPopup[]>([]);

  const [claimableRound, setClaimableRound] = useState<number | null>(null);
  const [claimableMon, setClaimableMon] = useState<string>("0.0000");
  const [claiming, setClaiming] = useState<boolean>(false);
  const [sweeping, setSweeping] = useState<boolean>(false);
  const [trophy, setTrophy] = useState<TrophyMetadata | null>(null);

  const [donatePercent, setDonatePercent] = useState<number>(20);
  const [voluntaryPercent, setVoluntaryPercent] = useState<number>(25);
  const [donating, setDonating] = useState<boolean>(false);
  const [podiumTipOpen, setPodiumTipOpen] = useState<boolean>(false);
  const [sessionSpendableMon, setSessionSpendableMon] = useState<number>(0);
  const [txProofs, setTxProofs] = useState<
    { id: string; label: string; amountMon: string; txHash: string }[]
  >([]);

  const [tipBusy, setTipBusy] = useState<boolean>(false);
  const [tipDoneMsg, setTipDoneMsg] = useState<string | null>(null);
  const [tipTxHash, setTipTxHash] = useState<string | null>(null);
  const [sponsorNameInput, setSponsorNameInput] = useState<string>(() => getSavedCaptainName() || "");
  const [sponsorNaturePct, setSponsorNaturePct] = useState<number>(65);

  const pushTxProof = useCallback((label: string, amountMon: string, txHash: string) => {
    setTxProofs((prev) => {
      if (prev.some((p) => p.txHash.toLowerCase() === txHash.toLowerCase() && p.label === label)) {
        return prev;
      }
      return [{ id: `${txHash}-${Date.now()}`, label, amountMon, txHash }, ...prev].slice(0, 8);
    });
  }, []);

  const telemetryMapRef = useRef<Map<string, TelemetryRunner>>(new Map());
  const remoteStampsRef = useRef<CleanBrushStamp[]>([]);
  const [stampResetVersion, setStampResetVersion] = useState<number>(0);
  const [runnerIds, setRunnerIds] = useState<string[]>([]);
  const commitCountRef = useRef<number>(0);
  const roundIdRef = useRef<number | null>(null);
  const streakUnitsRef = useRef<{ count: number; windowStart: number }>({ count: 0, windowStart: 0 });
  const rushAlarmPlayedRef = useRef<number>(0);
  const prevRoomPhaseRef = useRef<string>("LOBBY");
  const serverOffsetRef = useRef<number>(0);
  const joinedRoomRef = useRef<boolean>(joinedRoom);
  const pinInputRef = useRef<string>(pinInput);

  useEffect(() => {
    joinedRoomRef.current = joinedRoom;
  }, [joinedRoom]);

  useEffect(() => {
    pinInputRef.current = pinInput;
  }, [pinInput]);

  const canPlayNow = (isSoloMode && soloEntered) || (joinedRoom && room?.phase === "PLAYING");
  const syncedNow = nowMs + serverOffsetRef.current;
  const matchRemainingMs =
    !isSoloMode && room?.phase === "PLAYING" && room.matchEndMs
      ? Math.max(0, room.matchEndMs - syncedNow)
      : 0;
  const isRushActive = matchRemainingMs > 0 && matchRemainingMs <= 30_000;
  const rushSecondsLeft = Math.max(0, Math.ceil(matchRemainingMs / 1000));

  const addPopup = useCallback((text: string, color = "#eab308") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setPopups((prev) => [...prev.slice(-2), { id, text, color, createdAt: Date.now() }]);
  }, []);

  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(null), 2800);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  const syncRoomClock = useCallback((nextRoom: RoomState) => {
    const localNow = Date.now();
    if (nextRoom.serverNowMs) {
      serverOffsetRef.current = nextRoom.serverNowMs - localNow;
    }
    setNowMs(localNow);
  }, []);

  // Subscribe to SSE live arena + room + clean-stamp feed (single stable connection)
  useEffect(() => {
    let active = true;
    const handleSnap = (next: ArenaSnapshot) => {
      if (!active) return;
      setSnapshot(next);
      if (roundIdRef.current !== null && next.roundId !== roundIdRef.current) {
        const finishedRound = roundIdRef.current;
        commitCountRef.current = 0;
        setLocalCleanedUnits(0);
        setCredits(0);
        setUpgradeLevels(DEFAULT_UPGRADE_LEVELS);
        setOverdriveActive(false);
        setOverdriveUntil(0);
        setComboMultiplier(1.0);
        streakUnitsRef.current = { count: 0, windowStart: 0 };
        setStatusMsg(`Tur #${next.roundId} başladı`);
        void fetchClaimableMon(appInfo.contractAddress, finishedRound, account.address).then((amt) => {
          if (Number(amt) > 0) {
            setClaimableRound(finishedRound);
            setClaimableMon(amt);
          }
        });
        if (next.lastTokenId > 0) {
          void fetchTrophyMetadata(appInfo.contractAddress, next.lastTokenId).then((meta) => {
            if (meta) setTrophy(meta);
          });
        }
      }
      roundIdRef.current = next.roundId;
    };

    const handleRoom = (nextRoom: RoomState) => {
      if (!active) return;
      syncRoomClock(nextRoom);
      setRoom(nextRoom);
      if (joinedRoomRef.current) {
        const stillIn = nextRoom.players.some((p) => p.id.toLowerCase() === account.address.toLowerCase());
        if (!stillIn && nextRoom.phase === "LOBBY" && nextRoom.playerCount === 0) {
          setJoinedRoom(false);
        }
      }
      if (nextRoom.phase !== prevRoomPhaseRef.current) {
        if (nextRoom.phase === "PLAYING" && joinedRoomRef.current) {
          soundEngine.playCountdownTick(true);
        } else if (nextRoom.phase === "PODIUM" && joinedRoomRef.current) {
          soundEngine.playPodiumFanfare();
        }
        prevRoomPhaseRef.current = nextRoom.phase;
      }
    };

    void fetchArenaSnapshot().then(handleSnap).catch(() => {});
    void fetchRoomState()
      .then((r) => {
        handleRoom(r);
        if (!pinInputRef.current && r.phase === "LOBBY") {
          setPinInput(r.pin);
        }
      })
      .catch(() => {});

    const unsub = subscribeArenaEvents(
      handleSnap,
      (runners) => {
        const nextMap = new Map<string, TelemetryRunner>();
        const ids: string[] = [];
        for (const r of runners) {
          nextMap.set(r.id, { ...r, updatedAt: performance.now() });
          ids.push(r.id);
        }
        telemetryMapRef.current = nextMap;
        setRunnerIds(ids);
      },
      handleRoom,
      (stamps, full) => {
        if (full) {
          remoteStampsRef.current = [...stamps];
        } else {
          remoteStampsRef.current.push(...stamps);
          if (remoteStampsRef.current.length > 6000) {
            remoteStampsRef.current = remoteStampsRef.current.slice(-5000);
          }
        }
      },
      () => {
        remoteStampsRef.current = [];
        setStampResetVersion((v) => v + 1);
      },
      undefined,
      undefined,
      (conn) => setSseConnected(conn)
    );

    return () => {
      active = false;
      unsub();
    };
  }, [appInfo.contractAddress, account.address, syncRoomClock]);

  // Sync claimable winner prize & spendable wallet balance when entering PODIUM or receiving a new round settlement
  useEffect(() => {
    if (isSoloMode || !appInfo.contractAddress) return;
    if (room?.phase !== "PODIUM" && !room?.lastSettlement) return;
    let cancelled = false;

    const candidateRounds = Array.from(
      new Set(
        [
          room?.lastSettlement?.roundId,
          snapshot?.roundId && snapshot.roundId > 1 ? snapshot.roundId - 1 : undefined,
          snapshot?.roundId,
        ].filter((r): r is number => typeof r === "number" && r > 0)
      )
    );

    void (async () => {
      const payout = await fetchPlayerPayout(account.address, candidateRounds).catch(() => null);
      if (cancelled) return;
      if (payout) {
        if (payout.claimableRound !== null && Number(payout.claimableMon) > 0) {
          setClaimableRound(payout.claimableRound);
          setClaimableMon(payout.claimableMon);
        }
        const spendable = Math.max(0, Number(payout.balanceMon) - 0.008);
        setSessionSpendableMon(Number(spendable.toFixed(4)));
        return;
      }
      for (const r of candidateRounds) {
        const amt = await fetchClaimableMon(appInfo.contractAddress, r, account.address);
        if (cancelled) return;
        if (Number(amt) > 0) {
          setClaimableRound(r);
          setClaimableMon(amt);
          break;
        }
      }
      if (playerRef.current) {
        const synced = await playerRef.current.syncWallet().catch(() => null);
        if (!cancelled && synced) {
          const spendable = Math.max(0, Number(formatEther(synced.balanceWei)) - 0.008);
          setSessionSpendableMon(Number(spendable.toFixed(4)));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isSoloMode, room?.phase, room?.lastSettlement, snapshot?.roundId, appInfo.contractAddress, account.address]);

  // Fallback room sync only when SSE temporarily drops during lobby/countdown
  useEffect(() => {
    if (isSoloMode || !joinedRoom || sseConnected) return;
    if (room?.phase !== "LOBBY" && room?.phase !== "COUNTDOWN") return;
    let cancelled = false;
    const pollId = window.setInterval(() => {
      void fetchRoomState()
        .then((nextRoom) => {
          if (cancelled) return;
          syncRoomClock(nextRoom);
          setRoom(nextRoom);
          if (nextRoom.phase !== prevRoomPhaseRef.current) {
            if (nextRoom.phase === "PLAYING") soundEngine.playCountdownTick(true);
            prevRoomPhaseRef.current = nextRoom.phase;
          }
        })
        .catch(() => {});
    }, 600);
    return () => {
      cancelled = true;
      window.clearInterval(pollId);
    };
  }, [isSoloMode, joinedRoom, sseConnected, room?.phase, syncRoomClock]);

  useEffect(() => {
    if (!isRushActive || !canPlayNow) return;
    const roundKey = snapshot?.roundId ?? 1;
    if (rushAlarmPlayedRef.current === roundKey) return;
    rushAlarmPlayedRef.current = roundKey;
    soundEngine.playRushAlarm();
    addPopup("SON 30 SN · 2X RUSH!", "#f97316");
  }, [isRushActive, canPlayNow, snapshot?.roundId, addPopup]);

  useEffect(() => {
    if (room?.phase !== "COUNTDOWN" && room?.phase !== "PLAYING") return;
    const t = window.setInterval(() => setNowMs(Date.now()), 50);
    return () => window.clearInterval(t);
  }, [room?.phase]);

  useEffect(() => {
    if (!overdriveActive && popups.length === 0 && comboMultiplier <= 1) return;
    const tick = window.setInterval(() => {
      const now = Date.now();
      if (overdriveUntil > 0 && now >= overdriveUntil) {
        setOverdriveActive(false);
        setOverdriveUntil(0);
      }
      if (comboMultiplier > 1 && now - streakUnitsRef.current.windowStart > 4500) {
        setComboMultiplier(1.0);
        streakUnitsRef.current = { count: 0, windowStart: now };
      }
      if (popups.length > 0) {
        setPopups((prev) => prev.filter((p) => now - p.createdAt < 1200));
      }
    }, 280);
    return () => window.clearInterval(tick);
  }, [overdriveActive, overdriveUntil, popups.length, comboMultiplier]);

  const myEntry = useMemo(() => {
    if (!snapshot) return undefined;
    return snapshot.captains.find((c) => c.address.toLowerCase() === account.address.toLowerCase());
  }, [snapshot, account.address]);

  const handleToggleFullscreen = async () => {
    if (immersiveMode) {
      setImmersiveMode(false);
      setIosSwipeGuide(false);
      setIsFullscreen(isFullscreenActive());
      return;
    }
    const res = await toggleGameFullscreen(
      typeof window !== "undefined" && !window.matchMedia("(pointer: fine)").matches
    );
    setIsFullscreen(isFullscreenActive());
    if (res === "ios_immersive") {
      setImmersiveMode(true);
      if (!isStandalonePwa()) {
        setIosSwipeGuide(true);
        window.scrollTo(0, 1);
      }
    }
  };

  useEffect(() => {
    if (!immersiveMode) {
      document.documentElement.classList.remove("ios-scroll-unlock");
      document.body.classList.remove("ios-scroll-unlock");
      return;
    }
    if (iosSwipeGuide && !isStandalonePwa()) {
      document.documentElement.classList.add("ios-scroll-unlock");
      document.body.classList.add("ios-scroll-unlock");
      const baselineH = window.visualViewport?.height ?? window.innerHeight;
      const onCollapsed = () => {
        const curH = window.visualViewport?.height ?? window.innerHeight;
        if (window.scrollY > 18 || curH - baselineH >= 24) {
          setIosSwipeGuide(false);
        }
      };
      window.addEventListener("scroll", onCollapsed, { passive: true });
      window.visualViewport?.addEventListener("resize", onCollapsed);
      return () => {
        window.removeEventListener("scroll", onCollapsed);
        window.visualViewport?.removeEventListener("resize", onCollapsed);
      };
    }
    return () => {
      document.documentElement.classList.remove("ios-scroll-unlock");
      document.body.classList.remove("ios-scroll-unlock");
    };
  }, [immersiveMode, iosSwipeGuide]);

  useEffect(() => {
    return () => {
      document.documentElement.classList.remove("ios-scroll-unlock");
      document.body.classList.remove("ios-scroll-unlock");
    };
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(isFullscreenActive());
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("webkitfullscreenchange", onFs);
    };
  }, []);

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (joining || !appInfo.contractAddress) return;
    soundEngine.unlock();
    if (typeof window !== "undefined" && !window.matchMedia("(pointer: fine)").matches) {
      void requestGameFullscreen(true).then((ok) => {
        if (ok) {
          setIsFullscreen(true);
        } else {
          setImmersiveMode(true);
        }
      });
    }
    const cleanName = captainName.trim().slice(0, 18) || "Operatör";
    setCaptainName(cleanName);
    saveCaptainName(cleanName);
    setJoining(true);
    setJoinError(null);

    try {
      if (isSoloMode) {
        setSoloEntered(true);
        setStatusMsg("Pratik modu hazır (0 MON) · Sol tıkla çek");
        return;
      }

      const nextRoom = await joinRoomApi({
        pin: pinInput,
        id: account.address,
        name: cleanName,
        color: selectedColor,
        avatarId: SUIT_COLORS.indexOf(selectedColor as (typeof SUIT_COLORS)[number]) || 0,
        externalWallet: externalAddress || undefined,
      });
      setRoom(nextRoom);
      setJoinedRoom(true);
      soundEngine.playLobbyJoin();
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : "Odaya katılınamadı");
    } finally {
      setJoining(false);
    }
  };

  const handleUnitsCollected = useCallback(
    (units: number, creditsEarned: number) => {
      setLocalCleanedUnits((prev) => prev + units);

      const now = Date.now();
      let nextCombo = 1.0;
      if (now - streakUnitsRef.current.windowStart > 4500) {
        streakUnitsRef.current = { count: units, windowStart: now };
      } else {
        streakUnitsRef.current.count += units;
        const streakCount = streakUnitsRef.current.count;
        if (streakCount >= 220) nextCombo = 3.0;
        else if (streakCount >= 140) nextCombo = 2.5;
        else if (streakCount >= 80) nextCombo = 2.0;
        else if (streakCount >= 35) nextCombo = 1.5;

        if (!overdriveActive && streakCount >= 160) {
          setOverdriveUntil(now + 7500);
          setOverdriveActive(true);
          soundEngine.playOverdrive();
          addPopup("TURBO EMİŞ", "#eab308");
          streakUnitsRef.current = { count: 0, windowStart: now };
        }
      }
      setComboMultiplier(nextCombo);
      const effectiveCredits = Math.round(creditsEarned * nextCombo * (isRushActive ? 2 : 1));
      setCredits((prev) => prev + effectiveCredits);
    },
    [overdriveActive, isRushActive, addPopup]
  );

  const handleBuyUpgrade = useCallback(
    (key: VacuumUpgradeKey) => {
      if (!canPlayNow) return;
      const curLvl = upgradeLevels[key];
      const cost = getUpgradeCost(key, curLvl);
      if (cost === null || credits < cost) return;
      const names: Record<VacuumUpgradeKey, string> = {
        area: "Ağız",
        speed: "Hız",
        power: "Güç",
      };
      setCredits((prev) => Math.max(0, prev - cost));
      setUpgradeLevels((prev) => ({
        ...prev,
        [key]: Math.min(MAX_UPGRADE_LEVEL, prev[key] + 1),
      }));
      soundEngine.playUpgradeChime();
      addPopup(`${names[key]} Sv.${curLvl + 1}`, "#eab308");
    },
    [canPlayNow, upgradeLevels, credits, addPopup]
  );

  useEffect(() => {
    if (!canPlayNow) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "1") handleBuyUpgrade("area");
      else if (e.key === "2") handleBuyUpgrade("speed");
      else if (e.key === "3") handleBuyUpgrade("power");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canPlayNow, handleBuyUpgrade]);

  const handleChunkCommit = useCallback(
    async (chunkId: number, units: number) => {
      if (!appInfo.contractAddress || !canPlayNow) return;
      if (isSoloMode) {
        soundEngine.playReceiptChime();
        addPopup(`${chunkCoordLabel(chunkId)} · +${units}`, "#16a34a");
        setStatusMsg(`Pratik · ${chunkCoordLabel(chunkId)} +${units} birim (0 MON)`);
        return;
      }
      if (!gasReady) {
        setPreparingSession(true);
        try {
          const res = await playerRef.current!.ensureGasDrip();
          if (res && typeof res.spawnSlot === "number") setSpawnSlot(res.spawnSlot);
          setGasReady(true);
        } catch (err) {
          setStatusMsg(err instanceof Error ? `Gas hazırlanamadı: ${err.message}` : "Gas hazırlanamadı");
          return;
        } finally {
          setPreparingSession(false);
        }
      }
      const isFirst = commitCountRef.current === 0 && (!myEntry || myEntry.commits === 0);
      commitCountRef.current += 1;
      const cleanName = captainName.trim() || "Operatör";
      try {
        const receipt = await playerRef.current!.commitChunk(
          appInfo.contractAddress,
          chunkId,
          units,
          cleanName,
          isFirst
        );
        setLastSpeedMs(receipt.elapsedMs);
        if (units >= 250 || isRushActive) {
          soundEngine.playSectorBonus();
        } else {
          soundEngine.playReceiptChime();
        }
        addPopup(`${chunkCoordLabel(chunkId)} · +${units}`, "#16a34a");
        setStatusMsg(`${receipt.coord} onaylandı · ${receipt.elapsedMs} ms`);
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : "Senkronize ediliyor");
      }
    },
    [appInfo.contractAddress, canPlayNow, isSoloMode, gasReady, myEntry, captainName, isRushActive, addPopup]
  );

  const handleClaimReward = async (overrideDonatePct?: number) => {
    if (!claimableRound || claiming) return;
    const pct = Math.max(0, Math.min(100, Math.round(overrideDonatePct ?? donatePercent)));
    const donateBps = pct * 100;
    setClaiming(true);
    try {
      const r = await playerRef.current!.claimRoundRewardWithDonation(
        appInfo.contractAddress,
        claimableRound,
        donateBps
      );
      const grossNum = Number(claimableMon) || 0;
      const extraNum = (grossNum * pct) / 100;
      const netNum = grossNum - extraNum;
      pushTxProof(
        pct > 0 ? `Ödül Çekimi & %${pct} Doğa Bağışı` : "Top 3 Ödül Çekimi",
        pct > 0 ? `${netNum.toFixed(4)} + ${extraNum.toFixed(4)}` : claimableMon,
        r.transactionHash
      );
      setStatusMsg(
        pct > 0
          ? `+${netNum.toFixed(4)} MON çekildi · +${extraNum.toFixed(4)} MON Doğa Fonuna bağışlandı`
          : `+${claimableMon} MON çekildi (${r.elapsedMs} ms)`
      );
      setClaimableMon("0.0000");
      setClaimableRound(null);
      const synced = await playerRef.current!.syncWallet().catch(() => null);
      if (synced) {
        setSessionSpendableMon(Number(Math.max(0, Number(formatEther(synced.balanceWei)) - 0.008).toFixed(4)));
      }
      void fetchArenaSnapshot().then(setSnapshot).catch(() => {});
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Ödül çekilemedi");
    } finally {
      setClaiming(false);
    }
  };

  const handleVoluntaryDonate = async (amountMon: string) => {
    if (donating || !appInfo.contractAddress) return;
    const num = Number(amountMon);
    if (!Number.isFinite(num) || num <= 0) return;
    setDonating(true);
    const targetRound = room?.lastSettlement?.roundId ?? snapshot?.roundId ?? 1;
    try {
      if (externalAddress && Number(externalBalanceMon) >= num + 0.002) {
        const hash = await donateToNatureFundExternal(appInfo.contractAddress, targetRound, amountMon);
        pushTxProof("Cüzdandan Doğa Fonu Bağışı", amountMon, hash);
        setStatusMsg(`${amountMon} MON Doğa Fonuna bağışlandı!`);
      } else {
        await playerRef.current!.ensureGasDrip();
        const r = await playerRef.current!.donateToNatureFund(appInfo.contractAddress, targetRound, amountMon);
        pushTxProof("Doğa Fonu Gönüllü Bağışı", amountMon, r.transactionHash);
        setStatusMsg(`${amountMon} MON Doğa Fonuna bağışlandı (${r.elapsedMs} ms)`);
        const synced = await playerRef.current!.syncWallet().catch(() => null);
        if (synced) {
          setSessionSpendableMon(Number(Math.max(0, Number(formatEther(synced.balanceWei)) - 0.008).toFixed(4)));
        }
      }
      void fetchArenaSnapshot().then(setSnapshot).catch(() => {});
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Bağış gönderilemedi");
    } finally {
      setDonating(false);
    }
  };

  const handleSweepToConnectedWallet = async () => {
    if (!externalAddress || sweeping) return;
    setSweeping(true);
    try {
      const res = await sweepSessionRewardsToWallet(account, externalAddress);
      pushTxProof("Bağlı Cüzdana Aktarım", res.transferredMon, res.txHash);
      setStatusMsg(`${res.transferredMon} MON bağlı cüzdanına aktarıldı!`);
      void refreshBalance();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Aktarılamadı");
    } finally {
      setSweeping(false);
    }
  };

  const handleSponsorRound = async (amountMon: string, useConnectedWallet: boolean) => {
    if (tipBusy || !appInfo.contractAddress) return;
    setTipBusy(true);
    setTipDoneMsg(null);
    setTipTxHash(null);
    const targetRound = snapshot?.roundId ?? 1;
    const cleanSponsor = (sponsorNameInput.trim() || captainName || "PatchZero Sponsor").slice(0, 24);
    const natureBps = Math.max(5000, Math.min(9000, sponsorNaturePct * 100));
    const targetUnits = snapshot?.targetUnits ?? 2000;
    try {
      if (useConnectedWallet && externalAddress) {
        const hash = await sponsorRoundExternal(
          appInfo.contractAddress,
          targetRound,
          cleanSponsor,
          natureBps,
          targetUnits,
          amountMon
        );
        setTipTxHash(hash);
        setTipDoneMsg(`${amountMon} MON sponsorluk (${cleanSponsor}) gönderildi!`);
      } else {
        await playerRef.current!.ensureGasDrip();
        const r = await playerRef.current!.sponsorRound(
          appInfo.contractAddress,
          targetRound,
          cleanSponsor,
          natureBps,
          targetUnits,
          amountMon
        );
        setTipTxHash(r.transactionHash);
        setTipDoneMsg(`${amountMon} MON sponsorluk (${cleanSponsor}) onaylandı (${r.elapsedMs} ms)`);
      }
      void fetchArenaSnapshot().then(setSnapshot).catch(() => {});
    } catch (err) {
      setTipDoneMsg(err instanceof Error ? err.message : "Sponsorluk gönderilemedi");
    } finally {
      setTipBusy(false);
    }
  };

  const handleTipDirectNature = async (amountMon: string, useConnectedWallet: boolean) => {
    if (tipBusy || !appInfo.contractAddress) return;
    setTipBusy(true);
    setTipDoneMsg(null);
    setTipTxHash(null);
    const targetRound = snapshot?.roundId ?? 1;
    try {
      if (useConnectedWallet && externalAddress) {
        const hash = await donateToNatureFundExternal(appInfo.contractAddress, targetRound, amountMon);
        setTipTxHash(hash);
        setTipDoneMsg(`${amountMon} MON doğrudan ${NATURE_FUND_NAME} cüzdanına gönderildi`);
      } else {
        await playerRef.current!.ensureGasDrip();
        const r = await playerRef.current!.donateToNatureFund(appInfo.contractAddress, targetRound, amountMon);
        setTipTxHash(r.transactionHash);
        setTipDoneMsg(`${amountMon} MON ${NATURE_FUND_NAME} cüzdanına gönderildi (${r.elapsedMs} ms)`);
      }
      void fetchArenaSnapshot().then(setSnapshot).catch(() => {});
    } catch (err) {
      setTipDoneMsg(err instanceof Error ? err.message : "Bağış gönderilemedi");
    } finally {
      setTipBusy(false);
    }
  };

  const handleTelemetryTick = useCallback(
    (
      x: number,
      z: number,
      yaw: number,
      vx: number,
      vz: number,
      speed: number,
      vacuuming: boolean,
      stamps?: CleanBrushStamp[]
    ) => {
      if (!canPlayNow || isSoloMode) return;
      void postTelemetry(
        {
          id: account.address,
          name: captainName || "Operatör",
          x,
          z,
          yaw,
          vx,
          vz,
          speed,
          vacuuming,
          overdrive: overdriveActive,
          units: Math.max(myEntry?.units ?? 0, localCleanedUnits),
          color: selectedColor,
        },
        stamps
      ).then((runners) => {
        if (runners.length === 0) return;
        const nextMap = new Map<string, TelemetryRunner>();
        const ids: string[] = [];
        for (const r of runners) {
          nextMap.set(r.id, r);
          ids.push(r.id);
        }
        telemetryMapRef.current = nextMap;
        setRunnerIds(ids);
      });
    },
    [canPlayNow, isSoloMode, account.address, captainName, overdriveActive, myEntry?.units, localCleanedUnits, selectedColor]
  );

  const handleFieldProgress = useCallback((cleaned: number, total: number) => {
    setFieldProgress({ cleaned, total });
  }, []);

  const vacuumStats = useMemo(
    () => getVacuumStats(upgradeLevels, overdriveActive),
    [upgradeLevels, overdriveActive]
  );

  const remainingUnits = Math.max(0, fieldProgress.total - fieldProgress.cleaned);
  const cleanPct = Math.min(
    100,
    Math.max(
      snapshot?.cleanPercent ?? 0,
      Math.round((fieldProgress.cleaned / Math.max(1, fieldProgress.total)) * 100)
    )
  );
  const myTotalUnits = Math.max(myEntry?.units ?? 0, localCleanedUnits);

  const renderUpgradeMetric = (key: VacuumUpgradeKey): string => {
    if (key === "area") return `${vacuumStats.brushRadius.toFixed(2)}m`;
    if (key === "speed") return `${vacuumStats.erodeRate}/sn`;
    return `+${vacuumStats.creditPerTrash}`;
  };

  const renderUpgradeIcon = (key: VacuumUpgradeKey) => {
    if (key === "area") return <Maximize2 size={13} strokeWidth={1.8} />;
    if (key === "speed") return <Gauge size={13} strokeWidth={1.8} />;
    return <Magnet size={13} strokeWidth={1.8} />;
  };

  // TIP BOUNTY MODE (/tip)
  if (isTipMode) {
    return (
      <div className="play-shell">
        <div className="play-canvas-stage">
          <IslandScene
            mode="play"
            snapshot={snapshot}
            runnerIds={runnerIds}
            telemetryMapRef={telemetryMapRef}
            canMove={false}
          />
        </div>
        <div className="play-entry-layer">
          <div className="play-top-nav-row">
            <div className="entry-top-tag">
              <HeartHandshake size={14} strokeWidth={1.8} color="#F5F5DC" />
              <span>Tur #{snapshot?.roundId ?? 1} · Canlı Havuz &amp; Doğa Fonu</span>
            </div>
            <button type="button" className="btn btn-khaki btn-xs" onClick={openModal}>
              <Wallet size={13} />
              <span>{externalAddress ? shortAddress(externalAddress) : "Cüzdan Bağla"}</span>
            </button>
          </div>
          <div className="entry-dock">
            <h1 className="entry-title">Ada Sponsoru Ol · Orta Direk</h1>
            <p className="entry-desc">
              Mevcut havuz: <strong className="tabular-num">{snapshot?.bountyMon ?? "0.100"} MON</strong> ·
              Orta direk lideri: <strong style={{ color: "#F5F5DC" }}>{snapshot?.topSponsorName || "Monad Blitz"}</strong>{" "}
              (<span className="tabular-num">{snapshot?.topSponsorMon ?? snapshot?.bountyMon ?? "0.100"} MON</span>).
              Hedef açılınca <strong>%{sponsorNaturePct} Doğa</strong>,{" "}
              <strong>%{90 - sponsorNaturePct} Top 3</strong>, <strong>%10 Platform &amp; Gas</strong> olarak bölünür.
            </p>
            <div className="pin-label" style={{ marginTop: 6 }}>SPONSOR ADI (ORTA DİREKTE GÖRÜNÜR · MAX 24)</div>
            <input
              type="text"
              maxLength={24}
              value={sponsorNameInput}
              onChange={(e) => setSponsorNameInput(e.target.value)}
              placeholder="Örn. Marka / Takım / Yayıncı Adı"
              className="entry-input"
              style={{ marginBottom: 10 }}
              aria-label="Sponsor adı"
            />
            <div className="pin-label">DOĞA FONU PAYI SEÇİMİ</div>
            <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
              {[65, 75, 85].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className={`btn btn-xs ${sponsorNaturePct === pct ? "btn-cream" : "btn-khaki"}`}
                  style={{ flex: 1 }}
                  onClick={() => setSponsorNaturePct(pct)}
                >
                  %{pct} Doğa · %{90 - pct} Top 3
                </button>
              ))}
            </div>
            <div className="pin-label" style={{ marginTop: 4 }}>SPONSOR TUTARI KİLİTLE</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {["0.02", "0.05", "0.12"].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className="btn btn-cream"
                  style={{ flex: 1 }}
                  disabled={tipBusy}
                  onClick={() => void handleSponsorRound(amt, Boolean(externalAddress))}
                >
                  +{amt} MON
                </button>
              ))}
              {Number(snapshot?.topSponsorMon ?? 0) > 0 && (
                <button
                  type="button"
                  className="btn btn-accent"
                  style={{ flex: 1 }}
                  disabled={tipBusy}
                  onClick={() => {
                    const topVal = Number(snapshot?.topSponsorMon ?? 0);
                    const beatAmt = (topVal + 0.02).toFixed(2);
                    void handleSponsorRound(beatAmt, Boolean(externalAddress));
                  }}
                >
                  Lideri Geç ({(Number(snapshot?.topSponsorMon ?? 0) + 0.02).toFixed(2)})
                </button>
              )}
            </div>
            <div className="pin-label" style={{ marginTop: 12 }}>DOĞRUDAN {NATURE_FUND_NAME.toUpperCase()} BAĞIŞI</div>
            <div style={{ display: "flex", gap: 8 }}>
              {["0.01", "0.02", "0.05"].map((amt) => (
                <button
                  key={`eco-${amt}`}
                  type="button"
                  className="btn btn-khaki"
                  style={{ flex: 1 }}
                  disabled={tipBusy}
                  onClick={() => void handleTipDirectNature(amt, Boolean(externalAddress))}
                >
                  <Sprout size={13} />
                  <span>+{amt}</span>
                </button>
              ))}
            </div>
            <p className="entry-meta" style={{ marginTop: 8 }}>
              Tahmini ağ ücreti: ~0.008–0.015 MON · Oyun içi temizlikler oturum havuzundan karşılanır
            </p>
            {tipDoneMsg && (
              <p className="entry-meta" style={{ color: "#d9f99d", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <span>{tipDoneMsg}</span>
                {tipTxHash && (
                  <a
                    href={`${MONAD_EXPLORER_URL}/tx/${tipTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="tx-proof-link"
                  >
                    <span>{shortAddress(tipTxHash)}</span>
                    <ExternalLink size={11} />
                  </a>
                )}
              </p>
            )}
            <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
              <button type="button" className="btn btn-khaki" style={{ flex: 1 }} onClick={onGoHome}>
                <Home size={14} />
                <span>Ana Sayfa</span>
              </button>
              <a
                href="/join"
                className="btn btn-cream"
                style={{ flex: 1, textDecoration: "none" }}
              >
                Oyuna Katıl
              </a>
            </div>
          </div>
        </div>
        <HowToPlayModal />
      </div>
    );
  }

  const countdownSec = room?.countdownEndMs
    ? Math.min(3, Math.max(1, Math.ceil((room.countdownEndMs - syncedNow) / 1000)))
    : 3;

  const effectiveFullscreen = isFullscreen || immersiveMode;
  const myPodiumEntry = room?.podium.find((p) => p.id.toLowerCase() === account.address.toLowerCase());

  return (
    <div
      className={`play-shell ${effectiveFullscreen ? "immersive" : ""}`}
      onContextMenu={(e) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA") e.preventDefault();
      }}
    >
      <div className="play-canvas-stage">
        <IslandScene
          mode="play"
          snapshot={snapshot}
          runnerIds={runnerIds}
          telemetryMapRef={telemetryMapRef}
          remoteStampsRef={isSoloMode ? undefined : remoteStampsRef}
          remoteStampResetVersion={stampResetVersion}
          localPlayerId={account.address}
          spawnSlot={spawnSlot}
          captainName={captainName}
          localColor={selectedColor}
          overdriveActive={overdriveActive}
          rushActive={isRushActive}
          canMove={canPlayNow}
          mobileAutoVacuum={mobileAutoVac}
          vacuumLevels={upgradeLevels}
          onAutoVacuumChange={setAutoVacuumUi}
          onUnitsCollected={handleUnitsCollected}
          onChunkCommit={handleChunkCommit}
          onTelemetryTick={handleTelemetryTick}
          onPointerLockChange={setPointerLocked}
          onFieldProgress={handleFieldProgress}
        />
      </div>

      {/* STATE 1: PRE-JOIN FORM (PIN + Nickname + Color + Optional Wallet) */}
      {!canPlayNow && !(joinedRoom && (room?.phase === "LOBBY" || room?.phase === "COUNTDOWN" || room?.phase === "PODIUM")) && (
        <div className="play-entry-layer">
          <div className="play-top-nav-row">
            <button type="button" className="btn btn-khaki btn-xs" onClick={onGoHome}>
              <Home size={13} />
              <span>Ana Sayfa</span>
            </button>
            <div className="entry-top-tag">
              <Compass size={14} strokeWidth={1.8} color="#F5F5DC" />
              <span className="tabular-num">
                204.800 Birim 3B Atık · {snapshot?.bountyMon ?? "0.100"} MON
              </span>
            </div>
            <button type="button" className="btn btn-khaki btn-xs" onClick={openModal}>
              <Wallet size={13} color={externalAddress ? "#d9f99d" : "#F5F5DC"} />
              <span>{externalAddress ? shortAddress(externalAddress) : "Cüzdan Bağla"}</span>
            </button>
          </div>

          <div className="entry-dock">
            <h1 className="entry-title">
              {isSoloMode ? "Solo Ada Operasyonu" : "Kahoot Lobisine Katıl"}
            </h1>
            <p className="entry-desc">
              {isSoloMode
                ? "Lobi beklemeden doğrudan 3B atık adasına in ve dengeli vakum süpürgeni test et."
                : "Projeksiyon ekranındaki 6 haneli PIN kodunu gir, operatör adını ve rengini seç."}
            </p>

            <form className="entry-form" onSubmit={(e) => void handleJoinRoom(e)}>
              {!isSoloMode && (
                <div>
                  <label htmlFor="join-pin-box" className="pin-label">
                    OYUN PIN KODU
                  </label>
                  <input
                    id="join-pin-box"
                    className="entry-input tabular-num"
                    type="text"
                    inputMode="numeric"
                    maxLength={7}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="482910"
                    style={{ fontWeight: 700, letterSpacing: "0.14em" }}
                  />
                </div>
              )}

              <div>
                <label htmlFor="join-name-box" className="pin-label">
                  OPERATÖR TAKMA ADI
                </label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    id="join-name-box"
                    className="entry-input"
                    type="text"
                    maxLength={18}
                    value={captainName}
                    onChange={(e) => setCaptainName(e.target.value)}
                    placeholder="Operatör adı"
                  />
                  <button
                    type="button"
                    className="fps-icon-btn"
                    title="Rastgele isim seç"
                    aria-label="Rastgele isim seç"
                    style={{ height: 44, width: 44, flexShrink: 0 }}
                    onClick={() =>
                      setCaptainName(
                        RANDOM_OPERATIVES[Math.floor(Math.random() * RANDOM_OPERATIVES.length)]
                      )
                    }
                  >
                    <Dices size={18} color="#F5F5DC" />
                  </button>
                </div>
              </div>

              <div>
                <span className="pin-label">TAKIM RENGİ</span>
                <div className="color-swatch-row">
                  {SUIT_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      className={`color-swatch-btn ${selectedColor === col ? "on" : ""}`}
                      style={{ background: col }}
                      aria-label={`Renk ${col}`}
                      onClick={() => setSelectedColor(col)}
                    />
                  ))}
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-cream entry-submit"
                disabled={joining || !appInfo.contractAddress}
              >
                <Play size={15} />
                <span>
                  {joining ? "Bağlanıyor..." : isSoloMode ? "ADAYA İN" : "LOBİYE KATIL"}
                </span>
              </button>
            </form>

            {joinError ? (
              <p className="entry-err">{joinError}</p>
            ) : (
              <p className="entry-meta">
                {isSoloMode
                  ? "Solo pratik modu · Gerçek MON harcamaz (0 MON)"
                  : "Cüzdan kurulumu gerekmez · İlk temizlikte oturum otomatik açılır"}
              </p>
            )}
          </div>
        </div>
      )}

      {/* STATE 2: KAHOOT WAITING ROOM */}
      {!isSoloMode && joinedRoom && room?.phase === "LOBBY" && (
        <div className="play-entry-layer">
          <div className="play-top-nav-row">
            <button type="button" className="btn btn-khaki btn-xs" onClick={onGoHome}>
              <Home size={13} />
              <span>Ana Sayfa</span>
            </button>
            <div className="entry-top-tag">
              <Users size={14} color="#F5F5DC" />
              <span className="tabular-num">PIN {room.pin} · {room.playerCount} Operatör</span>
            </div>
          </div>

          <div className="entry-dock" style={{ borderLeftColor: selectedColor }}>
            <div className="waiting-badge-row">
              <span className="pill-dot" style={{ background: selectedColor }} />
              <span style={{ fontWeight: 700, fontSize: 15 }}>{captainName}</span>
              <span style={{ marginLeft: "auto", fontSize: 11.5, color: gasReady ? "#d9f99d" : "#F5F5DC" }}>
                {gasReady ? "Monad Hazır" : "İlk temizlikte hazır"}
              </span>
            </div>
            <h1 className="entry-title" style={{ marginTop: 10 }}>
              İçeridesin!
            </h1>
            <p className="entry-desc">
              Ana projeksiyon ekranında adını görüyor musun? Yönetici{" "}
              <strong>OYUNU BAŞLAT</strong> dediğinde tüm oyuncular aynı anda adaya inecek.
            </p>
            <div className="waiting-controls-guide">
              <div><strong>PC:</strong> WASD yürü · Sol Tık basılı tut vakumla · V sürekli çekiş</div>
              <div><strong>Mobil:</strong> Sol tarafla yürü · Sağ tarafla bak · Vakum butonu</div>
            </div>
          </div>
        </div>
      )}

      {/* STATE 3: KAHOOT SYNCHRONIZED COUNTDOWN */}
      {!isSoloMode && joinedRoom && room?.phase === "COUNTDOWN" && (
        <div className="kahoot-countdown-screen">
          <div className="countdown-kicker">HAZIR OL · {captainName.toUpperCase()}</div>
          <div key={countdownSec} className="countdown-number tabular-num">
            {countdownSec}
          </div>
          <div className="countdown-sub">Sol Tık Basılı Tut · Çöpleri Vakumla</div>
        </div>
      )}

      {/* STATE 4: KAHOOT PODIUM + GREENIMPACT DONATION & PROOF MODULE */}
      {!isSoloMode && joinedRoom && room?.phase === "PODIUM" && (() => {
        const claimNum = Number(claimableMon) || 0;
        const claimExtraMon = ((claimNum * donatePercent) / 100).toFixed(4);
        const claimNetMon = (claimNum - Number(claimExtraMon)).toFixed(4);
        const availableDonateMon =
          externalAddress && Number(externalBalanceMon) > 0.003
            ? Math.max(0, Number(externalBalanceMon) - 0.002)
            : sessionSpendableMon;
        const voluntaryAmountStr = Math.max(
          0.001,
          (availableDonateMon * voluntaryPercent) / 100
        ).toFixed(4);

        return (
          <div className="kahoot-podium-overlay">
            <div className="podium-card" style={{ maxWidth: 540 }}>
              <div className="command-kicker">MAÇ SONUCU</div>
              <h1 className="podium-title">
                {myPodiumEntry ? `#${myPodiumEntry.rank} Sıradan Tamamladın` : "Maç Tamamlandı"}
              </h1>
              <p className="entry-desc" style={{ marginTop: 4 }}>
                Toplam temizliğin:{" "}
                <strong className="tabular-num" style={{ color: "#F5F5DC" }}>
                  {(myPodiumEntry?.units ?? myTotalUnits).toLocaleString("tr-TR")} birim
                </strong>
              </p>

              <div className="podium-mini-list">
                {room.podium.slice(0, 5).map((p) => (
                  <div key={p.id} className="leader-row">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <strong className="tabular-num" style={{ color: "#F5F5DC" }}>
                        #{p.rank}
                      </strong>
                      <span>{p.name}</span>
                      {p.isBot && <span className="bot-pill-tag">BOT</span>}
                    </span>
                    <span className="tabular-num">{p.units.toLocaleString("tr-TR")}</span>
                  </div>
                ))}
              </div>
              {room.podium.some((p) => p.isBot) && (
                <div style={{ fontSize: 11.5, color: "#d4dbc6", marginBottom: 8 }}>
                  <strong>BOT</strong> etiketli isimler demo botudur; %25 Top 3 ödülü ve SVG NFT gerçek cüzdanlara gider.
                </div>
              )}

              {/* GreenImpact Treasury Split & Voluntary Donation Module */}
              <div className="donation-module">
                <div className="donation-head-row">
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Sprout size={15} color="#d9f99d" />
                    <strong style={{ fontSize: 13 }}>{NATURE_FUND_FULL_LABEL}</strong>
                  </div>
                  <button
                    type="button"
                    className="impact-info-btn"
                    aria-label="Doğa Fonu Bilgilendirmesi"
                    onClick={() => setPodiumTipOpen((v) => !v)}
                  >
                    <Info size={13} />
                  </button>
                </div>

                {podiumTipOpen && (
                  <div className="donation-tooltip-box">{NATURE_FUND_TOOLTIP}</div>
                )}

                <div className="split-summary-grid">
                  <div className="split-pill">
                    <span>Otomatik Doğa Payı (%{snapshot?.natureFundBps ? Math.round(snapshot.natureFundBps / 100) : 65})</span>
                    <strong className="tabular-num">
                      {room.lastSettlement ? `${room.lastSettlement.natureShareMon} MON` : "El Sonunda"}
                    </strong>
                  </div>
                  <div className="split-pill">
                    <span>Top 3 Ödül (%25) · Platform (%10)</span>
                    <strong className="tabular-num">
                      {room.lastSettlement
                        ? `${room.lastSettlement.winnerShareMon} MON · ${room.lastSettlement.platformShareMon ?? "0.0000"} MON`
                        : "El Sonunda"}
                    </strong>
                  </div>
                </div>

                {claimableRound !== null && claimNum > 0 ? (
                  <div className="donation-controls-box">
                    <div className="donation-slider-header">
                      <span>Kazancından Ekstra Bağış Payı</span>
                      <strong className="tabular-num" style={{ color: "#ecfccb" }}>
                        %{donatePercent} ({claimExtraMon} MON · ~{estimateSaplings(claimExtraMon)} Fidan)
                      </strong>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={donatePercent}
                      onChange={(e) => setDonatePercent(Number(e.target.value))}
                      className="donation-slider"
                      aria-label="Ödül bağış yüzdesi"
                    />

                    <div className="donation-presets">
                      {[0, 10, 50, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          className={`btn btn-xs ${donatePercent === pct ? "btn-cream" : "btn-khaki"}`}
                          onClick={() => setDonatePercent(pct)}
                        >
                          %{pct}
                        </button>
                      ))}
                    </div>

                    <div className="donation-breakdown-row tabular-num">
                      <span>Sana Kalacak: <strong>{claimNetMon} MON</strong></span>
                      <span>Fona Gidecek: <strong>{claimExtraMon} MON</strong></span>
                    </div>

                    <button
                      type="button"
                      className="btn btn-cream"
                      style={{ width: "100%", marginTop: 8 }}
                      disabled={claiming}
                      onClick={() => void handleClaimReward(donatePercent)}
                    >
                      {claiming
                        ? "Monad'da Onaylanıyor..."
                        : donatePercent > 0
                          ? `Ödülü Çek (${claimNetMon}) & %${donatePercent} Bağışla`
                          : `Ödülü Çek (${claimableMon} MON)`}
                    </button>
                  </div>
                ) : availableDonateMon >= 0.002 ? (
                  <div className="donation-controls-box">
                    <div className="donation-slider-header">
                      <span>Cüzdandan Tek Tıkla Ekstra Bağış</span>
                      <strong className="tabular-num" style={{ color: "#ecfccb" }}>
                        %{voluntaryPercent} ({voluntaryAmountStr} MON)
                      </strong>
                    </div>

                    <input
                      type="range"
                      min={5}
                      max={100}
                      step={5}
                      value={voluntaryPercent}
                      onChange={(e) => setVoluntaryPercent(Number(e.target.value))}
                      className="donation-slider"
                      aria-label="Gönüllü bağış yüzdesi"
                    />

                    <div className="donation-presets">
                      {[10, 50, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          className={`btn btn-xs ${voluntaryPercent === pct ? "btn-cream" : "btn-khaki"}`}
                          onClick={() => setVoluntaryPercent(pct)}
                        >
                          %{pct}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="btn btn-cream"
                      style={{ width: "100%", marginTop: 8 }}
                      disabled={donating}
                      onClick={() => void handleVoluntaryDonate(voluntaryAmountStr)}
                    >
                      <Sprout size={14} />
                      <span>
                        {donating
                          ? "Bağış Gönderiliyor..."
                          : `${voluntaryAmountStr} MON Doğa Fonuna Bağışla`}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="entry-meta" style={{ marginTop: 6 }}>
                    Bu elin Top 3 ödülleri hak sahiplerine ayrılır; {NATURE_FUND_NAME} canlı sayacı her el sonunda otomatik güncellenir.
                  </div>
                )}

                <div className="entry-meta" style={{ marginTop: 6 }}>
                  Tahmini ağ ücreti: ~0.008–0.015 MON · Oyun içi temizlikler oturum havuzundan karşılanır
                </div>

                {/* On-Chain Explorer Transparency Proofs */}
                {(room.lastSettlement || txProofs.length > 0 || (snapshot?.impactEvents?.length ?? 0) > 0) && (
                  <div className="tx-proof-list">
                    <div className="pin-label" style={{ marginBottom: 4 }}>
                      ZİNCİR ÜSTÜ ŞEFFAFLIK KANITLARI (MONAD EXPLORER)
                    </div>
                    {room.lastSettlement && (
                      <div className="tx-proof-item">
                        <span>
                          Tur #{room.lastSettlement.roundId} Otomatik Dağıtım (%65 Fon / %25 Top 3 / %10 Platform)
                        </span>
                        <a
                          href={`${MONAD_EXPLORER_URL}/tx/${room.lastSettlement.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="tx-proof-link"
                        >
                          <span>{shortAddress(room.lastSettlement.txHash)}</span>
                          <ExternalLink size={11} />
                        </a>
                      </div>
                    )}
                    {txProofs.map((tp) => (
                      <div key={tp.id} className="tx-proof-item">
                        <span>
                          {tp.label} ({tp.amountMon} MON)
                        </span>
                        <a
                          href={`${MONAD_EXPLORER_URL}/tx/${tp.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="tx-proof-link"
                        >
                          <span>{shortAddress(tp.txHash)}</span>
                          <ExternalLink size={11} />
                        </a>
                      </div>
                    ))}
                    {(snapshot?.impactEvents ?? []).slice(0, 3).map((ev) => (
                      <div key={ev.id} className="tx-proof-item">
                        <span>
                          {ev.label} ({ev.amountMon} MON)
                        </span>
                        <a
                          href={`${MONAD_EXPLORER_URL}/tx/${ev.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="tx-proof-link"
                        >
                          <span>{shortAddress(ev.txHash)}</span>
                          <ExternalLink size={11} />
                        </a>
                      </div>
                    ))}
                    {snapshot?.greenImpactTreasury && (
                      <div className="tx-proof-item">
                        <span>GreenImpact Treasury Cüzdanı</span>
                        <a
                          href={`${MONAD_EXPLORER_URL}/address/${snapshot.greenImpactTreasury}`}
                          target="_blank"
                          rel="noreferrer"
                          className="tx-proof-link"
                        >
                          <span>{shortAddress(snapshot.greenImpactTreasury)}</span>
                          <ExternalLink size={11} />
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <EcoPassportSection
                variant="compact"
                connectedAddress={externalAddress}
                sessionAddress={account.address}
              />

              {externalAddress && (
                <button
                  type="button"
                  className="btn btn-khaki"
                  style={{ width: "100%", marginTop: 10 }}
                  disabled={sweeping}
                  onClick={() => void handleSweepToConnectedWallet()}
                >
                  <Wallet size={14} color="#d9f99d" />
                  <span>
                    {sweeping
                      ? "Aktarılıyor..."
                      : `Kazancı Bağlı Cüzdanına (${shortAddress(externalAddress)}) Aktar`}
                  </span>
                </button>
              )}

              <button
                type="button"
                className="btn btn-cream"
                style={{ width: "100%", marginTop: 10 }}
                onClick={onGoHome}
              >
                <Home size={14} />
                <span>Ana Sayfaya Dön</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* STATE 5: LIVE 3D FIRST-PERSON GAMEPLAY HUD */}
      {canPlayNow && (
        <div className="fps-hud">
          <header className="fps-top-bar">
            <div className="fps-island-meter">
              <div className="fps-meter-row">
                <span className="fps-meter-pct tabular-num">%{cleanPct}</span>
                <span className="fps-meter-rem tabular-num" style={{ color: "#d4dbc6", fontSize: 11.5 }}>
                  {remainingUnits.toLocaleString("tr-TR")} kaldı
                </span>
              </div>
              <div className="fps-meter-track">
                <div className="fps-meter-fill" style={{ width: `${Math.max(2, cleanPct)}%` }} />
              </div>
            </div>

            <div className="fps-right-cluster">
              {comboMultiplier > 1 && (
                <div className="combo-pill tabular-num" aria-label="Aktif kombo çarpanı">
                  x{comboMultiplier.toFixed(1)} KOMBO
                </div>
              )}
              {isRushActive && (
                <div className="rush-hud-pill tabular-num" role="status">
                  RUSH · {rushSecondsLeft}s · 2X
                </div>
              )}
              <div className="fps-wallet-chip">
                <Coins size={14} strokeWidth={1.8} color="#F5F5DC" />
                <span className="fps-credit-val tabular-num">{credits.toLocaleString("tr-TR")}</span>
                <span className="fps-mon-val tabular-num">
                  {myTotalUnits.toLocaleString("tr-TR")}
                  {lastSpeedMs ? ` · ${lastSpeedMs}ms` : ""}
                </span>
              </div>
              <button
                type="button"
                className="fps-icon-btn"
                aria-label={effectiveFullscreen ? "Tam ekrandan çık" : "Tam ekran"}
                title={effectiveFullscreen ? "Tam ekrandan çık" : "Tam ekran"}
                onClick={() => void handleToggleFullscreen()}
              >
                {effectiveFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
              </button>
              <button
                type="button"
                className="fps-icon-btn fps-wallet-btn-hideable"
                aria-label="Cüzdan"
                title={externalAddress ? shortAddress(externalAddress) : "Cüzdan Bağla"}
                onClick={openModal}
              >
                <Wallet size={15} color={externalAddress ? "#d9f99d" : "#f4f1ea"} />
              </button>
              <button
                type="button"
                className="fps-icon-btn"
                aria-label={muted ? "Sesi aç" : "Sesi kapat"}
                onClick={() => setMuted(soundEngine.toggleMute())}
              >
                {muted ? <VolumeX size={16} strokeWidth={1.8} /> : <Volume2 size={16} strokeWidth={1.8} />}
              </button>
            </div>
          </header>

          {/* Top-Center Non-Obstructive Gameplay Notice & Popup Stack (just below navbar/top bar) */}
          <div className="fps-top-notice-stack" aria-live="polite">
            {preparingSession && (
              <div className="fps-status-line" role="status">
                Oturum hazırlanıyor... İlk temizliğin zincire kaydediliyor
              </div>
            )}
            {!sseConnected && joinedRoom && !isSoloMode && (
              <div className="fps-reconnect-pill" role="status">
                Bağlantı yenileniyor — skorun korunuyor
              </div>
            )}
            {!pointerLocked && (
              <div className="fps-lock-tip-desktop">
                Sahaya tıkla · Sol Tık Vakum · V Sürekli ({autoVacuumUi ? "Açık" : "Kapalı"})
              </div>
            )}
            {statusMsg && <div className="fps-status-line">{statusMsg}</div>}
            {popups.slice(-2).map((p) => (
              <div key={p.id} className="fps-top-popup" style={{ borderColor: p.color, color: "#f9faf5" }}>
                {p.text}
              </div>
            ))}
          </div>

          {iosSwipeGuide && (
            <div className="ios-swipe-fs-sheet" role="status">
              <div className="ios-swipe-title">Safari çubuğunu gizlemek için parmağınla YUKARI kaydır ↑</div>
              <div className="ios-swipe-sub">
                Veya adres çubuğundaki sol simgeden &quot;Araç Çubuğunu Gizle&quot;ye dokun
              </div>
              <button
                type="button"
                className="btn btn-cream btn-xs"
                onClick={() => setIosSwipeGuide(false)}
              >
                Tamam · Odak Modu
              </button>
            </div>
          )}

          {/* Clean Center FPS Suction Reticle Only (zero text blocking view) */}
          <div className="fps-reticle-wrap">
            <div className={`fps-reticle ${overdriveActive || autoVacuumUi ? "sucking" : ""}`}>
              <div className="fps-reticle-dot" />
            </div>
          </div>

          <footer className="fps-bottom-area">
            {claimableRound !== null && Number(claimableMon) > 0 && (
              <div className="claim-strip">
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                  <Award size={16} color="#d9f99d" />
                  <span>
                    Tur #{claimableRound} ödülün: <strong className="tabular-num">{claimableMon} MON</strong>
                  </span>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-cream btn-xs"
                    disabled={claiming}
                    onClick={() => void handleClaimReward(0)}
                  >
                    {claiming ? "Aktarılıyor..." : "Ödülü Çek"}
                  </button>
                  {externalAddress && (
                    <button
                      type="button"
                      className="btn btn-khaki btn-xs"
                      disabled={sweeping}
                      onClick={() => void handleSweepToConnectedWallet()}
                    >
                      Cüzdana At
                    </button>
                  )}
                </div>
              </div>
            )}

            {trophy && (
              <div
                className="plate"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "6px 10px",
                  pointerEvents: "auto",
                  maxWidth: 460,
                  width: "100%",
                }}
              >
                <img
                  src={trophy.image}
                  alt={trophy.name}
                  style={{ width: 42, height: 48, borderRadius: 2, border: "1px solid #363c42" }}
                />
                <div style={{ flex: 1, fontSize: 12 }}>
                  <div style={{ fontWeight: 600 }}>{trophy.name}</div>
                  <div style={{ color: "#a8a399" }}>On-chain ada hatıra haritası basıldı</div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setTrophy(null)}
                >
                  Kapat
                </button>
              </div>
            )}

            <div className="fps-hotbar-row">
              <div className="fps-hotbar" role="group" aria-label="Süpürge geliştirmeleri">
                {UPGRADE_ITEMS.map((item) => {
                  const curLvl = upgradeLevels[item.key];
                  const cost = getUpgradeCost(item.key, curLvl);
                  const affordable = cost !== null && credits >= cost;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={`equip-slot ${affordable ? "ready" : ""}`}
                      disabled={!affordable}
                      onClick={() => handleBuyUpgrade(item.key)}
                    >
                      <div className="equip-head">
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          {renderUpgradeIcon(item.key)}
                          <span>{item.label}</span>
                        </span>
                        <span className="equip-key">{item.hotkey}</span>
                      </div>
                      <div className="equip-pips">
                        {Array.from({ length: MAX_UPGRADE_LEVEL }).map((_, idx) => (
                          <span key={idx} className={`equip-pip ${idx < curLvl ? "on" : ""}`} />
                        ))}
                      </div>
                      <div className="equip-foot">
                        <span className="tabular-num">{renderUpgradeMetric(item.key)}</span>
                        <span className="equip-cost tabular-num">{cost !== null ? cost : "Maks"}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Mobile quick vacuum toggle right beside hotbar */}
              <button
                type="button"
                className={`fps-mobile-vac-btn ${mobileAutoVac ? "on" : ""}`}
                onClick={() => setMobileAutoVac((v) => !v)}
              >
                <span>VAKUM</span>
                <strong>{mobileAutoVac ? "AÇIK" : "KAPALI"}</strong>
              </button>
            </div>
          </footer>
        </div>
      )}
      <HowToPlayModal hidden={canPlayNow && pointerLocked} />
    </div>
  );
}
