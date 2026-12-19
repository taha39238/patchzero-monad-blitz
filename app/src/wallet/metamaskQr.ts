import { createEVMClient, type MetamaskConnectEVM } from "@metamask/connect-evm";
import type { Address } from "viem";
import { MONAD_RPC_URL } from "../oceanClient";
import {
  MONAD_TESTNET_CHAIN_ID,
  MONAD_TESTNET_HEX_CHAIN_ID,
  MONAD_TESTNET_PARAMS,
  ensureMonadTestnetChain,
  isMobileBrowser,
  parseWalletError,
  readWalletChainId,
  type DiscoveredWallet,
  type Eip1193Provider,
} from "./walletManager";

const QR_TTL_MS = 55_000;
let evmClientPromise: Promise<MetamaskConnectEVM> | null = null;
let evmClientInstance: MetamaskConnectEVM | null = null;
let disconnectInFlight: Promise<void> | null = null;
let activeAttemptToken = 0;
let deferredCancelTimer: ReturnType<typeof setTimeout> | null = null;
let pendingConnect: {
  promise: Promise<MetaMaskQrConnectResult>;
  lastUri: string | null;
  expiresAt: number | null;
  listeners: Set<(uri: string, expiresAt: number) => void>;
} | null = null;

function safeDisconnectClient(client: MetamaskConnectEVM): Promise<void> {
  if (disconnectInFlight) return disconnectInFlight;
  disconnectInFlight = client
    .disconnect()
    .catch(() => {})
    .finally(() => {
      disconnectInFlight = null;
    });
  return disconnectInFlight;
}

async function getOrCreateMetaMaskQrClient(): Promise<MetamaskConnectEVM> {
  if (evmClientInstance) return evmClientInstance;
  if (!evmClientPromise) {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://localhost:5180";
    evmClientPromise = createEVMClient({
      dapp: {
        name: "PatchZero",
        url: origin,
        iconUrl: undefined,
      },
      api: {
        supportedNetworks: {
          "0x1": "https://ethereum-rpc.publicnode.com",
          [MONAD_TESTNET_HEX_CHAIN_ID]: MONAD_RPC_URL,
        },
      },
      analytics: {
        enabled: false,
      },
      ui: {
        headless: true,
        preferExtension: false,
        showInstallModal: !isMobileBrowser(),
      },
      skipAutoAnnounce: true,
    })
      .then((client) => {
        evmClientInstance = client;
        return client;
      })
      .catch((err) => {
        evmClientPromise = null;
        throw err;
      });
  }
  return evmClientPromise;
}

/**
 * Preserves the native `metamask://connect/mwp?...` scheme emitted by the SDK for QR codes.
 */
export function normalizeMetaMaskQrUri(rawUri: string): string {
  return rawUri.trim();
}

export function toMetaMaskUniversalQrUri(rawUri: string): string {
  const trimmed = rawUri.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^metamask:\/\/connect/i.test(trimmed)) {
    return trimmed.replace(/^metamask:\/\/connect/i, "https://metamask.app.link/connect");
  }
  if (/^metamask:\/\//i.test(trimmed)) {
    return trimmed.replace(/^metamask:\/\//i, "https://metamask.app.link/");
  }
  return trimmed;
}

export interface MetaMaskQrConnectResult {
  wallet: DiscoveredWallet;
  address: Address;
  chainId: number | null;
  switchError?: string;
}

/**
 * Initiates a headless MetaMask Mobile QR pairing flow via @metamask/connect-evm,
 * emits the native pairing URI to `onDisplayUri`, and switches to Monad Testnet (10143).
 */
export async function startMetaMaskQrConnect(
  onDisplayUri: (uri: string, expiresAt: number) => void,
  options?: { forceRefresh?: boolean }
): Promise<MetaMaskQrConnectResult> {
  if (deferredCancelTimer) {
    clearTimeout(deferredCancelTimer);
    deferredCancelTimer = null;
  }

  if (
    !options?.forceRefresh &&
    pendingConnect &&
    (!pendingConnect.expiresAt || pendingConnect.expiresAt > Date.now() + 3_000)
  ) {
    pendingConnect.listeners.add(onDisplayUri);
    if (pendingConnect.lastUri && pendingConnect.expiresAt) {
      onDisplayUri(pendingConnect.lastUri, pendingConnect.expiresAt);
    }
    return pendingConnect.promise;
  }

  const attemptToken = ++activeAttemptToken;
  const listeners = new Set<(uri: string, expiresAt: number) => void>([onDisplayUri]);
  const attemptEntry: NonNullable<typeof pendingConnect> = {
    promise: null as unknown as Promise<MetaMaskQrConnectResult>,
    lastUri: null,
    expiresAt: null,
    listeners,
  };
  pendingConnect = attemptEntry;

  const run = (async (): Promise<MetaMaskQrConnectResult> => {
    const client = await getOrCreateMetaMaskQrClient();

    if (attemptToken !== activeAttemptToken) {
      throw new Error("QR bağlantısı iptal edildi");
    }

    if (disconnectInFlight) {
      await disconnectInFlight;
    }

    if (attemptToken !== activeAttemptToken) {
      throw new Error("QR bağlantısı iptal edildi");
    }

    if (client.status !== "disconnected") {
      await safeDisconnectClient(client);
    }

    if (attemptToken !== activeAttemptToken) {
      throw new Error("QR bağlantısı iptal edildi");
    }

    const sdkProvider = client.getProvider();
    const handleDisplayUri = (uri: string) => {
      if (attemptToken === activeAttemptToken && uri) {
        const qrUri = normalizeMetaMaskQrUri(uri);
        if (qrUri) {
          const expiresAt = Date.now() + QR_TTL_MS;
          attemptEntry.lastUri = qrUri;
          attemptEntry.expiresAt = expiresAt;
          for (const listener of attemptEntry.listeners) {
            listener(qrUri, expiresAt);
          }
        }
      }
    };

    sdkProvider.on("display_uri", handleDisplayUri);

    try {
      const res = await client.connect({
        chainIds: ["0x1"],
        forceRequest: true,
      });

      if (!res.accounts || res.accounts.length === 0) {
        throw new Error("Cüzdan hesabı seçilmedi");
      }

      const eipProvider = sdkProvider as unknown as Eip1193Provider;
      const wallet: DiscoveredWallet = {
        uuid: "metamask-mobile-qr",
        name: "MetaMask Mobil",
        icon: "",
        rdns: "io.metamask.mobile",
        provider: eipProvider,
      };

      const initialChainId = await readWalletChainId(eipProvider);
      try {
        await client.switchChain({
          chainId: MONAD_TESTNET_HEX_CHAIN_ID,
          chainConfiguration: {
            chainId: MONAD_TESTNET_HEX_CHAIN_ID,
            chainName: MONAD_TESTNET_PARAMS.chainName,
            nativeCurrency: { ...MONAD_TESTNET_PARAMS.nativeCurrency },
            rpcUrls: [...MONAD_TESTNET_PARAMS.rpcUrls],
            blockExplorerUrls: [...MONAD_TESTNET_PARAMS.blockExplorerUrls],
          },
        });
        const switchedChainId = (await readWalletChainId(eipProvider)) ?? MONAD_TESTNET_CHAIN_ID;
        return {
          wallet,
          address: res.accounts[0] as Address,
          chainId: switchedChainId,
        };
      } catch (primarySwitchErr) {
        const parsedPrimary = parseWalletError(primarySwitchErr);
        if (/iptal edildi|rejected|denied/i.test(parsedPrimary)) {
          const latestChainId = (await readWalletChainId(eipProvider)) ?? initialChainId;
          return {
            wallet,
            address: res.accounts[0] as Address,
            chainId: latestChainId,
            switchError: parsedPrimary,
          };
        }
        try {
          const fallbackChainId = await ensureMonadTestnetChain(eipProvider);
          return {
            wallet,
            address: res.accounts[0] as Address,
            chainId: fallbackChainId,
          };
        } catch (switchErr) {
          const latestChainId = (await readWalletChainId(eipProvider)) ?? initialChainId;
          return {
            wallet,
            address: res.accounts[0] as Address,
            chainId: latestChainId,
            switchError: parseWalletError(switchErr),
          };
        }
      }
    } finally {
      sdkProvider.off("display_uri", handleDisplayUri);
      if (pendingConnect === attemptEntry) {
        pendingConnect = null;
      }
    }
  })();

  attemptEntry.promise = run;
  return run;
}

export function cancelMetaMaskQrPending(immediate = false): void {
  if (deferredCancelTimer) {
    clearTimeout(deferredCancelTimer);
    deferredCancelTimer = null;
  }
  const doCancel = () => {
    deferredCancelTimer = null;
    pendingConnect = null;
    activeAttemptToken += 1;
    if (evmClientInstance && evmClientInstance.status === "connecting") {
      void safeDisconnectClient(evmClientInstance);
    }
  };
  if (immediate) {
    doCancel();
  } else {
    deferredCancelTimer = setTimeout(doCancel, 200);
  }
}

export async function disconnectMetaMaskQr(): Promise<void> {
  if (deferredCancelTimer) {
    clearTimeout(deferredCancelTimer);
    deferredCancelTimer = null;
  }
  pendingConnect = null;
  activeAttemptToken += 1;
  if (!evmClientInstance) return;
  await safeDisconnectClient(evmClientInstance);
}
