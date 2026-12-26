// Dual-mode API client:
// - Uses the real Node.js + SQLite REST API when served by server.js
// - Seamlessly falls back to a localStorage database when hosted statically on GitHub Pages

const STORAGE_KEY = 'stride_demo_db_v1';
const SESSION_KEY = 'stride_demo_session_v1';

const isKnownStaticHost =
  window.location.protocol === 'file:' ||
  window.location.hostname.endsWith('.github.io') ||
  window.location.hostname.endsWith('.pages.dev') ||
  window.location.hostname.endsWith('.netlify.app');

function futureDateISO(daysAhead) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

function generateBookingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `STR-${suffix}`;
}

export const DEFAULT_SHOES = [
  {
    id: 'aero-pulse',
    name: 'Aero Pulse Carbon',
    brand: 'STRIDE Lab',
    category: 'Running',
    price: 189,
    rating: 4.9,
    reviewsCount: 342,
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
    active: true,
    inventory: { 6: 2, 7: 4, 8: 6, 9: 5, 10: 2, 11: 3, 12: 1, 13: 2 }
  },
  {
    id: 'metro-low',
    name: 'Metro Court Low',
    brand: 'Atelier K',
    category: 'Lifestyle',
    price: 165,
    rating: 4.8,
    reviewsCount: 289,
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
    active: true,
    inventory: { 6: 3, 7: 5, 8: 4, 9: 6, 10: 4, 11: 2, 12: 0, 13: 1 }
  },
  {
    id: 'apex-court',
    name: 'Apex Court High',
    brand: 'Veloce',
    category: 'Basketball',
    price: 195,
    rating: 4.8,
    reviewsCount: 167,
    description:
      'Explosive lateral lockdown meets responsive forefoot cushioning. Sculpted ankle support and herringbone court traction built for full-court intensity.',
    features: ['Forefoot Air-return pod', 'Internal TPU midfoot shank', 'Multi-axis herringbone rubber', 'Weight: 372g (US 9)'],
    colorways: [
      { name: 'Obsidian / Crimson', hex: '#b62828' },
      { name: 'Triple Chalk', hex: '#e5e2dc' }
    ],
    image: 'images/apex-court.jpg',
    badge: 'New Drop',
    active: true,
    inventory: { 6: 1, 7: 2, 8: 3, 9: 5, 10: 4, 11: 5, 12: 3, 13: 2 }
  },
  {
    id: 'carbon-proto',
    name: 'STRIDE Proto 04',
    brand: 'STRIDE Lab',
    category: 'Running',
    price: 229,
    rating: 4.9,
    reviewsCount: 128,
    description:
      'Limited studio edition from our flagship campaign. Ultralight ripstop upper paired with dual-chamber nitrogen foam tuned for fast city miles.',
    features: ['Numbered studio edition', 'Dual-chamber nitrogen midsole', 'Reflective heel counter', 'Weight: 204g (US 9)'],
    colorways: [
      { name: 'Bone / Vermilion', hex: '#d94f2b' },
      { name: 'Charcoal / Slate', hex: '#2f3237' }
    ],
    image: 'images/hero-sneaker.jpg',
    badge: 'Limited',
    active: true,
    inventory: { 6: 0, 7: 2, 8: 3, 9: 3, 10: 2, 11: 1, 12: 1, 13: 0 }
  },
  {
    id: 'nova-slip',
    name: 'Nova Knit Slip',
    brand: 'Veloce',
    category: 'Lifestyle',
    price: 118,
    rating: 4.6,
    reviewsCount: 276,
    description:
      'Architectural recovery slip-on woven from recycled yarn over a contoured bio-foam sole. Zero laces, featherweight bounce, instant studio-to-street ease.',
    features: ['3D recycled stretch knit', 'Machine-washable footbed', 'Ergonomic arch cradle', 'Weight: 185g (US 9)'],
    colorways: [
      { name: 'Stone / Chalk', hex: '#a49f96' },
      { name: 'Basalt Black', hex: '#262626' }
    ],
    image: 'images/nova-slip.jpg',
    badge: null,
    active: true,
    inventory: { 6: 5, 7: 6, 8: 5, 9: 4, 10: 5, 11: 3, 12: 2, 13: 1 }
  },
  {
    id: 'kensington-derby',
    name: 'Kensington Commuter',
    brand: 'Atelier K',
    category: 'Formal',
    price: 235,
    rating: 4.9,
    reviewsCount: 112,
    description:
      'Boardroom poise with sneaker comfort. Full-grain matte black derby built on a cushioned storm-welted micro-lug outsole designed for city miles.',
    features: ['Goodyear-inspired storm welt', 'Full-grain matte box calf', 'Cushioned cork & memory bed', 'Weather-ready micro-lug sole'],
    colorways: [
      { name: 'Matte Black', hex: '#181818' },
      { name: 'Deep Oxblood', hex: '#4a2325' }
    ],
    image: 'images/kensington-derby.jpg',
    badge: 'Staff Pick',
    active: true,
    inventory: { 6: 1, 7: 2, 8: 4, 9: 3, 10: 3, 11: 2, 12: 1, 13: 1 }
  }
];

function buildInitialDemoState() {
  return {
    users: [
      { id: 1, name: 'Maya Lin (Admin)', email: 'admin@stride.store', password: 'Admin@123', role: 'admin' },
      { id: 2, name: 'Alex Rivera', email: 'alex@stride.store', password: 'Stride@123', role: 'customer' }
    ],
    shoes: structuredClone(DEFAULT_SHOES),
    bookings: [
      {
        id: 1,
        code: 'STR-4821AX',
        userId: 2,
        shoeId: 'aero-pulse',
        customerName: 'Alex Rivera',
        customerEmail: 'alex@stride.store',
        customerPhone: '+1 555-0148',
        size: 9,
        colorway: 'Chalk / Vermilion',
        quantity: 1,
        bookingType: 'try_on',
        storeLocation: 'SoHo Flagship Studio',
        bookingDate: futureDateISO(2),
        timeSlot: '14:00',
        totalPrice: 189,
        notes: 'Interested in comparing US 9 and 9.5 fit.',
        status: 'confirmed',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      },
      {
        id: 2,
        code: 'STR-7392KP',
        userId: 2,
        shoeId: 'metro-low',
        customerName: 'Alex Rivera',
        customerEmail: 'alex@stride.store',
        customerPhone: '+1 555-0148',
        size: 9,
        colorway: 'Cream / Forest Gum',
        quantity: 1,
        bookingType: 'reserve',
        storeLocation: 'Downtown Fitting Lounge',
        bookingDate: futureDateISO(4),
        timeSlot: '11:30',
        totalPrice: 165,
        notes: 'Holding pair for weekend pickup.',
        status: 'pending',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      },
      {
        id: 3,
        code: 'STR-1954MN',
        userId: 2,
        shoeId: 'kensington-derby',
        customerName: 'Alex Rivera',
        customerEmail: 'alex@stride.store',
        customerPhone: '+1 555-0148',
        size: 10,
        colorway: 'Matte Black',
        quantity: 1,
        bookingType: 'pickup',
        storeLocation: 'Midtown Sneaker Hub',
        bookingDate: futureDateISO(-3),
        timeSlot: '16:00',
        totalPrice: 235,
        notes: '',
        status: 'completed',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    ],
    nextUserId: 3,
    nextBookingId: 4
  };
}

function loadDemoDB() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors
  }
  const initial = buildInitialDemoState();
  saveDemoDB(initial);
  return initial;
}

function saveDemoDB(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function getDemoUser() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function setDemoUser(user) {
  try {
    if (user) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

function hydrateShoe(s) {
  const totalStock = Object.values(s.inventory).reduce((sum, n) => sum + Number(n || 0), 0);
  return { ...s, totalStock };
}

function hydrateBooking(b, shoes) {
  const shoe = shoes.find((s) => s.id === b.shoeId);
  return {
    ...b,
    shoeName: shoe ? shoe.name : b.shoeId,
    shoeImage: shoe ? shoe.image : '',
    shoeBrand: shoe ? shoe.brand : ''
  };
}

function filterShoes(shoes, params = {}) {
  let list = shoes.map(hydrateShoe);
  if (params.category && params.category !== 'All') {
    list = list.filter((s) => s.category.toLowerCase() === params.category.toLowerCase());
  }
  if (params.search) {
    const q = params.search.trim().toLowerCase();
    list = list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.brand.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
    );
  }
  if (params.size) {
    list = list.filter((s) => Number(s.inventory[String(params.size)] || 0) > 0);
  }
  switch (params.sort) {
    case 'price_asc':
      list.sort((a, b) => a.price - b.price);
      break;
    case 'price_desc':
      list.sort((a, b) => b.price - a.price);
      break;
    case 'rating':
      list.sort((a, b) => b.rating - a.rating || b.reviewsCount - a.reviewsCount);
      break;
    default:
      break;
  }
  return list;
}

class StrideAPI {
  constructor() {
    this.mode = 'connecting'; // 'live' | 'demo'
  }

  async init() {
    if (isKnownStaticHost) {
      this.mode = 'demo';
      loadDemoDB();
      return this.mode;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1400);
      const res = await fetch('/api/health', { signal: controller.signal });
      clearTimeout(timer);
      const data = await res.json();
      if (res.ok && data && data.status === 'ok') {
        this.mode = 'live';
        return this.mode;
      }
    } catch {
      // Static server / no backend running -> fall back cleanly
    }

    this.mode = 'demo';
    loadDemoDB();
    return this.mode;
  }

  async request(path, options = {}) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  async getMe() {
    if (this.mode === 'live') {
      const data = await this.request('/api/auth/me');
      return data.user;
    }
    return getDemoUser();
  }

  async login(email, password) {
    if (this.mode === 'live') {
      const data = await this.request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      return data.user;
    }
    const db = loadDemoDB();
    const user = db.users.find(
      (u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.password === password
    );
    if (!user) throw new Error('Invalid email or password.');
    const safeUser = { id: user.id, name: user.name, email: user.email, role: user.role };
    setDemoUser(safeUser);
    return safeUser;
  }

  async register(name, email, password) {
    if (this.mode === 'live') {
      const data = await this.request('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password })
      });
      return data.user;
    }
    const db = loadDemoDB();
    const normEmail = email.trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === normEmail)) {
      throw new Error('An account with that email already exists.');
    }
    const newUser = {
      id: db.nextUserId++,
      name: name.trim(),
      email: normEmail,
      password,
      role: 'customer'
    };
    db.users.push(newUser);
    saveDemoDB(db);
    const safeUser = { id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role };
    setDemoUser(safeUser);
    return safeUser;
  }

  async logout() {
    if (this.mode === 'live') {
      await this.request('/api/auth/logout', { method: 'POST' });
      return;
    }
    setDemoUser(null);
  }

  async getShoes(params = {}) {
    if (this.mode === 'live') {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
      });
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const data = await this.request(`/api/shoes${query}`);
      return data.shoes;
    }
    const db = loadDemoDB();
    return filterShoes(db.shoes, params);
  }

  async getBookings({ scope, code, email } = {}) {
    if (this.mode === 'live') {
      const qs = new URLSearchParams();
      if (scope) qs.set('scope', scope);
      if (code) qs.set('code', code);
      if (email) qs.set('email', email);
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const data = await this.request(`/api/bookings${query}`);
      return data.bookings;
    }
    const db = loadDemoDB();
    const user = getDemoUser();
    let list = db.bookings.map((b) => hydrateBooking(b, db.shoes));

    if (code) {
      const normCode = code.trim().toUpperCase();
      const normEmail = (email || '').trim().toLowerCase();
      return list.filter(
        (b) => b.code === normCode && (!normEmail || b.customerEmail.toLowerCase() === normEmail)
      );
    }

    if (!user) return [];
    if (user.role === 'admin' && scope === 'all') {
      return list.sort((a, b) => b.id - a.id);
    }
    return list
      .filter((b) => b.userId === user.id || b.customerEmail.toLowerCase() === user.email.toLowerCase())
      .sort((a, b) => b.id - a.id);
  }

  async createBooking(payload) {
    if (this.mode === 'live') {
      const data = await this.request('/api/bookings', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return data.booking;
    }
    const db = loadDemoDB();
    const user = getDemoUser();
    const shoe = db.shoes.find((s) => s.id === payload.shoeId);
    if (!shoe) throw new Error('Selected shoe was not found.');

    const sizeKey = String(payload.size);
    const available = Number(shoe.inventory[sizeKey] || 0);
    const qty = Number(payload.quantity || 1);
    if (available < qty) {
      throw new Error(`Sorry, only ${available} pair(s) of US ${payload.size} are currently available.`);
    }

    shoe.inventory[sizeKey] = available - qty;
    let code = generateBookingCode();
    while (db.bookings.some((b) => b.code === code)) code = generateBookingCode();

    const booking = {
      id: db.nextBookingId++,
      code,
      userId: user ? user.id : null,
      shoeId: shoe.id,
      customerName: payload.customerName.trim(),
      customerEmail: payload.customerEmail.trim().toLowerCase(),
      customerPhone: payload.customerPhone.trim(),
      size: Number(payload.size),
      colorway: payload.colorway || shoe.colorways[0]?.name || 'Standard',
      quantity: qty,
      bookingType: payload.bookingType,
      storeLocation: payload.storeLocation,
      bookingDate: payload.bookingDate,
      timeSlot: payload.timeSlot,
      totalPrice: shoe.price * qty,
      notes: payload.notes || '',
      status: payload.bookingType === 'try_on' ? 'confirmed' : 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    db.bookings.unshift(booking);
    saveDemoDB(db);
    return hydrateBooking(booking, db.shoes);
  }

  async updateBooking(id, patch) {
    if (this.mode === 'live') {
      const data = await this.request(`/api/bookings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      return data.booking;
    }
    const db = loadDemoDB();
    const booking = db.bookings.find((b) => b.id === Number(id));
    if (!booking) throw new Error('Booking not found.');

    const shoe = db.shoes.find((s) => s.id === booking.shoeId);
    const sizeKey = String(booking.size);

    if (patch.status && shoe) {
      if (booking.status !== 'cancelled' && patch.status === 'cancelled') {
        shoe.inventory[sizeKey] = Number(shoe.inventory[sizeKey] || 0) + booking.quantity;
      } else if (booking.status === 'cancelled' && patch.status !== 'cancelled') {
        const avail = Number(shoe.inventory[sizeKey] || 0);
        if (avail < booking.quantity) {
          throw new Error('Not enough stock left to reopen this booking.');
        }
        shoe.inventory[sizeKey] = avail - booking.quantity;
      }
      booking.status = patch.status;
    }
    if (patch.bookingDate) booking.bookingDate = patch.bookingDate;
    if (patch.timeSlot) booking.timeSlot = patch.timeSlot;
    booking.updatedAt = new Date().toISOString();

    saveDemoDB(db);
    return hydrateBooking(booking, db.shoes);
  }

  async getAdminStats() {
    if (this.mode === 'live') {
      const data = await this.request('/api/admin/stats');
      return data.stats;
    }
    const db = loadDemoDB();
    let revenueReserved = 0;
    let pendingBookings = 0;
    let confirmedBookings = 0;
    let completedBookings = 0;
    let cancelledBookings = 0;
    for (const b of db.bookings) {
      if (b.status !== 'cancelled') revenueReserved += Number(b.totalPrice);
      if (b.status === 'pending') pendingBookings++;
      if (b.status === 'confirmed') confirmedBookings++;
      if (b.status === 'completed') completedBookings++;
      if (b.status === 'cancelled') cancelledBookings++;
    }
    let lowStockSizes = 0;
    for (const s of db.shoes) {
      for (const stock of Object.values(s.inventory)) {
        if (Number(stock) <= 1) lowStockSizes++;
      }
    }
    return {
      totalBookings: db.bookings.length,
      pendingBookings,
      confirmedBookings,
      completedBookings,
      cancelledBookings,
      revenueReserved,
      activeShoes: db.shoes.length,
      lowStockSizes
    };
  }

  async addShoe(payload) {
    if (this.mode === 'live') {
      const data = await this.request('/api/admin/shoes', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      return data.shoe;
    }
    const db = loadDemoDB();
    const slug = payload.name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const id = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
    const stock = Math.max(0, Math.min(50, Number(payload.initialStock ?? 4)));
    const inventory = {};
    for (const size of [6, 7, 8, 9, 10, 11, 12, 13]) inventory[size] = stock;
    const shoe = {
      id,
      name: payload.name.trim(),
      brand: payload.brand.trim(),
      category: payload.category,
      price: Number(payload.price),
      rating: 4.8,
      reviewsCount: 1,
      description: payload.description || 'Limited studio release available for fitting and reservation.',
      features: ['In-store fitting available', 'Premium upper construction', '30-day wear guarantee'],
      colorways: [{ name: payload.colorName || 'Studio Core', hex: '#1e1f22' }],
      image: payload.image || 'images/metro-low.jpg',
      badge: 'New Drop',
      active: true,
      inventory
    };
    db.shoes.push(shoe);
    saveDemoDB(db);
    return hydrateShoe(shoe);
  }

  async updateInventory(shoeId, size, stock) {
    if (this.mode === 'live') {
      const data = await this.request(`/api/admin/shoes/${shoeId}/inventory`, {
        method: 'PATCH',
        body: JSON.stringify({ size, stock })
      });
      return data.shoe;
    }
    const db = loadDemoDB();
    const shoe = db.shoes.find((s) => s.id === shoeId);
    if (!shoe) throw new Error('Shoe not found.');
    shoe.inventory[String(size)] = Math.max(0, Math.min(200, Math.floor(Number(stock))));
    saveDemoDB(db);
    return hydrateShoe(shoe);
  }
}

export const api = new StrideAPI();
