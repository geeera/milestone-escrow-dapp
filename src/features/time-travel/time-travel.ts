import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { EscrowStore } from '../../entities/escrow';
import { formatDate } from '../../shared/format';

@Component({
  selector: 'app-time-travel',
  template: `
    <span>Block time <b>{{ formatDate(store.now()) }}</b></span>
    @for (days of steps; track days) {
      <button type="button" class="quiet" [disabled]="store.isBusy()" (click)="store.skipDays(days)">+{{ days }} {{ days === 1 ? 'day' : 'days' }}</button>
    }
  `,
  styles: `:host { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; } span { margin-right: 6px; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TimeTravel {
  protected readonly store = inject(EscrowStore);
  protected readonly steps = [1, 8, 31];
  protected readonly formatDate = formatDate;
}
