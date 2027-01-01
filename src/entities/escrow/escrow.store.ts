import { computed, Injectable, signal } from '@angular/core';
import { keccak256, parseEther, stringToHex } from 'viem';
import { LocalChain } from '../../shared/chain/local-chain';
import { type ChainEvent, EscrowError, EscrowGateway } from './escrow-gateway';
import { DAY, type Milestone, type MilestoneCommand, type MilestoneDraft, type Participants, type Role } from './model';

export interface TitledMilestone extends Milestone {
  readonly title: string;
}

const ROLES: readonly Role[] = ['client', 'freelancer', 'arbiter'];
const NO_BALANCES: Readonly<Record<Role, bigint>> = { client: 0n, freelancer: 0n, arbiter: 0n };

export const SAMPLE_DEAL: readonly MilestoneDraft[] = [
  { title: 'Design', amount: parseEther('0.8'), days: 10 },
  { title: 'Frontend', amount: parseEther('1.6'), days: 24 },
  { title: 'Smart contract', amount: parseEther('1.2'), days: 38 },
  { title: 'Launch', amount: parseEther('0.4'), days: 45 },
];

@Injectable({ providedIn: 'root' })
export class EscrowStore {
  private chain: LocalChain | null = null;
  private gateway: EscrowGateway | null = null;
  private dealId = 0n;

  private readonly titles = signal<readonly string[]>([]);
  private readonly rawMilestones = signal<readonly Milestone[]>([]);
  private readonly pendingCalls = signal(0);

  readonly role = signal<Role>('freelancer');
  readonly now = signal(0);
  readonly events = signal<readonly ChainEvent[]>([]);
  readonly error = signal<string | null>(null);
  readonly credits = signal(NO_BALANCES);
  readonly wallets = signal(NO_BALANCES);
  readonly contractBalance = signal(0n);
  readonly isReady = signal(false);

  readonly isBusy = computed(() => this.pendingCalls() > 0);
  readonly milestones = computed<readonly TitledMilestone[]>(() =>
    this.rawMilestones().map((milestone) => ({
      ...milestone,
      title: this.titles()[milestone.index] ?? `Milestone ${milestone.index + 1}`,
    })),
  );

  async start(): Promise<void> {
    await this.track(async () => {
      this.chain = await LocalChain.create({
        // Keys derived from public strings: they control nothing outside this page.
        privateKeys: ROLES.map((role) => keccak256(stringToHex(`demo ${role}`))),
        initialBalance: parseEther('10'),
        startsAt: Math.floor(Date.now() / 1000),
      });
      const [client, freelancer, arbiter] = this.chain.accounts.map(({ address }) => address);
      if (!client || !freelancer || !arbiter) throw new EscrowError('The demo accounts are missing.');
      const participants: Participants = { client, freelancer, arbiter };
      this.gateway = await EscrowGateway.deploy(this.chain, participants);
    });
    await this.createDeal(SAMPLE_DEAL);
    this.isReady.set(this.rawMilestones().length > 0);
  }

  createDeal(drafts: readonly MilestoneDraft[]): Promise<boolean> {
    return this.transact(async (gateway, chain) => {
      const { dealId, events } = await gateway.createDeal(drafts, chain.now);
      this.dealId = dealId;
      this.titles.set(drafts.map(({ title }) => title));
      return events;
    });
  }

  run(index: number, command: MilestoneCommand): Promise<boolean> {
    return this.transact((gateway) => gateway.run(this.role(), this.dealId, index, command));
  }

  withdraw(): Promise<boolean> {
    return this.transact((gateway) => gateway.withdraw(this.role()));
  }

  skipDays(days: number): void {
    if (!this.chain) return;
    this.chain.advanceTime(days * DAY);
    this.now.set(this.chain.now);
  }

  private transact(
    action: (gateway: EscrowGateway, chain: LocalChain) => Promise<readonly ChainEvent[]>,
  ): Promise<boolean> {
    return this.track(async () => {
      if (!this.gateway || !this.chain) throw new EscrowError('The chain is still starting.');
      const events = await action(this.gateway, this.chain);
      this.events.update((previous) => [...events, ...previous].slice(0, 30));
      await this.refresh(this.gateway, this.chain);
    });
  }

  private async track(action: () => Promise<void>): Promise<boolean> {
    this.pendingCalls.update((count) => count + 1);
    this.error.set(null);
    try {
      await action();
      return true;
    } catch (error) {
      if (!(error instanceof EscrowError)) console.error(error);
      this.error.set(error instanceof EscrowError ? error.message : 'Something went wrong in the demo chain.');
      return false;
    } finally {
      this.pendingCalls.update((count) => count - 1);
    }
  }

  private async refresh(gateway: EscrowGateway, chain: LocalChain): Promise<void> {
    const readAll = async (read: (role: Role) => Promise<bigint>): Promise<Record<Role, bigint>> => {
      const [client = 0n, freelancer = 0n, arbiter = 0n] = await Promise.all(ROLES.map(read));
      return { client, freelancer, arbiter };
    };
    const [milestones, credits, wallets, contractBalance] = await Promise.all([
      gateway.readMilestones(this.dealId),
      readAll((role) => gateway.readCredit(role)),
      readAll((role) => gateway.readWalletBalance(role)),
      gateway.readContractBalance(),
    ]);
    this.rawMilestones.set(milestones);
    this.credits.set(credits);
    this.wallets.set(wallets);
    this.contractBalance.set(contractBalance);
    this.now.set(chain.now);
  }
}
