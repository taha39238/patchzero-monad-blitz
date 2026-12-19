import {
  Award,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Coins,
  Copy,
  ExternalLink,
  Home,
  Info,
  Lock,
  Maximize2,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sprout,
  TreePine,
  Trophy,
  Unlock,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { soundEngine } from "./audio/soundEngine";
import {
  APP_BRAND_NAME,
  NATURE_FUND_FULL_LABEL,
  NATURE_FUND_NAME,
  NATURE_FUND_TOOLTIP,
  estimateSaplings,
} from "./config/brand";
import {
  MONAD_EXPLORER_URL,
  fetchArenaSnapshot,
  fetchProofMetrics,
  fetchRoomState,
  fetchTrophyMetadata,
  hostRoomAction,
  subscribeArenaEvents,
  type AppInfo,
  type ArenaSnapshot,
  type CleanBrushStamp,
  type ProofMetricsSummary,
  type RoomState,
  type TelemetryRunner,
  type TrophyMetadata,
} from "./oceanClient";
import { HowToPlayModal } from "./components/HowToPlayModal";
import { MonadProofDrawer } from "./components/MonadProofDrawer";
import { shortAddress } from "./wallet/walletManager";
import { IslandScene, type StageCameraMode } from "./world3d/IslandScene";

interface StageViewProps {
  appInfo: AppInfo;
  onSwitchToPlay: () => void;
  onGoHome: () => void;
}

function formatPinSpaced(pin: string): string {
  if (pin.length !== 6) return pin;
  return `${pin.slice(0, 3)} ${pin.slice(3)}`;
}

function formatMmSs(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function StageView({ appInfo, onSwitchToPlay, onGoHome }: StageViewProps) {
  const [snapshot, setSnapshot] = useState<ArenaSnapshot | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [runnerIds, setRunnerIds] = useState<string[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hostBusy, setHostBusy] = useState<string | null>(null);
  const [burstBusy, setBurstBusy] = useState<boolean>(false);
  const [burstNotice, setBurstNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mintedTrophy, setMintedTrophy] = useState<TrophyMetadata | null>(null);
  const [pinCopied, setPinCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [liveInfo, setLiveInfo] = useState<AppInfo>(appInfo);
  const [qrMode, setQrMode] = useState<"auto" | "tunnel" | "lan">("auto");
  const [stageCamMode, setStageCamMode] = useState<StageCameraMode>("overview");
  const [spectateId, setSpectateId] = useState<string | null>(null);
  const [autoCycleCam, setAutoCycleCam] = useState(false);
  const [hostBalanceMon, setHostBalanceMon] = useState<string | null>(null);
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [stampResetVersion, setStampResetVersion] = useState(0);
  const [liveFieldPct, setLiveFieldPct] = useState(0);
  const [podiumTipOpen, setPodiumTipOpen] = useState(false);
  const [lastFinalizeTx, setLastFinalizeTx] = useState<string | null>(null);
  const [proofOpen, setProofOpen] = useState(false);
  const [proofMetrics, setProofMetrics] = useState<ProofMetricsSummary | null>(null);

  const telemetryMapRef = useRef<Map<string, TelemetryRunner>>(new Map());
  const cleanStampsRef = useRef<CleanBrushStamp[]>([]);
  const serverOffsetRef = useRef<number>(0);
  const lastTokenRef = useRef<number>(0);
  const prevPlayerCountRef = useRef<number>(0);
  const prevCountdownTickRef = useRef<number>(-1);
  const prevPhaseRef = useRef<string>("LOBBY");
  const rushAlarmPlayedRef = useRef<number>(0);

  const handleStageFieldProgress = useCallback((cleaned: number, total: number) => {
    setLiveFieldPct(Math.round((cleaned / Math.max(1, total)) * 100));
  }, []);

  useEffect(() => {
    setLiveInfo(appInfo);
  }, [appInfo]);

  const refreshHostBalance = useCallback(async () => {
    if (!appInfo.isHostAllowed) return;
    try {
      const res = await fetch("/api/host-balance");
      if (!res.ok) return;
      const data = (await res.json()) as { balanceMon?: string };
      if (data.balanceMon) setHostBalanceMon(data.balanceMon);
    } catch {
      /* ignore balance fetch failure */
    }
  }, [appInfo.isHostAllowed]);

  useEffect(() => {
    void refreshHostBalance();
  }, [refreshHostBalance]);

  const triggerHostFaucet = async () => {
    if (faucetBusy || !appInfo.isHostAllowed) return;
    setFaucetBusy(true);
    try {
      const res = await fetch("/api/host-faucet", { method: "POST" });
      const data = (await res.json()) as { ok?: boolean; message?: string; balanceMon?: string };
      if (data.balanceMon) setHostBalanceMon(data.balanceMon);
      setBurstNotice(data.message || "Musluk isteği tamamlandı");
    } catch (err) {
      setBurstNotice(err instanceof Error ? err.message : "Musluk hatası");
    } finally {
      setFaucetBusy(false);
    }
  };

  useEffect(() => {
    if (runnerIds.length === 0) return;
    if (!spectateId || !runnerIds.includes(spectateId)) {
      setSpectateId(runnerIds[0]);
    }
  }, [runnerIds, spectateId]);

  useEffect(() => {
    if (!autoCycleCam || runnerIds.length <= 1 || stageCamMode === "overview") return;
    const id = window.setInterval(() => {
      setSpectateId((prev) => {
        if (!prev || runnerIds.length === 0) return runnerIds[0] ?? null;
        const idx = runnerIds.indexOf(prev);
        return runnerIds[(idx + 1) % runnerIds.length];
      });
    }, 10_000);
    return () => window.clearInterval(id);
  }, [autoCycleCam, runnerIds, stageCamMode]);

  const usingTunnel =
    (qrMode === "tunnel" && Boolean(liveInfo.tunnelUrl)) ||
    (qrMode === "auto" && Boolean(liveInfo.tunnelUrl));

  const publicBaseUrl = useMemo(() => {
    if (qrMode === "lan" && liveInfo.lanUrl) return liveInfo.lanUrl;
    if (liveInfo.tunnelUrl) return liveInfo.tunnelUrl;
    if (window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
      return window.location.origin;
    }
    return liveInfo.lanUrl || window.location.origin;
  }, [liveInfo, qrMode]);

  const pin = room?.pin ?? "000000";
  const joinQrUrl = `${publicBaseUrl}/join?pin=${pin}`;

  useEffect(() => {
    if (!qrModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQrModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [qrModalOpen]);

  const applySnapshot = useCallback(
    (next: ArenaSnapshot) => {
      setSnapshot(next);
      setErrorMsg(null);
      if (next.lastTokenId > lastTokenRef.current && appInfo.contractAddress) {
        lastTokenRef.current = next.lastTokenId;
        void fetchTrophyMetadata(appInfo.contractAddress, next.lastTokenId).then((meta) => {
          if (meta) setMintedTrophy(meta);
        });
      }
    },
    [appInfo.contractAddress]
  );

  const applyRoom = useCallback((nextRoom: RoomState) => {
    const localNow = Date.now();
    if (nextRoom.serverNowMs) {
      serverOffsetRef.current = nextRoom.serverNowMs - localNow;
    }
    setNowMs(localNow);
    setRoom(nextRoom);
    if (nextRoom.phase !== "LOBBY" && nextRoom.phase !== "PLAYING") {
      setQrModalOpen(false);
    }
    if (nextRoom.playerCount > prevPlayerCountRef.current && prevPlayerCountRef.current >= 0) {
      soundEngine.playLobbyJoin();
    }
    prevPlayerCountRef.current = nextRoom.playerCount;

    if (nextRoom.phase !== prevPhaseRef.current) {
      if (nextRoom.phase === "PLAYING") {
        soundEngine.playCountdownTick(true);
      } else if (nextRoom.phase === "PODIUM") {
        soundEngine.playPodiumFanfare();
      }
      prevPhaseRef.current = nextRoom.phase;
    }
  }, []);

  useEffect(() => {
    void fetchArenaSnapshot()
      .then(applySnapshot)
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : String(err)));
    void fetchRoomState()
      .then(applyRoom)
      .catch(() => {});
    void fetchProofMetrics()
      .then(setProofMetrics)
      .catch(() => {});

    const unsub = subscribeArenaEvents(
      applySnapshot,
      (runners) => {
        const nowPerf = performance.now();
        const nextMap = new Map<string, TelemetryRunner>();
        const ids: string[] = [];
        for (const r of runners) {
          nextMap.set(r.id, { ...r, updatedAt: nowPerf });
          ids.push(r.id);
        }
        telemetryMapRef.current = nextMap;
        ids.sort();
        setRunnerIds((prev) =>
          prev.length === ids.length && prev.every((id, i) => id === ids[i]) ? prev : ids
        );
      },
      applyRoom,
      (stamps, full) => {
        if (full) {
          cleanStampsRef.current = [...stamps];
        } else {
          cleanStampsRef.current.push(...stamps);
          if (cleanStampsRef.current.length > 6000) {
            cleanStampsRef.current = cleanStampsRef.current.slice(-5000);
          }
        }
      },
      () => {
        cleanStampsRef.current = [];
        setLiveFieldPct(0);
        setStampResetVersion((v) => v + 1);
      },
      setProofMetrics,
      setLiveInfo
    );

    return () => unsub();
  }, [applySnapshot, applyRoom]);

  // Crisp 50ms synced clock for exact 3-2-1 countdown & match timer
  useEffect(() => {
    const phase = room?.phase;
    if (phase !== "COUNTDOWN" && phase !== "PLAYING") return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      const synced = t + serverOffsetRef.current;
      if (phase === "COUNTDOWN" && room?.countdownEndMs) {
        const sec = Math.min(3, Math.max(0, Math.ceil((room.countdownEndMs - synced) / 1000)));
        if (sec !== prevCountdownTickRef.current && sec >= 1 && sec <= 3) {
          prevCountdownTickRef.current = sec;
          soundEngine.playCountdownTick(false);
        }
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [room?.phase, room?.countdownEndMs]);

  const triggerRoomOp = async (
    op: "create" | "kick" | "settings" | "add-bots" | "start" | "finish" | "reset",
    body: Record<string, unknown> = {}
  ) => {
    soundEngine.unlock();
    setHostBusy(op);
    setErrorMsg(null);
    try {
      const nextRoom = await hostRoomAction(op, body);
      applyRoom(nextRoom);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setHostBusy(null);
    }
  };

  const triggerSwarmBurst = async () => {
    if (burstBusy || !appInfo.isHostAllowed) return;
    setBurstBusy(true);
    setBurstNotice("12 bağımsız EOA aynı blokta paralel gönderiliyor...");
    try {
      const res = await fetch("/api/swarm-burst", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count: 12 }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        confirmed?: number;
        attempted?: number;
        elapsedMs?: number;
        blockNumbers?: number[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Paralel swarm testi başarısız");
      }
      const blks = data.blockNumbers?.length ? `Blok #${data.blockNumbers.join(", #")}` : "";
      setBurstNotice(
        `${data.confirmed ?? 0}/${data.attempted ?? 12} farklı cüzdan onaylandı · ${data.elapsedMs ?? 0} ms · %0 Revert ${blks}`
      );
      const next = await fetchArenaSnapshot();
      applySnapshot(next);
    } catch (err) {
      setBurstNotice(err instanceof Error ? err.message : "Test hatası");
    } finally {
      setBurstBusy(false);
    }
  };

  const triggerFinalize = async () => {
    setHostBusy("finalize");
    try {
      const res = await fetch("/api/host-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "finalize" }),
      });
      const body = (await res.json()) as { ok?: boolean; txHash?: string; error?: string };
      if (!res.ok || !body.ok) throw new Error(body.error || "Tur bitirilemedi");
      if (body.txHash) {
        setLastFinalizeTx(body.txHash);
        setBurstNotice(`Ödül & Doğa Fonu payı dağıtıldı · ${shortAddress(body.txHash)}`);
      }
      const [next, nextRoom] = await Promise.all([fetchArenaSnapshot(), fetchRoomState()]);
      applySnapshot(next);
      applyRoom(nextRoom);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setHostBusy(null);
    }
  };

  const stepSpectate = (dir: -1 | 1) => {
    if (runnerIds.length === 0) return;
    const curIdx = spectateId ? runnerIds.indexOf(spectateId) : 0;
    const nextIdx = (Math.max(0, curIdx) + dir + runnerIds.length) % runnerIds.length;
    setSpectateId(runnerIds[nextIdx]);
    if (stageCamMode === "overview") setStageCamMode("follow");
  };

  const activeSpectateRunner = spectateId ? telemetryMapRef.current.get(spectateId) : undefined;
  const phase = room?.phase ?? "LOBBY";
  const blocksLeft = snapshot ? Math.max(0, snapshot.endBlock - snapshot.currentBlock) : 450;

  // Merge live phone telemetry units with settled on-chain captains for zero-lag leaderboard updates
  const leaderMap = new Map<string, { address: string; name: string; units: number }>();
  for (const c of snapshot?.captains ?? []) {
    leaderMap.set(c.address.toLowerCase(), { address: c.address, name: c.name, units: c.units });
  }
  for (const r of telemetryMapRef.current.values()) {
    const k = r.id.toLowerCase();
    const prev = leaderMap.get(k);
    const bestUnits = Math.max(prev?.units ?? 0, Math.round(r.units || 0));
    if (bestUnits > 0 || prev) {
      leaderMap.set(k, {
        address: r.id,
        name: r.name || prev?.name || "Operatör",
        units: bestUnits,
      });
    }
  }
  const captains = Array.from(leaderMap.values()).sort((a, b) => b.units - a.units);
  const displayCleanPct = Math.min(100, Math.max(snapshot?.cleanPercent ?? 0, liveFieldPct));

  const recentEvents = snapshot?.recentEvents ?? [];
  const natureFundMon = snapshot?.natureFundMon ?? "0.0000";
  const saplingsCount = estimateSaplings(natureFundMon);
  const syncedNow = nowMs + serverOffsetRef.current;
  const countdownDigit = room?.countdownEndMs
    ? Math.min(3, Math.max(1, Math.ceil((room.countdownEndMs - syncedNow) / 1000)))
    : 3;
  const matchRemainingMs = room?.matchEndMs ? Math.max(0, room.matchEndMs - syncedNow) : 0;
  const isRushActive = phase === "PLAYING" && matchRemainingMs > 0 && matchRemainingMs <= 30_000;
  const hasDemoBots = Boolean(room?.players.some((p) => p.isBot));

  useEffect(() => {
    if (!isRushActive) return;
    const roundKey = snapshot?.roundId ?? 1;
    if (rushAlarmPlayedRef.current === roundKey) return;
    rushAlarmPlayedRef.current = roundKey;
    soundEngine.playRushAlarm();
  }, [isRushActive, snapshot?.roundId]);

  return (
    <div className="stage-3d-shell" onClick={() => soundEngine.unlock()}>
      <div className="stage-canvas-layer">
        <IslandScene
          mode="stage"
          snapshot={snapshot}
          runnerIds={runnerIds}
          telemetryMapRef={telemetryMapRef}
          stageCamMode={phase === "PLAYING" ? stageCamMode : "overview"}
          spectateTargetId={spectateId}
          rushActive={isRushActive}
          remoteStampsRef={cleanStampsRef}
          remoteStampResetVersion={stampResetVersion}
          onFieldProgress={handleStageFieldProgress}
        />
      </div>

      {/* PHASE 1: KAHOOT PROJECTOR WAITING LOBBY */}
      {phase === "LOBBY" && (
        <div className="kahoot-lobby-overlay">
          {/* Top Join Bar: URL + Huge PIN + Dual QR */}
          <div className="kahoot-join-banner">
            <div className="kahoot-url-col">
              <div className="kahoot-step-label" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span>TELEFONDAN VEYA TARAYICIDAN KATIL</span>
                <span style={{ color: usingTunnel ? "#4ade80" : "#eab308" }}>
                  · {usingTunnel ? "HTTPS Tünel (Her Ağdan)" : "Yerel Wi-Fi (Aynı Ağ)"}
                </span>
                {liveInfo.tunnelUrl && liveInfo.lanUrl && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    style={{ padding: "2px 7px", fontSize: 10.5 }}
                    onClick={() => setQrMode((m) => (m === "lan" ? "tunnel" : "lan"))}
                  >
                    {usingTunnel ? "Yerel Wi-Fi Göster" : "HTTPS Tünel Göster"}
                  </button>
                )}
              </div>
              <div className="kahoot-join-url">{publicBaseUrl.replace(/^https?:\/\//, "")}/join</div>
              <div className="kahoot-pin-row">
                <span className="kahoot-pin-lbl">OYUN PIN:</span>
                <button
                  type="button"
                  className="kahoot-pin-badge tabular-num"
                  title="PIN Kopyala"
                  onClick={() => {
                    void navigator.clipboard?.writeText(pin);
                    setPinCopied(true);
                    window.setTimeout(() => setPinCopied(false), 1500);
                  }}
                >
                  <span>{formatPinSpaced(pin)}</span>
                  {pinCopied ? <Check size={16} color="#4ade80" /> : <Copy size={15} color="#a8a399" />}
                </button>
              </div>
            </div>

            <div className="kahoot-qr-pair">
              <div
                className="kahoot-qr-tile primary"
                role="button"
                tabIndex={0}
                style={{ cursor: "pointer" }}
                onClick={() => setQrModalOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setQrModalOpen(true);
                }}
              >
                <div className="qr-frame">
                  <QRCodeSVG value={joinQrUrl} size={116} bgColor="#ffffff" fgColor="#141618" />
                </div>
                <div className="kahoot-qr-meta">
                  <div className="qr-caption">OYUNA KATIL</div>
                  <div className="qr-sub">Kamerayı okut</div>
                  <button
                    type="button"
                    className="btn btn-accent btn-xs qr-expand-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setQrModalOpen(true);
                    }}
                  >
                    <Maximize2 size={12} />
                    <span>QR Büyüt</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Center Player Pills Grid (leaves open 3D world breathing room around & behind) */}
          <div className="kahoot-roster-zone">
            {room && room.players.length > 0 ? (
              <div className="kahoot-player-grid">
                {room.players.map((p) => (
                  <div
                    key={p.id}
                    className="kahoot-player-pill"
                    style={{ borderLeftColor: p.color }}
                  >
                    <span className="pill-dot" style={{ background: p.color }} />
                    <span className="pill-name">{p.name}</span>
                    {appInfo.isHostAllowed && (
                      <button
                        type="button"
                        className="pill-kick"
                        aria-label={`${p.name} çıkar`}
                        onClick={() => void triggerRoomOp("kick", { id: p.id })}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="kahoot-empty-wait">
                <Users size={18} color="#eab308" />
                <span>Oyuncular QR okutup PIN girdiğinde isimler burada anlık belirir</span>
              </div>
            )}
          </div>

          {/* Bottom Host Control Dock */}
          <div className="kahoot-host-dock">
            <div className="kahoot-dock-left">
              <button type="button" className="btn btn-ghost btn-xs" onClick={onGoHome}>
                <Home size={13} />
                <span>Ana Sayfa</span>
              </button>
              <div className="kahoot-count-chip tabular-num">
                <Users size={14} color="#eab308" />
                <span>{room?.playerCount ?? 0} Oyuncu Lobide</span>
              </div>
              {hasDemoBots && <span className="proof-mode-pill warn">DEMO BOT AKTİF</span>}
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setProofOpen(true)}
              >
                <ShieldCheck size={13} color="#d9f99d" />
                <span>Monad Kanıtı</span>
              </button>
              <div className="duration-pills" role="group" aria-label="Maç süresi">
                {[120, 180, 240].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`dur-pill ${room?.roundDurationSec === sec ? "on" : ""}`}
                    onClick={() => void triggerRoomOp("settings", { roundDurationSec: sec })}
                  >
                    {sec / 60} dk
                  </button>
                ))}
              </div>
            </div>

            <div className="kahoot-dock-right">
              {appInfo.isHostAllowed && (
                <>
                  {hostBalanceMon !== null && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs tabular-num"
                      disabled={faucetBusy}
                      title="Günlük +1 Testnet MON iste"
                      onClick={() => void triggerHostFaucet()}
                    >
                      <Coins size={13} color="#eab308" />
                      <span>{faucetBusy ? "İsteniyor..." : `Host: ${hostBalanceMon} MON (+1)`}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => void triggerRoomOp("settings", { locked: !room?.locked })}
                  >
                    {room?.locked ? <Lock size={13} color="#eab308" /> : <Unlock size={13} />}
                    <span>{room?.locked ? "Kilitli" : "Kilitle"}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    disabled={hostBusy !== null}
                    onClick={() => void triggerRoomOp("add-bots", { count: 8 })}
                  >
                    <UserPlus size={13} />
                    <span>+8 Demo Bot</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    disabled={hostBusy !== null}
                    onClick={() => void triggerRoomOp("create", { durationSec: room?.roundDurationSec ?? 180 })}
                  >
                    <RefreshCw size={13} />
                    <span>Yeni PIN</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-cream kahoot-start-btn"
                    disabled={hostBusy !== null}
                    onClick={() => void triggerRoomOp("start")}
                  >
                    <Play size={16} />
                    <span>OYUNU BAŞLAT</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PHASE 2: SYNCHRONIZED 3-2-1 COUNTDOWN */}
      {phase === "COUNTDOWN" && (
        <div className="kahoot-countdown-screen">
          <div className="countdown-kicker">TÜM EKİPLER ADAYA İNİYOR</div>
          <div key={countdownDigit} className="countdown-number tabular-num">
            {countdownDigit}
          </div>
          <div className="countdown-sub">
            {room?.playerCount ?? 0} Operatör · 204.800 Birim 3B Atık · Monad Testnet
          </div>
        </div>
      )}

      {/* PHASE 3: LIVE 3D BROADCAST MATCH (85%+ UNOBSTRUCTED 3D) */}
      {phase === "PLAYING" && (
        <div className="stage-hud-overlay">
          <div>
            <header className="stage-broadcast-bar">
              <div className="stage-brand-block">
                <h1 className="stage-logo-title">{APP_BRAND_NAME}</h1>
                <span className="tabular-num" style={{ fontSize: 12, color: "#F5F5DC", fontWeight: 700 }}>
                  PIN {formatPinSpaced(pin)}
                </span>
                {hasDemoBots && <span className="proof-mode-pill warn">DEMO BOT AKTİF</span>}
              </div>

              <div className="stage-metrics-strip">
                <div className="metric-item">
                  <span className="metric-lbl">Kalan Süre</span>
                  <span
                    className={`metric-val tabular-num ${isRushActive ? "rush-timer-alert" : ""}`}
                    style={{ color: isRushActive ? undefined : "#F5F5DC" }}
                  >
                    {isRushActive ? "RUSH · " : ""}
                    {formatMmSs(matchRemainingMs)}
                  </span>
                </div>
                <div className="metric-item">
                  <span className="metric-lbl">Ada Temizliği</span>
                  <span className="metric-val tabular-num">
                    %{displayCleanPct} ({snapshot?.chunksCompleted ?? 0}/256)
                  </span>
                </div>
                <div className="metric-item">
                  <span className="metric-lbl">Ödül Havuzu</span>
                  <span className="metric-val tabular-num">{snapshot?.bountyMon ?? "0.100"} MON</span>
                </div>
                <div className="metric-item">
                  <span className="metric-lbl">{NATURE_FUND_NAME}</span>
                  <span className="metric-val tabular-num" style={{ color: "#ecfccb" }}>
                    {natureFundMon} MON (~{saplingsCount} Fidan)
                  </span>
                </div>
                <div className="metric-item">
                  <span className="metric-lbl">Kalan Blok</span>
                  <span className="metric-val tabular-num">{blocksLeft > 0 ? blocksLeft : "Hazır"}</span>
                </div>
                <div className="metric-item">
                  <span className="metric-lbl">Paralel Tx</span>
                  <span className="metric-val tabular-num" style={{ color: "#d9f99d" }}>
                    {snapshot?.totalTxCount ?? 0}
                  </span>
                </div>
                <div className="metric-item">
                  <span className="metric-lbl">Aktif Koşucu</span>
                  <span className="metric-val tabular-num">{runnerIds.length}</span>
                </div>
              </div>

              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setProofOpen((v) => !v)}
                >
                  <ShieldCheck size={13} color="#d9f99d" />
                  <span>Monad Kanıtı</span>
                </button>
                <button type="button" className="btn btn-cream btn-xs" onClick={onSwitchToPlay}>
                  <Smartphone size={13} />
                  <span>FPS Katıl</span>
                </button>
                <button
                  type="button"
                  className="btn btn-khaki btn-xs"
                  onClick={() => setDrawerOpen((v) => !v)}
                >
                  <SlidersHorizontal size={13} />
                  <span>Yönetici</span>
                </button>
              </div>
            </header>

            {drawerOpen && (
              <div className="stage-host-drawer">
                {appInfo.isHostAllowed && (
                  <>
                    {hostBalanceMon !== null && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs tabular-num"
                        disabled={faucetBusy}
                        onClick={() => void triggerHostFaucet()}
                      >
                        <Coins size={13} color="#eab308" />
                        <span>{faucetBusy ? "Çekiliyor..." : `Host ${hostBalanceMon} MON · +1 Çek`}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-accent btn-xs"
                      disabled={burstBusy || hostBusy !== null}
                      onClick={() => void triggerSwarmBurst()}
                    >
                      <Zap size={13} />
                      <span>{burstBusy ? "Gönderiliyor..." : "12x Çok-Cüzdanlı Paralel Swarm"}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ok btn-xs"
                      disabled={hostBusy !== null}
                      onClick={() => void triggerRoomOp("finish")}
                    >
                      <Trophy size={13} />
                      <span>Maçı Bitir &amp; Podyuma Geç</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={hostBusy !== null}
                      onClick={() => void triggerFinalize()}
                    >
                      <Award size={13} />
                      <span>{hostBusy === "finalize" ? "Basılıyor..." : "Zincir Turu & SVG NFT Bas"}</span>
                    </button>
                  </>
                )}
                {appInfo.contractAddress && (
                  <a
                    href={`${MONAD_EXPLORER_URL}/address/${appInfo.contractAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-ghost btn-xs"
                    style={{ textDecoration: "none" }}
                  >
                    <span>Monadscan</span>
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
            )}

            {/* Director Camera Controls */}
            <div className="stage-director-bar">
              <span className="director-lbl">
                <Camera size={13} color="#eab308" />
                <span>Kamera</span>
              </span>
              <div className="duration-pills" role="group" aria-label="Sahne kamera modu">
                {(
                  [
                    ["overview", "Ada Genel"],
                    ["follow", "Yakın Takip"],
                    ["fps", "FPS İzle"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`dur-pill ${stageCamMode === key ? "on" : ""}`}
                    onClick={() => setStageCamMode(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {runnerIds.length > 0 && (
                <div className="director-target-group">
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    style={{ padding: "3px 6px" }}
                    aria-label="Önceki oyuncu"
                    onClick={() => stepSpectate(-1)}
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => setStageCamMode((m) => (m === "overview" ? "follow" : m))}
                  >
                    <span>{activeSpectateRunner?.name || "Operatör"}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    style={{ padding: "3px 6px" }}
                    aria-label="Sonraki oyuncu"
                    onClick={() => stepSpectate(1)}
                  >
                    <ChevronRight size={13} />
                  </button>
                  <button
                    type="button"
                    className={`dur-pill ${autoCycleCam ? "on" : ""}`}
                    style={{ border: "1px solid var(--ink-line)", borderRadius: 2 }}
                    onClick={() => setAutoCycleCam((v) => !v)}
                  >
                    Oto
                  </button>
                </div>
              )}
            </div>

            {(burstNotice || errorMsg) && (
              <div className="stage-top-notice-stack">
                {burstNotice && (
                  <div className="fps-status-line" style={{ pointerEvents: "auto" }}>
                    {burstNotice}
                    {lastFinalizeTx && (
                      <>
                        {" "}
                        <a
                          href={`${MONAD_EXPLORER_URL}/tx/${lastFinalizeTx}`}
                          target="_blank"
                          rel="noreferrer"
                          className="tx-proof-link"
                        >
                          <span>Explorer</span>
                          <ExternalLink size={11} />
                        </a>
                      </>
                    )}
                  </div>
                )}
                {errorMsg && (
                  <div className="fps-status-line" style={{ borderColor: "#fca5a5", color: "#fecaca" }}>
                    {errorMsg}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="stage-bottom-row">
            <div className="stage-feed-col">
              <div className="stage-ink-box">
                <div className="box-head">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Trophy size={13} color="#eab308" />
                    <span>Canlı İlk 5 Temizleyici</span>
                  </span>
                  <span className="tabular-num" style={{ color: "#706c64" }}>{captains.length} zincir</span>
                </div>
                {captains.length === 0 ? (
                  <div style={{ fontSize: 12, color: "#706c64" }}>
                    Operatörler temizliğe başladıkça canlı sıralama akar
                  </div>
                ) : (
                  captains.slice(0, 5).map((c, idx) => (
                    <button
                      type="button"
                      className="leader-row leader-click-row"
                      key={c.address}
                      title="Bu oyuncuyu yakın takibe al"
                      onClick={() => {
                        const match = runnerIds.find((rid) => rid.toLowerCase() === c.address.toLowerCase());
                        if (match) {
                          setSpectateId(match);
                          setStageCamMode("follow");
                        }
                      }}
                    >
                      <span>
                        <strong className="tabular-num" style={{ color: "#eab308", marginRight: 6 }}>
                          #{idx + 1}
                        </strong>
                        {c.name}
                      </span>
                      <span className="tabular-num" style={{ color: "#a8a399" }}>
                        {c.units.toLocaleString("tr-TR")} birim
                      </span>
                    </button>
                  ))
                )}
              </div>

              {recentEvents.length > 0 && (
                <div className="stage-ink-box">
                  <div className="box-head">
                    <span>Son Monad Kayıtları</span>
                  </div>
                  {recentEvents.slice(0, 3).map((ev) => (
                    <div className="feed-row" key={ev.id}>
                      <span className="tabular-num">
                        {ev.coord} · +{ev.units}
                      </span>
                      <a
                        href={`${MONAD_EXPLORER_URL}/tx/${ev.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="tx-proof-link"
                      >
                        <span>{ev.txHash.slice(0, 8)}…</span>
                        <ExternalLink size={10} />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="stage-qr-dock">
              <div
                className="qr-card"
                role="button"
                tabIndex={0}
                style={{ cursor: "pointer" }}
                onClick={() => setQrModalOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setQrModalOpen(true);
                }}
              >
                <div className="qr-frame">
                  <QRCodeSVG value={joinQrUrl} size={92} bgColor="#ffffff" fgColor="#141618" />
                </div>
                <div className="qr-caption">ADAYA İN</div>
                <div className="qr-sub">PIN {formatPinSpaced(pin)}</div>
                <button
                  type="button"
                  className="btn btn-accent btn-xs"
                  style={{ marginTop: 6, width: "100%" }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setQrModalOpen(true);
                  }}
                >
                  <Maximize2 size={11} />
                  <span>QR Büyüt</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PHASE 4: KAHOOT PODIUM & ON-CHAIN TROPHY */}
      {phase === "PODIUM" && (
        <div className="kahoot-podium-overlay">
          <div className="podium-card">
            <div className="podium-header">
              <div>
                <div className="command-kicker">MAÇ TAMAMLANDI · PODYUM</div>
                <h1 className="podium-title">Ada Kahramanları</h1>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setProofOpen(true)}
                >
                  <ShieldCheck size={13} color="#d9f99d" />
                  <span>Monad Kanıtı</span>
                </button>
                {appInfo.isHostAllowed && (
                  <button
                    type="button"
                    className="btn btn-ok btn-xs"
                    disabled={hostBusy !== null}
                    onClick={() => void triggerFinalize()}
                  >
                    <Award size={14} />
                    <span>{hostBusy === "finalize" ? "Basılıyor..." : "SVG NFT Bas & Havuzu Aç"}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="podium-pedestals">
              {[1, 0, 2].map((idx) => {
                const entry = room?.podium[idx];
                const place = idx + 1;
                return (
                  <div key={place} className={`pedestal-col place-${place}`}>
                    <div className="pedestal-name">
                      {entry ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, justifyContent: "center", flexWrap: "wrap" }}>
                          <span>{entry.name}</span>
                          {entry.isBot && <span className="bot-pill-tag">BOT</span>}
                        </span>
                      ) : (
                        "—"
                      )}
                    </div>
                    <div className="pedestal-units tabular-num">
                      {entry ? `${entry.units.toLocaleString("tr-TR")} birim` : ""}
                    </div>
                    <div
                      className="pedestal-block"
                      style={{ borderTopColor: entry?.color || "#363c42" }}
                    >
                      <span className="pedestal-rank tabular-num">#{place}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {room?.podium.some((p) => p.isBot) && (
              <div style={{ fontSize: 11.5, color: "#d4dbc6", textAlign: "center", marginTop: -2 }}>
                Not: <strong>BOT</strong> etiketli isimler demo botudur; %25 Top 3 ödülü ve SVG NFT zincirdeki gerçek cüzdanlara (
                {room.lastSettlement?.mvp ? `${room.lastSettlement.mvp.slice(0, 6)}…` : "MVP"}) aktarılır.
              </div>
            )}

            {mintedTrophy && (
              <div className="podium-trophy-row">
                <img src={mintedTrophy.image} alt={mintedTrophy.name} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, color: "#F5F5DC" }}>{mintedTrophy.name}</div>
                  <div style={{ fontSize: 12.5, color: "#d4dbc6" }}>
                    On-Chain Base64 SVG Ada Haritası NFT basıldı — 1. oyuncu ödülünü çekebilir
                  </div>
                </div>
              </div>
            )}

            <div className="donation-module">
              <div className="donation-head-row">
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Sprout size={15} color="#d9f99d" />
                  <strong style={{ fontSize: 13 }}>{NATURE_FUND_FULL_LABEL}</strong>
                </div>
                <button
                  type="button"
                  className="impact-info-btn"
                  aria-label="Doğa Fonu Açıklaması"
                  onClick={() => setPodiumTipOpen((v) => !v)}
                >
                  <Info size={13} />
                </button>
              </div>

              {podiumTipOpen && (
                <div className="donation-tooltip-box">{NATURE_FUND_TOOLTIP}</div>
              )}

              <div className="stage-proof-strip" aria-label="Zincir üzeri doğrulama adımları">
                <span className={`stage-proof-step ${(snapshot?.totalTxCount ?? 0) > 0 ? "done" : ""}`}>
                  1. Temizlik
                </span>
                <span
                  className={`stage-proof-step ${room?.lastSettlement || lastFinalizeTx ? "done" : ""}`}
                >
                  2. %65 / %25 / %10 Dağıtım
                </span>
                <span
                  className={`stage-proof-step ${
                    mintedTrophy || (snapshot?.lastTokenId ?? 0) > 0 ? "done" : ""
                  }`}
                >
                  3. SVG Kupa
                </span>
                <span className="stage-proof-step done">4. Eko-Katkı Karnesi</span>
              </div>

              <div className="split-summary-grid">
                <div className="split-pill">
                  <span>Otomatik Doğa Payı (%{snapshot?.natureFundBps ? Math.round(snapshot.natureFundBps / 100) : 65})</span>
                  <strong className="tabular-num">
                    {room?.lastSettlement
                      ? `${room.lastSettlement.natureShareMon} MON`
                      : `${natureFundMon} MON (~${saplingsCount} Fidan)`}
                  </strong>
                </div>
                <div className="split-pill">
                  <span>Top 3 Ödül (%25) · Platform (%10)</span>
                  <strong className="tabular-num">
                    {room?.lastSettlement
                      ? `${room.lastSettlement.winnerShareMon} MON · ${room.lastSettlement.platformShareMon ?? "0.0000"} MON`
                      : "Finalde Dağıtılır"}
                  </strong>
                </div>
              </div>

              <div className="tx-proof-list">
                {(room?.lastSettlement || lastFinalizeTx) && (
                  <div className="tx-proof-item">
                    <span>Ödül &amp; Doğa Fonu Dağıtım İşlemi</span>
                    <a
                      href={`${MONAD_EXPLORER_URL}/tx/${room?.lastSettlement?.txHash || lastFinalizeTx}`}
                      target="_blank"
                      rel="noreferrer"
                      className="tx-proof-link"
                    >
                      <span>{shortAddress(room?.lastSettlement?.txHash || lastFinalizeTx || "")}</span>
                      <ExternalLink size={11} />
                    </a>
                  </div>
                )}
                {(snapshot?.impactEvents ?? []).slice(0, 4).map((ev) => (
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
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <TreePine size={12} color="#d9f99d" />
                      <span>GreenImpact Treasury Cüzdanı</span>
                    </span>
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
            </div>

            <div className="podium-actions">
              <button type="button" className="btn btn-khaki" onClick={onGoHome}>
                <Home size={14} />
                <span>Ana Sayfa</span>
              </button>
              {appInfo.isHostAllowed && (
                <>
                  <button
                    type="button"
                    className="btn btn-khaki"
                    disabled={hostBusy !== null}
                    onClick={() => void triggerRoomOp("reset", { keepPlayers: true })}
                  >
                    <RefreshCw size={14} />
                    <span>Aynı Ekiple Yeni Maç</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-cream"
                    disabled={hostBusy !== null}
                    onClick={() => void triggerRoomOp("reset", { keepPlayers: false })}
                  >
                    <Play size={14} />
                    <span>Yeni QR &amp; PIN Lobi Aç</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* GIANT PROJECTOR FULLSCREEN QR MODAL */}
      {qrModalOpen && (
        <div
          className="qr-fullscreen-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Tam Ekran Katılım QR Kodu"
          onClick={() => setQrModalOpen(false)}
        >
          <div className="qr-fullscreen-top" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="command-kicker">TELEFON KAMERASIYLA OKUT</span>
              {liveInfo.tunnelUrl && liveInfo.lanUrl && (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setQrMode((m) => (m === "lan" ? "tunnel" : "lan"))}
                >
                  {usingTunnel ? "Yerel Wi-Fi Göster" : "HTTPS Tünel Göster"}
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              aria-label="QR Kapat"
              onClick={() => setQrModalOpen(false)}
            >
              <X size={15} />
              <span>Kapat (ESC)</span>
            </button>
          </div>

          <div className="qr-fullscreen-card" onClick={(e) => e.stopPropagation()}>
            <div className="qr-fullscreen-svg-wrap">
              <QRCodeSVG value={joinQrUrl} size={440} level="M" bgColor="#ffffff" fgColor="#141618" />
            </div>
            <div className="qr-fullscreen-url">{publicBaseUrl.replace(/^https?:\/\//, "")}/join</div>
            <div className="qr-fullscreen-pin tabular-num">PIN {formatPinSpaced(pin)}</div>
          </div>
        </div>
      )}

      <MonadProofDrawer
        open={proofOpen}
        onClose={() => setProofOpen(false)}
        metrics={proofMetrics}
        isDemoBotsActive={hasDemoBots}
        onRefresh={() => void fetchProofMetrics().then(setProofMetrics).catch(() => {})}
      />
      <HowToPlayModal />
    </div>
  );
}
