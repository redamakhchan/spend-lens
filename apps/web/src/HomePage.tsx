import { useEffect, useState } from 'react';
import { HealthResponse } from '@spend-lens/shared';
import { ImportForm } from './ImportForm';

type ApiStatus = 'checking' | 'ok' | 'down';

export function HomePage() {
  const [status, setStatus] = useState<ApiStatus>('checking');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((body: unknown) => setStatus(HealthResponse.safeParse(body).success ? 'ok' : 'down'))
      .catch(() => {
        if (!controller.signal.aborted) setStatus('down');
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Spend Lens</h1>
        <p role="status" className="mt-1 text-sm text-slate-500">
          API: {status}
        </p>
      </div>
      <ImportForm />
    </main>
  );
}
