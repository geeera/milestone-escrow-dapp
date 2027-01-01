import { parseEther } from 'viem';
import type { MilestoneDraft } from '../../entities/escrow';

export interface DraftFields {
  readonly title: string;
  readonly amount: string;
  readonly days: string;
}

export type ParseResult =
  | { readonly isValid: true; readonly drafts: readonly MilestoneDraft[]; readonly total: bigint }
  | { readonly isValid: false; readonly message: string };

const DECIMAL = /^\d{1,6}(\.\d{1,18})?$/;
const MAX_DAYS = 365;

/** Parses decimal strings straight to wei, without a floating-point step in between. */
export function parseDrafts(rows: readonly DraftFields[], available: bigint): ParseResult {
  const drafts: MilestoneDraft[] = [];
  for (const [index, row] of rows.entries()) {
    const label = `Row ${index + 1}`;
    const title = row.title.trim();
    const amountText = row.amount.trim().replace(',', '.');
    const days = Number(row.days);
    if (!title || title.length > 40) return { isValid: false, message: `${label}: the name needs 1 to 40 characters.` };
    if (!DECIMAL.test(amountText) || parseEther(amountText) === 0n) {
      return { isValid: false, message: `${label}: enter an amount such as 0.5.` };
    }
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
      return { isValid: false, message: `${label}: the deadline is 1 to ${MAX_DAYS} days.` };
    }
    drafts.push({ title, amount: parseEther(amountText), days });
  }
  const total = drafts.reduce((sum, { amount }) => sum + amount, 0n);
  if (total >= available) return { isValid: false, message: 'The client does not have that much ETH.' };
  return { isValid: true, drafts, total };
}
