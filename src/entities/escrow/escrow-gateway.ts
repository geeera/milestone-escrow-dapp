import {
  type Address, BaseError, type Chain, ContractFunctionRevertedError, createPublicClient,
  createWalletClient, custom, type CustomTransport, type EIP1193Provider, type Hex, keccak256, parseEventLogs,
  type PublicClient, stringToHex, type WalletClient,
} from 'viem';
import { mainnet } from 'viem/chains';
import { abi, bytecode } from '../../shared/contract/milestone-escrow';
import { type Milestone, MILESTONE_STATUSES, type MilestoneCommand, type MilestoneDraft, type Participants, type Role, DAY } from './model';

export interface ChainEvent {
  readonly id: string;
  readonly name: string;
  readonly gasUsed: bigint;
}

export class EscrowError extends Error {
  override readonly name = 'EscrowError';
}

const REVERT_MESSAGES: Readonly<Record<string, string>> = {
  InvalidParticipants: 'Client, freelancer and arbiter must be three different accounts.',
  InvalidMilestones: 'Every milestone needs an amount and a deadline in the future.',
  FundingMismatch: 'The payment does not match the sum of the milestones.',
  NotAllowed: 'This account is not allowed to do that.',
  WrongStatus: 'The milestone has already moved on.',
  TooEarly: 'The waiting period is not over yet.',
  TooLate: 'The time for this step has passed.',
  InvalidShare: 'The share must be between 0 and 100%.',
  NothingToWithdraw: 'There is nothing to withdraw.',
  TransferFailed: 'The recipient rejected the payment.',
};

function toEscrowError(error: unknown): EscrowError {
  const revert = error instanceof BaseError && error.walk((cause) => cause instanceof ContractFunctionRevertedError);
  const name = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
  return new EscrowError((name && REVERT_MESSAGES[name]) ?? 'The transaction failed.', { cause: error });
}

/** Works with any EIP-1193 provider: the in-browser chain of the demo or an injected wallet. */
export class EscrowGateway {
  private readonly reader: PublicClient<CustomTransport, Chain>;
  private readonly writer: WalletClient<CustomTransport, Chain>;

  private constructor(
    provider: Pick<EIP1193Provider, 'request'>,
    readonly participants: Participants,
    readonly address: Address,
  ) {
    const transport = custom(provider, { retryCount: 0 });
    this.reader = createPublicClient({ chain: mainnet, transport, pollingInterval: 20, cacheTime: 0 });
    this.writer = createWalletClient({ chain: mainnet, transport });
  }

  static async deploy(provider: Pick<EIP1193Provider, 'request'>, participants: Participants): Promise<EscrowGateway> {
    const undeployed = new EscrowGateway(provider, participants, '0x0000000000000000000000000000000000000000');
    const hash = await undeployed.writer.deployContract({ abi, bytecode, account: participants.client });
    const { contractAddress } = await undeployed.reader.waitForTransactionReceipt({ hash });
    if (!contractAddress) throw new EscrowError('The contract was not deployed.');
    return new EscrowGateway(provider, participants, contractAddress);
  }

  async createDeal(drafts: readonly MilestoneDraft[], now: number): Promise<{ dealId: bigint; events: ChainEvent[] }> {
    const { client, freelancer, arbiter } = this.participants;
    const terms = drafts.map(({ amount, days }) => ({ amount, deadline: BigInt(now + days * DAY) }));
    const value = drafts.reduce((sum, { amount }) => sum + amount, 0n);
    const { logs, events } = await this.send(async () => {
      const { request } = await this.reader.simulateContract({
        abi, address: this.address, account: client, functionName: 'createDeal', args: [freelancer, arbiter, terms], value,
      });
      return this.writer.writeContract(request);
    });
    const [created] = parseEventLogs({ abi, logs, eventName: 'DealCreated' });
    if (!created) throw new EscrowError('The deal was not created.');
    return { dealId: created.args.dealId, events };
  }

  async run(role: Role, dealId: bigint, index: number, command: MilestoneCommand): Promise<ChainEvent[]> {
    const account = this.participants[role];
    const target = { abi, address: this.address, account } as const;
    const position = [dealId, BigInt(index)] as const;
    const { events } = await this.send(async () => {
      switch (command.type) {
        case 'submit': {
          const evidence = keccak256(stringToHex(`deal ${dealId}, milestone ${index}`));
          const { request } = await this.reader.simulateContract({ ...target, functionName: 'submit', args: [...position, evidence] });
          return this.writer.writeContract(request);
        }
        case 'resolve': {
          const { request } = await this.reader.simulateContract({
            ...target, functionName: 'resolve', args: [...position, command.freelancerShare],
          });
          return this.writer.writeContract(request);
        }
        default: {
          const { request } = await this.reader.simulateContract({ ...target, functionName: command.type, args: position });
          return this.writer.writeContract(request);
        }
      }
    });
    return events;
  }

  async withdraw(role: Role): Promise<ChainEvent[]> {
    const account = this.participants[role];
    const { events } = await this.send(async () => {
      const { request } = await this.reader.simulateContract({ abi, address: this.address, account, functionName: 'withdraw' });
      return this.writer.writeContract(request);
    });
    return events;
  }

  async readMilestones(dealId: bigint): Promise<Milestone[]> {
    const [list, settlements] = await Promise.all([
      this.reader.readContract({ abi, address: this.address, functionName: 'milestonesOf', args: [dealId] }),
      this.reader.getContractEvents({ abi, address: this.address, eventName: 'MilestoneSettled' }),
    ]);
    return list.map(({ amount, deadline, changedAt, status, evidence }, index) => ({
      index,
      amount,
      deadline: Number(deadline),
      changedAt: Number(changedAt),
      status: MILESTONE_STATUSES[status] ?? 'settled',
      evidence,
      toFreelancer:
        settlements.find(({ args }) => args.dealId === dealId && args.index === BigInt(index))?.args.toFreelancer ?? null,
    }));
  }

  readCredit(role: Role): Promise<bigint> {
    return this.reader.readContract({
      abi, address: this.address, functionName: 'credits', args: [this.participants[role]],
    });
  }

  readWalletBalance(role: Role): Promise<bigint> {
    return this.reader.getBalance({ address: this.participants[role] });
  }

  readContractBalance(): Promise<bigint> {
    return this.reader.getBalance({ address: this.address });
  }

  private async send(write: () => Promise<Hex>) {
    try {
      const receipt = await this.reader.waitForTransactionReceipt({ hash: await write() });
      if (receipt.status !== 'success') throw new EscrowError('The transaction was reverted.');
      const events = parseEventLogs({ abi, logs: receipt.logs }).map(({ eventName, logIndex }) => ({
        id: `${receipt.transactionHash}-${logIndex}`,
        name: eventName,
        gasUsed: receipt.gasUsed,
      }));
      return { logs: receipt.logs, events };
    } catch (error) {
      throw error instanceof EscrowError ? error : toEscrowError(error);
    }
  }
}
