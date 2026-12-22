import { ApiError } from '@spend-lens/shared';

/** Fetches JSON and parses it; a refusal (4xx/5xx) throws with the API's message when it sent one. */
export async function request<T>(url: string, parse: (body: unknown) => T, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = ApiError.safeParse(body);
    throw new Error(error.success ? error.data.message : `HTTP ${res.status}`);
  }
  return parse(body);
}

export const post = (body?: object): RequestInit =>
  body === undefined
    ? { method: 'POST' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
