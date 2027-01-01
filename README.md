# Milestone escrow dApp

An Ethereum escrow that pays a freelancer milestone by milestone. The demo deploys the contract to an EVM inside the page, so it needs no wallet and no test ether.

Pet project. The contract has not been audited and is not deployed to any network.

## The contract

- The client locks the whole budget when the deal is created.
- Approval pays a milestone in full. A dispute goes to an arbiter, who sets the split.
- Every locked state has a time-based exit, so funds cannot get stuck when someone disappears:

| Situation | Who acts | When | Result |
|---|---|---|---|
| Nothing was submitted | client | after the deadline | full refund |
| The client never reviewed | freelancer | after 7 days | full payment |
| The arbiter never answered | either side | after 30 days | split in half |

- Payouts are credited first and withdrawn by the recipient. State changes come before the external call, and a test runs a contract that tries to re-enter.
- There is no owner, no pause and no upgrade path.

## The app

`LocalChain` wraps an in-memory EVM in the EIP-1193 interface that browser wallets use, and viem talks to it through a regular transport. Connecting a real wallet means passing another provider and the address of a deployed contract.

Amounts are `bigint` from the input field to the contract.

```sh
npm install
npm start      # compiles the contracts and opens the app
npm test       # compiles the contracts and runs them in the EVM
```

## Stack

Solidity 0.8, Angular 22, viem, EthereumJS, Vitest
