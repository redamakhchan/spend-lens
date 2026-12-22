import { PAGE_SIZE } from '@spend-lens/shared';
import { buttonClass } from '../ui';
import { formatCount } from '../spend/format';

/** "Showing 51–87 of 87" with Previous and Next, for a list paged on the server. */
export function Pager({ label, page, total, onPage }: { label: string; page: number; total: number; onPage: (page: number) => void }) {
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const first = Math.min(total, (page - 1) * PAGE_SIZE + 1);
  const last = Math.min(total, page * PAGE_SIZE);
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-3 pt-3 text-sm text-slate-600">
      <span>
        Showing {formatCount(first)}–{formatCount(last)} of {formatCount(total)}
      </span>
      {lastPage > 1 && (
        <div className="flex gap-2">
          <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={buttonClass}>
            Previous
          </button>
          <button type="button" disabled={page >= lastPage} onClick={() => onPage(Math.min(lastPage, page + 1))} className={buttonClass}>
            Next
          </button>
        </div>
      )}
    </nav>
  );
}
