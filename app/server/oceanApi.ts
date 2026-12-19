import fs from "node:fs";
import type httpNode from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  decodeEventLog,
  encodeFunctionData,
  fallback,
  formatEther,
  http,
  keccak256,
  parseAbiItem,
  parseEther,
  toBytes,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { monadTestnet } from "viem/chains";
import { evaluateEcoPassport, signEcoPassportClaim } from "./passportEngine.ts";
import { ProofMetricsStore, type FinalityProbeSnapshot } from "./proofMetrics.ts";
import { RoomManager, type LiveScoreRecord, type RoundSettlementProof } from "./roomManager.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");
const PREP_ROOT = path.resolve(APP_ROOT, "..");

const OCEAN_ABI = [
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
    name: "finalizeRound",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ name: "mintedTokenId", type: "uint256" }],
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
    name: "players",
    stateMutability: "view",
    inputs: [
      { name: "r", type: "uint256" },
      { name: "player", type: "address" },
    ],
    outputs: [
      { name: "eligibleUnits", type: "uint48" },
      { name: "assistUnits", type: "uint48" },
      { name: "commits", type: "uint32" },
      { name: "chunksCompleted", type: "uint16" },
      { name: "lastCommitBlock", type: "uint64" },
      { name: "lastChunkId", type: "uint16" },
      { name: "adjacentStreak", type: "uint16" },
      { name: "captureBonuses", type: "uint16" },
    ],
  },
  {
    type: "function",
    name: "getActivityTier",
    stateMutability: "view",
    inputs: [{ name: "player", type: "address" }],
    outputs: [
      { name: "tier", type: "uint8" },
      { name: "units", type: "uint64" },
      { name: "chunks", type: "uint32" },
      { name: "commits", type: "uint32" },
      { name: "donatedWei", type: "uint128" },
    ],
  },
  {
    type: "function",
    name: "roundSummaries",
    stateMutability: "view",
    inputs: [{ name: "r", type: "uint256" }],
    outputs: [
      { name: "finalized", type: "bool" },
      { name: "startBlock", type: "uint64" },
      { name: "endBlock", type: "uint64" },
      { name: "bountyWei", type: "uint256" },
      { name: "natureShareWei", type: "uint256" },
      { name: "winnerPrizeWei", type: "uint256" },
      { name: "voluntaryDonationWei", type: "uint256" },
      { name: "totalEligibleUnits", type: "uint256" },
      { name: "chunksCompleted", type: "uint16" },
      { name: "tokenId", type: "uint256" },
      { name: "mvp", type: "address" },
    ],
  },
  {
    type: "function",
    name: "roundSponsorStates",
    stateMutability: "view",
    inputs: [{ name: "r", type: "uint256" }],
    outputs: [
      { name: "platformShareWei", type: "uint256" },
      { name: "natureFundBps", type: "uint16" },
      { name: "targetUnits", type: "uint256" },
      { name: "topSponsor", type: "address" },
      { name: "topSponsorWei", type: "uint256" },
    ],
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

const CHUNK_CLEANED_EVENT = parseAbiItem(
  "event ChunkCleaned(uint256 indexed roundId, uint16 indexed chunkId, address indexed player, uint16 appliedUnits, uint16 bonusUnits, uint16 newChunkTotal, bool completedChunk, string name)"
);
const ROUND_FINALIZED_EVENT = parseAbiItem(
  "event RoundFinalized(uint256 indexed roundId, uint256 indexed tokenId, address indexed mvp, uint256 totalEligibleUnits, uint16 chunksCompleted, uint256 poolWei, uint256 natureShareWei, uint256 winnerPrizeWei)"
);
const NATURE_FUND_ALLOCATED_EVENT = parseAbiItem(
  "event NatureFundAllocated(uint256 indexed roundId, address indexed treasury, uint256 amountWei, uint256 cumulativeNatureFundWei)"
);
const PLATFORM_FEE_ALLOCATED_EVENT = parseAbiItem(
  "event PlatformFeeAllocated(uint256 indexed roundId, address indexed platformTreasury, uint256 amountWei, uint256 cumulativePlatformFeeWei)"
);
const TOP_SPONSOR_CHANGED_EVENT = parseAbiItem(
  "event TopSponsorChanged(uint256 indexed roundId, address indexed sponsor, string sponsorName, uint256 sponsorTotalWei, uint256 newRoundPoolWei)"
);
const VOLUNTARY_DONATION_EVENT = parseAbiItem(
  "event VoluntaryDonation(uint256 indexed roundId, address indexed donor, uint256 amountWei, uint16 donateBps, uint256 cumulativeNatureFundWei)"
);
const REWARD_CLAIMED_EVENT = parseAbiItem(
  "event RewardClaimed(uint256 indexed roundId, address indexed player, uint256 netPayoutWei, uint256 donatedWei)"
);

const TOTAL_ISLAND_UNITS = 256 * 800;

function loadEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  const envPath = path.resolve(PREP_ROOT, ".env");
  if (fs.existsSync(envPath)) {
    for (const raw of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const idx = line.indexOf("=");
      out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  for (const k of [
    "MONAD_PRIVATE_KEY",
    "PATCHZERO_CONTRACT_ADDRESS",
    "OCEAN_REHEARSAL_CONTRACT_ADDRESS",
    "GREEN_IMPACT_TREASURY_ADDRESS",
    "MONAD_RPC_URL",
    "HOST_ADMIN_KEY",
    "DISABLE_DRIP",
  ]) {
    if (process.env[k]) out[k] = process.env[k]!;
  }
  return out;
}

function resolveContractAddress(env: Record<string, string>): Address | undefined {
  const raw = env.PATCHZERO_CONTRACT_ADDRESS || env.OCEAN_REHEARSAL_CONTRACT_ADDRESS || "";
  return /^0x[0-9a-fA-F]{40}$/.test(raw) ? (raw as Address) : undefined;
}

const DEFAULT_RPC_URL = "https://rpc.ankr.com/monad_testnet";

const FALLBACK_READ_RPCS = [
  "https://rpc.ankr.com/monad_testnet",
  "https://testnet-rpc.monad.xyz",
  "https://monad-testnet.drpc.org",
];

const FALLBACK_SYNC_TX_RPCS = [
  "https://rpc.ankr.com/monad_testnet",
  "https://testnet-rpc.monad.xyz",
];

function createMonadPublicClient(primaryRpcUrl: string) {
  const endpoints = Array.from(new Set([primaryRpcUrl, ...FALLBACK_READ_RPCS]));
  const transports = endpoints.map((url) =>
    http(url, {
      batch: { batchSize: 25, wait: 15 },
      retryCount: 2,
      retryDelay: 300,
      timeout: 12_000,
    })
  );
  return createPublicClient({
    chain: monadTestnet,
    transport: fallback(transports, { rank: false }),
  });
}

async function sendRawTxSyncWithFallback(
  primaryRpcUrl: string,
  signedTx: Hex,
  timeoutMs = 10_000,
  rpcId = 1
): Promise<{
  ok: boolean;
  status: number;
  json: {
    result?: {
      transactionHash: Hex;
      status?: Hex;
      blockNumber?: string;
      logs?: { address?: string; data: Hex; topics: Hex[] }[];
    };
    error?: { message?: string };
  };
}> {
  const endpoints = Array.from(new Set([primaryRpcUrl, ...FALLBACK_SYNC_TX_RPCS]));
  let lastOut: {
    ok: boolean;
    status: number;
    json: {
      result?: {
        transactionHash: Hex;
        status?: Hex;
        blockNumber?: string;
        logs?: { address?: string; data: Hex; topics: Hex[] }[];
      };
      error?: { message?: string };
    };
  } = { ok: false, status: 500, json: { error: { message: "No RPC endpoints configured" } } };

  for (let pass = 0; pass < 2; pass++) {
    for (const endpoint of endpoints) {
      try {
        const res = await fetch(endpoint, {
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
        const json = (await res.json().catch(() => ({}))) as typeof lastOut.json;
        lastOut = { ok: res.ok, status: res.status, json };
        const errMsg = json.error?.message || "";
        const isRateLimitedOrTransient =
          res.status === 429 ||
          res.status >= 500 ||
          /rate|limit|timeout|screening unavailable/i.test(errMsg);
        if (!isRateLimitedOrTransient) {
          return lastOut;
        }
      } catch (err) {
        lastOut = {
          ok: false,
          status: 503,
          json: { error: { message: err instanceof Error ? err.message : String(err) } },
        };
      }
    }
    if (pass === 0) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return lastOut;
}

function detectLanIp(): string | null {
  const nets = os.networkInterfaces();
  const candidates: { ip: string; score: number }[] = [];
  for (const name of Object.keys(nets)) {
    const isVirtual = /vEthernet|WSL|Docker|VMware|VirtualBox|Loopback|Hyper-V|Hamachi|Tailscale|ZeroTier/i.test(
      name
    );
    const isPreferred = /Wi-Fi|WiFi|WLAN|Ethernet/i.test(name);
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal && !net.address.startsWith("169.254.")) {
        const score = (isPreferred ? 10 : 0) - (isVirtual ? 20 : 0);
        candidates.push({ ip: net.address, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.ip ?? null;
}

let tunnelProbeCache: { rawUrl: string; alive: boolean; checkedAt: number } | null = null;

async function resolveLiveTunnelUrl(): Promise<string | null> {
  const tunnelPath = path.resolve(APP_ROOT, ".tunnel_url");
  if (!fs.existsSync(tunnelPath)) {
    tunnelProbeCache = null;
    return null;
  }
  const val = fs.readFileSync(tunnelPath, "utf-8").trim();
  if (!val.startsWith("https://")) {
    return null;
  }

  const now = Date.now();
  if (
    tunnelProbeCache &&
    tunnelProbeCache.rawUrl === val &&
    now - tunnelProbeCache.checkedAt < 20_000
  ) {
    return tunnelProbeCache.alive ? val : null;
  }

  try {
    const res = await fetch(`${val}/healthz`, {
      signal: AbortSignal.timeout(1800),
    });
    if (res.ok) {
      tunnelProbeCache = { rawUrl: val, alive: true, checkedAt: now };
      return val;
    }
  } catch {
    /* unreachable dead tunnel */
  }

  tunnelProbeCache = { rawUrl: val, alive: false, checkedAt: now };
  try {
    const st = fs.statSync(tunnelPath);
    if (now - st.mtimeMs > 10_000) {
      fs.unlinkSync(tunnelPath);
    }
  } catch {
    /* ignore cleanup race */
  }
  return null;
}

function isHostAuthorized(req: httpNode.IncomingMessage, env: Record<string, string>): boolean {
  const adminKey = env.HOST_ADMIN_KEY;
  if (adminKey && req.headers.cookie?.includes(`patchzero_host=${adminKey}`)) {
    return true;
  }
  if (req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"]) {
    if (adminKey && req.url) {
      try {
        const parsed = new URL(req.url, "http://localhost");
        return parsed.searchParams.get("host") === adminKey;
      } catch {
        return false;
      }
    }
    return false;
  }
  const ip = req.socket?.remoteAddress || "";
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
}

function resolvePublicOrigin(req: httpNode.IncomingMessage): string | null {
  const rawHost =
    (typeof req.headers["x-forwarded-host"] === "string" ? req.headers["x-forwarded-host"] : "") ||
    (typeof req.headers.host === "string" ? req.headers.host : "");
  const host = rawHost.split(",")[0].trim();
  if (!host || /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(host)) {
    return null;
  }
  const rawProto =
    typeof req.headers["x-forwarded-proto"] === "string" ? req.headers["x-forwarded-proto"] : "";
  const proto = rawProto.split(",")[0].trim() || "https";
  return `${proto}://${host}`;
}

function maybeAttachHostCookie(
  req: httpNode.IncomingMessage,
  res: httpNode.ServerResponse,
  env: Record<string, string>
): void {
  const adminKey = env.HOST_ADMIN_KEY;
  if (!adminKey || !req.url) return;
  try {
    const parsed = new URL(req.url, "http://localhost");
    if (parsed.searchParams.get("host") === adminKey) {
      const proto =
        typeof req.headers["x-forwarded-proto"] === "string"
          ? req.headers["x-forwarded-proto"].split(",")[0].trim()
          : "";
      const secureFlag = proto === "https" ? "; Secure" : "";
      res.setHeader(
        "Set-Cookie",
        `patchzero_host=${adminKey}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secureFlag}`
      );
    }
  } catch {
    /* ignore malformed URL */
  }
}

async function readJsonBody(req: NodeJS.ReadableStream): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf-8")) as Record<string, unknown>;
}

function chunkCoordLabel(chunkId: number): string {
  const col = chunkId % 16;
  const row = Math.floor(chunkId / 16);
  return `S-${String(row + 1).padStart(2, "0")}.${String(col + 1).padStart(2, "0")}`;
}

interface TelemetryEntry {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  vacuuming: boolean;
  overdrive: boolean;
  units: number;
  color: string;
  updatedAt: number;
}

export function createOceanApiMiddleware() {
  const spawnSlotMap = new Map<string, number>();
  let nextSpawnSlot = 0;
  const telemetryMap = new Map<string, TelemetryEntry>();
  const roomManager = new RoomManager();
  const proofMetrics = new ProofMetricsStore();
  const warmSwarmBots = new Set<string>();
  const swarmBotPathIndex = new Map<number, number>();
  const donorAgg = new Map<string, { amountWei: bigint; count: number; lastTxHash: string }>();
  const seenDonationIds = new Set<string>();
  const passportNonces = new Map<string, bigint>();
  const payoutCache = new Map<string, { fetchedAt: number; payload: Record<string, unknown> }>();
  let finalityProbe: FinalityProbeSnapshot = {
    latestBlock: null,
    safeBlock: null,
    finalizedBlock: null,
    measuredAt: null,
  };
  let hostTxChain: Promise<unknown> = Promise.resolve();
  let hostPendingNonce: number | null = null;
  let snapshotCache: { data: Record<string, unknown>; fetchedAt: number } | null = null;
  let snapshotInFlight: Promise<Record<string, unknown>> | null = null;
  let rpcCooldownUntil = 0;
  const sseClients = new Set<httpNode.ServerResponse>();
  let liveCleanStamps: { seq: number; x: number; z: number; r: number; sender?: string }[] = [];
  let nextStampSeq = 1;

  const probeMonadFinality = async (rpcUrl: string): Promise<void> => {
    const now = Date.now();
    if (finalityProbe.measuredAt && now - finalityProbe.measuredAt < 15_000) return;
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(3500),
        body: JSON.stringify([
          { jsonrpc: "2.0", id: 1, method: "eth_getBlockByNumber", params: ["latest", false] },
          { jsonrpc: "2.0", id: 2, method: "eth_getBlockByNumber", params: ["safe", false] },
          { jsonrpc: "2.0", id: 3, method: "eth_getBlockByNumber", params: ["finalized", false] },
        ]),
      });
      if (!res.ok) return;
      const arr = (await res.json()) as { id?: number; result?: { number?: string } }[];
      if (!Array.isArray(arr)) return;
      const parseBlk = (id: number) => {
        const hit = arr.find((x) => x.id === id)?.result?.number;
        return hit && /^0x[0-9a-f]+$/i.test(hit) ? Number.parseInt(hit, 16) : null;
      };
      finalityProbe = {
        latestBlock: parseBlk(1),
        safeBlock: parseBlk(2),
        finalizedBlock: parseBlk(3),
        measuredAt: now,
      };
    } catch {
      /* tolerate transient probe failure */
    }
  };

  const broadcastMetrics = () => {
    if (sseClients.size === 0) return;
    const env = loadEnv();
    const summary = proofMetrics.getSummary({
      sseClientCount: sseClients.size,
      finalityProbe,
      contractAddress: resolveContractAddress(env) || "",
    });
    const msg = `event: metrics\ndata: ${JSON.stringify(summary)}\n\n`;
    for (const res of sseClients) res.write(msg);
  };

  const pushCleanStamps = (raw: { x: number; z: number; r: number; sender?: string }[]) => {
    if (raw.length === 0) return;
    const added: { seq: number; x: number; z: number; r: number; sender?: string }[] = [];
    for (const item of raw) {
      const x = Number(item.x);
      const z = Number(item.z);
      const r = Math.max(0.5, Math.min(4.5, Number(item.r) || 1.55));
      const sender = typeof item.sender === "string" && item.sender ? item.sender.toLowerCase() : undefined;
      if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
      // Deduplicate against recent 6 stamps within 0.32m
      let duplicate = false;
      for (let i = Math.max(0, liveCleanStamps.length - 6); i < liveCleanStamps.length; i++) {
        const prev = liveCleanStamps[i];
        if ((prev.x - x) ** 2 + (prev.z - z) ** 2 < 0.1024 && Math.abs(prev.r - r) < 0.35) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) continue;
      const stamped = {
        seq: nextStampSeq++,
        x: Math.round(x * 100) / 100,
        z: Math.round(z * 100) / 100,
        r: Math.round(r * 100) / 100,
        ...(sender ? { sender } : {}),
      };
      liveCleanStamps.push(stamped);
      added.push(stamped);
    }
    if (liveCleanStamps.length > 6000) {
      liveCleanStamps = liveCleanStamps.slice(-5000);
    }
    if (added.length > 0 && sseClients.size > 0) {
      const msg = `event: clean-stamps\ndata: ${JSON.stringify({ stamps: added })}\n\n`;
      for (const res of sseClients) res.write(msg);
    }
  };

  const resetLiveCleanStamps = () => {
    liveCleanStamps = [];
    nextStampSeq = 1;
    if (sseClients.size === 0) return;
    for (const res of sseClients) res.write(`event: clean-reset\ndata: {}\n\n`);
  };

  const broadcastRoom = () => {
    if (sseClients.size === 0) return;
    const msg = `event: room\ndata: ${JSON.stringify(roomManager.getPublicState())}\n\n`;
    for (const res of sseClients) {
      res.write(msg);
    }
  };

  // Rolling log cache per round for instant leaderboard & event feed without wide eth_getLogs scans
  let trackedRoundId = 0;
  let lastScannedBlock = 0n;
  const playerAgg = new Map<string, { name: string; units: number; chunks: number; commits: number }>();
  let recentEvents: {
    id: string;
    chunkId: number;
    coord: string;
    player: string;
    name: string;
    units: number;
    completedChunk: boolean;
    txHash: string;
  }[] = [];
  let impactEvents: {
    id: string;
    kind: "auto_split" | "voluntary_donation" | "winner_claim";
    roundId: number;
    actor: string;
    amountMon: string;
    extraMon?: string;
    txHash: string;
    label: string;
  }[] = [];
  let totalRoundTx = 0;
  let lastAutoFinalizedRound = 0;
  let finalizeInFlight: Promise<{ ok: true; txHash: string; elapsedMs: number; settlement: RoundSettlementProof } | null> | null = null;

  const pushImpactEvent = (ev: (typeof impactEvents)[number]) => {
    if (impactEvents.some((x) => x.id === ev.id)) return;
    impactEvents.unshift(ev);
    if (impactEvents.length > 12) {
      impactEvents = impactEvents.slice(0, 12);
    }
  };

  const getSpawnSlot = (addr: string): number => {
    const key = addr.toLowerCase();
    const existing = spawnSlotMap.get(key);
    if (existing !== undefined) return existing;
    const assigned = nextSpawnSlot++;
    spawnSlotMap.set(key, assigned);
    return assigned;
  };

  const enqueueHostTx = <T,>(fn: () => Promise<T>): Promise<T> => {
    const next = hostTxChain.then(fn, fn);
    hostTxChain = next.catch(() => {});
    return next;
  };

  const fetchCachedSnapshot = async (): Promise<Record<string, unknown>> => {
    const now = Date.now();
    if (snapshotCache && (now - snapshotCache.fetchedAt < 2200 || now < rpcCooldownUntil)) {
      proofMetrics.recordRpcRead(true);
      return snapshotCache.data;
    }
    if (snapshotInFlight) return snapshotInFlight;

    const env = loadEnv();
    const contractAddr = resolveContractAddress(env);
    const rpcUrl = env.MONAD_RPC_URL || DEFAULT_RPC_URL;
    if (!contractAddr) throw new Error("Kontrat adresi tanımlı değil");

    proofMetrics.recordRpcRead(false);
    snapshotInFlight = (async () => {
      try {
        const client = createMonadPublicClient(rpcUrl);
        const [snap, spSnap] = await Promise.all([
          client.readContract({
            address: contractAddr,
            abi: OCEAN_ABI,
            functionName: "getArenaSnapshot",
          }),
          client
            .readContract({
              address: contractAddr,
              abi: OCEAN_ABI,
              functionName: "getSponsorSnapshot",
            })
            .catch(() => null),
          probeMonadFinality(rpcUrl),
        ]);

        const roundId = Number(snap.currentRound);
        const currentBlock = snap.currentBlock;
        if (roundId !== trackedRoundId) {
          trackedRoundId = roundId;
          playerAgg.clear();
          recentEvents = [];
          totalRoundTx = 0;
          lastScannedBlock = currentBlock > 60n ? currentBlock - 60n : 0n;
        }

        // Incremental narrow-window log sync (<= 60 blocks per Monad RPC window limit)
        const fromBlk =
          lastScannedBlock > 0n
            ? currentBlock - lastScannedBlock > 60n
              ? currentBlock - 60n
              : lastScannedBlock + 1n
            : currentBlock > 60n
              ? currentBlock - 60n
              : 0n;

        if (fromBlk <= currentBlock) {
          try {
            const [logs, ecoLogs] = await Promise.all([
              client.getLogs({
                address: contractAddr,
                event: CHUNK_CLEANED_EVENT,
                args: { roundId: BigInt(roundId) },
                fromBlock: fromBlk,
                toBlock: currentBlock,
              }),
              client
                .getLogs({
                  address: contractAddr,
                  events: [
                    NATURE_FUND_ALLOCATED_EVENT,
                    PLATFORM_FEE_ALLOCATED_EVENT,
                    TOP_SPONSOR_CHANGED_EVENT,
                    VOLUNTARY_DONATION_EVENT,
                    REWARD_CLAIMED_EVENT,
                  ],
                  fromBlock: fromBlk,
                  toBlock: currentBlock,
                })
                .catch(() => []),
            ]);
            for (let i = 0; i < logs.length; i++) {
              const lg = logs[i];
              const p = (lg.args.player || "").toLowerCase();
              const units = Number(lg.args.appliedUnits || 0) + Number(lg.args.bonusUnits || 0);
              const done = Boolean(lg.args.completedChunk);
              const nm = (lg.args.name || "").trim() || `Operatör ${p.slice(2, 6)}`;
              const prev = playerAgg.get(p) ?? { name: nm, units: 0, chunks: 0, commits: 0 };
              prev.units += units;
              prev.commits += 1;
              if (done) prev.chunks += 1;
              if (lg.args.name) prev.name = nm;
              playerAgg.set(p, prev);
              totalRoundTx += 1;

              const evId = `${lg.transactionHash}-${lg.logIndex}`;
              if (!recentEvents.some((e) => e.id === evId)) {
                recentEvents.unshift({
                  id: evId,
                  chunkId: Number(lg.args.chunkId || 0),
                  coord: chunkCoordLabel(Number(lg.args.chunkId || 0)),
                  player: lg.args.player || "0x0",
                  name: nm,
                  units,
                  completedChunk: done,
                  txHash: lg.transactionHash,
                });
                recentEvents = recentEvents.slice(0, 8);
              }
            }
            for (let i = 0; i < ecoLogs.length; i++) {
              const elg = ecoLogs[i];
              const txHash = elg.transactionHash;
              if (!txHash) continue;
              if (elg.eventName === "NatureFundAllocated") {
                const args = elg.args as { roundId?: bigint; treasury?: string; amountWei?: bigint };
                const nPct = Math.round(Number(snap.natureFundBps) / 100);
                pushImpactEvent({
                  id: `${txHash}-auto_split`,
                  kind: "auto_split",
                  roundId: Number(args.roundId ?? 0n),
                  actor: args.treasury || snap.greenImpactTreasury,
                  amountMon: Number(formatEther(args.amountWei ?? 0n)).toFixed(4),
                  txHash,
                  label: `Otomatik %${nPct} Doğa Fonu Payı`,
                });
              } else if (elg.eventName === "TopSponsorChanged") {
                const args = elg.args as {
                  roundId?: bigint;
                  sponsor?: string;
                  sponsorName?: string;
                  sponsorTotalWei?: bigint;
                };
                pushImpactEvent({
                  id: `${txHash}-sponsor-${elg.logIndex}`,
                  kind: "auto_split",
                  roundId: Number(args.roundId ?? 0n),
                  actor: args.sponsor || "0x0",
                  amountMon: Number(formatEther(args.sponsorTotalWei ?? 0n)).toFixed(4),
                  txHash,
                  label: `Orta Direk Sponsoru: ${args.sponsorName || "Sponsor"}`,
                });
              } else if (elg.eventName === "VoluntaryDonation") {
                const args = elg.args as { roundId?: bigint; donor?: string; amountWei?: bigint; donateBps?: number };
                const bps = Number(args.donateBps ?? 0);
                const evId = `${txHash}-voluntary-${elg.logIndex}`;
                const donorAddr = (args.donor || "0x0").toLowerCase();
                const amt = args.amountWei ?? 0n;
                if (!seenDonationIds.has(evId) && amt > 0n && donorAddr.startsWith("0x")) {
                  seenDonationIds.add(evId);
                  const prevD = donorAgg.get(donorAddr) ?? { amountWei: 0n, count: 0, lastTxHash: txHash };
                  prevD.amountWei += amt;
                  prevD.count += 1;
                  prevD.lastTxHash = txHash;
                  donorAgg.set(donorAddr, prevD);
                }
                pushImpactEvent({
                  id: evId,
                  kind: "voluntary_donation",
                  roundId: Number(args.roundId ?? 0n),
                  actor: args.donor || "0x0",
                  amountMon: Number(formatEther(amt)).toFixed(4),
                  txHash,
                  label: bps > 0 ? `Kazanan Ekstra Bağışı (%${Math.round(bps / 100)})` : "Doğa Fonu Gönüllü Bağış",
                });
              } else if (elg.eventName === "RewardClaimed") {
                const args = elg.args as { roundId?: bigint; player?: string; netPayoutWei?: bigint; donatedWei?: bigint };
                pushImpactEvent({
                  id: `${txHash}-claim-${elg.logIndex}`,
                  kind: "winner_claim",
                  roundId: Number(args.roundId ?? 0n),
                  actor: args.player || "0x0",
                  amountMon: Number(formatEther(args.netPayoutWei ?? 0n)).toFixed(4),
                  extraMon: Number(formatEther(args.donatedWei ?? 0n)).toFixed(4),
                  txHash,
                  label: "Top 3 Ödül Çekimi",
                });
              }
            }
            lastScannedBlock = currentBlock;
          } catch {
            /* tolerate transient log rate limits */
          }
        }

        const chunkCleared = Array.from(snap.chunkCleared as readonly (number | bigint)[], (v) => Number(v));
        const chunkOwners = Array.from(snap.chunkOwners as readonly Address[], (a) => a);
        const totalClearedUnits = Number(snap.totalClearedUnits);
        const chunksCompleted = Number(snap.chunksCompleted);
        const cleanPercent = Math.min(
          100,
          Math.round((totalClearedUnits / TOTAL_ISLAND_UNITS) * 100)
        );

        const captains = Array.from(playerAgg.entries())
          .map(([addr, st]) => ({
            address: addr,
            name: st.name,
            units: st.units,
            chunks: st.chunks,
            commits: st.commits,
            rank: 0,
          }))
          .sort((a, b) => b.units - a.units || b.chunks - a.chunks || b.commits - a.commits)
          .map((c, idx) => ({ ...c, rank: idx + 1 }));

        const greenImpactTreasury = snap.greenImpactTreasury;
        const natureFundBps = Number(spSnap?.natureFundBps ?? snap.natureFundBps);
        const natureFundMon = Number(formatEther(snap.totalNatureFundWei)).toFixed(4);
        const platformTreasury = spSnap?.platformTreasury;
        const platformFeeBps = Number(spSnap?.platformFeeBps ?? 1000);
        const platformFeeMon = spSnap ? Number(formatEther(spSnap.totalPlatformFeeWei)).toFixed(4) : "0.0000";
        const topSponsor = spSnap?.topSponsor;
        const topSponsorMon = spSnap ? Number(formatEther(spSnap.topSponsorWei)).toFixed(3) : Number(formatEther(snap.bountyWei)).toFixed(3);
        const topSponsorName = (spSnap?.topSponsorName || "Monad Blitz").trim() || "Monad Blitz";
        const targetUnits = Number(spSnap?.targetUnits ?? 2000);
        const unlockProgressPct =
          targetUnits > 0 ? Math.min(100, Math.round((totalClearedUnits / targetUnits) * 100)) : 100;
        const voluntaryDonationsMon = Number(formatEther(snap.totalVoluntaryDonationsWei)).toFixed(4);
        const topDonors = Array.from(donorAgg.entries())
          .map(([addr, d]) => ({
            address: addr,
            name: playerAgg.get(addr)?.name ?? `Destekçi ${addr.slice(2, 6)}`,
            amountWei: d.amountWei,
            amountMon: Number(formatEther(d.amountWei)).toFixed(4),
            count: d.count,
            lastTxHash: d.lastTxHash,
          }))
          .sort((a, b) => (b.amountWei > a.amountWei ? 1 : b.amountWei < a.amountWei ? -1 : b.count - a.count))
          .slice(0, 8)
          .map(({ amountWei: _ignore, ...rest }, idx) => ({ ...rest, rank: idx + 1 }));

        const digest = `${roundId}:${Number(currentBlock)}:${totalClearedUnits}:${chunksCompleted}:${snap.lastTokenId}:${totalRoundTx}:${snap.totalNatureFundWei}:${snap.totalVoluntaryDonationsWei}:${spSnap?.topSponsorWei ?? 0n}:${topSponsorName}`;
        const formatted = {
          roundId,
          startBlock: Number(snap.startBlock),
          endBlock: Number(snap.endBlock),
          currentBlock: Number(currentBlock),
          bountyMon: Number(formatEther(snap.bountyWei)).toFixed(3),
          totalClearedUnits,
          totalIslandUnits: TOTAL_ISLAND_UNITS,
          chunksCompleted,
          cleanPercent,
          lastTokenId: Number(snap.lastTokenId),
          chunkCleared,
          chunkOwners,
          captains,
          topDonors,
          recentEvents,
          totalTxCount: totalRoundTx,
          greenImpactTreasury,
          natureFundBps,
          natureFundMon,
          platformTreasury,
          platformFeeBps,
          platformFeeMon,
          topSponsor,
          topSponsorMon,
          topSponsorName,
          targetUnits,
          unlockProgressPct,
          voluntaryDonationsMon,
          impactEvents,
          digest,
        };
        snapshotCache = { data: formatted, fetchedAt: Date.now() };
        return formatted;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/429|rate limit|too many/i.test(msg)) {
          rpcCooldownUntil = Date.now() + 3500;
        }
        if (snapshotCache) {
          return snapshotCache.data;
        }
        throw err;
      } finally {
        snapshotInFlight = null;
      }
    })();

    return snapshotInFlight;
  };

  // Shared server broadcaster pushes SSE frames to connected Stage/Play clients (zero redundant client polls)
  let lastBroadcastDigest = "";
  const timerSnap = setInterval(() => {
    if (sseClients.size === 0) return;
    void fetchCachedSnapshot()
      .then((snap) => {
        if (snap.digest !== lastBroadcastDigest) {
          lastBroadcastDigest = String(snap.digest);
          const msg = `event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`;
          for (const res of sseClients) res.write(msg);
        }
      })
      .catch(() => {});
  }, 1500);
  timerSnap.unref?.();

  const collectLiveScores = (): LiveScoreRecord[] => {
    const scoreMap = new Map<string, LiveScoreRecord>();
    for (const [addr, st] of playerAgg.entries()) {
      scoreMap.set(addr.toLowerCase(), {
        id: addr,
        name: st.name,
        units: st.units,
        chunks: st.chunks,
      });
    }
    for (const tel of telemetryMap.values()) {
      const k = tel.id.toLowerCase();
      const prev = scoreMap.get(k);
      if (!prev || tel.units > prev.units) {
        scoreMap.set(k, {
          id: tel.id,
          name: tel.name,
          color: tel.color,
          units: Math.max(prev?.units ?? 0, tel.units),
          chunks: prev?.chunks ?? 0,
        });
      }
    }
    return Array.from(scoreMap.values());
  };

  let roomTickCounter = 0;
  const timerRoom = setInterval(() => {
    const now = Date.now();
    roomTickCounter += 1;
    // Advance active lobby demo bots smoothly along the island when PLAYING
    if (roomManager.phase === "PLAYING") {
      let botIdx = 0;
      const botStamps: { x: number; z: number; r: number }[] = [];
      for (const p of roomManager.players.values()) {
        if (!p.isBot) continue;
        const ang = (now * 0.00055) + botIdx * 0.85;
        const rad = 22 + (botIdx % 4) * 14;
        const bx = Math.cos(ang) * rad;
        const bz = Math.sin(ang) * rad;
        const prevUnits = telemetryMap.get(p.id)?.units ?? 0;
        telemetryMap.set(p.id, {
          id: p.id,
          name: p.name,
          x: bx,
          z: bz,
          yaw: -ang,
          vx: -Math.sin(ang) * 4.8,
          vz: Math.cos(ang) * 4.8,
          speed: 4.8,
          vacuuming: true,
          overdrive: botIdx % 3 === 0,
          units: prevUnits + 2,
          color: p.color,
          updatedAt: now,
        });
        if (roomTickCounter % 4 === 0) {
          botStamps.push({ x: bx, z: bz, r: 1.6 });
        }
        botIdx++;
      }
      if (botStamps.length > 0) {
        pushCleanStamps(botStamps);
      }
    }
    const prevPhase = roomManager.phase;
    if (roomManager.tick(now, collectLiveScores())) {
      broadcastRoom();
      if (prevPhase === "PLAYING" && roomManager.phase === "PODIUM" && totalRoundTx > 0) {
        void executeOnChainFinalize(false).catch(() => {});
      }
    }
  }, 100);
  timerRoom.unref?.();

  const executeOnChainFinalize = async (
    allowEmpty = false
  ): Promise<{ ok: true; txHash: string; elapsedMs: number; settlement: RoundSettlementProof } | null> => {
    if (finalizeInFlight) return finalizeInFlight;
    const env = loadEnv();
    const pk = env.MONAD_PRIVATE_KEY as Hex | undefined;
    const contractAddr = resolveContractAddress(env);
    const rpcUrl = env.MONAD_RPC_URL || DEFAULT_RPC_URL;
    if (!pk || !contractAddr) {
      if (allowEmpty) throw new Error("Kontrat veya anahtar ayarlı değil");
      return null;
    }

    const run = enqueueHostTx(async () => {
      const client = createMonadPublicClient(rpcUrl);
      const snapBefore = await client.readContract({
        address: contractAddr,
        abi: OCEAN_ABI,
        functionName: "getArenaSnapshot",
      });
      const roundToFinalize = Number(snapBefore.currentRound);
      if (!allowEmpty && (snapBefore.totalClearedUnits === 0n || lastAutoFinalizedRound === roundToFinalize)) {
        return null;
      }

      const account = privateKeyToAccount(pk);
      const data = encodeFunctionData({ abi: OCEAN_ABI, functionName: "finalizeRound" });
      const [nonce, gasPrice, estFinalizeGas] = await Promise.all([
        client.getTransactionCount({ address: account.address, blockTag: "pending" }),
        client.getGasPrice(),
        client
          .estimateContractGas({
            address: contractAddr,
            abi: OCEAN_ABI,
            functionName: "finalizeRound",
            account: account.address,
          })
          .catch(() => null),
      ]);
      const rawLimit = estFinalizeGas ? (estFinalizeGas * 115n) / 100n : 3_200_000n;
      const finalizeGasLimit =
        rawLimit < 250_000n ? 250_000n : rawLimit > 4_500_000n ? 4_500_000n : rawLimit;

      const start = Date.now();
      const signedTx = await account.signTransaction({
        chainId: monadTestnet.id,
        to: contractAddr,
        data,
        nonce,
        gas: finalizeGasLimit,
        maxFeePerGas: gasPrice + 2_000_000_000n,
        maxPriorityFeePerGas: 2_000_000_000n,
      });
      const { json: rJson } = await sendRawTxSyncWithFallback(rpcUrl, signedTx, 12_000, 1);
      if (rJson.error || !rJson.result || rJson.result.status === "0x0") {
        hostPendingNonce = null;
        throw new Error(rJson.error?.message || "Finalize hatası");
      }

      const elapsedMs = Date.now() - start;
      const finalizedBlockNum = rJson.result.blockNumber
        ? Number.parseInt(rJson.result.blockNumber, 16)
        : null;
      const txHash = rJson.result.transactionHash;
      proofMetrics.recordTxSample({
        kind: "finalize",
        elapsedMs,
        blockNumber: finalizedBlockNum,
        sender: account.address,
        txHash,
        gasLimit: Number(finalizeGasLimit),
        estimatedGas: estFinalizeGas ? Number(estFinalizeGas) : undefined,
        reverted: false,
      });
      broadcastMetrics();
      let logs = rJson.result.logs;
      if (!Array.isArray(logs) || logs.length === 0) {
        const receipt = await client.getTransactionReceipt({ hash: txHash }).catch(() => null);
        logs = receipt?.logs?.map((l) => ({ address: l.address, data: l.data, topics: l.topics as Hex[] })) ?? [];
      }

      let finalizedRound = roundToFinalize;
      let mvp: string = account.address;
      let poolWei = 0n;
      let natureShareWei = 0n;
      let winnerShareWei = 0n;
      let platformShareWei = 0n;
      let decodedFinalized = false;

      for (const l of logs) {
        try {
          if (l.topics.length === 0) continue;
          const parsed = decodeEventLog({
            abi: [ROUND_FINALIZED_EVENT, NATURE_FUND_ALLOCATED_EVENT, PLATFORM_FEE_ALLOCATED_EVENT],
            data: l.data,
            topics: l.topics as [Hex, ...Hex[]],
          });
          if (parsed.eventName === "RoundFinalized") {
            finalizedRound = Number(parsed.args.roundId);
            mvp = parsed.args.mvp;
            poolWei = parsed.args.poolWei;
            natureShareWei = parsed.args.natureShareWei;
            winnerShareWei = parsed.args.winnerPrizeWei;
            decodedFinalized = true;
          } else if (parsed.eventName === "PlatformFeeAllocated") {
            platformShareWei = parsed.args.amountWei;
          }
        } catch {
          /* ignore Transfer or unrelated logs */
        }
      }

      if (!decodedFinalized) {
        const [rs, spRs] = await Promise.all([
          client.readContract({
            address: contractAddr,
            abi: OCEAN_ABI,
            functionName: "roundSummaries",
            args: [BigInt(roundToFinalize)],
          }),
          client
            .readContract({
              address: contractAddr,
              abi: OCEAN_ABI,
              functionName: "roundSponsorStates",
              args: [BigInt(roundToFinalize)],
            })
            .catch(() => null),
        ]);
        poolWei = rs[3];
        natureShareWei = rs[4];
        winnerShareWei = rs[5];
        mvp = rs[10];
        if (spRs) platformShareWei = spRs[0];
      }

      const spBefore = await client
        .readContract({
          address: contractAddr,
          abi: OCEAN_ABI,
          functionName: "getSponsorSnapshot",
        })
        .catch(() => null);

      const settlement: RoundSettlementProof = {
        roundId: finalizedRound,
        txHash,
        mvp,
        poolMon: Number(formatEther(poolWei)).toFixed(4),
        natureShareMon: Number(formatEther(natureShareWei)).toFixed(4),
        winnerShareMon: Number(formatEther(winnerShareWei)).toFixed(4),
        platformShareMon: Number(formatEther(platformShareWei)).toFixed(4),
        topSponsorName: spBefore?.topSponsorName || "Monad Blitz",
        greenImpactTreasury: snapBefore.greenImpactTreasury,
        timestamp: Date.now(),
      };

      lastAutoFinalizedRound = finalizedRound;
      hostPendingNonce = null;
      snapshotCache = null;

      if (natureShareWei > 0n) {
        const nPct = Math.round(Number(snapBefore.natureFundBps) / 100);
        pushImpactEvent({
          id: `${txHash}-auto_split`,
          kind: "auto_split",
          roundId: finalizedRound,
          actor: snapBefore.greenImpactTreasury,
          amountMon: settlement.natureShareMon,
          txHash,
          label: `Otomatik %${nPct} Doğa Fonu Payı`,
        });
      }

      roomManager.setLastSettlement(settlement);
      broadcastRoom();
      void fetchCachedSnapshot()
        .then((snap) => {
          lastBroadcastDigest = String(snap.digest);
          const msg = `event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`;
          for (const res of sseClients) res.write(msg);
        })
        .catch(() => {});

      return { ok: true as const, txHash, elapsedMs: Date.now() - start, settlement };
    });

    finalizeInFlight = run.finally(() => {
      finalizeInFlight = null;
    });
    return finalizeInFlight;
  };

  const timerKeepalive = setInterval(() => {
    if (sseClients.size === 0) return;
    for (const res of sseClients) res.write(": ping\n\n");
  }, 4000);
  timerKeepalive.unref?.();

  const timerTel = setInterval(() => {
    if (sseClients.size === 0) return;
    const now = Date.now();
    for (const [k, v] of telemetryMap.entries()) {
      if (now - v.updatedAt > 9000) telemetryMap.delete(k);
    }
    const msg = `event: telemetry\ndata: ${JSON.stringify({ runners: Array.from(telemetryMap.values()) })}\n\n`;
    for (const res of sseClients) res.write(msg);
  }, 140);
  timerTel.unref?.();

  return async function apiMiddleware(
    req: httpNode.IncomingMessage,
    res: httpNode.ServerResponse,
    next?: () => void
  ): Promise<boolean> {
    const urlPath = (req.url || "/").split("?")[0];
    const reqEnv = loadEnv();
    maybeAttachHostCookie(req, res, reqEnv);

    if (urlPath === "/healthz") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true, contractAddress: resolveContractAddress(reqEnv) || null }));
      return true;
    }

    if (urlPath === "/api/info") {
      const lanIp = detectLanIp();
      const port = process.env.PORT || "5180";
      const liveTunnelUrl = (await resolveLiveTunnelUrl()) || resolvePublicOrigin(req);
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          contractAddress: resolveContractAddress(reqEnv) || "",
          tunnelUrl: liveTunnelUrl,
          lanUrl: lanIp ? `http://${lanIp}:${port}` : null,
          isHostAllowed: isHostAuthorized(req, reqEnv),
        })
      );
      return true;
    }

    if (urlPath === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders?.();
      // 2KB comment prelude flushes Cloudflare/proxy buffers immediately to mobile Safari
      res.write(`: open ${" ".repeat(2048)}\n\n`);
      sseClients.add(res);
      res.write(`event: room\ndata: ${JSON.stringify(roomManager.getPublicState())}\n\n`);
      const env = loadEnv();
      const lanIp = detectLanIp();
      const port = process.env.PORT || "5180";
      const publicOrigin = resolvePublicOrigin(req);
      void resolveLiveTunnelUrl()
        .then((liveTunnelUrl) => {
          if (!sseClients.has(res)) return;
          res.write(
            `event: info\ndata: ${JSON.stringify({
              contractAddress: resolveContractAddress(env) || "",
              tunnelUrl: liveTunnelUrl || publicOrigin,
              lanUrl: lanIp ? `http://${lanIp}:${port}` : null,
              isHostAllowed: isHostAuthorized(req, env),
            })}\n\n`
          );
          res.write(
            `event: metrics\ndata: ${JSON.stringify(
              proofMetrics.getSummary({
                sseClientCount: sseClients.size,
                finalityProbe,
                contractAddress: resolveContractAddress(env) || "",
              })
            )}\n\n`
          );
        })
        .catch(() => {});
      if (liveCleanStamps.length > 0) {
        res.write(`event: clean-stamps\ndata: ${JSON.stringify({ stamps: liveCleanStamps, full: true })}\n\n`);
      }
      void fetchCachedSnapshot()
        .then((snap) => res.write(`event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`))
        .catch(() => {});
      req.on("close", () => sseClients.delete(res));
      return true;
    }

    if (urlPath === "/api/proof-metrics") {
      const env = loadEnv();
      const rpcUrl = env.MONAD_RPC_URL || DEFAULT_RPC_URL;
      await probeMonadFinality(rpcUrl);
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.end(
        JSON.stringify(
          proofMetrics.getSummary({
            sseClientCount: sseClients.size,
            finalityProbe,
            contractAddress: resolveContractAddress(env) || "",
          })
        )
      );
      return true;
    }

    if (urlPath === "/api/client-metric") {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end();
        return true;
      }
      try {
        const body = await readJsonBody(req);
        const txHash = typeof body.txHash === "string" && /^0x[0-9a-fA-F]{64}$/.test(body.txHash)
          ? body.txHash
          : undefined;
        const elapsedMs = Number(body.elapsedMs);
        const rawKind = typeof body.kind === "string" ? body.kind : "commit";
        const kind = (["commit", "claim", "donate", "bounty"].includes(rawKind) ? rawKind : "commit") as
          | "commit"
          | "claim"
          | "donate"
          | "bounty";
        if (!txHash || !Number.isFinite(elapsedMs) || elapsedMs <= 0 || elapsedMs > 60_000) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Geçersiz işlem metriği" }));
          return true;
        }
        proofMetrics.recordTxSample({
          kind,
          txHash,
          elapsedMs,
          blockNumber: typeof body.blockNumber === "number" ? body.blockNumber : null,
          chunkId: typeof body.chunkId === "number" ? body.chunkId : undefined,
          sender: typeof body.sender === "string" ? body.sender : undefined,
          gasLimit: typeof body.gasLimit === "number" ? body.gasLimit : undefined,
          estimatedGas: typeof body.estimatedGas === "number" ? body.estimatedGas : undefined,
          reverted: Boolean(body.reverted),
        });
        broadcastMetrics();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true }));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Geçersiz istek" }));
      }
      return true;
    }

    if (urlPath === "/api/player-payout") {
      try {
        const parsed = new URL(req.url || "/api/player-payout", "http://localhost");
        const addr = parsed.searchParams.get("address") || "";
        if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Geçersiz adres" }));
          return true;
        }
        const roundsParam = parsed.searchParams.get("rounds") || "";
        const rounds = Array.from(
          new Set(
            roundsParam
              .split(",")
              .map((s) => Number(s.trim()))
              .filter((n) => Number.isInteger(n) && n > 0)
          )
        ).slice(0, 4);

        const cacheKey = `${addr.toLowerCase()}:${rounds.join(",")}`;
        const cached = payoutCache.get(cacheKey);
        if (cached && Date.now() - cached.fetchedAt < 2000) {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(cached.payload));
          return true;
        }

        const env = loadEnv();
        const contractAddr = resolveContractAddress(env);
        const rpcUrl = env.MONAD_RPC_URL || DEFAULT_RPC_URL;
        if (!contractAddr) throw new Error("Kontrat ayarlı değil");

        const client = createMonadPublicClient(rpcUrl);
        const [balWei, ...claims] = await Promise.all([
          client.getBalance({ address: addr as Address, blockTag: "finalized" }),
          ...rounds.map((r) =>
            client
              .readContract({
                address: contractAddr,
                abi: OCEAN_ABI,
                functionName: "claimableOf",
                args: [BigInt(r), addr as Address],
              })
              .catch(() => 0n)
          ),
        ]);

        let claimableRound: number | null = null;
        let claimableWei = 0n;
        for (let i = 0; i < rounds.length; i++) {
          if ((claims[i] ?? 0n) > 0n) {
            claimableRound = rounds[i];
            claimableWei = claims[i] ?? 0n;
            break;
          }
        }
        const payload = {
          address: addr,
          balanceMon: Number(formatEther(balWei)).toFixed(4),
          claimableRound,
          claimableMon: Number(formatEther(claimableWei)).toFixed(4),
        };
        payoutCache.set(cacheKey, { fetchedAt: Date.now(), payload });
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(payload));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    if (urlPath === "/api/passport" || urlPath === "/api/passport/issue") {
      try {
        const env = loadEnv();
        const contractAddr = resolveContractAddress(env);
        const rpcUrl = env.MONAD_RPC_URL || DEFAULT_RPC_URL;
        if (!contractAddr) throw new Error("Kontrat ayarlı değil");

        let addr = "";
        if (urlPath === "/api/passport") {
          const parsed = new URL(req.url || "/api/passport", "http://localhost");
          addr = parsed.searchParams.get("address") || "";
        } else {
          if (req.method !== "POST") {
            res.statusCode = 405;
            res.end();
            return true;
          }
          const body = await readJsonBody(req);
          addr = typeof body.address === "string" ? body.address : "";
        }

        if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Geçersiz cüzdan adresi" }));
          return true;
        }

        const addrLower = addr.toLowerCase();
        const snap = await fetchCachedSnapshot().catch(() => null);
        const currentRound = Number((snap as { roundId?: number } | null)?.roundId ?? 1);
        const client = createMonadPublicClient(rpcUrl);
        const [onChainPlayer, lifetimeTier] = await Promise.all([
          client
            .readContract({
              address: contractAddr,
              abi: OCEAN_ABI,
              functionName: "players",
              args: [BigInt(currentRound), addr as Address],
            })
            .catch(() => null),
          client
            .readContract({
              address: contractAddr,
              abi: OCEAN_ABI,
              functionName: "getActivityTier",
              args: [addr as Address],
            })
            .catch(() => null),
        ]);

        const agg = playerAgg.get(addrLower);
        const don = donorAgg.get(addrLower);
        const roundUnits = onChainPlayer ? Number(onChainPlayer[0] + onChainPlayer[1]) : 0;
        const roundCommits = onChainPlayer ? Number(onChainPlayer[2]) : 0;
        const roundChunks = onChainPlayer ? Number(onChainPlayer[3]) : 0;
        const lifeUnits = lifetimeTier ? Number(lifetimeTier[1]) : 0;
        const lifeChunks = lifetimeTier ? Number(lifetimeTier[2]) : 0;
        const lifeCommits = lifetimeTier ? Number(lifetimeTier[3]) : 0;
        const lifeDonatedWei = lifetimeTier ? BigInt(lifetimeTier[4]) : 0n;

        const evaluation = evaluateEcoPassport({
          address: addr as Address,
          cleanedUnits: Math.max(agg?.units ?? 0, roundUnits, lifeUnits),
          chunksCompleted: Math.max(agg?.chunks ?? 0, roundChunks, lifeChunks),
          commits: Math.max(agg?.commits ?? 0, roundCommits, lifeCommits),
          donatedWei: (don?.amountWei ?? 0n) > lifeDonatedWei ? (don?.amountWei ?? 0n) : lifeDonatedWei,
          isRoundWinner: roomManager.lastSettlement?.mvp?.toLowerCase() === addrLower,
        });

        if (urlPath === "/api/passport") {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(evaluation));
          return true;
        }

        if (!evaluation.eligible) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              error: "Eko-Katkı Karnesi için adada en az 100 birim temizlik veya Doğa Fonu desteği gerekir.",
              evaluation,
            })
          );
          return true;
        }

        const pk = env.MONAD_PRIVATE_KEY as Hex | undefined;
        if (!pk) throw new Error("MONAD_PRIVATE_KEY ayarlı değil");
        const signerAccount = privateKeyToAccount(pk);
        const nextNonce = (passportNonces.get(addrLower) ?? 0n) + 1n;
        passportNonces.set(addrLower, nextNonce);
        const proof = await signEcoPassportClaim(signerAccount, contractAddr, evaluation, nextNonce);
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, proof }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    if (urlPath === "/api/room") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.end(JSON.stringify(roomManager.getPublicState()));
      return true;
    }

    if (urlPath === "/api/room/join") {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end();
        return true;
      }
      try {
        const body = await readJsonBody(req);
        const pin = typeof body.pin === "string" ? body.pin : "";
        const id = typeof body.id === "string" ? body.id : "";
        const name = typeof body.name === "string" ? body.name : "Operatör";
        const color = typeof body.color === "string" ? body.color : "#eab308";
        const avatarId = Number(body.avatarId) || 0;
        const externalWallet = typeof body.externalWallet === "string" ? body.externalWallet : undefined;
        if (!id) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Oyuncu kimliği eksik" }));
          return true;
        }
        const joined = roomManager.joinRoom(pin, { id, name, color, avatarId, externalWallet });
        if (!joined.ok) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: joined.error }));
          return true;
        }
        broadcastRoom();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, room: joined.room }));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Geçersiz istek" }));
      }
      return true;
    }

    if (urlPath.startsWith("/api/room/")) {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end();
        return true;
      }
      const env = loadEnv();
      if (!isHostAuthorized(req, env)) {
        res.statusCode = 403;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: "Yalnızca oda yöneticisi" }));
        return true;
      }
      const body = await readJsonBody(req).catch(() => ({}));
      if (urlPath === "/api/room/create") {
        const dur = typeof body.durationSec === "number" ? body.durationSec : undefined;
        const state = roomManager.createRoom(dur);
        resetLiveCleanStamps();
        broadcastRoom();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, room: state }));
        return true;
      }
      if (urlPath === "/api/room/kick") {
        const pid = typeof body.id === "string" ? body.id : "";
        const state = roomManager.kickPlayer(pid);
        telemetryMap.delete(pid);
        broadcastRoom();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, room: state }));
        return true;
      }
      if (urlPath === "/api/room/settings") {
        const state = roomManager.setSettings({
          locked: typeof body.locked === "boolean" ? body.locked : undefined,
          roundDurationSec: typeof body.roundDurationSec === "number" ? body.roundDurationSec : undefined,
        });
        broadcastRoom();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, room: state }));
        return true;
      }
      if (urlPath === "/api/room/add-bots") {
        const cnt = typeof body.count === "number" ? body.count : 8;
        roomManager.addDemoBots(cnt);
        broadcastRoom();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, room: roomManager.getPublicState() }));
        return true;
      }
      if (urlPath === "/api/room/start") {
        const state = roomManager.startCountdown(Date.now());
        resetLiveCleanStamps();
        broadcastRoom();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, room: state }));
        return true;
      }
      if (urlPath === "/api/room/finish") {
        const state = roomManager.finishMatch(collectLiveScores(), Date.now());
        broadcastRoom();
        if (totalRoundTx > 0) {
          void executeOnChainFinalize(false).catch(() => {});
        }
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, room: state }));
        return true;
      }
      if (urlPath === "/api/room/reset") {
        const keepPlayers = Boolean(body.keepPlayers);
        const state = roomManager.resetToLobby({ keepPlayers, newPin: !keepPlayers });
        resetLiveCleanStamps();
        broadcastRoom();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, room: state }));
        return true;
      }
    }

    if (urlPath === "/api/snapshot") {
      try {
        const snap = await fetchCachedSnapshot();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(snap));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    if (urlPath === "/api/telemetry") {
      const now = Date.now();
      for (const [k, v] of telemetryMap.entries()) {
        if (now - v.updatedAt > 9000) telemetryMap.delete(k);
      }
      if (req.method === "GET") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ runners: Array.from(telemetryMap.values()) }));
        return true;
      }
      if (req.method === "DELETE") {
        telemetryMap.clear();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true }));
        return true;
      }
      if (req.method === "POST") {
        try {
          const body = await readJsonBody(req);
          const entries = Array.isArray(body.runners)
            ? (body.runners as Record<string, unknown>[])
            : [body];
          for (const item of entries) {
            const id = typeof item.id === "string" ? item.id : "";
            if (!id) continue;
            telemetryMap.set(id, {
              id,
              name: typeof item.name === "string" ? item.name.slice(0, 18) : "Operatör",
              x: Number(item.x) || 0,
              z: Number(item.z) || 0,
              yaw: Number(item.yaw) || 0,
              vx: Number(item.vx) || 0,
              vz: Number(item.vz) || 0,
              speed: Number(item.speed) || 0,
              vacuuming: Boolean(item.vacuuming),
              overdrive: Boolean(item.overdrive),
              units: Number(item.units) || 0,
              color: typeof item.color === "string" ? item.color : "#eab308",
              updatedAt: now,
            });
          }
          const senderId = typeof body.id === "string" ? body.id.toLowerCase() : undefined;
          if (Array.isArray(body.stamps) && body.stamps.length > 0) {
            pushCleanStamps(
              (body.stamps as Record<string, unknown>[]).slice(0, 24).map((s) => ({
                x: Number(s.x) || 0,
                z: Number(s.z) || 0,
                r: Number(s.r) || 1.55,
                sender: senderId,
              }))
            );
          } else if (Boolean(body.vacuuming) && senderId) {
            const px = Number(body.x) || 0;
            const pz = Number(body.z) || 0;
            const pyaw = Number(body.yaw) || 0;
            pushCleanStamps([
              { x: px + Math.sin(pyaw) * 1.8, z: pz + Math.cos(pyaw) * 1.8, r: 1.65, sender: senderId },
            ]);
          }
          let nearby: TelemetryEntry[] = [];
          if (!Array.isArray(body.runners) && typeof body.id === "string") {
            const px = Number(body.x) || 0;
            const pz = Number(body.z) || 0;
            const selfId = body.id.toLowerCase();
            nearby = Array.from(telemetryMap.values())
              .filter((r) => r.id.toLowerCase() !== selfId)
              .sort((a, b) => (a.x - px) ** 2 + (a.z - pz) ** 2 - ((b.x - px) ** 2 + (b.z - pz) ** 2))
              .slice(0, 20);
          }
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: true, count: telemetryMap.size, runners: nearby }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: "Invalid JSON" }));
        }
        return true;
      }
      res.statusCode = 405;
      res.end();
      return true;
    }

    if (urlPath === "/api/host-balance") {
      try {
        const env = loadEnv();
        if (!isHostAuthorized(req, env)) {
          res.statusCode = 403;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Yalnızca yönetici" }));
          return true;
        }
        const pk = env.MONAD_PRIVATE_KEY as Hex | undefined;
        const contractAddr = resolveContractAddress(env);
        const rpcUrl = env.MONAD_RPC_URL || DEFAULT_RPC_URL;
        if (!pk) throw new Error("MONAD_PRIVATE_KEY ayarlı değil");
        const client = createMonadPublicClient(rpcUrl);
        const hostAccount = privateKeyToAccount(pk);
        const [hostWei, contractWei] = await Promise.all([
          client.getBalance({ address: hostAccount.address, blockTag: "latest" }),
          contractAddr
            ? client.getBalance({ address: contractAddr, blockTag: "latest" })
            : Promise.resolve(0n),
        ]);
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            address: hostAccount.address,
            balanceMon: Number(formatEther(hostWei)).toFixed(4),
            contractBountyMon: Number(formatEther(contractWei)).toFixed(4),
          })
        );
      } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    if (urlPath === "/api/host-faucet") {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end();
        return true;
      }
      try {
        const env = loadEnv();
        if (!isHostAuthorized(req, env)) {
          res.statusCode = 403;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Yalnızca yönetici" }));
          return true;
        }
        const pk = env.MONAD_PRIVATE_KEY as Hex | undefined;
        const rpcUrl = env.MONAD_RPC_URL || DEFAULT_RPC_URL;
        if (!pk) throw new Error("MONAD_PRIVATE_KEY ayarlı değil");
        const hostAccount = privateKeyToAccount(pk);

        const fRes = await fetch("https://agents.devnads.com/v1/faucet", {
          method: "POST",
          headers: { "Content-Type": "application/json", "User-Agent": "PatchZeroArena/1.0" },
          body: JSON.stringify({ chainId: 10143, address: hostAccount.address }),
        });
        const fJson = (await fRes.json().catch(() => ({}))) as {
          txHash?: string;
          message?: string;
          error?: string;
          detail?: string;
        };
        const client = createMonadPublicClient(rpcUrl);
        const hostWei = await client.getBalance({ address: hostAccount.address, blockTag: "latest" });
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            ok: fRes.ok && Boolean(fJson.txHash),
            txHash: fJson.txHash || null,
            message: fJson.txHash
              ? "+1.0000 MON alındı"
              : fJson.message || fJson.error || fJson.detail || "Günlük limit dolmuş olabilir",
            balanceMon: Number(formatEther(hostWei)).toFixed(4),
          })
        );
      } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    if (urlPath === "/api/drip") {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end();
        return true;
      }
      try {
        const body = await readJsonBody(req);
        const to = typeof body.address === "string" ? body.address : "";
        if (!/^0x[0-9a-fA-F]{40}$/.test(to)) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Geçersiz adres" }));
          return true;
        }
        const env = loadEnv();
        const spawnSlot = getSpawnSlot(to);
        if (env.DISABLE_DRIP === "1") {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: true, alreadyFunded: true, dryRun: true, elapsedMs: 0, spawnSlot }));
          return true;
        }
        const pk = env.MONAD_PRIVATE_KEY as Hex | undefined;
        const rpcUrl = env.MONAD_RPC_URL || DEFAULT_RPC_URL;
        if (!pk) throw new Error("MONAD_PRIVATE_KEY bulunamadı");

        const client = createMonadPublicClient(rpcUrl);
        const hostAccount = privateKeyToAccount(pk);
        const finalizedBal = await client.getBalance({ address: to as Address, blockTag: "finalized" });

        if (finalizedBal >= parseEther("0.04")) {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: true, alreadyFunded: true, elapsedMs: 0, spawnSlot }));
          return true;
        }

        const start = Date.now();
        const txHash = await enqueueHostTx(async () => {
          try {
            const [nonce, gasPrice] = await Promise.all([
              hostPendingNonce === null
                ? client.getTransactionCount({ address: hostAccount.address, blockTag: "pending" })
                : Promise.resolve(hostPendingNonce),
              client.getGasPrice(),
            ]);
            hostPendingNonce = nonce + 1;
            const signedTx = await hostAccount.signTransaction({
              chainId: monadTestnet.id,
              to: to as Address,
              value: parseEther("0.08"),
              nonce,
              gas: 21_000n,
              maxFeePerGas: gasPrice + 2_000_000_000n,
              maxPriorityFeePerGas: 2_000_000_000n,
            });
            const { ok: dOk, status: dStatus, json: rJson } = await sendRawTxSyncWithFallback(
              rpcUrl,
              signedTx,
              10_000,
              nonce + 1
            );
            if (!dOk || !rJson.result || rJson.result.status === "0x0") {
              hostPendingNonce = null;
              throw new Error(rJson.error?.message || `Faucet RPC hatası (HTTP ${dStatus})`);
            }
            return rJson.result.transactionHash;
          } catch (err) {
            hostPendingNonce = null;
            throw err;
          }
        });

        for (let attempt = 0; attempt < 12; attempt++) {
          const finBal = await client.getBalance({ address: to as Address, blockTag: "finalized" });
          if (finBal >= parseEther("0.04")) break;
          await new Promise((r) => setTimeout(r, 350));
        }

        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, txHash, elapsedMs: Date.now() - start, spawnSlot }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    if (urlPath === "/api/swarm-burst") {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end();
        return true;
      }
      try {
        const env = loadEnv();
        if (!isHostAuthorized(req, env)) {
          res.statusCode = 403;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Yalnızca sahne yöneticisi" }));
          return true;
        }
        const body = await readJsonBody(req);
        const count = Math.max(4, Math.min(16, Number(body.count) || 12));
        const pk = env.MONAD_PRIVATE_KEY as Hex | undefined;
        const contractAddr = resolveContractAddress(env);
        const rpcUrl = env.MONAD_RPC_URL || DEFAULT_RPC_URL;
        if (!pk || !contractAddr) throw new Error("Kontrat veya anahtar ayarlı değil");

        const client = createMonadPublicClient(rpcUrl);
        const hostAccount = privateKeyToAccount(pk);

        // Derive independent EOA wallets for true multi-sender OCC parallelism
        const swarmAccounts = Array.from({ length: count }, (_, idx) => {
          const derivedPk = keccak256(toBytes(`${pk}:patchzero-swarm-v6:${idx}`));
          return privateKeyToAccount(derivedPk);
        });

        const minBotWei = parseEther("0.045");
        const balances = await Promise.all(
          swarmAccounts.map((acc) => client.getBalance({ address: acc.address, blockTag: "finalized" }))
        );
        const unfunded = swarmAccounts.filter((_, i) => balances[i] < minBotWei);

        if (unfunded.length > 0) {
          await enqueueHostTx(async () => {
            const gasP = await client.getGasPrice();
            for (let j = 0; j < unfunded.length; j++) {
              const acc = unfunded[j];
              const nonce = await client.getTransactionCount({
                address: hostAccount.address,
                blockTag: "finalized",
              });
              const signed = await hostAccount.signTransaction({
                chainId: monadTestnet.id,
                to: acc.address,
                value: parseEther("0.08"),
                nonce,
                gas: 21_000n,
                maxFeePerGas: gasP + 2_000_000_000n,
                maxPriorityFeePerGas: 2_000_000_000n,
              });
              const { ok: fOk, status: fStatus, json: fJson } = await sendRawTxSyncWithFallback(
                rpcUrl,
                signed,
                10_000,
                j + 1
              );
              if (!fOk || !fJson.result || fJson.result.status === "0x0") {
                const errMsg = fJson.error?.message || `HTTP ${fStatus}`;
                throw new Error(`Swarm bot #${j} fonlanamadı: ${errMsg}`);
              }

              const botDeadline = Date.now() + 8_000;
              let finalizedOk = false;
              while (Date.now() < botDeadline) {
                const bal = await client.getBalance({ address: acc.address, blockTag: "finalized" });
                if (bal >= minBotWei) {
                  finalizedOk = true;
                  break;
                }
                await new Promise((r) => setTimeout(r, 400));
              }
              if (!finalizedOk) {
                throw new Error(`Swarm bot #${j} finalized bakiye bekleme süresi doldu`);
              }
            }
            hostPendingNonce = null;
          });
        }

        // Send N concurrent transactions from N distinct EOAs walking disjoint adjacent row paths (Chebyshev dist <= 1)
        const swarmChunkIds = swarmAccounts.map((_, idx) => {
          const prevPos = swarmBotPathIndex.get(idx);
          const pos = prevPos === undefined ? 0 : (prevPos + 1) % 30;
          swarmBotPathIndex.set(idx, pos);
          const col = pos < 16 ? pos : 30 - pos;
          return idx * 16 + col;
        });

        const [nonces, gasPrice, estSwarmGas] = await Promise.all([
          Promise.all(
            swarmAccounts.map((acc) => client.getTransactionCount({ address: acc.address, blockTag: "pending" }))
          ),
          client.getGasPrice(),
          client
            .estimateContractGas({
              address: contractAddr,
              abi: OCEAN_ABI,
              functionName: "commitCleanup",
              args: [swarmChunkIds[0], 250, "Bot-1"],
              account: swarmAccounts[0].address,
            })
            .catch(() => null),
        ]);

        const start = Date.now();
        const results = await Promise.all(
          swarmAccounts.map(async (acc, idx) => {
            const chunkId = swarmChunkIds[idx];
            const ang = (idx / count) * Math.PI * 2;
            const rx = Math.cos(ang) * 42;
            const rz = Math.sin(ang) * 42;
            telemetryMap.set(acc.address, {
              id: acc.address,
              name: `Bot-${idx + 1}`,
              x: rx,
              z: rz,
              yaw: ang + Math.PI / 2,
              vx: -Math.sin(ang) * 4.5,
              vz: Math.cos(ang) * 4.5,
              speed: 4.5,
              vacuuming: true,
              overdrive: idx % 3 === 0,
              units: 250,
              color: "#eab308",
              updatedAt: Date.now(),
            });

            const data = encodeFunctionData({
              abi: OCEAN_ABI,
              functionName: "commitCleanup",
              args: [chunkId, 250, `Bot-${idx + 1}`],
            });
            const botLower = acc.address.toLowerCase();
            const botGas = warmSwarmBots.has(botLower) ? 155_000n : 205_000n;
            const signed = await acc.signTransaction({
              chainId: monadTestnet.id,
              to: contractAddr,
              data,
              nonce: nonces[idx],
              gas: botGas,
              maxFeePerGas: gasPrice + 2_000_000_000n,
              maxPriorityFeePerGas: 2_000_000_000n,
            });
            const txStart = Date.now();
            const { ok: rOk, status: rStatus, json: rJson } = await sendRawTxSyncWithFallback(
              rpcUrl,
              signed,
              10_000,
              idx + 1
            );
            if (rOk && rJson.result && rJson.result.status !== "0x0") {
              const blockNum = rJson.result.blockNumber
                ? parseInt(rJson.result.blockNumber, 16)
                : null;
              warmSwarmBots.add(botLower);
              proofMetrics.recordTxSample({
                kind: "swarm_commit",
                elapsedMs: Date.now() - txStart,
                blockNumber: blockNum,
                sender: acc.address,
                chunkId,
                txHash: rJson.result.transactionHash,
                gasLimit: Number(botGas),
                estimatedGas: idx === 0 && estSwarmGas ? Number(estSwarmGas) : undefined,
                reverted: false,
              });
              return {
                ok: true,
                txHash: rJson.result.transactionHash,
                blockNumber: blockNum,
                error: null as string | null,
              };
            }
            if (rJson.result?.status === "0x0" && rJson.result.transactionHash) {
              proofMetrics.recordTxSample({
                kind: "swarm_commit",
                elapsedMs: Date.now() - txStart,
                blockNumber: rJson.result.blockNumber
                  ? parseInt(rJson.result.blockNumber, 16)
                  : null,
                sender: acc.address,
                chunkId,
                txHash: rJson.result.transactionHash,
                gasLimit: Number(botGas),
                reverted: true,
              });
            }
            const lastErr =
              rJson.error?.message ||
              (rJson.result?.status === "0x0" ? "Tx reverted (0x0)" : `HTTP ${rStatus}`);
            return { ok: false, blockNumber: null, txHash: null, error: lastErr };
          })
        );

        snapshotCache = null;
        broadcastMetrics();
        const confirmed = results.filter((r) => r.ok);
        const errors = results.map((r) => r.error).filter((e): e is string => Boolean(e));
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            ok: true,
            confirmed: confirmed.length,
            attempted: count,
            elapsedMs: Date.now() - start,
            txHashes: confirmed.map((r) => r.txHash),
            blockNumbers: Array.from(new Set(confirmed.map((r) => r.blockNumber).filter(Boolean))),
            errors,
          })
        );
      } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    if (urlPath === "/api/host-action") {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end();
        return true;
      }
      try {
        const env = loadEnv();
        if (!isHostAuthorized(req, env)) {
          res.statusCode = 403;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Yalnızca sahne yöneticisi" }));
          return true;
        }
        const result = await executeOnChainFinalize(true);
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(result));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    if (urlPath.startsWith("/api/")) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: `API route not found: ${urlPath}` }));
      return true;
    }

    if (next) {
      next();
    }
    return false;
  };
}
