import React, { useEffect, useState } from 'react';
import { privateFetch } from '../auth';

export default function AuditPage() {
  const [events, setEvents] = useState([]);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadEvents() {
      setLoading(true);
      setError('');
      try {
        const response = await privateFetch(
          `/api/audit?page=${page}&limit=${limit}`
        );
        const body = await response.json();
        if (!response.ok || !body.ok) {
          throw new Error(body.error || 'Could not load audit events');
        }
        if (!cancelled) setEvents(body.events || []);
      } catch (loadError) {
        if (!cancelled) setError(loadError.message || 'Could not load audit events');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadEvents();
    return () => {
      cancelled = true;
    };
  }, [page, limit]);

  return (
    <main className="mx-auto w-full max-w-5xl rounded-2xl bg-white p-6 shadow-lg">
      <h2 className="mb-2 text-2xl font-bold">Security Audit Log</h2>
      <p className="mb-5 text-sm text-gray-600">
        Company wallets only. Events omit claim comments, image URLs, and GPS data.
      </p>

      {loading && <p>Loading audit events...</p>}
      {error && <p className="mb-4 text-red-700">{error}</p>}

      {!loading && !error && events.length === 0 && (
        <p className="text-gray-500">No audit events on this page.</p>
      )}

      <div className="space-y-2">
        {events.map((event, index) => (
          <article
            key={`${event._id || event.event}-${event.occurredAt || index}`}
            className="rounded border p-3"
          >
            <div className="flex flex-wrap justify-between gap-2">
              <strong>{event.event}</strong>
              <time className="text-sm text-gray-500">
                {event.occurredAt
                  ? new Date(event.occurredAt).toLocaleString()
                  : 'Timestamp unavailable'}
              </time>
            </div>
            <p className="mt-1 break-all font-mono text-sm">
              Claim: {event.caseId || 'N/A'}
            </p>
            <p className="break-all font-mono text-xs text-gray-600">
              Wallet: {event.wallet || 'N/A'}
            </p>
            {event.detail && Object.keys(event.detail).length > 0 && (
              <p className="mt-1 break-all text-xs text-gray-600">
                {JSON.stringify(event.detail)}
              </p>
            )}
          </article>
        ))}
      </div>

      <div className="mt-5 flex justify-between">
        <button
          type="button"
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          disabled={page === 1 || loading}
          className="rounded border px-3 py-2 disabled:opacity-50"
        >
          Previous
        </button>
        <span className="self-center text-sm text-gray-600">Page {page}</span>
        <button
          type="button"
          onClick={() => setPage((current) => current + 1)}
          disabled={loading || events.length < limit}
          className="rounded border px-3 py-2 disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </main>
  );
}
