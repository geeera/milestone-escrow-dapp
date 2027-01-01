import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { EscrowStore, type MilestoneStatus, type Role } from '../../entities/escrow';
import { CreateDeal } from '../../features/create-deal';
import { MilestoneActions } from '../../features/milestone-actions';
import { TimeTravel } from '../../features/time-travel';
import { formatDate, formatEth } from '../../shared/format';
import { EventLog } from '../../widgets/event-log';
import { MoneyRail } from '../../widgets/money-rail';

const ROLE_LABELS: readonly { readonly id: Role; readonly label: string }[] = [
  { id: 'client', label: 'Client' },
  { id: 'freelancer', label: 'Freelancer' },
  { id: 'arbiter', label: 'Arbiter' },
];

const STATUS_LABELS: Readonly<Record<MilestoneStatus, string>> = {
  funded: 'In progress',
  submitted: 'Waiting for review',
  disputed: 'In dispute',
  settled: 'Settled',
};

@Component({
  selector: 'app-deal-page',
  imports: [CreateDeal, EventLog, MilestoneActions, MoneyRail, TimeTravel],
  templateUrl: './deal-page.html',
  styleUrl: './deal-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DealPage {
  protected readonly store = inject(EscrowStore);
  protected readonly roles = ROLE_LABELS;
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly formatEth = formatEth;
  protected readonly formatDate = formatDate;
  protected readonly credit = computed(() => this.store.credits()[this.store.role()]);
  protected readonly hasCredit = computed(() => this.credit() > 0n);
  protected readonly wallet = computed(() => this.store.wallets()[this.store.role()]);

  constructor() {
    void this.store.start();
  }
}
