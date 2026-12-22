import type { Money } from '@spend-lens/shared';

const moneyFormats = new Map<string, Intl.NumberFormat>();
const countFormat = new Intl.NumberFormat('en-US');

/**
 * "1234.50" + "USD" → "$1,234.50". The decimal string is passed to Intl as is (not via a
 * float), so even the largest amounts keep their exact cents.
 */
export function formatMoney(amount: Money, currency: string): string {
  let format = moneyFormats.get(currency);
  if (!format) {
    format = new Intl.NumberFormat('en-US', { style: 'currency', currency });
    moneyFormats.set(currency, format);
  }
  return format.format(amount as Intl.StringNumericLiteral);
}

export const formatCount = (n: number) => countFormat.format(n);
