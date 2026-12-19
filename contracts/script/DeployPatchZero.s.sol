// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {PatchZeroArena} from "../src/PatchZeroArena.sol";

contract DeployPatchZeroScript is Script {
    function run() external returns (PatchZeroArena deployed) {
        address defaultTreasury = address(
            uint160(uint256(keccak256("PatchZero.GreenImpactTreasury.Testnet.v1")))
        );
        address treasury = vm.envOr("GREEN_IMPACT_TREASURY_ADDRESS", defaultTreasury);

        vm.startBroadcast();
        deployed = new PatchZeroArena{value: 0.10 ether}(treasury);
        console.log("PatchZeroArena deployed at:", address(deployed));
        console.log("GreenImpact Treasury:", treasury);
        vm.stopBroadcast();
    }
}
