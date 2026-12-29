import React, { useEffect, useState } from 'react';
import { privateFetch } from '../auth';

export default function AuditPage() {
  const [events, setEvents] = useState([]);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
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

  async function downloadCsv() {
    setError('');
    setDownloading(true);

    try {
      const response = await privateFetch('/api/audit.csv');
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Could not download audit log');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'audit-log.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(downloadError.message || 'Could not download audit log');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-5xl rounded-2xl bg-white p-6 shadow-lg">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Access Audit Log</h2>
          <p className="text-sm text-gray-600">
            Restricted to wallets listed in the backend AUDIT_WALLETS setting.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadCsv}
          disabled={downloading}
          className="rounded bg-indigo-600 px-4 py-2 text-white disabled:opacity-50"
        >
          {downloading ? 'Preparing...' : 'Download CSV'}
        </button>
      </div>

      {loading && <p>Loading audit events...</p>}
      {error && <p className="mb-4 text-red-700">{error}</p>}

      {!loading && !error && events.length === 0 && (
        <p className="text-gray-500">No audit events on this page.</p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="bg-gray-100">
              <th className="p-3">Wallet</th>
              <th className="p-3">Action</th>
              <th className="p-3">Claim ID</th>
              <th className="p-3">Evidence ID</th>
              <th className="p-3">Time</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event, index) => (
              <tr key={`${event.timestamp}-${index}`} className="border-t">
                <td className="break-all p-3 font-mono">{event.wallet}</td>
                <td className="p-3">{event.action}</td>
                <td className="break-all p-3 font-mono">{event.claimId || '—'}</td>
                <td className="break-all p-3 font-mono">{event.evidenceId || '—'}</td>
                <td className="p-3">
                  {event.timestamp
                    ? new Date(event.timestamp).toLocaleString()
                    : '—'}
                </td>
              </tr>
            ))}
            {!loading && events.length === 0 && (
              <tr>
                <td colSpan={5} className="p-3 text-gray-500">
                  No audit events found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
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
