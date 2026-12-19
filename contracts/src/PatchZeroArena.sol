// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {MiniERC721, OnChainCodec} from "./MiniERC721.sol";

/// @title PatchZeroArena — Parallel EVM 204.8K Trash Island Arena & Sponsored Impact Escrow
/// @notice Zero-contention parallel state across 256 independent 16x16 spatial chunks (204,800 units):
///         - Hot path (`commitCleanup`) writes ONLY disjoint chunk slots + 1-slot packed caller state.
///         - Enforces on-chain per-commit cap (`MAX_UNITS_PER_COMMIT`) and spatial velocity anti-teleport.
///         - Rewards intra-block contested sector captures (`SECTOR_CAPTURE_BONUS`) and contiguous adjacency
///           sweeps (`ADJACENT_CHAIN_BONUS`), plus zero-revert `MicroAssist` when chunks are already full.
///         - Tracks persistent on-chain `lifetimeStats` & `getActivityTier()` directly on Monad.
///         - Sponsor-funded Play-to-Unlock model: players pay 0 MON; sponsors lock MON via `sponsorRound()`
///           and compete for the island's live 3D central tower nameplate (`topSponsor`).
///         - Proportional target unlock + automatic rollover + 3-way split on finalize:
///           10% Platform & Gas Treasury, 65% default (min 50%) GreenImpact Treasury, 25% Top-3 players
///           + 100% on-chain Base64 SVG ERC-721 Trophy minted to #1 MVP.
contract PatchZeroArena is MiniERC721 {
    using OnChainCodec for uint256;

    uint16 public constant CHUNK_COUNT = 256;
    uint16 public constant UNITS_PER_CHUNK = 800;
    uint256 public constant TOTAL_ISLAND_UNITS = uint256(CHUNK_COUNT) * uint256(UNITS_PER_CHUNK); // 204,800
    uint16 public constant MAX_UNITS_PER_COMMIT = 400;
    uint16 public constant SECTOR_CAPTURE_BONUS = 150;
    uint16 public constant ADJACENT_CHAIN_BONUS = 25;
    uint16 public constant ASSIST_UNITS = 15;
    uint64 public constant ROUND_BLOCKS = 450;

    string public constant NATURE_FUND_LABEL =
        "Doga & Agaclandirma Fonu (GreenImpact Treasury - Testnet Simulasyonu)";
    uint16 public constant PLATFORM_FEE_BPS = 1000; // 10% protocol & free-gas treasury
    uint16 public constant DEFAULT_NATURE_FUND_BPS = 6500; // 65% default eco allocation (25% -> Top-3)
    uint16 public constant NATURE_FUND_BPS = 6500;
    uint16 public constant MIN_NATURE_FUND_BPS = 5000; // Min 50% eco allocation (anti-gambling guard)
    uint16 public constant MAX_NATURE_FUND_BPS = 9000; // Max 90% eco allocation (10% platform + 90% nature)
    uint16 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant DEFAULT_TARGET_UNITS = 2000;
    uint256 public constant MAX_SPONSOR_NAME_BYTES = 24;

    error InvalidChunk(uint16 chunkId);
    error ZeroUnits();
    error ExceedsCommitCap(uint16 units, uint16 maxUnits);
    error SpatialTeleportBlocked(uint16 fromChunk, uint16 toChunk, uint16 distance, uint256 maxReach);
    error RoundNotFinalizableYet(uint64 currentBlock, uint64 endBlock);
    error RoundNotFinalized(uint256 targetRound);
    error NothingToClaim();
    error AlreadyClaimed();
    error ZeroValue();
    error TransferFailed();
    error InvalidTreasury();
    error InvalidDonationBps(uint16 donateBps);
    error InvalidNatureBps(uint16 natureBps);
    error SponsorNameTooLong(uint256 length, uint256 maxLength);
    error NotRoundWinner();

    /// @dev Packed into ONE 256-bit storage slot per (round, player).
    struct PlayerState {
        uint48 eligibleUnits;
        uint48 assistUnits;
        uint32 commits;
        uint16 chunksCompleted;
        uint64 lastCommitBlock;
        uint16 lastChunkId;
        uint16 adjacentStreak;
        uint16 captureBonuses;
    }

    /// @dev Packed into ONE 256-bit storage slot per player across all rounds.
    struct LifetimeStats {
        uint64 totalUnits;
        uint32 totalCommits;
        uint32 totalChunks;
        uint128 totalDonatedWei;
    }

    /// @dev Packed into ONE 256-bit storage slot per (round, chunkId) for O(1) parallel winner tracking.
    struct ChunkLeader {
        address player;
        uint64 units;
    }

    struct RoundSummary {
        bool finalized;
        uint64 startBlock;
        uint64 endBlock;
        uint256 bountyWei;
        uint256 natureShareWei;
        uint256 winnerPrizeWei;
        uint256 voluntaryDonationWei;
        uint256 totalEligibleUnits;
        uint16 chunksCompleted;
        uint256 tokenId;
        address mvp;
    }

    struct RoundSponsorState {
        uint256 platformShareWei;
        uint16 natureFundBps;
        uint256 targetUnits;
        address topSponsor;
        uint256 topSponsorWei;
    }

    struct TrophySnapshot {
        uint256 roundId;
        uint64 startBlock;
        uint64 endBlock;
        uint256 totalUnits;
        uint16 chunksCompleted;
        address mvp;
        bytes32[8] packedLevels; // 256 nibbles (0..15 fill level per 16x16 chunk) packed into 8 words
    }

    address public immutable stageCoordinator;
    address public immutable greenImpactTreasury;
    address public immutable platformTreasury;

    uint256 public roundId;
    uint256 public tokenCount;
    uint256 public totalReservedRewardsWei;
    uint256 public totalNatureFundWei;
    uint256 public totalVoluntaryDonationsWei;
    uint256 public totalPlatformFeeWei;

    mapping(uint256 r => mapping(uint16 chunkId => uint16)) public chunkCleared;
    mapping(uint256 r => mapping(uint16 chunkId => address)) public chunkOwner;
    mapping(uint256 r => mapping(uint16 chunkId => ChunkLeader)) public chunkLeader;
    mapping(uint256 r => mapping(address player => PlayerState)) public players;
    mapping(uint256 r => mapping(address player => bool)) public hasClaimed;
    mapping(address player => LifetimeStats) public lifetimeStats;
    mapping(address player => string) public captainName;

    mapping(uint256 r => RoundSummary) public roundSummaries;
    mapping(uint256 r => RoundSponsorState) public roundSponsorStates;
    mapping(uint256 r => mapping(address sponsor => uint256)) public roundSponsorTotal;
    mapping(uint256 r => mapping(address sponsor => string)) public roundSponsorLabel;
    mapping(uint256 r => string) public roundTopSponsorName;
    mapping(uint256 r => address[3]) internal _roundWinners;
    mapping(uint256 r => uint256[3]) internal _roundWinnerPrizes;
    mapping(uint256 tokenId => TrophySnapshot) internal _trophies;

    event RoundStarted(uint256 indexed roundId, uint64 startBlock, uint64 endBlock, uint256 bountyWei);
    event BountyFunded(uint256 indexed roundId, address indexed funder, uint256 amountWei, uint256 newRoundPoolWei);
    event TopSponsorChanged(
        uint256 indexed roundId,
        address indexed sponsor,
        string sponsorName,
        uint256 sponsorTotalWei,
        uint256 newRoundPoolWei
    );
    event ChunkCleaned(
        uint256 indexed roundId,
        uint16 indexed chunkId,
        address indexed player,
        uint16 appliedUnits,
        uint16 bonusUnits,
        uint16 newChunkTotal,
        bool completedChunk,
        string name
    );
    event MicroAssist(uint256 indexed roundId, uint16 indexed chunkId, address indexed player, uint16 assistUnits);
    event RoundFinalized(
        uint256 indexed roundId,
        uint256 indexed tokenId,
        address indexed mvp,
        uint256 totalEligibleUnits,
        uint16 chunksCompleted,
        uint256 poolWei,
        uint256 natureShareWei,
        uint256 winnerPrizeWei
    );
    event NatureFundAllocated(
        uint256 indexed roundId,
        address indexed treasury,
        uint256 amountWei,
        uint256 cumulativeNatureFundWei
    );
    event PlatformFeeAllocated(
        uint256 indexed roundId,
        address indexed platformTreasury,
        uint256 amountWei,
        uint256 cumulativePlatformFeeWei
    );
    event VoluntaryDonation(
        uint256 indexed roundId,
        address indexed donor,
        uint256 amountWei,
        uint16 donateBps,
        uint256 cumulativeNatureFundWei
    );
    event RewardClaimed(
        uint256 indexed roundId,
        address indexed player,
        uint256 netPayoutWei,
        uint256 donatedWei
    );

    constructor(
        address _greenImpactTreasury,
        address _platformTreasury,
        string memory _initialSponsorName,
        uint256 _initialTargetUnits
    ) payable MiniERC721("PatchZero Island Trophy", "PATCH") {
        if (_greenImpactTreasury == address(0) || _platformTreasury == address(0)) revert InvalidTreasury();
        if (bytes(_initialSponsorName).length > MAX_SPONSOR_NAME_BYTES) {
            revert SponsorNameTooLong(bytes(_initialSponsorName).length, MAX_SPONSOR_NAME_BYTES);
        }
        greenImpactTreasury = _greenImpactTreasury;
        platformTreasury = _platformTreasury;
        stageCoordinator = msg.sender;

        uint256 initTarget = (_initialTargetUnits > 0 && _initialTargetUnits <= TOTAL_ISLAND_UNITS)
            ? _initialTargetUnits
            : DEFAULT_TARGET_UNITS;
        string memory initLabel = bytes(_initialSponsorName).length > 0 ? _initialSponsorName : "Monad Blitz";

        _startRound(1, msg.value, DEFAULT_NATURE_FUND_BPS, initTarget, initLabel);

        if (msg.value > 0) {
            roundSponsorTotal[1][msg.sender] = msg.value;
            roundSponsorLabel[1][msg.sender] = initLabel;
            RoundSponsorState storage sp = roundSponsorStates[1];
            sp.topSponsor = msg.sender;
            sp.topSponsorWei = msg.value;
            emit TopSponsorChanged(1, msg.sender, initLabel, msg.value, msg.value);
        }
    }

    function _applySpatialRules(PlayerState memory ps, uint16 chunkId)
        internal
        view
        returns (uint16 bonusUnits)
    {
        if (ps.commits > 0 && chunkId != ps.lastChunkId) {
            uint16 dist = _chebyshevDist(ps.lastChunkId, chunkId);
            uint256 elapsed = block.number > ps.lastCommitBlock ? block.number - ps.lastCommitBlock : 0;
            uint256 maxReach = 2 + (elapsed / 2);
            if (dist > maxReach) {
                revert SpatialTeleportBlocked(ps.lastChunkId, chunkId, dist, maxReach);
            }
            if (dist == 1) {
                unchecked {
                    ps.adjacentStreak += 1;
                    bonusUnits = ADJACENT_CHAIN_BONUS;
                }
            }
        }
    }

    function _commitActiveChunk(
        uint256 r,
        uint16 chunkId,
        uint16 units,
        PlayerState memory ps,
        uint16 bonusUnits,
        string calldata name
    ) internal {
        uint16 prev = chunkCleared[r][chunkId];
        if (prev >= UNITS_PER_CHUNK) {
            unchecked {
                ps.assistUnits += ASSIST_UNITS;
                lifetimeStats[msg.sender].totalCommits += 1;
            }
            players[r][msg.sender] = ps;
            emit MicroAssist(r, chunkId, msg.sender, ASSIST_UNITS);
            return;
        }

        uint16 remaining = UNITS_PER_CHUNK - prev;
        uint16 applied = units > remaining ? remaining : units;
        uint16 nextCleared = prev + applied;
        chunkCleared[r][chunkId] = nextCleared;

        bool completedNow = false;
        if (nextCleared == UNITS_PER_CHUNK && chunkOwner[r][chunkId] == address(0)) {
            chunkOwner[r][chunkId] = msg.sender;
            unchecked {
                ps.chunksCompleted += 1;
                ps.captureBonuses += 1;
                bonusUnits += SECTOR_CAPTURE_BONUS;
            }
            completedNow = true;
        }

        uint48 gained = uint48(applied) + uint48(bonusUnits);
        unchecked {
            ps.eligibleUnits += gained;
        }
        players[r][msg.sender] = ps;

        {
            LifetimeStats storage ls = lifetimeStats[msg.sender];
            unchecked {
                ls.totalUnits += uint64(gained);
                ls.totalCommits += 1;
                if (completedNow) ls.totalChunks += 1;
            }
        }

        if (ps.eligibleUnits > chunkLeader[r][chunkId].units) {
            chunkLeader[r][chunkId] = ChunkLeader({player: msg.sender, units: ps.eligibleUnits});
        }

        emit ChunkCleaned(r, chunkId, msg.sender, applied, bonusUnits, nextCleared, completedNow, name);
    }

    /// @notice Hot parallel action: vacuums `units` from spatial chunk `chunkId` (0..255).
    ///         Enforces per-commit cap & spatial velocity, awards contiguous chain & sector capture bonuses,
    ///         and never reverts on full chunks (awards `MicroAssist` instead).
    function commitCleanup(uint16 chunkId, uint16 units, string calldata name) external {
        if (chunkId >= CHUNK_COUNT) revert InvalidChunk(chunkId);
        if (units == 0) revert ZeroUnits();
        if (units > MAX_UNITS_PER_COMMIT) revert ExceedsCommitCap(units, MAX_UNITS_PER_COMMIT);

        uint256 r = roundId;
        if (bytes(name).length > 0 && bytes(captainName[msg.sender]).length == 0) {
            captainName[msg.sender] = name;
        }

        PlayerState memory ps = players[r][msg.sender];
        uint16 bonusUnits = _applySpatialRules(ps, chunkId);

        unchecked {
            ps.commits += 1;
        }
        ps.lastCommitBlock = uint64(block.number);
        ps.lastChunkId = chunkId;

        _commitActiveChunk(r, chunkId, units, ps, bonusUnits, name);
    }

    function _chebyshevDist(uint16 fromChunk, uint16 toChunk) internal pure returns (uint16) {
        uint16 r0 = fromChunk >> 4;
        uint16 c0 = fromChunk & 15;
        uint16 r1 = toChunk >> 4;
        uint16 c1 = toChunk & 15;
        uint16 dr = r1 > r0 ? r1 - r0 : r0 - r1;
        uint16 dc = c1 > c0 ? c1 - c0 : c0 - c1;
        return dr > dc ? dr : dc;
    }

    /// @notice Sponsor an active round to lock MON in escrow and compete for the central 3D tower nameplate.
    function sponsorRound(
        uint256 targetRound,
        string calldata sponsorLabel,
        uint16 customNatureBps,
        uint256 customTargetUnits
    ) external payable {
        _applySponsorFunding(targetRound, sponsorLabel, customNatureBps, customTargetUnits);
    }

    /// @notice Anyone can boost the live round sponsor pool (backward-compatible entrypoint).
    function fundBounty(uint256 targetRound) external payable {
        _applySponsorFunding(targetRound, "", 0, 0);
    }

    function _applySponsorFunding(
        uint256 targetRound,
        string memory sponsorLabel,
        uint16 customNatureBps,
        uint256 customTargetUnits
    ) internal {
        if (msg.value == 0) revert ZeroValue();
        if (bytes(sponsorLabel).length > MAX_SPONSOR_NAME_BYTES) {
            revert SponsorNameTooLong(bytes(sponsorLabel).length, MAX_SPONSOR_NAME_BYTES);
        }
        if (
            customNatureBps != 0 &&
            (customNatureBps < MIN_NATURE_FUND_BPS || customNatureBps > MAX_NATURE_FUND_BPS)
        ) {
            revert InvalidNatureBps(customNatureBps);
        }

        uint256 r = targetRound == 0 ? roundId : targetRound;
        RoundSummary storage rs = roundSummaries[r];
        if (rs.finalized) revert RoundNotFinalized(r);

        rs.bountyWei += msg.value;
        uint256 newTotal = roundSponsorTotal[r][msg.sender] + msg.value;
        roundSponsorTotal[r][msg.sender] = newTotal;
        if (bytes(sponsorLabel).length > 0) {
            roundSponsorLabel[r][msg.sender] = sponsorLabel;
        }

        RoundSponsorState storage sp = roundSponsorStates[r];
        if (newTotal > sp.topSponsorWei) {
            sp.topSponsor = msg.sender;
            sp.topSponsorWei = newTotal;
            string memory resolved = bytes(sponsorLabel).length > 0
                ? sponsorLabel
                : (bytes(roundSponsorLabel[r][msg.sender]).length > 0
                    ? roundSponsorLabel[r][msg.sender]
                    : "PatchZero Sponsor");
            roundTopSponsorName[r] = resolved;
            if (customNatureBps != 0) {
                sp.natureFundBps = customNatureBps;
            }
            if (customTargetUnits > 0 && customTargetUnits <= TOTAL_ISLAND_UNITS) {
                sp.targetUnits = customTargetUnits;
            }
            emit TopSponsorChanged(r, msg.sender, resolved, newTotal, rs.bountyWei);
        }

        emit BountyFunded(r, msg.sender, msg.value, rs.bountyWei);
    }

    /// @notice Direct voluntary donation to the Doğa & Ağaçlandırma Fonu (GreenImpact Treasury).
    function donateToNatureFund(uint256 targetRound) external payable {
        if (msg.value == 0) revert ZeroValue();
        uint256 r = targetRound == 0 ? roundId : targetRound;

        totalNatureFundWei += msg.value;
        totalVoluntaryDonationsWei += msg.value;
        roundSummaries[r].voluntaryDonationWei += msg.value;

        uint128 added = msg.value > type(uint128).max ? type(uint128).max : uint128(msg.value);
        unchecked {
            lifetimeStats[msg.sender].totalDonatedWei += added;
        }

        emit VoluntaryDonation(r, msg.sender, msg.value, 0, totalNatureFundWei);

        (bool ok,) = greenImpactTreasury.call{value: msg.value}("");
        if (!ok) revert TransferFailed();
    }

    function _considerTop3(
        address[3] memory topP,
        uint256[3] memory topU,
        address candidate,
        uint256 u
    ) internal pure {
        if (candidate == address(0) || u == 0) return;
        for (uint256 k = 0; k < 3; k++) {
            if (topP[k] == candidate) {
                if (u <= topU[k]) return;
                topU[k] = u;
                while (k > 0 && topU[k] > topU[k - 1]) {
                    (topU[k], topU[k - 1]) = (topU[k - 1], topU[k]);
                    (topP[k], topP[k - 1]) = (topP[k - 1], topP[k]);
                    k--;
                }
                return;
            }
        }
        if (u <= topU[2]) return;
        topP[2] = candidate;
        topU[2] = u;
        for (uint256 k = 2; k > 0; k--) {
            if (topU[k] > topU[k - 1]) {
                (topU[k], topU[k - 1]) = (topU[k - 1], topU[k]);
                (topP[k], topP[k - 1]) = (topP[k - 1], topP[k]);
            } else {
                break;
            }
        }
    }

    function _collectRoundOutcome(uint256 r)
        internal
        view
        returns (uint256 totalUnits, uint16 completed, bytes32[8] memory packed, address[3] memory topPlayers)
    {
        uint256[3] memory topUnits;

        for (uint16 i = 0; i < CHUNK_COUNT; i++) {
            uint16 c = chunkCleared[r][i];
            if (c == 0) continue;

            totalUnits += c;
            {
                uint256 level = (uint256(c) * 15) / UNITS_PER_CHUNK;
                if (level == 0) level = 1;
                uint256 wordIdx = i >> 5;
                uint256 shift = (uint256(i) & 31) * 8;
                packed[wordIdx] |= bytes32(level << shift);
            }
            if (c >= UNITS_PER_CHUNK) {
                completed += 1;
            }
            {
                address co = chunkOwner[r][i];
                if (co != address(0)) {
                    _considerTop3(topPlayers, topUnits, co, players[r][co].eligibleUnits);
                }
            }
            {
                address clPlayer = chunkLeader[r][i].player;
                if (clPlayer != address(0)) {
                    _considerTop3(topPlayers, topUnits, clPlayer, players[r][clPlayer].eligibleUnits);
                }
            }
        }
    }

    function _assignTop3Prizes(uint256 r, uint256 winnerPoolWei, address[3] memory topPlayers)
        internal
        returns (uint256 allocatedWinnerWei)
    {
        uint256 winnerCount = 0;
        for (uint256 i = 0; i < 3; i++) {
            if (topPlayers[i] != address(0)) winnerCount++;
        }
        if (winnerCount == 0 || winnerPoolWei == 0) {
            _roundWinners[r] = topPlayers;
            return 0;
        }

        uint256[3] memory prizes;
        if (winnerCount >= 3) {
            prizes[0] = (winnerPoolWei * 5000) / BPS_DENOMINATOR;
            prizes[1] = (winnerPoolWei * 3333) / BPS_DENOMINATOR;
            prizes[2] = winnerPoolWei - prizes[0] - prizes[1];
        } else if (winnerCount == 2) {
            prizes[0] = (winnerPoolWei * 6000) / BPS_DENOMINATOR;
            prizes[1] = winnerPoolWei - prizes[0];
        } else {
            prizes[0] = winnerPoolWei;
        }

        _roundWinners[r] = topPlayers;
        _roundWinnerPrizes[r] = prizes;
        return winnerPoolWei;
    }

    struct FinalizeVars {
        uint256 unlockedWei;
        uint256 rolloverWei;
        uint256 platformShareWei;
        uint256 natureShareWei;
        uint256 winnerPoolWei;
        uint256 mintedTokenId;
    }

    struct RoundOutcome {
        uint256 totalUnits;
        uint16 completed;
        bytes32[8] packed;
        address[3] topPlayers;
    }

    function _finalizePopulatedRound(
        uint256 r,
        RoundOutcome memory out,
        uint256 freeBal,
        string memory carryName
    ) internal returns (uint256 mintedTokenId) {
        RoundSummary storage rs = roundSummaries[r];
        RoundSponsorState storage sp = roundSponsorStates[r];
        FinalizeVars memory v;

        v.unlockedWei = (sp.targetUnits > 0 && out.totalUnits < sp.targetUnits)
            ? (freeBal * out.totalUnits) / sp.targetUnits
            : freeBal;
        v.rolloverWei = freeBal - v.unlockedWei;

        v.platformShareWei = (v.unlockedWei * PLATFORM_FEE_BPS) / BPS_DENOMINATOR;
        {
            uint16 roundNatureBps = sp.natureFundBps >= MIN_NATURE_FUND_BPS
                ? sp.natureFundBps
                : DEFAULT_NATURE_FUND_BPS;
            v.natureShareWei = (v.unlockedWei * roundNatureBps) / BPS_DENOMINATOR;
        }
        v.winnerPoolWei = v.unlockedWei - v.platformShareWei - v.natureShareWei;

        v.winnerPoolWei = _assignTop3Prizes(r, v.winnerPoolWei, out.topPlayers);
        totalReservedRewardsWei += v.winnerPoolWei;
        totalNatureFundWei += v.natureShareWei;
        totalPlatformFeeWei += v.platformShareWei;

        mintedTokenId = ++tokenCount;
        v.mintedTokenId = mintedTokenId;
        rs.finalized = true;
        rs.endBlock = uint64(block.number);
        rs.bountyWei = v.unlockedWei;
        rs.natureShareWei = v.natureShareWei;
        rs.winnerPrizeWei = v.winnerPoolWei;
        sp.platformShareWei = v.platformShareWei;
        rs.totalEligibleUnits = out.totalUnits;
        rs.chunksCompleted = out.completed;
        rs.tokenId = mintedTokenId;
        rs.mvp = out.topPlayers[0];

        _trophies[mintedTokenId] = TrophySnapshot({
            roundId: r,
            startBlock: rs.startBlock,
            endBlock: rs.endBlock,
            totalUnits: out.totalUnits,
            chunksCompleted: out.completed,
            mvp: out.topPlayers[0],
            packedLevels: out.packed
        });

        emit RoundFinalized(
            r,
            v.mintedTokenId,
            out.topPlayers[0],
            out.totalUnits,
            out.completed,
            v.unlockedWei,
            v.natureShareWei,
            v.winnerPoolWei
        );
        _mintToken(out.topPlayers[0], mintedTokenId);

        _startRound(
            r + 1,
            v.rolloverWei,
            DEFAULT_NATURE_FUND_BPS,
            DEFAULT_TARGET_UNITS,
            v.rolloverWei > 0 ? carryName : "Monad Blitz"
        );

        if (v.natureShareWei > 0) {
            emit NatureFundAllocated(r, greenImpactTreasury, v.natureShareWei, totalNatureFundWei);
        }
        if (v.platformShareWei > 0) {
            emit PlatformFeeAllocated(r, platformTreasury, v.platformShareWei, totalPlatformFeeWei);
        }
        if (v.natureShareWei > 0) {
            (bool okN,) = greenImpactTreasury.call{value: v.natureShareWei}("");
            if (!okN) revert TransferFailed();
        }
        if (v.platformShareWei > 0) {
            (bool okP,) = platformTreasury.call{value: v.platformShareWei}("");
            if (!okP) revert TransferFailed();
        }
    }

    /// @notice Finalize the active round: proportionally unlock sponsor pool based on targetUnits,
    ///         roll over any unreached remainder, split unlocked funds 3-ways (Platform / Nature / Top-3),
    ///         mint an on-chain Base64 SVG Trophy NFT to #1 MVP, and start the next round.
    function finalizeRound() external returns (uint256 mintedTokenId) {
        uint256 r = roundId;
        RoundSummary storage rs = roundSummaries[r];

        RoundOutcome memory out;
        (out.totalUnits, out.completed, out.packed, out.topPlayers) = _collectRoundOutcome(r);

        // Permissionless after ROUND_BLOCKS OR >=95% cleaned; stageCoordinator may also close live demo early
        if (
            msg.sender != stageCoordinator &&
            block.number < rs.endBlock &&
            out.completed < 243
        ) {
            revert RoundNotFinalizableYet(uint64(block.number), rs.endBlock);
        }

        // Capture available pool outside already-reserved winner payouts
        uint256 freeBal = address(this).balance > totalReservedRewardsWei
            ? address(this).balance - totalReservedRewardsWei
            : 0;

        string memory carryName = bytes(roundTopSponsorName[r]).length > 0
            ? roundTopSponsorName[r]
            : "Monad Blitz";

        if (out.totalUnits == 0) {
            rs.finalized = true;
            rs.endBlock = uint64(block.number);
            rs.bountyWei = 0;
            rs.natureShareWei = 0;
            rs.winnerPrizeWei = 0;
            roundSponsorStates[r].platformShareWei = 0;
            rs.totalEligibleUnits = 0;
            rs.chunksCompleted = 0;
            rs.tokenId = 0;
            rs.mvp = address(0);

            emit RoundFinalized(r, 0, address(0), 0, 0, 0, 0, 0);
            _startRound(r + 1, freeBal, DEFAULT_NATURE_FUND_BPS, DEFAULT_TARGET_UNITS, carryName);
            return 0;
        }

        return _finalizePopulatedRound(r, out, freeBal, carryName);
    }

    function _winnerPrizeInfo(uint256 targetRound, address player)
        internal
        view
        returns (bool isWinner, uint256 prizeWei)
    {
        address[3] storage w = _roundWinners[targetRound];
        uint256[3] storage p = _roundWinnerPrizes[targetRound];
        for (uint256 i = 0; i < 3; i++) {
            if (w[i] == player && player != address(0)) {
                return (true, p[i]);
            }
        }
        return (false, 0);
    }

    /// @notice Pull-based Top-3 winner reward claim (0% extra donation).
    function claimReward(uint256 targetRound) external returns (uint256 payout) {
        (payout,) = _claimReward(targetRound, 0);
    }

    /// @notice Pull-based Top-3 winner reward claim with atomic voluntary donation slider (0..10000 bps -> GreenImpact Treasury).
    function claimRewardWithDonation(
        uint256 targetRound,
        uint16 donateBps
    ) external returns (uint256 playerNetWei, uint256 extraDonationWei) {
        return _claimReward(targetRound, donateBps);
    }

    function _claimReward(
        uint256 targetRound,
        uint16 donateBps
    ) internal returns (uint256 playerNetWei, uint256 extraDonationWei) {
        if (donateBps > BPS_DENOMINATOR) revert InvalidDonationBps(donateBps);

        RoundSummary storage rs = roundSummaries[targetRound];
        if (!rs.finalized) revert RoundNotFinalized(targetRound);
        if (hasClaimed[targetRound][msg.sender]) revert AlreadyClaimed();

        (bool isWinner, uint256 gross) = _winnerPrizeInfo(targetRound, msg.sender);
        if (!isWinner) revert NotRoundWinner();
        if (gross == 0) revert NothingToClaim();

        extraDonationWei = (gross * donateBps) / BPS_DENOMINATOR;
        playerNetWei = gross - extraDonationWei;

        hasClaimed[targetRound][msg.sender] = true;
        if (totalReservedRewardsWei >= gross) {
            totalReservedRewardsWei -= gross;
        } else {
            totalReservedRewardsWei = 0;
        }

        if (extraDonationWei > 0) {
            totalNatureFundWei += extraDonationWei;
            totalVoluntaryDonationsWei += extraDonationWei;
            rs.voluntaryDonationWei += extraDonationWei;
            uint128 added = extraDonationWei > type(uint128).max
                ? type(uint128).max
                : uint128(extraDonationWei);
            unchecked {
                lifetimeStats[msg.sender].totalDonatedWei += added;
            }
            emit VoluntaryDonation(targetRound, msg.sender, extraDonationWei, donateBps, totalNatureFundWei);
        }

        emit RewardClaimed(targetRound, msg.sender, playerNetWei, extraDonationWei);

        if (extraDonationWei > 0) {
            (bool okT,) = greenImpactTreasury.call{value: extraDonationWei}("");
            if (!okT) revert TransferFailed();
        }
        if (playerNetWei > 0) {
            (bool okP,) = msg.sender.call{value: playerNetWei}("");
            if (!okP) revert TransferFailed();
        }
    }

    function claimableOf(uint256 targetRound, address player) external view returns (uint256) {
        RoundSummary storage rs = roundSummaries[targetRound];
        if (!rs.finalized || hasClaimed[targetRound][player]) return 0;
        (, uint256 prizeWei) = _winnerPrizeInfo(targetRound, player);
        return prizeWei;
    }

    function getRoundWinners(uint256 targetRound)
        external
        view
        returns (address[3] memory winners, uint256[3] memory prizes)
    {
        return (_roundWinners[targetRound], _roundWinnerPrizes[targetRound]);
    }

    /// @notice Direct on-chain activity receipt readable by any Monad contract or indexer.
    function getActivityTier(address player)
        external
        view
        returns (uint8 tier, uint64 units, uint32 chunks, uint32 commits, uint128 donatedWei)
    {
        LifetimeStats memory ls = lifetimeStats[player];
        units = ls.totalUnits;
        chunks = ls.totalChunks;
        commits = ls.totalCommits;
        donatedWei = ls.totalDonatedWei;

        if (units >= 1500 || (donatedWei > 0 && units >= 500)) {
            tier = 3;
        } else if (units >= 600 || chunks >= 2) {
            tier = 2;
        } else if (units >= 100 || donatedWei > 0 || commits >= 1) {
            tier = 1;
        } else {
            tier = 0;
        }
    }

    struct ArenaSnapshot {
        uint256 currentRound;
        uint64 startBlock;
        uint64 endBlock;
        uint64 currentBlock;
        uint256 bountyWei;
        uint256 totalClearedUnits;
        uint16 chunksCompleted;
        uint256 lastTokenId;
        uint16[256] chunkCleared;
        address[256] chunkOwners;
        address greenImpactTreasury;
        uint16 natureFundBps;
        uint256 totalNatureFundWei;
        uint256 totalVoluntaryDonationsWei;
    }

    struct SponsorSnapshot {
        address platformTreasury;
        uint16 platformFeeBps;
        uint256 totalPlatformFeeWei;
        address topSponsor;
        uint256 topSponsorWei;
        string topSponsorName;
        uint256 targetUnits;
        uint16 natureFundBps;
    }

    function _fillChunkSnapshot(uint256 r, ArenaSnapshot memory snap) internal view {
        uint256 sumUnits = 0;
        uint16 done = 0;
        for (uint16 i = 0; i < CHUNK_COUNT; i++) {
            uint16 c = chunkCleared[r][i];
            snap.chunkCleared[i] = c;
            snap.chunkOwners[i] = chunkOwner[r][i];
            if (c > 0) {
                sumUnits += c;
                if (c >= UNITS_PER_CHUNK) done += 1;
            }
        }
        snap.totalClearedUnits = sumUnits;
        snap.chunksCompleted = done;
    }

    function getArenaSnapshot() external view returns (ArenaSnapshot memory snap) {
        uint256 r = roundId;
        RoundSummary storage rs = roundSummaries[r];
        RoundSponsorState storage sp = roundSponsorStates[r];
        snap.currentRound = r;
        snap.startBlock = rs.startBlock;
        snap.endBlock = rs.endBlock;
        snap.currentBlock = uint64(block.number);

        uint256 freeBal = address(this).balance > totalReservedRewardsWei
            ? address(this).balance - totalReservedRewardsWei
            : 0;
        snap.bountyWei = rs.bountyWei > freeBal ? rs.bountyWei : freeBal;
        snap.lastTokenId = tokenCount;
        snap.greenImpactTreasury = greenImpactTreasury;
        snap.natureFundBps = sp.natureFundBps >= MIN_NATURE_FUND_BPS ? sp.natureFundBps : DEFAULT_NATURE_FUND_BPS;
        snap.totalNatureFundWei = totalNatureFundWei;
        snap.totalVoluntaryDonationsWei = totalVoluntaryDonationsWei;

        _fillChunkSnapshot(r, snap);
    }

    function getSponsorSnapshot() external view returns (SponsorSnapshot memory spSnap) {
        uint256 r = roundId;
        RoundSponsorState storage sp = roundSponsorStates[r];
        spSnap.platformTreasury = platformTreasury;
        spSnap.platformFeeBps = PLATFORM_FEE_BPS;
        spSnap.totalPlatformFeeWei = totalPlatformFeeWei;
        spSnap.topSponsor = sp.topSponsor;
        spSnap.topSponsorWei = sp.topSponsorWei;
        spSnap.topSponsorName = roundTopSponsorName[r];
        spSnap.targetUnits = sp.targetUnits;
        spSnap.natureFundBps = sp.natureFundBps >= MIN_NATURE_FUND_BPS ? sp.natureFundBps : DEFAULT_NATURE_FUND_BPS;
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        TrophySnapshot storage t = _trophies[tokenId];

        string memory svg = _renderTrophySvg(t);
        string memory json = string.concat(
            '{"name":"PatchZero Island Trophy #',
            tokenId.toString(),
            '","description":"204.8K Trash Island Cleanup Snapshot minted on Monad.",',
            '"image":"data:image/svg+xml;base64,',
            OnChainCodec.encodeBase64(bytes(svg)),
            '","attributes":[{"trait_type":"Round","value":',
            t.roundId.toString(),
            '},{"trait_type":"Cleared Units","value":',
            t.totalUnits.toString(),
            '},{"trait_type":"Completed Chunks","value":',
            uint256(t.chunksCompleted).toString(),
            '},{"trait_type":"Blocks","value":',
            uint256(t.endBlock > t.startBlock ? t.endBlock - t.startBlock : 1).toString(),
            "}]}"
        );
        return string.concat("data:application/json;base64,", OnChainCodec.encodeBase64(bytes(json)));
    }

    function _renderTrophySvg(TrophySnapshot storage t) internal view returns (string memory svg) {
        svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 224" shape-rendering="crispEdges">'
            '<rect width="192" height="224" fill="#141618"/>'
            '<rect x="14" y="14" width="164" height="164" fill="#1d2226" stroke="#363c42" stroke-width="2"/>';

        for (uint16 i = 0; i < CHUNK_COUNT; i++) {
            uint256 word = uint256(t.packedLevels[i >> 5]);
            uint256 lvl = (word >> ((uint256(i) & 31) * 8)) & 0x0F;
            if (lvl == 0) continue;
            uint256 col = i & 15;
            uint256 row = i >> 4;
            string memory fill = lvl >= 15 ? "#eab308" : (lvl >= 8 ? "#16a34a" : "#64748b");
            svg = string.concat(
                svg,
                '<rect x="',
                (16 + col * 10).toString(),
                '" y="',
                (16 + row * 10).toString(),
                '" width="9" height="9" fill="',
                fill,
                '"/>'
            );
        }

        svg = string.concat(
            svg,
            '<text x="16" y="198" fill="#f4f1ea" font-family="monospace" font-size="11">PATCHZERO R#',
            t.roundId.toString(),
            "</text>",
            '<text x="16" y="213" fill="#eab308" font-family="monospace" font-size="10">',
            t.totalUnits.toString(),
            " UNITS</text></svg>"
        );
    }

    function _startRound(
        uint256 nextRound,
        uint256 initialBounty,
        uint16 natureBps,
        uint256 targetUnits,
        string memory defaultSponsorName
    ) internal {
        roundId = nextRound;
        uint64 sBlk = uint64(block.number);
        uint64 eBlk = sBlk + ROUND_BLOCKS;
        RoundSummary storage rs = roundSummaries[nextRound];
        rs.startBlock = sBlk;
        rs.endBlock = eBlk;
        rs.bountyWei = initialBounty;
        RoundSponsorState storage sp = roundSponsorStates[nextRound];
        sp.natureFundBps = natureBps;
        sp.targetUnits = targetUnits;
        roundTopSponsorName[nextRound] = defaultSponsorName;
        emit RoundStarted(nextRound, sBlk, eBlk, initialBounty);
    }

    receive() external payable {
        _applySponsorFunding(0, "", 0, 0);
    }
}
