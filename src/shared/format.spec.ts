import { expect, it } from 'vitest';
import { formatDate, formatEth } from './format';

it.each([
  [0n, '0'],
  [1_500_000_000_000_000_000n, '1.5'],
  [1n, '0'],
  [123_456_789_000_000_000_000n, '123.4567'],
])('formats %s wei as %s ETH', (wei, text) => {
  expect(formatEth(wei)).toBe(text);
});

it('formats dates in UTC', () => {
  expect(formatDate(1_800_000_000)).toBe('15 Jan');
});
