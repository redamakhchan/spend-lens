import { describe, expect, it } from 'vitest';
import { formatConfidence, formatCount, formatMoney, formatShare } from './format';

describe('formatMoney', () => {
  it.each([
    ['1234.50', 'USD', '$1,234.50'],
    ['0.00', 'USD', '$0.00'],
    ['0.05', 'USD', '$0.05'],
    ['1234.50', 'EUR', '€1,234.50'],
    ['1234.50', 'MAD', 'MAD 1,234.50'],
  ])('formats %s %s as %s', (amount, currency, expected) => {
    // Intl may use a no-break space between a currency code and the number.
    expect(formatMoney(amount, currency).replace(/\u00a0/g, ' ')).toBe(expected);
  });

  it('keeps exact cents at the largest allowed amount, beyond float precision', () => {
    expect(formatMoney('999999999999.99', 'USD')).toBe('$999,999,999,999.99');
  });
});

describe('formatCount', () => {
  it('groups thousands', () => {
    expect(formatCount(20000)).toBe('20,000');
  });
});

describe('formatShare', () => {
  it.each([
    [0.6378, '63.8%'],
    [0.19, '19.0%'],
    [0.0336, '3.4%'],
    [0, '0.0%'],
    [1, '100.0%'],
  ])('formats %s as %s', (fraction, expected) => {
    expect(formatShare(fraction)).toBe(expected);
  });
});

describe('formatConfidence', () => {
  it.each([
    [1, '100%'],
    [0.87, '87%'],
    [0.675, '68%'],
    [0.42, '42%'],
    [0, '0%'],
  ])('formats %s as %s', (confidence, expected) => {
    expect(formatConfidence(confidence)).toBe(expected);
  });
});
