const test = require('node:test');
const assert = require('node:assert/strict');

const {
  resolveQrIds,
  publicLedgerRecord,
} = require('../../backend/server/domain');

test('claim QR resolves its evidence query parameter as claim ID', () => {
  assert.deepEqual(
    resolveQrIds('http://localhost:5173/?evidence=claim-123'),
    { claimId: 'claim-123', evidenceId: '' }
  );
});

test('related-evidence QR resolves both IDs', () => {
  assert.deepEqual(
    resolveQrIds(
      'http://localhost:5173/?evidence=evidence-456&claim=claim-123'
    ),
    { claimId: 'claim-123', evidenceId: 'evidence-456' }
  );
});

test('raw claim ID is accepted', () => {
  assert.deepEqual(resolveQrIds('claim-123'), {
    claimId: 'claim-123',
    evidenceId: '',
  });
});

test('public claim ledger record excludes private fields', () => {
  const record = publicLedgerRecord({
    caseId: 'claim-123',
    txHash: `0x${'b'.repeat(64)}`,
    createdAt: '2026-12-29T12:00:00Z',
    comment: 'private comment',
    reporter: 'private wallet',
    location: { lat: 1, lng: 2 },
    photos: ['private photo'],
  });

  assert.deepEqual(record, {
    id: 'claim-123',
    type: 'claim',
    txHash: `0x${'b'.repeat(64)}`,
    timestamp: '2026-12-29T12:00:00Z',
  });
  assert.equal('comment' in record, false);
  assert.equal('reporter' in record, false);
  assert.equal('location' in record, false);
  assert.equal('photos' in record, false);
});

test('ledger does not expose malformed transaction hashes', () => {
  const record = publicLedgerRecord({
    evidenceId: 'evidence-456',
    txHash: 'not-a-transaction-hash',
  });

  assert.equal(record.type, 'evidence');
  assert.equal(record.txHash, null);
});
