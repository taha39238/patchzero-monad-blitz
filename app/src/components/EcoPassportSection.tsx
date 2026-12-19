import { Award, Check, Copy, Search, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import {
  fetchEcoPassport,
  issueEcoPassportProof,
  type EcoPassportEvaluation,
  type SignedEcoPassportProof,
} from "../oceanClient";
import { shortAddress } from "../wallet/walletManager";

interface EcoPassportSectionProps {
  variant?: "section" | "compact";
  defaultAddress?: Address | null;
  connectedAddress?: Address | null;
  sessionAddress?: Address | null;
}

export function EcoPassportSection({
  variant = "section",
  defaultAddress,
  connectedAddress,
  sessionAddress,
}: EcoPassportSectionProps) {
  const initialAddr = connectedAddress || defaultAddress || sessionAddress || "";
  const [addressInput, setAddressInput] = useState<string>(initialAddr);
  const [evaluation, setEvaluation] = useState<EcoPassportEvaluation | null>(null);
  const [signedProof, setSignedProof] = useState<SignedEcoPassportProof | null>(null);
  const [loading, setLoading] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSig, setCopiedSig] = useState(false);
  const userEditedRef = useRef(false);
  const lastConnectedRef = useRef<Address | null | undefined>(connectedAddress);
  const autoCheckedRef = useRef(false);

  useEffect(() => {
    const connectedChanged = connectedAddress !== lastConnectedRef.current;
    lastConnectedRef.current = connectedAddress;
    if (connectedChanged && connectedAddress) {
      userEditedRef.current = false;
      setAddressInput(connectedAddress);
      return;
    }
    const candidate = connectedAddress || defaultAddress || sessionAddress;
    if (candidate && !userEditedRef.current) {
      setAddressInput(candidate);
    }
  }, [connectedAddress, defaultAddress, sessionAddress]);

  const checkPassport = async (targetAddr?: string) => {
    const addr = (targetAddr ?? addressInput).trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
      setError("Geçerli bir 0x... Monad cüzdan adresi girin.");
      return;
    }
    setLoading(true);
    setError(null);
    setSignedProof(null);
    try {
      const res = await fetchEcoPassport(addr as Address);
      setEvaluation(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Katkı karnesi sorgulanamadı");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!autoCheckedRef.current && /^0x[0-9a-fA-F]{40}$/.test(initialAddr)) {
      autoCheckedRef.current = true;
      void checkPassport(initialAddr);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAddr]);

  const handleIssueProof = async () => {
    const addr = (evaluation?.address || addressInput).trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr) || issuing) return;
    setIssuing(true);
    setError(null);
    try {
      const proof = await issueEcoPassportProof(addr as Address);
      setEvaluation(proof.evaluation);
      setSignedProof(proof);
    } catch (err) {
      setError(err instanceof Error ? err.message : "İmzalı kanıt üretilemedi");
    } finally {
      setIssuing(false);
    }
  };

  if (variant === "compact") {
    return (
      <div className="eco-passport-compact">
        <div className="donation-head-row">
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Award size={15} color="#d9f99d" />
            <strong style={{ fontSize: 13 }}>
              Eko-Katkı Karnesi {evaluation ? `· Seviye ${evaluation.tier} (${evaluation.tierName})` : ""}
            </strong>
          </div>
          {evaluation?.verifiedOnChainActivity && (
            <span className="passport-verified-tag">
              <ShieldCheck size={11} />
              <span>Zincir İçi Kayıt</span>
            </span>
          )}
        </div>

        <p style={{ margin: "6px 0 8px", fontSize: 12, color: "#dce2ce", lineHeight: 1.4 }}>
          {evaluation?.nextTierHint ||
            "Adada temizlediğin birimler ve doğa bağışların zincir üstü getActivityTier() kaydına ve imzalı EIP-712 makbuzu dönüşür."}
        </p>

        {evaluation && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn btn-khaki btn-xs"
              disabled={issuing || !evaluation.eligible}
              onClick={() => void handleIssueProof()}
            >
              <Award size={12} />
              <span>{issuing ? "İmzalanıyor..." : "İmzalı Katkı Karnemi Al (EIP-712)"}</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              disabled={loading}
              onClick={() => void checkPassport()}
            >
              <span>Yenile</span>
            </button>
          </div>
        )}

        {error && (
          <div className="entry-err" style={{ marginTop: 6 }}>
            {error}
          </div>
        )}

        {signedProof && (
          <div className="passport-proof-chip" style={{ marginTop: 8 }}>
            <div style={{ fontSize: 11.5, color: "#d9f99d", fontWeight: 700 }}>
              EIP-712 İmzalı Kanıt Hazır (Seviye {signedProof.claim.tier} · {signedProof.claim.cleanedUnits} birim)
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
              <code className="passport-sig-code">{shortAddress(signedProof.signature)}</code>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  void navigator.clipboard?.writeText(JSON.stringify(signedProof, null, 2));
                  setCopiedSig(true);
                  window.setTimeout(() => setCopiedSig(false), 1500);
                }}
              >
                {copiedSig ? <Check size={11} color="#4ade80" /> : <Copy size={11} />}
                <span>{copiedSig ? "Kopyalandı" : "Kanıtı Kopyala"}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <section id="eko-pasaport" className="portal-section">
      <div className="portal-section-inner">
        <div className="section-head">
          <span className="section-tag">EKO-KATKI KARNESİ · ZİNCİR ÜSTÜ AKTİVİTE KANITI</span>
          <h2 className="section-title">PatchZero On-Chain Aktivite &amp; Doğa Katkısı Kanıtı</h2>
          <p style={{ color: "#dce2ce", fontSize: 14, lineHeight: 1.55, maxWidth: 680, margin: "8px 0 0" }}>
            PatchZero&apos;da temizlediğin her sektör ve Doğa Fonuna yaptığın bağışlar doğrudan akıllı kontratın{" "}
            <code>getActivityTier(address)</code> defterine işlenir. Adadaki doğrulanmış emeğini{" "}
            <strong>Seviye 1–3 Eko-Katkı Karnesi</strong> olarak sorgulayabilir veya imzalı EIP-712 makbuzu alabilirsin.
          </p>
        </div>

        <div className="passport-panel">
          <div className="passport-lookup-bar">
            <div className="passport-input-wrap">
              <input
                type="text"
                className="entry-input tabular-num"
                style={{ width: "100%", paddingRight: addressInput ? 34 : 12 }}
                placeholder="0x... cüzdan adresi girin"
                value={addressInput}
                onChange={(e) => {
                  userEditedRef.current = true;
                  setAddressInput(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void checkPassport();
                  }
                }}
                aria-label="Katkı karnesi sorgulanacak cüzdan adresi"
              />
              {addressInput.length > 0 && (
                <button
                  type="button"
                  className="passport-clear-btn"
                  aria-label="Adresi temizle"
                  title="Temizle"
                  onClick={() => {
                    userEditedRef.current = true;
                    setAddressInput("");
                    setError(null);
                    setEvaluation(null);
                    setSignedProof(null);
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {connectedAddress && (
              <button
                type="button"
                className="btn btn-khaki btn-xs"
                onClick={() => {
                  userEditedRef.current = true;
                  setAddressInput(connectedAddress);
                  void checkPassport(connectedAddress);
                }}
              >
                Bağlı Cüzdanım
              </button>
            )}
            {sessionAddress && (
              <button
                type="button"
                className="btn btn-khaki btn-xs"
                onClick={() => {
                  userEditedRef.current = true;
                  setAddressInput(sessionAddress);
                  void checkPassport(sessionAddress);
                }}
              >
                Oturum Cüzdanı
              </button>
            )}
            <button
              type="button"
              className="btn btn-cream"
              disabled={loading}
              onClick={() => void checkPassport()}
            >
              <Search size={14} />
              <span>{loading ? "Sorgulanıyor..." : "Karneyi Sorgula"}</span>
            </button>
          </div>

          {error && <div className="entry-err">{error}</div>}

          {evaluation && (
            <div className="passport-result-grid">
              <div className="passport-tier-card">
                <div className="passport-tier-top">
                  <span className={`passport-tier-badge tier-${evaluation.tier}`}>
                    SEVİYE {evaluation.tier}
                  </span>
                  {evaluation.verifiedOnChainActivity && (
                    <span className="passport-verified-tag">
                      <ShieldCheck size={12} />
                      <span>Zincir İçi Kayıt Doğrulandı</span>
                    </span>
                  )}
                </div>
                <h3 style={{ margin: "8px 0 4px", fontSize: 18 }}>{evaluation.tierName}</h3>
                <p style={{ margin: 0, fontSize: 12.5, color: "#dce2ce", lineHeight: 1.45 }}>
                  {evaluation.nextTierHint}
                </p>

                <div className="passport-stats-mini tabular-num">
                  <div>
                    <span>Temizlenen</span>
                    <strong>{evaluation.stats.cleanedUnits.toLocaleString("tr-TR")} birim</strong>
                  </div>
                  <div>
                    <span>Sektör</span>
                    <strong>{evaluation.stats.chunksCompleted}</strong>
                  </div>
                  <div>
                    <span>Zincir İşlemi</span>
                    <strong>{evaluation.stats.commits}</strong>
                  </div>
                  <div>
                    <span>Doğa Bağışı</span>
                    <strong>{evaluation.stats.donatedMon} MON</strong>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-cream"
                  style={{ marginTop: 12, width: "100%" }}
                  disabled={issuing || !evaluation.eligible}
                  onClick={() => void handleIssueProof()}
                >
                  <Award size={15} />
                  <span>
                    {issuing
                      ? "EIP-712 İmzalanıyor..."
                      : evaluation.eligible
                        ? "EIP-712 İmzalı Katkı Makbuzu Üret"
                        : "Makbuz İçin En Az 100 Birim Temizlik Gerekir"}
                  </span>
                </button>
              </div>

              <div className="passport-partner-card">
                <div className="pin-label" style={{ marginBottom: 6 }}>
                  ZİNCİR ÜSTÜ OKUMA &amp; API ENTEGRASYONU
                </div>
                <p style={{ margin: "0 0 10px", fontSize: 12.5, color: "#dce2ce", lineHeight: 1.45 }}>
                  Kontrat veya dApp&apos;ler oyuncunun aktivite kademesini doğrudan{" "}
                  <code>PatchZeroArena.getActivityTier(address)</code> üzerinden okuyabilir veya{" "}
                  <code>viem</code> EIP-712 imzasını doğrulayabilir:
                </p>
                <pre className="passport-code-snippet">
{`// 1) Solidity view: PatchZeroArena.getActivityTier(${shortAddress(evaluation.address)})
// 2) HTTP JSON:
GET /api/passport?address=${evaluation.address}
// -> { "eligible": ${evaluation.eligible}, "tier": ${evaluation.tier}, "tierName": "${evaluation.tierName}" }`}
                </pre>

                {signedProof && (
                  <div className="passport-proof-chip" style={{ marginTop: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: "#d9f99d" }}>
                        İmzalı Kanıt ({shortAddress(signedProof.signer)})
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => {
                          void navigator.clipboard?.writeText(JSON.stringify(signedProof, null, 2));
                          setCopiedSig(true);
                          window.setTimeout(() => setCopiedSig(false), 1500);
                        }}
                      >
                        {copiedSig ? <Check size={11} color="#4ade80" /> : <Copy size={11} />}
                        <span>{copiedSig ? "Kopyalandı" : "JSON Kopyala"}</span>
                      </button>
                    </div>
                    <code className="passport-sig-code" style={{ marginTop: 4, display: "block" }}>
                      {signedProof.signature}
                    </code>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
