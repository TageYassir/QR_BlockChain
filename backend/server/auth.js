const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { ethers } = require('ethers');
const { getDb } = require('./mongo');

const router = express.Router();

function normalizeAddress(address = '') {
  return String(address || '').trim().toLowerCase();
}

function companyWallets() {
  return new Set(
    String(process.env.COMPANY_WALLETS || '')
      .split(',')
      .map(normalizeAddress)
      .filter(Boolean)
  );
}

function isCompanyWallet(address) {
  return companyWallets().has(normalizeAddress(address));
}

function createToken(address) {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is missing from backend/.env');
  }

  const normalized = normalizeAddress(address);

  return jwt.sign(
    {
      address: normalized,
      company: isCompanyWallet(normalized),
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
}

function authenticate(req, res, next) {
  const authorization = req.get('authorization') || '';
  const token = authorization.startsWith('Bearer ')
    ? authorization.slice(7)
    : '';

  if (!token) {
    return res.status(401).json({ ok: false, error: 'Login required' });
  }

  try {
    req.auth = jwt.verify(token, process.env.JWT_SECRET);
    req.auth.address = normalizeAddress(req.auth.address);
    next();
  } catch (error) {
    return res.status(401).json({
      ok: false,
      error: 'Session expired or invalid',
    });
  }
}

function canViewClaim(auth, claim) {
  if (!auth || !claim) return false;

  return (
    Boolean(auth.company) ||
    normalizeAddress(claim.reporter) === normalizeAddress(auth.address) ||
    normalizeAddress(claim.acceptorAddress) === normalizeAddress(auth.address)
  );
}

router.post('/challenge', async (req, res) => {
  try {
    const address = normalizeAddress(req.body.address);

    if (!ethers.isAddress(address)) {
      return res.status(400).json({
        ok: false,
        error: 'Invalid wallet address',
      });
    }

    const nonce = `ChainClaim login ${crypto.randomBytes(32).toString('hex')}`;

    await getDb().collection('authChallenges').insertOne({
      address,
      nonce,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    return res.json({ ok: true, nonce });
  } catch (error) {
    console.error('AUTH CHALLENGE ERROR:', error);
    return res.status(500).json({
      ok: false,
      error: error.message || 'Could not create login challenge',
    });
  }
});

router.post('/verify', async (req, res) => {
  try {
    const address = normalizeAddress(req.body.address);
    const nonce = String(req.body.nonce || '');
    const signature = String(req.body.signature || '');

    if (!ethers.isAddress(address) || !nonce || !signature) {
      return res.status(400).json({
        ok: false,
        error: 'Missing wallet verification fields',
      });
    }

    const challenge = await getDb().collection('authChallenges').findOne({
      address,
      nonce,
      expiresAt: { $gt: new Date() },
    });

    if (!challenge) {
      return res.status(401).json({
        ok: false,
        error: 'Challenge expired or already used',
      });
    }

    let signerAddress;
    try {
      signerAddress = normalizeAddress(
        ethers.verifyMessage(nonce, signature)
      );
    } catch (error) {
      return res.status(401).json({
        ok: false,
        error: 'Invalid wallet signature',
      });
    }

    if (signerAddress !== address) {
      return res.status(401).json({
        ok: false,
        error: 'Signature belongs to a different wallet',
      });
    }

    await getDb().collection('authChallenges').deleteOne({
      _id: challenge._id,
    });

    const token = createToken(address);

    return res.json({
      ok: true,
      token,
      address,
    });
  } catch (error) {
    console.error('AUTH VERIFY ERROR:', error);
    return res.status(500).json({
      ok: false,
      error: error.message || 'Wallet verification failed',
    });
  }
});

module.exports = {
  router,
  authenticate,
  canViewClaim,
  normalizeAddress,
};