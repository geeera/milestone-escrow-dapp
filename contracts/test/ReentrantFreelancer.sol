// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {MilestoneEscrow} from "../MilestoneEscrow.sol";

/// @dev Test double: tries to withdraw again from inside the payout.
contract ReentrantFreelancer {
    MilestoneEscrow private immutable _escrow;
    bool public wasSecondWithdrawalBlocked;

    constructor(MilestoneEscrow escrow) {
        _escrow = escrow;
    }

    function submit(uint256 dealId, uint256 index) external {
        _escrow.submit(dealId, index, bytes32(uint256(1)));
    }

    function attack() external {
        _escrow.withdraw();
    }

    receive() external payable {
        try _escrow.withdraw() {}
        catch {
            wasSecondWithdrawalBlocked = true;
        }
    }
}
