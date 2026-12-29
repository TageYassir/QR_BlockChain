import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import QrImagePicker from '../components/QrImagePicker';
import ChainStatus from '../components/ChainStatus';
import { auditOnce, privateFetch } from '../auth';

function idsFromQr(raw) {
  const value = String(raw || '').trim();

  try {
    const url = new URL(value, window.location.origin);
    const claimParam = url.searchParams.get('claim');
    const evidenceParam = url.searchParams.get('evidence');

    if (claimParam) {
      return { claimId: claimParam, evidenceId: evidenceParam || '' };
    }

    // Older claim QR codes use the "evidence" query key for the claim ID.
    return { claimId: evidenceParam || value, evidenceId: '' };
  } catch {
    return { claimId: value, evidenceId: '' };
  }
}

function fileName(photo, index) {
  const name = String(photo?.filename || `evidence-${index + 1}`);
  return name.replace(/[^\w.-]/g, '_');
}

export default function EvidenceViewerPage({
  claimId: initialClaimId = '',
  evidenceId: initialEvidenceId = '',
}) {
  const [claimId, setClaimId] = useState(String(initialClaimId || ''));
  const [claim, setClaim] = useState(null);
  const [selectedEvidence, setSelectedEvidence] = useState(null);
  const [openingEvidence, setOpeningEvidence] = useState(false);
  const [claimIntegrity, setClaimIntegrity] = useState(null);
  const [evidenceIntegrity, setEvidenceIntegrity] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadRecord(id = claimId, targetEvidenceId = '') {
    const value = String(id || '').trim();
    if (!value) {
      setError('Enter a claim ID or evidence ID, or scan a QR image.');
      return;
    }

    setLoading(true);
    setError('');
    setNotice('');
    setClaim(null);
    setSelectedEvidence(null);
    setClaimIntegrity(null);
    setEvidenceIntegrity(null);

    try {
      let loadedClaim;
      let loadedEvidence = null;

      if (targetEvidenceId) {
        const [claimResponse, evidenceResponse] = await Promise.all([
          privateFetch(`/api/claims/${encodeURIComponent(value)}`),
          privateFetch(`/api/evidences/${encodeURIComponent(targetEvidenceId)}`),
        ]);
        const [claimBody, evidenceBody] = await Promise.all([
          claimResponse.json(),
          evidenceResponse.json(),
        ]);

        if (!claimResponse.ok || !claimBody.ok) {
          throw new Error(claimBody.error || 'Could not load claim.');
        }
        if (!evidenceResponse.ok || !evidenceBody.ok) {
          throw new Error(evidenceBody.error || 'Could not load evidence.');
        }

        loadedClaim = claimBody.claim || claimBody;
        loadedEvidence = evidenceBody.evidence;
        if (loadedEvidence.claimId !== loadedClaim.caseId) {
          throw new Error('The evidence QR does not match the claim.');
        }
      } else {
        const claimResponse = await privateFetch(
          `/api/claims/${encodeURIComponent(value)}`
        );
        const claimBody = await claimResponse.json();

        if (claimResponse.ok && claimBody.ok) {
          loadedClaim = claimBody.claim || claimBody;
        } else {
          const evidenceResponse = await privateFetch(
            `/api/evidences/${encodeURIComponent(value)}`
          );
          const evidenceBody = await evidenceResponse.json();

          if (!evidenceResponse.ok || !evidenceBody.ok) {
            throw new Error(
              evidenceBody.error || claimBody.error || 'Could not load record.'
            );
          }

          loadedEvidence = evidenceBody.evidence;
          const parentResponse = await privateFetch(
            `/api/claims/${encodeURIComponent(loadedEvidence.claimId)}`
          );
          const parentBody = await parentResponse.json();
          if (!parentResponse.ok || !parentBody.ok) {
            throw new Error(parentBody.error || 'Could not load parent claim.');
          }
          loadedClaim = parentBody.claim || parentBody;
        }
      }

      setClaim(loadedClaim);
      setSelectedEvidence(loadedEvidence);
      setClaimId(value);
    } catch (loadError) {
      setError(loadError.message || 'Could not load record.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialClaimId) loadRecord(initialClaimId, initialEvidenceId);
  }, [initialClaimId, initialEvidenceId]);

  async function checkClaimIntegrity() {
    if (!claim?.caseId) return;

    setError('');
    setClaimIntegrity(null);

    try {
      const response = await privateFetch(
        `/api/claims/${encodeURIComponent(claim.caseId)}/integrity`
      );
      const body = await response.json();

      if (!response.ok || !body.ok) {
        throw new Error(body.error || 'Claim integrity check failed.');
      }

      setClaimIntegrity(body.results || []);
    } catch (checkError) {
      setError(checkError.message || 'Could not check claim integrity.');
    }
  }

  async function checkEvidenceIntegrity(evidenceId) {
    if (!claim?.caseId || !evidenceId) return;

    setError('');
    setEvidenceIntegrity(null);

    try {
      const response = await privateFetch(
        `/api/claims/${encodeURIComponent(claim.caseId)}/integrity?evidenceId=${encodeURIComponent(evidenceId)}`
      );
      const body = await response.json();

      if (!response.ok || !body.ok) {
        throw new Error(body.error || 'Evidence integrity check failed.');
      }

      setEvidenceIntegrity({ evidenceId, results: body.results || [] });
    } catch (checkError) {
      setError(checkError.message || 'Could not check evidence integrity.');
    }
  }

  async function openEvidence(evidenceId) {
    setError('');
    setSelectedEvidence(null);
    setEvidenceIntegrity(null);
    setOpeningEvidence(true);

    try {
      const response = await privateFetch(
        `/api/evidences/${encodeURIComponent(evidenceId)}?view=1`
      );
      const body = await response.json();

      if (!response.ok || !body.ok) {
        throw new Error(body.error || 'Could not open evidence.');
      }

      setSelectedEvidence(body.evidence);
    } catch (openError) {
      setError(openError.message || 'Could not open evidence.');
    } finally {
      setOpeningEvidence(false);
    }
  }

  async function downloadEvidenceZip() {
    if (!claim) return;

    setDownloading(true);
    setError('');

    try {
      const zip = new JSZip();
      const manifest = {
        caseId: claim.caseId,
        policyId: claim.policyId || '',
        category: claim.category || '',
        status: claim.status || '',
        reporter: claim.reporter || '',
        acceptorAddress: claim.acceptorAddress || '',
        evidenceHash: claim.evidenceHash || '',
        txHash: claim.txHash || '',
        createdAt: claim.createdAt || null,
        images: [],
        evidences: [],
      };

      const records = [{ recordId: claim.caseId, photos: claim.photos || [] }];

      for (const reference of claim.evidences || []) {
        const evidenceResponse = await privateFetch(
          `/api/evidences/${encodeURIComponent(reference.evidenceId)}`
        );
        const evidenceBody = await evidenceResponse.json();
        if (!evidenceResponse.ok || !evidenceBody.ok) {
          throw new Error(evidenceBody.error || 'Could not load evidence for ZIP.');
        }
        const item = evidenceBody.evidence;
        records.push({
          recordId: item.evidenceId,
          comment: item.comment || '',
          txHash: item.txHash || '',
          createdAt: item.createdAt || null,
          photos: item.photos || [],
        });
      }

      for (const record of records) {
        if (record.photos.length) {
          await auditOnce(
            'image_downloaded',
            claim.caseId,
            record.recordId === claim.caseId ? '' : record.recordId
          );
        }
      }

      for (const record of records) {
        for (let index = 0; index < record.photos.length; index += 1) {
          const photo = record.photos[index];
          const response = await privateFetch(photo.url);

          if (!response.ok) {
            throw new Error(`Image download denied or failed for ${record.recordId}.`);
          }

          const blob = await response.blob();
          const name = `${record.recordId}/${fileName(photo, index)}`;
          zip.file(name, blob);
          manifest.images.push({
            recordId: record.recordId,
            file: name,
            sha256: photo.sha256 || null,
          });
        }

        if (record.recordId !== claim.caseId) {
          manifest.evidences.push({
            evidenceId: record.recordId,
            comment: record.comment,
            txHash: record.txHash,
            createdAt: record.createdAt,
          });
        }
      }

      zip.file('manifest.json', JSON.stringify(manifest, null, 2));
      const archive = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(archive);
      const link = document.createElement('a');
      link.href = url;
      link.download = `evidence-${claim.caseId}.zip`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(downloadError.message || 'Could not create evidence download.');
    } finally {
      setDownloading(false);
    }
  }

  async function downloadRecordZip(recordId, evidenceRecord = null) {
    if (!claim) return;

    setDownloading(true);
    setError('');

    try {
      let record;

      if (recordId === claim.caseId) {
        record = {
          recordId: claim.caseId,
          recordType: 'claim',
          photos: claim.photos || [],
          comment: claim.comment || '',
          txHash: claim.txHash || '',
          createdAt: claim.createdAt || null,
        };
      } else {
        let item = evidenceRecord;

        if (!item || item.evidenceId !== recordId) {
          const response = await privateFetch(
            `/api/evidences/${encodeURIComponent(recordId)}`
          );
          const body = await response.json();

          if (!response.ok || !body.ok) {
            throw new Error(body.error || 'Could not load evidence.');
          }

          item = body.evidence;
        }

        record = {
          recordId: item.evidenceId,
          recordType: 'evidence',
          photos: item.photos || [],
          comment: item.comment || '',
          txHash: item.txHash || '',
          createdAt: item.createdAt || null,
        };
      }

      await auditOnce(
        record.recordType === 'evidence'
          ? 'evidence_downloaded'
          : 'claim_downloaded',
        claim.caseId,
        record.recordType === 'evidence' ? record.recordId : ''
      );

      const zip = new JSZip();
      const manifest = {
        caseId: claim.caseId,
        recordId: record.recordId,
        recordType: record.recordType,
        comment: record.comment,
        txHash: record.txHash,
        createdAt: record.createdAt,
        images: [],
      };

      for (let index = 0; index < record.photos.length; index += 1) {
        const photo = record.photos[index];
        const response = await privateFetch(photo.url);

        if (!response.ok) {
          throw new Error(`Image download failed for ${record.recordId}.`);
        }

        const name = `${index + 1}-${fileName(photo, index)}`;
        zip.file(name, await response.blob());

        manifest.images.push({
          file: name,
          sha256: photo.sha256 || null,
        });
      }

      zip.file('manifest.json', JSON.stringify(manifest, null, 2));

      const archive = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(archive);
      const link = document.createElement('a');

      link.href = url;
      link.download = `evidence-${record.recordId}.zip`;
      link.click();

      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(downloadError.message || 'Could not download evidence.');
    } finally {
      setDownloading(false);
    }
  }

  function renderImages(photos) {
    if (!Array.isArray(photos) || !photos.length) {
      return <p className="text-sm text-gray-500">No images attached.</p>;
    }

    return (
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((photo, index) => (
          <AuthorizedImage
            key={photo.id || photo.url || index}
            photo={photo}
            index={index}
          />
        ))}
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-4xl rounded-2xl bg-white p-6 shadow-lg">
      <h2 className="mb-2 text-2xl font-bold">Viewer</h2>
      <p className="mb-5 text-sm text-gray-600">
        Scan a claim or evidence QR code, or enter either record ID. Private
        information and images are returned only after the backend authorizes your wallet.
      </p>
      <div className="mb-5 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        Claim details, comments, locations, and photos are private. Access is
        limited to the assigned acceptor wallet and approved company wallets.
        The public ledger shows record references only.
      </div>

      <form
        className="mb-5 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          loadRecord();
        }}
      >
        <input
          value={claimId}
          onChange={(event) => setClaimId(event.target.value)}
          className="min-w-0 flex-1 rounded border px-3 py-2"
          placeholder="Claim ID or evidence ID"
        />
        <button className="rounded bg-indigo-600 px-4 py-2 text-white">
          Open
        </button>
      </form>

      <QrImagePicker
        label="Select a claim or evidence QR image, then press Scan QR"
        onDecoded={(raw) => {
          const ids = idsFromQr(raw);
          if (!ids.claimId) {
            setError('That QR did not contain a claim or evidence ID.');
            return;
          }
          setClaimId(ids.claimId);
          loadRecord(ids.claimId, ids.evidenceId);
        }}
      />

      {loading && <p className="mt-4">Loading record...</p>}
      {error && <p className="mt-4 text-red-700">{error}</p>}
      {notice && <p className="mt-4 text-sm text-blue-700">{notice}</p>}

      {claim && (
        <article className="mt-6 space-y-4 border-t pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 text-sm">
              <p className="break-all font-mono">Claim: {claim.caseId}</p>
              <p>Policy: {claim.policyId || 'N/A'}</p>
              <p>Category: {claim.category || 'N/A'}</p>
              <p>Status: {claim.status || 'N/A'}</p>
              <p className="break-all">Reporter wallet: {claim.reporter || 'N/A'}</p>
              <p className="break-all">Acceptor wallet: {claim.acceptorAddress || 'N/A'}</p>
              <p className="break-all font-mono">
                Evidence hash: {claim.evidenceHash || 'Not recorded'}
              </p>
              {claim.qr && (
                <div className="rounded border p-3">
                  <h3 className="mb-2 font-semibold">Claim QR code</h3>
                  <img
                    src={claim.qr}
                    alt={`QR code for claim ${claim.caseId}`}
                    className="h-40 w-40 rounded border bg-white p-2"
                  />
                </div>
              )}
              <ChainStatus txHash={claim.txHash} chainStatus={claim.chainStatus} />
              {claim.comment && <p className="whitespace-pre-wrap">{claim.comment}</p>}
              {claim.location && (
                <p>
                  Location: {claim.location.lat}, {claim.location.lng}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={checkClaimIntegrity}
                className="rounded border px-3 py-2"
              >
                Check image integrity
              </button>
              <button
                type="button"
                disabled={downloading}
                onClick={downloadEvidenceZip}
                className="rounded bg-indigo-600 px-3 py-2 text-white disabled:opacity-50"
              >
                {downloading ? 'Preparing ZIP...' : 'Download evidence ZIP'}
              </button>
            </div>
          </div>

          <section>
            <h3 className="font-semibold">Claim photos</h3>
            {renderImages(claim.photos)}
          </section>

          {claimIntegrity && (
            <section className="rounded border p-3">
              <h3 className="font-semibold">Claim photo integrity results</h3>
              {claimIntegrity.map((result) => (
                <p key={result.imageId} className="break-all text-sm">
                  {result.imageId}: <strong>{result.status}</strong>
                  {result.sha256 ? ` — SHA-256 ${result.sha256}` : ''}
                </p>
              ))}
            </section>
          )}

          <section className="border-t pt-4">
            <h3 className="mb-2 font-semibold">Related evidence</h3>
            {(claim.evidences || []).length === 0 && (
              <p className="text-sm text-gray-500">No related evidence.</p>
            )}
            <ul className="space-y-2">
              {(claim.evidences || []).map((item) => (
                <li key={item.evidenceId}>
                  <button
                    type="button"
                    onClick={() => openEvidence(item.evidenceId)}
                    className="break-all text-left text-indigo-700 underline"
                  >
                    Open evidence {item.evidenceId}
                  </button>
                  <span className="ml-2 text-sm text-gray-600">
                    Status: {item.status || 'accepted'}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {openingEvidence && <p>Loading evidence details...</p>}
          {selectedEvidence && (
            <section className="space-y-2 border-t pt-4">
              <h3 className="break-all font-semibold">
                Evidence: {selectedEvidence.evidenceId}
              </h3>
              <p className="whitespace-pre-wrap text-sm">
                {selectedEvidence.comment || 'No comment.'}
              </p>
              <ChainStatus
                txHash={selectedEvidence.txHash}
                chainStatus={selectedEvidence.chainStatus}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    checkEvidenceIntegrity(selectedEvidence.evidenceId)
                  }
                  className="rounded border px-3 py-2"
                >
                  Check this evidence&apos;s integrity
                </button>

                <button
                  type="button"
                  disabled={downloading}
                  onClick={() =>
                    downloadRecordZip(
                      selectedEvidence.evidenceId,
                      selectedEvidence
                    )
                  }
                  className="rounded bg-indigo-600 px-3 py-2 text-white disabled:opacity-50"
                >
                  {downloading ? 'Preparing ZIP...' : 'Download this evidence'}
                </button>
              </div>
              {renderImages(selectedEvidence.photos)}
              {evidenceIntegrity?.evidenceId === selectedEvidence.evidenceId && (
                <section className="rounded border p-3">
                  <h4 className="font-semibold">
                    This evidence’s integrity results
                  </h4>
                  {evidenceIntegrity.results.map((result) => (
                    <p key={result.imageId} className="break-all text-sm">
                      {result.imageId}: <strong>{result.status}</strong>
                      {result.sha256 ? ` — SHA-256 ${result.sha256}` : ''}
                    </p>
                  ))}
                </section>
              )}
            </section>
          )}
        </article>
      )}
    </main>
  );
}

function AuthorizedImage({ photo, index }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let objectUrl;

    async function load() {
      try {
        const response = await privateFetch(photo.url);
        if (!response.ok) throw new Error('Image access denied.');

        objectUrl = URL.createObjectURL(await response.blob());
        setUrl(objectUrl);
      } catch (loadError) {
        setError(loadError.message);
      }
    }

    load();
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photo.url]);

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!url) return <p className="text-sm text-gray-500">Loading image...</p>;

  return (
    <a href={url} target="_blank" rel="noreferrer" title="Open image preview">
      <img
        src={url}
        alt={`Evidence image ${index + 1}`}
        className="h-40 w-full cursor-zoom-in rounded border object-cover"
      />
    </a>
  );
}