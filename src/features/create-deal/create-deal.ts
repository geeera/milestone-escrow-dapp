import { ChangeDetectionStrategy, Component, computed, type ElementRef, inject, signal, viewChild } from '@angular/core';
import { EscrowStore } from '../../entities/escrow';
import { formatEth } from '../../shared/format';
import { type DraftFields, parseDrafts } from './parse-drafts';

const MAX_ROWS = 6;

@Component({
  selector: 'app-create-deal',
  template: `
    <button type="button" class="quiet" (click)="open()">Write your own deal</button>
    <dialog #dialog aria-labelledby="deal-title">
      <div role="form" aria-labelledby="deal-title">
        <h2 id="deal-title">New deal</h2>
        <p>The client pays the whole budget into the contract now. The current deal stays on the chain.</p>
        <div class="row head"><span>Milestone</span><span>ETH</span><span>Days</span><span></span></div>
        @for (row of rows(); track $index) {
          <div class="row">
            <input [value]="row.title" (keydown.enter)="submit()" (input)="edit($index, 'title', $event)" maxlength="40" aria-label="Milestone name" />
            <input [value]="row.amount" (keydown.enter)="submit()" (input)="edit($index, 'amount', $event)" inputmode="decimal" aria-label="Amount in ETH" />
            <input [value]="row.days" (keydown.enter)="submit()" (input)="edit($index, 'days', $event)" inputmode="numeric" aria-label="Days until the deadline" />
            <button type="button" class="quiet" [disabled]="rows().length === 1" (click)="remove($index)" aria-label="Remove milestone">×</button>
          </div>
        }
        <div class="foot">
          <button type="button" class="quiet" [disabled]="rows().length >= maxRows" (click)="add()">Add milestone</button>
          <output>{{ summary() }}</output>
        </div>
        <div class="foot">
          <button type="button" class="quiet" (click)="close()">Cancel</button>
          <button type="button" [disabled]="!parsed().isValid || store.isBusy()" (click)="submit()">Lock the budget</button>
        </div>
      </div>
    </dialog>
  `,
  styles: `
    dialog { width: min(560px, calc(100vw - 24px)); border: 0; border-radius: 24px; padding: 28px; color: var(--ink); background: var(--white); }
    dialog::backdrop { background: rgb(28 15 63 / .6); }
    p { margin: 8px 0 20px; }
    .row { display: grid; grid-template-columns: minmax(0, 1fr) 92px 68px 44px; gap: 8px; margin-bottom: 8px; }
    .head { font-size: 14px; color: var(--ink-soft); margin-bottom: 2px; }
    input { width: 100%; height: 44px; border: 1.5px solid var(--ground-deep); border-radius: 12px; padding: 0 12px; font: inherit; color: inherit; background: none; }
    .row button { padding: 0; }
    .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 14px; }
    output { text-align: right; font-size: 15px; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CreateDeal {
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly store = inject(EscrowStore);
  protected readonly maxRows = MAX_ROWS;
  protected readonly rows = signal<readonly DraftFields[]>([
    { title: 'Prototype', amount: '0.5', days: '7' },
    { title: 'Final version', amount: '1.5', days: '21' },
  ]);
  protected readonly parsed = computed(() => parseDrafts(this.rows(), this.store.wallets().client));
  protected readonly summary = computed(() => {
    const result = this.parsed();
    return result.isValid ? `Total ${formatEth(result.total)} ETH` : result.message;
  });

  protected open(): void {
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected edit(index: number, field: keyof DraftFields, event: Event): void {
    const { value } = event.target as HTMLInputElement;
    this.rows.update((rows) => rows.map((row, position) => (position === index ? { ...row, [field]: value } : row)));
  }

  protected add(): void {
    this.rows.update((rows) => [...rows, { title: `Milestone ${rows.length + 1}`, amount: '0.5', days: '30' }]);
  }

  protected remove(index: number): void {
    this.rows.update((rows) => rows.filter((_, position) => position !== index));
  }

  protected async submit(): Promise<void> {
    const result = this.parsed();
    if (!result.isValid || this.store.isBusy()) return;
    if (await this.store.createDeal(result.drafts)) this.close();
  }
}
