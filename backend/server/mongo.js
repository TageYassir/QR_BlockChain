const { MongoClient, GridFSBucket } = require('mongodb');

const client = new MongoClient(
  process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017'
);

let db;
let bucket;

async function connectMongo() {
  await client.connect();
  db = client.db(process.env.MONGODB_DB || 'qr_blockchain');
  bucket = new GridFSBucket(db, { bucketName: 'evidenceImages' });

  await Promise.all([
    db.collection('claims').createIndex({ caseId: 1 }, { unique: true }),
    db.collection('evidences').createIndex({ evidenceId: 1 }, { unique: true }),
    db.collection('evidences').createIndex({ claimId: 1, createdAt: -1 }),
    db.collection('evidences').createIndex({ submittedBy: 1, createdAt: -1 }),
    db.collection('evidences').createIndex(
      { submittedBy: 1, idempotencyKey: 1 },
      {
        unique: true,
        partialFilterExpression: { idempotencyKey: { $type: 'string' } },
      }
    ),
    db.collection('invitations').createIndex(
      { caseId: 1, acceptorAddress: 1 },
      { unique: true }
    ),
    db.collection('idempotency').createIndex(
      { wallet: 1, key: 1 },
      { unique: true }
    ),
    db.collection('idempotency').createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0 }
    ),
    db.collection('securityEvents').createIndex({ occurredAt: -1 }),
    db.collection('securityEvents').createIndex({ timestamp: -1 }),
    db.collection('authChallenges').createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0 }
    ),
  ]);

  console.log(`Connected to MongoDB database "${db.databaseName}"`);
}

function getDb() {
  if (!db) throw new Error('MongoDB is not connected');
  return db;
}

function getBucket() {
  if (!bucket) throw new Error('MongoDB GridFS is not connected');
  return bucket;
}

module.exports = { connectMongo, getDb, getBucket };