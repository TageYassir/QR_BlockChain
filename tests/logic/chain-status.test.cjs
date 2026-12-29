const test = require('node:test');
const assert = require('node:assert/strict');

const { chainStatus } = require('../../backend/server/domain');

const TX_HASH = `0x${'a'.repeat(64)}`;

test('record without a real transaction hash is database-only', () => {
  assert.equal(chainStatus('', 'confirmed'), 'database_only');
  assert.equal(chainStatus('not-a-hash', 'confirmed'), 'database_only');
});

test('real hash without confirmed receipt is pending', () => {
  assert.equal(chainStatus(TX_HASH, 'pending'), 'pending');
  assert.equal(chainStatus(TX_HASH, ''), 'pending');
});

test('real hash with confirmed receipt is confirmed', () => {
  assert.equal(chainStatus(TX_HASH, 'confirmed'), 'confirmed');
});

test('confirmation is case-insensitive', () => {
  assert.equal(chainStatus(TX_HASH, 'CONFIRMED'), 'confirmed');
});
