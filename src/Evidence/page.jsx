import React, { useEffect, useState } from 'react';
import { privateFetch } from '../auth';
import ChainStatus from '../components/ChainStatus';

function PrivatePhotoGallery({ photos, title }) {
  const [images, setImages] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const objectUrls = [];

    async function loadImages() {
      setError('');
      setImages([]);

      try {
        const results = await Promise.all(
          (Array.isArray(photos) ? photos : []).map(async (photo) => {
            const imagePath = typeof photo === 'string' ? photo : photo?.url;
            if (!imagePath) return null;

            const response = await privateFetch(imagePath);
            if (!response.ok) {
              throw new Error(
                response.status === 403
                  ? 'You are not authorized to view one or more images.'
                  : 'Could not load an evidence image.'
              );
            }

            const objectUrl = URL.createObjectURL(await response.blob());
            objectUrls.push(objectUrl);

            return {
              key: photo?.id || imagePath,
              url: objectUrl,
            };
          })
        );

        if (!cancelled) setImages(results.filter(Boolean));
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load images');
      }
    }

    loadImages();

    return () => {
      cancelled = true;
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [photos]);

  if (error) return <p className="mt-3 text-sm text-red-600">{error}</p>;
  if (!images.length) return null;

  return (
    <section className="mt-4">
      <h3 className="mb-2 text-sm font-semibold text-gray-700">{title}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {images.map((image, index) => (
          <img
            key={`${image.key}-${index}`}
            src={image.url}
            alt={`${title} ${index + 1}`}
            className="h-48 w-full rounded-lg border object-cover"
          />
        ))}
      </div>
    </section>
  );
}

export default function EvidencePage({ claimId: initialClaimId }) {
  const [claim, setClaim] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function fetchClaim(id) {
      if (!id) {
        setClaim(null);
        return;
      }

      setLoading(true);
      setError('');
      setClaim(null);

      try {
        const response = await privateFetch(
          `/api/claims/${encodeURIComponent(id)}`
        );
        const body = await response.json();

        if (!response.ok || !body.ok) {
          throw new Error(body.error || `Request failed (${response.status})`);
        }

        if (!cancelled) setClaim(body.claim || body);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Could not load claim');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchClaim(initialClaimId);

    return () => {
      cancelled = true;
    };
  }, [initialClaimId]);

  async function downloadQrImage() {
    if (!claim?.qr) return;

    try {
      const response = await fetch(claim.qr);
      if (!response.ok) throw new Error('QR download failed');

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `claim-qr-${claim.caseId || 'record'}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setError(err.message || 'Could not download QR image');
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl rounded-2xl bg-white p-6 shadow-lg md:p-8">
      <h2 className="mb-6 text-2xl font-bold text-gray-800">Evidence Viewer</h2>
      <div className="mb-5 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        Claim details, comments, locations, and photos are private. Access is
        limited to the assigned acceptor wallet and approved company wallets.
        The public ledger shows record references only.
      </div>

      {loading && <p className="text-sm text-gray-500">Loading claim...</p>}
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      {claim && (
        <article className="rounded-lg border border-gray-200 p-4">
          <div className="flex flex-col justify-between gap-5 sm:flex-row">
            <div className="min-w-0 space-y-2 text-sm">
              <p className="break-all font-mono">Claim ID: {claim.caseId}</p>
              <p>Policy: {claim.policyId || 'N/A'}</p>
              <p className="break-all">Reporter: {claim.reporter || 'N/A'}</p>
              <p className="break-all">Acceptor: {claim.acceptorAddress || 'N/A'}</p>
              <p>Category: {claim.category || 'N/A'}</p>
              <p>Status: {claim.status || 'pending'}</p>
              <ChainStatus txHash={claim.txHash} chainStatus={claim.chainStatus} />
              {claim.comment && <p className="whitespace-pre-wrap">{claim.comment}</p>}
              {claim.location && (
                <p>
                  Location: {claim.location.lat}, {claim.location.lng}
                </p>
              )}
              {claim.evidenceHash && (
                <p className="break-all font-mono text-xs">
                  Integrity hash: {claim.evidenceHash}
                </p>
              )}
            </div>

            {claim.qr && (
              <div className="shrink-0 text-center">
                <img
                  src={claim.qr}
                  alt="Claim QR code"
                  className="mx-auto h-40 w-40 border bg-white p-2 object-contain"
                />
                <button
                  type="button"
                  onClick={downloadQrImage}
                  className="mt-2 rounded bg-indigo-600 px-3 py-2 text-sm text-white"
                >
                  Download QR
                </button>
              </div>
            )}
          </div>

          <PrivatePhotoGallery photos={claim.photos} title="Claim Photos" />

          {Array.isArray(claim.evidences) && claim.evidences.length > 0 && (
            <section className="mt-6 border-t pt-4">
              <h3 className="mb-3 font-semibold">Evidence Records</h3>
              <ul className="space-y-4">
                {claim.evidences.map((item, index) => (
                  <li
                    key={item.evidenceId || index}
                    className="rounded-lg bg-gray-50 p-3"
                  >
                    <p className="break-all font-mono text-sm">
                      Evidence ID: {item.evidenceId || 'N/A'}
                    </p>
                    <p className="mt-1 text-sm">
                      Status: {item.status || 'accepted'}
                    </p>
                    <ChainStatus txHash={item.txHash} chainStatus={item.chainStatus} />
                    {item.comment && (
                      <p className="mt-1 whitespace-pre-wrap text-sm">
                        {item.comment}
                      </p>
                    )}
                    {item.createdAt && (
                      <p className="mt-1 text-xs text-gray-500">
                        Submitted: {new Date(item.createdAt).toLocaleString()}
                      </p>
                    )}
                    <PrivatePhotoGallery
                      photos={item.photos}
                      title="Evidence Photos"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </article>
      )}
    </div>
  );
}