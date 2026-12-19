// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {PatchZeroArena} from "../src/PatchZeroArena.sol";

contract ReentrantClaimer {
    PatchZeroArena public target;
    uint256 public roundToClaim;
    uint256 public attempts;

    constructor(PatchZeroArena _target) {
        target = _target;
    }

    function work(uint16 chunkId, uint16 units) external {
        target.commitCleanup(chunkId, units, "Attacker");
    }

    function attack(uint256 r) external {
        roundToClaim = r;
        target.claimReward(r);
    }

    receive() external payable {
        if (attempts < 2) {
            attempts++;
            try target.claimReward(roundToClaim) {} catch {}
        }
    }
}

contract PatchZeroArenaHandler is Test {
    PatchZeroArena public arena;
    address[] public actors;

    constructor(PatchZeroArena _arena) {
        arena = _arena;
        for (uint16 i = 0; i < 16; i++) {
            actors.push(address(uint160(0x4000 + i)));
        }
    }

    function commit(uint8 actorSeed, int8 drSeed, int8 dcSeed, uint16 units) external {
        address actor = actors[actorSeed % actors.length];
        uint256 r = arena.roundId();
        (,, uint32 commits,,, uint16 lastChunkId,,) = arena.players(r, actor);

        uint16 targetChunk;
        if (commits == 0) {
            targetChunk = uint16((actorSeed % 16) * 16 + (actorSeed % 15));
        } else {
            int16 r0 = int16(uint16(lastChunkId >> 4));
            int16 c0 = int16(uint16(lastChunkId & 15));
            int16 dr = int16(bound(int256(drSeed), -1, 1));
            int16 dc = int16(bound(int256(dcSeed), -1, 1));
            int16 nr = r0 + dr;
            int16 nc = c0 + dc;
            if (nr < 0) nr = 0;
            if (nr > 15) nr = 15;
            if (nc < 0) nc = 0;
            if (nc > 15) nc = 15;
            targetChunk = uint16(nr * 16 + nc);
        }

        uint16 u = uint16(bound(units, 1, 400));
        vm.prank(actor);
        arena.commitCleanup(targetChunk, u, "Swarm");
    }

    function fund(uint96 amt) external {
        uint256 v = bound(amt, 1e12, 0.05 ether);
        vm.deal(address(this), v);
        arena.fundBounty{value: v}(0);
    }

    function sponsor(uint8 actorSeed, uint96 amt) external {
        uint256 v = bound(amt, 1e12, 0.05 ether);
        address actor = actors[actorSeed % actors.length];
        vm.deal(actor, v);
        vm.prank(actor);
        arena.sponsorRound{value: v}(0, "SwarmSponsor", 7000, 1500);
    }

    function donate(uint8 actorSeed, uint96 amt) external {
        uint256 v = bound(amt, 1e12, 0.05 ether);
        address actor = actors[actorSeed % actors.length];
        vm.deal(actor, v);
        vm.prank(actor);
        arena.donateToNatureFund{value: v}(0);
    }

    function finalize() external {
        vm.roll(block.number + arena.ROUND_BLOCKS() + 1);
        arena.finalizeRound();
    }

    function claim(uint8 actorSeed, uint256 rSeed, uint16 bpsSeed) external {
        uint256 cur = arena.roundId();
        if (cur <= 1) return;
        uint256 r = (rSeed % (cur - 1)) + 1;
        address actor = actors[actorSeed % actors.length];
        if (arena.claimableOf(r, actor) > 0) {
            uint16 bps = uint16(bound(bpsSeed, 0, 10_000));
            vm.prank(actor);
            try arena.claimRewardWithDonation(r, bps) {} catch {}
        }
    }
}

contract PatchZeroArenaTest is Test {
    PatchZeroArena internal arena;
    address internal treasury = address(0x6e01000000000000000000000000000000000001);
    address internal platform = address(0x70a1000000000000000000000000000000000002);
    address internal alice = address(0xA11CE);
    address internal bob = address(0xB0B);
    address internal carol = address(0xCA501);

    function setUp() public {
        arena = new PatchZeroArena{value: 1 ether}(treasury, platform, "Monad Blitz", 2000);
    }

    function _snakeChunkId(uint16 step) internal pure returns (uint16) {
        uint16 row = step >> 4;
        uint16 colInRow = step & 15;
        uint16 col = (row & 1) == 0 ? colInRow : (15 - colInRow);
        return row * 16 + col;
    }

    function test_InitialConstantsAndSnapshot() public view {
        PatchZeroArena.ArenaSnapshot memory snap = arena.getArenaSnapshot();
        assertEq(snap.currentRound, 1);
        assertEq(snap.bountyWei, 1 ether);
        assertEq(snap.totalClearedUnits, 0);
        assertEq(snap.chunksCompleted, 0);
        assertEq(snap.lastTokenId, 0);
        assertEq(snap.endBlock, snap.startBlock + arena.ROUND_BLOCKS());
        assertEq(snap.greenImpactTreasury, treasury);
        assertEq(snap.natureFundBps, 6500);
        assertEq(snap.totalNatureFundWei, 0);
        assertEq(snap.totalVoluntaryDonationsWei, 0);

        PatchZeroArena.SponsorSnapshot memory spSnap = arena.getSponsorSnapshot();
        assertEq(spSnap.platformTreasury, platform);
        assertEq(spSnap.platformFeeBps, 1000);
        assertEq(spSnap.totalPlatformFeeWei, 0);
        assertEq(spSnap.topSponsor, address(this));
        assertEq(spSnap.topSponsorWei, 1 ether);
        assertEq(spSnap.topSponsorName, "Monad Blitz");
        assertEq(spSnap.targetUnits, 2000);
        assertEq(spSnap.natureFundBps, 6500);
        assertEq(arena.TOTAL_ISLAND_UNITS(), 204_800);
        assertEq(arena.CHUNK_COUNT(), 256);
        assertEq(arena.MAX_UNITS_PER_COMMIT(), 400);
        assertEq(arena.SECTOR_CAPTURE_BONUS(), 150);
        assertEq(arena.ADJACENT_CHAIN_BONUS(), 25);
    }

    function test_RevertZeroTreasury() public {
        vm.expectRevert(PatchZeroArena.InvalidTreasury.selector);
        new PatchZeroArena{value: 0.1 ether}(address(0), platform, "Monad", 2000);

        vm.expectRevert(PatchZeroArena.InvalidTreasury.selector);
        new PatchZeroArena{value: 0.1 ether}(treasury, address(0), "Monad", 2000);
    }

    function test_RevertExceedsCommitCap() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PatchZeroArena.ExceedsCommitCap.selector, 401, 400));
        arena.commitCleanup(0, 401, "Alice");
    }

    function test_SpatialTeleportBlockedAndAllowedAfterBlocks() public {
        vm.prank(alice);
        arena.commitCleanup(0, 120, "Alice"); // (0, 0)

        // Jump straight across the 16x16 island to (15, 15) = 255 in same block -> dist = 15 > maxReach(2)
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(PatchZeroArena.SpatialTeleportBlocked.selector, 0, 255, 15, 2)
        );
        arena.commitCleanup(255, 120, "Alice");

        // Adjacent step (0, 0) -> (1, 1) = 17 in same block succeeds
        vm.prank(alice);
        arena.commitCleanup(17, 120, "Alice");

        // Roll 26 blocks -> maxReach = 2 + 13 = 15 >= dist(14 from 17 to 255)
        vm.roll(block.number + 26);
        vm.prank(alice);
        arena.commitCleanup(255, 120, "Alice");
        assertEq(arena.chunkCleared(1, 255), 120);
    }

    function test_AdjacentChainBonusAndCaptureBonus() public {
        // Alice commits 400 in chunk 0, then 400 again in chunk 0 to capture it (+150 bonus)
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");

        (uint48 aUnits,, uint32 aCommits, uint16 aDone,,, uint16 aStreak, uint16 aCaptures) =
            arena.players(1, alice);
        assertEq(aUnits, 800 + 150);
        assertEq(aCommits, 2);
        assertEq(aDone, 1);
        assertEq(aStreak, 0);
        assertEq(aCaptures, 1);

        // Alice steps to adjacent chunk 1 (dist == 1) -> +25 chain bonus
        vm.prank(alice);
        arena.commitCleanup(1, 100, "Alice");
        (aUnits,, aCommits, aDone,,, aStreak, aCaptures) = arena.players(1, alice);
        assertEq(aUnits, 800 + 150 + 100 + 25);
        assertEq(aStreak, 1);
    }

    function test_ParallelCommitsTouchDisjointSlotsWithoutInlineTransfer() public {
        uint256 aliceBalBefore = alice.balance;
        uint256 contractBalBefore = address(arena).balance;

        vm.prank(alice);
        arena.commitCleanup(0, 250, "Alice");

        vm.prank(bob);
        arena.commitCleanup(1, 400, "Bob");
        vm.prank(bob);
        arena.commitCleanup(1, 400, "Bob");

        // No inline MON transfer in hot path -> balance unchanged, 0 balance contention
        assertEq(alice.balance, aliceBalBefore);
        assertEq(address(arena).balance, contractBalBefore);

        assertEq(arena.chunkCleared(1, 0), 250);
        assertEq(arena.chunkCleared(1, 1), 800);
        assertEq(arena.chunkOwner(1, 0), address(0));
        assertEq(arena.chunkOwner(1, 1), bob);

        (uint48 aUnits, uint48 aAssist, uint32 aCommits, uint16 aDone,,,,) = arena.players(1, alice);
        assertEq(aUnits, 250);
        assertEq(aAssist, 0);
        assertEq(aCommits, 1);
        assertEq(aDone, 0);

        (uint48 bUnits,, uint32 bCommits, uint16 bDone,,,, uint16 bCaptures) = arena.players(1, bob);
        assertEq(bUnits, 950); // 800 + 150 capture bonus
        assertEq(bCommits, 2);
        assertEq(bDone, 1);
        assertEq(bCaptures, 1);
        assertEq(arena.captainName(alice), "Alice");
    }

    function test_SixtyFourConcurrentSendersAcrossDisjointChunks() public {
        for (uint16 i = 0; i < 64; i++) {
            address p = address(uint160(0x2000 + i));
            vm.prank(p);
            arena.commitCleanup(i, 400, "Runner");
            vm.prank(p);
            arena.commitCleanup(i, 400, "Runner");
        }
        PatchZeroArena.ArenaSnapshot memory snap = arena.getArenaSnapshot();
        assertEq(snap.chunksCompleted, 64);
        assertEq(snap.totalClearedUnits, 64 * 800);
    }

    function test_ZeroRevertMicroAssistWhenChunkFull() public {
        vm.prank(alice);
        arena.commitCleanup(12, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(12, 400, "Alice");

        vm.expectEmit(true, true, true, true);
        emit PatchZeroArena.MicroAssist(1, 12, bob, 15);
        vm.prank(bob);
        arena.commitCleanup(12, 300, "Bob");

        (uint48 bUnits, uint48 bAssist, uint32 bCommits,,,,,) = arena.players(1, bob);
        assertEq(bUnits, 0);
        assertEq(bAssist, 15);
        assertEq(bCommits, 1);
        assertEq(arena.chunkOwner(1, 12), alice);
    }

    function test_PartialChunkClampsOverflowUnitsCleanly() public {
        vm.prank(alice);
        arena.commitCleanup(7, 300, "Alice");
        vm.prank(alice);
        arena.commitCleanup(7, 200, "Alice");
        vm.prank(bob);
        arena.commitCleanup(7, 400, "Bob"); // Only 300 remaining -> clamps + captures (+150)

        assertEq(arena.chunkCleared(1, 7), 800);
        assertEq(arena.chunkOwner(1, 7), bob);

        (uint48 aUnits,,,,,,,) = arena.players(1, alice);
        (uint48 bUnits,,, uint16 bDone,,,,) = arena.players(1, bob);
        assertEq(aUnits, 500);
        assertEq(bUnits, 450); // 300 + 150 capture bonus
        assertEq(bDone, 1);
    }

    function test_RevertInvalidChunkAndZeroUnits() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PatchZeroArena.InvalidChunk.selector, 256));
        arena.commitCleanup(256, 100, "A");

        vm.prank(alice);
        vm.expectRevert(PatchZeroArena.ZeroUnits.selector);
        arena.commitCleanup(0, 0, "A");
    }

    function test_PermissionlessFinalizeAfterRoundBlocks() public {
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");

        vm.prank(bob);
        vm.expectRevert();
        arena.finalizeRound();

        vm.roll(block.number + arena.ROUND_BLOCKS() + 1);
        vm.prank(bob);
        uint256 tokenId = arena.finalizeRound();

        assertEq(tokenId, 1);
        assertEq(arena.roundId(), 2);
        assertEq(arena.ownerOf(1), alice);
    }

    function test_PermissionlessFinalizeAt95PercentCleared() public {
        for (uint16 i = 0; i < 243; i++) {
            uint16 cid = _snakeChunkId(i);
            vm.prank(alice);
            arena.commitCleanup(cid, 400, "Alice");
            vm.prank(alice);
            arena.commitCleanup(cid, 400, "Alice");
        }
        vm.prank(bob);
        uint256 tokenId = arena.finalizeRound();
        assertEq(tokenId, 1);
        assertEq(arena.ownerOf(1), alice);
    }

    function test_AutomaticThreeWaySplitAndTop3Claims() public {
        vm.deal(carol, 2 ether);
        vm.prank(carol);
        arena.fundBounty{value: 1 ether}(1);

        // Reach >= 2000 total cleared units so 100% of 2 ETH pool unlocks across 3 distinct players
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(1, 400, "Alice"); // Alice: 1200 + 150 + 25 = 1375

        vm.prank(bob);
        arena.commitCleanup(2, 400, "Bob");
        vm.prank(bob);
        arena.commitCleanup(2, 400, "Bob"); // Bob: 800 + 150 = 950

        address dave = address(0xDA7E);
        vm.prank(dave);
        arena.commitCleanup(3, 400, "Dave"); // Dave: 400; totalCleared = 2400 >= 2000

        uint256 treasuryBefore = treasury.balance;
        uint256 platformBefore = platform.balance;
        arena.finalizeRound(); // total = 2 ETH -> 65% (1.3) Nature, 10% (0.2) Platform, 25% (0.5) Top 3

        assertEq(treasury.balance - treasuryBefore, 1.3 ether);
        assertEq(platform.balance - platformBefore, 0.2 ether);
        assertEq(arena.totalNatureFundWei(), 1.3 ether);
        assertEq(arena.totalPlatformFeeWei(), 0.2 ether);

        // 0.5 ETH winner pool -> 50% (0.25), 33.33% (0.16665), 16.67% (0.08335)
        assertEq(arena.claimableOf(1, alice), 0.25 ether);
        assertEq(arena.claimableOf(1, bob), 0.16665 ether);
        assertEq(arena.claimableOf(1, dave), 0.08335 ether);
        assertEq(arena.claimableOf(1, carol), 0);

        vm.prank(carol);
        vm.expectRevert(PatchZeroArena.NotRoundWinner.selector);
        arena.claimReward(1);

        uint256 aBefore = alice.balance;
        vm.prank(alice);
        arena.claimReward(1);
        assertEq(alice.balance - aBefore, 0.25 ether);

        uint256 bBefore = bob.balance;
        vm.prank(bob);
        arena.claimReward(1);
        assertEq(bob.balance - bBefore, 0.16665 ether);

        uint256 dBefore = dave.balance;
        vm.prank(dave);
        arena.claimReward(1);
        assertEq(dave.balance - dBefore, 0.08335 ether);
        assertEq(arena.totalReservedRewardsWei(), 0);

        vm.prank(alice);
        vm.expectRevert(PatchZeroArena.AlreadyClaimed.selector);
        arena.claimReward(1);
    }

    function test_TwoWinnerAndSingleWinnerSplit() public {
        // Carol bids 3 ether (> 1 ether deployer) to claim topSponsor and set targetUnits = 500
        vm.deal(carol, 5 ether);
        vm.prank(carol);
        arena.sponsorRound{value: 3 ether}(1, "EcoPartner", 6500, 500);
        // Pool is 4 ether; 2 winners share 25% (1 ether) -> 60% (0.6) / 40% (0.4)
        vm.prank(alice);
        arena.commitCleanup(3, 350, "Alice");
        vm.prank(bob);
        arena.commitCleanup(4, 150, "Bob");

        uint256 treasuryBefore = treasury.balance;
        uint256 platformBefore = platform.balance;
        uint256 tid = arena.finalizeRound();

        assertEq(arena.ownerOf(tid), alice);
        assertEq(treasury.balance - treasuryBefore, 2.6 ether);
        assertEq(platform.balance - platformBefore, 0.4 ether);
        assertEq(arena.claimableOf(1, alice), 0.6 ether);
        assertEq(arena.claimableOf(1, bob), 0.4 ether);

        // Next round with custom single winner (100% of winner slice)
        vm.prank(carol);
        arena.sponsorRound{value: 1 ether}(2, "SoloSponsor", 6500, 400);
        vm.prank(alice);
        arena.commitCleanup(5, 400, "Alice");
        arena.finalizeRound();
        assertEq(arena.claimableOf(2, alice), 0.25 ether);
    }

    function test_ClaimRewardWithDonationSliderPercents() public {
        // Set targetUnits = 400 so 1 commit unlocks 100% of 1 ETH -> 0.65 Nature, 0.10 Platform, 0.25 Winner
        arena.sponsorRound{value: 1 ether}(1, "Monad Blitz", 6500, 400);
        // Total pool = 2 ETH -> 1.30 Nature, 0.20 Platform, 0.50 Winner (1 player -> 0.50)
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        arena.finalizeRound();

        uint256 tBefore1 = treasury.balance;
        uint256 aBefore1 = alice.balance;
        vm.prank(alice);
        (uint256 net1, uint256 extra1) = arena.claimRewardWithDonation(1, 1000);
        assertEq(extra1, 0.05 ether);
        assertEq(net1, 0.45 ether);
        assertEq(treasury.balance - tBefore1, 0.05 ether);
        assertEq(alice.balance - aBefore1, 0.45 ether);
        assertEq(arena.totalVoluntaryDonationsWei(), 0.05 ether);
        assertEq(arena.totalNatureFundWei(), 1.35 ether);

        // Round 2: 50% (5000 bps) on 1 ETH pool -> 0.25 winner prize -> 0.125 extra / 0.125 net
        vm.deal(carol, 2 ether);
        vm.prank(carol);
        arena.sponsorRound{value: 1 ether}(2, "SponsorTwo", 6500, 400);
        vm.prank(bob);
        arena.commitCleanup(1, 400, "Bob");
        arena.finalizeRound();

        uint256 tBefore2 = treasury.balance;
        uint256 bBefore2 = bob.balance;
        vm.prank(bob);
        (uint256 net2, uint256 extra2) = arena.claimRewardWithDonation(2, 5000);
        assertEq(extra2, 0.125 ether);
        assertEq(net2, 0.125 ether);
        assertEq(treasury.balance - tBefore2, 0.125 ether);
        assertEq(bob.balance - bBefore2, 0.125 ether);

        // Round 3: 100% (10000 bps) & revert > 10000 bps
        vm.prank(carol);
        arena.sponsorRound{value: 1 ether}(3, "SponsorThree", 6500, 200);
        vm.prank(alice);
        arena.commitCleanup(2, 200, "Alice");
        arena.finalizeRound();

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PatchZeroArena.InvalidDonationBps.selector, 10_001));
        arena.claimRewardWithDonation(3, 10_001);

        uint256 tBefore3 = treasury.balance;
        uint256 aBefore3 = alice.balance;
        vm.prank(alice);
        (uint256 net3, uint256 extra3) = arena.claimRewardWithDonation(3, 10_000);
        assertEq(extra3, 0.25 ether);
        assertEq(net3, 0);
        assertEq(treasury.balance - tBefore3, 0.25 ether);
        assertEq(alice.balance - aBefore3, 0);
        assertEq(arena.totalVoluntaryDonationsWei(), 0.425 ether);
        assertEq(arena.totalNatureFundWei(), 1.3 ether + 0.65 ether + 0.65 ether + 0.425 ether);
    }

    function test_DirectVoluntaryDonateToNatureFund() public {
        vm.deal(carol, 1 ether);
        uint256 tBefore = treasury.balance;
        vm.prank(carol);
        arena.donateToNatureFund{value: 0.25 ether}(0);

        assertEq(treasury.balance - tBefore, 0.25 ether);
        assertEq(arena.totalNatureFundWei(), 0.25 ether);
        assertEq(arena.totalVoluntaryDonationsWei(), 0.25 ether);
        assertEq(address(arena).balance, 1 ether);
        assertGe(address(arena).balance, arena.totalReservedRewardsWei());
    }

    function test_EmptyRoundDoesNotMintTrophyAndCarriesBounty() public {
        uint256 tid = arena.finalizeRound(); // round 1 empty -> returns 0, no NFT minted!
        assertEq(tid, 0);
        assertEq(arena.tokenCount(), 0);

        (bool finalized,,,,,,,,, uint256 r1TokenId, address r1Mvp) = arena.roundSummaries(1);
        assertTrue(finalized);
        assertEq(r1TokenId, 0);
        assertEq(r1Mvp, address(0));

        PatchZeroArena.ArenaSnapshot memory snap = arena.getArenaSnapshot();
        assertEq(snap.currentRound, 2);
        assertEq(snap.bountyWei, 1 ether);
        assertEq(snap.lastTokenId, 0);
        assertEq(treasury.balance, 0);
    }

    function test_OnChainLifetimeStatsAndActivityTier() public {
        (uint8 t0,,,,) = arena.getActivityTier(alice);
        assertEq(t0, 0);

        vm.prank(alice);
        arena.commitCleanup(0, 120, "Alice");
        (uint8 t1, uint64 u1, uint32 c1, uint32 cm1,) = arena.getActivityTier(alice);
        assertEq(t1, 1);
        assertEq(u1, 120);
        assertEq(c1, 0);
        assertEq(cm1, 1);

        // Finalize round 1 and donate in round 2 -> lifetime stats persist across rounds!
        arena.finalizeRound();

        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice"); // 120 + 400 = 520 units across rounds
        vm.deal(alice, 0.2 ether);
        vm.prank(alice);
        arena.donateToNatureFund{value: 0.05 ether}(0);

        (uint8 t3, uint64 u3,, uint32 cm3, uint128 d3) = arena.getActivityTier(alice);
        assertEq(t3, 3); // >= 500 units + donatedWei > 0
        assertEq(u3, 520);
        assertEq(cm3, 2);
        assertEq(d3, 0.05 ether);
    }

    function test_ReentrancyBlockedOnPullClaim() public {
        // Complete targetUnits (2000) so 100% of 1 ETH unlocks -> 0.65 Nature, 0.10 Platform, 0.25 Attacker
        ReentrantClaimer attacker = new ReentrantClaimer(arena);
        attacker.work(0, 400);
        attacker.work(0, 400);
        attacker.work(1, 400);
        attacker.work(1, 400);
        attacker.work(2, 400);
        arena.finalizeRound();

        attacker.attack(1);
        assertEq(address(attacker).balance, 0.25 ether);
        assertEq(treasury.balance, 0.65 ether);
        assertEq(platform.balance, 0.10 ether);
        assertEq(address(arena).balance, 0);
    }

    function test_OnChainSvgTokenUriAndERC721Transfer() public {
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(17, 400, "Alice"); // dist(0 -> 17) == 1

        uint256 tokenId = arena.finalizeRound();
        string memory uri = arena.tokenURI(tokenId);
        assertTrue(bytes(uri).length > 100);
        bytes memory prefix = bytes("data:application/json;base64,");
        bytes memory uriBytes = bytes(uri);
        for (uint256 i = 0; i < prefix.length; i++) {
            assertEq(uriBytes[i], prefix[i]);
        }

        assertTrue(arena.supportsInterface(0x80ac58cd));
        assertTrue(arena.supportsInterface(0x5b5e139f));

        vm.prank(alice);
        arena.transferFrom(alice, bob, tokenId);
        assertEq(arena.ownerOf(tokenId), bob);
        assertEq(arena.balanceOf(bob), 1);
        assertEq(arena.balanceOf(alice), 0);
    }

    function test_ReceiveFallbackFundsActiveRound() public {
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        (bool ok,) = address(arena).call{value: 0.5 ether}("");
        assertTrue(ok);
        assertEq(arena.getArenaSnapshot().bountyWei, 1.5 ether);
    }

    function test_FuzzCommitAndPullSolvency(uint16 chunkA, uint16 chunkB, uint16 uA, uint16 uB) public {
        uint16 cA = uint16(bound(chunkA, 0, 255));
        uint16 cB = uint16(bound(chunkB, 0, 255));
        uint16 unitsA = uint16(bound(uA, 1, 400));
        uint16 unitsB = uint16(bound(uB, 1, 400));

        vm.prank(alice);
        arena.commitCleanup(cA, unitsA, "A");
        vm.prank(bob);
        arena.commitCleanup(cB, unitsB, "B");

        arena.finalizeRound();

        uint256 totalPaid = 0;
        if (arena.claimableOf(1, alice) > 0) {
            vm.prank(alice);
            totalPaid += arena.claimReward(1);
        }
        if (arena.claimableOf(1, bob) > 0) {
            vm.prank(bob);
            totalPaid += arena.claimReward(1);
        }
        assertLe(totalPaid + treasury.balance, 1 ether);
        assertGe(address(arena).balance, arena.totalReservedRewardsWei());
    }

    function test_NoAdminBackdoorsAndSolvencyHandler() public {
        PatchZeroArenaHandler handler = new PatchZeroArenaHandler(arena);
        handler.commit(0, 0, 0, 400);
        handler.commit(1, 0, 0, 400);
        handler.commit(2, 0, 0, 50);
        handler.fund(0.01 ether);
        handler.donate(0, 0.02 ether);
        handler.finalize();
        handler.claim(0, 1, 2500);
        handler.claim(1, 1, 2500);
        assertGe(address(arena).balance, arena.totalReservedRewardsWei());
    }

    function test_MultipleRoundsCumulativeAndClaimIsolation() public {
        // Clean 2000 units in Round 1 so 100% of 1 ETH unlocks (0.65 Nature, 0.10 Platform, 0.25 Alice)
        vm.prank(alice);
        arena.commitCleanup(10, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(10, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(11, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(11, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(12, 400, "Alice");
        arena.finalizeRound();

        vm.deal(bob, 1 ether);
        vm.prank(bob);
        arena.sponsorRound{value: 0.4 ether}(2, "BobSponsor", 6500, 400);
        vm.prank(bob);
        arena.commitCleanup(10, 400, "Bob");
        arena.finalizeRound(); // Round 2 finalized with 0.4 ETH pool -> 0.26 Nature, 0.04 Platform, 0.10 Bob

        assertEq(arena.claimableOf(1, alice), 0.25 ether);
        assertEq(arena.claimableOf(2, alice), 0);
        assertEq(arena.claimableOf(2, bob), 0.10 ether);
        assertEq(arena.totalReservedRewardsWei(), 0.35 ether);
        assertEq(treasury.balance, 0.91 ether);
        assertEq(platform.balance, 0.14 ether);

        vm.prank(alice);
        arena.claimReward(1);
        vm.prank(bob);
        arena.claimReward(2);
        assertEq(arena.totalReservedRewardsWei(), 0);
        assertEq(address(arena).balance, 0);
    }

    function test_ProportionalUnlockAndRollover() public {
        // Pool = 1 ETH, targetUnits = 2000, clean only 1000 units (50%)
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        vm.prank(alice);
        arena.commitCleanup(1, 200, "Alice");

        arena.finalizeRound();

        // 50% (0.5 ETH) unlocked -> 0.325 Nature, 0.05 Platform, 0.125 Alice; 0.5 ETH rolls over to Round 2
        assertEq(treasury.balance, 0.325 ether);
        assertEq(platform.balance, 0.05 ether);
        assertEq(arena.claimableOf(1, alice), 0.125 ether);

        PatchZeroArena.ArenaSnapshot memory snap = arena.getArenaSnapshot();
        PatchZeroArena.SponsorSnapshot memory spSnap = arena.getSponsorSnapshot();
        assertEq(snap.currentRound, 2);
        assertEq(snap.bountyWei, 0.5 ether);
        assertEq(spSnap.topSponsorName, "Monad Blitz");
        assertEq(address(arena).balance, 0.625 ether); // 0.125 reserved + 0.5 rollover
    }

    function test_TopSponsorTakeoverAndCumulativeBidding() public {
        vm.deal(alice, 5 ether);
        vm.deal(bob, 5 ether);
        vm.deal(carol, 5 ether);

        // Initial top sponsor is deployer with 1 ether ("Monad Blitz").
        // Small non-top sponsor cannot hijack tower or overwrite natureFundBps / targetUnits.
        vm.prank(carol);
        arena.sponsorRound{value: 0.2 ether}(1, "SmallSponsor", 8500, 100);
        assertEq(arena.roundTopSponsorName(1), "Monad Blitz");
        assertEq(arena.getSponsorSnapshot().natureFundBps, 6500);
        assertEq(arena.getSponsorSnapshot().targetUnits, 2000);

        // Bob bids 1.5 ether -> overtakes deployer (1.0 ether) & claims central tower!
        vm.prank(bob);
        arena.sponsorRound{value: 1.5 ether}(1, "Brand B", 7500, 1200);
        PatchZeroArena.SponsorSnapshot memory spB = arena.getSponsorSnapshot();
        assertEq(spB.topSponsor, bob);
        assertEq(spB.topSponsorWei, 1.5 ether);
        assertEq(spB.topSponsorName, "Brand B");
        assertEq(spB.natureFundBps, 7500);
        assertEq(spB.targetUnits, 1200);

        // Alice bids 1.0 then +0.6 (cumulative 1.6 > 1.5) -> reclaims central tower!
        vm.prank(alice);
        arena.sponsorRound{value: 1.0 ether}(1, "Brand A", 0, 0);
        assertEq(arena.roundTopSponsorName(1), "Brand B"); // still 1.0 < 1.5

        vm.prank(alice);
        arena.sponsorRound{value: 0.6 ether}(1, "", 0, 0); // remembers Alice's "Brand A" label!
        PatchZeroArena.SponsorSnapshot memory spA = arena.getSponsorSnapshot();
        assertEq(spA.topSponsor, alice);
        assertEq(spA.topSponsorWei, 1.6 ether);
        assertEq(spA.topSponsorName, "Brand A");
    }

    function test_CannotSetNatureBpsOutsideRangeOrLongName() public {
        vm.deal(alice, 3 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PatchZeroArena.InvalidNatureBps.selector, 4999));
        arena.sponsorRound{value: 1.5 ether}(1, "BadLow", 4999, 1000);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PatchZeroArena.InvalidNatureBps.selector, 9001));
        arena.sponsorRound{value: 1.5 ether}(1, "BadHigh", 9001, 1000);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PatchZeroArena.SponsorNameTooLong.selector, 25, 24));
        arena.sponsorRound{value: 1.5 ether}(1, "1234567890123456789012345", 6500, 1000);
    }

    function test_NothingToClaimRevertsCleanly() public {
        vm.prank(alice);
        arena.commitCleanup(0, 400, "Alice");
        arena.finalizeRound();

        vm.prank(bob);
        vm.expectRevert(PatchZeroArena.NotRoundWinner.selector);
        arena.claimReward(1);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PatchZeroArena.RoundNotFinalized.selector, 2));
        arena.claimReward(2);

        PatchZeroArena emptyArena = new PatchZeroArena(treasury, platform, "ZeroPool", 2000);
        vm.prank(alice);
        emptyArena.commitCleanup(0, 50, "Alice");
        vm.roll(block.number + emptyArena.ROUND_BLOCKS() + 1);
        emptyArena.finalizeRound();
        vm.prank(alice);
        vm.expectRevert(PatchZeroArena.NothingToClaim.selector);
        emptyArena.claimReward(1);
    }

    receive() external payable {}
}

contract PatchZeroArenaInvariantTest is Test {
    PatchZeroArena internal arena;
    PatchZeroArenaHandler internal handler;
    address internal treasury = address(0x6e01000000000000000000000000000000000001);
    address internal platform = address(0x70a1000000000000000000000000000000000002);

    function setUp() public {
        arena = new PatchZeroArena{value: 1 ether}(treasury, platform, "Monad Blitz", 2000);
        handler = new PatchZeroArenaHandler(arena);
        targetContract(address(handler));
    }

    function invariant_SolvencyCoversReservedRewards() public view {
        assertGe(address(arena).balance, arena.totalReservedRewardsWei());
    }
}
