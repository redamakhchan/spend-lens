import { useEffect, useState } from 'react';
import { HealthResponse } from '@spend-lens/shared';
import { ImportForm } from './ImportForm';

type ApiStatus = 'checking' | 'ok' | 'down';

export function App() {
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
    <main>
      <h1>Spend Lens</h1>
      <p role="status">API: {status}</p>
      <ImportForm />
    </main>
  );
}
