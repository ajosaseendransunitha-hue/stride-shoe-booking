'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'stride.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function generateBookingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `STR-${suffix}`;
}

function futureDateISO(daysAhead) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer', 'admin')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS shoes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL NOT NULL CHECK(price >= 0),
      rating REAL NOT NULL DEFAULT 4.7,
      reviews_count INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL,
      features TEXT NOT NULL,
      colorways TEXT NOT NULL,
      image TEXT NOT NULL,
      badge TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      featured_rank INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shoe_inventory (
      shoe_id TEXT NOT NULL,
      size REAL NOT NULL,
      stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
      PRIMARY KEY (shoe_id, size),
      FOREIGN KEY (shoe_id) REFERENCES shoes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      user_id INTEGER,
      shoe_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL COLLATE NOCASE,
      customer_phone TEXT NOT NULL,
      size REAL NOT NULL,
      colorway TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity >= 1 AND quantity <= 5),
      booking_type TEXT NOT NULL CHECK(booking_type IN ('try_on', 'reserve', 'pickup')),
      store_location TEXT NOT NULL,
      booking_date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      total_price REAL NOT NULL CHECK(total_price >= 0),
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('pending', 'confirmed', 'completed', 'cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (shoe_id) REFERENCES shoes(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_email ON bookings(customer_email);
    CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  `);
}

const SEED_SHOES = [
  {
    id: 'aero-pulse',
    name: 'Aero Pulse Carbon',
    brand: 'STRIDE Lab',
    category: 'Running',
    price: 189,
    rating: 4.9,
    reviews_count: 342,
    description:
      'Engineered with a dual-density supercritical foam midsole and full-length carbon plate for effortless race-day propulsion and everyday tempo miles.',
    features: ['Engineered mono-mesh upper', 'Full-length carbon propulsion plate', '8mm heel-to-toe drop', 'Weight: 218g (US 9)'],
    colorways: [
      { name: 'Chalk / Vermilion', hex: '#d94f2b' },
      { name: 'Graphite / Ice', hex: '#383b42' },
      { name: 'Triple Ivory', hex: '#e8e4dc' }
    ],
    image: 'images/aero-pulse.jpg',
    badge: 'New Drop',
    featured_rank: 1,
    inventory: { 6: 2, 7: 4, 8: 6, 9: 5, 10: 2, 11: 3, 12: 1, 13: 2 }
  },
  {
    id: 'metro-low',
    name: 'Metro Court Low',
    brand: 'Atelier K',
    category: 'Lifestyle',
    price: 165,
    rating: 4.8,
    reviews_count: 289,
    description:
      'Supple Italian calfskin leather paired with a hand-stitched honey gum cupsole and forest suede heel tab. Built to soften beautifully with every wear.',
    features: ['Full-grain calfskin leather', 'Natural honey gum cupsole', 'Padded leather-lined collar', 'Removable Ortholite insole'],
    colorways: [
      { name: 'Cream / Forest Gum', hex: '#2e5945' },
      { name: 'Obsidian / Sail', hex: '#1e1f22' },
      { name: 'Warm Sand', hex: '#c8b69e' }
    ],
    image: 'images/metro-low.jpg',
    badge: 'Bestseller',
    featured_rank: 2,
    inventory: { 6: 3, 7: 5, 8: 4, 9: 6, 10: 4, 11: 2, 12: 0, 13: 1 }
  },
  {
    id: 'apex-court',
    name: 'Apex Court High',
    brand: 'Veloce',
    category: 'Basketball',
    price: 195,
    rating: 4.8,
    reviews_count: 167,
    description:
      'Explosive lateral lockdown meets responsive forefoot cushioning. Sculpted ankle support and herringbone court traction built for full-court intensity.',
    features: ['Forefoot Air-return pod', 'Internal TPU midfoot shank', 'Multi-axis herringbone rubber', 'Weight: 372g (US 9)'],
    colorways: [
      { name: 'Obsidian / Crimson', hex: '#b62828' },
      { name: 'Triple Chalk', hex: '#e5e2dc' }
    ],
    image: 'images/apex-court.jpg',
    badge: 'New Drop',
    featured_rank: 3,
    inventory: { 6: 1, 7: 2, 8: 3, 9: 5, 10: 4, 11: 5, 12: 3, 13: 2 }
  },
  {
    id: 'carbon-proto',
    name: 'STRIDE Proto 04',
    brand: 'STRIDE Lab',
    category: 'Running',
    price: 229,
    rating: 4.9,
    reviews_count: 128,
    description:
      'Limited studio edition from our flagship campaign. Ultralight ripstop upper paired with dual-chamber nitrogen foam tuned for fast city miles.',
    features: ['Numbered studio edition', 'Dual-chamber nitrogen midsole', 'Reflective heel counter', 'Weight: 204g (US 9)'],
    colorways: [
      { name: 'Bone / Vermilion', hex: '#d94f2b' },
      { name: 'Charcoal / Slate', hex: '#2f3237' }
    ],
    image: 'images/hero-sneaker.jpg',
    badge: 'Limited',
    featured_rank: 4,
    inventory: { 6: 0, 7: 2, 8: 3, 9: 3, 10: 2, 11: 1, 12: 1, 13: 0 }
  },
  {
    id: 'nova-slip',
    name: 'Nova Knit Slip',
    brand: 'Veloce',
    category: 'Lifestyle',
    price: 118,
    rating: 4.6,
    reviews_count: 276,
    description:
      'Architectural recovery slip-on woven from recycled yarn over a contoured bio-foam sole. Zero laces, featherweight bounce, instant studio-to-street ease.',
    features: ['3D recycled stretch knit', 'Machine-washable footbed', 'Ergonomic arch cradle', 'Weight: 185g (US 9)'],
    colorways: [
      { name: 'Stone / Chalk', hex: '#a49f96' },
      { name: 'Basalt Black', hex: '#262626' }
    ],
    image: 'images/nova-slip.jpg',
    badge: null,
    featured_rank: 5,
    inventory: { 6: 5, 7: 6, 8: 5, 9: 4, 10: 5, 11: 3, 12: 2, 13: 1 }
  },
  {
    id: 'kensington-derby',
    name: 'Kensington Commuter',
    brand: 'Atelier K',
    category: 'Formal',
    price: 235,
    rating: 4.9,
    reviews_count: 112,
    description:
      'Boardroom poise with sneaker comfort. Full-grain matte black derby built on a cushioned storm-welted micro-lug outsole designed for city miles.',
    features: ['Goodyear-inspired storm welt', 'Full-grain matte box calf', 'Cushioned cork & memory bed', 'Weather-ready micro-lug sole'],
    colorways: [
      { name: 'Matte Black', hex: '#181818' },
      { name: 'Deep Oxblood', hex: '#4a2325' }
    ],
    image: 'images/kensington-derby.jpg',
    badge: 'Staff Pick',
    featured_rank: 6,
    inventory: { 6: 1, 7: 2, 8: 4, 9: 3, 10: 3, 11: 2, 12: 1, 13: 1 }
  }
];

function seedIfEmpty() {
  const shoeCount = db.prepare('SELECT COUNT(*) AS count FROM shoes').get().count;
  if (shoeCount === 0) {
    const insertShoe = db.prepare(`
      INSERT INTO shoes (id, name, brand, category, price, rating, reviews_count, description, features, colorways, image, badge, featured_rank)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertInv = db.prepare(`
      INSERT INTO shoe_inventory (shoe_id, size, stock) VALUES (?, ?, ?)
    `);

    for (const s of SEED_SHOES) {
      insertShoe.run(
        s.id,
        s.name,
        s.brand,
        s.category,
        s.price,
        s.rating,
        s.reviews_count,
        s.description,
        JSON.stringify(s.features),
        JSON.stringify(s.colorways),
        s.image,
        s.badge,
        s.featured_rank
      );
      for (const [size, stock] of Object.entries(s.inventory)) {
        insertInv.run(s.id, Number(size), Number(stock));
      }
    }
  }

  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)
    `);
    const adminInfo = insertUser.run('Maya Lin (Admin)', 'admin@stride.store', hashPassword('Admin@123'), 'admin');
    const custInfo = insertUser.run('Alex Rivera', 'alex@stride.store', hashPassword('Stride@123'), 'customer');

    const bookingCount = db.prepare('SELECT COUNT(*) AS count FROM bookings').get().count;
    if (bookingCount === 0 && adminInfo && custInfo) {
      const insertBooking = db.prepare(`
        INSERT INTO bookings (
          code, user_id, shoe_id, customer_name, customer_email, customer_phone,
          size, colorway, quantity, booking_type, store_location, booking_date,
          time_slot, total_price, notes, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      insertBooking.run(
        'STR-4821AX',
        Number(custInfo.lastInsertRowid),
        'aero-pulse',
        'Alex Rivera',
        'alex@stride.store',
        '+1 555-0148',
        9,
        'Chalk / Vermilion',
        1,
        'try_on',
        'SoHo Flagship Studio',
        futureDateISO(2),
        '14:00',
        189,
        'Interested in comparing US 9 and 9.5 fit.',
        'confirmed'
      );
      insertBooking.run(
        'STR-7392KP',
        Number(custInfo.lastInsertRowid),
        'metro-low',
        'Alex Rivera',
        'alex@stride.store',
        '+1 555-0148',
        9,
        'Cream / Forest Gum',
        1,
        'reserve',
        'Downtown Fitting Lounge',
        futureDateISO(4),
        '11:30',
        165,
        'Holding pair for weekend pickup.',
        'pending'
      );
      insertBooking.run(
        'STR-1954MN',
        Number(custInfo.lastInsertRowid),
        'kensington-derby',
        'Alex Rivera',
        'alex@stride.store',
        '+1 555-0148',
        10,
        'Matte Black',
        1,
        'pickup',
        'Midtown Sneaker Hub',
        futureDateISO(-3),
        '16:00',
        235,
        '',
        'completed'
      );
    }
  }
}

initSchema();
seedIfEmpty();

module.exports = {
  db,
  DB_PATH,
  hashPassword,
  verifyPassword,
  generateBookingCode
};
