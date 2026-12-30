'use strict';

const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const pino = require('pino');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require('@whiskeysockets/baileys');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const ADMIN_SECRET_KEY = process.env.ADMIN_SECRET_KEY;
const AUTH_BASE_DIR = path.resolve(process.env.AUTH_BASE_DIR || './auth_sessions');
const logger = pino({ level: process.env.LOG_LEVEL || 'warn' });
const sessions = new Map();

if (!ADMIN_SECRET_KEY || ADMIN_SECRET_KEY.length < 24) {
  console.error('Set ADMIN_SECRET_KEY to a random secret of at least 24 characters.');
  process.exit(1);
}

fs.mkdirSync(AUTH_BASE_DIR, { recursive: true });

app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: '32kb' }));
app.use(rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: true, legacyHeaders: false }));

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

function requireAdmin(req, res, next) {
  const supplied = req.get('x-admin-key') || '';
  if (!safeEqual(supplied, ADMIN_SECRET_KEY)) {
    return res.status(401).json({ error: 'অনুমোদন ব্যর্থ। Admin key সঠিক দিন।' });
  }
  next();
}

function validId(id) {
  return /^[a-f0-9-]{36}$/i.test(String(id || ''));
}

function publicSession(s) {
  return {
    id: s.id,
    name: s.name,
    status: s.status,
    phone: s.phone || null,
    qrAvailable: Boolean(s.qrDataUrl),
    updatedAt: s.updatedAt
  };
}

async function startSession(id, name) {
  const dir = path.join(AUTH_BASE_DIR, id);
  fs.mkdirSync(dir, { recursive: true });

  const existing = sessions.get(id);
  if (existing?.socket) {
    try { existing.socket.end(undefined); } catch (_) {}
  }

  const state = {
    id, name, status: 'connecting', phone: null,
    qrDataUrl: null, qrRaw: null, updatedAt: new Date().toISOString(),
    socket: null, reconnectTimer: null, manuallyStopped: false
  };
  sessions.set(id, state);

  const { state: authState, saveCreds } = await useMultiFileAuthState(dir);
  const socket = makeWASocket({
    auth: authState,
    logger: logger.child({ session: id }),
    printQRInTerminal: false,
    browser: ['Santa Akter', 'Chrome', '120.0.0'],
    markOnlineOnConnect: false,
    syncFullHistory: false
  });
  state.socket = socket;

  socket.ev.on('creds.update', saveCreds);
  socket.ev.on('connection.update', async (update) => {
    if (sessions.get(id) !== state) return;
    if (update.qr) {
      state.qrRaw = update.qr;
      try { state.qrDataUrl = await QRCode.toDataURL(update.qr, { width: 280, margin: 2 }); }
      catch (err) { logger.error({ err, id }, 'QR rendering failed'); }
      state.status = 'scan_qr';
      state.updatedAt = new Date().toISOString();
    }
    if (update.connection === 'connecting') {
      state.status = 'connecting';
      state.updatedAt = new Date().toISOString();
    }
    if (update.connection === 'open') {
      state.status = 'connected';
      state.qrDataUrl = null;
      state.qrRaw = null;
      state.phone = socket.user?.id?.split(':')[0] || null;
      state.updatedAt = new Date().toISOString();
    }
    if (update.connection === 'close') {
      const code = update.lastDisconnect?.error?.output?.statusCode;
      state.updatedAt = new Date().toISOString();
      state.qrDataUrl = null;
      state.qrRaw = null;
      if (state.manuallyStopped || code === DisconnectReason.loggedOut) {
        state.status = 'logged_out';
        state.socket = null;
      } else {
        state.status = 'disconnected';
        state.socket = null;
        // Reconnect only for temporary network/server disconnects.
        state.reconnectTimer = setTimeout(() => {
          if (sessions.get(id) === state && !state.manuallyStopped) {
            startSession(id, name).catch(err => logger.error({ err, id }, 'Reconnect failed'));
          }
        }, 5000);
        state.reconnectTimer.unref?.();
      }
    }
  });

  return state;
}

app.get('/health', (_req, res) => res.json({ ok: true, service: 'Santa Akter QR System' }));
app.use('/api', requireAdmin);

app.get('/api/sessions', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ sessions: [...sessions.values()].map(publicSession) });
});

app.post('/api/sessions', async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: 'অ্যাকাউন্টের একটি নাম দিন।' });
  if (sessions.size >= Number(process.env.MAX_SESSIONS || 5)) {
    return res.status(409).json({ error: 'সর্বোচ্চ Session সীমা পূর্ণ হয়েছে।' });
  }
  const id = crypto.randomUUID();
  try {
    const s = await startSession(id, name);
    res.set('Cache-Control', 'no-store');
    res.status(201).json({ session: publicSession(s) });
  } catch (err) {
    logger.error({ err, id }, 'Session start failed');
    sessions.delete(id);
    res.status(500).json({ error: 'Session শুরু করা যায়নি। সার্ভার লগ পরীক্ষা করুন।' });
  }
});

app.get('/api/sessions/:id/qr', (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid session ID' });
  const s = sessions.get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Session পাওয়া যায়নি।' });
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({ status: s.status, qrDataUrl: s.qrDataUrl });
});

app.post('/api/sessions/:id/logout', async (req, res) => {
  const id = req.params.id;
  if (!validId(id)) return res.status(400).json({ error: 'Invalid session ID' });
  const s = sessions.get(id);
  if (!s) return res.status(404).json({ error: 'Session পাওয়া যায়নি।' });
  s.manuallyStopped = true;
  if (s.reconnectTimer) clearTimeout(s.reconnectTimer);
  try { await s.socket?.logout(); } catch (_) {}
  sessions.delete(id);
  fs.rmSync(path.join(AUTH_BASE_DIR, id), { recursive: true, force: true });
  res.json({ ok: true });
});

app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  maxAge: '5m',
  setHeaders(res) { res.setHeader('X-Content-Type-Options', 'nosniff'); }
}));

app.listen(PORT, HOST, () => {
  console.log(`Santa Akter QR System listening on ${HOST}:${PORT}`);
  // Restore saved sessions after a process restart.
  for (const entry of fs.readdirSync(AUTH_BASE_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || !validId(entry.name)) continue;
    startSession(entry.name, `WhatsApp ${entry.name.slice(0, 6)}`)
      .catch(err => logger.error({ err, id: entry.name }, 'Session restore failed'));
  }
});
