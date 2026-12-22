import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  type CategorySuggestion,
  type ClassifierInfo,
  confidenceLabel,
  spendHref,
  type SuggestionAccepted,
  type SuggestionRejected,
  type SuggestionSource,
} from '@spend-lens/shared';
import { Pager } from '../savings/Pager';
import { formatConfidence, formatCount, formatMoney } from '../spend/format';
import { buttonClass, ErrorPanel, Panel, primaryButtonClass } from '../ui';
import { useAcceptSuggestion, useRejectSuggestion, useRunClassifier, useSuggestions } from './useCategorize';

/** What the last action did, shown until the next one. */
type Outcome =
  | { kind: 'ran'; added: number }
  | { kind: 'accepted'; result: SuggestionAccepted }
  | { kind: 'rejected'; result: SuggestionRejected }
  | { kind: 'failed'; message: string };

const SOURCE_NAMES: Record<SuggestionSource, string> = { keywords: 'Keywords', claude: 'Claude', openai: 'OpenAI' };

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

function classifierText({ kind, model }: ClassifierInfo) {
  if (kind === 'keywords') return 'Suggestions from keyword rules';
  return `Suggestions from ${SOURCE_NAMES[kind]}${model ? ` (${model})` : ''}`;
}

function outcomeText(outcome: Exclude<Outcome, { kind: 'failed' }>) {
  switch (outcome.kind) {
    case 'ran':
      return outcome.added === 0 ? 'No new suggestions' : `Added ${plural(outcome.added, 'suggestion', 'suggestions')}`;
    case 'accepted':
      return `Set ${outcome.result.category} on ${plural(outcome.result.lines, 'line', 'lines')}`;
    case 'rejected':
      return `Rejected ${outcome.result.category} for ${outcome.result.description}`;
  }
}

const LABEL_CLASS = {
  High: 'bg-teal-50 text-teal-800 ring-teal-200',
  Medium: 'bg-amber-50 text-amber-800 ring-amber-200',
  Low: 'bg-slate-100 text-slate-700 ring-slate-200',
} as const;

function Confidence({ value }: { value: number }) {
  const label = confidenceLabel(value);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="tabular-nums">{formatConfidence(value)}</span>
      <span className={`rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${LABEL_CLASS[label]}`}>{label}</span>
    </span>
  );
}

function SuggestionTable({
  rows,
  busy,
  onAccept,
  onReject,
}: {
  rows: CategorySuggestion[];
  busy: boolean;
  onAccept: (id: number) => void;
  onReject: (id: number) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
      <table aria-label="Suggested categories" className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-2">Description</th>
            <th scope="col" className="px-4 py-2">Suggested category</th>
            <th scope="col" className="px-4 py-2 text-right">Uncategorized spend</th>
            <th scope="col" className="px-4 py-2">Confidence</th>
            <th scope="col" className="px-4 py-2">Source</th>
            <th scope="col" className="px-4 py-2">
              <span className="sr-only">Decision</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((s) => (
            <tr key={s.id}>
              <td className="px-4 py-2 font-medium text-slate-900">{s.description}</td>
              <td className="px-4 py-2">{s.category}</td>
              <td className="px-4 py-2 text-right tabular-nums">
                {s.amounts.map((a) => (
                  <div key={a.currency}>{formatMoney(a.amount, a.currency)}</div>
                ))}
                <div className="text-xs text-slate-500">{plural(s.lines, 'line', 'lines')}</div>
              </td>
              <td className="px-4 py-2">
                <Confidence value={s.confidence} />
              </td>
              <td className="px-4 py-2 text-slate-600">{SOURCE_NAMES[s.source]}</td>
              <td className="px-4 py-2">
                <div className="flex justify-end gap-2">
                  <button type="button" disabled={busy} onClick={() => onAccept(s.id)} className={primaryButtonClass}>
                    Accept
                  </button>
                  <button type="button" disabled={busy} onClick={() => onReject(s.id)} className={buttonClass}>
                    Reject
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Skeleton() {
  return <div className="h-64 animate-pulse rounded-lg bg-slate-200/70" aria-hidden="true" />;
}

export function CategorizePage() {
  const [page, setPage] = useState(1);
  const suggestions = useSuggestions(page);
  const runClassifier = useRunClassifier();
  const accept = useAcceptSuggestion();
  const reject = useRejectSuggestion();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const busy = runClassifier.isPending || accept.isPending || reject.isPending;
  const data = suggestions.data;

  // Accepting the last rows of the last page: go back to the page before.
  useEffect(() => {
    if (data && data.rows.length === 0 && data.page > 1 && data.page === page) setPage(page - 1);
  }, [data, page]);

  const failed = (err: Error) => setOutcome({ kind: 'failed', message: err.message });
  const run = () => runClassifier.mutate(undefined, { onSuccess: (r) => setOutcome({ kind: 'ran', added: r.added }), onError: failed });
  const doAccept = (id: number) =>
    accept.mutate(id, { onSuccess: (result) => setOutcome({ kind: 'accepted', result }), onError: failed });
  const doReject = (id: number) =>
    reject.mutate(id, { onSuccess: (result) => setOutcome({ kind: 'rejected', result }), onError: failed });

  const nothingToClassify = !data || data.nothingImported || data.uncategorized.lines === 0;

  let body: ReactNode;
  if (suggestions.isError) {
    body = <ErrorPanel title="Couldn't load suggestions" onRetry={() => void suggestions.refetch()} />;
  } else if (!data) {
    body = <Skeleton />;
  } else if (data.nothingImported) {
    body = (
      <Panel title="No invoice lines yet">
        <Link to="/" className="font-medium underline">
          Import a CSV
        </Link>{' '}
        to get category suggestions.
      </Panel>
    );
  } else if (data.uncategorized.lines === 0) {
    body = <Panel title="No uncategorized lines">Every invoice line has a category.</Panel>;
  } else if (data.total === 0) {
    body = (
      <Panel title="Nothing suggested yet">
        Suggest categories looks at each uncategorized description that has no suggestion yet. Rejected suggestions
        aren't shown again until the next import.
      </Panel>
    );
  } else {
    body = (
      <div>
        <SuggestionTable rows={data.rows} busy={busy} onAccept={doAccept} onReject={doReject} />
        <Pager label="Suggestion pages" page={data.page} total={data.total} onPage={setPage} />
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Categorize</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Suggests a category for each uncategorized description. Accept sets it on every uncategorized line with that
            exact description; Reject leaves the lines as they are.
          </p>
          {data && !data.nothingImported && (
            <p className="mt-3 flex flex-wrap gap-x-3 text-sm text-slate-700">
              <span>
                {plural(data.uncategorized.lines, 'uncategorized line', 'uncategorized lines')},{' '}
                {plural(data.uncategorized.descriptions, 'description', 'descriptions')}
              </span>
              <span className="text-slate-500">{classifierText(data.classifier)}</span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-3">
          {suggestions.isPending && (
            <span role="status" className="text-sm text-slate-500">
              Loading suggestions…
            </span>
          )}
          <button type="button" disabled={busy || nothingToClassify} onClick={run} className={primaryButtonClass}>
            {runClassifier.isPending ? 'Classifying…' : 'Suggest categories'}
          </button>
        </div>
      </div>

      {outcome?.kind === 'failed' ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {outcome.message}
        </div>
      ) : outcome ? (
        <div role="status" className="rounded-md border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          {outcome.kind === 'accepted' ? (
            <>
              {outcomeText(outcome)} ·{' '}
              <Link to={spendHref({ category: outcome.result.category })} className="font-medium underline">
                See {outcome.result.category} in the spend table
              </Link>
            </>
          ) : (
            outcomeText(outcome)
          )}
        </div>
      ) : null}

      {body}
    </main>
  );
}
