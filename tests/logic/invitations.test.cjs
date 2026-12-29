const test = require('node:test');
const assert = require('node:assert/strict');

const {
  invitationDecision,
  isPendingInvitation,
  claimAfterEvidenceSaved,
} = require('../../backend/server/domain');

test('accept leaves claim and invitation pending until evidence is saved', () => {
  const result = invitationDecision('accepted');

  assert.deepEqual(result, {
    ok: true,
    status: 'pending',
    invitationStatus: 'pending',
    denialMessage: '',
  });
});

test('decline requires a message', () => {
  const result = invitationDecision('declined', '  ');

  assert.equal(result.ok, false);
  assert.match(result.error, /message/i);
});

test('decline stores a trimmed message and declined status', () => {
  const result = invitationDecision('declined', '  Not enough information  ');

  assert.deepEqual(result, {
    ok: true,
    status: 'declined',
    invitationStatus: 'declined',
    denialMessage: 'Not enough information',
  });
});

test('unsupported invitation response is rejected', () => {
  assert.equal(invitationDecision('maybe').ok, false);
});

test('pending invitation stays visible after Accept', () => {
  assert.equal(
    isPendingInvitation({
      status: 'pending',
      invitationStatus: 'pending',
    }),
    true
  );
});

test('accepted or declined invitation is not pending', () => {
  assert.equal(
    isPendingInvitation({
      status: 'accepted',
      invitationStatus: 'accepted',
    }),
    false
  );
  assert.equal(
    isPendingInvitation({
      status: 'declined',
      invitationStatus: 'declined',
    }),
    false
  );
});

test('saving evidence accepts the claim and completes the invitation', () => {
  const claim = claimAfterEvidenceSaved({
    status: 'pending',
    invitationStatus: 'pending',
  });

  assert.equal(claim.status, 'accepted');
  assert.equal(claim.invitationStatus, 'accepted');
});
