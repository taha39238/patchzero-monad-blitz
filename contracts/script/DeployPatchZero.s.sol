// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {PatchZeroArena} from "../src/PatchZeroArena.sol";

contract DeployPatchZeroScript is Script {
    function run() external returns (PatchZeroArena deployed) {
        address defaultGreen = address(
            uint160(uint256(keccak256("PatchZero.GreenImpactTreasury.Testnet.v1")))
        );
        address greenTreasury = vm.envOr("GREEN_IMPACT_TREASURY_ADDRESS", defaultGreen);
        address defaultPlatform = vm.envOr("MONAD_DEPLOYER_ADDRESS", msg.sender);
        address platformTreasury = vm.envOr("PLATFORM_TREASURY_ADDRESS", defaultPlatform);
        string memory sponsorName = vm.envOr("INITIAL_SPONSOR_NAME", string("Monad Blitz"));
        uint256 targetUnits = vm.envOr("INITIAL_TARGET_UNITS", uint256(2000));

        vm.startBroadcast();
        deployed = new PatchZeroArena{value: 0.10 ether}(
            greenTreasury,
            platformTreasury,
            sponsorName,
            targetUnits
        );
        console.log("PatchZeroArena deployed at:", address(deployed));
        console.log("GreenImpact Treasury:", greenTreasury);
        console.log("Platform Treasury:", platformTreasury);
        vm.stopBroadcast();
    }
}
