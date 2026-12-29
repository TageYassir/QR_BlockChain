function normalizeStatus(value) {
  return String(value || '').trim().toLowerCase();
}

function invitationDecision(response, denialMessage = '') {
  if (response === 'accepted') {
    // Clicking Accept starts the evidence flow; it does not complete it.
    return {
      ok: true,
      status: 'pending',
      invitationStatus: 'pending',
      denialMessage: '',
    };
  }

  if (response === 'declined') {
    const message = String(denialMessage || '').trim();
    if (!message) {
      return { ok: false, error: 'A denial message is required' };
    }

    return {
      ok: true,
      status: 'declined',
      invitationStatus: 'declined',
      denialMessage: message,
    };
  }

  return { ok: false, error: 'Response must be accepted or declined' };
}

function claimAfterEvidenceSaved(claim) {
  return {
    ...claim,
    status: 'accepted',
    invitationStatus: 'accepted',
  };
}

function isPendingInvitation(claim) {
  const status = normalizeStatus(claim?.invitationStatus);
  return (
    claim?.status !== 'accepted' &&
    claim?.status !== 'declined' &&
    (status === '' || status === 'pending')
  );
}

function chainStatus(txHash, storedStatus) {
  const hash = String(txHash || '');
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return 'database_only';
  return normalizeStatus(storedStatus) === 'confirmed'
    ? 'confirmed'
    : 'pending';
}

function integrityStatus(expectedHash, actualHash) {
  if (!expectedHash) return 'no-server-hash-recorded';
  if (!actualHash) return 'file-not-found';
  return String(expectedHash).toLowerCase() === String(actualHash).toLowerCase()
    ? 'match'
    : 'mismatch';
}

function resolveQrIds(raw) {
  const value = String(raw || '').trim();

  try {
    const url = new URL(value, 'http://localhost');
    const claimParam = url.searchParams.get('claim') || '';
    const evidenceParam = url.searchParams.get('evidence') || '';

    if (claimParam) {
      return { claimId: claimParam, evidenceId: evidenceParam };
    }
    if (evidenceParam) {
      return { claimId: evidenceParam, evidenceId: '' };
    }
  } catch {
    // Raw IDs are supported below.
  }

  return { claimId: value, evidenceId: '' };
}

function publicLedgerRecord(record) {
  return {
    id: record.caseId || record.evidenceId,
    type: record.caseId ? 'claim' : 'evidence',
    txHash: /^0x[0-9a-fA-F]{64}$/.test(record.txHash || '')
      ? record.txHash
      : null,
    timestamp: record.createdAt || null,
  };
}

function evidenceUploadOutcome({ saved, evidenceId, claim }) {
  if (!saved) {
    return {
      claimStatus: claim.status || 'pending',
      invitationStatus: claim.invitationStatus || 'pending',
      evidenceId: null,
    };
  }

  const acceptedClaim = claimAfterEvidenceSaved(claim);
  return {
    claimStatus: acceptedClaim.status,
    invitationStatus: acceptedClaim.invitationStatus,
    evidenceId,
  };
}

module.exports = {
  invitationDecision,
  claimAfterEvidenceSaved,
  isPendingInvitation,
  chainStatus,
  integrityStatus,
  resolveQrIds,
  publicLedgerRecord,
  evidenceUploadOutcome,
};
