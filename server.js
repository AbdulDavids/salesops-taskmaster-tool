/*
 SalesOps Bridge - Internal service for TaskMaster
 Implements a minimal API designed to match openapi.yaml
 and be easily imported into Gram for MCP usage.
*/

require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { v4: uuidv4 } = require('uuid');

const PORT = process.env.PORT || 3080;
const AUTH_TOKEN = process.env.AUTH_TOKEN || null; // require in prod
const AUTO_COMPLETE = (process.env.AUTO_COMPLETE || 'false').toLowerCase() === 'true';

const DATA_DIR = process.env.DB_DIR || path.join(__dirname, 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'salesops.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS requests (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    created_by TEXT,
    approver TEXT,
    hubspot_id TEXT,
    slack_thread_url TEXT,
    payload TEXT NOT NULL
  )
`);

const insertRequestStmt = db.prepare(`
  INSERT INTO requests (
    id, type, status, created_at, created_by, approver, hubspot_id, slack_thread_url, payload
  ) VALUES (@id, @type, @status, @createdAt, @createdBy, @approver, @hubspotId, @slackThreadUrl, @payload)
`);
const selectRequestStmt = db.prepare('SELECT * FROM requests WHERE id = ?');
const listRequestsStmt = db.prepare('SELECT * FROM requests ORDER BY datetime(created_at) DESC');

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '512kb' }));
app.use(morgan('dev'));
app.use(express.static(path.join(__dirname, 'public')));

function rowToRecord(row) {
  let payload = null;
  try {
    payload = row.payload ? JSON.parse(row.payload) : null;
  } catch (err) {
    payload = null;
  }
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    createdAt: row.created_at,
    createdBy: row.created_by,
    approver: row.approver,
    hubspotId: row.hubspot_id,
    slackThreadUrl: row.slack_thread_url,
    payload,
  };
}

function saveRequest(record) {
  insertRequestStmt.run({
    id: record.id,
    type: record.type,
    status: record.status,
    createdAt: record.createdAt,
    createdBy: record.createdBy,
    approver: record.approver,
    hubspotId: record.hubspotId,
    slackThreadUrl: record.slackThreadUrl,
    payload: JSON.stringify(record.payload || {}),
  });
}

// Utility: auth middleware for protected routes
function requireAuth(req, res, next) {
  const auth = req.headers['authorization'] || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!AUTH_TOKEN) {
    return res.status(500).json({ error: 'Server is not configured with AUTH_TOKEN' });
  }
  if (!token || token !== AUTH_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
}

// Utility: basic validators
function isNonEmptyString(x) {
  return typeof x === 'string' && x.trim().length > 0;
}

function validateUpgradeInput(body) {
  const errors = [];
  if (!isNonEmptyString(body.accountId)) errors.push('accountId is required');
  if (!isNonEmptyString(body.newPlan)) errors.push('newPlan is required');
  if (typeof body.seatDelta !== 'number' || !Number.isInteger(body.seatDelta)) errors.push('seatDelta must be an integer');
  if (body.effectiveDate && isNaN(Date.parse(body.effectiveDate))) errors.push('effectiveDate must be YYYY-MM-DD');
  if (body.slackThreadUrl && !/^https?:\/\//.test(body.slackThreadUrl)) errors.push('slackThreadUrl must be a URL');
  if (body.hubspotId && !isNonEmptyString(body.hubspotId)) errors.push('hubspotId must be a string');
  return errors;
}

function validateTrialExtensionInput(body) {
  const errors = [];
  if (!isNonEmptyString(body.accountId)) errors.push('accountId is required');
  if (typeof body.days !== 'number' || !Number.isInteger(body.days) || body.days < 1 || body.days > 30) errors.push('days must be integer 1..30');
  if (body.slackThreadUrl && !/^https?:\/\//.test(body.slackThreadUrl)) errors.push('slackThreadUrl must be a URL');
  if (body.hubspotId && !isNonEmptyString(body.hubspotId)) errors.push('hubspotId must be a string');
  return errors;
}

function validateFeatureGrantInput(body) {
  const errors = [];
  if (!isNonEmptyString(body.accountId)) errors.push('accountId is required');
  if (!isNonEmptyString(body.featureCode)) errors.push('featureCode is required');
  if (!isNonEmptyString(body.expiresAt) || isNaN(Date.parse(body.expiresAt))) errors.push('expiresAt must be ISO date-time');
  if (body.slackThreadUrl && !/^https?:\/\//.test(body.slackThreadUrl)) errors.push('slackThreadUrl must be a URL');
  if (body.hubspotId && !isNonEmptyString(body.hubspotId)) errors.push('hubspotId must be a string');
  return errors;
}

function buildRequest(type, body, req) {
  const id = `req_${uuidv4().replace(/-/g, '').slice(0, 7)}`;
  const createdAt = new Date().toISOString();
  const requester = req.headers['x-requester'] || req.headers['x-requester-email'] || 'unknown';
  const base = {
    id,
    type,
    status: AUTO_COMPLETE ? 'completed' : 'pending',
    createdAt,
    createdBy: Array.isArray(requester) ? requester[0] : requester,
    approver: null,
    hubspotId: body.hubspotId || null,
    slackThreadUrl: body.slackThreadUrl || null,
    payload: body,
  };
  return base;
}

// Health (unauthenticated)
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Create upgrade request
app.post('/upgrade-requests', requireAuth, (req, res) => {
  const errors = validateUpgradeInput(req.body || {});
  if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });
  const record = buildRequest('upgrade', req.body, req);
  saveRequest(record);
  return res.status(201).json(record);
});

// Create trial extension
app.post('/trial-extensions', requireAuth, (req, res) => {
  const errors = validateTrialExtensionInput(req.body || {});
  if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });
  const record = buildRequest('trial_extension', req.body, req);
  saveRequest(record);
  return res.status(201).json(record);
});

// Create feature grant
app.post('/feature-grants', requireAuth, (req, res) => {
  const errors = validateFeatureGrantInput(req.body || {});
  if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });
  const record = buildRequest('feature_grant', req.body, req);
  saveRequest(record);
  return res.status(201).json(record);
});

// List all requests (simple in-memory dump for dashboard/testing)
app.get('/requests', (req, res) => {
  const rows = listRequestsStmt.all();
  const records = rows.map(rowToRecord);
  return res.json({ count: records.length, data: records });
});

// Get request by id
app.get('/requests/:id', requireAuth, (req, res) => {
  const id = req.params.id;
  const row = selectRequestStmt.get(id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  return res.json(rowToRecord(row));
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`SalesOps Bridge listening on :${PORT}`);
  if (!AUTH_TOKEN) {
    console.warn('WARNING: AUTH_TOKEN not set. Protected endpoints will return 500. Set AUTH_TOKEN to enable.');
  }
});
