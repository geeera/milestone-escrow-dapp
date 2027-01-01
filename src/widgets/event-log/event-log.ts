import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { EscrowStore } from '../../entities/escrow';

@Component({
  selector: 'app-event-log',
  template: `
    <h2>Contract events</h2>
    <ol>
      @for (event of store.events(); track event.id) {
        <li animate.enter="arrive"><b>{{ event.name }}</b><span>{{ event.gasUsed.toLocaleString('en') }} gas</span></li>
      }
    </ol>
  `,
  styles: `
    ol { list-style: none; margin: 14px 0 0; padding: 0; max-height: 330px; overflow-y: auto; }
    li { display: flex; justify-content: space-between; gap: 12px; padding: 9px 0; border-top: 1.5px solid var(--ground-deep); }
    b { font-weight: 600; }
    span { color: var(--ink-soft); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .arrive { animation: arrive .5s ease-out; }
    @keyframes arrive { from { background: var(--accent); } }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventLog {
  protected readonly store = inject(EscrowStore);
}
