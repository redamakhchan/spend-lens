import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toCsv } from './csv';
import { generateInvoiceLines } from './generate';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const tsx = join(packageDir, 'node_modules', '.bin', 'tsx');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'spend-lens-seed-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

// Runs the CLI as `pnpm seed` would: from the package folder, with INIT_CWD
// set to where the user typed the command.
const runCli = (args: string[]) =>
  spawnSync(tsx, ['src/cli.ts', ...args], {
    cwd: packageDir,
    env: { ...process.env, INIT_CWD: dir },
    encoding: 'utf8',
  });

describe('seed CLI', () => {
  it('writes the CSV for the given seed and count, resolving --out from INIT_CWD', () => {
    const result = runCli(['--seed', '9', '--count', '200', '--out', 'nested/lines.csv']);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const out = join(dir, 'nested', 'lines.csv');
    expect(readFileSync(out, 'utf8')).toBe(toCsv(generateInvoiceLines({ seed: 9, count: 200 })));
    expect(result.stdout).toMatch(/^Wrote 200 lines \(\d+ suppliers, \$[\d,]+\.\d{2}\) with seed 9 to /);
    expect(result.stdout).toContain(out);
  });

  it.each([
    ['--count', 'abc'],
    ['--seed', '1.5'],
  ])('exits 1 with a message when %s is %s', (flag, value) => {
    const result = runCli([flag, value, '--out', 'never.csv']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${flag} must be an integer, got "${value}"`);
  });

  it('exits non-zero when --count is not positive', () => {
    const result = runCli(['--count', '0', '--out', 'never.csv']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/count must be a positive integer/);
  });
});
