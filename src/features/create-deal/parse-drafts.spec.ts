import { expect, it } from 'vitest';
import { parseDrafts } from './parse-drafts';

const row = { title: 'Design', amount: '0.1', days: '5' };
const ETHER = 10n ** 18n;

it('sums decimal amounts exactly', () => {
  const result = parseDrafts([row, { ...row, amount: '0,2' }], ETHER);
  expect(result).toMatchObject({ isValid: true, total: (ETHER * 3n) / 10n });
});

it.each([
  [{ ...row, title: '  ' }, 'name'],
  [{ ...row, amount: '-1' }, 'amount'],
  [{ ...row, amount: '1e3' }, 'amount'],
  [{ ...row, amount: '0' }, 'amount'],
  [{ ...row, days: '0' }, 'deadline'],
  [{ ...row, days: '2.5' }, 'deadline'],
  [{ ...row, amount: '5' }, 'does not have'],
])('rejects %o', (fields, reason) => {
  expect(parseDrafts([fields], ETHER)).toMatchObject({ isValid: false, message: expect.stringContaining(reason) });
});
