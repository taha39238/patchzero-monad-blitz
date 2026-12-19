import { formatEther, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";

export interface EcoPassportInput {
  address: Address;
  cleanedUnits: number;
  chunksCompleted: number;
  commits: number;
  donatedWei: bigint;
  isRoundWinner: boolean;
}

export interface EcoPassportEvaluation {
  address: Address;
  eligible: boolean;
  tier: 0 | 1 | 2 | 3;
  tierName: string;
  nextTierHint: string;
  stats: {
    cleanedUnits: number;
    chunksCompleted: number;
    commits: number;
    donatedMon: string;
  };
  verifiedOnChainActivity: boolean;
  verificationMethod: "onchain_patchzero_arena_activity";
}

export const ECO_PASSPORT_TYPES = {
  EcoPassportClaim: [
    { name: "player", type: "address" },
    { name: "tier", type: "uint8" },
    { name: "cleanedUnits", type: "uint256" },
    { name: "issuedAt", type: "uint64" },
    { name: "expiresAt", type: "uint64" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export function getEcoPassportDomain(contractAddress: Address) {
  return {
    name: "PatchZeroEcoPassport",
    version: "1",
    chainId: 10143,
    verifyingContract: contractAddress,
  } as const;
}

export function evaluateEcoPassport(input: EcoPassportInput): EcoPassportEvaluation {
  const cleanedUnits = Math.max(0, Math.floor(input.cleanedUnits || 0));
  const chunksCompleted = Math.max(0, Math.floor(input.chunksCompleted || 0));
  const commits = Math.max(0, Math.floor(input.commits || 0));
  const donatedWei = input.donatedWei > 0n ? input.donatedWei : 0n;
  const hasDonation = donatedWei > 0n;

  let tier: 0 | 1 | 2 | 3 = 0;
  let tierName = "Henüz Kayıt Yok";
  let nextTierHint = "Seviye 1 için adada en az 100 birim temizle veya Doğa Fonuna destek ver.";

  if (
    cleanedUnits >= 1500 ||
    (input.isRoundWinner && cleanedUnits >= 300) ||
    (hasDonation && cleanedUnits >= 500)
  ) {
    tier = 3;
    tierName = "Ada Muhafızı";
    nextTierHint = "En yüksek zincir içi katkı seviyesi açık — getActivityTier() ve EIP-712 makbuzu hazır.";
  } else if (cleanedUnits >= 600 || chunksCompleted >= 2) {
    tier = 2;
    tierName = "Ada Kaptanı";
    nextTierHint =
      hasDonation
        ? `Seviye 3 (Ada Muhafızı) için ${Math.max(0, 500 - cleanedUnits)} birim daha temizle.`
        : `Seviye 3 (Ada Muhafızı) için 1.500 birime ulaş veya tur şampiyonu ol (${Math.max(0, 1500 - cleanedUnits)} kaldı).`;
  } else if (cleanedUnits >= 100 || hasDonation || commits >= 1) {
    tier = 1;
    tierName = "Aktif Temizleyici";
    nextTierHint = `Seviye 2 (Ada Kaptanı) için ${Math.max(0, 600 - cleanedUnits)} birim daha temizle veya 2 sektör tamamla.`;
  }

  return {
    address: input.address,
    eligible: tier > 0,
    tier,
    tierName,
    nextTierHint,
    stats: {
      cleanedUnits,
      chunksCompleted,
      commits,
      donatedMon: Number(formatEther(donatedWei)).toFixed(4),
    },
    verifiedOnChainActivity: tier > 0,
    verificationMethod: "onchain_patchzero_arena_activity",
  };
}

export interface SignedEcoPassportProof {
  evaluation: EcoPassportEvaluation;
  domain: ReturnType<typeof getEcoPassportDomain>;
  types: typeof ECO_PASSPORT_TYPES;
  claim: {
    player: Address;
    tier: number;
    cleanedUnits: string;
    issuedAt: string;
    expiresAt: string;
    nonce: string;
  };
  signature: Hex;
  signer: Address;
}

export async function signEcoPassportClaim(
  account: PrivateKeyAccount,
  contractAddress: Address,
  evalResult: EcoPassportEvaluation,
  nonce: bigint,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<SignedEcoPassportProof> {
  const issuedAt = BigInt(nowSec);
  const expiresAt = issuedAt + BigInt(30 * 24 * 60 * 60); // 30 days
  const domain = getEcoPassportDomain(contractAddress);
  const cleanedUnits = BigInt(evalResult.stats.cleanedUnits);

  const signature = await account.signTypedData({
    domain,
    types: ECO_PASSPORT_TYPES,
    primaryType: "EcoPassportClaim",
    message: {
      player: evalResult.address,
      tier: evalResult.tier,
      cleanedUnits,
      issuedAt,
      expiresAt,
      nonce,
    },
  });

  return {
    evaluation: evalResult,
    domain,
    types: ECO_PASSPORT_TYPES,
    claim: {
      player: evalResult.address,
      tier: evalResult.tier,
      cleanedUnits: cleanedUnits.toString(),
      issuedAt: issuedAt.toString(),
      expiresAt: expiresAt.toString(),
      nonce: nonce.toString(),
    },
    signature,
    signer: account.address,
  };
}
