export const APP_BRAND_NAME = "PATCHZERO";

export const DEFAULT_SPONSOR_NAME = "Monad Blitz";
export const PLATFORM_FEE_PCT = 10;
export const DEFAULT_NATURE_PCT = 65;
export const DEFAULT_WINNERS_PCT = 25;

export const NATURE_FUND_NAME = "Doğa & Ağaçlandırma Fonu";
export const NATURE_FUND_FULL_LABEL =
  "Doğa & Ağaçlandırma Fonu (GreenImpact Treasury - Testnet Simülasyonu)";
export const NATURE_FUND_TOOLTIP =
  "Testnet simülasyonu: Canlı sürüme (Mainnet) alındığında bu fonda biriken tüm tutarlar TEMA Vakfı gibi doğrulanmış çevre STK'larının çoklu imzalı (multisig) cüzdanlarına şeffaf biçimde aktarılacaktır.";

export const MON_PER_SAPLING = 0.01;

export function estimateSaplings(monValue: number | string): number {
  const num = Number(monValue);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.floor(num / MON_PER_SAPLING);
}
