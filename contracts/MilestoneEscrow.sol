// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @title Milestone escrow between a client and a freelancer
/// @notice The client locks the whole budget up front; each milestone is settled on its own.
/// @dev There is no owner and no pause. Every locked state has a time-based exit, so funds cannot
///      get stuck when one of the participants disappears. Payouts are credited and then withdrawn
///      by the recipient, so a reverting recipient cannot block the other side.
contract MilestoneEscrow {
    enum Status {
        Funded,
        Submitted,
        Disputed,
        Settled
    }

    struct Deal {
        address client;
        address freelancer;
        address arbiter;
        uint8 milestoneCount;
    }

    struct Milestone {
        uint128 amount;
        uint64 deadline;
        uint64 changedAt;
        Status status;
        bytes32 evidence;
    }

    struct MilestoneTerms {
        uint128 amount;
        uint64 deadline;
    }

    uint256 public constant REVIEW_PERIOD = 7 days;
    uint256 public constant ARBITRATION_PERIOD = 30 days;
    uint256 public constant MAX_MILESTONES = 20;
    uint256 public constant BASIS_POINTS = 10_000;

    uint256 public dealCount;
    mapping(uint256 dealId => Deal) public deals;
    mapping(address account => uint256) public credits;
    mapping(uint256 dealId => mapping(uint256 index => Milestone)) private _milestones;

    event DealCreated(
        uint256 indexed dealId, address indexed client, address indexed freelancer, address arbiter, uint256 total
    );
    event MilestoneSubmitted(uint256 indexed dealId, uint256 indexed index, bytes32 evidence);
    event MilestoneDisputed(uint256 indexed dealId, uint256 indexed index);
    event MilestoneSettled(uint256 indexed dealId, uint256 indexed index, uint256 toFreelancer, uint256 toClient);
    event Withdrawn(address indexed account, uint256 amount);

    error InvalidParticipants();
    error InvalidMilestones();
    error FundingMismatch(uint256 expected, uint256 received);
    error NotAllowed();
    error WrongStatus(Status current);
    error TooEarly(uint256 availableAt);
    error TooLate(uint256 closedAt);
    error InvalidShare();
    error NothingToWithdraw();
    error TransferFailed();

    function createDeal(address freelancer, address arbiter, MilestoneTerms[] calldata terms)
        external
        payable
        returns (uint256 dealId)
    {
        bool hasZero = freelancer == address(0) || arbiter == address(0);
        if (hasZero || freelancer == msg.sender || arbiter == msg.sender || arbiter == freelancer) {
            revert InvalidParticipants();
        }
        if (terms.length == 0 || terms.length > MAX_MILESTONES) revert InvalidMilestones();

        dealId = dealCount++;
        deals[dealId] = Deal(msg.sender, freelancer, arbiter, uint8(terms.length));

        uint256 total;
        for (uint256 i; i < terms.length; ++i) {
            if (terms[i].amount == 0 || terms[i].deadline <= block.timestamp) revert InvalidMilestones();
            total += terms[i].amount;
            _milestones[dealId][i] =
                Milestone(terms[i].amount, terms[i].deadline, uint64(block.timestamp), Status.Funded, bytes32(0));
        }
        if (total != msg.value) revert FundingMismatch(total, msg.value);

        emit DealCreated(dealId, msg.sender, freelancer, arbiter, total);
    }

    /// @param evidence Hash of the delivered work, so both sides can later prove what was handed over.
    function submit(uint256 dealId, uint256 index, bytes32 evidence) external {
        if (msg.sender != deals[dealId].freelancer) revert NotAllowed();
        Milestone storage milestone = _milestoneIn(dealId, index, Status.Funded);
        if (block.timestamp > milestone.deadline) revert TooLate(milestone.deadline);

        milestone.status = Status.Submitted;
        milestone.changedAt = uint64(block.timestamp);
        milestone.evidence = evidence;
        emit MilestoneSubmitted(dealId, index, evidence);
    }

    function approve(uint256 dealId, uint256 index) external {
        if (msg.sender != deals[dealId].client) revert NotAllowed();
        _settle(dealId, index, _milestoneIn(dealId, index, Status.Submitted), BASIS_POINTS);
    }

    function dispute(uint256 dealId, uint256 index) external {
        if (msg.sender != deals[dealId].client) revert NotAllowed();
        Milestone storage milestone = _milestoneIn(dealId, index, Status.Submitted);
        uint256 reviewEnd = milestone.changedAt + REVIEW_PERIOD;
        if (block.timestamp > reviewEnd) revert TooLate(reviewEnd);

        milestone.status = Status.Disputed;
        milestone.changedAt = uint64(block.timestamp);
        emit MilestoneDisputed(dealId, index);
    }

    function resolve(uint256 dealId, uint256 index, uint256 freelancerShare) external {
        if (msg.sender != deals[dealId].arbiter) revert NotAllowed();
        if (freelancerShare > BASIS_POINTS) revert InvalidShare();
        _settle(dealId, index, _milestoneIn(dealId, index, Status.Disputed), freelancerShare);
    }

    /// @notice Pays the freelancer when the client has not reviewed the work in time.
    function claimUnreviewed(uint256 dealId, uint256 index) external {
        if (msg.sender != deals[dealId].freelancer) revert NotAllowed();
        Milestone storage milestone = _milestoneIn(dealId, index, Status.Submitted);
        _requireAfter(milestone.changedAt + REVIEW_PERIOD);
        _settle(dealId, index, milestone, BASIS_POINTS);
    }

    /// @notice Returns the money when nothing was submitted before the deadline.
    function reclaimExpired(uint256 dealId, uint256 index) external {
        if (msg.sender != deals[dealId].client) revert NotAllowed();
        Milestone storage milestone = _milestoneIn(dealId, index, Status.Funded);
        _requireAfter(milestone.deadline);
        _settle(dealId, index, milestone, 0);
    }

    /// @notice Splits a disputed milestone in half when the arbiter never answers.
    function splitAbandoned(uint256 dealId, uint256 index) external {
        Deal storage deal = deals[dealId];
        if (msg.sender != deal.client && msg.sender != deal.freelancer) revert NotAllowed();
        Milestone storage milestone = _milestoneIn(dealId, index, Status.Disputed);
        _requireAfter(milestone.changedAt + ARBITRATION_PERIOD);
        _settle(dealId, index, milestone, BASIS_POINTS / 2);
    }

    function withdraw() external {
        uint256 amount = credits[msg.sender];
        if (amount == 0) revert NothingToWithdraw();

        credits[msg.sender] = 0;
        emit Withdrawn(msg.sender, amount);

        (bool isSent,) = msg.sender.call{value: amount}("");
        if (!isSent) revert TransferFailed();
    }

    function milestonesOf(uint256 dealId) external view returns (Milestone[] memory list) {
        uint256 count = deals[dealId].milestoneCount;
        list = new Milestone[](count);
        for (uint256 i; i < count; ++i) {
            list[i] = _milestones[dealId][i];
        }
    }

    function _settle(uint256 dealId, uint256 index, Milestone storage milestone, uint256 freelancerShare) private {
        uint256 amount = milestone.amount;
        // The client receives the remainder, so rounding never creates or loses a wei.
        uint256 toFreelancer = (amount * freelancerShare) / BASIS_POINTS;
        uint256 toClient = amount - toFreelancer;

        milestone.status = Status.Settled;
        milestone.changedAt = uint64(block.timestamp);
        Deal storage deal = deals[dealId];
        credits[deal.freelancer] += toFreelancer;
        credits[deal.client] += toClient;
        emit MilestoneSettled(dealId, index, toFreelancer, toClient);
    }

    function _milestoneIn(uint256 dealId, uint256 index, Status expected)
        private
        view
        returns (Milestone storage milestone)
    {
        if (index >= deals[dealId].milestoneCount) revert InvalidMilestones();
        milestone = _milestones[dealId][index];
        if (milestone.status != expected) revert WrongStatus(milestone.status);
    }

    function _requireAfter(uint256 moment) private view {
        if (block.timestamp <= moment) revert TooEarly(moment);
    }
}
