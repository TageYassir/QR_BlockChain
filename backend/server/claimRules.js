function normalizeWallet(address) {
  return String(address || '').trim().toLowerCase();
}

function isSelfAssignment(reporter, acceptor) {
  const reporterWallet = normalizeWallet(reporter);
  const acceptorWallet = normalizeWallet(acceptor);

  return Boolean(
    reporterWallet &&
    acceptorWallet &&
    reporterWallet === acceptorWallet
  );
}

module.exports = { isSelfAssignment };
