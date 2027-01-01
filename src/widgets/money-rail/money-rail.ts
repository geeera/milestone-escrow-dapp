import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { EscrowStore } from '../../entities/escrow';
import { formatEth } from '../../shared/format';
import { splitFunds, type Zone } from './split-funds';

const ZONES: readonly { readonly id: Zone; readonly title: string }[] = [
  { id: 'client', title: 'Back to client' },
  { id: 'contract', title: 'Locked in the contract' },
  { id: 'freelancer', title: 'Earned by freelancer' },
];

@Component({
  selector: 'app-money-rail',
  template: `
    @for (zone of zones(); track zone.id) {
      <section [class.vault]="zone.id === 'contract'">
        <header><h2>{{ zone.title }}</h2><strong>{{ zone.total }} <small>ETH</small></strong></header>
        <div class="stack">
          @for (block of zone.blocks; track block.id) {
            <div [class]="'block ' + block.status" [style.flex-grow]="block.weight" [class.slim]="block.weight < 1400"
              [animate.enter]="'from-' + zone.id" animate.leave="leave">
              <b>{{ block.title }}</b><span>{{ formatEth(block.amount) }}</span>
            </div>
          }
          <div [style.flex-grow]="zone.free"></div>
        </div>
      </section>
    }
  `,
  styles: `
    :host { display: grid; grid-template-columns: 1fr 1.5fr 1fr; gap: 14px; }
    section { display: flex; flex-direction: column; padding: 18px; border-radius: 28px; background: var(--ground-deep); }
    .vault { background: var(--ink); color: var(--white); }
    header { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 14px; }
    h2 { font-size: 17px; font-weight: 500; letter-spacing: 0; }
    strong { font-size: 30px; line-height: 1; font-weight: 700; white-space: nowrap; }
    small { font-size: 15px; font-weight: 500; }
    .stack { height: 340px; display: flex; flex-direction: column-reverse; gap: 6px; }
    .block { flex-basis: 0; min-height: 34px; display: flex; justify-content: space-between; gap: 12px; padding: 12px 18px; border-radius: 16px; background: var(--white); color: var(--ink); font-size: 18px; overflow: hidden; transition: flex-grow .5s, background .3s; }
    .block.slim { padding-block: 5px; align-items: center; }
    .block b { font-weight: 650; }
    .vault .funded { background: var(--ground); }
    .vault .submitted { background: var(--white); }
    .vault .disputed { background: repeating-linear-gradient(-45deg, var(--accent) 0 14px, #ff7048 14px 28px); }
    .from-freelancer, .from-client { animation: land .65s cubic-bezier(.2, 1.2, .35, 1); }
    .from-client { --side: 60%; }
    .from-freelancer { --side: -60%; }
    .leave { animation: leave .2s ease-in forwards; }
    @keyframes land { from { transform: translate(var(--side), -30px) rotate(3deg); opacity: 0; } }
    @keyframes leave { to { opacity: 0; transform: scale(.94); } }
    @media (max-width: 800px) {
      :host { grid-template-columns: 1fr 1fr; }
      .vault { grid-column: 1 / -1; grid-row: 1; }
      .stack { height: 230px; }
      section:not(.vault) header { flex-direction: column; }
      section:not(.vault) .stack { height: 170px; }
      .block { padding-inline: 12px; font-size: 16px; }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MoneyRail {
  private readonly store = inject(EscrowStore);

  protected readonly formatEth = formatEth;
  protected readonly zones = computed(() => {
    const blocks = splitFunds(this.store.milestones());
    return ZONES.map((zone) => {
      const own = blocks.filter((block) => block.zone === zone.id);
      return {
        ...zone,
        blocks: own,
        total: formatEth(own.reduce((sum, { amount }) => sum + amount, 0n)),
        free: 10_000 - own.reduce((sum, { weight }) => sum + weight, 0),
      };
    });
  });
}
