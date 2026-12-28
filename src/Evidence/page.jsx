import React, { useEffect, useState } from 'react';
import { privateFetch } from '../auth';
import PrivatePhotoGallery from '../components/PrivatePhotoGallery';

export default function EvidencePage({ claimId: initialClaimId }) {
  const [evidence, setEvidence] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function extractCaseId(input) {
    const value = String(input || '').trim();
    if (!value) return '';

    try {
      const url = new URL(value, window.location.origin);
      const fromQuery = url.searchParams.get('evidence') || url.searchParams.get('caseId');
      if (fromQuery) return fromQuery;

      const fromPath = url.pathname.split('/').filter(Boolean).pop();
      if (fromPath && (/^C-/i.test(fromPath) || /^[0-9a-fA-F-]{36}$/.test(fromPath))) {
        return fromPath;
      }
    } catch {
      // Continue with raw matching when the input is not a URL.
    }

    const match = value.match(/(?:evidence=|caseId=|cases\/)?(C-[A-Za-z0-9-]+|[0-9a-fA-F-]{36})/i);
    return match ? match[1] : value;
  }

  useEffect(() => {
    if (initialClaimId) fetchEvidence(initialClaimId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialClaimId]);

  async function fetchEvidence(id) {
    const caseId = extractCaseId(id);
    if (!caseId) return;

    setLoading(true);
    setError('');
    setEvidence(null);

    try {
      const response = await privateFetch(
        `/api/claims/${encodeURIComponent(caseId)}`
      );
      if (!response.ok) {
        throw new Error(`Failed to fetch evidence: ${response.statusText}`);
      }

      const body = await response.json();
      if (!body.ok) throw new Error(body.error || 'Invalid response');

      setEvidence(body.claim || body);
    } catch (err) {
      console.error('Failed to fetch evidence:', err);
      setError(err.message || 'Failed to fetch evidence');
    } finally {
      setLoading(false);
    }
  }

  async function downloadQrImage() {
    if (!evidence) return;

    const src =
      evidence.qr ||
      (evidence.qrData
        ? `https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(evidence.qrData)}`
        : null);

    if (!src) return;

    try {
      const response = await fetch(src);
      if (!response.ok) throw new Error('QR image could not be downloaded');

      const blob = await response.blob();
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = `claim-qr-${evidence.caseId || Date.now()}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(href);
    } catch (err) {
      console.error('QR download failed:', err);
      setError('Failed to download QR image');
    }
  }

  const qrSrc =
    evidence?.qr ||
    (evidence?.qrData
      ? `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(evidence.qrData)}`
      : '');

  return (
    <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-lg md:p-8">
      <h2 className="mb-6 text-2xl font-bold text-gray-800">Evidence Viewer</h2>

      <div className="space-y-4">
        {loading && <div className="text-sm text-gray-500">Loading evidence...</div>}
        {error && <div className="text-sm text-red-600">{error}</div>}

        {evidence && (
          <div className="rounded-lg border border-gray-200 p-4">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
              <div className="min-w-0">
                <div className="break-all font-mono text-sm text-gray-600">
                  Case ID: {evidence.caseId}
                </div>
                <div className="mt-2 font-semibold">
                  Policy ID:{' '}
                  <span className="font-mono text-sm">{evidence.policyId || 'N/A'}</span>
                </div>
                <div className="mt-2 font-semibold">
                  Reporter:{' '}
                  <span className="font-mono text-sm">{evidence.reporter || 'N/A'}</span>
                </div>
                <div className="mt-2 font-semibold">
                  Acceptor Wallet:{' '}
                  <span className="break-all font-mono text-sm">
                    {evidence.acceptorAddress || 'N/A'}
                  </span>
                </div>
                <div className="mt-2">Category: {evidence.category || 'N/A'}</div>
                <div className="mt-2">
                  Status:{' '}
                  <span className="font-semibold capitalize">{evidence.status || 'pending'}</span>
                </div>
                {evidence.comment && (
                  <div className="mt-2 text-sm text-gray-700">{evidence.comment}</div>
                )}
                {evidence.evidenceHash && (
                  <div className="mt-2 break-all font-mono text-xs text-gray-500">
                    Evidence Hash: {evidence.evidenceHash}
                  </div>
                )}
                {evidence.qrData && (
                  <div className="mt-2 break-all text-xs text-gray-500">
                    QR Data: {evidence.qrData}
                  </div>
                )}
              </div>

              {qrSrc && (
                <div className="shrink-0 text-center">
                  <img
                    src={qrSrc}
                    alt="Claim QR code"
                    className="mx-auto h-40 w-40 rounded-lg border border-gray-300 bg-white p-2 object-contain shadow-sm"
                  />
                  <button
                    type="button"
                    onClick={downloadQrImage}
                    className="mt-3 rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white hover:bg-indigo-700"
                  >
                    Download QR Image
                  </button>
                </div>
              )}
            </div>

            <PrivatePhotoGallery photos={evidence.photos} title="Claim Photos" />

            {Array.isArray(evidence.evidences) && evidence.evidences.length > 0 && (
              <div className="mt-4 border-t pt-4">
                <div className="mb-2 text-sm font-semibold text-gray-700">
                  Linked Evidence Records
                </div>
                <ul className="space-y-3 text-sm text-gray-700">
                  {evidence.evidences.map((item, index) => (
                    <li
                      key={`${item.evidenceId || 'evidence'}-${index}`}
                      className="rounded-lg bg-gray-50 p-3"
                    >
                      <div className="break-all">
                        ID: {item.evidenceId || `E-${index + 1}`}
                      </div>
                      <div>
                        Status: <span className="capitalize">{item.status || 'accepted'}</span>
                      </div>
                      {item.linkedEvidenceId && (
                        <div className="break-all">
                          Linked To: <span className="font-mono">{item.linkedEvidenceId}</span>
                        </div>
                      )}
                      {item.comment && (
                        <div className="mt-1 text-gray-600">Comment: {item.comment}</div>
                      )}
                      {item.createdAt && (
                        <div className="mt-1 text-gray-500">
                          Submitted: {new Date(item.createdAt).toLocaleString()}
                        </div>
                      )}
                      <PrivatePhotoGallery photos={item.photos} title="Evidence Photos" />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
