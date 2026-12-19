import { AlertCircle, AlertTriangle, Compass } from "lucide-react";
import { useEffect, useState } from "react";
import { LandingView } from "./LandingView";
import { PlayView } from "./PlayView";
import { StageView } from "./StageView";
import { WalletConnectModal } from "./components/WalletConnectModal";
import { APP_BRAND_NAME } from "./config/brand";
import { fetchAppInfo, type AppInfo } from "./oceanClient";
import { WalletProvider, useWallet } from "./wallet/WalletContext";

type AppRoute = "landing" | "stage" | "play";

function parseRoute(pathname: string): AppRoute {
  if (pathname.startsWith("/stage") || pathname.startsWith("/host")) return "stage";
  if (
    pathname.startsWith("/play") ||
    pathname.startsWith("/join") ||
    pathname.startsWith("/tip") ||
    pathname.startsWith("/sponsor")
  ) {
    return "play";
  }
  return "landing";
}

function WrongNetworkBanner() {
  const { isWrongNetwork, externalChainId, isSwitchingNetwork, switchToMonadTestnet } = useWallet();
  if (!isWrongNetwork) return null;
  return (
    <div className="wrong-network-banner" role="alert">
      <div className="wrong-network-inner">
        <AlertTriangle size={15} color="#fbbf24" style={{ flexShrink: 0 }} />
        <span>
          Cüzdanın şu an <strong>Chain #{externalChainId}</strong> ağında. Ödül ve bağış işlemleri için{" "}
          <strong>Monad Testnet (10143)</strong> ağına geç.
        </span>
        <button
          type="button"
          className="btn btn-cream btn-xs"
          disabled={isSwitchingNetwork}
          onClick={() => void switchToMonadTestnet()}
        >
          {isSwitchingNetwork ? "Geçiliyor..." : "Monad Testnet'e Geç"}
        </button>
      </div>
    </div>
  );
}

function AppContent() {
  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname));
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetchAppInfo()
      .then((info) => {
        if (!info.contractAddress) {
          setLoadError("Kontrat adresi yapılandırılmadı");
        } else {
          setAppInfo(info);
          if (parseRoute(window.location.pathname) === "stage" && !info.isHostAllowed) {
            window.history.replaceState({}, "", "/join");
            setRoute("play");
          }
        }
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    const onPop = () => {
      const next = parseRoute(window.location.pathname);
      if (next === "stage" && appInfo && !appInfo.isHostAllowed) {
        window.history.replaceState({}, "", "/join");
        setRoute("play");
        return;
      }
      setRoute(next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [appInfo]);

  const navigate = (targetUrl: string) => {
    const parsed = new URL(targetUrl, window.location.origin);
    let next = parseRoute(parsed.pathname);
    if (next === "stage" && appInfo && !appInfo.isHostAllowed) {
      next = "play";
      window.history.pushState({}, "", "/join");
      setRoute(next);
      return;
    }
    window.history.pushState({}, "", `${parsed.pathname}${parsed.search}`);
    setRoute(next);
  };

  return (
    <div className={route === "landing" ? "landing-root" : "ocean-shell"}>
      <WrongNetworkBanner />
      {loadError ? (
        <div className="state-center-shell">
          <div className="plate state-card">
            <AlertCircle size={22} strokeWidth={1.7} color="#dc2626" />
            <h2 className="state-heading">Bağlantı kurulamadı</h2>
            <p className="state-copy">{loadError}</p>
          </div>
        </div>
      ) : !appInfo ? (
        <div className="state-center-shell">
          <div className="plate state-card">
            <Compass size={22} strokeWidth={1.7} color="#F5F5DC" />
            <h2 className="state-heading">{APP_BRAND_NAME} Ada Arenası</h2>
            <p className="state-copy">3B Dünya ve Monad Testnet bağlantısı hazırlanıyor</p>
          </div>
        </div>
      ) : route === "landing" ? (
        <LandingView appInfo={appInfo} onNavigate={navigate} />
      ) : route === "play" || !appInfo.isHostAllowed ? (
        <PlayView appInfo={appInfo} onGoHome={() => navigate("/")} />
      ) : (
        <StageView
          appInfo={appInfo}
          onSwitchToPlay={() => navigate("/play?solo=1")}
          onGoHome={() => navigate("/")}
        />
      )}
      <WalletConnectModal contractAddress={appInfo?.contractAddress} />
    </div>
  );
}

export default function App() {
  return (
    <WalletProvider>
      <AppContent />
    </WalletProvider>
  );
}
