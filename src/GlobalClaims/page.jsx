import React, { useEffect, useState } from 'react';

const API_BASE =
  import.meta.env.VITE_API_BASE || 'http://127.0.0.1:4000';

export default function GlobalClaimsPage({ onNavigate, userAddress }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadLedger() {
      try {
        const response = await fetch(`${API_BASE}/api/ledger`);
        const body = await response.json();

        if (!response.ok || !body.ok) {
          throw new Error(body.error || 'Could not load the global ledger');
        }

        if (!cancelled) {
          setRows(body.ledger || []);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load the global ledger');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadLedger();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto mt-4 w-full max-w-5xl rounded-2xl bg-white p-6 shadow-lg sm:p-8">
      <h2 className="mb-2 text-2xl font-bold text-gray-800">Global Claims Ledger</h2>
      <p className="mb-4 text-sm text-gray-500">
        Public record references only. Claim details and evidence files require authorization.
      </p>

      {userAddress && (
        <button
          type="button"
          onClick={() => onNavigate?.('evidence-upload')}
          className="mb-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Add Evidence
        </button>
      )}

      {loading && <p className="mb-4 text-sm text-gray-500">Loading ledger...</p>}
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-gray-100 text-sm uppercase tracking-wider text-gray-700">
              <th className="border-b p-3">Type</th>
              <th className="border-b p-3">Record ID</th>
              <th className="border-b p-3">Blockchain Transaction</th>
              <th className="border-b p-3">Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={4} className="p-4 text-sm text-gray-500">
                  No ledger records found.
                </td>
              </tr>
            )}

            {rows.map((row) => (
              <tr
                key={`${row.type}-${row.id}`}
                className="border-b last:border-0 hover:bg-gray-50"
              >
                <td className="p-3">
                  {row.type === 'claim' ? 'Claim' : 'Evidence'}
                </td>
                <td className="break-all p-3 font-mono text-sm">{row.id}</td>
                <td className="break-all p-3 font-mono text-sm">
                  {row.txHash || 'Not submitted on-chain'}
                </td>
                <td className="p-3 text-sm text-gray-600">
                  {row.timestamp
                    ? new Date(row.timestamp).toLocaleString()
                    : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}