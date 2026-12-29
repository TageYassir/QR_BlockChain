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
const { isSelfAssignment } = require('./claimRules');

const { connectMongo, getDb, getBucket } = require('./mongo');
const {
  submitClaimOnChain,
  addEvidenceOnChain,
  createContract,
  policyInfo,
  registerPolicyOnChain,
  verifyTransactionReceipt,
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
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type,Authorization,Idempotency-Key'
  );
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use('/api/auth', authRouter);

function normalizeAddress(value = '') {
  return String(value || '').trim().toLowerCase();
}

function auditWalletAllowed(address) {
  const allowed = new Set(
    String(process.env.AUDIT_WALLETS || '')
      .split(',')
      .map((wallet) => wallet.trim().toLowerCase())
      .filter(Boolean)
  );

  return allowed.has(String(address || '').trim().toLowerCase());
}

async function recordAuditEvent({ wallet, action, claimId, evidenceId = null }) {
  await getDb().collection('securityEvents').insertOne({
    wallet: String(wallet || '').toLowerCase(),
    action,
    claimId: claimId || null,
    evidenceId: evidenceId || null,
    timestamp: new Date(),
  });
}

function requireAuditAccess(req, res) {
  if (!auditWalletAllowed(req.auth?.address)) {
    res.status(403).json({ ok: false, error: 'Audit access is not authorized' });
    return false;
  }
  return true;
}

async function cleanupOrphanedEvidenceFiles(wallet, key) {
  const evidence = await getDb().collection('evidences').findOne({
    submittedBy: wallet,
    idempotencyKey: key,
  });
  if (evidence) return;

  const files = await getBucket()
    .find({ 'metadata.wallet': wallet, 'metadata.idempotencyKey': key })
    .toArray();

  for (const file of files) {
    await getBucket().delete(file._id);
  }
}

async function evidenceIdempotency(req, res, next) {
  const key = String(req.get('Idempotency-Key') || '');

  if (!/^[\w-]{16,100}$/.test(key)) {
    return res.status(400).json({
      ok: false,
      error: 'A valid Idempotency-Key header is required',
    });
  }

  const wallet = req.auth.address;
  const collection = getDb().collection('idempotency');
  const filter = { wallet, key };

  try {
    let existing = await collection.findOne(filter);

    if (existing?.state === 'complete') {
      return res.status(existing.statusCode || 201).json(existing.response);
    }

    const savedEvidence = await getDb().collection('evidences').findOne({
      submittedBy: wallet,
      idempotencyKey: key,
    });
    if (savedEvidence) {
      const response = {
        ok: true,
        claimId: savedEvidence.claimId,
        evidenceId: savedEvidence.evidenceId,
        status: savedEvidence.status,
      };
      await collection.updateOne(
        filter,
        {
          $set: {
            state: 'complete',
            response,
            statusCode: 201,
            completedAt: new Date(),
          },
          $setOnInsert: {
            createdAt: new Date(),
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        },
        { upsert: true }
      );
      return res.status(201).json(response);
    }

    if (existing?.state === 'processing') {
      const ageMs = Date.now() - new Date(existing.createdAt || 0).getTime();
      if (ageMs > 60 * 60 * 1000) {
        await cleanupOrphanedEvidenceFiles(wallet, key);
        await collection.deleteOne(filter);
        existing = null;
      } else {
        return res.status(409).json({
          ok: false,
          error: 'This upload is still processing. Retry using the same request.',
          retrySameRequest: true,
        });
      }
    }

    if (!existing) await cleanupOrphanedEvidenceFiles(wallet, key);

    await collection.insertOne({
      ...filter,
      state: 'processing',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const sendJson = res.json.bind(res);
    res.json = (body) => {
      const statusCode = res.statusCode;

      (async () => {
        if (statusCode < 400 && body?.ok) {
          await collection.updateOne(filter, {
            $set: {
              state: 'complete',
              response: body,
              statusCode,
              completedAt: new Date(),
            },
          });
        } else {
          await collection.deleteOne(filter);
        }
        sendJson(body);
      })().catch((error) => {
        console.error('Saving idempotency response failed:', error);
        sendJson(body);
      });

      return res;
    };

    req.idempotencyKey = key;
    return next();
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        ok: false,
        error: 'This upload is already processing. Retry with the same request ID.',
        retrySameRequest: true,
      });
    }

    console.error('Idempotency check failed:', error);
    return res.status(503).json({
      ok: false,
      error: 'Could not check upload request',
    });
  }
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
    chainStatus: evidence.chainStatus || (evidence.txHash ? 'pending' : 'database_only'),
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
    invitationStatus: claim.invitationStatus || 'pending',
    denialMessage: claim.denialMessage || '',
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
    chainStatus: claim.chainStatus || (claim.txHash ? 'pending' : 'database_only'),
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
      metadata: {
        ...meta,
        sha256,
        ...(metadata.wallet
          ? { wallet: metadata.wallet, idempotencyKey: metadata.idempotencyKey }
          : {}),
      },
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

    if (isSelfAssignment(reporter, acceptorAddress)) {
      return res.status(400).json({
        ok: false,
        error:
          'You cannot assign a claim to the reporter wallet. Choose a different acceptor wallet.',
      });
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
            .updateOne(
              { caseId },
              {
                $set: {
                  txHash: chainResp.txHash,
                  chainStatus: 'confirmed',
                  chainId: chainResp.chainId || null,
                },
              }
            );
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
  evidenceIdempotency,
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
      const photos = await storePhotos(files, req.body, {
        wallet: actorAddress,
        idempotencyKey: req.idempotencyKey,
      });
      const evidence = {
        evidenceId,
        claimId,
        submittedBy: actorAddress,
        comment,
        status: 'accepted',
        photos,
        ...parseLocation(req.body),
        linkedEvidenceId,
        idempotencyKey: req.idempotencyKey,
        createdAt: new Date(),
      };

      const origin =
        req.get('origin') ||
        `${req.protocol}://${req.get('host')}` ||
        'http://localhost:5173';
      evidence.qrData = `${origin}/?evidence=${evidenceId}&claim=${claimId}`;
      evidence.qr = await QRCode.toDataURL(evidence.qrData);

      await db.collection('evidences').insertOne(evidence);
      await db.collection('claims').updateOne(
        { caseId: claimId },
        {
          $set: {
            status: 'accepted',
            invitationStatus: 'accepted',
            invitationRespondedAt: new Date(),
            updatedAt: new Date(),
          },
        }
      );
      await recordAuditEvent({
        wallet: actorAddress,
        action: 'evidence_created',
        claimId,
        evidenceId,
      });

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
            .updateOne(
              { evidenceId },
              {
                $set: {
                  txHash: chainResp.txHash,
                  chainStatus: 'confirmed',
                  chainId: chainResp.chainId || null,
                },
              }
            );
        } catch (error) {
          console.warn('Failed to publish evidence on-chain:', error.message || error);
        }
      }

      return res.status(201).json({
        ok: true,
        claimId,
        evidenceId,
        status: 'accepted',
      });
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

    const evidenceId = String(req.query.evidenceId || '').trim();
    let record = claim;

    if (evidenceId) {
      record = await getDb().collection('evidences').findOne({
        claimId: claim.caseId,
        evidenceId,
      });

      if (!record) {
        return res.status(404).json({
          ok: false,
          error: 'Evidence not found for this claim',
        });
      }
    }

    await recordAuditEvent({
      wallet: req.auth.address,
      action: 'integrity_checked',
      claimId: claim.caseId,
      evidenceId: evidenceId || null,
    });

    const results = [];

    for (const photo of record.photos || []) {
      if (!ObjectId.isValid(photo.id)) {
        results.push({
          imageId: photo.id || 'unknown',
          status: 'invalid-image-reference',
        });
        continue;
      }

      const fileId = new ObjectId(photo.id);
      const file = await getBucket().find({ _id: fileId }).next();

      if (!file) {
        results.push({
          imageId: photo.id,
          status: 'file-not-found',
        });
        continue;
      }

      const expectedHash = photo.sha256 || file.metadata?.sha256;

      if (!expectedHash) {
        results.push({
          imageId: photo.id,
          status: 'no-server-hash-recorded',
        });
        continue;
      }

      const actual = await hashGridFsFile(fileId);

      results.push({
        imageId: photo.id,
        sha256: actual,
        status: actual === expectedHash ? 'match' : 'mismatch',
      });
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
      .find({
        acceptorAddress: req.auth.address,
        status: { $ne: 'accepted' },
        $or: [
          { invitationStatus: 'pending' },
          { invitationStatus: { $exists: false } },
        ],
      })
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

app.get('/api/invitations/count', authenticate, async (req, res) => {
  try {
    const count = await getDb().collection('claims').countDocuments({
      acceptorAddress: req.auth.address,
      status: { $ne: 'accepted' },
      $or: [
        { invitationStatus: 'pending' },
        { invitationStatus: { $exists: false } },
      ],
    });

    return res.json({ ok: true, count });
  } catch (error) {
    console.error('Count invitations failed:', error);
    return res.status(503).json({
      ok: false,
      error: 'Could not count invitations',
    });
  }
});

app.post('/api/invitations/:caseId/respond', authenticate, async (req, res) => {
  const response = req.body?.response;
  const denialMessage = String(req.body?.denialMessage || '').trim();

  if (!['accepted', 'declined'].includes(response)) {
    return res.status(400).json({
      ok: false,
      error: 'Response must be accepted or declined',
    });
  }

  if (response === 'declined' && !denialMessage) {
    return res.status(400).json({
      ok: false,
      error: 'A denial message is required',
    });
  }

  try {
    const claims = getDb().collection('claims');
    const invitation = await claims.findOne({
      caseId: req.params.caseId,
      acceptorAddress: req.auth.address,
    });

    if (!invitation) {
      return res.status(404).json({
        ok: false,
        error: 'Invitation not found for this wallet',
      });
    }

    if (
      normalizeAddress(invitation.reporter) ===
      normalizeAddress(invitation.acceptorAddress)
    ) {
      return res.status(409).json({
        ok: false,
        error: 'The reporter cannot accept their own claim.',
      });
    }

    if (response === 'accepted') {
      return res.json({
        ok: true,
        invitationStatus: 'pending',
        status: 'pending',
        awaitingEvidence: true,
      });
    }

    await claims.updateOne(
      { caseId: req.params.caseId },
      {
        $set: {
          invitationStatus: 'declined',
          status: 'declined',
          denialMessage,
          invitationRespondedAt: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    await recordAuditEvent({
      wallet: req.auth.address,
      action: 'invitation_declined',
      claimId: req.params.caseId,
    });

    return res.json({
      ok: true,
      invitationStatus: 'declined',
      status: 'declined',
    });
  } catch (error) {
    console.error('Invitation response failed:', error);
    return res.status(503).json({
      ok: false,
      error: 'Could not save response',
    });
  }
});

app.post('/api/audit/events', authenticate, async (req, res) => {
  const { action, claimId, evidenceId, eventKey } = req.body || {};

  const allowedActions = [
    'claim_viewed',
    'claim_downloaded',
    'evidence_viewed',
    'evidence_downloaded',
    'image_downloaded',
    'integrity_checked',
  ];

  if (!allowedActions.includes(action) || !claimId || !eventKey) {
    return res.status(400).json({
      ok: false,
      error: 'action, claimId, and eventKey are required',
    });
  }

  try {
    const claim = await getDb().collection('claims').findOne({ caseId: claimId });

    if (!claim || !canViewClaim(req.auth, claim)) {
      return res.status(403).json({ ok: false, error: 'Not authorized' });
    }

    if (evidenceId) {
      const evidence = await getDb().collection('evidences').findOne({
        evidenceId,
        claimId,
      });

      if (!evidence) {
        return res.status(404).json({
          ok: false,
          error: 'Evidence not found for this claim',
        });
      }
    }

    await getDb().collection('securityEvents').updateOne(
      { wallet: req.auth.address, eventKey },
      {
        $setOnInsert: {
          wallet: req.auth.address,
          action,
          claimId,
          evidenceId: evidenceId || null,
          timestamp: new Date(),
        },
      },
      { upsert: true }
    );

    return res.json({ ok: true });
  } catch (error) {
    console.error('Audit event write failed:', error);
    return res.status(503).json({
      ok: false,
      error: 'Could not record audit event',
    });
  }
});

app.get('/api/audit', authenticate, async (req, res) => {
  if (!requireAuditAccess(req, res)) return;

  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));

    const rows = await getDb()
      .collection('securityEvents')
      .find({})
      .sort({ timestamp: -1, occurredAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();

    const events = rows.map((row) => ({
      wallet: row.wallet || '',
      action: row.action || row.event || '',
      claimId: row.claimId || row.caseId || '',
      evidenceId: row.evidenceId || '',
      timestamp: row.timestamp || row.occurredAt || null,
    }));

    return res.json({ ok: true, events, page, limit });
  } catch (error) {
    console.error('Audit list failed:', error);
    return res.status(503).json({ ok: false, error: 'Could not load audit log' });
  }
});

app.get('/api/audit.csv', authenticate, async (req, res) => {
  if (!requireAuditAccess(req, res)) return;

  try {
    const events = await getDb()
      .collection('securityEvents')
      .find(
        {},
        {
          projection: {
            _id: 0,
            wallet: 1,
            action: 1,
            claimId: 1,
            evidenceId: 1,
            timestamp: 1,
          },
        }
      )
      .sort({ timestamp: -1 })
      .limit(10000)
      .toArray();

    const csvCell = (value) => {
      let text = value == null ? '' : String(value);
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };

    const columns = ['wallet', 'action', 'claimId', 'evidenceId', 'timestamp'];
    const lines = [
      columns.join(','),
      ...events.map((event) =>
        columns.map((column) => csvCell(event[column])).join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="audit-log.csv"');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(lines.join('\r\n'));
  } catch (error) {
    console.error('Audit export failed:', error);
    return res.status(503).json({ ok: false, error: 'Could not export audit log' });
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

    await recordAuditEvent({
      wallet: req.auth.address,
      action: 'claim_viewed',
      claimId: claim.caseId,
    });

    const evidences = await getDb()
      .collection('evidences')
      .find({ claimId: claim.caseId })
      .sort({ createdAt: 1 })
      .toArray();
    const claimData = { ...claim };
    delete claimData.evidences;

    return res.json({
      ok: true,
      claim: {
        ...claimData,
        evidences: evidences.map((evidence) => ({
          evidenceId: evidence.evidenceId,
          status: evidence.status || 'accepted',
        })),
      },
    });
  } catch (error) {
    console.error('Error getting claim:', error.message || error);
    return res
      .status(503)
      .json({ ok: false, error: 'Could not read claim from MongoDB' });
  }
});

app.get('/api/evidences/:id', authenticate, async (req, res) => {
  try {
    const evidence = await getDb().collection('evidences').findOne({
      evidenceId: req.params.id,
    });

    if (!evidence) {
      return res.status(404).json({ ok: false, error: 'Evidence not found' });
    }

    const claim = await getDb().collection('claims').findOne({
      caseId: evidence.claimId,
    });

    if (!claim || !canViewClaim(req.auth, claim)) {
      return res.status(403).json({ ok: false, error: 'Not authorized' });
    }

    if (req.query.view === '1') {
      await recordAuditEvent({
        wallet: req.auth.address,
        action: 'evidence_viewed',
        claimId: claim.caseId,
        evidenceId: evidence.evidenceId,
      });
    }

    return res.json({ ok: true, evidence: evidenceOutput(evidence) });
  } catch (error) {
    console.error('Evidence view failed:', error);
    return res.status(503).json({ ok: false, error: 'Could not load evidence' });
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

    const owningEvidence = await getDb().collection('evidences').findOne({
      'photos.id': idString,
    });

    const owningClaim =
      claim ||
      (owningEvidence
        ? await getDb().collection('claims').findOne({ caseId: owningEvidence.claimId })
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
    const claim = await getDb().collection('claims').findOne({
      caseId: req.params.id,
      ...(req.auth.company ? {} : { reporter: req.auth.address }),
    });
    if (!claim) {
      return res.status(404).json({ ok: false, error: 'Claim not found' });
    }

    const verified = await verifyTransactionReceipt(txHash);
    const result = await getDb()
      .collection('claims')
      .updateOne(
        { caseId: req.params.id },
        {
          $set: {
            txHash: verified.txHash,
            chainStatus: 'confirmed',
            chainId: verified.chainId,
            chainBlockNumber: verified.blockNumber,
          },
        }
      );
    if (!result.matchedCount) {
      return res.status(404).json({ ok: false, error: 'Claim not found' });
    }
    return res.json({ ok: true, chainStatus: 'confirmed', chainId: verified.chainId });
  } catch (error) {
    console.error('Failed to store claim txHash:', error.message || error);
    if (/Transaction is not confirmed|Configured RPC chain ID/.test(error.message || '')) {
      return res.status(409).json({ ok: false, error: error.message });
    }
    return res.status(500).json({ ok: false, error: 'Failed to store txHash' });
  }
});

app.post('/api/evidences/:id/tx', authenticate, async (req, res) => {
  const { txHash } = req.body || {};

  if (!txHash) {
    return res.status(400).json({ ok: false, error: 'txHash required' });
  }

  try {
    const evidence = await getDb().collection('evidences').findOne({
      evidenceId: req.params.id,
      ...(req.auth.company ? {} : { submittedBy: req.auth.address }),
    });

    if (!evidence) {
      return res.status(404).json({
        ok: false,
        error: 'Evidence not found',
      });
    }

    const verified = await verifyTransactionReceipt(txHash);
    const { contract, provider } = await createContract();

    const transaction = await provider.getTransaction(txHash);
    if (!transaction) {
      return res.status(409).json({
        ok: false,
        error: 'Could not load the confirmed transaction',
      });
    }

    const parsed = contract.interface.parseTransaction({
      data: transaction.data,
      value: transaction.value,
    });

    if (
      parsed?.name !== 'addEvidence' ||
      parsed.args[0] !== evidence.claimId ||
      parsed.args[1] !== evidence.evidenceId
    ) {
      return res.status(409).json({
        ok: false,
        error: 'Transaction does not publish this evidence for its claim',
      });
    }

    const chainClaim = await contract.getClaimByCaseId(evidence.claimId);
    const published = await contract.evidencePublished(evidence.evidenceId);

    if (!chainClaim.exists || !published) {
      return res.status(409).json({
        ok: false,
        error: 'Claim or evidence is not confirmed on-chain',
      });
    }

    await getDb().collection('evidences').updateOne(
      { evidenceId: evidence.evidenceId },
      {
        $set: {
          txHash: verified.txHash,
          chainStatus: 'confirmed',
          chainId: verified.chainId,
          chainBlockNumber: verified.blockNumber,
        },
      }
    );

    await getDb().collection('claims').updateOne(
      { caseId: evidence.claimId },
      {
        $set: {
          status: 'accepted',
          invitationStatus: 'accepted',
          invitationRespondedAt: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    return res.json({
      ok: true,
      chainStatus: 'confirmed',
      chainId: verified.chainId,
    });
  } catch (error) {
    console.error('Failed to confirm evidence transaction:', error);

    return res.status(503).json({
      ok: false,
      error: error.message || 'Could not verify evidence transaction',
    });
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

app.post('/api/claims/:id/publish', authenticate, async (req, res) => {
  try {
    const claim = await getDb().collection('claims').findOne({
      caseId: req.params.id,
    });

    if (!claim) {
      return res.status(404).json({ ok: false, error: 'Claim not found' });
    }

    const wallet = normalizeAddress(req.auth.address);

    if (
      !req.auth.company &&
      wallet !== normalizeAddress(claim.reporter) &&
      wallet !== normalizeAddress(claim.acceptorAddress)
    ) {
      return res.status(403).json({ ok: false, error: 'Not authorized' });
    }

    const { contract } = await createContract();
    const existing = await contract.getClaimByCaseId(claim.caseId);

    if (existing.exists) {
      return res.status(409).json({
        ok: false,
        alreadyOnChain: true,
        error:
          'Claim already exists on-chain; its transaction hash is not recorded here.',
      });
    }

    const published = await submitClaimOnChain({
      caseId: claim.caseId,
      policyId: claim.policyId,
      evidenceHash: claim.evidenceHash,
      acceptor: claim.acceptorAddress,
    });

    await getDb().collection('claims').updateOne(
      { caseId: claim.caseId },
      {
        $set: {
          txHash: published.txHash,
          chainStatus: 'confirmed',
          chainId: published.chainId,
          updatedAt: new Date(),
        },
      }
    );

    return res.json({
      ok: true,
      txHash: published.txHash,
      chainStatus: 'confirmed',
      chainId: published.chainId,
    });
  } catch (error) {
    console.error('Manual claim publishing failed:', error.message || error);

    return res.status(503).json({
      ok: false,
      error: error.message || 'Could not publish claim on-chain',
    });
  }
});