import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { availableCommands, EscrowStore, type TitledMilestone } from '../../entities/escrow';
import { formatDate } from '../../shared/format';

@Component({
  selector: 'app-milestone-actions',
  template: `
    @for (item of commands(); track item.label) {
      <button
        type="button"
        [class.quiet]="!$first || item.opensAt !== null"
        [disabled]="store.isBusy() || item.opensAt !== null"
        (click)="store.run(milestone().index, item.command)"
      >
        {{ item.label }}@if (item.opensAt !== null) { after {{ formatDate(item.opensAt) }} }
      </button>
    } @empty {
      <span>{{ idleText() }}</span>
    }
  `,
  styles: `:host { display: flex; flex-wrap: wrap; gap: 8px; } span { padding-block: 9px; color: var(--ink-soft); }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MilestoneActions {
  readonly milestone = input.required<TitledMilestone>();

  protected readonly store = inject(EscrowStore);
  protected readonly formatDate = formatDate;
  protected readonly commands = computed(() => availableCommands(this.store.role(), this.milestone(), this.store.now()));
  protected readonly idleText = computed(() => {
    if (this.milestone().status === 'settled') return 'Settled';
    return this.milestone().status === 'funded' && this.store.role() === 'freelancer'
      ? 'The deadline has passed'
      : 'Nothing to do in this role';
  });
}
