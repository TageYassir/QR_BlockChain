require('dotenv').config({
  path: require('path').resolve(__dirname, '../../.env'),
});

const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { ObjectId } = require('mongodb');
const { v4: uuidv4 } = require('uuid');
const QRCode = require('qrcode');

const { connectMongo, getDb, getBucket } = require('./mongo');
const {
  submitClaimOnChain,
  addEvidenceOnChain,
  policyInfo,
  registerPolicyOnChain,
} = require('./contractClient');
const { router: authRouter, authenticate, canViewClaim } = require('./auth');

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, callback) => {
    if (!file.mimetype || !file.mimetype.startsWith('image/')) {
      return callback(new Error('Evidence uploads must be image files'));
    }
    callback(null, true);
  },
});

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', req.get('origin') || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use('/api/auth', authRouter);

function normalizeAddress(value = '') {
  return String(value || '').trim().toLowerCase();
}

function parseJsonField(value, fallback = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Error(`Invalid JSON payload: ${error.message}`);
  }
}

function isoDate(value) {
  return value instanceof Date ? value.toISOString() : value || null;
}

function evidenceOutput(evidence) {
  return {
    evidenceId: evidence.evidenceId,
    claimId: evidence.claimId,
    submittedBy: evidence.submittedBy || '',
    comment: evidence.comment || '',
    status: evidence.status || 'accepted',
    photos: evidence.photos || [],
    lat: evidence.lat ?? null,
    lng: evidence.lng ?? null,
    linkedEvidenceId: evidence.linkedEvidenceId || '',
    qr: evidence.qr || '',
    qrData: evidence.qrData || '',
    txHash: evidence.txHash || '',
    createdAt: isoDate(evidence.createdAt),
  };
}

async function claimOutput(claim) {
  const evidences = await getDb()
    .collection('evidences')
    .find({ claimId: claim.caseId })
    .sort({ createdAt: 1 })
    .toArray();

  return {
    caseId: claim.caseId,
    policyId: claim.policyId || '',
    category: claim.category || 'unknown',
    status: claim.status || 'pending',
    comment: claim.comment || '',
    reporter: claim.reporter || '',
    acceptorAddress: claim.acceptorAddress || '',
    evidenceHash: claim.evidenceHash || '',
    qrData: claim.qrData || '',
    qr: claim.qr || '',
    metadata: claim.metadata || {},
    photos: claim.photos || [],
    evidences: evidences.map(evidenceOutput),
    evidenceCount: evidences.length,
    createdAt: isoDate(claim.createdAt),
    location: claim.location || null,
    txHash: claim.txHash || '',
  };
}

function parseLocation(body) {
  const lat = Number.parseFloat(body.lat);
  const lng = Number.parseFloat(body.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

async function storePhotos(files, body, metadata = {}) {
  const stored = [];

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const id = new ObjectId();
    const originalName = path.basename(file.originalname || 'evidence-image');
    const filename = `${uuidv4()}-${originalName.replace(/[^\w.-]/g, '_')}`;
    const meta = parseJsonField(body[`meta[${index}]`], {});
    const sha256 = crypto
      .createHash('sha256')
      .update(file.buffer)
      .digest('hex');
    const clientHash =
      metadata.clientHashes && metadata.clientHashes[index]
        ? metadata.clientHashes[index].hash
        : '';

    const stream = getBucket().openUploadStreamWithId(id, filename, {
      contentType: file.mimetype,
      metadata: { ...meta, sha256 },
    });

    await new Promise((resolve, reject) => {
      stream.once('error', reject);
      stream.once('finish', resolve);
      stream.end(file.buffer);
    });

    stored.push({
      id: id.toString(),
      url: `/api/storage/${id.toString()}`,
      filename,
      contentType: file.mimetype,
      fileHash: clientHash,
      sha256,
      metadata: meta,
    });
  }

  return stored;
}

app.post(
  '/api/claims',
  authenticate,
  upload.array('photos', 20),
  async (req, res) => {
    const caseId = req.body.caseId || uuidv4();
    const policyId = req.body.policyId || '';
    const category = req.body.category || 'unknown';
    const comment = req.body.comment || '';
    const reporter = req.auth.address;
    const acceptorAddress = normalizeAddress(req.body.acceptorAddress);
    const evidenceHash = req.body.evidenceHash || '';

    if (!/^0x[a-f0-9]{40}$/.test(acceptorAddress)) {
      return res
        .status(400)
        .json({ ok: false, error: 'Acceptor wallet address is invalid' });
    }

    let metadata;
    try {
      metadata = parseJsonField(req.body.metadata, {});
      const photos = await storePhotos(req.files || [], req.body, metadata);
      const origin =
        req.get('origin') ||
        `${req.protocol}://${req.get('host')}` ||
        'http://localhost:5173';
      const qrData = `${origin}/?evidence=${caseId}`;
      const qr = await QRCode.toDataURL(qrData);

      await getDb().collection('claims').insertOne({
        caseId,
        policyId,
        category,
        comment,
        reporter,
        acceptorAddress,
        evidenceHash,
        status: 'pending',
        metadata,
        photos,
        location: parseLocation(req.body),
        qrData,
        qr,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      if (process.env.ENABLE_RELAYER === 'true') {
        try {
          const chainResp = await submitClaimOnChain({
            caseId,
            policyId,
            evidenceHash,
            ipfsCid: '',
            acceptor: acceptorAddress,
          });
          await getDb()
            .collection('claims')
            .updateOne({ caseId }, { $set: { txHash: chainResp.txHash } });
        } catch (error) {
          console.warn('Failed to publish claim on-chain:', error.message || error);
        }
      }

      return res.json({ ok: true, caseId, policyId, qr, qrData });
    } catch (error) {
      console.error('Error creating claim:', error.message || error);
      return res
        .status(503)
        .json({ ok: false, error: 'Could not save claim to MongoDB' });
    }
  }
);

app.post(
  '/api/claims/:id/evidence',
  authenticate,
  upload.array('photos', 20),
  async (req, res) => {
    const claimId = req.params.id;
    const actorAddress = req.auth.address;
    const comment = req.body.comment || '';
    const linkedEvidenceId = req.body.linkedEvidenceId || '';
    const files = req.files || [];

    if (!files.length && !String(comment).trim()) {
      return res.status(400).json({
        ok: false,
        error: 'Add a comment or at least one evidence photo',
      });
    }

    try {
      const db = getDb();
      const claim = await db.collection('claims').findOne({ caseId: claimId });
      if (!claim) {
        return res.status(404).json({ ok: false, error: 'Claim not found' });
      }

      if (!canViewClaim(req.auth, claim)) {
        return res.status(403).json({ ok: false, error: 'Not authorized' });
      }

      const acceptorAddress = normalizeAddress(claim.acceptorAddress);
      if (!acceptorAddress) {
        return res
          .status(403)
          .json({ ok: false, error: 'This claim has no acceptor configured' });
      }
      if (acceptorAddress !== actorAddress) {
        return res.status(403).json({
          ok: false,
          error: 'Only the configured acceptor wallet can add decision evidence',
        });
      }
      if (acceptorAddress === normalizeAddress(claim.reporter)) {
        return res.status(403).json({
          ok: false,
          error: 'Acceptor wallet cannot be the original claim reporter',
        });
      }

      if (
        linkedEvidenceId &&
        !(await db
          .collection('evidences')
          .findOne({ claimId, evidenceId: linkedEvidenceId }))
      ) {
        return res
          .status(404)
          .json({ ok: false, error: 'Linked evidence not found on this claim' });
      }

      const evidenceId = uuidv4();
      const photos = await storePhotos(files, req.body);
      const evidence = {
        evidenceId,
        claimId,
        submittedBy: actorAddress,
        comment,
        status: 'accepted',
        photos,
        ...parseLocation(req.body),
        linkedEvidenceId,
        createdAt: new Date(),
      };

      const origin =
        req.get('origin') ||
        `${req.protocol}://${req.get('host')}` ||
        'http://localhost:5173';
      evidence.qrData = `${origin}/?evidence=${evidenceId}&claim=${claimId}`;
      evidence.qr = await QRCode.toDataURL(evidence.qrData);

      await db.collection('evidences').insertOne(evidence);
      await db
        .collection('claims')
        .updateOne(
          { caseId: claimId },
          { $set: { status: 'accepted', updatedAt: new Date() } }
        );

      if (process.env.ENABLE_RELAYER === 'true') {
        try {
          const chainResp = await addEvidenceOnChain({
            caseId: claimId,
            evidenceId,
            evidenceHash: req.body.evidenceHash || '',
            ipfsCid: '',
            linkedEvidenceId,
          });
          await db
            .collection('evidences')
            .updateOne({ evidenceId }, { $set: { txHash: chainResp.txHash } });
        } catch (error) {
          console.warn('Failed to publish evidence on-chain:', error.message || error);
        }
      }

      return res.json({ ok: true, claimId, evidenceId, status: 'accepted' });
    } catch (error) {
      console.error('Error creating evidence:', error.message || error);
      return res
        .status(503)
        .json({ ok: false, error: 'Could not save evidence to MongoDB' });
    }
  }
);

app.get('/api/claims', authenticate, async (req, res) => {
  try {
    const claims = await getDb()
      .collection('claims')
      .find({ reporter: req.auth.address })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      ok: true,
      claims: await Promise.all(claims.map(claimOutput)),
    });
  } catch (error) {
    console.error('Error listing claims:', error.message || error);
    return res
      .status(503)
      .json({ ok: false, error: 'Could not read claims from MongoDB' });
  }
});

async function hashGridFsFile(id) {
  const hash = crypto.createHash('sha256');
  const stream = getBucket().openDownloadStream(id);

  for await (const chunk of stream) {
    hash.update(chunk);
  }

  return hash.digest('hex');
}

app.get('/api/claims/:id/integrity', authenticate, async (req, res) => {
  try {
    const claim = await getDb()
      .collection('claims')
      .findOne({ caseId: req.params.id });

    if (!claim) {
      return res.status(404).json({ ok: false, error: 'Claim not found' });
    }
    if (!canViewClaim(req.auth, claim)) {
      return res.status(403).json({ ok: false, error: 'Not authorized' });
    }

    const evidences = await getDb()
      .collection('evidences')
      .find({ claimId: claim.caseId })
      .toArray();

    const records = [
      { photos: claim.photos || [] },
      ...evidences.map((item) => ({ photos: item.photos || [] })),
    ];
    const results = [];

    for (const record of records) {
      for (const photo of record.photos) {
        if (!ObjectId.isValid(photo.id)) {
          results.push({
            imageId: photo.id || 'unknown',
            status: 'invalid-reference',
          });
          continue;
        }

        if (!photo.sha256) {
          results.push({
            imageId: photo.id,
            status: 'no-server-hash-recorded',
          });
          continue;
        }

        const actual = await hashGridFsFile(new ObjectId(photo.id));
        results.push({
          imageId: photo.id,
          sha256: actual,
          status: actual === photo.sha256 ? 'match' : 'mismatch',
        });
      }
    }

    return res.json({ ok: true, results });
  } catch (error) {
    console.error('Integrity check failed:', error);
    return res.status(503).json({
      ok: false,
      error: 'Could not check integrity',
    });
  }
});

app.get('/api/invitations', authenticate, async (req, res) => {
  try {
    const invitations = await getDb()
      .collection('claims')
      .find(
        { acceptorAddress: req.auth.address },
        {
          projection: {
            _id: 0,
            caseId: 1,
            policyId: 1,
            category: 1,
            createdAt: 1,
            status: 1,
            invitationStatus: 1,
            invitationRespondedAt: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      ok: true,
      invitations: invitations.map((claim) => ({
        ...claim,
        invitationStatus: claim.invitationStatus || 'pending',
      })),
    });
  } catch (error) {
    console.error('Could not load invitations:', error.message || error);
    return res.status(503).json({
      ok: false,
      error: 'Could not load invitations',
    });
  }
});

app.post('/api/invitations/:caseId/respond', authenticate, async (req, res) => {
  const response = req.body.response;

  if (!['accepted', 'declined'].includes(response)) {
    return res.status(400).json({
      ok: false,
      error: 'Response must be accepted or declined',
    });
  }

  try {
    const result = await getDb().collection('claims').updateOne(
      {
        caseId: req.params.caseId,
        acceptorAddress: req.auth.address,
      },
      {
        $set: {
          invitationStatus: response,
          invitationRespondedAt: new Date(),
        },
      }
    );

    if (!result.matchedCount) {
      return res.status(404).json({
        ok: false,
        error: 'Invitation not found for this wallet',
      });
    }

    await getDb().collection('securityEvents').insertOne({
      event: `invitation_${response}`,
      caseId: req.params.caseId,
      wallet: req.auth.address,
      occurredAt: new Date(),
    });

    return res.json({ ok: true, invitationStatus: response });
  } catch (error) {
    console.error('Invitation response failed:', error);
    return res.status(503).json({ ok: false, error: 'Could not save response' });
  }
});

app.get('/api/claims/:id', authenticate, async (req, res) => {
  try {
    const claim = await getDb()
      .collection('claims')
      .findOne({ caseId: req.params.id });

    if (!claim) {
      return res.status(404).json({ ok: false, error: 'Claim not found' });
    }

    if (!canViewClaim(req.auth, claim)) {
      return res.status(403).json({ ok: false, error: 'Not authorized' });
    }

    const evidences = await getDb()
      .collection('evidences')
      .find({ claimId: claim.caseId })
      .sort({ createdAt: 1 })
      .toArray();

    return res.json({
      ok: true,
      claim: {
        ...claim,
        evidences,
      },
    });
  } catch (error) {
    console.error('Error getting claim:', error.message || error);
    return res
      .status(503)
      .json({ ok: false, error: 'Could not read claim from MongoDB' });
  }
});

app.get('/api/evidences', authenticate, async (req, res) => {
  try {
    const evidences = await getDb()
      .collection('evidences')
      .find({ submittedBy: req.auth.address })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({ ok: true, evidences: evidences.map(evidenceOutput) });
  } catch (error) {
    console.error('Error listing evidences:', error.message || error);
    return res
      .status(503)
      .json({ ok: false, error: 'Could not read evidence from MongoDB' });
  }
});

app.get('/api/ledger', async (req, res) => {
  try {
    const db = getDb();

    const [claims, evidences] = await Promise.all([
      db.collection('claims')
        .find({}, {
          projection: {
            caseId: 1,
            txHash: 1,
            createdAt: 1,
          },
        })
        .toArray(),

      db.collection('evidences')
        .find({}, {
          projection: {
            evidenceId: 1,
            txHash: 1,
            createdAt: 1,
          },
        })
        .toArray(),
    ]);

    const ledger = [
      ...claims.map((claim) => ({
        id: claim.caseId,
        type: 'claim',
        txHash: /^0x[0-9a-fA-F]{64}$/.test(claim.txHash || '')
          ? claim.txHash
          : null,
        timestamp: claim.createdAt || null,
      })),
      ...evidences.map((evidence) => ({
        id: evidence.evidenceId,
        type: 'evidence',
        txHash: /^0x[0-9a-fA-F]{64}$/.test(evidence.txHash || '')
          ? evidence.txHash
          : null,
        timestamp: evidence.createdAt || null,
      })),
    ].sort(
      (a, b) =>
        new Date(b.timestamp || 0).getTime() -
        new Date(a.timestamp || 0).getTime()
    );

    return res.json({ ok: true, ledger });
  } catch (error) {
    console.error('Error fetching public ledger:', error.message || error);
    return res.status(503).json({
      ok: false,
      error: 'Could not load ledger',
    });
  }
});

app.get('/api/storage/:id', authenticate, async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ ok: false, error: 'Invalid image ID' });
  }

  try {
    const id = new ObjectId(req.params.id);
    const idString = id.toString();

    const claim = await getDb().collection('claims').findOne({
      'photos.id': idString,
    });

    const evidence = await getDb().collection('evidences').findOne({
      'photos.id': idString,
    });

    const owningClaim =
      claim ||
      (evidence
        ? await getDb().collection('claims').findOne({ caseId: evidence.claimId })
        : null);

    if (!owningClaim) {
      return res.status(404).json({ ok: false, error: 'Image not found' });
    }

    if (!canViewClaim(req.auth, owningClaim)) {
      return res.status(403).json({ ok: false, error: 'Not authorized' });
    }

    const file = await getBucket().find({ _id: id }).next();
    if (!file) {
      return res.status(404).json({ ok: false, error: 'Image not found' });
    }

    res.setHeader('Content-Type', file.contentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    getBucket().openDownloadStream(id).pipe(res);
  } catch (error) {
    console.error('Error loading image:', error.message || error);
    return res
      .status(503)
      .json({ ok: false, error: 'Could not load image from MongoDB' });
  }
});

app.get('/api/contract-address', (req, res) => {
  const fromEnv = process.env.CONTRACT_ADDRESS;
  if (fromEnv && String(fromEnv).trim()) {
    return res.json({ ok: true, address: String(fromEnv).trim() });
  }

  try {
    const deploymentFile = path.join(__dirname, '..', 'deployments.json');
    if (fs.existsSync(deploymentFile)) {
      const data = JSON.parse(fs.readFileSync(deploymentFile, 'utf8'));
      if (data && data.ClaimRegistry) {
        return res.json({ ok: true, address: data.ClaimRegistry });
      }
    }
  } catch (error) {
    console.warn('Failed to read deployments.json:', error.message || error);
  }

  return res
    .status(404)
    .json({ ok: false, error: 'Contract address not available' });
});

app.post('/api/claims/:id/tx', authenticate, async (req, res) => {
  const { txHash } = req.body || {};
  if (!txHash) return res.status(400).json({ ok: false, error: 'txHash required' });

  try {
    const result = await getDb()
      .collection('claims')
      .updateOne({ caseId: req.params.id }, { $set: { txHash } });
    if (!result.matchedCount) {
      return res.status(404).json({ ok: false, error: 'Claim not found' });
    }
    return res.json({ ok: true });
  } catch (error) {
    console.error('Failed to store claim txHash:', error.message || error);
    return res.status(500).json({ ok: false, error: 'Failed to store txHash' });
  }
});

app.post('/api/evidences/:id/tx', authenticate, async (req, res) => {
  const { txHash } = req.body || {};
  if (!txHash) return res.status(400).json({ ok: false, error: 'txHash required' });

  try {
    const result = await getDb()
      .collection('evidences')
      .updateOne({ evidenceId: req.params.id }, { $set: { txHash } });
    if (!result.matchedCount) {
      return res.status(404).json({ ok: false, error: 'Evidence not found' });
    }
    return res.json({ ok: true });
  } catch (error) {
    console.error('Failed to store evidence txHash:', error.message || error);
    return res.status(500).json({ ok: false, error: 'Failed to store evidence txHash' });
  }
});

app.get('/api/policies/:policyId', async (req, res) => {
  if (!req.params.policyId) {
    return res.status(400).json({ ok: false, error: 'policyId required' });
  }

  try {
    const policy = await policyInfo(req.params.policyId);
    return res.json({ ok: true, policy });
  } catch (error) {
    console.error('Error fetching policy info:', error.message || error);
    return res
      .status(500)
      .json({ ok: false, error: 'Failed to read policy info' });
  }
});

app.post('/api/policies', authenticate, async (req, res) => {
  const { policyId, owner, metadataHash } = req.body || {};
  if (!policyId || !owner) {
    return res
      .status(400)
      .json({ ok: false, error: 'policyId and owner are required' });
  }

  try {
    const result = await registerPolicyOnChain({
      policyId,
      owner: normalizeAddress(owner),
      metadataHash: metadataHash || undefined,
    });
    return res.json({ ok: true, result });
  } catch (error) {
    console.error('Failed to register policy on-chain:', error.message || error);
    return res
      .status(500)
      .json({ ok: false, error: error.message || String(error) });
  }
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (
    error instanceof multer.MulterError ||
    error.message === 'Evidence uploads must be image files'
  ) {
    return res.status(400).json({ ok: false, error: error.message });
  }
  console.error('Unhandled server error:', error.message || error);
  return res.status(500).json({ ok: false, error: 'Internal server error' });
});

async function start() {
  await connectMongo();
  const port = process.env.PORT || 4000;
  app.listen(port, () => console.log(`Server started on port ${port}`));
}

start().catch((error) => {
  console.error('Could not start backend:', error.message || error);
  process.exitCode = 1;
});