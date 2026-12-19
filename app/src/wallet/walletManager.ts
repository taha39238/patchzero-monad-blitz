import { encodeFunctionData, formatEther, parseEther, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { monadTestnet } from "viem/chains";
import {
  MONAD_EXPLORER_URL,
  MONAD_RPC_URL,
  OCEAN_ABI,
  publicClient,
  sendClientRawTxSync,
} from "../oceanClient";

export const MONAD_TESTNET_CHAIN_ID = 10143;
export const MONAD_TESTNET_HEX_CHAIN_ID = "0x279f"; // 10143

export const MONAD_TESTNET_PARAMS = {
  chainId: MONAD_TESTNET_HEX_CHAIN_ID,
  chainName: "Monad Testnet",
  nativeCurrency: { name: "Monad", symbol: "MON", decimals: 18 },
  rpcUrls: [MONAD_RPC_URL],
  blockExplorerUrls: [MONAD_EXPLORER_URL],
} as const;

export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
  isMetaMask?: boolean;
  isRabby?: boolean;
  isPhantom?: boolean;
  isBraveWallet?: boolean;
  isOkxWallet?: boolean;
  isCoinbaseWallet?: boolean;
  providers?: Eip1193Provider[];
}

export interface DiscoveredWallet {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
  provider: Eip1193Provider;
}

interface Eip6963AnnounceDetail {
  info: {
    uuid: string;
    name: string;
    icon: string;
    rdns: string;
  };
  provider: Eip1193Provider;
}

interface InjectedWindowGlobals {
  ethereum?: Eip1193Provider;
  phantom?: { ethereum?: Eip1193Provider };
  okxwallet?: Eip1193Provider;
  rabby?: Eip1193Provider;
  coinbaseWalletExtension?: Eip1193Provider;
}

const WALLET_RESCAN_EVENT = "patchzero:wallet-rescan";

export function parseChainId(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) return null;
    const parsed = trimmed.startsWith("0x")
      ? Number.parseInt(trimmed, 16)
      : Number.parseInt(trimmed, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

export async function readWalletChainId(provider: Eip1193Provider): Promise<number | null> {
  try {
    const raw = await provider.request({ method: "eth_chainId" });
    return parseChainId(raw);
  } catch {
    return null;
  }
}

export function extractWalletErrorCode(err: unknown): number | string | null {
  let cur: unknown = err;
  for (let depth = 0; depth < 4 && cur && typeof cur === "object"; depth++) {
    const obj = cur as Record<string, unknown>;
    if (typeof obj.code === "number" || typeof obj.code === "string") {
      return obj.code;
    }
    const dataObj = obj.data && typeof obj.data === "object" ? (obj.data as Record<string, unknown>) : null;
    if (dataObj?.originalError && typeof dataObj.originalError === "object") {
      const orig = dataObj.originalError as Record<string, unknown>;
      if (typeof orig.code === "number" || typeof orig.code === "string") {
        return orig.code;
      }
    }
    const infoObj = obj.info && typeof obj.info === "object" ? (obj.info as Record<string, unknown>) : null;
    if (infoObj?.error && typeof infoObj.error === "object") {
      const infoErr = infoObj.error as Record<string, unknown>;
      if (typeof infoErr.code === "number" || typeof infoErr.code === "string") {
        return infoErr.code;
      }
    }
    cur = obj.cause ?? obj.error ?? null;
  }
  return null;
}

export function extractWalletErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (!err || typeof err !== "object") return "";
  const parts: string[] = [];
  let cur: unknown = err;
  for (let depth = 0; depth < 4 && cur && typeof cur === "object"; depth++) {
    const obj = cur as Record<string, unknown>;
    for (const k of ["shortMessage", "message", "reason"]) {
      if (typeof obj[k] === "string" && (obj[k] as string).trim()) {
        parts.push((obj[k] as string).trim());
      }
    }
    const dataObj = obj.data && typeof obj.data === "object" ? (obj.data as Record<string, unknown>) : null;
    if (typeof dataObj?.message === "string") parts.push(dataObj.message);
    if (dataObj?.originalError && typeof dataObj.originalError === "object") {
      const orig = dataObj.originalError as Record<string, unknown>;
      if (typeof orig.message === "string") parts.push(orig.message);
    }
    cur = obj.cause ?? obj.error ?? null;
  }
  return parts.join(" | ");
}

export function parseWalletError(err: unknown): string {
  const code = extractWalletErrorCode(err);
  const msg = extractWalletErrorMessage(err).toLowerCase();

  if (
    code === 4001 ||
    code === "ACTION_REJECTED" ||
    /user rejected|user denied|rejected the request|denied transaction|request rejected/i.test(msg)
  ) {
    return "Bağlantı veya işlem cüzdanında iptal edildi. Tekrar deneyebilir veya misafir oturumuyla devam edebilirsin.";
  }

  if (
    code === -32002 ||
    /already pending|already processing|pending request|request of type/i.test(msg)
  ) {
    return "Cüzdan eklentinde (MetaMask vb.) bekleyen bir onay penceresi açık — tarayıcı sağ üstündeki cüzdan simgesine tıkla.";
  }

  if (code === 4902 || /unrecognized chain|not added|unknown chain|4902/i.test(msg)) {
    return "Monad Testnet ağı cüzdanına ekleniyor...";
  }

  if (/insufficient funds|exceeds balance|gas required exceeds/i.test(msg)) {
    return "Cüzdanındaki MON bakiyesi bu işlem ve ağ ücreti için yetersiz.";
  }

  if (/failed to fetch|network error|timeout|timed out|rpc|disconnected/i.test(msg)) {
    return "Ağ yanıtı gecikti; tekrar dene veya misafir oturumuyla devam et.";
  }

  const cleanFirst = extractWalletErrorMessage(err).split("|")[0]?.trim();
  if (cleanFirst && cleanFirst.length <= 120) {
    return cleanFirst;
  }
  return "Cüzdan bağlantısı kurulamadı. Tekrar deneyebilir veya misafir oturumuyla devam edebilirsin.";
}

function identifyInjectedProvider(provider: Eip1193Provider, fallbackIdx = 0): {
  uuid: string;
  name: string;
  rdns: string;
} {
  if (provider.isRabby) {
    return { uuid: "injected-rabby", name: "Rabby Wallet", rdns: "io.rabby" };
  }
  if (provider.isPhantom) {
    return { uuid: "injected-phantom", name: "Phantom", rdns: "app.phantom" };
  }
  if (provider.isOkxWallet) {
    return { uuid: "injected-okx", name: "OKX Wallet", rdns: "com.okex.wallet" };
  }
  if (provider.isCoinbaseWallet) {
    return { uuid: "injected-coinbase", name: "Coinbase Wallet", rdns: "com.coinbase.wallet" };
  }
  if (provider.isBraveWallet) {
    return { uuid: "injected-brave", name: "Brave Wallet", rdns: "com.brave.wallet" };
  }
  if (provider.isMetaMask) {
    return { uuid: "injected-metamask", name: "MetaMask", rdns: "io.metamask" };
  }
  return {
    uuid: `legacy-injected-${fallbackIdx}`,
    name: "Tarayıcı Cüzdanı",
    rdns: `legacy.injected.${fallbackIdx}`,
  };
}

function walletSortScore(w: DiscoveredWallet): number {
  const n = `${w.rdns} ${w.name}`.toLowerCase();
  if (n.includes("metamask")) return 10;
  if (n.includes("rabby")) return 20;
  if (n.includes("phantom")) return 30;
  if (n.includes("okx")) return 40;
  if (n.includes("coinbase")) return 50;
  return 80;
}

const NON_METAMASK_WALLET_PATTERN =
  /(rabby|phantom|coinbase|brave|okx|okex|trust|rainbow|ledger|zerion)/i;

export function isMetaMaskWallet(wallet: DiscoveredWallet): boolean {
  const rdns = (wallet.rdns || "").trim().toLowerCase();
  const name = (wallet.name || "").trim().toLowerCase();
  const p = wallet.provider;

  if (rdns === "io.metamask.mmc") return false;
  if (p?.isRabby || p?.isPhantom || p?.isBraveWallet || p?.isOkxWallet || p?.isCoinbaseWallet) {
    return false;
  }
  if (NON_METAMASK_WALLET_PATTERN.test(`${rdns} ${name}`)) {
    return false;
  }
  if (rdns === "io.metamask" || rdns === "io.metamask.flask" || rdns === "io.metamask.mobile") {
    return true;
  }
  return rdns.includes("metamask") || name.includes("metamask");
}

export function findMetaMaskWallet(wallets: DiscoveredWallet[]): DiscoveredWallet | null {
  const matches = wallets.filter(isMetaMaskWallet);
  if (matches.length === 0) return null;
  const exact = matches.find((w) => w.rdns.toLowerCase() === "io.metamask");
  if (exact) return exact;
  const mobile = matches.find((w) => w.rdns.toLowerCase() === "io.metamask.mobile");
  if (mobile) return mobile;
  const flask = matches.find((w) => w.rdns.toLowerCase() === "io.metamask.flask");
  return flask ?? matches[0];
}

export function discoverInjectedWallets(): DiscoveredWallet[] {
  if (typeof window === "undefined") return [];
  const win = window as unknown as InjectedWindowGlobals;
  const candidates: Eip1193Provider[] = [];
  if (Array.isArray(win.ethereum?.providers)) {
    for (const p of win.ethereum.providers) {
      if (p && typeof p.request === "function") candidates.push(p);
    }
  }
  for (const p of [
    win.ethereum,
    win.phantom?.ethereum,
    win.okxwallet,
    win.rabby,
    win.coinbaseWalletExtension,
  ]) {
    if (p && typeof p.request === "function") candidates.push(p);
  }

  const seenProviders = new Set<Eip1193Provider>();
  const byRdns = new Map<string, DiscoveredWallet>();
  let idx = 0;

  for (const provider of candidates) {
    if (seenProviders.has(provider)) continue;
    seenProviders.add(provider);
    const ident = identifyInjectedProvider(provider, idx++);
    if (!byRdns.has(ident.rdns)) {
      byRdns.set(ident.rdns, {
        uuid: ident.uuid,
        name: ident.name,
        icon: "",
        rdns: ident.rdns,
        provider,
      });
    }
  }

  return Array.from(byRdns.values()).sort((a, b) => walletSortScore(a) - walletSortScore(b));
}

export function requestWalletRefresh(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  window.dispatchEvent(new Event(WALLET_RESCAN_EVENT));
}

export function subscribeWalletProviders(onUpdate: (wallets: DiscoveredWallet[]) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const byRdns = new Map<string, DiscoveredWallet>();
  const seenProviders = new Set<Eip1193Provider>();

  const emit = () => {
    const list = Array.from(byRdns.values()).sort((a, b) => walletSortScore(a) - walletSortScore(b));
    onUpdate(list);
  };

  const mergeGlobals = () => {
    let changed = false;
    for (const gw of discoverInjectedWallets()) {
      if (seenProviders.has(gw.provider)) continue;
      if (byRdns.has(gw.rdns)) continue;
      seenProviders.add(gw.provider);
      byRdns.set(gw.rdns, gw);
      changed = true;
    }
    if (changed || byRdns.size === 0) {
      emit();
    }
  };

  const onAnnounce = (ev: Event) => {
    const custom = ev as CustomEvent<Eip6963AnnounceDetail>;
    const d = custom.detail;
    if (!d?.provider || typeof d.provider.request !== "function" || !d?.info?.uuid) return;
    const key = (d.info.rdns || d.info.uuid).toLowerCase();
    seenProviders.add(d.provider);
    byRdns.set(key, {
      uuid: d.info.uuid,
      name: d.info.name,
      icon: d.info.icon || "",
      rdns: key,
      provider: d.provider,
    });
    emit();
  };

  const onRescan = () => {
    mergeGlobals();
  };

  window.addEventListener("eip6963:announceProvider", onAnnounce);
  window.addEventListener("ethereum#initialized", onRescan);
  window.addEventListener(WALLET_RESCAN_EVENT, onRescan);

  window.dispatchEvent(new Event("eip6963:requestProvider"));
  mergeGlobals();

  const retryTimer = window.setTimeout(() => {
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    mergeGlobals();
  }, 250);

  return () => {
    window.clearTimeout(retryTimer);
    window.removeEventListener("eip6963:announceProvider", onAnnounce);
    window.removeEventListener("ethereum#initialized", onRescan);
    window.removeEventListener(WALLET_RESCAN_EVENT, onRescan);
  };
}

export async function addMonadTestnetChain(provider: Eip1193Provider): Promise<void> {
  await provider.request({
    method: "wallet_addEthereumChain",
    params: [MONAD_TESTNET_PARAMS],
  });
}

export async function ensureMonadTestnetChain(provider: Eip1193Provider): Promise<number> {
  const currentChainId = await readWalletChainId(provider);
  if (currentChainId === MONAD_TESTNET_CHAIN_ID) return MONAD_TESTNET_CHAIN_ID;

  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: MONAD_TESTNET_HEX_CHAIN_ID }],
    });
  } catch (err) {
    const code = extractWalletErrorCode(err);
    const msg = extractWalletErrorMessage(err);
    if (
      code === 4902 ||
      code === -32603 ||
      /unrecognized chain|not added|unknown chain|4902|missing/i.test(msg)
    ) {
      await addMonadTestnetChain(provider);
      const afterAdd = await readWalletChainId(provider);
      if (afterAdd !== MONAD_TESTNET_CHAIN_ID) {
        await provider
          .request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: MONAD_TESTNET_HEX_CHAIN_ID }],
          })
          .catch(() => {});
      }
    } else {
      throw err;
    }
  }

  return (await readWalletChainId(provider)) ?? MONAD_TESTNET_CHAIN_ID;
}

export async function connectInjectedWallet(
  wallet: DiscoveredWallet
): Promise<{ address: Address; chainId: number | null; switchError?: string }> {
  const accounts = (await wallet.provider.request({ method: "eth_requestAccounts" })) as string[];
  if (!accounts || accounts.length === 0) {
    throw new Error("Cüzdan hesabı seçilmedi");
  }
  const initialChainId = await readWalletChainId(wallet.provider);
  try {
    const switchedChainId = await ensureMonadTestnetChain(wallet.provider);
    return {
      address: accounts[0] as Address,
      chainId: switchedChainId,
    };
  } catch (switchErr) {
    const latestChainId = (await readWalletChainId(wallet.provider)) ?? initialChainId;
    return {
      address: accounts[0] as Address,
      chainId: latestChainId,
      switchError: parseWalletError(switchErr),
    };
  }
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function getMobileWalletDeepLinks(currentUrl: string) {
  const cleanDappPath = currentUrl.replace(/^https?:\/\//i, "");
  return {
    metamask: {
      deepLink: `https://metamask.app.link/dapp/${cleanDappPath}`,
      installUrl: "https://metamask.io/download/",
    },
    rabby: {
      deepLink: "https://rabby.io/",
      installUrl: "https://rabby.io/",
    },
    phantom: {
      deepLink: `https://phantom.app/ul/browse/${encodeURIComponent(currentUrl)}`,
      installUrl: "https://phantom.app/download",
    },
  };
}

export async function readMonBalance(address: Address): Promise<string> {
  try {
    const wei = await publicClient.getBalance({ address, blockTag: "finalized" });
    return Number(formatEther(wei)).toFixed(4);
  } catch {
    return "0.0000";
  }
}

export async function sendExternalBountyFund(
  provider: Eip1193Provider,
  from: Address,
  contractAddress: Address,
  roundId: number,
  amountMon: string
): Promise<Hex> {
  await ensureMonadTestnetChain(provider);
  const data = encodeFunctionData({
    abi: OCEAN_ABI,
    functionName: "fundBounty",
    args: [BigInt(roundId)],
  });
  const valueHex = `0x${parseEther(amountMon).toString(16)}`;
  const txHash = (await provider.request({
    method: "eth_sendTransaction",
    params: [
      {
        from,
        to: contractAddress,
        data,
        value: valueHex,
      },
    ],
  })) as Hex;
  return txHash;
}

export async function sendExternalSponsorRound(
  provider: Eip1193Provider,
  from: Address,
  contractAddress: Address,
  roundId: number,
  sponsorLabel: string,
  natureBps: number,
  targetUnits: number,
  amountMon: string
): Promise<Hex> {
  await ensureMonadTestnetChain(provider);
  const cleanLabel = sponsorLabel.trim().slice(0, 24);
  const data = encodeFunctionData({
    abi: OCEAN_ABI,
    functionName: "sponsorRound",
    args: [BigInt(roundId), cleanLabel, Math.round(natureBps), BigInt(Math.max(0, Math.round(targetUnits)))],
  });
  const valueHex = `0x${parseEther(amountMon).toString(16)}`;
  const txHash = (await provider.request({
    method: "eth_sendTransaction",
    params: [
      {
        from,
        to: contractAddress,
        data,
        value: valueHex,
      },
    ],
  })) as Hex;
  return txHash;
}

export async function sendExternalNatureDonation(
  provider: Eip1193Provider,
  from: Address,
  contractAddress: Address,
  roundId: number,
  amountMon: string
): Promise<Hex> {
  await ensureMonadTestnetChain(provider);
  const data = encodeFunctionData({
    abi: OCEAN_ABI,
    functionName: "donateToNatureFund",
    args: [BigInt(roundId)],
  });
  const valueHex = `0x${parseEther(amountMon).toString(16)}`;
  const txHash = (await provider.request({
    method: "eth_sendTransaction",
    params: [
      {
        from,
        to: contractAddress,
        data,
        value: valueHex,
      },
    ],
  })) as Hex;
  return txHash;
}

/** Sweeps claimed rewards from the fast in-game session key to the user's connected external wallet. */
export async function sweepSessionRewardsToWallet(
  sessionAccount: PrivateKeyAccount,
  destination: Address
): Promise<{ txHash: Hex; transferredMon: string }> {
  const [bal, nonce, gasPrice] = await Promise.all([
    publicClient.getBalance({ address: sessionAccount.address, blockTag: "finalized" }),
    publicClient.getTransactionCount({ address: sessionAccount.address, blockTag: "pending" }),
    publicClient.getGasPrice(),
  ]);
  const maxFeePerGas = gasPrice + 2_000_000_000n;
  const gasCost = 21_000n * maxFeePerGas;
  const reserveBuffer = parseEther("0.006");
  const sendAmount = bal - gasCost - reserveBuffer;
  if (sendAmount <= 0n) {
    throw new Error("Aktarılabilir ek ödül bakiyesi henüz yok");
  }

  const signedTx = await sessionAccount.signTransaction({
    chainId: monadTestnet.id,
    to: destination,
    value: sendAmount,
    nonce,
    gas: 21_000n,
    maxFeePerGas,
    maxPriorityFeePerGas: 2_000_000_000n,
  });

  const payload = await sendClientRawTxSync(signedTx, 10_000, nonce + 1);
  if (payload.error || !payload.result || payload.result.status === "0x0") {
    throw new Error(payload.error?.message || "Aktarım tamamlanamadı");
  }
  return {
    txHash: payload.result.transactionHash,
    transferredMon: Number(formatEther(sendAmount)).toFixed(4),
  };
}

export function shortAddress(addr: string): string {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}
