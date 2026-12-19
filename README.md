<h1 align="center">PatchZero</h1>

<p align="center"><b>A 204,800-unit parallel 3D cleanup arena on Monad Testnet.</b><br>Zero-popup ~400ms commits across 256 sharded storage lanes, sponsor-funded escrow, and 100% on-chain SVG trophies.</p>

<p align="center">Built for <b>Monad Blitz Kayseri</b></p>

<p align="center"><a href="https://patchzero-app-production.up.railway.app"><b>Live demo</b></a> <sub>(hosted on Railway · Monad Testnet Chain ID 10143)</sub></p>

## The problem

Real-time multiplayer Web3 games fail before the first minute of play: repeated wallet approval popups break movement, shared global storage creates state contention across concurrent players, and single public RPC failures stall transactions silently.

## What PatchZero does

Players join a live 3D island via a Kahoot-style QR and 6-digit PIN lobby (or practice in 0 MON solo mode) and vacuum 204,800 debris units across 256 independent sectors (`16x16 x 800`):

1. A **session key** handles in-game `commitCleanup()` transactions via `eth_sendRawTransactionSync` with multi-RPC failover and calibrated testnet gas funding (`/api/drip`).
2. Every commit writes only to its target **sector lane (`chunkId`)** and packed per-player storage slot, enabling conflict-free parallel execution inside the same Monad block.
3. **Round sponsors** lock MON in escrow (`sponsorRound()`) to claim the central 3D tower nameplate and unlock rewards proportionally as players clear the island.
4. At round end, `finalizeRound()` splits unlocked funds **3 ways** (default **65% GreenImpact Treasury**, **25% Top-3 players**, **10% Platform & Gas**) and mints an **on-chain Base64 SVG ERC-721 trophy** directly in Solidity.

```mermaid
flowchart LR
  A[QR / PIN Join] --> B[3D First-Person Vacuum<br>+ Session Key]
  B --> C[256 Sharded EVM Lanes<br>commitCleanup on Monad]
  S[Sponsor Escrow<br>sponsorRound] --> F[finalizeRound Split<br>65% Nature · 25% Top-3 · 10% Platform]
  C --> F
  F --> E[On-Chain SVG NFT<br>+ Eco-Passport Receipt]
```

## On-chain rules & Monad proofs

| Component | Details | Reference |
|---|---|---|
| **Contract (`PatchZeroArena`)** | `0xd43b8F3c1d7B809596a5d852B1C38Bba50d369ED` | [Monadscan](https://testnet.monadscan.com/address/0xd43b8F3c1d7B809596a5d852B1C38Bba50d369ED) |
| **GreenImpact Treasury** | `0xd0F878D5f0428576396698052072fd8720eBc956` | [Monadscan](https://testnet.monadscan.com/address/0xd0F878D5f0428576396698052072fd8720eBc956) |
| **Parallelism** | 256 disjoint `chunkCleared` / `chunkOwner` / `chunkLeader` lanes; 64 concurrent senders verified | `contracts/src/PatchZeroArena.sol` |
| **Spatial & Anti-Bot Rules** | Chebyshev anti-teleport (`SpatialTeleportBlocked`), `MAX_UNITS_PER_COMMIT = 400`, zero-revert `MicroAssist` | `contracts/src/PatchZeroArena.sol` |
| **Trophies & Activity Tier** | Pure Solidity Base64 SVG `tokenURI()` + `getActivityTier()` + EIP-712 Eco-Passport (`/api/passport`) | `contracts/src/MiniERC721.sol` |

## Honest by design

- **Solo mode (`/play?solo=1`) is explicitly 0 MON practice-only** — it never sends fake transactions or consumes testnet funds.
- **Demo bots are clearly labeled `BOT`** in lobby and podium views; protocol rewards and SVG NFTs settle exclusively to real on-chain wallets.
- **Live proof telemetry (`/api/proof-metrics`)** reports observed p50/p95 `eth_sendRawTransactionSync` latencies, same-block tx concurrency, gas headroom, and `latest`/`safe`/`finalized` block lag directly from runtime observations.
- **Prior work disclosure (Monad Blitz Gate 01)**: An initial Three.js island terrain and lobby shell (`OceanRehearsal`) existed prior to the event; `PatchZeroArena.sol` (spatial velocity rules, 3-way sponsor split, proportional unlock, rollover, `getActivityTier`), MetaMask Mobile QR pairing (`@metamask/connect-evm`), Eko-Katki Karnesi, and multi-RPC failover were engineered for this build.

## Quick start

Requirements: Node.js 22+, Foundry (`forge`, `cast`).

```bash
cp .env.example .env   # set MONAD_PRIVATE_KEY (testnet only)
```

### Smart Contracts

```bash
cd contracts
forge install foundry-rs/forge-std --no-commit
forge test -vv
```

### Web App & Server

```bash
cd app
npm install
npm test
npm run build
npm start              # http://localhost:5180
```

### Docker

```bash
cd app
docker build -t patchzero-arena .
docker run -p 8080:8080 --env-file ../.env patchzero-arena
```

## Tech stack

TypeScript · Node.js 22 · React 19 · Vite · Three.js (`@react-three/fiber`, `@react-three/drei`) · Viem · `@metamask/connect-evm` · Solidity `0.8.28` (Foundry) · Docker

```text
contracts/src      PatchZeroArena.sol & MiniERC721.sol (on-chain SVG)
contracts/test     Foundry unit, 64-sender parallel, fuzz & invariant tests
app/server         HTTP + SSE broadcaster, multi-RPC relay, drip & Eco-Passport signer
app/src/world3d    GPU 204.8K trash field, streaming props & first-person vacuum rig
app/src/wallet     MetaMask Mobile QR, EIP-6963 discovery & session reward sweep
```

## Limitations

- Lobby room state, live telemetry, and brush stamps are stored in server memory and reset on server restart (on-chain round state and NFTs persist on Monad Testnet).
- Session gas drips depend on the host deployer wallet balance (`MONAD_PRIVATE_KEY`) on Monad Testnet.
- Public Monad Testnet RPCs impose rate limits; multi-RPC fallback (`ankr` / `monad.xyz` / `drpc`) mitigates single-endpoint outages.

## Team

Taha Ramazan: [taha39238](https://github.com/taha39238)

## License

[MIT](LICENSE)
