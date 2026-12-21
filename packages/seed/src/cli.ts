import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { toCsv } from './csv';
import { CURRENCY, DEFAULT_COUNT, DEFAULT_SEED, generateInvoiceLines } from './generate';

const { values } = parseArgs({
  options: {
    seed: { type: 'string', default: String(DEFAULT_SEED) },
    count: { type: 'string', default: String(DEFAULT_COUNT) },
    out: { type: 'string' },
  },
});

const toInt = (name: string, raw: string) => {
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    console.error(`--${name} must be an integer, got "${raw}"`);
    process.exit(1);
  }
  return n;
};

const seed = toInt('seed', values.seed);
const count = toInt('count', values.count);
// pnpm runs scripts from the package folder; INIT_CWD is where the user typed the command.
const out = values.out
  ? resolve(process.env.INIT_CWD ?? process.cwd(), values.out)
  : fileURLToPath(new URL('../../../data/invoice-lines.csv', import.meta.url));

const lines = generateInvoiceLines({ seed, count });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, toCsv(lines));

const totalCents = lines.reduce((sum, l) => sum + Math.round(Number(l.amount) * 100), 0);
const total = new Intl.NumberFormat('en-US', { style: 'currency', currency: CURRENCY }).format(totalCents / 100);
const suppliers = new Set(lines.map((l) => l.supplierName)).size;
console.log(`Wrote ${lines.length} lines (${suppliers} suppliers, ${total}) with seed ${seed} to ${out}`);
