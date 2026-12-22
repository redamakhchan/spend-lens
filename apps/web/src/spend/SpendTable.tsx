import {
  createColumnHelper,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type SortingState,
  type Updater,
} from '@tanstack/react-table';
import type { InvoiceLineRow, SortColumn, SpendQuery } from '@spend-lens/shared';
import { formatCount, formatMoney } from './format';

// Stable, module-level inputs, as Table v9 requires.
const features = tableFeatures({ rowSortingFeature });
const col = createColumnHelper<typeof features, InvoiceLineRow>();
const NUMERIC = 'text-right tabular-nums';

const columns = col.columns([
  col.accessor('date', { header: 'Date', meta: { className: 'whitespace-nowrap tabular-nums' } }),
  col.accessor('supplierName', { header: 'Supplier', meta: { className: 'font-medium' } }),
  col.accessor('description', { header: 'Description', meta: { className: 'text-slate-600' } }),
  col.accessor('category', {
    header: 'Category',
    cell: (info) => info.getValue() ?? <span className="text-slate-400 italic">Uncategorized</span>,
  }),
  col.accessor('quantity', { header: 'Qty', cell: (info) => formatCount(info.getValue()), meta: { className: NUMERIC } }),
  col.accessor('unitPrice', {
    header: 'Unit price',
    cell: (info) => formatMoney(info.getValue(), info.row.original.currency),
    meta: { className: `${NUMERIC} whitespace-nowrap` },
  }),
  col.accessor('amount', {
    header: 'Amount',
    cell: (info) => formatMoney(info.getValue(), info.row.original.currency),
    meta: { className: `${NUMERIC} whitespace-nowrap font-medium` },
  }),
  col.accessor('currency', { header: 'Currency', meta: { className: 'text-slate-500' } }),
  col.accessor('businessUnit', { header: 'Business unit' }),
]);

const emptyRows: InvoiceLineRow[] = [];
const SKELETON_ROWS = 10;

type Props = {
  rows: InvoiceLineRow[] | undefined;
  query: SpendQuery;
  onSort: (sort: SortColumn, dir: 'asc' | 'desc') => void;
  /** First load: show grey placeholder rows. */
  loading: boolean;
  /** A newer page is on its way: dim the rows on screen. */
  updating: boolean;
};

export function SpendTable({ rows, query, onSort, loading, updating }: Props) {
  const sorting: SortingState = [{ id: query.sort, desc: query.dir === 'desc' }];

  const table = useTable({
    features,
    columns,
    data: rows ?? emptyRows,
    getRowId: (row) => String(row.id),
    // The server sorts; the table only tracks which header is active and what comes next.
    manualSorting: true,
    enableMultiSort: false,
    enableSortingRemoval: false,
    sortDescFirst: false,
    state: { sorting },
    onSortingChange: (updater: Updater<SortingState>) => {
      const [next] = typeof updater === 'function' ? updater(sorting) : updater;
      if (next) onSort(next.id as SortColumn, next.desc ? 'desc' : 'asc');
    },
  });

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table aria-busy={loading} className="min-w-full text-sm">
        <caption className="sr-only">Invoice lines</caption>
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                const numeric = (header.column.columnDef.meta as { className?: string } | undefined)?.className?.includes('text-right');
                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                    className={`border-b border-slate-200 px-3 py-2 font-medium ${numeric ? 'text-right' : 'text-left'}`}
                  >
                    <button
                      type="button"
                      onClick={header.column.getToggleSortingHandler()}
                      className={`inline-flex items-center gap-1 uppercase hover:text-slate-900 ${sorted ? 'text-slate-900' : ''}`}
                    >
                      <table.FlexRender header={header} />
                      <span aria-hidden="true" className={`text-[10px] ${sorted ? '' : 'invisible'}`}>
                        {sorted === 'desc' ? '▼' : '▲'}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody className={`divide-y divide-slate-100 transition-opacity ${updating ? 'opacity-50' : ''}`}>
          {loading
            ? Array.from({ length: SKELETON_ROWS }, (_, i) => (
                <tr key={i} aria-hidden="true">
                  {columns.map((_, j) => (
                    <td key={j} className="px-3 py-2.5">
                      <div className="h-3.5 animate-pulse rounded bg-slate-200" />
                    </td>
                  ))}
                </tr>
              ))
            : table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50">
                  {row.getAllCells().map((cell) => (
                    <td
                      key={cell.id}
                      className={`px-3 py-2 ${(cell.column.columnDef.meta as { className?: string } | undefined)?.className ?? ''}`}
                    >
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}
