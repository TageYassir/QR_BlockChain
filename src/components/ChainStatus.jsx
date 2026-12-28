import React from 'react';

const explorerBase = import.meta.env.VITE_BLOCK_EXPLORER_TX_URL || '';

export default function ChainStatus({ txHash, chainStatus }) {
  const status = txHash
    ? chainStatus === 'confirmed'
      ? 'confirmed'
      : 'pending'
    : 'database_only';

  const labels = {
    database_only: 'Database only',
    pending: 'Pending on-chain',
    confirmed: 'Confirmed on-chain',
  };

  return (
    <div className="space-y-1">
      <span className="rounded bg-gray-100 px-2 py-1 text-sm">
        {labels[status]}
      </span>

      {txHash && explorerBase && (
        <a
          className="block break-all text-sm text-indigo-700 underline"
          href={`${explorerBase.replace(/\/?$/, '/')}${txHash}`}
          target="_blank"
          rel="noreferrer"
        >
          View transaction
        </a>
      )}

      {txHash && !explorerBase && (
        <code className="block break-all text-xs">{txHash}</code>
      )}
    </div>
  );
}
