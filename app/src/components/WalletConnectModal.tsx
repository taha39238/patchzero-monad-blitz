import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  ExternalLink,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sprout,
  Wallet,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { MONAD_EXPLORER_URL } from "../oceanClient";
import { useWallet } from "../wallet/WalletContext";
import { toMetaMaskUniversalQrUri } from "../wallet/metamaskQr";
import {
  MONAD_TESTNET_CHAIN_ID,
  getMobileWalletDeepLinks,
  isMobileBrowser,
  shortAddress,
  type DiscoveredWallet,
} from "../wallet/walletManager";

interface WalletConnectModalProps {
  contractAddress?: Address;
  roundId?: number;
}

interface MiniPassportInfo {
  tier: number;
  tierName: string;
  stats: { cleanedUnits: number };
}

const METAMASK_FOX_DATA_URI =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#F6851B"/><path d="M18.5 5.5L13.2 9.4l1-2.3 4.3-1.6zM5.5 5.5l5.2 3.9-1-2.3L5.5 5.5z" fill="#E2761B" stroke="#1E1E1E" stroke-width="0.6"/><path d="M16.8 14.8l-1.4 2.2 3 .8.9-2.9-2.5-.1zM4.7 14.9l.9 2.9 3-.8-1.4-2.2-2.5.1z" fill="#E4761B" stroke="#1E1E1E" stroke-width="0.6"/><path d="M8.6 11.2l-.9 1.4 3 .1-.1-3.2-2 1.7zM15.4 11.2l-2-1.8-.1 3.3 3-.1-.9-1.4z" fill="#D7C1B3" stroke="#1E1E1E" stroke-width="0.6"/></svg>'
  );

function MetaMaskIcon({ icon, size = 24 }: { icon?: string; size?: number }) {
  if (icon) {
    return (
      <img
        src={icon}
        alt=""
        style={{ width: size, height: size, borderRadius: 6, flexShrink: 0 }}
      />
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect width="24" height="24" rx="6" fill="#F6851B" />
      <path
        d="M18.5 5.5L13.2 9.4l1-2.3 4.3-1.6zM5.5 5.5l5.2 3.9-1-2.3L5.5 5.5z"
        fill="#E2761B"
        stroke="#1E1E1E"
        strokeWidth="0.6"
      />
      <path
        d="M16.8 14.8l-1.4 2.2 3 .8.9-2.9-2.5-.1zM4.7 14.9l.9 2.9 3-.8-1.4-2.2-2.5.1z"
        fill="#E4761B"
        stroke="#1E1E1E"
        strokeWidth="0.6"
      />
      <path
        d="M8.6 11.2l-.9 1.4 3 .1-.1-3.2-2 1.7zM15.4 11.2l-2-1.8-.1 3.3 3-.1-.9-1.4z"
        fill="#D7C1B3"
        stroke="#1E1E1E"
        strokeWidth="0.6"
      />
    </svg>
  );
}

export function WalletConnectModal({ contractAddress, roundId = 0 }: WalletConnectModalProps) {
  const {
    metaMaskWallet,
    externalAddress,
    externalChainId,
    isWrongNetwork,
    isSwitchingNetwork,
    externalProviderName,
    externalBalanceMon,
    isConnecting,
    connectError,
    qrUri,
    qrExpiresAt,
    qrLoading,
    qrError,
    modalOpen,
    closeModal,
    connect,
    startMetaMaskQr,
    cancelMetaMaskQr,
    disconnect,
    refreshBalance,
    refreshWallets,
    clearError,
    switchToMonadTestnet,
    addMonadNetwork,
    fundBountyExternal,
    donateToNatureFundExternal,
  } = useWallet();

  const [lastTriedWallet, setLastTriedWallet] = useState<DiscoveredWallet | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [txBusy, setTxBusy] = useState<string | null>(null);
  const [txMessage, setTxMessage] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [passport, setPassport] = useState<MiniPassportInfo | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, closeModal]);

  useEffect(() => {
    if (!modalOpen || externalAddress) return;
    void startMetaMaskQr(false);
    return () => {
      cancelMetaMaskQr(false);
    };
  }, [modalOpen, externalAddress, startMetaMaskQr, cancelMetaMaskQr]);

  useEffect(() => {
    if (!modalOpen || externalAddress || !qrExpiresAt) {
      setSecondsLeft(0);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((qrExpiresAt - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem === 0 && !qrLoading) {
        void startMetaMaskQr(true);
      }
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [modalOpen, externalAddress, qrExpiresAt, qrLoading, startMetaMaskQr]);

  useEffect(() => {
    if (!modalOpen || !externalAddress) {
      setPassport(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/passport?address=${encodeURIComponent(externalAddress)}`)
      .then((r) =>
        r.ok && (r.headers.get("content-type") || "").includes("application/json") ? r.json() : null
      )
      .then((data: MiniPassportInfo | null) => {
        if (!cancelled && data && typeof data.tier === "number") {
          setPassport(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [modalOpen, externalAddress]);

  if (!modalOpen) return null;

  const mobile = isMobileBrowser();
  const deepLinks = getMobileWalletDeepLinks(
    typeof window !== "undefined" ? window.location.href : "https://localhost:5180"
  );
  const mobileOpenHref = (qrUri ? toMetaMaskUniversalQrUri(qrUri) : "") || deepLinks.metamask.deepLink;

  const handleWalletConnect = async (wallet: DiscoveredWallet) => {
    setLastTriedWallet(wallet);
    setTxError(null);
    setTxMessage(null);
    await connect(wallet);
  };

  const handleQuickContribution = async (kind: "bounty" | "nature") => {
    if (!contractAddress || txBusy || isWrongNetwork) return;
    setTxBusy(kind);
    setTxError(null);
    setTxMessage(null);
    setTxHash(null);
    try {
      const hash =
        kind === "bounty"
          ? await fundBountyExternal(contractAddress, roundId, "0.01")
          : await donateToNatureFundExternal(contractAddress, roundId, "0.01");
      setTxHash(hash);
      setTxMessage(
        kind === "bounty"
          ? "+0.01 MON ödül havuzuna gönderildi!"
          : "+0.01 MON Doğa Fonuna bağışlandı!"
      );
    } catch (err) {
      setTxError(err instanceof Error ? err.message : "İşlem gönderilemedi");
    } finally {
      setTxBusy(null);
    }
  };

  return (
    <div
      className="wallet-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="MetaMask Cüzdan Bağlantısı"
      onClick={closeModal}
    >
      <div
        className={`wallet-modal-card ${externalAddress ? "" : "wallet-modal-card--qr"}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wallet-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Wallet size={17} color="#F5F5DC" />
            <h2 className="wallet-modal-title">Monad Cüzdan Bağlantısı</h2>
          </div>
          <button
            type="button"
            className="fps-icon-btn"
            style={{ width: 32, height: 32 }}
            aria-label="Kapat"
            onClick={closeModal}
          >
            <X size={15} />
          </button>
        </div>

        <div className={`wallet-net-bar ${isWrongNetwork ? "wrong" : ""}`}>
          <span
            className="net-dot"
            style={isWrongNetwork ? { background: "#f59e0b", boxShadow: "0 0 8px #f59e0b" } : undefined}
          />
          <span>
            {isWrongNetwork
              ? `Yanlış Ağ · Chain ID #${externalChainId}`
              : `Monad Testnet · Chain ID ${MONAD_TESTNET_CHAIN_ID}`}
          </span>
          {isWrongNetwork ? (
            <button
              type="button"
              className="btn btn-cream btn-xs"
              style={{ marginLeft: "auto" }}
              disabled={isSwitchingNetwork}
              onClick={() => void switchToMonadTestnet()}
            >
              {isSwitchingNetwork ? "Geçiliyor..." : "Monad Testnet'e Geç"}
            </button>
          ) : (
            <span className="tabular-num" style={{ marginLeft: "auto", color: "#4ade80" }}>
              ~400ms
            </span>
          )}
        </div>

        {externalAddress ? (
          <div className="wallet-connected-box">
            <div className="wallet-conn-row">
              <span style={{ color: "#d4dbc6", fontSize: 12 }}>Sağlayıcı</span>
              <strong style={{ fontSize: 13 }}>{externalProviderName || "MetaMask"}</strong>
            </div>
            <div className="wallet-conn-row">
              <span style={{ color: "#d4dbc6", fontSize: 12 }}>Adres</span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  style={{ padding: "3px 7px" }}
                  aria-label="Adresi kopyala"
                  onClick={() => {
                    void navigator.clipboard?.writeText(externalAddress);
                    setCopiedAddr(true);
                    window.setTimeout(() => setCopiedAddr(false), 1400);
                  }}
                >
                  {copiedAddr ? <Check size={11} color="#4ade80" /> : <Copy size={11} />}
                </button>
                <a
                  href={`${MONAD_EXPLORER_URL}/address/${externalAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="tx-proof-link"
                  style={{ fontSize: 13 }}
                >
                  <span>{shortAddress(externalAddress)}</span>
                  <ExternalLink size={12} />
                </a>
              </div>
            </div>
            <div className="wallet-conn-row">
              <span style={{ color: "#d4dbc6", fontSize: 12 }}>Bakiye</span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <strong className="tabular-num" style={{ color: "#F5F5DC", fontSize: 14 }}>
                  {externalBalanceMon} MON
                </strong>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  style={{ padding: "3px 6px" }}
                  aria-label="Bakiyeyi yenile"
                  onClick={() => void refreshBalance()}
                >
                  <RefreshCw size={11} />
                </button>
              </div>
            </div>

            {passport && (
              <div className="wallet-conn-row">
                <span style={{ color: "#d4dbc6", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Award size={12} color="#d9f99d" />
                  <span>Eko-Katkı Karnesi</span>
                </span>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: passport.tier > 0 ? "#d9f99d" : "#e2e8d5" }}>
                  Seviye {passport.tier} · {passport.tierName}
                </span>
              </div>
            )}

            {isWrongNetwork ? (
              <div className="wallet-wrong-net-card" role="alert">
                <div style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 700, fontSize: 12.5 }}>
                  <AlertTriangle size={15} color="#fbbf24" />
                  <span>İşlemler için Monad Testnet (10143) ağına geçmelisin</span>
                </div>
                <button
                  type="button"
                  className="btn btn-cream btn-xs"
                  style={{ width: "100%", marginTop: 8 }}
                  disabled={isSwitchingNetwork}
                  onClick={() => void switchToMonadTestnet()}
                >
                  {isSwitchingNetwork ? "Onay Bekleniyor..." : "Monad Testnet (10143) Ağına Geç"}
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  style={{ width: "100%" }}
                  disabled={isSwitchingNetwork}
                  onClick={() => void addMonadNetwork()}
                >
                  <RefreshCw size={12} />
                  <span>Ağı Ekle / Doğrula</span>
                </button>
              </div>
            )}

            {contractAddress && (
              <div className="wallet-quick-contrib">
                <div className="pin-label" style={{ marginBottom: 6 }}>
                  {roundId > 0 ? `CÜZDANLA HIZLI KATKI (TUR #${roundId})` : "CÜZDANLA HIZLI KATKI (AKTİF TUR)"}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-cream btn-xs"
                    style={{ flex: 1 }}
                    disabled={Boolean(txBusy) || isWrongNetwork}
                    onClick={() => void handleQuickContribution("bounty")}
                  >
                    <Coins size={12} />
                    <span>{txBusy === "bounty" ? "Onaylanıyor..." : "+0.01 Ödül Havuzu"}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-khaki btn-xs"
                    style={{ flex: 1 }}
                    disabled={Boolean(txBusy) || isWrongNetwork}
                    onClick={() => void handleQuickContribution("nature")}
                  >
                    <Sprout size={12} />
                    <span>{txBusy === "nature" ? "Onaylanıyor..." : "+0.01 Doğa Fonu"}</span>
                  </button>
                </div>
                <div style={{ fontSize: 11, color: "#c2cca8", marginTop: 6 }}>
                  Tahmini ağ ücreti: ~0.009 MON · Monad Testnet
                </div>
                {txMessage && (
                  <div style={{ marginTop: 6, fontSize: 11.5, color: "#d9f99d", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span>{txMessage}</span>
                    {txHash && (
                      <a
                        href={`${MONAD_EXPLORER_URL}/tx/${txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="tx-proof-link"
                      >
                        <span>{shortAddress(txHash)}</span>
                        <ExternalLink size={10} />
                      </a>
                    )}
                  </div>
                )}
                {txError && (
                  <div className="entry-err" role="alert" style={{ marginTop: 6 }}>
                    {txError}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              className="btn btn-ghost"
              style={{ width: "100%", marginTop: 10, borderColor: "rgba(220, 38, 38, 0.45)", color: "#fca5a5" }}
              onClick={() => {
                disconnect();
                closeModal();
              }}
            >
              <LogOut size={14} />
              <span>Cüzdan Bağlantısını Kes</span>
            </button>
          </div>
        ) : (
          <div className="wallet-qr-layout">
            <div className="wallet-qr-sidebar">
              <div className="wallet-qr-sidebar-title">MetaMask Bağla</div>

              {metaMaskWallet && (
                <div className="wallet-qr-group">
                  <div className="wallet-qr-group-label" style={{ color: "#86efac" }}>
                    Yüklendi
                  </div>
                  <button
                    type="button"
                    className="wallet-qr-option"
                    disabled={isConnecting}
                    onClick={() => void handleWalletConnect(metaMaskWallet)}
                  >
                    <MetaMaskIcon icon={metaMaskWallet.icon} size={26} />
                    <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>MetaMask Eklentisi</div>
                      <div style={{ fontSize: 11, color: "#bbf7d0" }}>
                        {isConnecting ? "Onay Bekleniyor..." : "Hazır · Bağlan"}
                      </div>
                    </div>
                  </button>
                </div>
              )}

              <div className="wallet-qr-group">
                <div className="wallet-qr-group-label">Mobil QR Bağlantısı</div>
                <button
                  type="button"
                  className="wallet-qr-option active"
                  disabled={qrLoading}
                  onClick={() => {
                    if (!qrLoading) void startMetaMaskQr();
                  }}
                >
                  <MetaMaskIcon size={26} />
                  <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>MetaMask QR</div>
                    <div style={{ fontSize: 11, color: "rgba(255, 255, 255, 0.85)" }}>
                      Telefon ile tara
                    </div>
                  </div>
                </button>
              </div>

              {!metaMaskWallet && (
                <div className="wallet-qr-sidebar-footer">
                  <a
                    href={deepLinks.metamask.installUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="wallet-qr-utility-link"
                  >
                    <span>MetaMask Eklentisini İndir</span>
                    <ExternalLink size={12} />
                  </a>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    style={{ width: "100%" }}
                    onClick={() => {
                      clearError();
                      refreshWallets();
                    }}
                  >
                    <RefreshCw size={11} />
                    <span>Yeniden Tara</span>
                  </button>
                </div>
              )}
            </div>

            <div className="wallet-qr-stage">
              <div className="wallet-qr-stage-title">MetaMask ile tarayın</div>

              <div className="wallet-qr-paper">
                {qrUri ? (
                  <div className="wallet-qr-code-wrap">
                    <QRCodeSVG
                      value={qrUri}
                      size={248}
                      level="M"
                      marginSize={3}
                      bgColor="#ffffff"
                      fgColor="#13200a"
                      imageSettings={{
                        src: METAMASK_FOX_DATA_URI,
                        width: 30,
                        height: 30,
                        excavate: true,
                      }}
                    />
                  </div>
                ) : qrError ? (
                  <div className="wallet-qr-state-box">
                    <AlertTriangle size={22} color="#b91c1c" />
                    <p className="wallet-qr-error-text">{qrError}</p>
                    <button
                      type="button"
                      className="btn btn-cream btn-xs"
                      onClick={() => void startMetaMaskQr(true)}
                    >
                      <RefreshCw size={12} />
                      <span>QR&apos;ı Yenile</span>
                    </button>
                  </div>
                ) : (
                  <div className="wallet-qr-state-box">
                    <RefreshCw size={24} color="#2B3814" className="wallet-qr-spin" />
                    <span className="wallet-qr-loading-text">MetaMask QR oluşturuluyor...</span>
                  </div>
                )}
              </div>

              {qrUri && secondsLeft > 0 && (
                <div className="wallet-qr-timer tabular-num">QR yenileme: {secondsLeft}s</div>
              )}

              <p className="wallet-qr-caption">
                MetaMask uygulamasını aç → sağ üstteki QR tarayıcı ile okut.
              </p>

              <div className="wallet-qr-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  disabled={qrLoading}
                  onClick={() => void startMetaMaskQr(true)}
                >
                  <RefreshCw size={12} />
                  <span>QR&apos;ı Yenile</span>
                </button>
                {mobile && (
                  <a
                    href={mobileOpenHref}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-cream btn-xs"
                    style={{ textDecoration: "none" }}
                  >
                    <span>MetaMask Uygulamasında Aç</span>
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
            </div>
          </div>
        )}

        {!externalAddress && connectError && (
          <div className="wallet-error-recovery" role="alert">
            <p className="entry-err" style={{ margin: 0 }}>
              {connectError}
            </p>
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
              {(lastTriedWallet ?? metaMaskWallet) && (
                <button
                  type="button"
                  className="btn btn-cream btn-xs"
                  onClick={() => void handleWalletConnect((lastTriedWallet ?? metaMaskWallet)!)}
                >
                  Tekrar Dene
                </button>
              )}
              <button
                type="button"
                className="btn btn-khaki btn-xs"
                onClick={() => {
                  clearError();
                  closeModal();
                }}
              >
                Misafir Oturumuyla Devam Et
              </button>
            </div>
          </div>
        )}

        <div className="wallet-hybrid-note">
          <ShieldCheck size={15} color="#4ade80" style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            <strong>Hibrit Monad Mimarisi:</strong> Oyun içi temizlikler onay penceresi açmadan
            ~400ms&apos;de kaydedilir; kazandığın ödülleri bağlı cüzdanına çekebilirsin.
          </span>
        </div>

        <button
          type="button"
          className="btn btn-cream"
          style={{ width: "100%", marginTop: 10 }}
          onClick={closeModal}
        >
          <CheckCircle2 size={14} />
          <span>{externalAddress ? "Oynamaya Devam Et" : "Misafir / Hızlı Oturum ile Devam Et"}</span>
        </button>
      </div>
    </div>
  );
}
