import type { ReactNode } from 'react';

export const buttonClass =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium shadow-sm hover:bg-slate-50 ' +
  'disabled:cursor-not-allowed disabled:opacity-40';

/** The main action of a section. (Not buttonClass plus colours: with two classes setting the
 * same property, Tailwind's CSS order decides, not the order in the class string.) */
export const primaryButtonClass =
  'rounded-md border border-teal-700 bg-teal-700 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800 ' +
  'disabled:cursor-not-allowed disabled:opacity-40';

/** A dashed panel for empty states. */
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <p className="font-medium text-slate-900">{title}</p>
      <div className="mt-3 text-sm text-slate-600">{children}</div>
    </div>
  );
}

/** A failed load: what went wrong and a Try again button. */
export function ErrorPanel({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-6 py-8 text-center">
      <p className="font-medium text-red-800">{title}</p>
      <p className="mt-1 text-sm text-red-700">Check that the API is running, then try again.</p>
      <button type="button" onClick={onRetry} className={`${buttonClass} mt-4`}>
        Try again
      </button>
    </div>
  );
}

/** A headline number, named for screen readers and tests by its label. */
export function Card({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{children}</p>
    </section>
  );
}
