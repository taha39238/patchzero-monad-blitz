import { Activity, Cpu, ExternalLink, Fuel, Layers, RefreshCw, ShieldCheck, X } from "lucide-react";
import { MONAD_EXPLORER_URL, type ProofMetricsSummary } from "../oceanClient";
import { shortAddress } from "../wallet/walletManager";

interface MonadProofDrawerProps {
  open: boolean;
  onClose: () => void;
  metrics: ProofMetricsSummary | null;
  isDemoBotsActive?: boolean;
  onRefresh?: () => void;
}

const TX_KIND_LABELS: Record<string, string> = {
  commit: "Temizlik",
  swarm_commit: "Swarm OCC",
  finalize: "Tur Finali",
  claim: "Ödül Çekimi",
  donate: "Doğa Bağışı",
  bounty: "Havuz Katkısı",
};

export function MonadProofDrawer({
  open,
  onClose,
  metrics,
  isDemoBotsActive = false,
  onRefresh,
}: MonadProofDrawerProps) {
  if (!open) return null;

  const lat = metrics?.latency;
  const par = metrics?.parallelism;
  const fin = metrics?.finality;
  const gas = metrics?.gasHeadroom;
  const rpc = metrics?.rpcEfficiency;

  return (
    <section className="proof-drawer-card" aria-label="Canlı Monad Kanıt Paneli">
      <div className="proof-drawer-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <ShieldCheck size={16} color="#d9f99d" />
          <strong style={{ fontSize: 13.5 }}>Canlı Monad Kanıt Paneli · Honest by Design</strong>
          <span className={`proof-mode-pill ${isDemoBotsActive ? "demo" : "live"}`}>
            {isDemoBotsActive ? "DEMO BOT AKTİF (0 MON)" : "CANLI MONAD TESTNET (10143)"}
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {onRefresh && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              aria-label="Kanıtları yenile"
              onClick={onRefresh}
            >
              <RefreshCw size={12} />
              <span>Yenile</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            aria-label="Kanıt panelini kapat"
            onClick={onClose}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="proof-grid-3">
        <article className="proof-metric-box">
          <div className="proof-metric-head">
            <Activity size={13} color="#F5F5DC" />
            <span>Onay Hızı (Sync-RPC)</span>
          </div>
          {lat && lat.sampleCount > 0 ? (
            <>
              <div className="proof-metric-val tabular-num">
                p50 {lat.p50Ms}ms · p95 {lat.p95Ms}ms
              </div>
              <div className="proof-metric-sub tabular-num">
                Son: {lat.lastMs}ms · n = {lat.sampleCount} gerçek işlem
              </div>
            </>
          ) : (
            <>
              <div className="proof-metric-val">Henüz ölçülmedi</div>
              <div className="proof-metric-sub">İlk zincir işlemi sonrası gerçek süre görünür</div>
            </>
          )}
        </article>

        <article className="proof-metric-box">
          <div className="proof-metric-head">
            <Layers size={13} color="#d9f99d" />
            <span>3-Kademe Finalite</span>
          </div>
          {fin && fin.latestBlock !== null ? (
            <>
              <div className="proof-metric-val tabular-num">#{fin.latestBlock}</div>
              <div className="proof-metric-sub tabular-num">
                Safe -{fin.safeLagBlocks ?? "?"} · Finalized -{fin.finalizedLagBlocks ?? "?"} blok
              </div>
            </>
          ) : (
            <>
              <div className="proof-metric-val">Ölçülüyor…</div>
              <div className="proof-metric-sub">latest / safe / finalized blok farkı</div>
            </>
          )}
        </article>

        <article className="proof-metric-box">
          <div className="proof-metric-head">
            <Cpu size={13} color="#eab308" />
            <span>Paralel EVM OCC Kanıtı</span>
          </div>
          {par && par.totalObservedTx > 0 ? (
            <>
              <div className="proof-metric-val tabular-num">
                Aynı blokta max {par.maxSameBlockTx} Tx
              </div>
              <div className="proof-metric-sub tabular-num">
                {par.uniqueSenders} cüzdan · {par.uniqueChunks} sektör · %{par.revertRatePct ?? 0} Revert
              </div>
            </>
          ) : (
            <>
              <div className="proof-metric-val">Henüz işlem yok</div>
              <div className="proof-metric-sub">12x Swarm veya oyuncu işlemi bekleniyor</div>
            </>
          )}
        </article>

        <article className="proof-metric-box">
          <div className="proof-metric-head">
            <Fuel size={13} color="#F5F5DC" />
            <span>Gas-Limit Headroom</span>
          </div>
          {gas && gas.sampleCount > 0 ? (
            <>
              <div className="proof-metric-val tabular-num">
                +%{gas.medianHeadroomPct} kontrollü pay
              </div>
              <div className="proof-metric-sub tabular-num">
                Limit {gas.lastCommitLimit} / Tahmin {gas.lastCommitEstimate}
              </div>
            </>
          ) : (
            <>
              <div className="proof-metric-val">Sıkı Katmanlı (85k–155k)</div>
              <div className="proof-metric-sub">{gas?.note ?? "Monad gasLimit faturalandırmasına optimize"}</div>
            </>
          )}
        </article>

        <article className="proof-metric-box">
          <div className="proof-metric-head">
            <ShieldCheck size={13} color="#4ade80" />
            <span>RPC Verimliliği</span>
          </div>
          <div className="proof-metric-val tabular-num">
            1 Sunucu → {rpc?.sseClientCount ?? 1} SSE İstemci
          </div>
          <div className="proof-metric-sub tabular-num">
            0 istemci polling · {rpc?.snapshotCacheHits ?? 0} önbellek isabeti
          </div>
        </article>

        <article className="proof-metric-box">
          <div className="proof-metric-head">
            <ExternalLink size={13} color="#d9f99d" />
            <span>Son Zincir Kanıtları</span>
          </div>
          {metrics && metrics.recentProofTxs.length > 0 ? (
            <div className="proof-tx-mini-list">
              {metrics.recentProofTxs.slice(0, 3).map((tx) => (
                <a
                  key={tx.txHash}
                  href={`${MONAD_EXPLORER_URL}/tx/${tx.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="tx-proof-link proof-tx-mini-row"
                >
                  <span>
                    {TX_KIND_LABELS[tx.kind] || tx.kind} · {tx.elapsedMs}ms
                    {tx.blockNumber ? ` (#${tx.blockNumber})` : ""}
                  </span>
                  <span>{shortAddress(tx.txHash)}</span>
                </a>
              ))}
            </div>
          ) : (
            <div className="proof-metric-sub">Ölçülen gerçek işlem özeti burada listelenir</div>
          )}
        </article>
      </div>
    </section>
  );
}
