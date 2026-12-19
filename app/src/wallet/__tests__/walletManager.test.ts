import { describe, expect, it, vi } from "vitest";
import { MONAD_RPC_URL } from "../../oceanClient";
import { normalizeMetaMaskQrUri, toMetaMaskUniversalQrUri } from "../metamaskQr";
import {
  MONAD_TESTNET_CHAIN_ID,
  MONAD_TESTNET_HEX_CHAIN_ID,
  connectInjectedWallet,
  discoverInjectedWallets,
  ensureMonadTestnetChain,
  findMetaMaskWallet,
  isMetaMaskWallet,
  parseChainId,
  parseWalletError,
  type DiscoveredWallet,
  type Eip1193Provider,
} from "../walletManager";

describe("parseChainId", () => {
  it("parses hex, decimal strings, and numbers cleanly", () => {
    expect(parseChainId("0x279f")).toBe(10143);
    expect(parseChainId("0X279F")).toBe(10143);
    expect(parseChainId("10143")).toBe(10143);
    expect(parseChainId(10143)).toBe(10143);
    expect(parseChainId("0x1")).toBe(1);
    expect(parseChainId("")).toBeNull();
    expect(parseChainId("not-a-chain")).toBeNull();
  });
});

describe("parseWalletError", () => {
  it("returns localized Turkish recovery copy for 4001, -32002, 4902, and nested errors", () => {
    expect(parseWalletError({ code: 4001 })).toContain("iptal edildi");
    expect(parseWalletError({ code: -32002 })).toContain("bekleyen bir onay penceresi");
    expect(parseWalletError({ code: 4902 })).toContain("Monad Testnet");

    const nestedReject = {
      cause: {
        data: {
          originalError: {
            code: 4001,
            message: "User denied transaction signature",
          },
        },
      },
    };
    expect(parseWalletError(nestedReject)).toContain("iptal edildi");
  });
});

describe("ensureMonadTestnetChain", () => {
  it("calls wallet_addEthereumChain when switch fails with nested -32603 / 4902 unrecognized chain", async () => {
    let currentChain = "0x1";
    const calls: string[] = [];

    const mockProvider: Eip1193Provider = {
      request: vi.fn(async ({ method, params }) => {
        calls.push(method);
        if (method === "eth_chainId") {
          return currentChain;
        }
        if (method === "wallet_switchEthereumChain") {
          throw {
            code: -32603,
            data: {
              originalError: {
                code: 4902,
                message: "Unrecognized chain ID 0x279f",
              },
            },
          };
        }
        if (method === "wallet_addEthereumChain") {
          const added = Array.isArray(params) ? (params[0] as Record<string, unknown>) : {};
          expect(added.chainId).toBe(MONAD_TESTNET_HEX_CHAIN_ID);
          expect(added.rpcUrls).toEqual([MONAD_RPC_URL]);
          currentChain = MONAD_TESTNET_HEX_CHAIN_ID;
          return null;
        }
        return null;
      }),
    };

    const resultChain = await ensureMonadTestnetChain(mockProvider);
    expect(resultChain).toBe(MONAD_TESTNET_CHAIN_ID);
    expect(calls).toContain("wallet_switchEthereumChain");
    expect(calls).toContain("wallet_addEthereumChain");
  });
});

describe("connectInjectedWallet", () => {
  it("keeps connection alive on wrong network with switchError when user rejects chain switch (4001)", async () => {
    const mockProvider: Eip1193Provider = {
      isMetaMask: true,
      request: vi.fn(async ({ method }) => {
        if (method === "eth_requestAccounts") {
          return ["0x1234567890abcdef1234567890abcdef12345678"];
        }
        if (method === "eth_chainId") {
          return "0x1";
        }
        if (method === "wallet_switchEthereumChain") {
          throw { code: 4001, message: "User rejected the request." };
        }
        return null;
      }),
    };

    const wallet: DiscoveredWallet = {
      uuid: "test-metamask",
      name: "MetaMask",
      icon: "",
      rdns: "io.metamask",
      provider: mockProvider,
    };

    const connected = await connectInjectedWallet(wallet);
    expect(connected.address).toBe("0x1234567890abcdef1234567890abcdef12345678");
    expect(connected.chainId).toBe(1);
    expect(connected.switchError).toContain("iptal edildi");
  });
});

describe("discoverInjectedWallets", () => {
  it("scans multi-provider arrays and deduplicates identical providers", () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const mmProvider: Eip1193Provider = { isMetaMask: true, request: vi.fn(async () => null) };
    const rabbyProvider: Eip1193Provider = { isRabby: true, request: vi.fn(async () => null) };
    const phantomProvider: Eip1193Provider = { isPhantom: true, request: vi.fn(async () => null) };

    (globalThis as Record<string, unknown>).window = {
      ethereum: {
        ...mmProvider,
        providers: [rabbyProvider, mmProvider, mmProvider],
      },
      rabby: rabbyProvider,
      phantom: { ethereum: phantomProvider },
    };

    try {
      const list = discoverInjectedWallets();
      expect(list.map((w) => w.rdns)).toEqual(["io.metamask", "io.rabby", "app.phantom"]);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
    }
  });
});

describe("isMetaMaskWallet and findMetaMaskWallet", () => {
  const dummyReq = vi.fn(async () => null);
  const makeWallet = (
    rdns: string,
    name: string,
    flags: Partial<Eip1193Provider> = {}
  ): DiscoveredWallet => ({
    uuid: `${rdns}-uuid`,
    rdns,
    name,
    icon: "",
    provider: { ...flags, request: dummyReq },
  });

  it("accepts genuine MetaMask and rejects other or spoofed wallets", () => {
    const mm = makeWallet("io.metamask", "MetaMask", { isMetaMask: true });
    const mmFlask = makeWallet("io.metamask.flask", "MetaMask Flask", { isMetaMask: true });
    const mmMmc = makeWallet("io.metamask.mmc", "MetaMask", { isMetaMask: true });
    const rabbySpoof = makeWallet("io.rabby", "Rabby Wallet", { isMetaMask: true, isRabby: true });
    const phantomSpoof = makeWallet("app.phantom", "Phantom", { isMetaMask: true, isPhantom: true });
    const coinbase = makeWallet("com.coinbase.wallet", "Coinbase Wallet", { isCoinbaseWallet: true });
    const brave = makeWallet("com.brave.wallet", "Brave Wallet", { isBraveWallet: true });
    const okx = makeWallet("com.okex.wallet", "OKX Wallet", { isOkxWallet: true });

    expect(isMetaMaskWallet(mm)).toBe(true);
    expect(isMetaMaskWallet(mmFlask)).toBe(true);
    expect(isMetaMaskWallet(mmMmc)).toBe(false);
    expect(isMetaMaskWallet(rabbySpoof)).toBe(false);
    expect(isMetaMaskWallet(phantomSpoof)).toBe(false);
    expect(isMetaMaskWallet(coinbase)).toBe(false);
    expect(isMetaMaskWallet(brave)).toBe(false);
    expect(isMetaMaskWallet(okx)).toBe(false);

    expect(findMetaMaskWallet([rabbySpoof, phantomSpoof, coinbase, brave, okx])).toBeNull();
    expect(findMetaMaskWallet([rabbySpoof, mmFlask, mm])?.rdns).toBe("io.metamask");
  });
});

describe("toMetaMaskUniversalQrUri", () => {
  it("converts metamask:// connect schemes into https://metamask.app.link universal links", () => {
    expect(toMetaMaskUniversalQrUri("metamask://connect/mwp?p=abc123&c=1")).toBe(
      "https://metamask.app.link/connect/mwp?p=abc123&c=1"
    );
    expect(toMetaMaskUniversalQrUri("https://metamask.app.link/connect/mwp?p=abc123&c=1")).toBe(
      "https://metamask.app.link/connect/mwp?p=abc123&c=1"
    );
    expect(toMetaMaskUniversalQrUri("metamask://dapp/example.com")).toBe(
      "https://metamask.app.link/dapp/example.com"
    );
  });

  it("preserves native metamask:// URI verbatim for desktop QR codes", () => {
    expect(normalizeMetaMaskQrUri("  metamask://connect/mwp?p=abc123&c=1  ")).toBe(
      "metamask://connect/mwp?p=abc123&c=1"
    );
  });
});
