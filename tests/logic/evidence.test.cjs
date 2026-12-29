const test = require('node:test');
const assert = require('node:assert/strict');

const {
  evidenceUploadOutcome,
  integrityStatus,
} = require('../../backend/server/domain');

test('successful evidence save accepts its pending claim', () => {
  const result = evidenceUploadOutcome({
    saved: true,
    evidenceId: 'evidence-test-1',
    claim: { status: 'pending', invitationStatus: 'pending' },
  });

  assert.equal(result.claimStatus, 'accepted');
  assert.equal(result.invitationStatus, 'accepted');
  assert.equal(result.evidenceId, 'evidence-test-1');
});

test('failed evidence save leaves claim and invitation pending', () => {
  const result = evidenceUploadOutcome({
    saved: false,
    evidenceId: null,
    claim: { status: 'pending', invitationStatus: 'pending' },
  });

  assert.equal(result.claimStatus, 'pending');
  assert.equal(result.invitationStatus, 'pending');
  assert.equal(result.evidenceId, null);
});

test('matching integrity hashes return match, case-insensitively', () => {
  assert.equal(integrityStatus('ABCD1234', 'abcd1234'), 'match');
});

test('different integrity hashes return mismatch', () => {
  assert.equal(integrityStatus('expected-hash', 'actual-hash'), 'mismatch');
});

test('missing server hash is not reported as a successful check', () => {
  assert.equal(integrityStatus('', 'actual-hash'), 'no-server-hash-recorded');
});

test('missing stored file reports file-not-found', () => {
  assert.equal(integrityStatus('expected-hash', ''), 'file-not-found');
});
