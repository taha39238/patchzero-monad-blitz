export type ProofTxKind = "commit" | "swarm_commit" | "finalize" | "claim" | "donate" | "bounty";

export interface TxSampleInput {
  kind: ProofTxKind;
  elapsedMs: number;
  blockNumber?: number | null;
  sender?: string;
  chunkId?: number;
  txHash?: string;
  gasLimit?: number;
  estimatedGas?: number;
  reverted?: boolean;
}

export interface FinalityProbeSnapshot {
  latestBlock: number | null;
  safeBlock: number | null;
  finalizedBlock: number | null;
  measuredAt: number | null;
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
    kind: ProofTxKind;
    txHash: string;
    elapsedMs: number;
    blockNumber: number | null;
    chunkId: number | null;
    sender: string | null;
    reverted: boolean;
  }[];
}

function quantile(sorted: number[], q: number): number {
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1));
  return sorted[idx];
}

export class ProofMetricsStore {
  private latencies: number[] = [];
  private lastLatencyMs: number | null = null;
  private totalObservedTx = 0;
  private revertCount = 0;
  private uniqueSenders = new Set<string>();
  private uniqueChunks = new Set<number>();
  private blockBuckets = new Map<
    number,
    { txCount: number; senders: Set<string>; chunks: Set<number> }
  >();
  private headroomPcts: number[] = [];
  private lastCommitLimit: number | null = null;
  private lastCommitEstimate: number | null = null;
  private snapshotCacheHits = 0;
  private rpcReadCount = 0;
  private recentTxs: ProofMetricsSummary["recentProofTxs"] = [];
  private seenTxHashes = new Set<string>();

  recordRpcRead(cacheHit: boolean): void {
    if (cacheHit) {
      this.snapshotCacheHits += 1;
    } else {
      this.rpcReadCount += 1;
    }
  }

  recordTxSample(sample: TxSampleInput): void {
    if (sample.txHash) {
      const normalizedHash = sample.txHash.toLowerCase();
      if (this.seenTxHashes.has(normalizedHash)) {
        return;
      }
      this.seenTxHashes.add(normalizedHash);
    }

    this.totalObservedTx += 1;
    if (sample.reverted) {
      this.revertCount += 1;
    }

    if (Number.isFinite(sample.elapsedMs) && sample.elapsedMs > 0) {
      const ms = Math.round(sample.elapsedMs);
      this.latencies.push(ms);
      if (this.latencies.length > 200) {
        this.latencies = this.latencies.slice(-200);
      }
      this.lastLatencyMs = ms;
    }

    const cleanSender = sample.sender ? sample.sender.toLowerCase() : null;
    if (cleanSender) {
      this.uniqueSenders.add(cleanSender);
    }
    const cleanChunk =
      typeof sample.chunkId === "number" && Number.isInteger(sample.chunkId) && sample.chunkId >= 0
        ? sample.chunkId
        : null;
    if (cleanChunk !== null) {
      this.uniqueChunks.add(cleanChunk);
    }

    const cleanBlock =
      typeof sample.blockNumber === "number" && Number.isFinite(sample.blockNumber) && sample.blockNumber > 0
        ? Math.floor(sample.blockNumber)
        : null;
    if (cleanBlock !== null) {
      let bucket = this.blockBuckets.get(cleanBlock);
      if (!bucket) {
        bucket = { txCount: 0, senders: new Set(), chunks: new Set() };
        this.blockBuckets.set(cleanBlock, bucket);
      }
      bucket.txCount += 1;
      if (cleanSender) bucket.senders.add(cleanSender);
      if (cleanChunk !== null) bucket.chunks.add(cleanChunk);
    }

    if (typeof sample.gasLimit === "number" && sample.gasLimit > 0) {
      this.lastCommitLimit = Math.round(sample.gasLimit);
    }
    if (typeof sample.estimatedGas === "number" && sample.estimatedGas > 0) {
      this.lastCommitEstimate = Math.round(sample.estimatedGas);
      if (typeof sample.gasLimit === "number" && sample.gasLimit >= sample.estimatedGas) {
        const pct = ((sample.gasLimit / sample.estimatedGas) - 1) * 100;
        this.headroomPcts.push(Math.round(pct * 10) / 10);
        if (this.headroomPcts.length > 100) {
          this.headroomPcts = this.headroomPcts.slice(-100);
        }
      }
    }

    if (sample.txHash) {
      this.recentTxs.unshift({
        kind: sample.kind,
        txHash: sample.txHash,
        elapsedMs: Math.round(Math.max(0, sample.elapsedMs)),
        blockNumber: cleanBlock,
        chunkId: cleanChunk,
        sender: cleanSender,
        reverted: Boolean(sample.reverted),
      });
      if (this.recentTxs.length > 8) {
        this.recentTxs = this.recentTxs.slice(0, 8);
      }
    }
  }

  getSummary(opts: {
    sseClientCount: number;
    finalityProbe: FinalityProbeSnapshot;
    contractAddress: string;
  }): ProofMetricsSummary {
    const sortedLat = [...this.latencies].sort((a, b) => a - b);
    const sampleCount = sortedLat.length;
    const p50Ms = sampleCount > 0 ? quantile(sortedLat, 0.5) : null;
    const p95Ms = sampleCount > 0 ? quantile(sortedLat, 0.95) : null;

    const blocks = Array.from(this.blockBuckets.entries())
      .map(([blockNumber, b]) => ({
        blockNumber,
        txCount: b.txCount,
        senders: b.senders.size,
        chunks: b.chunks.size,
      }))
      .sort((a, b) => b.blockNumber - a.blockNumber);

    const maxSameBlockTx = blocks.reduce((mx, b) => Math.max(mx, b.txCount), 0);
    const revertRatePct =
      this.totalObservedTx > 0
        ? Math.round((this.revertCount / this.totalObservedTx) * 1000) / 10
        : null;

    const sortedHeadroom = [...this.headroomPcts].sort((a, b) => a - b);
    const medianHeadroomPct =
      sortedHeadroom.length > 0 ? quantile(sortedHeadroom, 0.5) : null;

    const fp = opts.finalityProbe;
    const safeLagBlocks =
      fp.latestBlock !== null && fp.safeBlock !== null
        ? Math.max(0, fp.latestBlock - fp.safeBlock)
        : null;
    const finalizedLagBlocks =
      fp.latestBlock !== null && fp.finalizedBlock !== null
        ? Math.max(0, fp.latestBlock - fp.finalizedBlock)
        : null;

    return {
      contractAddress: opts.contractAddress,
      latency: {
        sampleCount,
        p50Ms,
        p95Ms,
        lastMs: this.lastLatencyMs,
      },
      parallelism: {
        totalObservedTx: this.totalObservedTx,
        uniqueSenders: this.uniqueSenders.size,
        uniqueChunks: this.uniqueChunks.size,
        maxSameBlockTx,
        revertCount: this.revertCount,
        revertRatePct,
        recentBlocks: blocks.slice(0, 6),
      },
      gasHeadroom: {
        sampleCount: sortedHeadroom.length,
        medianHeadroomPct,
        lastCommitLimit: this.lastCommitLimit,
        lastCommitEstimate: this.lastCommitEstimate,
        note: "Monad ücreti gasLimit üzerinden keser; sıkı katmanlı limit + %20 güvenlik payı kullanılır.",
      },
      rpcEfficiency: {
        serverReaderCount: 1,
        sseClientCount: opts.sseClientCount,
        snapshotCacheHits: this.snapshotCacheHits,
        rpcReadCount: this.rpcReadCount,
        clientPollingEliminated: true,
      },
      finality: {
        latestBlock: fp.latestBlock,
        safeBlock: fp.safeBlock,
        finalizedBlock: fp.finalizedBlock,
        safeLagBlocks,
        finalizedLagBlocks,
        measuredAt: fp.measuredAt,
      },
      recentProofTxs: this.recentTxs,
    };
  }
}
