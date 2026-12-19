export type RoomPhase = "LOBBY" | "COUNTDOWN" | "PLAYING" | "PODIUM";

export interface LobbyPlayer {
  id: string;
  name: string;
  color: string;
  avatarId: number;
  externalWallet?: string;
  joinedAt: number;
  isBot?: boolean;
}

export interface PodiumEntry {
  rank: number;
  id: string;
  name: string;
  color: string;
  units: number;
  chunks: number;
  isBot?: boolean;
}

export interface LiveScoreRecord {
  id: string;
  name?: string;
  color?: string;
  units: number;
  chunks?: number;
}

export interface RoundSettlementProof {
  roundId: number;
  txHash: string;
  mvp: string;
  poolMon: string;
  natureShareMon: string;
  winnerShareMon: string;
  platformShareMon?: string;
  rolloverMon?: string;
  topSponsorName?: string;
  greenImpactTreasury: string;
  timestamp: number;
}

export interface RoomPublicState {
  pin: string;
  phase: RoomPhase;
  roundDurationSec: number;
  countdownEndMs: number;
  matchEndMs: number;
  serverNowMs: number;
  locked: boolean;
  playerCount: number;
  players: LobbyPlayer[];
  podium: PodiumEntry[];
  lastSettlement: RoundSettlementProof | null;
}

const DEMO_BOT_NAMES = [
  "TurboMartı",
  "KaptanKıyı",
  "MaviDalga",
  "GüneşAvcı",
  "AltınKum",
  "SüperVakum",
  "MercanBot",
  "EkoPoyraz",
  "YıldızKoy",
  "FırtınaEmici",
  "SahilAslanı",
  "SafirTekne",
] as const;

const BOT_COLORS = [
  "#eab308",
  "#16a34a",
  "#38bdf8",
  "#f97316",
  "#22d3ee",
  "#a3e635",
  "#fb7185",
  "#f4f1ea",
] as const;

export function normalizeRoomPin(raw: string): string {
  return String(raw || "").replace(/\D/g, "").slice(0, 6);
}

export function generateRoomPin(): string {
  return String(Math.floor(100_000 + Math.random() * 900_000));
}

export class RoomManager {
  public pin: string;
  public phase: RoomPhase = "LOBBY";
  public roundDurationSec = 180;
  public countdownEndMs = 0;
  public matchEndMs = 0;
  public locked = false;
  public players = new Map<string, LobbyPlayer>();
  public podium: PodiumEntry[] = [];
  public lastSettlement: RoundSettlementProof | null = null;

  constructor(initialPin?: string) {
    this.pin = initialPin ? normalizeRoomPin(initialPin) || generateRoomPin() : generateRoomPin();
  }

  createRoom(durationSec?: number, customPin?: string): RoomPublicState {
    if (durationSec && [120, 180, 240, 300].includes(durationSec)) {
      this.roundDurationSec = durationSec;
    }
    this.pin = customPin ? normalizeRoomPin(customPin) || generateRoomPin() : generateRoomPin();
    this.phase = "LOBBY";
    this.countdownEndMs = 0;
    this.matchEndMs = 0;
    this.locked = false;
    this.players.clear();
    this.podium = [];
    this.lastSettlement = null;
    return this.getPublicState();
  }

  joinRoom(
    rawPin: string,
    player: Omit<LobbyPlayer, "joinedAt">,
    nowMs = Date.now()
  ): { ok: true; room: RoomPublicState } | { ok: false; error: string } {
    const cleanPin = normalizeRoomPin(rawPin);
    if (cleanPin !== this.pin) {
      return { ok: false, error: "Oda PIN kodu geçersiz veya süresi dolmuş" };
    }
    const existing = this.players.get(player.id);
    if (this.locked && !existing) {
      return { ok: false, error: "Bu oda yönetici tarafından kilitlendi" };
    }
    if (this.phase === "PODIUM") {
      return { ok: false, error: "Bu maç tamamlandı — yöneticinin yeni lobiyi açmasını bekleyin" };
    }

    const entry: LobbyPlayer = {
      id: player.id,
      name: (player.name || "Operatör").trim().slice(0, 18) || "Operatör",
      color: player.color || "#eab308",
      avatarId: Math.max(0, Math.min(7, Math.floor(player.avatarId || 0))),
      externalWallet: player.externalWallet,
      joinedAt: existing?.joinedAt ?? nowMs,
      isBot: player.isBot,
    };
    this.players.set(player.id, entry);
    return { ok: true, room: this.getPublicState(nowMs) };
  }

  kickPlayer(playerId: string): RoomPublicState {
    this.players.delete(playerId);
    return this.getPublicState();
  }

  setSettings(opts: { locked?: boolean; roundDurationSec?: number }): RoomPublicState {
    if (typeof opts.locked === "boolean") {
      this.locked = opts.locked;
    }
    if (typeof opts.roundDurationSec === "number" && [120, 180, 240, 300].includes(opts.roundDurationSec)) {
      this.roundDurationSec = opts.roundDurationSec;
    }
    return this.getPublicState();
  }

  addDemoBots(count = 8, nowMs = Date.now()): LobbyPlayer[] {
    const added: LobbyPlayer[] = [];
    const safeCount = Math.max(1, Math.min(12, Math.floor(count)));
    for (let i = 0; i < safeCount; i++) {
      const botId = `bot-lobby-${i + 1}`;
      if (this.players.has(botId)) continue;
      const bot: LobbyPlayer = {
        id: botId,
        name: DEMO_BOT_NAMES[i % DEMO_BOT_NAMES.length],
        color: BOT_COLORS[i % BOT_COLORS.length],
        avatarId: i % 8,
        joinedAt: nowMs + i,
        isBot: true,
      };
      this.players.set(botId, bot);
      added.push(bot);
    }
    return added;
  }

  startCountdown(nowMs = Date.now()): RoomPublicState {
    if (this.phase !== "LOBBY") {
      return this.getPublicState(nowMs);
    }
    this.phase = "COUNTDOWN";
    this.countdownEndMs = nowMs + 3_000;
    this.matchEndMs = 0;
    this.podium = [];
    this.lastSettlement = null;
    return this.getPublicState(nowMs);
  }

  tick(nowMs: number, liveScores: LiveScoreRecord[]): boolean {
    if (this.phase === "COUNTDOWN" && nowMs >= this.countdownEndMs) {
      this.phase = "PLAYING";
      this.matchEndMs = nowMs + this.roundDurationSec * 1000;
      return true;
    }
    if (this.phase === "PLAYING" && this.matchEndMs > 0 && nowMs >= this.matchEndMs) {
      this.finishMatch(liveScores, nowMs);
      return true;
    }
    return false;
  }

  finishMatch(liveScores: LiveScoreRecord[], nowMs = Date.now()): RoomPublicState {
    const scoreById = new Map<string, LiveScoreRecord>();
    for (const s of liveScores) {
      scoreById.set(s.id.toLowerCase(), s);
    }

    const merged = new Map<string, PodiumEntry>();
    for (const p of this.players.values()) {
      const sc = scoreById.get(p.id.toLowerCase());
      merged.set(p.id.toLowerCase(), {
        rank: 0,
        id: p.id,
        name: p.name,
        color: p.color,
        units: sc?.units ?? 0,
        chunks: sc?.chunks ?? 0,
        isBot: p.isBot,
      });
    }
    for (const s of liveScores) {
      const key = s.id.toLowerCase();
      if (!merged.has(key)) {
        merged.set(key, {
          rank: 0,
          id: s.id,
          name: s.name || `Operatör ${s.id.slice(2, 6)}`,
          color: s.color || "#eab308",
          units: s.units,
          chunks: s.chunks ?? 0,
        });
      }
    }

    this.podium = Array.from(merged.values())
      .sort((a, b) => b.units - a.units || b.chunks - a.chunks)
      .map((entry, idx) => ({ ...entry, rank: idx + 1 }))
      .slice(0, 12);

    this.phase = "PODIUM";
    this.matchEndMs = nowMs;
    return this.getPublicState(nowMs);
  }

  setLastSettlement(settlement: RoundSettlementProof | null): void {
    this.lastSettlement = settlement;
  }

  resetToLobby(opts?: { keepPlayers?: boolean; newPin?: boolean }): RoomPublicState {
    if (opts?.newPin !== false) {
      this.pin = generateRoomPin();
    }
    if (!opts?.keepPlayers) {
      this.players.clear();
    }
    this.phase = "LOBBY";
    this.countdownEndMs = 0;
    this.matchEndMs = 0;
    this.locked = false;
    this.podium = [];
    this.lastSettlement = null;
    return this.getPublicState();
  }

  getPublicState(nowMs = Date.now()): RoomPublicState {
    const list = Array.from(this.players.values()).sort((a, b) => a.joinedAt - b.joinedAt);
    return {
      pin: this.pin,
      phase: this.phase,
      roundDurationSec: this.roundDurationSec,
      countdownEndMs: this.countdownEndMs,
      matchEndMs: this.matchEndMs,
      serverNowMs: nowMs,
      locked: this.locked,
      playerCount: list.length,
      players: list,
      podium: this.podium,
      lastSettlement: this.lastSettlement,
    };
  }
}
