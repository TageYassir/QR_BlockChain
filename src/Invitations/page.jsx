import React, { useEffect, useState } from 'react';
import { privateFetch } from '../auth';

export default function InvitationsPage({ onNavigate }) {
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [respondingTo, setRespondingTo] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await privateFetch('/api/invitations');
        const body = await response.json();

        if (!response.ok || !body.ok) {
          throw new Error(body.error || 'Could not load invitations');
        }

        if (!cancelled) setInvitations(body.invitations || []);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load invitations');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function respondToInvitation(caseId, responseValue) {
    setError('');
    setRespondingTo(caseId);

    try {
      const response = await privateFetch(
        `/api/invitations/${encodeURIComponent(caseId)}/respond`,
        {
          method: 'POST',
          body: JSON.stringify({ response: responseValue }),
        }
      );
      const body = await response.json();

      if (!response.ok || !body.ok) {
        throw new Error(body.error || 'Could not save invitation response');
      }

      setInvitations((current) =>
        current.map((invitation) =>
          invitation.caseId === caseId
            ? { ...invitation, invitationStatus: body.invitationStatus }
            : invitation
        )
      );
    } catch (responseError) {
      setError(responseError.message || 'Could not save invitation response');
    } finally {
      setRespondingTo('');
    }
  }

  return (
    <section className="mx-auto w-full max-w-3xl rounded-2xl bg-white p-6 shadow-lg">
      <h2 className="mb-2 text-2xl font-bold">Pending Invitations</h2>
      <p className="mb-4 text-sm text-gray-600">
        Claims assigned to the wallet currently signed in.
      </p>

      {loading && <p>Loading invitations...</p>}
      {error && <p className="text-red-600">{error}</p>}

      {!loading && !error && invitations.length === 0 && (
        <p className="text-gray-500">No pending invitations for this wallet.</p>
      )}

      <ul className="space-y-3">
        {invitations.map((claim) => (
          <li key={claim.caseId} className="rounded-lg border p-4">
            <p className="break-all font-mono text-sm">Claim: {claim.caseId}</p>
            <p className="mt-1 text-sm">Category: {claim.category || 'N/A'}</p>
            <p className="text-sm">Policy: {claim.policyId || 'N/A'}</p>
            <p className="text-sm capitalize">
              Invitation: {claim.invitationStatus || 'pending'}
            </p>
            <p className="text-xs text-gray-500">
              Received:{' '}
              {claim.createdAt
                ? new Date(claim.createdAt).toLocaleString()
                : 'N/A'}
            </p>
            <button
              type="button"
              onClick={() =>
                onNavigate?.('evidence-upload', { claimId: claim.caseId })
              }
              className="mt-3 rounded bg-indigo-600 px-4 py-2 text-white"
            >
              Review / Add Evidence
            </button>
            {(claim.invitationStatus || 'pending') === 'pending' && (
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={Boolean(respondingTo)}
                  onClick={() => respondToInvitation(claim.caseId, 'accepted')}
                  className="rounded bg-green-700 px-3 py-2 text-sm text-white disabled:opacity-50"
                >
                  {respondingTo === claim.caseId ? 'Saving...' : 'Accept'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(respondingTo)}
                  onClick={() => respondToInvitation(claim.caseId, 'declined')}
                  className="rounded bg-red-700 px-3 py-2 text-sm text-white disabled:opacity-50"
                >
                  Decline
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
