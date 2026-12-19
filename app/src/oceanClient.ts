import {
  createPublicClient,
  encodeFunctionData,
  fallback,
  formatEther,
  http,
  parseEther,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { monadTestnet } from "viem/chains";
import { CHUNK_COUNT, UNITS_PER_CHUNK, chunkCoordLabel } from "./world3d/continentLayout";

export const MONAD_RPC_URL = "https://rpc.ankr.com/monad_testnet";
export const MONAD_FALLBACK_RPCS = [
  "https://rpc.ankr.com/monad_testnet",
  "https://testnet-rpc.monad.xyz",
  "https://monad-testnet.drpc.org",
] as const;
export const MONAD_SYNC_TX_RPCS = [
  "https://rpc.ankr.com/monad_testnet",
  "https://testnet-rpc.monad.xyz",
] as const;
export const MONAD_EXPLORER_URL = "https://testnet.monadscan.com";
export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;

export const OCEAN_ABI = [
  {
    type: "function",
    name: "commitCleanup",
    stateMutability: "nonpayable",
    inputs: [
      { name: "chunkId", type: "uint16" },
      { name: "units", type: "uint16" },
      { name: "name", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "sponsorRound",
    stateMutability: "payable",
    inputs: [
      { name: "targetRound", type: "uint256" },
      { name: "sponsorLabel", type: "string" },
      { name: "customNatureBps", type: "uint16" },
      { name: "customTargetUnits", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "fundBounty",
    stateMutability: "payable",
    inputs: [{ name: "targetRound", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "finalizeRound",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ name: "mintedTokenId", type: "uint256" }],
  },
  {
    type: "function",
    name: "claimReward",
    stateMutability: "nonpayable",
    inputs: [{ name: "targetRound", type: "uint256" }],
    outputs: [{ name: "payout", type: "uint256" }],
  },
  {
    type: "function",
    name: "claimRewardWithDonation",
    stateMutability: "nonpayable",
    inputs: [
      { name: "targetRound", type: "uint256" },
      { name: "donateBps", type: "uint16" },
    ],
    outputs: [
      { name: "playerNetWei", type: "uint256" },
      { name: "extraDonationWei", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "donateToNatureFund",
    stateMutability: "payable",
    inputs: [{ name: "targetRound", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "claimableOf",
    stateMutability: "view",
    inputs: [
      { name: "targetRound", type: "uint256" },
      { name: "player", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "tokenURI",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "getRoundWinners",
    stateMutability: "view",
    inputs: [{ name: "targetRound", type: "uint256" }],
    outputs: [
      { name: "winners", type: "address[3]" },
      { name: "prizes", type: "uint256[3]" },
    ],
  },
  {
    type: "function",
    name: "getSponsorSnapshot",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "spSnap",
        type: "tuple",
        components: [
          { name: "platformTreasury", type: "address" },
          { name: "platformFeeBps", type: "uint16" },
          { name: "totalPlatformFeeWei", type: "uint256" },
          { name: "topSponsor", type: "address" },
          { name: "topSponsorWei", type: "uint256" },
          { name: "topSponsorName", type: "string" },
          { name: "targetUnits", type: "uint256" },
          { name: "natureFundBps", type: "uint16" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "getArenaSnapshot",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "snap",
        type: "tuple",
        components: [
          { name: "currentRound", type: "uint256" },
          { name: "startBlock", type: "uint64" },
          { name: "endBlock", type: "uint64" },
          { name: "currentBlock", type: "uint64" },
          { name: "bountyWei", type: "uint256" },
          { name: "totalClearedUnits", type: "uint256" },
          { name: "chunksCompleted", type: "uint16" },
          { name: "lastTokenId", type: "uint256" },
          { name: "chunkCleared", type: "uint16[256]" },
          { name: "chunkOwners", type: "address[256]" },
          { name: "greenImpactTreasury", type: "address" },
          { name: "natureFundBps", type: "uint16" },
          { name: "totalNatureFundWei", type: "uint256" },
          { name: "totalVoluntaryDonationsWei", type: "uint256" },
        ],
      },
    ],
  },
] as const;

export const publicClient = createPublicClient({
  chain: monadTestnet,
  transport: fallback(
    MONAD_FALLBACK_RPCS.map((url) => http(url, { retryCount: 2, timeout: 10_000 })),
    { rank: false }
  ),
});

export async function sendClientRawTxSync(
  signedTx: Hex,
  timeoutMs = 10_000,
  rpcId = 1
): Promise<{
  result?: { transactionHash: Hex; status: Hex; blockNumber?: string };
  error?: { message?: string };
}> {
  let lastOut: {
    result?: { transactionHash: Hex; status: Hex; blockNumber?: string };
    error?: { message?: string };
  } = { error: { message: "No RPC endpoints available" } };

  for (const endpoint of MONAD_SYNC_TX_RPCS) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(timeoutMs + 3_000),
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: rpcId,
          method: "eth_sendRawTransactionSync",
          params: [signedTx, timeoutMs],
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as typeof lastOut;
      lastOut = payload;
      const msg = payload.error?.message || "";
      const isTransient =
        response.status === 429 ||
        response.status >= 500 ||
        /rate|limit|timeout|screening unavailable/i.test(msg);
      if (!isTransient) {
        return payload;
      }
    } catch (err) {
      lastOut = { error: { message: err instanceof Error ? err.message : String(err) } };
    }
  }
  return lastOut;
}

export interface AppInfo {
  contractAddress: Address;
  tunnelUrl: string | null;
  lanUrl: string | null;
  isHostAllowed?: boolean;
}

export interface CaptainEntry {
  address: Address;
  name: string;
  units: number;
  chunks: number;
  commits: number;
  rank: number;
}

export interface RecentCleanupEvent {
  id: string;
  chunkId: number;
  coord: string;
  player: Address;
  name: string;
  units: number;
  completedChunk: boolean;
  txHash: Hex;
}

export interface ImpactTxEvent {
  id: string;
  kind: "auto_split" | "voluntary_donation" | "winner_claim";
  roundId: number;
  actor: string;
  amountMon: string;
  extraMon?: string;
  txHash: Hex;
  label: string;
}

export interface RoundSettlementProof {
  roundId: number;
  txHash: Hex;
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

export interface DonorEntry {
  rank: number;
  address: string;
  name: string;
  amountMon: string;
  count: number;
  lastTxHash: string;
}

export interface ArenaSnapshot {
  roundId: number;
  startBlock: number;
  endBlock: number;
  currentBlock: number;
  bountyMon: string;
  totalClearedUnits: number;
  totalIslandUnits: number;
  chunksCompleted: number;
  cleanPercent: number;
  lastTokenId: number;
  chunkCleared: number[];
  chunkOwners: Address[];
  captains: CaptainEntry[];
  topDonors?: DonorEntry[];
  recentEvents: RecentCleanupEvent[];
  totalTxCount: number;
  greenImpactTreasury?: Address;
  natureFundBps?: number;
  natureFundMon?: string;
  platformTreasury?: Address;
  platformFeeBps?: number;
  platformFeeMon?: string;
  topSponsor?: Address;
  topSponsorMon?: string;
  topSponsorName?: string;
  targetUnits?: number;
  unlockProgressPct?: number;
  voluntaryDonationsMon?: string;
  impactEvents?: ImpactTxEvent[];
  digest: string;
}

export interface ProofMetricsSummary {
  contractAddress: string;
  latency: {
    sampleCount: number;
    p50Ms: number | null;
    p95Ms: number | null;
    lastMs: number | null;
  };
  parallelism: {
    totalObservedTx: number;
    uniqueSenders: number;
    uniqueChunks: number;
    maxSameBlockTx: number;
    revertCount: number;
    revertRatePct: number | null;
    recentBlocks: {
      blockNumber: number;
      txCount: number;
      senders: number;
      chunks: number;
    }[];
  };
  gasHeadroom: {
    sampleCount: number;
    medianHeadroomPct: number | null;
    lastCommitLimit: number | null;
    lastCommitEstimate: number | null;
    note: string;
  };
  rpcEfficiency: {
    serverReaderCount: 1;
    sseClientCount: number;
    snapshotCacheHits: number;
    rpcReadCount: number;
    clientPollingEliminated: boolean;
  };
  finality: {
    latestBlock: number | null;
    safeBlock: number | null;
    finalizedBlock: number | null;
    safeLagBlocks: number | null;
    finalizedLagBlocks: number | null;
    measuredAt: number | null;
  };
  recentProofTxs: {
    kind: string;
    txHash: string;
    elapsedMs: number;
    blockNumber: number | null;
    chunkId: number | null;
    sender: string | null;
    reverted: boolean;
  }[];
}

export interface EcoPassportEvaluation {
  address: Address;
  eligible: boolean;
  tier: 0 | 1 | 2 | 3;
  tierName: string;
  nextTierHint: string;
  stats: {
    cleanedUnits: number;
    chunksCompleted: number;
    commits: number;
    donatedMon: string;
  };
  verifiedOnChainActivity: boolean;
  verificationMethod: string;
}

export interface SignedEcoPassportProof {
  evaluation: EcoPassportEvaluation;
  domain: {
    name: string;
    version: string;
    chainId: number;
    verifyingContract: Address;
  };
  types: Record<string, { name: string; type: string }[]>;
  claim: {
    player: Address;
    tier: number;
    cleanedUnits: string;
    issuedAt: string;
    expiresAt: string;
    nonce: string;
  };
  signature: Hex;
  signer: Address;
}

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

export interface RoomState {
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
  lastSettlement?: RoundSettlementProof | null;
}

export interface CleanBrushStamp {
  seq?: number;
  x: number;
  z: number;
  r: number;
  sender?: string;
}

export interface TelemetryRunner {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  vx?: number;
  vz?: number;
  speed?: number;
  vacuuming: boolean;
  overdrive: boolean;
  units: number;
  color: string;
  updatedAt: number;
}

export function runnerColorFromAddress(address: string): string {
  const palette = [
    "#eab308",
    "#16a34a",
    "#38bdf8",
    "#f97316",
    "#22d3ee",
    "#a3e635",
    "#fb7185",
    "#f4f1ea",
  ];
  let sum = 0;
  for (let i = 0; i < address.length; i++) sum += address.charCodeAt(i);
  return palette[sum % palette.length];
}

async function parseJsonResponse<T>(res: Response, fallbackError: string): Promise<T> {
  const ct = res.headers.get("content-type") || "";
  const text = await res.text();
  if (!text.trim()) {
    throw new Error(`${fallbackError} (HTTP ${res.status})`);
  }
  if (/^\s*<!doctype|^\s*<html/i.test(text) || (!ct.includes("application/json") && text.trim().startsWith("<"))) {
    throw new Error("Sunucu API yerine HTML sayfası döndürdü. Lütfen lokal sunucuyu yeniden başlatıp sayfayı yenileyin.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${fallbackError}: geçersiz JSON yanıtı`);
  }
  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === "object" && "error" in parsed && typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : `${fallbackError} (HTTP ${res.status})`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

export async function fetchAppInfo(): Promise<AppInfo> {
  const res = await fetch("/api/info");
  return parseJsonResponse<AppInfo>(res, "Sunucu bilgisi alınamadı");
}

export async function fetchArenaSnapshot(): Promise<ArenaSnapshot> {
  const res = await fetch("/api/snapshot");
  return parseJsonResponse<ArenaSnapshot>(res, "Arena durumu alınamadı");
}

export async function fetchRoomState(): Promise<RoomState> {
  const res = await fetch("/api/room", { cache: "no-store" });
  return parseJsonResponse<RoomState>(res, "Oda durumu alınamadı");
}

export async function joinRoomApi(payload: {
  pin: string;
  id: string;
  name: string;
  color: string;
  avatarId: number;
  externalWallet?: string;
}): Promise<RoomState> {
  const res = await fetch("/api/room/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await parseJsonResponse<{ ok?: boolean; room?: RoomState; error?: string }>(res, "Odaya katılınamadı");
  if (!body.ok || !body.room) {
    throw new Error(body.error || "Odaya katılınamadı");
  }
  return body.room;
}

export async function hostRoomAction(
  endpoint: "create" | "kick" | "settings" | "add-bots" | "start" | "finish" | "reset",
  body: Record<string, unknown> = {}
): Promise<RoomState> {
  const res = await fetch(`/api/room/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await parseJsonResponse<{ ok?: boolean; room?: RoomState; error?: string }>(res, "Oda işlemi başarısız");
  if (!data.ok || !data.room) {
    throw new Error(data.error || "Oda işlemi başarısız");
  }
  return data.room;
}

export function subscribeArenaEvents(
  onSnapshot: (snap: ArenaSnapshot) => void,
  onTelemetry?: (runners: TelemetryRunner[]) => void,
  onRoom?: (room: RoomState) => void,
  onCleanStamps?: (stamps: CleanBrushStamp[], full?: boolean) => void,
  onCleanReset?: () => void,
  onMetrics?: (metrics: ProofMetricsSummary) => void,
  onInfo?: (info: AppInfo) => void,
  onConnectionState?: (connected: boolean) => void
): () => void {
  if (typeof EventSource === "undefined") return () => {};
  const es = new EventSource("/api/events");
  es.onopen = () => {
    onConnectionState?.(true);
  };
  es.onerror = () => {
    onConnectionState?.(es.readyState === EventSource.OPEN);
  };
  es.addEventListener("snapshot", (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent).data) as ArenaSnapshot;
      onConnectionState?.(true);
      onSnapshot(data);
    } catch {
      /* ignore malformed frame */
    }
  });
  es.addEventListener("telemetry", (ev) => {
    if (!onTelemetry) return;
    try {
      const data = JSON.parse((ev as MessageEvent).data) as { runners?: TelemetryRunner[] };
      if (data.runners) onTelemetry(data.runners);
    } catch {
      /* ignore */
    }
  });
  es.addEventListener("room", (ev) => {
    if (!onRoom) return;
    try {
      const data = JSON.parse((ev as MessageEvent).data) as RoomState;
      onConnectionState?.(true);
      onRoom(data);
    } catch {
      /* ignore */
    }
  });
  es.addEventListener("metrics", (ev) => {
    if (!onMetrics) return;
    try {
      const data = JSON.parse((ev as MessageEvent).data) as ProofMetricsSummary;
      onMetrics(data);
    } catch {
      /* ignore */
    }
  });
  es.addEventListener("info", (ev) => {
    if (!onInfo) return;
    try {
      const data = JSON.parse((ev as MessageEvent).data) as AppInfo;
      onInfo(data);
    } catch {
      /* ignore */
    }
  });
  es.addEventListener("clean-stamps", (ev) => {
    if (!onCleanStamps) return;
    try {
      const data = JSON.parse((ev as MessageEvent).data) as {
        stamps?: CleanBrushStamp[];
        full?: boolean;
      };
      if (Array.isArray(data.stamps)) onCleanStamps(data.stamps, Boolean(data.full));
    } catch {
      /* ignore */
    }
  });
  es.addEventListener("clean-reset", () => {
    onCleanReset?.();
  });
  return () => es.close();
}

export async function fetchProofMetrics(): Promise<ProofMetricsSummary> {
  const res = await fetch("/api/proof-metrics", { cache: "no-store" });
  return parseJsonResponse<ProofMetricsSummary>(res, "Kanıt metrikleri alınamadı");
}

export async function fetchEcoPassport(address: Address): Promise<EcoPassportEvaluation> {
  const res = await fetch(`/api/passport?address=${encodeURIComponent(address)}`, {
    cache: "no-store",
  });
  return parseJsonResponse<EcoPassportEvaluation>(res, "Katkı karnesi sorgulanamadı");
}

export async function issueEcoPassportProof(address: Address): Promise<SignedEcoPassportProof> {
  const res = await fetch("/api/passport/issue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address }),
  });
  const data = await parseJsonResponse<{ ok?: boolean; proof?: SignedEcoPassportProof; error?: string }>(
    res,
    "Katkı karnesi imzalanamadı"
  );
  if (!data.ok || !data.proof) {
    throw new Error(data.error || "Katkı karnesi imzalanamadı");
  }
  return data.proof;
}

export async function fetchPlayerPayout(
  address: Address,
  rounds: number[]
): Promise<{ balanceMon: string; claimableRound: number | null; claimableMon: string } | null> {
  try {
    const cleanRounds = rounds.filter((r) => Number.isInteger(r) && r > 0).slice(0, 4);
    const res = await fetch(
      `/api/player-payout?address=${encodeURIComponent(address)}&rounds=${cleanRounds.join(",")}`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    return (await res.json()) as {
      balanceMon: string;
      claimableRound: number | null;
      claimableMon: string;
    };
  } catch {
    return null;
  }
}

function reportClientMetric(payload: {
  kind: "commit" | "claim" | "donate" | "bounty";
  txHash: Hex;
  elapsedMs: number;
  blockNumber?: number | null;
  chunkId?: number;
  sender?: Address;
  gasLimit?: number;
  reverted?: boolean;
}): void {
  if (typeof fetch === "undefined") return;
  void fetch("/api/client-metric", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export async function fetchClaimableMon(
  contractAddress: Address,
  targetRound: number,
  player: Address
): Promise<string> {
  try {
    const wei = await publicClient.readContract({
      address: contractAddress,
      abi: OCEAN_ABI,
      functionName: "claimableOf",
      args: [BigInt(targetRound), player],
    });
    return Number(formatEther(wei)).toFixed(4);
  } catch {
    return "0.0000";
  }
}

export interface TrophyMetadata {
  name: string;
  description: string;
  image: string;
  attributes?: { trait_type: string; value: number | string }[];
}

export async function fetchTrophyMetadata(
  contractAddress: Address,
  tokenId: number
): Promise<TrophyMetadata | null> {
  if (tokenId <= 0) return null;
  try {
    const uri = await publicClient.readContract({
      address: contractAddress,
      abi: OCEAN_ABI,
      functionName: "tokenURI",
      args: [BigInt(tokenId)],
    });
    const b64 = uri.replace(/^data:application\/json;base64,/, "");
    const json = JSON.parse(atob(b64)) as TrophyMetadata;
    return json;
  } catch {
    return null;
  }
}

export async function postTelemetry(
  runner: Omit<TelemetryRunner, "updatedAt">,
  stamps?: CleanBrushStamp[]
): Promise<TelemetryRunner[]> {
  try {
    const payload = stamps && stamps.length > 0 ? { ...runner, stamps } : runner;
    const res = await fetch("/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { runners?: TelemetryRunner[] };
    return data.runners ?? [];
  } catch {
    return [];
  }
}

export async function fetchTelemetry(): Promise<TelemetryRunner[]> {
  try {
    const res = await fetch("/api/telemetry");
    if (!res.ok) return [];
    const data = (await res.json()) as { runners?: TelemetryRunner[] };
    return data.runners ?? [];
  } catch {
    return [];
  }
}

const BURNER_PK_KEY = "patchzero_v6_player_pk";
const CAPTAIN_NAME_KEY = "patchzero_v6_captain_name";
const SPAWN_SLOT_KEY = "patchzero_v6_spawn_slot";
const INFLIGHT_TX_KEY = "patchzero_v6_inflight_raw_tx";

export function getSavedCaptainName(): string {
  return localStorage.getItem(CAPTAIN_NAME_KEY) || "";
}

export function saveCaptainName(name: string): void {
  localStorage.setItem(CAPTAIN_NAME_KEY, name.trim());
}

export function getSavedSpawnSlot(): number | undefined {
  const raw = localStorage.getItem(SPAWN_SLOT_KEY);
  if (raw === null) return undefined;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

export function saveSpawnSlot(slot: number): void {
  if (Number.isInteger(slot) && slot >= 0) {
    localStorage.setItem(SPAWN_SLOT_KEY, String(slot));
  }
}

export function getOrCreateBurnerAccount(): PrivateKeyAccount {
  let pk = localStorage.getItem(BURNER_PK_KEY) as Hex | null;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    pk = generatePrivateKey();
    localStorage.setItem(BURNER_PK_KEY, pk);
  }
  return privateKeyToAccount(pk);
}

/** Run async callback under Web Locks when supported so multiple tabs never collide on burner nonces. */
async function withClientLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(key, fn);
  }
  return fn();
}

export class OceanPlayerClient {
  private account: PrivateKeyAccount;
  private nextNonce: number | null = null;
  private syncPromise: Promise<{ balanceWei: bigint; nonce: number }> | null = null;
  private cachedFees: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | null = null;
  private feeFetchedAt = 0;
  private lastTxSentAt = 0;

  // Tiered static gas limits measured on Monad testnet (zero eth_estimateGas in hot loop!)
  private static readonly GAS_FIRST_COMMIT = 205_000n;
  private static readonly GAS_WARM_COMMIT = 155_000n;
  private static readonly GAS_CLAIM = 155_000n;
  private static readonly GAS_DONATE = 110_000n;
  private static readonly GAS_FUND = 95_000n;
  private static readonly GAS_SPONSOR = 155_000n;

  constructor(account: PrivateKeyAccount) {
    this.account = account;
  }

  get address(): Address {
    return this.account.address;
  }

  async syncWallet(): Promise<{ balanceWei: bigint; nonce: number }> {
    if (this.syncPromise) return this.syncPromise;
    this.syncPromise = (async () => {
      try {
        const [bal, nonce] = await Promise.all([
          publicClient.getBalance({ address: this.account.address, blockTag: "finalized" }),
          publicClient.getTransactionCount({ address: this.account.address, blockTag: "pending" }),
        ]);
        this.nextNonce = nonce;
        return { balanceWei: bal, nonce };
      } finally {
        this.syncPromise = null;
      }
    })();
    return this.syncPromise;
  }

  async ensureGasDrip(): Promise<{
    ok: boolean;
    alreadyFunded?: boolean;
    elapsedMs?: number;
    spawnSlot?: number;
  }> {
    const res = await fetch("/api/drip", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: this.account.address }),
    });
    const payload = (await res.json()) as {
      ok?: boolean;
      alreadyFunded?: boolean;
      elapsedMs?: number;
      spawnSlot?: number;
      error?: string;
    };
    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || "Hazırlık başlatılamadı");
    }
    if (typeof payload.spawnSlot === "number") {
      saveSpawnSlot(payload.spawnSlot);
    }
    await this.syncWallet();
    await this.replayPendingTxIfAny();
    return {
      ok: true,
      alreadyFunded: payload.alreadyFunded,
      elapsedMs: payload.elapsedMs,
      spawnSlot: payload.spawnSlot,
    };
  }

  private async replayPendingTxIfAny(): Promise<void> {
    const raw = localStorage.getItem(INFLIGHT_TX_KEY) as Hex | null;
    if (!raw || !raw.startsWith("0x")) return;
    try {
      await sendClientRawTxSync(raw, 6_000, 99);
    } catch {
      /* ignore stale retry */
    } finally {
      localStorage.removeItem(INFLIGHT_TX_KEY);
    }
  }

  private async getFees() {
    if (this.cachedFees && Date.now() - this.feeFetchedAt < 15_000) {
      return this.cachedFees;
    }
    const gasPrice = await publicClient.getGasPrice();
    this.cachedFees = {
      maxFeePerGas: gasPrice + 2_000_000_000n,
      maxPriorityFeePerGas: 2_000_000_000n,
    };
    this.feeFetchedAt = Date.now();
    return this.cachedFees;
  }

  private async broadcastSyncTx(
    to: Address,
    data: Hex,
    gasLimit: bigint,
    valueWei = 0n,
    metricMeta?: { kind: "commit" | "claim" | "donate" | "bounty"; chunkId?: number }
  ): Promise<{ transactionHash: Hex; elapsedMs: number }> {
    return withClientLock(`patchzero-tx-${this.account.address}`, async () => {
      if (this.nextNonce === null) {
        await this.syncWallet();
      }
      // Monad reserve-balance safety: wallets <10 MON wait ~1.5s before sending value transfer after prior tx
      if (valueWei > 0n && Date.now() - this.lastTxSentAt < 1550) {
        await new Promise((r) => setTimeout(r, 1550 - (Date.now() - this.lastTxSentAt)));
      }

      const nonce = this.nextNonce!;
      this.nextNonce = nonce + 1;
      const fees = await this.getFees();
      const start = performance.now();

      const signedTx = await this.account.signTransaction({
        chainId: monadTestnet.id,
        to,
        data,
        value: valueWei,
        nonce,
        gas: gasLimit,
        maxFeePerGas: fees.maxFeePerGas,
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
      });

      // Persist signed raw tx before broadcast for idempotent retry across Wi-Fi drops
      localStorage.setItem(INFLIGHT_TX_KEY, signedTx);
      try {
        const payload = await sendClientRawTxSync(signedTx, 10_000, nonce + 1);

        if (payload.error || !payload.result) {
          await this.syncWallet();
          throw new Error(payload.error?.message || "Ağ yanıtı gecikti");
        }
        const elapsedMs = Math.round(performance.now() - start);
        const blockNumber = payload.result.blockNumber
          ? Number.parseInt(payload.result.blockNumber, 16)
          : null;
        if (metricMeta && payload.result.transactionHash) {
          reportClientMetric({
            kind: metricMeta.kind,
            txHash: payload.result.transactionHash,
            elapsedMs,
            blockNumber,
            chunkId: metricMeta.chunkId,
            sender: this.account.address,
            gasLimit: Number(gasLimit),
            reverted: payload.result.status === "0x0",
          });
        }
        if (payload.result.status === "0x0") {
          await this.syncWallet();
          throw new Error("Tur tamamlandı veya tekrar senkronize ediliyor");
        }
        this.lastTxSentAt = Date.now();
        return {
          transactionHash: payload.result.transactionHash,
          elapsedMs,
        };
      } finally {
        localStorage.removeItem(INFLIGHT_TX_KEY);
      }
    });
  }

  async commitChunk(
    contractAddress: Address,
    chunkId: number,
    units: number,
    captainName: string,
    isFirstCommit: boolean
  ): Promise<{ transactionHash: Hex; elapsedMs: number; chunkId: number; coord: string }> {
    const data = encodeFunctionData({
      abi: OCEAN_ABI,
      functionName: "commitCleanup",
      args: [chunkId, Math.max(1, Math.min(UNITS_PER_CHUNK, Math.round(units))), captainName],
    });
    const gas = isFirstCommit
      ? OceanPlayerClient.GAS_FIRST_COMMIT
      : OceanPlayerClient.GAS_WARM_COMMIT;
    const res = await this.broadcastSyncTx(contractAddress, data, gas, 0n, {
      kind: "commit",
      chunkId,
    });
    return { ...res, chunkId, coord: chunkCoordLabel(chunkId) };
  }

  async claimRoundReward(
    contractAddress: Address,
    targetRound: number
  ): Promise<{ transactionHash: Hex; elapsedMs: number }> {
    const data = encodeFunctionData({
      abi: OCEAN_ABI,
      functionName: "claimReward",
      args: [BigInt(targetRound)],
    });
    return this.broadcastSyncTx(contractAddress, data, OceanPlayerClient.GAS_CLAIM, 0n, {
      kind: "claim",
    });
  }

  async claimRoundRewardWithDonation(
    contractAddress: Address,
    targetRound: number,
    donateBps: number
  ): Promise<{ transactionHash: Hex; elapsedMs: number }> {
    const clampedBps = Math.max(0, Math.min(10_000, Math.round(donateBps)));
    const data = encodeFunctionData({
      abi: OCEAN_ABI,
      functionName: "claimRewardWithDonation",
      args: [BigInt(targetRound), clampedBps],
    });
    return this.broadcastSyncTx(contractAddress, data, OceanPlayerClient.GAS_CLAIM, 0n, {
      kind: "claim",
    });
  }

  async donateToNatureFund(
    contractAddress: Address,
    targetRound: number,
    amountMon: string
  ): Promise<{ transactionHash: Hex; elapsedMs: number }> {
    const data = encodeFunctionData({
      abi: OCEAN_ABI,
      functionName: "donateToNatureFund",
      args: [BigInt(targetRound)],
    });
    return this.broadcastSyncTx(
      contractAddress,
      data,
      OceanPlayerClient.GAS_DONATE,
      parseEther(amountMon),
      { kind: "donate" }
    );
  }

  async fundBounty(
    contractAddress: Address,
    targetRound: number,
    amountMon: string
  ): Promise<{ transactionHash: Hex; elapsedMs: number }> {
    const data = encodeFunctionData({
      abi: OCEAN_ABI,
      functionName: "fundBounty",
      args: [BigInt(targetRound)],
    });
    return this.broadcastSyncTx(
      contractAddress,
      data,
      OceanPlayerClient.GAS_FUND,
      parseEther(amountMon),
      { kind: "bounty" }
    );
  }

  async sponsorRound(
    contractAddress: Address,
    targetRound: number,
    sponsorLabel: string,
    natureBps: number,
    targetUnits: number,
    amountMon: string
  ): Promise<{ transactionHash: Hex; elapsedMs: number }> {
    const cleanLabel = sponsorLabel.trim().slice(0, 24);
    const data = encodeFunctionData({
      abi: OCEAN_ABI,
      functionName: "sponsorRound",
      args: [BigInt(targetRound), cleanLabel, Math.round(natureBps), BigInt(Math.max(0, Math.round(targetUnits)))],
    });
    return this.broadcastSyncTx(
      contractAddress,
      data,
      OceanPlayerClient.GAS_SPONSOR,
      parseEther(amountMon),
      { kind: "bounty" }
    );
  }
}

export const TOTAL_CHUNK_CAPACITY = CHUNK_COUNT * UNITS_PER_CHUNK;
