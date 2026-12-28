import React, { useState } from 'react';
import ImageUploader from '../components/ImageUploader';
import { privateFetch } from '../auth';
import { getContract } from '../eth/contract';
import { ethers } from 'ethers';

export default function EvidenceUploadPage({
  onNavigate,
  userAddress,
  claimId,
}) {
  const [targetClaimId, setTargetClaimId] = useState(claimId || '');
  const [linkedEvidenceId, setLinkedEvidenceId] = useState('');
  const [comment, setComment] = useState('');
  const [photos, setPhotos] = useState([]);
  const [location, setLocation] = useState(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  function captureLocation() {
    setError('');

    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        setStatus('Location captured.');
      },
      (geoError) => {
        setError(geoError.message || 'Could not capture location.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setStatus('');

    if (!userAddress) {
      setError('Sign in with your wallet before adding evidence.');
      return;
    }

    if (!targetClaimId.trim()) {
      setError('Claim ID is required.');
      return;
    }

    if (!photos.length && !comment.trim()) {
      setError('Add a comment or upload at least one photo.');
      return;
    }

    setLoading(true);

    try {
      const formData = new FormData();
      formData.append('comment', comment.trim());

      if (linkedEvidenceId.trim()) {
        formData.append('linkedEvidenceId', linkedEvidenceId.trim());
      }

      if (location) {
        formData.append('lat', String(location.lat));
        formData.append('lng', String(location.lng));
      }

      photos.forEach((photo, index) => {
        if (!photo.file) return;

        formData.append(
          'photos',
          photo.file,
          photo.file.name || `evidence-${index}.jpg`
        );
        formData.append(
          `meta[${index}]`,
          JSON.stringify({
            type: photo.type || 'unknown',
            uploadedAt: new Date().toISOString(),
          })
        );
      });

      setStatus('Uploading evidence...');

      const response = await privateFetch(
        `/api/claims/${encodeURIComponent(targetClaimId.trim())}/evidence`,
        {
          method: 'POST',
          body: formData,
        }
      );

      const body = await response.json().catch(() => ({}));

      if (response.status === 401) {
        throw new Error('Your session expired. Please sign in with MetaMask again.');
      }

      if (response.status === 403) {
        throw new Error(
          'This claim can only be updated by its assigned acceptor wallet or an authorized company wallet.'
        );
      }

      if (!response.ok) {
        throw new Error(body.error || 'We could not save the evidence. Please try again.');
      }

      setStatus(`Evidence saved: ${body.evidenceId}`);
      setPhotos([]);
      setComment('');
      setLinkedEvidenceId('');

      try {
        const claimResponse = await privateFetch(
          `/api/claims/${encodeURIComponent(body.claimId)}`
        );
        const claimBody = await claimResponse.json();

        if (claimResponse.ok && claimBody.ok) {
          const acceptor = String(
            claimBody.claim?.acceptorAddress || ''
          ).toLowerCase();

          if (acceptor && acceptor === String(userAddress).toLowerCase()) {
            const contract = await getContract({ wantWrite: true });
            const evidenceHash = ethers.id(body.evidenceId);
            const tx = await contract.addEvidence(
              body.claimId,
              body.evidenceId,
              evidenceHash,
              '',
              linkedEvidenceId.trim()
            );
            const receipt = await tx.wait();

            await privateFetch(
              `/api/evidences/${encodeURIComponent(body.evidenceId)}/tx`,
              {
                method: 'POST',
                body: JSON.stringify({ txHash: receipt.hash }),
              }
            );

            setStatus('Evidence saved and transaction recorded.');
          }
        }
      } catch (chainError) {
        console.error('On-chain publishing failed:', chainError);
        setStatus(
          `Evidence saved in the database. Blockchain publishing failed: ${
            chainError.message || 'unknown error'
          }`
        );
      }

      onNavigate?.('evidence', { claimId: body.claimId });
    } catch (submitError) {
      console.error('Evidence upload failed:', submitError);
      setError(submitError.message || 'Could not upload evidence.');
      setStatus('');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl rounded-2xl bg-white p-6 shadow-lg md:p-8">
      <h2 className="mb-2 text-2xl font-bold text-gray-800">Add Evidence</h2>
      <p className="mb-6 text-sm text-gray-500">
        Evidence is private and available only to authorized wallets.
      </p>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="mb-2 block text-sm font-semibold">
            Verified Wallet
          </label>
          <input
            value={userAddress || ''}
            readOnly
            className="w-full rounded-lg border bg-gray-50 px-4 py-2"
          />
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold">Claim ID</label>
          <input
            value={targetClaimId}
            onChange={(event) => setTargetClaimId(event.target.value)}
            required
            className="w-full rounded-lg border px-4 py-2"
            placeholder="Enter claim ID"
          />
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold">
            Previous Evidence ID (optional)
          </label>
          <input
            value={linkedEvidenceId}
            onChange={(event) => setLinkedEvidenceId(event.target.value)}
            className="w-full rounded-lg border px-4 py-2"
            placeholder="Link this evidence to an earlier record"
          />
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold">Photos</label>
          <ImageUploader value={photos} onChange={setPhotos} />
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold">
            Comment or decision
          </label>
          <textarea
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            rows={4}
            className="w-full resize-y rounded-lg border px-4 py-2"
            placeholder="Enter a comment"
          />
        </div>

        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
          <p className="mb-3 text-sm">
            {location
              ? `Captured location: ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
              : 'Location is optional.'}
          </p>
          <button
            type="button"
            onClick={captureLocation}
            className="rounded bg-blue-600 px-3 py-2 text-sm text-white"
          >
            Capture GPS
          </button>
        </div>

        {status && (
          <p className="rounded bg-blue-50 p-3 text-sm text-blue-800">{status}</p>
        )}
        {error && (
          <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-indigo-600 px-5 py-3 font-semibold text-white disabled:opacity-50"
        >
          {loading ? 'Saving...' : 'Save Evidence'}
        </button>
      </form>
    </div>
  );
}