import { describe, expect, it } from "vitest";
import { verifyTypedData, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  ECO_PASSPORT_TYPES,
  evaluateEcoPassport,
  getEcoPassportDomain,
  signEcoPassportClaim,
} from "../passportEngine";
import { ProofMetricsStore } from "../proofMetrics";

const PLAYER_ADDR = "0x1111111111111111111111111111111111111111" as Address;
const CONTRACT_ADDR = "0x970F729d64851D2A53546489291BF35C824b7C74" as Address;
const TEST_SIGNER_KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;

describe("evaluateEcoPassport", () => {
  it("keeps below-threshold wallets ineligible (Tier 0)", () => {
    const res = evaluateEcoPassport({
      address: PLAYER_ADDR,
      cleanedUnits: 45,
      chunksCompleted: 0,
      commits: 0,
      donatedWei: 0n,
      isRoundWinner: false,
    });
    expect(res.eligible).toBe(false);
    expect(res.verifiedOnChainActivity).toBe(false);
    expect(res.tier).toBe(0);
    expect(res.tierName).toBe("Henüz Kayıt Yok");
  });

  it("awards Tier 1 (Aktif Temizleyici) at 100+ cleaned units", () => {
    const res = evaluateEcoPassport({
      address: PLAYER_ADDR,
      cleanedUnits: 120,
      chunksCompleted: 0,
      commits: 1,
      donatedWei: 0n,
      isRoundWinner: false,
    });
    expect(res.eligible).toBe(true);
    expect(res.verifiedOnChainActivity).toBe(true);
    expect(res.tier).toBe(1);
    expect(res.tierName).toBe("Aktif Temizleyici");
  });

  it("awards Tier 2 (Ada Kaptanı) at 600+ units or 2+ chunks", () => {
    const res = evaluateEcoPassport({
      address: PLAYER_ADDR,
      cleanedUnits: 520,
      chunksCompleted: 2,
      commits: 3,
      donatedWei: 0n,
      isRoundWinner: false,
    });
    expect(res.eligible).toBe(true);
    expect(res.tier).toBe(2);
    expect(res.tierName).toBe("Ada Kaptanı");
  });

  it("awards Tier 3 (Ada Muhafızı) for high volume, donation combo, or winner", () => {
    const byUnits = evaluateEcoPassport({
      address: PLAYER_ADDR,
      cleanedUnits: 1550,
      chunksCompleted: 4,
      commits: 8,
      donatedWei: 0n,
      isRoundWinner: false,
    });
    expect(byUnits.tier).toBe(3);
    expect(byUnits.tierName).toBe("Ada Muhafızı");

    const byDonation = evaluateEcoPassport({
      address: PLAYER_ADDR,
      cleanedUnits: 500,
      chunksCompleted: 1,
      commits: 2,
      donatedWei: 10_000_000_000_000_000n,
      isRoundWinner: false,
    });
    expect(byDonation.tier).toBe(3);

    const byWinner = evaluateEcoPassport({
      address: PLAYER_ADDR,
      cleanedUnits: 320,
      chunksCompleted: 1,
      commits: 2,
      donatedWei: 0n,
      isRoundWinner: true,
    });
    expect(byWinner.tier).toBe(3);
  });
});

describe("signEcoPassportClaim", () => {
  it("produces an EIP-712 signature verifiable via viem verifyTypedData", async () => {
    const account = privateKeyToAccount(TEST_SIGNER_KEY);
    const evalResult = evaluateEcoPassport({
      address: PLAYER_ADDR,
      cleanedUnits: 740,
      chunksCompleted: 2,
      commits: 4,
      donatedWei: 5_000_000_000_000_000n,
      isRoundWinner: false,
    });

    const signed = await signEcoPassportClaim(account, CONTRACT_ADDR, evalResult, 42n, 1_750_000_000);
    expect(signed.signer).toBe(account.address);
    expect(signed.domain).toEqual(getEcoPassportDomain(CONTRACT_ADDR));
    expect(signed.types).toEqual(ECO_PASSPORT_TYPES);
    expect(signed.claim.nonce).toBe("42");

    const ok = await verifyTypedData({
      address: account.address,
      domain: signed.domain,
      types: signed.types,
      primaryType: "EcoPassportClaim",
      message: {
        player: signed.claim.player,
        tier: signed.claim.tier,
        cleanedUnits: BigInt(signed.claim.cleanedUnits),
        issuedAt: BigInt(signed.claim.issuedAt),
        expiresAt: BigInt(signed.claim.expiresAt),
        nonce: BigInt(signed.claim.nonce),
      },
      signature: signed.signature,
    });
    expect(ok).toBe(true);
  });
});

describe("ProofMetricsStore (Honest by Design)", () => {
  it("returns null latency and null revert rate before any samples are recorded", () => {
    const store = new ProofMetricsStore();
    const summary = store.getSummary({
      sseClientCount: 2,
      finalityProbe: {
        latestBlock: null,
        safeBlock: null,
        finalizedBlock: null,
        measuredAt: null,
      },
      contractAddress: CONTRACT_ADDR,
    });

    expect(summary.latency.sampleCount).toBe(0);
    expect(summary.latency.p50Ms).toBeNull();
    expect(summary.latency.p95Ms).toBeNull();
    expect(summary.parallelism.revertRatePct).toBeNull();
    expect(summary.parallelism.maxSameBlockTx).toBe(0);
    expect(summary.gasHeadroom.sampleCount).toBe(0);
    expect(summary.gasHeadroom.medianHeadroomPct).toBeNull();
    expect(summary.rpcEfficiency.sseClientCount).toBe(2);
    expect(summary.recentProofTxs).toHaveLength(0);
  });

  it("computes quantiles, same-block parallelism, gas headroom, and deduplicates hashes", () => {
    const store = new ProofMetricsStore();
    store.recordRpcRead(false);
    store.recordRpcRead(true);
    store.recordRpcRead(true);

    const samples = [
      { kind: "swarm_commit" as const, elapsedMs: 320, blockNumber: 500, sender: "0x01", chunkId: 10, txHash: "0xaaa1", gasLimit: 120_000, estimatedGas: 100_000 },
      { kind: "swarm_commit" as const, elapsedMs: 400, blockNumber: 500, sender: "0x02", chunkId: 11, txHash: "0xaaa2", gasLimit: 115_000, estimatedGas: 100_000 },
      { kind: "swarm_commit" as const, elapsedMs: 480, blockNumber: 500, sender: "0x03", chunkId: 12, txHash: "0xaaa3", gasLimit: 125_000, estimatedGas: 100_000 },
      { kind: "commit" as const, elapsedMs: 650, blockNumber: 501, sender: "0x04", chunkId: 13, txHash: "0xaaa4" },
    ];
    for (const s of samples) store.recordTxSample(s);
    // Duplicate txHash should be ignored
    store.recordTxSample(samples[0]);

    const summary = store.getSummary({
      sseClientCount: 3,
      finalityProbe: {
        latestBlock: 505,
        safeBlock: 504,
        finalizedBlock: 502,
        measuredAt: 1_750_000_000_000,
      },
      contractAddress: CONTRACT_ADDR,
    });

    expect(summary.latency.sampleCount).toBe(4);
    expect(summary.latency.p50Ms).toBe(400);
    expect(summary.latency.p95Ms).toBe(650);
    expect(summary.latency.lastMs).toBe(650);
    expect(summary.parallelism.totalObservedTx).toBe(4);
    expect(summary.parallelism.uniqueSenders).toBe(4);
    expect(summary.parallelism.uniqueChunks).toBe(4);
    expect(summary.parallelism.maxSameBlockTx).toBe(3);
    expect(summary.parallelism.revertRatePct).toBe(0);
    expect(summary.gasHeadroom.sampleCount).toBe(3);
    expect(summary.gasHeadroom.medianHeadroomPct).toBe(20);
    expect(summary.rpcEfficiency.rpcReadCount).toBe(1);
    expect(summary.rpcEfficiency.snapshotCacheHits).toBe(2);
    expect(summary.finality.safeLagBlocks).toBe(1);
    expect(summary.finality.finalizedLagBlocks).toBe(3);
    expect(summary.recentProofTxs).toHaveLength(4);
  });
});
