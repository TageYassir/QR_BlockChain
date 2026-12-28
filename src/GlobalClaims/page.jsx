import React, { useEffect, useState } from 'react';
import { privateFetch } from '../auth';

export default function GlobalClaimsPage({ onNavigate }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function loadLedger() {
      try {
        const response = await privateFetch('/api/ledger');
        const body = await response.json();

        if (!response.ok) {
          throw new Error(body.error || 'Could not load authorized ledger');
        }

        if (!cancelled) setRows(body.ledger || []);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load ledger');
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
      <h2 className="mb-2 text-2xl font-bold">Authorized Claims Ledger</h2>
      <p className="mb-4 text-sm text-gray-500">
        Private records are visible to the acceptor wallet and approved company wallets.
      </p>

      <button
        type="button"
        onClick={() => onNavigate?.('evidence-upload')}
        className="mb-4 rounded-lg bg-indigo-600 px-4 py-2 text-white"
      >
        Add Evidence
      </button>

      {loading && <p>Loading ledger...</p>}
      {error && <p className="text-red-600">{error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="bg-gray-100 text-sm uppercase">
              <th className="p-3">Type</th>
              <th className="p-3">Record ID</th>
              <th className="p-3">Related Claim</th>
              <th className="p-3">Blockchain transaction</th>
              <th className="p-3">Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.type}-${row.id}`} className="border-t">
                <td className="p-3">{row.type === 'claim' ? 'Claim' : 'Evidence'}</td>
                <td className="break-all p-3 font-mono">{row.id}</td>
                <td className="break-all p-3 font-mono">{row.caseId}</td>
                <td className="break-all p-3 font-mono">
                  {row.txHash || 'Not submitted on-chain'}
                </td>
                <td className="p-3">
                  {row.timestamp ? new Date(row.timestamp).toLocaleString() : ''}
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={5} className="p-3 text-gray-500">
                  No authorized records.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

