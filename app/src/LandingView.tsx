import {
  ArrowRight,
  Award,
  Coins,
  Compass,
  ExternalLink,
  Info,
  Layers,
  Play,
  QrCode,
  ShieldCheck,
  Sprout,
  TreePine,
  Tv,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
  fetchRoomState,
  fetchTrophyMetadata,
  hostRoomAction,
  subscribeArenaEvents,
  type AppInfo,
  type ArenaSnapshot,
  type RoomState,
  type TelemetryRunner,
  type TrophyMetadata,
} from "./oceanClient";
import { useWallet } from "./wallet/WalletContext";
import { shortAddress } from "./wallet/walletManager";
import { EcoPassportSection } from "./components/EcoPassportSection";
import { HowToPlayModal } from "./components/HowToPlayModal";
import { IslandScene } from "./world3d/IslandScene";

interface LandingViewProps {
  appInfo: AppInfo;
  onNavigate: (path: string) => void;
}

export function LandingView({ appInfo, onNavigate }: LandingViewProps) {
  const { externalAddress, externalBalanceMon, openModal } = useWallet();
  const [snapshot, setSnapshot] = useState<ArenaSnapshot | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [trophy, setTrophy] = useState<TrophyMetadata | null>(null);
  const [pinInput, setPinInput] = useState<string>("");
  const [pinErr, setPinErr] = useState<string | null>(null);
  const [hostCreating, setHostCreating] = useState(false);
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted);
  const [impactTipOpen, setImpactTipOpen] = useState<boolean>(false);
  const [pulseTab, setPulseTab] = useState<"cleaners" | "donors">("cleaners");
  const telemetryMapRef = useRef<Map<string, TelemetryRunner>>(new Map());
  const [runnerIds, setRunnerIds] = useState<string[]>([]);

  useEffect(() => {
    void fetchArenaSnapshot()
      .then((snap) => {
        setSnapshot(snap);
        if (snap.lastTokenId > 0 && appInfo.contractAddress) {
          void fetchTrophyMetadata(appInfo.contractAddress, snap.lastTokenId).then((m) => {
            if (m) setTrophy(m);
          });
        }
      })
      .catch(() => {});
    void fetchRoomState().then(setRoom).catch(() => {});

    const unsub = subscribeArenaEvents(
      (snap) => setSnapshot(snap),
      (runners) => {
        const nextMap = new Map<string, TelemetryRunner>();
        const ids: string[] = [];
        for (const r of runners) {
          nextMap.set(r.id, { ...r, updatedAt: performance.now() });
          ids.push(r.id);
        }
        telemetryMapRef.current = nextMap;
        setRunnerIds(ids);
      },
      (r) => setRoom(r)
    );
    return () => unsub();
  }, [appInfo.contractAddress]);

  const cleanPin = useMemo(() => pinInput.replace(/\D/g, "").slice(0, 6), [pinInput]);

  const natureFundMon = snapshot?.natureFundMon ?? "0.0000";
  const saplingsCount = useMemo(() => estimateSaplings(natureFundMon), [natureFundMon]);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    if (cleanPin.length !== 6) {
      setPinErr("6 haneli oda PIN kodunu girin");
      return;
    }
    setPinErr(null);
    onNavigate(`/join?pin=${cleanPin}`);
  };

  const handleHostRoom = async () => {
    soundEngine.unlock();
    if (room && room.phase !== "PODIUM" && room.playerCount > 0) {
      onNavigate("/stage");
      return;
    }
    setHostCreating(true);
    try {
      await hostRoomAction("create", { durationSec: 180 });
      onNavigate("/stage");
    } catch {
      onNavigate("/stage");
    } finally {
      setHostCreating(false);
    }
  };

  return (
    <div className="landing-scroll-shell">
      {/* Fully Transparent Navbar Over Live 3D World */}
      <header className="site-nav">
        <div className="site-nav-inner">
          <div className="site-brand" onClick={() => onNavigate("/")} role="button" tabIndex={0}>
            <div className="brand-title">{APP_BRAND_NAME}</div>
          </div>

          <nav className="site-nav-links" aria-label="Bölümler">
            <a href="#nasil-oynanir">Nasıl Oynanır</a>
            <a href="#monad-mimari">Paralel EVM</a>
            <a href="#eko-pasaport">Eko-Katkı Karnesi</a>
            <a href="#kupa-vitrini">Kupa &amp; Ödül</a>
          </nav>

          <div className="site-nav-actions">
            <div className="net-pill">
              <span className="net-dot" />
              <span>Monad Testnet · 10143</span>
            </div>

            <button
              type="button"
              className="fps-icon-btn khaki-glass-pill"
              aria-label={muted ? "Sesi aç" : "Sesi kapat"}
              onClick={() => {
                soundEngine.unlock();
                setMuted(soundEngine.toggleMute());
              }}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>

            <button
              type="button"
              className={`btn ${externalAddress ? "btn-wallet-on" : "btn-khaki"}`}
              onClick={() => {
                soundEngine.unlock();
                openModal();
              }}
            >
              <Wallet size={15} />
              {externalAddress ? (
                <span className="tabular-num">
                  {shortAddress(externalAddress)} · {externalBalanceMon} MON
                </span>
              ) : (
                <span>Cüzdan Bağla</span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Stage: Live 3D 204.800 Unit Trash & Grass Island Behind Dedicated Game Portal */}
      <section className="hero-portal">
        <div className="hero-3d-bg">
          <IslandScene
            mode="showcase"
            snapshot={snapshot}
            runnerIds={runnerIds}
            telemetryMapRef={telemetryMapRef}
          />
          <div className="hero-scrim" />
        </div>

        <div className="hero-content-grid">
          <div className="hero-editorial">
            <div className="hero-eyebrow">
              <Zap size={13} color="#F5F5DC" />
              <span>CANLI ÇOK OYUNCULU 3B TEMİZLİK ARENASI</span>
            </div>

            <h1 className="hero-headline">
              ATIK ADASINI SÜPÜR.
              <br />
              <span>ZİNCİRDE KAZAN.</span>
            </h1>

            <p className="hero-lead">
              204.800 birim gerçek 3B atığı birinci şahıs vakum süpürgenle temizle, altından rüzgarda
              dalgalanan yeşil çayırları çıkar. Salondaki herkes QR ile lobiye katılsın, yönetici
              başlatsın, her parça Monad üzerinde ~400ms&apos;de onaylansın.
            </p>

            <div className="hero-kpi-strip">
              <div className="hero-kpi-box">
                <span className="kpi-lbl">Aktif Ödül Havuzu</span>
                <strong className="kpi-val tabular-num" style={{ color: "#F5F5DC" }}>
                  {snapshot?.bountyMon ?? "0.100"} MON
                </strong>
                <span className="kpi-sub">%65 Doğa · %25 Top 3 · %10 Platform</span>
              </div>

              <div className="hero-kpi-box">
                <span className="kpi-lbl">Canlı Oda Durumu</span>
                <strong className="kpi-val tabular-num">
                  {room ? `PIN ${room.pin.slice(0, 3)} ${room.pin.slice(3)} · ${room.playerCount} Kişi` : "Hazır"}
                </strong>
                <span className="kpi-sub">QR &amp; PIN Çok Oyunculu</span>
              </div>

              <div className="hero-kpi-box">
                <span className="kpi-lbl">Paralel İşlem</span>
                <strong className="kpi-val tabular-num" style={{ color: "#d9f99d" }}>
                  {snapshot?.totalTxCount ?? 0} Tx · Tur #{snapshot?.roundId ?? 1}
                </strong>
                <span className="kpi-sub">~400ms Finalite</span>
              </div>

              {/* Live Nature Impact Counter */}
              <div
                className="hero-kpi-box hero-impact-box"
                onMouseEnter={() => setImpactTipOpen(true)}
                onMouseLeave={() => setImpactTipOpen(false)}
              >
                <div className="kpi-head-row">
                  <span className="kpi-lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Sprout size={12} color="#d9f99d" />
                    <span>{NATURE_FUND_NAME}</span>
                  </span>
                  <button
                    type="button"
                    className="impact-info-btn"
                    aria-label="Doğa Fonu Açıklaması"
                    onClick={() => setImpactTipOpen((v) => !v)}
                  >
                    <Info size={12} />
                  </button>
                </div>
                <strong className="kpi-val tabular-num" style={{ color: "#ecfccb" }}>
                  {natureFundMon} MON (~{saplingsCount} Fidan)
                </strong>
                <span className="kpi-sub">GreenImpact Treasury · Testnet</span>

                {impactTipOpen && (
                  <div className="impact-tooltip" role="tooltip">
                    <div className="impact-tooltip-title">{NATURE_FUND_FULL_LABEL}</div>
                    <div>{NATURE_FUND_TOOLTIP}</div>
                  </div>
                )}
              </div>
            </div>

            <div className="hero-proof-links">
              {appInfo.contractAddress && (
                <div className="hero-contract-row">
                  <ShieldCheck size={14} color="#d9f99d" />
                  <span>Doğrulanmış Kontrat:</span>
                  <a
                    href={`${MONAD_EXPLORER_URL}/address/${appInfo.contractAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="tx-proof-link"
                  >
                    <span>{shortAddress(appInfo.contractAddress)}</span>
                    <ExternalLink size={12} />
                  </a>
                </div>
              )}

              {snapshot?.greenImpactTreasury && (
                <div className="hero-contract-row">
                  <TreePine size={14} color="#d9f99d" />
                  <span>GreenImpact Treasury:</span>
                  <a
                    href={`${MONAD_EXPLORER_URL}/address/${snapshot.greenImpactTreasury}`}
                    target="_blank"
                    rel="noreferrer"
                    className="tx-proof-link"
                  >
                    <span>{shortAddress(snapshot.greenImpactTreasury)}</span>
                    <ExternalLink size={12} />
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Dedicated Kahoot + Solo + Host Command Card */}
          <div className="hero-command-card">
            <div className="command-card-head">
              <div>
                <div className="command-kicker">ARENA GİRİŞ KAPISI</div>
                <h2 className="command-title">Odaya Katıl veya Yönet</h2>
              </div>
              <QrCode size={22} color="#F5F5DC" />
            </div>

            <form className="pin-join-form" onSubmit={handleJoinSubmit}>
              <label htmlFor="kahoot-pin-input" className="pin-label">
                6 HANELİ OYUN PIN KODU
              </label>
              <div className="pin-input-row">
                <input
                  id="kahoot-pin-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={7}
                  value={pinInput}
                  onChange={(e) => {
                    setPinInput(e.target.value);
                    setPinErr(null);
                  }}
                  placeholder={room?.pin ? `Örn. ${room.pin}` : "482 910"}
                  className="pin-code-input tabular-num"
                />
                <button type="submit" className="btn btn-cream pin-submit-btn">
                  <span>KATIL</span>
                  <ArrowRight size={16} />
                </button>
              </div>
              {pinErr && <div className="entry-err">{pinErr}</div>}
              {room && room.phase === "LOBBY" && (
                <button
                  type="button"
                  className="active-room-hint"
                  onClick={() => onNavigate(`/join?pin=${room.pin}`)}
                >
                  <span>
                    Aktif Lobi Algılandı: PIN {room.pin.slice(0, 3)} {room.pin.slice(3)} ({room.playerCount} kişi)
                  </span>
                  <span className="active-room-cta">Tıkla Katıl →</span>
                </button>
              )}
            </form>

            <div className="command-divider">
              <span>VEYA</span>
            </div>

            <div className="command-alt-actions">
              <button
                type="button"
                className="btn btn-host-cta"
                disabled={hostCreating}
                onClick={() => void handleHostRoom()}
              >
                <Tv size={16} color="#F5F5DC" />
                <div style={{ textAlign: "left", flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                    {hostCreating
                      ? "Oda Açılıyor..."
                      : room && room.phase === "LOBBY" && room.playerCount > 0
                        ? "Sahneyi Aç & Oyunu Başlat"
                        : "Yeni Oda Kur (Yönetici / Sahne)"}
                  </div>
                  <div style={{ fontSize: 11.5, color: "#d4dbc6", fontWeight: 400 }}>
                    Dev QR &amp; PIN ekranını aç, oyuncuları topla ve başlat
                  </div>
                </div>
                <ArrowRight size={15} />
              </button>

              <button
                type="button"
                className="btn btn-khaki-soft"
                style={{ width: "100%", justifyContent: "space-between", padding: "12px 16px" }}
                onClick={() => {
                  soundEngine.unlock();
                  onNavigate("/play?solo=1");
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Play size={15} color="#F5F5DC" />
                  <span>Tek Kişilik Hızlı Dalış (Lobi Beklemeden)</span>
                </span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 1: 3-Step Kahoot How-To-Play */}
      <section id="nasil-oynanir" className="portal-section">
        <div className="portal-section-inner">
          <div className="section-head">
            <span className="section-tag">3 ADIMDA CANLI ARENA</span>
            <h2 className="section-title">Kahoot Hızında Toplan, 3B FPS ile Yarış</h2>
          </div>

          <div className="steps-grid-3">
            <article className="step-feature-card">
              <div className="step-num tabular-num">01</div>
              <QrCode size={22} color="#F5F5DC" />
              <h3>QR Okut veya PIN Gir</h3>
              <p>
                Yönetici büyük ekranda oda kurduğunda dev bir QR kod ve 6 haneli PIN oluşur.
                Telefon kamerasıyla okutan herkes cüzdan kurmadan saniyeler içinde lobiye düşer.
              </p>
            </article>

            <article className="step-feature-card">
              <div className="step-num tabular-num">02</div>
              <Users size={22} color="#F5F5DC" />
              <h3>Lobide Bekle &amp; Başlat</h3>
              <p>
                Tüm oyuncular ana ekranda renkli operatör kartlarıyla toplanır. Yönetici{" "}
                <strong>OYUNU BAŞLAT</strong> dediğinde tüm cihazlarda senkron{" "}
                <strong>3 - 2 - 1</strong> sayacı başlar.
              </p>
            </article>

            <article className="step-feature-card">
              <div className="step-num tabular-num">03</div>
              <Coins size={22} color="#F5F5DC" />
              <h3>Süpür, Kazan &amp; Doğaya Bağışla</h3>
              <p>
                Sponsorların kilitlediği havuzun <strong>%65&apos;i otomatik</strong> olarak{" "}
                {NATURE_FUND_FULL_LABEL} cüzdanına, <strong>%25&apos;i Top 3 oyuncuya</strong>,{" "}
                <strong>%10&apos;u Platform &amp; Gas Hazinesine</strong> ayrılır. En büyük sponsorun adı adanın orta direğinde canlı görünür.
              </p>
            </article>
          </div>

          <div className="arena-pulse-card" aria-label="Canlı Arena Nabzı">
            <div className="arena-pulse-head">
              <div>
                <div className="section-tag">CANLI ARENA NABZI</div>
                <h3 style={{ margin: "4px 0 0", fontSize: 16 }}>Anlık Temizlik &amp; Doğa Fonu Sıralaması</h3>
              </div>
              <div className="arena-pulse-tabs" role="tablist" aria-label="Arena sıralama sekmeleri">
                <button
                  type="button"
                  role="tab"
                  aria-selected={pulseTab === "cleaners"}
                  className={`arena-pulse-tab ${pulseTab === "cleaners" ? "active" : ""}`}
                  onClick={() => setPulseTab("cleaners")}
                >
                  En Çok Temizleyenler
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={pulseTab === "donors"}
                  className={`arena-pulse-tab ${pulseTab === "donors" ? "active" : ""}`}
                  onClick={() => setPulseTab("donors")}
                >
                  Doğa Fonu Destekçileri
                </button>
              </div>
            </div>

            {pulseTab === "cleaners" ? (
              (snapshot?.captains?.length ?? 0) > 0 ? (
                <div className="arena-pulse-list">
                  {snapshot!.captains.slice(0, 5).map((c, idx) => (
                    <div key={c.address} className="arena-pulse-row">
                      <span className="arena-pulse-rank tabular-num">#{idx + 1}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <strong style={{ fontSize: 13 }}>{c.name || "Operatör"}</strong>
                        <div style={{ fontSize: 11.5, color: "#c2cca8" }} className="tabular-num">
                          {shortAddress(c.address)} · {c.chunks} sektör
                        </div>
                      </div>
                      <span className="tabular-num" style={{ fontWeight: 700, color: "#F5F5DC", fontSize: 13 }}>
                        {c.units.toLocaleString("tr-TR")} birim
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="arena-pulse-empty">
                  İlk tur temizlikleri başladığında canlı sıralama burada görünür.
                </div>
              )
            ) : (snapshot?.topDonors?.length ?? 0) > 0 ? (
              <div className="arena-pulse-list">
                {snapshot!.topDonors!.slice(0, 5).map((d) => (
                  <div key={d.address} className="arena-pulse-row">
                    <span className="arena-pulse-rank tabular-num">#{d.rank}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ fontSize: 13 }}>{d.name || shortAddress(d.address)}</strong>
                      <div style={{ fontSize: 11.5, color: "#c2cca8" }} className="tabular-num">
                        {shortAddress(d.address)} · {d.count} katkı
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span className="tabular-num" style={{ fontWeight: 700, color: "#d9f99d", fontSize: 13 }}>
                        {d.amountMon} MON
                      </span>
                      {d.lastTxHash && (
                        <a
                          href={`${MONAD_EXPLORER_URL}/tx/${d.lastTxHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="tx-proof-link"
                          aria-label="Bağış işlemini incele"
                        >
                          <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="arena-pulse-empty">
                İlk Doğa Fonu katkısı geldiğinde destekçiler burada listelenir.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Monad Parallel Architecture + Hybrid Wallet */}
      <section id="monad-mimari" className="portal-section portal-section-alt">
        <div className="portal-section-inner">
          <div className="section-head">
            <span className="section-tag">HİBRİT WEB3 + PARALEL EVM</span>
            <h2 className="section-title">Onay Penceresiz Hız, Gerçek Cüzdan Sahipliği</h2>
          </div>

          <div className="arch-grid-2">
            <div className="arch-card">
              <div className="arch-card-head">
                <Layers size={18} color="#F5F5DC" />
                <h3>256 Bağımsız Parça &amp; Zero-Revert</h3>
              </div>
              <p>
                Ada 16×16 = 256 bağımsız zincir içi depolama yuvasına ayrılır. 50 oyuncu aynı anda
                temizlik yaptığında her cüzdan kendi yuvasına yazar; iki kişi aynı sektörü milisaniye
                farkla bitirse bile işlem iptal olmaz, mikro-destek puanı yazılır.
              </p>
              <div className="arch-badges">
                <span>204.800 Birim Kapasite</span>
                <span>~400ms Onay</span>
                <span>Çakışmasız Paralel Kayıt</span>
              </div>
            </div>

            <div className="arch-card">
              <div className="arch-card-head">
                <Wallet size={18} color="#d9f99d" />
                <h3>Connect Wallet + Doğa Fonu Şeffaflığı</h3>
              </div>
              <p>
                MetaMask cüzdanını bağlayarak ödül havuzuna veya {NATURE_FUND_NAME}{" "}
                cüzdanına destek verebilir, maç sonu MON kazancını kendi cüzdanına aktarabilirsin.
                Tüm ödül ve bağış işlemleri anında Monad Testnet Explorer bağlantısıyla kanıtlanır.
              </p>
              <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <button type="button" className="btn btn-cream btn-xs" onClick={openModal}>
                  <Wallet size={13} />
                  <span>{externalAddress ? "Cüzdanını Yönet" : "Cüzdan Bağla"}</span>
                </button>
                <button type="button" className="btn btn-khaki btn-xs" onClick={() => onNavigate("/sponsor")}>
                  <Coins size={13} />
                  <span>Sponsor Ol &amp; Doğa Fonunu Destekle</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <EcoPassportSection
        defaultAddress={snapshot?.captains?.[0]?.address}
        connectedAddress={externalAddress}
      />

      {/* Section 3: On-Chain SVG Trophy Showcase */}
      <section id="kupa-vitrini" className="portal-section">
        <div className="portal-section-inner">
          <div className="trophy-showcase-box">
            <div style={{ flex: 1 }}>
              <div className="section-tag">ON-CHAIN ERC-721 HATIRA HARİTASI</div>
              <h2 className="section-title" style={{ marginTop: 6 }}>
                Her Tur Sonunda Zincir İçi SVG Kupa Basılır
              </h2>
              <p style={{ color: "#dce2ce", fontSize: 14, lineHeight: 1.55, maxWidth: 560 }}>
                IPFS veya harici sunucu yok: Tur bittiğinde 256 parçalık ada temizlik haritası %100
                Solidity içinde Base64 SVG olarak üretilir ve turun MVP oyuncusuna basılır.
              </p>
              <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
                <button type="button" className="btn btn-cream" onClick={() => onNavigate("/play?solo=1")}>
                  <Compass size={15} />
                  <span>Hemen Dene</span>
                </button>
                {appInfo.contractAddress && (
                  <a
                    href={`${MONAD_EXPLORER_URL}/address/${appInfo.contractAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-khaki"
                    style={{ textDecoration: "none" }}
                  >
                    <span>Monadscan&apos;de İncele</span>
                    <ExternalLink size={14} />
                  </a>
                )}
              </div>
            </div>

            <div className="trophy-preview-frame">
              {trophy ? (
                <div className="trophy-card-live">
                  <img src={trophy.image} alt={trophy.name} />
                  <div style={{ fontWeight: 700, fontSize: 13, marginTop: 8 }}>{trophy.name}</div>
                  <div style={{ fontSize: 11.5, color: "#d4dbc6" }}>
                    {trophy.attributes?.find((a) => a.trait_type === "Cleared Units")?.value ?? 0} birim
                  </div>
                </div>
              ) : (
                <div className="trophy-card-empty">
                  <Award size={36} color="#F5F5DC" />
                  <div style={{ fontWeight: 700, fontSize: 14, marginTop: 8 }}>
                    {APP_BRAND_NAME} Island Trophy
                  </div>
                  <div style={{ fontSize: 12, color: "#d4dbc6", marginTop: 4 }}>
                    İlk tur tamamlandığında zincir içi SVG haritası burada görünür
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <footer className="site-footer">
        <div>{APP_BRAND_NAME} · Monad Testnet (Chain ID 10143)</div>
        <div style={{ color: "#9da888" }}>
          204.800 Birim 3B Atık · %65 Otomatik Doğa Fonu · Hızlı Oturum Anahtarı
        </div>
      </footer>
      <HowToPlayModal />
    </div>
  );
}
