import { createPublicClient, createWalletClient, custom, keccak256, parseEther, stringToHex } from 'viem';
import { mainnet } from 'viem/chains';
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalChain } from '../../shared/chain/local-chain';
import * as attacker from '../../shared/contract/reentrant-freelancer';
import { EscrowGateway } from './escrow-gateway';
import { DAY, type Participants } from './model';

const keys = ['client', 'freelancer', 'arbiter'].map((name) => keccak256(stringToHex(`test ${name}`)));
const ETHER = parseEther('1');
const drafts = [
  { title: 'Design', amount: ETHER, days: 10 },
  { title: 'Build', amount: 3n * ETHER, days: 20 },
];

let chain: LocalChain;
let escrow: EscrowGateway;
let dealId: bigint;

const statuses = async () => (await escrow.readMilestones(dealId)).map(({ status }) => status);

/** Everything the contract holds must be either locked in a milestone or credited to someone. */
async function expectSolvent(): Promise<void> {
  const milestones = await escrow.readMilestones(dealId);
  const locked = milestones.filter(({ status }) => status !== 'settled').reduce((sum, { amount }) => sum + amount, 0n);
  const credited = (await escrow.readCredit('client')) + (await escrow.readCredit('freelancer'));
  expect(await escrow.readContractBalance()).toBe(locked + credited);
}

beforeEach(async () => {
  chain = await LocalChain.create({ privateKeys: keys, initialBalance: 100n * ETHER, startsAt: 1_800_000_000 });
  const [client, freelancer, arbiter] = chain.accounts.map(({ address }) => address);
  escrow = await EscrowGateway.deploy(chain, { client, freelancer, arbiter } as Participants);
  ({ dealId } = await escrow.createDeal(drafts, chain.now));
});

describe('MilestoneEscrow', () => {
  it('locks the whole budget when the deal is created', async () => {
    expect(await escrow.readContractBalance()).toBe(4n * ETHER);
    expect(await statuses()).toEqual(['funded', 'funded']);
  });

  it('pays the freelancer after approval, minus gas only', async () => {
    const before = await escrow.readWalletBalance('freelancer');
    await escrow.run('freelancer', dealId, 0, { type: 'submit' });
    await escrow.run('client', dealId, 0, { type: 'approve' });
    await expectSolvent();
    await escrow.withdraw('freelancer');
    const received = (await escrow.readWalletBalance('freelancer')) - before;
    expect(received).toBeGreaterThan((ETHER * 99n) / 100n);
    expect(received).toBeLessThan(ETHER);
    expect(await escrow.readContractBalance()).toBe(3n * ETHER);
  });

  it('refuses a second withdrawal', async () => {
    await escrow.run('freelancer', dealId, 0, { type: 'submit' });
    await escrow.run('client', dealId, 0, { type: 'approve' });
    await escrow.withdraw('freelancer');
    await expect(escrow.withdraw('freelancer')).rejects.toThrow('nothing to withdraw');
  });

  it('splits a dispute by the share chosen by the arbiter', async () => {
    await escrow.run('freelancer', dealId, 1, { type: 'submit' });
    await escrow.run('client', dealId, 1, { type: 'dispute' });
    await escrow.run('arbiter', dealId, 1, { type: 'resolve', freelancerShare: 7_000n });
    expect(await escrow.readCredit('freelancer')).toBe((3n * ETHER * 7n) / 10n);
    expect(await escrow.readCredit('client')).toBe((3n * ETHER * 3n) / 10n);
    await expectSolvent();
  });

  it('gives the rounding remainder to the client', async () => {
    ({ dealId } = await escrow.createDeal([{ title: 'Odd', amount: 3n, days: 1 }], chain.now));
    await escrow.run('freelancer', dealId, 0, { type: 'submit' });
    await escrow.run('client', dealId, 0, { type: 'dispute' });
    await escrow.run('arbiter', dealId, 0, { type: 'resolve', freelancerShare: 5_000n });
    expect(await escrow.readCredit('freelancer')).toBe(1n);
    expect(await escrow.readCredit('client')).toBe(2n);
  });

  describe('when a participant disappears', () => {
    it('lets the freelancer claim work the client never reviewed', async () => {
      await escrow.run('freelancer', dealId, 0, { type: 'submit' });
      await expect(escrow.run('freelancer', dealId, 0, { type: 'claimUnreviewed' })).rejects.toThrow('not over yet');
      chain.advanceTime(8 * DAY);
      await expect(escrow.run('client', dealId, 0, { type: 'dispute' })).rejects.toThrow('has passed');
      await escrow.run('freelancer', dealId, 0, { type: 'claimUnreviewed' });
      expect(await escrow.readCredit('freelancer')).toBe(ETHER);
    });

    it('returns the money to the client when nothing was submitted', async () => {
      await expect(escrow.run('client', dealId, 0, { type: 'reclaimExpired' })).rejects.toThrow('not over yet');
      chain.advanceTime(11 * DAY);
      await expect(escrow.run('freelancer', dealId, 0, { type: 'submit' })).rejects.toThrow('has passed');
      await escrow.run('client', dealId, 0, { type: 'reclaimExpired' });
      expect(await escrow.readCredit('client')).toBe(ETHER);
    });

    it('splits the milestone in half when the arbiter never answers', async () => {
      await escrow.run('freelancer', dealId, 0, { type: 'submit' });
      await escrow.run('client', dealId, 0, { type: 'dispute' });
      await expect(escrow.run('client', dealId, 0, { type: 'splitAbandoned' })).rejects.toThrow('not over yet');
      chain.advanceTime(31 * DAY);
      await escrow.run('client', dealId, 0, { type: 'splitAbandoned' });
      expect(await escrow.readCredit('freelancer')).toBe(ETHER / 2n);
      await expectSolvent();
    });
  });

  describe('access control', () => {
    it.each([
      ['client', { type: 'submit' }],
      ['arbiter', { type: 'submit' }],
      ['client', { type: 'claimUnreviewed' }],
      ['freelancer', { type: 'approve' }],
      ['freelancer', { type: 'dispute' }],
      ['freelancer', { type: 'reclaimExpired' }],
      ['client', { type: 'resolve', freelancerShare: 0n }],
      ['arbiter', { type: 'splitAbandoned' }],
    ] as const)('does not let the %s call %o', async (role, command) => {
      await expect(escrow.run(role, dealId, 0, command)).rejects.toThrow('not allowed');
    });

    it('rejects a second settlement of the same milestone', async () => {
      await escrow.run('freelancer', dealId, 0, { type: 'submit' });
      await escrow.run('client', dealId, 0, { type: 'approve' });
      await expect(escrow.run('client', dealId, 0, { type: 'approve' })).rejects.toThrow('already moved on');
    });

    it('rejects a share above 100%', async () => {
      await escrow.run('freelancer', dealId, 0, { type: 'submit' });
      await escrow.run('client', dealId, 0, { type: 'dispute' });
      await expect(
        escrow.run('arbiter', dealId, 0, { type: 'resolve', freelancerShare: 10_001n }),
      ).rejects.toThrow('between 0 and 100%');
    });

    it('rejects a deal where the client is also the arbiter', async () => {
      const { client, freelancer } = escrow.participants;
      const biased = await EscrowGateway.deploy(chain, { client, freelancer, arbiter: client });
      await expect(biased.createDeal(drafts, chain.now)).rejects.toThrow('three different accounts');
    });

    it('rejects empty deals and zero amounts', async () => {
      await expect(escrow.createDeal([], chain.now)).rejects.toThrow('Every milestone');
      await expect(escrow.createDeal([{ title: 'Free', amount: 0n, days: 1 }], chain.now)).rejects.toThrow('Every milestone');
    });
  });

  it('blocks reentrancy from a malicious freelancer contract', async () => {
    const { client, arbiter } = escrow.participants;
    const transport = custom(chain);
    const reader = createPublicClient({ chain: mainnet, transport, pollingInterval: 5 });
    const writer = createWalletClient({ chain: mainnet, transport, account: client });
    const mined = async (hash: `0x${string}`) => reader.waitForTransactionReceipt({ hash });
    const { contractAddress } = await mined(await writer.deployContract({ ...attacker, args: [escrow.address] }));
    const malicious = { abi: attacker.abi, address: contractAddress! } as const;

    const trap = Object.assign(Object.create(escrow), {
      participants: { client, arbiter, freelancer: contractAddress! },
    }) as EscrowGateway;
    ({ dealId } = await trap.createDeal(drafts, chain.now));
    await mined(await writer.writeContract({ ...malicious, functionName: 'submit', args: [dealId, 0n] }));
    await escrow.run('client', dealId, 0, { type: 'approve' });
    await mined(await writer.writeContract({ ...malicious, functionName: 'attack' }));

    expect(await reader.getBalance({ address: contractAddress! })).toBe(ETHER);
    expect(await reader.readContract({ ...malicious, functionName: 'wasSecondWithdrawalBlocked' })).toBe(true);
    expect(await escrow.readContractBalance()).toBe(4n * ETHER + 3n * ETHER);
  });
});
