# PatchZero — 204,800-Unit Parallel 3D Cleanup Arena on Monad Testnet

**PatchZero** is a real-time multiplayer 3D waste-cleanup arena running live on **Monad Testnet (`Chain ID 10143`)**. Players drop into an island divided into **256 independent sectors (`16×16 × 800 = 204,800 units`)**, clear 3D debris using a first-person vacuum rig, claim sectors on-chain with sub-second confirmations, automatically route **20% of every round's bounty to GreenImpact Treasury**, and mint **100% on-chain SVG ERC-721 trophies** directly from Solidity.

---

## Why Monad & Meaningful On-Chain Rules (`contracts/src/PatchZeroArena.sol`)

1. **Sharded Optimistic Concurrency (256 Independent Storage Lanes):**
   Every commit writes to `chunkCleared[roundId][chunkId]`, `chunkOwner[roundId][chunkId]`, `chunkLeader[roundId][chunkId]`, and per-sender `players[roundId][msg.sender]`. Distinct players cleaning distinct sectors never touch the same storage slots or transfer ETH inside `commitCleanup()`, enabling conflict-free same-block parallel commits (verified with `test_SixtyFourConcurrentSendersAcrossDisjointChunks` and live 6-bot parallel bursts landing in single Monad blocks).
2. **Chebyshev Spatial Velocity Anti-Teleport (`SpatialTeleportBlocked`):**
   Moving between non-adjacent chunks enforces a physical speed bound (`1 sector + elapsedBlocks * 2`). Jumping across distant sectors within the same block reverts deterministically on-chain.
3. **Per-Commit Cap & Zero-Revert Micro-Assist (`MAX_UNITS_PER_COMMIT = 400`):**
   Oversized batched payloads revert with `ExceedsCommitCap`, while concurrent arrivals on an already-completed sector (`800/800`) credit `assistUnits` via `MicroAssist` instead of wasting user gas on late-arrival reverts.
4. **Contiguous Adjacent-Sector Chain Bonus (`+10%..+25%`) & Intra-Block Capture Bonus (`+15%`):**
   Sequential steps (`Chebyshev distance == 1`) earn scaling streak bonuses (`+10%`, up to `+25%`), and surpassing an active rival within a 4-block contention window awards an explicit `+15%` capture bonus.
5. **Automatic 20% Nature Fund Split + Pull-Based 80% Winner Claim + Voluntary Donation Slider:**
   `finalizeRound()` allocates **20%** directly to `greenImpactTreasury` (with full `NatureFundAllocated` transparency), reserves **80%** via pull-based `claimReward` / `claimRewardWithDonation(targetRound, donateBps)` with reentrancy protection, resets an empty round without minting a phantom NFT, and preserves unclaimed bounty into the next round.
6. **100% On-Chain Base64 SVG ERC-721 Trophies & Persistent `getActivityTier()`:**
   `tokenURI(tokenId)` renders the 16×16 cleanup bitmap and metadata as pure Base64 SVG inside Solidity (zero IPFS/centralized image storage), while `lifetimeStats` and `getActivityTier(address)` expose a composable **Tier 0–3 Eko-Katkı Karnesi** (`on-chain activity receipt`) + optional EIP-712 signed verification (`GET /api/passport`, `POST /api/passport/issue`).

---

## Verified Monad Testnet (`10143`) Deployment & Live On-Chain Proofs

| Artifact | Value / Link |
| --- | --- |
| **Contract (`PatchZeroArena`)** | `0xDBced91C95797DD0f7d098Bdb3f82e00916D2b04` |
| **Monadscan (Verified)** | https://testnet.monadscan.com/address/0xDBced91C95797DD0f7d098Bdb3f82e00916D2b04 |
| **MonadVision (Verified Exact Match)** | https://testnet.monadvision.com/address/0xDBced91C95797DD0f7d098Bdb3f82e00916D2b04 |
| **GreenImpact Treasury (Testnet Sim)** | `0xd0F878D5f0428576396698052072fd8720eBc956` |
| **Deploy Tx (`0.10 MON` R1 Pool)** | [`0x1cb4da57...4cb81f`](https://testnet.monadscan.com/tx/0x1cb4da579f4834e6696953c55484dfe65359b188e9f6a4972a9c21147e4cb81f) |
| **Live Parallel Swarm Burst #1 (6/6 in block `89490782`, 570ms)** | [`0x10a9e0bb...643830`](https://testnet.monadscan.com/tx/0x10a9e0bb201c497b23f04a430cdd05f75f4313a3f03fc379cd01486edf643830) |
| **Live Parallel Swarm Burst #2 (6/6 in block `89490785`, 501ms)** | [`0x76bea488...a39601`](https://testnet.monadscan.com/tx/0x76bea488e12aafec26a83ae857abdb6e9946463175c6574da46bdefe40a39601) |
| **Round 1 Finalize + 20%/80% Split + SVG NFT #1** | [`0x5c2e6a05...ce18b5`](https://testnet.monadscan.com/tx/0x5c2e6a05538e980d80b81287dd3f9672399f11c811a71139cf7af5940bce18b5) |
| **Round 2 Pool Funded (`0.100 MON`)** | [`0x33d97648...9db412`](https://testnet.monadscan.com/tx/0x33d97648440e78d5396a24333f4d22562ca536f5884fff09be8c50069d9db412) |

### Test Results
- **Foundry (`contracts/test/PatchZeroArena.t.sol`):** `forge test -vv` — **26 / 26 passed** (25 unit & fuzz tests including 256-run fuzz + 64-sender parallel stress test + 1 stateful invariant suite `invariant_SolvencyCoversReservedRewards` with 960 calls and **0 reverts**).
- **App / Server / Wallet (`app/`):** `npm test` — **33 / 33 passed** across 5 Vitest suites, plus clean `tsc -b && vite build`.

---

## Prior Work Disclosure (Monad Blitz Gate 01 Compliance)

In accordance with **Monad Blitz Gate 01**, we explicitly disclose prior work vs. newly engineered event work:
- **Pre-existing prototype scaffold:** An earlier prototype scaffold (`OceanRehearsal` / `ocean_rehearsal`) containing the initial Three.js island terrain rendering, instanced grass/waste prototype, room lobby polling shell, and early EVM contract draft existed before this hackathon iteration.
- **Built & re-engineered for this hackathon:**
  - Replaced `OceanRehearsal` with **`PatchZeroArena.sol`** introducing on-chain spatial velocity anti-teleport (`SpatialTeleportBlocked`), per-commit unit cap (`MAX_UNITS_PER_COMMIT`), contiguous sector chain bonus, intra-block contested capture bonus, persistent cross-round `lifetimeStats` + `getActivityTier()`, empty-round no-NFT settlement handling, and dedicated Foundry unit/fuzz/invariant suites deployed and verified on both Monadscan and MonadVision.
  - Added MetaMask Mobile QR pairing via `@metamask/connect-evm` (native `metamask://connect/mwp` URI handling, `0x1` bootstrap + automatic Monad Testnet `0x279f` switch/add chain flow, React StrictMode race protection, and 55s countdown refresh).
  - Upgraded the Eko-Katkı Karnesi pipeline to combine live round state with `PatchZeroArena.getActivityTier()`, fixed client JSON error handling (`<!doctype html>` guard + unmatched `/api/*` JSON 404 responses), unified 204,800-unit capacity metrics, added honest `BOT` labeling on podium previews, and implemented multi-RPC JSON-RPC batching + failover (`https://rpc.ankr.com/monad_testnet` / `https://testnet-rpc.monad.xyz` / `https://monad-testnet.drpc.org`) with Monad-calibrated gas limits.

---

## Local Setup & Running

### 1. Configure Environment
Copy `.env.example` to `.env` in the repository root and set a funded Monad Testnet deployer key (testnet-only):
```bash
cp .env.example .env
```

### 2. Smart Contracts (`contracts/`)
```bash
cd contracts
forge install foundry-rs/forge-std --no-commit
forge test -vv
```

### 3. Web App & Server (`app/`)
```bash
cd app
npm install
npm test
npm run build
node --experimental-strip-types server/index.ts
```
Open `http://localhost:5180` (override port with `PORT=5181`).

---

## Demo Video (90s)
- _[Link to 90-second recorded demo will be added upon final upload]_
