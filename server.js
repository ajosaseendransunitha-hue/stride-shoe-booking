'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, hashPassword, verifyPassword, generateBookingCode } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_COOKIE = 'stride_session';
const SESSION_TTL_DAYS = 7;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const VALID_CATEGORIES = new Set(['Running', 'Lifestyle', 'Trail', 'Basketball', 'Formal']);
const VALID_BOOKING_TYPES = new Set(['try_on', 'reserve', 'pickup']);
const VALID_STATUSES = new Set(['pending', 'confirmed', 'completed', 'cancelled']);
const VALID_LOCATIONS = [
  'SoHo Flagship Studio',
  'Downtown Fitting Lounge',
  'Midtown Sneaker Hub'
];

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function getAuthenticatedUser(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  const row = db
    .prepare(`
      SELECT u.id, u.name, u.email, u.role, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
    `)
    .get(token);

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  return { id: row.id, name: row.name, email: row.email, role: row.role, token };
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);
  const cookie = `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_DAYS * 86400}`;
  return { token, cookie };
}

function clearSessionCookie() {
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

function formatShoe(row) {
  const invRows = db
    .prepare('SELECT size, stock FROM shoe_inventory WHERE shoe_id = ? ORDER BY size ASC')
    .all(row.id);
  const inventory = {};
  let totalStock = 0;
  for (const r of invRows) {
    inventory[String(r.size)] = r.stock;
    totalStock += r.stock;
  }
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    category: row.category,
    price: Number(row.price),
    rating: Number(row.rating),
    reviewsCount: Number(row.reviews_count),
    description: row.description,
    features: JSON.parse(row.features),
    colorways: JSON.parse(row.colorways),
    image: row.image,
    badge: row.badge || null,
    active: Boolean(row.active),
    inventory,
    totalStock
  };
}

function formatBooking(row) {
  return {
    id: row.id,
    code: row.code,
    userId: row.user_id,
    shoeId: row.shoe_id,
    shoeName: row.shoe_name || row.shoe_id,
    shoeImage: row.shoe_image || '',
    shoeBrand: row.shoe_brand || '',
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: row.customer_phone,
    size: Number(row.size),
    colorway: row.colorway,
    quantity: Number(row.quantity),
    bookingType: row.booking_type,
    storeLocation: row.store_location,
    bookingDate: row.booking_date,
    timeSlot: row.time_slot,
    totalPrice: Number(row.total_price),
    notes: row.notes || '',
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const method = req.method;

  // Health check
  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, {
      status: 'ok',
      mode: 'fullstack',
      database: 'sqlite',
      locations: VALID_LOCATIONS
    });
  }

  // Auth routes
  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = getAuthenticatedUser(req);
    return sendJson(res, 200, {
      user: user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null
    });
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (name.length < 2) return sendError(res, 400, 'Please enter your full name.');
    if (!isValidEmail(email)) return sendError(res, 400, 'Please enter a valid email address.');
    if (password.length < 6) return sendError(res, 400, 'Password must be at least 6 characters.');

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) return sendError(res, 409, 'An account with that email already exists.');

    const info = db
      .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(name, email, hashPassword(password), 'customer');

    const userId = Number(info.lastInsertRowid);
    const { cookie } = createSession(userId);
    return sendJson(
      res,
      201,
      { user: { id: userId, name, email, role: 'customer' } },
      { 'Set-Cookie': cookie }
    );
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!isValidEmail(email) || !password) {
      return sendError(res, 400, 'Please enter both email and password.');
    }

    const user = db.prepare('SELECT id, name, email, password_hash, role FROM users WHERE email = ?').get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return sendError(res, 401, 'Invalid email or password.');
    }

    const { cookie } = createSession(user.id);
    return sendJson(
      res,
      200,
      { user: { id: user.id, name: user.name, email: user.email, role: user.role } },
      { 'Set-Cookie': cookie }
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const user = getAuthenticatedUser(req);
    if (user) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(user.token);
    }
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
  }

  // Shoes catalog
  if (pathname === '/api/shoes' && method === 'GET') {
    const category = url.searchParams.get('category') || '';
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();
    const sizeFilter = url.searchParams.get('size');
    const maxPrice = Number(url.searchParams.get('maxPrice'));
    const sort = url.searchParams.get('sort') || 'featured';

    let rows = db.prepare('SELECT * FROM shoes WHERE active = 1').all();
    let shoes = rows.map(formatShoe);

    if (category && category !== 'All') {
      shoes = shoes.filter((s) => s.category.toLowerCase() === category.toLowerCase());
    }
    if (search) {
      shoes = shoes.filter(
        (s) =>
          s.name.toLowerCase().includes(search) ||
          s.brand.toLowerCase().includes(search) ||
          s.category.toLowerCase().includes(search) ||
          s.description.toLowerCase().includes(search)
      );
    }
    if (sizeFilter) {
      shoes = shoes.filter((s) => Number(s.inventory[String(sizeFilter)] || 0) > 0);
    }
    if (Number.isFinite(maxPrice) && maxPrice > 0) {
      shoes = shoes.filter((s) => s.price <= maxPrice);
    }

    switch (sort) {
      case 'price_asc':
        shoes.sort((a, b) => a.price - b.price);
        break;
      case 'price_desc':
        shoes.sort((a, b) => b.price - a.price);
        break;
      case 'rating':
        shoes.sort((a, b) => b.rating - a.rating || b.reviewsCount - a.reviewsCount);
        break;
      default: {
        const orderMap = new Map(rows.map((r) => [r.id, r.featured_rank]));
        shoes.sort((a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999));
      }
    }

    return sendJson(res, 200, { shoes });
  }

  const shoeMatch = pathname.match(/^\/api\/shoes\/([a-zA-Z0-9-]+)$/);
  if (shoeMatch && method === 'GET') {
    const row = db.prepare('SELECT * FROM shoes WHERE id = ? AND active = 1').get(shoeMatch[1]);
    if (!row) return sendError(res, 404, 'Shoe not found.');
    return sendJson(res, 200, { shoe: formatShoe(row) });
  }

  // Bookings
  if (pathname === '/api/bookings' && method === 'GET') {
    const user = getAuthenticatedUser(req);
    const lookupCode = (url.searchParams.get('code') || '').trim().toUpperCase();
    const lookupEmail = (url.searchParams.get('email') || '').trim().toLowerCase();
    const scope = url.searchParams.get('scope') || '';

    const baseSelect = `
      SELECT b.*, s.name AS shoe_name, s.image AS shoe_image, s.brand AS shoe_brand
      FROM bookings b
      JOIN shoes s ON s.id = b.shoe_id
    `;

    if (lookupCode) {
      const params = lookupEmail ? [lookupCode, lookupEmail] : [lookupCode];
      const where = lookupEmail ? 'WHERE b.code = ? AND b.customer_email = ?' : 'WHERE b.code = ?';
      const rows = db.prepare(`${baseSelect} ${where} ORDER BY b.created_at DESC`).all(...params);
      return sendJson(res, 200, { bookings: rows.map(formatBooking) });
    }

    if (!user) {
      return sendJson(res, 200, { bookings: [] });
    }

    if (user.role === 'admin' && scope === 'all') {
      const rows = db.prepare(`${baseSelect} ORDER BY b.created_at DESC`).all();
      return sendJson(res, 200, { bookings: rows.map(formatBooking) });
    }

    const rows = db
      .prepare(`${baseSelect} WHERE b.user_id = ? OR b.customer_email = ? ORDER BY b.created_at DESC`)
      .all(user.id, user.email);
    return sendJson(res, 200, { bookings: rows.map(formatBooking) });
  }

  if (pathname === '/api/bookings' && method === 'POST') {
    const user = getAuthenticatedUser(req);
    const body = await readJsonBody(req);

    const shoeId = String(body.shoeId || '').trim();
    const customerName = String(body.customerName || (user ? user.name : '')).trim();
    const customerEmail = String(body.customerEmail || (user ? user.email : '')).trim().toLowerCase();
    const customerPhone = String(body.customerPhone || '').trim();
    const size = Number(body.size);
    const colorway = String(body.colorway || '').trim();
    const quantity = Number(body.quantity || 1);
    const bookingType = String(body.bookingType || 'try_on');
    const storeLocation = String(body.storeLocation || VALID_LOCATIONS[0]);
    const bookingDate = String(body.bookingDate || '').trim();
    const timeSlot = String(body.timeSlot || '').trim();
    const notes = String(body.notes || '').trim().slice(0, 400);

    if (!shoeId) return sendError(res, 400, 'Please choose a shoe model.');
    if (customerName.length < 2) return sendError(res, 400, 'Please enter your full name.');
    if (!isValidEmail(customerEmail)) return sendError(res, 400, 'Please enter a valid email address.');
    if (customerPhone.length < 7) return sendError(res, 400, 'Please enter a valid phone number.');
    if (!Number.isFinite(size) || size < 5 || size > 15) return sendError(res, 400, 'Please select a valid US shoe size.');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) return sendError(res, 400, 'Quantity must be between 1 and 5.');
    if (!VALID_BOOKING_TYPES.has(bookingType)) return sendError(res, 400, 'Invalid booking type.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) return sendError(res, 400, 'Please select a valid booking date.');
    if (!timeSlot) return sendError(res, 400, 'Please select a preferred time slot.');

    const initialStatus = bookingType === 'try_on' ? 'confirmed' : 'pending';
    let createdBooking;

    try {
      db.exec('BEGIN IMMEDIATE');
      const shoe = db.prepare('SELECT * FROM shoes WHERE id = ? AND active = 1').get(shoeId);
      if (!shoe) {
        db.exec('ROLLBACK');
        return sendError(res, 404, 'Selected shoe was not found.');
      }

      const inv = db.prepare('SELECT stock FROM shoe_inventory WHERE shoe_id = ? AND size = ?').get(shoeId, size);
      if (!inv || inv.stock < quantity) {
        db.exec('ROLLBACK');
        return sendError(
          res,
          409,
          `Sorry, only ${inv ? inv.stock : 0} pair(s) of US ${size} are currently available.`
        );
      }

      db.prepare('UPDATE shoe_inventory SET stock = stock - ? WHERE shoe_id = ? AND size = ?').run(
        quantity,
        shoeId,
        size
      );

      let code = generateBookingCode();
      while (db.prepare('SELECT 1 FROM bookings WHERE code = ?').get(code)) {
        code = generateBookingCode();
      }

      const totalPrice = Number(shoe.price) * quantity;
      const safeColorway = colorway || JSON.parse(shoe.colorways)[0]?.name || 'Standard';

      const info = db
        .prepare(`
          INSERT INTO bookings (
            code, user_id, shoe_id, customer_name, customer_email, customer_phone,
            size, colorway, quantity, booking_type, store_location, booking_date,
            time_slot, total_price, notes, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          code,
          user ? user.id : null,
          shoeId,
          customerName,
          customerEmail,
          customerPhone,
          size,
          safeColorway,
          quantity,
          bookingType,
          storeLocation,
          bookingDate,
          timeSlot,
          totalPrice,
          notes,
          initialStatus
        );

      const row = db
        .prepare(`
          SELECT b.*, s.name AS shoe_name, s.image AS shoe_image, s.brand AS shoe_brand
          FROM bookings b
          JOIN shoes s ON s.id = b.shoe_id
          WHERE b.id = ?
        `)
        .get(Number(info.lastInsertRowid));
      createdBooking = formatBooking(row);
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }

    return sendJson(res, 201, { booking: createdBooking });
  }

  const bookingMatch = pathname.match(/^\/api\/bookings\/(\d+)$/);
  if (bookingMatch && method === 'PATCH') {
    const bookingId = Number(bookingMatch[1]);
    const user = getAuthenticatedUser(req);
    const body = await readJsonBody(req);

    const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
    if (!existing) return sendError(res, 404, 'Booking not found.');

    const lookupCode = String(body.code || '').trim().toUpperCase();
    const isAdmin = user && user.role === 'admin';
    const isOwner = user && (existing.user_id === user.id || existing.customer_email.toLowerCase() === user.email.toLowerCase());
    const hasCodeMatch = lookupCode && lookupCode === existing.code;

    if (!isAdmin && !isOwner && !hasCodeMatch) {
      return sendError(res, 403, 'You do not have permission to modify this booking.');
    }

    let nextStatus = existing.status;
    let nextDate = existing.booking_date;
    let nextSlot = existing.time_slot;

    if (body.bookingDate !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.bookingDate))) {
        return sendError(res, 400, 'Invalid date format.');
      }
      nextDate = String(body.bookingDate);
    }
    if (body.timeSlot !== undefined && String(body.timeSlot).trim()) {
      nextSlot = String(body.timeSlot).trim();
    }
    if (body.status !== undefined) {
      const requested = String(body.status);
      if (!VALID_STATUSES.has(requested)) return sendError(res, 400, 'Invalid booking status.');
      if (!isAdmin && requested !== 'cancelled') {
        return sendError(res, 403, 'Only admins can set this booking status.');
      }
      nextStatus = requested;
    }

    let updated;
    try {
      db.exec('BEGIN IMMEDIATE');
      if (existing.status !== 'cancelled' && nextStatus === 'cancelled') {
        db.prepare('UPDATE shoe_inventory SET stock = stock + ? WHERE shoe_id = ? AND size = ?').run(
          existing.quantity,
          existing.shoe_id,
          existing.size
        );
      } else if (existing.status === 'cancelled' && nextStatus !== 'cancelled') {
        const inv = db
          .prepare('SELECT stock FROM shoe_inventory WHERE shoe_id = ? AND size = ?')
          .get(existing.shoe_id, existing.size);
        if (!inv || inv.stock < existing.quantity) {
          db.exec('ROLLBACK');
          return sendError(res, 409, 'Not enough stock left to reopen this booking.');
        }
        db.prepare('UPDATE shoe_inventory SET stock = stock - ? WHERE shoe_id = ? AND size = ?').run(
          existing.quantity,
          existing.shoe_id,
          existing.size
        );
      }

      db.prepare(`
        UPDATE bookings
        SET status = ?, booking_date = ?, time_slot = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(nextStatus, nextDate, nextSlot, bookingId);

      const row = db
        .prepare(`
          SELECT b.*, s.name AS shoe_name, s.image AS shoe_image, s.brand AS shoe_brand
          FROM bookings b
          JOIN shoes s ON s.id = b.shoe_id
          WHERE b.id = ?
        `)
        .get(bookingId);
      updated = formatBooking(row);
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }

    return sendJson(res, 200, { booking: updated });
  }

  // Admin endpoints
  if (pathname.startsWith('/api/admin/')) {
    const user = getAuthenticatedUser(req);
    if (!user || user.role !== 'admin') {
      return sendError(res, 403, 'Admin access required.');
    }

    if (pathname === '/api/admin/stats' && method === 'GET') {
      const totals = db
        .prepare(`
          SELECT
            COUNT(*) AS totalBookings,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pendingBookings,
            SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmedBookings,
            SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completedBookings,
            SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelledBookings,
            COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_price ELSE 0 END), 0) AS revenueReserved
          FROM bookings
        `)
        .get();
      const shoeCount = db.prepare('SELECT COUNT(*) AS count FROM shoes WHERE active = 1').get().count;
      const lowStockCount = db.prepare('SELECT COUNT(*) AS count FROM shoe_inventory WHERE stock <= 1').get().count;
      return sendJson(res, 200, {
        stats: {
          totalBookings: Number(totals.totalBookings || 0),
          pendingBookings: Number(totals.pendingBookings || 0),
          confirmedBookings: Number(totals.confirmedBookings || 0),
          completedBookings: Number(totals.completedBookings || 0),
          cancelledBookings: Number(totals.cancelledBookings || 0),
          revenueReserved: Number(totals.revenueReserved || 0),
          activeShoes: Number(shoeCount || 0),
          lowStockSizes: Number(lowStockCount || 0)
        }
      });
    }

    if (pathname === '/api/admin/shoes' && method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const brand = String(body.brand || 'STRIDE Lab').trim();
      const category = String(body.category || 'Lifestyle').trim();
      const price = Number(body.price);
      const description = String(body.description || 'Limited studio release available for fitting and reservation.').trim();
      const colorName = String(body.colorName || 'Studio Core').trim();
      const colorHex = /^#[0-9a-fA-F]{6}$/.test(String(body.colorHex || '')) ? String(body.colorHex) : '#1e1f22';
      const image = String(body.image || 'images/metro-low.jpg').trim();
      const initialStock = Math.max(0, Math.min(50, Math.floor(Number(body.initialStock ?? 4))));

      if (name.length < 2) return sendError(res, 400, 'Please enter a shoe name.');
      if (!VALID_CATEGORIES.has(category)) return sendError(res, 400, 'Invalid category.');
      if (!Number.isFinite(price) || price <= 0) return sendError(res, 400, 'Price must be greater than 0.');

      const id = `${slugify(name)}-${crypto.randomBytes(2).toString('hex')}`;
      const features = ['In-store fitting available', 'Premium upper construction', '30-day wear guarantee'];
      const colorways = [{ name: colorName, hex: colorHex }];

      db.prepare(`
        INSERT INTO shoes (id, name, brand, category, price, rating, reviews_count, description, features, colorways, image, badge, featured_rank)
        VALUES (?, ?, ?, ?, ?, 4.8, 1, ?, ?, ?, ?, 'New Drop', 50)
      `).run(id, name, brand, category, price, description, JSON.stringify(features), JSON.stringify(colorways), image);

      const insertInv = db.prepare('INSERT INTO shoe_inventory (shoe_id, size, stock) VALUES (?, ?, ?)');
      for (const size of [6, 7, 8, 9, 10, 11, 12, 13]) {
        insertInv.run(id, size, initialStock);
      }

      const row = db.prepare('SELECT * FROM shoes WHERE id = ?').get(id);
      return sendJson(res, 201, { shoe: formatShoe(row) });
    }

    const invMatch = pathname.match(/^\/api\/admin\/shoes\/([a-zA-Z0-9-]+)\/inventory$/);
    if (invMatch && method === 'PATCH') {
      const shoeId = invMatch[1];
      const body = await readJsonBody(req);
      const size = Number(body.size);
      const stock = Number(body.stock);

      if (!Number.isFinite(size) || !Number.isInteger(stock) || stock < 0 || stock > 200) {
        return sendError(res, 400, 'Invalid size or stock quantity.');
      }

      const shoe = db.prepare('SELECT id FROM shoes WHERE id = ?').get(shoeId);
      if (!shoe) return sendError(res, 404, 'Shoe not found.');

      db.prepare(`
        INSERT INTO shoe_inventory (shoe_id, size, stock) VALUES (?, ?, ?)
        ON CONFLICT(shoe_id, size) DO UPDATE SET stock = excluded.stock
      `).run(shoeId, size, stock);

      const updated = db.prepare('SELECT * FROM shoes WHERE id = ?').get(shoeId);
      return sendJson(res, 200, { shoe: formatShoe(updated) });
    }
  }

  return sendError(res, 404, 'API endpoint not found.');
}

function serveStatic(req, res, pathname) {
  let relativePath = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
  const safePath = path.normalize(path.join(PUBLIC_DIR, relativePath));

  if (!safePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  let filePath = safePath;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (!path.extname(relativePath)) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=3600';

  res.writeHead(200, {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': cacheControl
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      return await handleApi(req, res, url);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendError(res, 405, 'Method not allowed');
    }
    return serveStatic(req, res, url.pathname);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[STRIDE Server Error]', err);
    return sendError(res, status, status >= 500 ? 'Internal server error.' : err.message);
  }
});

server.listen(PORT, () => {
  console.log(`\n  STRIDE Shoe Booking Server running at http://localhost:${PORT}`);
  console.log('  Database: SQLite (data/stride.db)');
  console.log('  Demo Customer: alex@stride.store / Stride@123');
  console.log('  Demo Admin:    admin@stride.store / Admin@123\n');
});
