import React, { useEffect, useState } from 'react';
import { privateFetch } from '../auth';

async function readApiJson(response) {
  const contentType = response.headers.get('content-type') || '';

  if (!contentType.includes('application/json')) {
    throw new Error(
      `Backend returned a non-JSON response (HTTP ${response.status}).`
    );
  }

  return response.json();
}

export default function InvitationsPage({ onNavigate }) {
  const [invitations, setInvitations] = useState([]);
  const [denialMessages, setDenialMessages] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [respondingTo, setRespondingTo] = useState('');

  async function loadInvitations() {
    setError('');

    try {
      const response = await privateFetch('/api/invitations');
      const body = await readApiJson(response);

      if (!response.ok || !body.ok) {
        throw new Error(body.error || 'Could not load invitations');
      }

      setInvitations(body.invitations || []);
    } catch (err) {
      setError(err.message || 'Could not load invitations');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInvitations();
  }, []);

  async function respondToInvitation(claimId, responseValue) {
    const denialMessage = String(denialMessages[claimId] || '').trim();

    if (responseValue === 'declined' && !denialMessage) {
      setError('Enter a denial message before declining this claim.');
      return;
    }

    setError('');
    setRespondingTo(claimId);

    try {
      const response = await privateFetch(
        `/api/invitations/${encodeURIComponent(claimId)}/respond`,
        {
          method: 'POST',
          body: JSON.stringify({
            response: responseValue,
            denialMessage:
              responseValue === 'declined' ? denialMessage : undefined,
          }),
        }
      );
      const body = await readApiJson(response);

      if (!response.ok || !body.ok) {
        throw new Error(body.error || 'Could not save invitation response');
      }

      await loadInvitations();
      window.dispatchEvent(new Event('invitations-updated'));

      if (responseValue === 'accepted') {
        onNavigate?.('evidence-upload', { claimId });
      }
    } catch (err) {
      setError(err.message || 'Could not save invitation response');
    } finally {
      setRespondingTo('');
    }
  }

  return (
    <section className="mx-auto w-full max-w-3xl rounded-2xl bg-white p-6 shadow-lg">
      <h2 className="mb-2 text-2xl font-bold">Pending Invitations</h2>
      <p className="mb-4 text-sm text-gray-600">
        Review a claim before accepting or declining its assignment.
      </p>

      {loading && <p>Loading invitations...</p>}
      {error && <p className="text-red-600">{error}</p>}

      {!loading && invitations.length === 0 && !error && (
        <p className="text-gray-500">No pending invitations for this wallet.</p>
      )}

      <ul className="space-y-3">
        {invitations.map((claim) => (
          <li key={claim.caseId} className="rounded-lg border p-4">
            <p className="break-all font-mono text-sm">
              Claim: {claim.caseId}
            </p>
            <p className="mt-1 text-sm">Category: {claim.category || 'N/A'}</p>
            <p className="text-sm">Policy: {claim.policyId || 'N/A'}</p>
            <p className="text-sm">
              Invitation: {claim.invitationStatus || 'pending'}
              {claim.invitationStatus === 'accepted' && ' · awaiting evidence'}
            </p>
            <p className="text-xs text-gray-500">
              Received:{' '}
              {claim.createdAt
                ? new Date(claim.createdAt).toLocaleString()
                : 'N/A'}
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onNavigate?.('evidence-viewer', { claimId: claim.caseId })
                }
                className="mt-3 rounded border px-4 py-2"
              >
                Review claim
              </button>

              <button
                type="button"
                disabled={Boolean(respondingTo)}
                onClick={() => respondToInvitation(claim.caseId, 'accepted')}
                className="mt-3 rounded bg-green-700 px-4 py-2 text-white disabled:opacity-50"
              >
                {respondingTo === claim.caseId
                  ? 'Saving...'
                  : 'Accept & add evidence'}
              </button>
            </div>

            <div className="mt-3">
              <label
                htmlFor={`denial-${claim.caseId}`}
                className="mb-1 block text-sm font-medium"
              >
                Denial message (required to decline)
              </label>
              <textarea
                id={`denial-${claim.caseId}`}
                value={denialMessages[claim.caseId] || ''}
                onChange={(event) =>
                  setDenialMessages((current) => ({
                    ...current,
                    [claim.caseId]: event.target.value,
                  }))
                }
                maxLength={1000}
                rows={3}
                className="w-full rounded border px-3 py-2"
                placeholder="Explain why you are declining this claim"
              />
              <button
                type="button"
                disabled={
                  Boolean(respondingTo) ||
                  !String(denialMessages[claim.caseId] || '').trim()
                }
                onClick={() => respondToInvitation(claim.caseId, 'declined')}
                className="mt-2 rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50"
              >
                {respondingTo === claim.caseId ? 'Saving...' : 'Decline claim'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
