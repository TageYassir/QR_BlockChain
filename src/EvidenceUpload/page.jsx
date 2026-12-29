import React, { useRef, useState } from 'react';
import ImageUploader from '../components/ImageUploader';
import { privateFetch, privateUpload } from '../auth';
import { getContract } from '../eth/contract';
import { ethers } from 'ethers';
import QrImagePicker from '../components/QrImagePicker';
import ChainStatus from '../components/ChainStatus';

function qrValue(raw, key) {
  const value = String(raw || '').trim();

  try {
    const url = new URL(value, window.location.origin);
    const fromQuery = url.searchParams.get(key);
    if (fromQuery) return fromQuery;
    if (url.searchParams.has('evidence') || url.searchParams.has('claim')) return '';
  } catch {
    // Support QR codes containing a raw ID or query text.
  }

  const match = value.match(new RegExp(`(?:[?&]|^)${key}=([^&]+)`));
  if (match) return decodeURIComponent(match[1]);
  if (/(?:[?&]|^)(?:evidence|claim)=/.test(value)) return '';
  return value;
}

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
  const [qrStatus, setQrStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [chainInfo, setChainInfo] = useState(null);
  const preparedUploadRef = useRef(null);
  const requestIdRef = useRef('');

  async function submitEvidence(formData, submittedClaimId) {
    const stableId = requestIdRef.current || window.crypto.randomUUID();
    requestIdRef.current = stableId;
    setUploadPercent(0);

    const result = await privateUpload(
      `/api/claims/${encodeURIComponent(submittedClaimId)}/evidence`,
      formData,
      stableId,
      setUploadPercent
    );

    if (!result.ok) {
      if (result.status === 401) {
        throw new Error('Your session expired. Please sign in with MetaMask again.');
      }
      if (result.status === 403) {
        throw new Error(
          'This claim can only be updated by its assigned acceptor wallet or an authorized company wallet.'
        );
      }
      const uploadError = new Error(
        result.body.error || `Upload failed (${result.status})`
      );
      uploadError.status = result.status;
      uploadError.retryable = result.status === 409 || result.status >= 500;
      throw uploadError;
    }

    preparedUploadRef.current = null;
    requestIdRef.current = '';
    setUploadPercent(0);
    return result.body;
  }

  async function retryEvidenceUpload() {
    if (!preparedUploadRef.current || loading) return;
    let result = await submitPreparedEvidence(
      preparedUploadRef.current.formData,
      preparedUploadRef.current.claimId,
      preparedUploadRef.current.linkedEvidenceId
    );

    for (let attempt = 0; result === 'processing' && attempt < 5; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (!preparedUploadRef.current) return;
      result = await submitPreparedEvidence(
        preparedUploadRef.current.formData,
        preparedUploadRef.current.claimId,
        preparedUploadRef.current.linkedEvidenceId
      );
    }
  }

  async function submitPreparedEvidence(formData, submittedClaimId, submittedLinkedEvidenceId) {
    setLoading(true);
    setError('');
    setStatus('Uploading evidence...');

    try {
      const body = await submitEvidence(formData, submittedClaimId);
      setStatus(`Evidence saved: ${body.evidenceId}`);
      setChainInfo({ txHash: '', chainStatus: 'database_only' });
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
            let contract = await getContract({ wantWrite: true });
            let onChainClaim = await contract.getClaimByCaseId(body.claimId);

            if (!onChainClaim.exists) {
              setStatus('Publishing the saved claim before its evidence...');

              const publishResponse = await privateFetch(
                `/api/claims/${encodeURIComponent(body.claimId)}/publish`,
                { method: 'POST' }
              );

              const publishBody = await publishResponse.json();

              if (!publishResponse.ok || !publishBody.ok) {
                if (!publishBody.alreadyOnChain) {
                  throw new Error(
                    publishBody.error ||
                      'Could not publish the parent claim on-chain.'
                  );
                }
              }

              contract = await getContract({ wantWrite: true });
              onChainClaim = await contract.getClaimByCaseId(body.claimId);

              if (!onChainClaim.exists) {
                throw new Error(
                  'The parent claim is not on-chain yet. Evidence was saved in the database.'
                );
              }
            }

            const evidenceHash = ethers.id(body.evidenceId);
            const tx = await contract.addEvidence(
              body.claimId,
              body.evidenceId,
              evidenceHash,
              '',
              submittedLinkedEvidenceId
            );
            const receipt = await tx.wait();
            if (!receipt || Number(receipt.status) !== 1) {
              throw new Error('The evidence transaction did not confirm.');
            }

            const txHash = receipt.hash || receipt.transactionHash;
            if (!txHash) {
              throw new Error('The evidence confirmed, but no transaction hash was returned.');
            }
            setChainInfo({ txHash, chainStatus: 'pending' });

            const savedResponse = await privateFetch(
              `/api/evidences/${encodeURIComponent(body.evidenceId)}/tx`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ txHash }),
              }
            );
            const savedBody = await savedResponse.json();
            if (!savedResponse.ok || !savedBody.ok) {
              throw new Error(
                'Evidence is on-chain, but the app could not save its transaction hash.'
              );
            }

            setChainInfo({ txHash, chainStatus: savedBody.chainStatus });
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

      preparedUploadRef.current = null;
      onNavigate?.('evidence', { claimId: body.claimId });
      return true;
    } catch (submitError) {
      console.error('Evidence upload error:', submitError);
      setError(submitError.message || 'Could not upload evidence.');
      setStatus('');
      if (submitError.retryable || /Network error|timed out/i.test(submitError.message)) {
        preparedUploadRef.current = {
          formData,
          claimId: submittedClaimId,
          linkedEvidenceId: submittedLinkedEvidenceId,
        };
      } else {
        preparedUploadRef.current = null;
        requestIdRef.current = '';
      }
      return submitError.status === 409 ? 'processing' : false;
    } finally {
      setLoading(false);
    }
  }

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

    if (preparedUploadRef.current) {
      await submitPreparedEvidence(
        preparedUploadRef.current.formData,
        preparedUploadRef.current.claimId,
        preparedUploadRef.current.linkedEvidenceId
      );
      return;
    }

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

    const submittedClaimId = targetClaimId.trim();
    const submittedLinkedEvidenceId = linkedEvidenceId.trim();
    preparedUploadRef.current = {
      formData,
      claimId: submittedClaimId,
      linkedEvidenceId: submittedLinkedEvidenceId,
    };
    await submitPreparedEvidence(formData, submittedClaimId, submittedLinkedEvidenceId);
  }

  return (
    <div className="mx-auto w-full max-w-3xl rounded-2xl bg-white p-6 shadow-lg md:p-8">
      <h2 className="mb-2 text-2xl font-bold text-gray-800">Add Evidence</h2>
      <p className="mb-6 text-sm text-gray-500">
        Evidence is private and available only to authorized wallets.
      </p>
      <div className="mb-5 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        Claim details, comments, locations, and photos are private. Access is
        limited to the assigned acceptor wallet and approved company wallets.
        The public ledger shows record references only.
      </div>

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
          <QrImagePicker
            label="Claim QR image"
            onDecoded={(value) => {
              const id = qrValue(value, 'claim') || qrValue(value, 'evidence');
              setTargetClaimId(id);
              setQrStatus('Claim QR decoded.');
              setError('');
            }}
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
          <QrImagePicker
            label="Previous evidence QR image (optional)"
            onDecoded={(value) => {
              const id = qrValue(value, 'evidence');
              setLinkedEvidenceId(id);

              const linkedClaim = qrValue(value, 'claim');
              if (linkedClaim && linkedClaim !== value) {
                setTargetClaimId(linkedClaim);
              }

              setQrStatus('Evidence QR decoded.');
              setError('');
            }}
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
          {chainInfo && <ChainStatus {...chainInfo} />}
        {loading && (
          <div className="space-y-1">
            <progress value={uploadPercent} max="100" className="w-full" />
            <span className="text-sm">{uploadPercent}% uploaded</span>
          </div>
        )}
        {qrStatus && <p className="text-sm text-green-700">{qrStatus}</p>}
        {error && (
          <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>
        )}
        {error && preparedUploadRef.current && (
          <button
            type="button"
            onClick={retryEvidenceUpload}
            disabled={loading}
            className="rounded border border-indigo-600 px-4 py-2 text-indigo-700 disabled:opacity-50"
          >
            Retry upload
          </button>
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