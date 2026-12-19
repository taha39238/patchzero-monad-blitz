import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Address, Hex } from "viem";
import {
  cancelMetaMaskQrPending,
  disconnectMetaMaskQr,
  startMetaMaskQrConnect,
} from "./metamaskQr";
import {
  MONAD_TESTNET_CHAIN_ID,
  addMonadTestnetChain,
  connectInjectedWallet,
  ensureMonadTestnetChain,
  findMetaMaskWallet,
  isMetaMaskWallet,
  parseChainId,
  parseWalletError,
  readMonBalance,
  readWalletChainId,
  requestWalletRefresh,
  sendExternalBountyFund,
  sendExternalNatureDonation,
  sendExternalSponsorRound,
  subscribeWalletProviders,
  type DiscoveredWallet,
} from "./walletManager";

const SAVED_EXT_WALLET_KEY = "patchzero_v7_ext_wallet_rdns";

interface WalletContextValue {
  wallets: DiscoveredWallet[];
  metaMaskWallet: DiscoveredWallet | null;
  externalAddress: Address | null;
  externalChainId: number | null;
  isWrongNetwork: boolean;
  isSwitchingNetwork: boolean;
  externalProviderName: string | null;
  externalBalanceMon: string;
  activeWallet: DiscoveredWallet | null;
  isConnecting: boolean;
  connectError: string | null;
  qrUri: string | null;
  qrExpiresAt: number | null;
  qrLoading: boolean;
  qrError: string | null;
  modalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
  connect: (wallet: DiscoveredWallet) => Promise<void>;
  startMetaMaskQr: (forceRefresh?: boolean) => Promise<void>;
  cancelMetaMaskQr: (immediate?: boolean) => void;
  disconnect: () => void;
  refreshBalance: () => Promise<void>;
  refreshWallets: () => void;
  clearError: () => void;
  switchToMonadTestnet: () => Promise<boolean>;
  addMonadNetwork: () => Promise<boolean>;
  fundBountyExternal: (contractAddress: Address, roundId: number, amountMon: string) => Promise<Hex>;
  sponsorRoundExternal: (
    contractAddress: Address,
    roundId: number,
    sponsorLabel: string,
    natureBps: number,
    targetUnits: number,
    amountMon: string
  ) => Promise<Hex>;
  donateToNatureFundExternal: (contractAddress: Address, roundId: number, amountMon: string) => Promise<Hex>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([]);
  const [activeWallet, setActiveWallet] = useState<DiscoveredWallet | null>(null);
  const [externalAddress, setExternalAddress] = useState<Address | null>(null);
  const [externalChainId, setExternalChainId] = useState<number | null>(null);
  const [externalBalanceMon, setExternalBalanceMon] = useState<string>("0.0000");
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSwitchingNetwork, setIsSwitchingNetwork] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [qrUri, setQrUri] = useState<string | null>(null);
  const [qrExpiresAt, setQrExpiresAt] = useState<number | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const qrAttemptRef = useRef(0);

  const metaMaskWallet = useMemo(() => findMetaMaskWallet(wallets), [wallets]);

  const isWrongNetwork = Boolean(
    externalAddress && externalChainId !== null && externalChainId !== MONAD_TESTNET_CHAIN_ID
  );

  useEffect(() => {
    return subscribeWalletProviders((list) => {
      setWallets(list);
    });
  }, []);

  const refreshBalance = useCallback(async () => {
    if (!externalAddress) return;
    if (externalChainId !== null && externalChainId !== MONAD_TESTNET_CHAIN_ID) return;
    const bal = await readMonBalance(externalAddress);
    setExternalBalanceMon(bal);
  }, [externalAddress, externalChainId]);

  useEffect(() => {
    if (!externalAddress) return;
    void refreshBalance();
  }, [externalAddress, externalChainId, refreshBalance]);

  // Passive restore if the user previously authorized MetaMask on this origin (silent eth_accounts, zero popup!)
  useEffect(() => {
    if (wallets.length === 0 || externalAddress) return;
    const savedRdns = localStorage.getItem(SAVED_EXT_WALLET_KEY);
    if (!savedRdns) return;
    const match = wallets.find((w) => w.rdns === savedRdns && isMetaMaskWallet(w));
    if (!match) {
      if (!wallets.some((w) => w.rdns === savedRdns)) return;
      localStorage.removeItem(SAVED_EXT_WALLET_KEY);
      return;
    }
    void match.provider
      .request({ method: "eth_accounts" })
      .then(async (res) => {
        const list = res as string[];
        if (Array.isArray(list) && list.length > 0) {
          const cid = await readWalletChainId(match.provider);
          setActiveWallet(match);
          setExternalAddress(list[0] as Address);
          setExternalChainId(cid);
        }
      })
      .catch(() => {});
  }, [wallets, externalAddress]);

  // Listen to MetaMask / Rabby / Phantom account & chain switches
  useEffect(() => {
    const p = activeWallet?.provider;
    if (!p?.on || !p?.removeListener) return;

    const onAccountsChanged = (accounts: unknown) => {
      const arr = accounts as string[];
      if (!Array.isArray(arr) || arr.length === 0) {
        setExternalAddress(null);
        setExternalChainId(null);
        setActiveWallet(null);
        setExternalBalanceMon("0.0000");
        localStorage.removeItem(SAVED_EXT_WALLET_KEY);
      } else {
        setExternalAddress(arr[0] as Address);
      }
    };

    const onChainChanged = (rawChainId: unknown) => {
      const parsed = parseChainId(rawChainId);
      setExternalChainId(parsed);
      if (parsed === MONAD_TESTNET_CHAIN_ID) {
        setConnectError(null);
        void refreshBalance();
      }
    };

    p.on("accountsChanged", onAccountsChanged);
    p.on("chainChanged", onChainChanged);
    return () => {
      p.removeListener?.("accountsChanged", onAccountsChanged);
      p.removeListener?.("chainChanged", onChainChanged);
    };
  }, [activeWallet, refreshBalance]);

  const refreshWallets = useCallback(() => {
    requestWalletRefresh();
  }, []);

  const clearError = useCallback(() => {
    setConnectError(null);
    setQrError(null);
  }, []);

  const cancelMetaMaskQr = useCallback((immediate = false) => {
    qrAttemptRef.current += 1;
    cancelMetaMaskQrPending(immediate);
    setQrUri(null);
    setQrExpiresAt(null);
    setQrLoading(false);
    setQrError(null);
  }, []);

  const startMetaMaskQr = useCallback(
    async (forceRefresh = false) => {
      if (externalAddress) return;
      const attemptId = ++qrAttemptRef.current;
      setQrError(null);
      setQrLoading(true);
      if (forceRefresh) {
        setQrUri(null);
        setQrExpiresAt(null);
      }

      try {
        const res = await startMetaMaskQrConnect(
          (uri, expiresAt) => {
            if (qrAttemptRef.current === attemptId) {
              setQrUri(uri);
              setQrExpiresAt(expiresAt);
              setQrLoading(false);
            }
          },
          { forceRefresh }
        );

        if (qrAttemptRef.current !== attemptId) return;

        setActiveWallet(res.wallet);
        setExternalAddress(res.address);
        setExternalChainId(res.chainId);
        setQrUri(null);
        setQrExpiresAt(null);
        setQrLoading(false);
        setQrError(null);
        const bal = await readMonBalance(res.address);
        if (qrAttemptRef.current !== attemptId) return;
        setExternalBalanceMon(bal);
        if (res.chainId !== null && res.chainId !== MONAD_TESTNET_CHAIN_ID) {
          setConnectError(
            res.switchError ||
              "Cüzdan bağlandı ancak Monad Testnet (10143) ağında değil. Aşağıdan tek tıkla ağa geçebilirsin."
          );
        } else {
          setModalOpen(false);
        }
      } catch (err) {
        if (qrAttemptRef.current !== attemptId) return;
        setQrError(parseWalletError(err));
        setQrExpiresAt(null);
        setQrLoading(false);
      }
    },
    [externalAddress]
  );

  const connect = useCallback(
    async (wallet: DiscoveredWallet) => {
      cancelMetaMaskQr(true);
      setIsConnecting(true);
      setConnectError(null);
      try {
        const res = await connectInjectedWallet(wallet);
        setActiveWallet(wallet);
        setExternalAddress(res.address);
        setExternalChainId(res.chainId);
        localStorage.setItem(SAVED_EXT_WALLET_KEY, wallet.rdns);
        const bal = await readMonBalance(res.address);
        setExternalBalanceMon(bal);
        if (res.chainId !== null && res.chainId !== MONAD_TESTNET_CHAIN_ID) {
          setConnectError(
            res.switchError ||
              "Cüzdan bağlandı ancak Monad Testnet (10143) ağında değil. Aşağıdan tek tıkla ağa geçebilirsin."
          );
        } else {
          setModalOpen(false);
        }
      } catch (err) {
        setConnectError(parseWalletError(err));
      } finally {
        setIsConnecting(false);
      }
    },
    [cancelMetaMaskQr]
  );

  const switchToMonadTestnet = useCallback(async (): Promise<boolean> => {
    if (!activeWallet) return false;
    setIsSwitchingNetwork(true);
    setConnectError(null);
    try {
      const cid = await ensureMonadTestnetChain(activeWallet.provider);
      setExternalChainId(cid);
      if (externalAddress && cid === MONAD_TESTNET_CHAIN_ID) {
        const bal = await readMonBalance(externalAddress);
        setExternalBalanceMon(bal);
      }
      return cid === MONAD_TESTNET_CHAIN_ID;
    } catch (err) {
      setConnectError(parseWalletError(err));
      return false;
    } finally {
      setIsSwitchingNetwork(false);
    }
  }, [activeWallet, externalAddress]);

  const addMonadNetwork = useCallback(async (): Promise<boolean> => {
    if (!activeWallet) return false;
    setIsSwitchingNetwork(true);
    setConnectError(null);
    try {
      await addMonadTestnetChain(activeWallet.provider);
      const cid = await readWalletChainId(activeWallet.provider);
      setExternalChainId(cid);
      return true;
    } catch (err) {
      setConnectError(parseWalletError(err));
      return false;
    } finally {
      setIsSwitchingNetwork(false);
    }
  }, [activeWallet]);

  const disconnect = useCallback(() => {
    cancelMetaMaskQr(true);
    void disconnectMetaMaskQr();
    setActiveWallet(null);
    setExternalAddress(null);
    setExternalChainId(null);
    setExternalBalanceMon("0.0000");
    setConnectError(null);
    localStorage.removeItem(SAVED_EXT_WALLET_KEY);
  }, [cancelMetaMaskQr]);

  const fundBountyExternal = useCallback(
    async (contractAddress: Address, roundId: number, amountMon: string): Promise<Hex> => {
      if (!activeWallet || !externalAddress) {
        throw new Error("Önce harici cüzdan bağlayın");
      }
      try {
        const hash = await sendExternalBountyFund(
          activeWallet.provider,
          externalAddress,
          contractAddress,
          roundId,
          amountMon
        );
        setExternalChainId(MONAD_TESTNET_CHAIN_ID);
        void refreshBalance();
        return hash;
      } catch (err) {
        throw new Error(parseWalletError(err));
      }
    },
    [activeWallet, externalAddress, refreshBalance]
  );

  const sponsorRoundExternal = useCallback(
    async (
      contractAddress: Address,
      roundId: number,
      sponsorLabel: string,
      natureBps: number,
      targetUnits: number,
      amountMon: string
    ): Promise<Hex> => {
      if (!activeWallet || !externalAddress) {
        throw new Error("Önce harici cüzdan bağlayın");
      }
      try {
        const hash = await sendExternalSponsorRound(
          activeWallet.provider,
          externalAddress,
          contractAddress,
          roundId,
          sponsorLabel,
          natureBps,
          targetUnits,
          amountMon
        );
        setExternalChainId(MONAD_TESTNET_CHAIN_ID);
        void refreshBalance();
        return hash;
      } catch (err) {
        throw new Error(parseWalletError(err));
      }
    },
    [activeWallet, externalAddress, refreshBalance]
  );

  const donateToNatureFundExternal = useCallback(
    async (contractAddress: Address, roundId: number, amountMon: string): Promise<Hex> => {
      if (!activeWallet || !externalAddress) {
        throw new Error("Önce harici cüzdan bağlayın");
      }
      try {
        const hash = await sendExternalNatureDonation(
          activeWallet.provider,
          externalAddress,
          contractAddress,
          roundId,
          amountMon
        );
        setExternalChainId(MONAD_TESTNET_CHAIN_ID);
        void refreshBalance();
        return hash;
      } catch (err) {
        throw new Error(parseWalletError(err));
      }
    },
    [activeWallet, externalAddress, refreshBalance]
  );

  return (
    <WalletContext.Provider
      value={{
        wallets,
        metaMaskWallet,
        externalAddress,
        externalChainId,
        isWrongNetwork,
        isSwitchingNetwork,
        externalProviderName: activeWallet?.name ?? null,
        externalBalanceMon,
        activeWallet,
        isConnecting,
        connectError,
        qrUri,
        qrExpiresAt,
        qrLoading,
        qrError,
        modalOpen,
        openModal: () => {
          setConnectError(null);
          setQrError(null);
          requestWalletRefresh();
          setModalOpen(true);
        },
        closeModal: () => {
          cancelMetaMaskQr(true);
          setModalOpen(false);
        },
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
        sponsorRoundExternal,
        donateToNatureFundExternal,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useWallet must be used inside WalletProvider");
  }
  return ctx;
}
