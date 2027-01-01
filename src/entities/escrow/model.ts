import type { Address, Hex } from 'viem';

export type Role = 'client' | 'freelancer' | 'arbiter';

/** Mirrors the Status enum of the contract; the order matters. */
export const MILESTONE_STATUSES = ['funded', 'submitted', 'disputed', 'settled'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export interface Milestone {
  readonly index: number;
  readonly amount: bigint;
  /** Unix seconds. */
  readonly deadline: number;
  readonly changedAt: number;
  readonly status: MilestoneStatus;
  readonly evidence: Hex;
  /** Known once the milestone is settled. */
  readonly toFreelancer: bigint | null;
}

export type Participants = Readonly<Record<Role, Address>>;

export interface MilestoneDraft {
  readonly title: string;
  readonly amount: bigint;
  readonly days: number;
}

export type MilestoneCommand =
  | { readonly type: 'submit' | 'approve' | 'dispute' | 'claimUnreviewed' | 'reclaimExpired' | 'splitAbandoned' }
  | { readonly type: 'resolve'; readonly freelancerShare: bigint };

export const DAY = 24 * 60 * 60;
export const REVIEW_PERIOD = 7 * DAY;
export const ARBITRATION_PERIOD = 30 * DAY;
export const BASIS_POINTS = 10_000n;

export interface AvailableCommand {
  readonly label: string;
  readonly command: MilestoneCommand;
  /** Unix seconds after which the contract accepts the call; null when it does right away. */
  readonly opensAt: number | null;
}

/**
 * Commands that make sense for a role in the current state. The contract enforces the
 * same rules; this only decides which buttons to offer.
 */
export function availableCommands(role: Role, milestone: Milestone, now: number): readonly AvailableCommand[] {
  const command = (label: string, value: MilestoneCommand, after?: number): AvailableCommand => ({
    label,
    command: value,
    opensAt: after !== undefined && now <= after ? after : null,
  });
  const split = command('Split in half', { type: 'splitAbandoned' }, milestone.changedAt + ARBITRATION_PERIOD);

  switch (`${role}:${milestone.status}`) {
    case 'freelancer:funded':
      return now <= milestone.deadline ? [command('Submit work', { type: 'submit' })] : [];
    case 'freelancer:submitted':
      return [command('Claim unreviewed', { type: 'claimUnreviewed' }, milestone.changedAt + REVIEW_PERIOD)];
    case 'client:funded':
      return [command('Take money back', { type: 'reclaimExpired' }, milestone.deadline)];
    case 'client:submitted':
      return [
        command('Approve and pay', { type: 'approve' }),
        ...(now <= milestone.changedAt + REVIEW_PERIOD ? [command('Dispute', { type: 'dispute' })] : []),
      ];
    case 'client:disputed':
    case 'freelancer:disputed':
      return [split];
    case 'arbiter:disputed':
      return [
        command('All to freelancer', { type: 'resolve', freelancerShare: BASIS_POINTS }),
        command('70 / 30', { type: 'resolve', freelancerShare: 7_000n }),
        command('Refund client', { type: 'resolve', freelancerShare: 0n }),
      ];
    default:
      return [];
  }
}
