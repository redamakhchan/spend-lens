import { useState, type FormEvent } from 'react';
import { ApiError, ImportResult, MAX_IMPORT_ERRORS } from '@spend-lens/shared';

type State =
  | { kind: 'idle' }
  | { kind: 'uploading' }
  | { kind: 'done'; result: ImportResult }
  | { kind: 'error'; message: string };

const GENERIC_ERROR = 'Import failed, try again';
const count = new Intl.NumberFormat('en-US');

async function uploadCsv(file: File): Promise<State> {
  const body = new FormData();
  body.append('file', file);

  let res: Response;
  try {
    res = await fetch('/api/imports', { method: 'POST', body });
  } catch {
    return { kind: 'error', message: GENERIC_ERROR };
  }

  const json: unknown = await res.json().catch(() => null);
  if (res.ok) {
    const result = ImportResult.safeParse(json);
    return result.success ? { kind: 'done', result: result.data } : { kind: 'error', message: GENERIC_ERROR };
  }
  // A 4xx means the file itself was refused; the server says why. Anything else is our fault.
  const refused = res.status >= 400 && res.status < 500 ? ApiError.safeParse(json) : null;
  return { kind: 'error', message: refused?.success ? refused.data.message : GENERIC_ERROR };
}

export function ImportForm() {
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const uploading = state.kind === 'uploading';

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || uploading) return;
    setState({ kind: 'uploading' });
    setState(await uploadCsv(file));
  }

  return (
    <section aria-labelledby="import-heading">
      <h2 id="import-heading">Import invoice lines</h2>
      <form onSubmit={onSubmit}>
        <label>
          CSV file{' '}
          <input
            type="file"
            name="file"
            accept=".csv,text/csv"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>{' '}
        <button type="submit" disabled={!file || uploading}>
          {uploading ? 'Importing…' : 'Import'}
        </button>
      </form>

      {state.kind === 'error' && <p role="alert">{state.message}</p>}
      {state.kind === 'done' && <ImportSummary result={state.result} />}
    </section>
  );
}

function ImportSummary({ result }: { result: ImportResult }) {
  const { imported, rejected, errors, errorsTruncated, importId } = result;
  return (
    <>
      <p role="status">
        {count.format(imported)} imported, {count.format(rejected)} rejected
      </p>
      {importId === null && rejected > 0 && <p>No row was valid, so the existing data was kept.</p>}
      {errors.length > 0 && (
        <table>
          <caption>Rejected rows</caption>
          <thead>
            <tr>
              <th scope="col">Row</th>
              <th scope="col">Column</th>
              <th scope="col">Reason</th>
            </tr>
          </thead>
          <tbody>
            {errors.map((error, i) => (
              <tr key={`${error.row}-${error.column}-${i}`}>
                <td>{error.row}</td>
                <td>{error.column || '(whole row)'}</td>
                <td>{error.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {errorsTruncated && <p>Showing the first {MAX_IMPORT_ERRORS} errors.</p>}
    </>
  );
}
