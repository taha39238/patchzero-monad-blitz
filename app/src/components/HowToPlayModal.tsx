import { Award, Coins, HelpCircle, Play, QrCode, Sparkles, X, Zap } from "lucide-react";
import { useEffect, useState } from "react";

interface HowToPlayModalProps {
  hidden?: boolean;
}

export function HowToPlayModal({ hidden = false }: HowToPlayModalProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (hidden) return null;

  return (
    <>
      <button
        type="button"
        className="floating-help-btn"
        aria-label="Nasıl Oynanır"
        title="Nasıl Oynanır?"
        onClick={() => setOpen(true)}
      >
        <HelpCircle size={22} strokeWidth={2.1} />
      </button>

      {open && (
        <div
          className="wallet-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Nasıl Oynanır"
          onClick={() => setOpen(false)}
        >
          <div className="wallet-modal-card howto-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="wallet-modal-head">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Sparkles size={17} color="#F5F5DC" />
                <h2 className="wallet-modal-title">5 Saniyede Nasıl Oynanır?</h2>
              </div>
              <button
                type="button"
                className="fps-icon-btn"
                style={{ width: 32, height: 32 }}
                aria-label="Kapat"
                onClick={() => setOpen(false)}
              >
                <X size={15} />
              </button>
            </div>

            <div className="howto-steps-list">
              <div className="howto-step-row">
                <div className="howto-step-num tabular-num">01</div>
                <div style={{ flex: 1 }}>
                  <div className="howto-step-title">
                    <QrCode size={14} color="#F5F5DC" />
                    <span>QR Okut veya PIN Gir</span>
                  </div>
                  <p className="howto-step-copy">
                    Cüzdan kurmadan 5 saniyede odaya katıl (veya <strong>Tek Kişilik Pratik</strong>{" "}
                    ile hemen dene). İstersen MetaMask veya Rabby cüzdanını da bağlayabilirsin.
                  </p>
                </div>
              </div>

              <div className="howto-step-row">
                <div className="howto-step-num tabular-num">02</div>
                <div style={{ flex: 1 }}>
                  <div className="howto-step-title">
                    <Zap size={14} color="#fbbf24" />
                    <span>Süpür, Çarpanı Büyüt &amp; Son 30 Sn RUSH</span>
                  </div>
                  <p className="howto-step-copy">
                    Durmadan çöp çektikçe kombo çarpanın yükselir (<strong>1.0x → 3.0x</strong>).
                    Maçın son <strong>30 saniyesinde</strong> adada açılan Altın Monad Işığı ile{" "}
                    <strong>2x RUSH</strong> başlar; kredilerinle <strong>1 / 2 / 3</strong>{" "}
                    yükseltmelerini al.
                  </p>
                </div>
              </div>

              <div className="howto-step-row">
                <div className="howto-step-num tabular-num">03</div>
                <div style={{ flex: 1 }}>
                  <div className="howto-step-title">
                    <Coins size={14} color="#d9f99d" />
                    <span>%65 Doğa, %25 Top 3 Ödül &amp; %10 Platform</span>
                  </div>
                  <p className="howto-step-copy">
                    Oyuncu 0 MON öder; sponsor havuzunun <strong>%65&apos;i Doğa Fonuna</strong>,{" "}
                    <strong>%25&apos;i Top 3 oyuncuya</strong>, <strong>%10&apos;u Platform &amp; Gas Hazinesine</strong>{" "}
                    ayrılır. En büyük sponsor adanın orta direğinde görünür; temizleyenler imzalı{" "}
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      <Award size={12} color="#d9f99d" />
                      <strong>Eko-Katkı Karnesi</strong>
                    </span>{" "}
                    kazanır.
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-cream"
              style={{ width: "100%", marginTop: 14 }}
              onClick={() => setOpen(false)}
            >
              <Play size={14} />
              <span>Anladım, Başlayalım!</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
