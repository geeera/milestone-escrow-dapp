import type { TitledMilestone } from '../../entities/escrow';

export type Zone = 'client' | 'contract' | 'freelancer';

export interface FundsBlock {
  readonly id: string;
  readonly title: string;
  readonly amount: bigint;
  readonly zone: Zone;
  readonly status: TitledMilestone['status'];
  /** Height relative to the whole deal, in basis points. */
  readonly weight: number;
}

/** Turns milestones into blocks of money and decides on whose side each block sits. */
export function splitFunds(milestones: readonly TitledMilestone[]): readonly FundsBlock[] {
  const total = milestones.reduce((sum, { amount }) => sum + amount, 0n);
  if (total === 0n) return [];

  return milestones.flatMap(({ index, title, amount, status, toFreelancer }) => {
    const block = (zone: Zone, part: bigint): FundsBlock => ({
      id: `${index}-${zone}`,
      title,
      amount: part,
      zone,
      status,
      weight: Number((part * 10_000n) / total),
    });
    if (status !== 'settled') return [block('contract', amount)];
    const earned = toFreelancer ?? 0n;
    return [
      ...(earned > 0n ? [block('freelancer', earned)] : []),
      ...(amount > earned ? [block('client', amount - earned)] : []),
    ];
  });
}
