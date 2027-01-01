import { expect, it } from 'vitest';
import type { TitledMilestone } from '../../entities/escrow';
import { splitFunds } from './split-funds';

const milestone = (overrides: Partial<TitledMilestone>): TitledMilestone => ({
  index: 0, title: 'Design', amount: 100n, deadline: 0, changedAt: 0, status: 'funded', evidence: '0x', toFreelancer: null, ...overrides,
});

it('keeps unsettled money in the contract', () => {
  expect(splitFunds([milestone({ status: 'disputed' })])).toMatchObject([{ zone: 'contract', amount: 100n, weight: 10_000 }]);
});

it('cuts a block in two when a dispute is split', () => {
  const blocks = splitFunds([milestone({ status: 'settled', toFreelancer: 70n })]);
  expect(blocks).toMatchObject([{ zone: 'freelancer', amount: 70n }, { zone: 'client', amount: 30n }]);
});

it('returns nothing for an empty deal', () => {
  expect(splitFunds([])).toEqual([]);
});
