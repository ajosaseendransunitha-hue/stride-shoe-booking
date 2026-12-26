import { api } from './api.js';

const TYPE_LABELS = {
  try_on: 'In-Store Try-On',
  reserve: '48-hr Size Hold',
  pickup: 'Express Pickup'
};

const state = {
  user: null,
  activeView: 'catalog',
  shoes: [],
  filters: {
    category: 'All',
    search: '',
    size: '',
    sort: 'featured'
  },
  bookings: [],
  bookingStatusFilter: 'all',
  guestLookupActive: false,
  adminBookings: [],
  adminShoes: [],
  adminStatusFilter: 'all',
  selectedShoe: null,
  selectedColorway: '',
  selectedSize: null,
  selectedBookingType: 'try_on',
  authMode: 'login'
};

// ==================== HELPERS ====================
function $(id) {
  return document.getElementById(id);
}

function escapeHTML(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(n) {
  return `$${Number(n || 0).toLocaleString('en-US')}`;
}

function formatSlot(slot) {
  const [h, m] = String(slot || '14:00').split(':').map(Number);
  if (!Number.isFinite(h)) return slot;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m || 0).padStart(2, '0')} ${suffix}`;
}

function todayISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

function tomorrowISO() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

function toast(message, kind = 'info') {
  const container = $('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3200);
}

function openModal(id) {
  $(id).classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  $(id).classList.add('hidden');
  const anyOpen = Array.from(document.querySelectorAll('.modal-backdrop')).some(
    (m) => !m.classList.contains('hidden')
  );
  if (!anyOpen) document.body.style.overflow = '';
}

function setError(id, msg) {
  const el = $(id);
  if (!msg) {
    el.textContent = '';
    el.classList.add('hidden');
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

// ==================== MODE & AUTH UI ====================
function updateModeUI() {
  const isLive = api.mode === 'live';
  const label = isLive ? 'Live SQLite API' : 'Demo Mode';
  const title = isLive
    ? 'Connected to the Node.js + SQLite backend server.'
    : 'Static GitHub Pages demo mode — changes persist in your browser.';

  for (const [pillId, labelId] of [
    ['modePill', 'modeLabel'],
    ['mobileModePill', 'mobileModeLabel']
  ]) {
    const pill = $(pillId);
    const txt = $(labelId);
    pill.classList.remove('is-live', 'is-demo');
    pill.classList.add(isLive ? 'is-live' : 'is-demo');
    pill.title = title;
    txt.textContent = label;
  }
}

function updateAuthUI() {
  const user = state.user;
  const isAdmin = Boolean(user && user.role === 'admin');

  $('navAdminBtn').classList.toggle('hidden', !isAdmin);
  $('mobileAdminBtn').classList.toggle('hidden', !isAdmin);

  if (user) {
    $('authBtn').classList.add('hidden');
    $('userMenu').classList.remove('hidden');
    $('userAvatar').textContent = user.name.trim()[0].toUpperCase();
    $('userName').textContent = user.name.split(' ')[0];
    $('mobileAuthBtn').textContent = 'Sign Out';
  } else {
    $('authBtn').classList.remove('hidden');
    $('userMenu').classList.add('hidden');
    $('mobileAuthBtn').textContent = 'Sign In';
    if (state.activeView === 'admin') switchView('catalog');
  }
}

function updateBookingCountBadge() {
  const badge = $('navBookingCount');
  const activeCount = state.bookings.filter((b) => b.status === 'confirmed' || b.status === 'pending').length;
  if (activeCount > 0) {
    badge.textContent = String(activeCount);
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

// ==================== NAVIGATION ====================
async function switchView(view) {
  if (view === 'admin' && (!state.user || state.user.role !== 'admin')) {
    toast('Sign in with the admin account to open Operations.', 'error');
    openAuthModal('login');
    return;
  }

  state.activeView = view;
  document.querySelectorAll('.view').forEach((sec) => sec.classList.add('hidden'));
  $(`view-${view}`).classList.remove('hidden');

  document.querySelectorAll('.main-nav .nav-link').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === view);
  });

  $('mobileNav').classList.add('hidden');
  $('mobileMenuBtn').setAttribute('aria-expanded', 'false');
  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (view === 'bookings') {
    if (!state.guestLookupActive) await loadBookings();
  } else if (view === 'admin') {
    await loadAdmin();
  }
}

// ==================== CATALOG ====================
async function loadCatalog() {
  try {
    state.shoes = await api.getShoes(state.filters);
    renderCatalog();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderCatalog() {
  const grid = $('shoeGrid');
  const empty = $('catalogEmpty');
  const countEl = $('resultsCount');

  countEl.textContent = `Showing ${state.shoes.length} ${state.shoes.length === 1 ? 'model' : 'models'}`;

  if (state.shoes.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  grid.innerHTML = state.shoes
    .map((shoe) => {
      const total = Number(shoe.totalStock || 0);
      const stockClass = total === 0 ? 'out' : total <= 6 ? 'low' : '';
      const stockLabel = total === 0 ? 'Waitlist only' : total <= 6 ? `Low stock · ${total} left` : `${total} pairs ready`;
      const badgeClass = shoe.badge === 'Limited' || shoe.badge === 'New Drop' ? 'accent' : '';
      const swatches = shoe.colorways
        .map((c) => `<span class="swatch-dot" style="background:${escapeHTML(c.hex)}" title="${escapeHTML(c.name)}"></span>`)
        .join('');

      return `
        <article class="shoe-card">
          <div class="shoe-media" data-book-shoe="${escapeHTML(shoe.id)}">
            ${shoe.badge ? `<span class="shoe-badge ${badgeClass}">${escapeHTML(shoe.badge)}</span>` : ''}
            <img src="${escapeHTML(shoe.image)}" alt="${escapeHTML(shoe.name)}" loading="lazy" />
          </div>
          <div class="shoe-body">
            <div class="shoe-meta-row">
              <span>${escapeHTML(shoe.brand)} &middot; ${escapeHTML(shoe.category)}</span>
              <span class="rating-pill">&#9733; ${shoe.rating.toFixed(1)}</span>
            </div>
            <h3 class="shoe-title">${escapeHTML(shoe.name)}</h3>
            <div class="swatch-row">${swatches}</div>
            <div class="shoe-footer">
              <div>
                <span class="shoe-price">${formatMoney(shoe.price)}</span>
                <span class="shoe-stock ${stockClass}">${stockLabel}</span>
              </div>
              <button type="button" class="btn btn-primary btn-sm" data-book-shoe="${escapeHTML(shoe.id)}" ${total === 0 ? 'disabled' : ''}>
                ${total === 0 ? 'Sold Out' : 'Book Pair'}
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

// ==================== BOOKING MODAL ====================
function openBookingModal(shoeId) {
  const shoe = state.shoes.find((s) => s.id === shoeId);
  if (!shoe) return;

  state.selectedShoe = shoe;
  state.selectedColorway = shoe.colorways[0]?.name || 'Standard';
  state.selectedBookingType = 'try_on';

  const availableSizes = Object.entries(shoe.inventory)
    .filter(([, stock]) => Number(stock) > 0)
    .map(([size]) => Number(size))
    .sort((a, b) => a - b);

  state.selectedSize =
    (state.filters.size && availableSizes.includes(Number(state.filters.size)) && Number(state.filters.size)) ||
    (availableSizes.includes(9) ? 9 : availableSizes[0] ?? null);

  $('modalShoeImg').src = shoe.image;
  $('modalShoeImg').alt = shoe.name;
  $('modalBrand').textContent = `${shoe.brand} · ${shoe.category}`;
  $('modalRating').textContent = `★ ${shoe.rating.toFixed(1)} (${shoe.reviewsCount})`;
  $('bookingModalTitle').textContent = shoe.name;
  $('modalPrice').textContent = formatMoney(shoe.price);
  $('modalDesc').textContent = shoe.description;
  $('modalFeatures').innerHTML = shoe.features.map((f) => `<li>${escapeHTML(f)}</li>`).join('');

  const badgeEl = $('modalBadge');
  if (shoe.badge) {
    badgeEl.textContent = shoe.badge;
    badgeEl.classList.remove('hidden');
  } else {
    badgeEl.classList.add('hidden');
  }

  $('modalColorways').innerHTML = shoe.colorways
    .map(
      (c, i) => `
      <button type="button" class="color-opt ${i === 0 ? 'active' : ''}" data-colorway="${escapeHTML(c.name)}">
        <span class="swatch-dot" style="background:${escapeHTML(c.hex)}"></span>
        ${escapeHTML(c.name)}
      </button>
    `
    )
    .join('');

  renderModalSizes();
  updateBookingTypeUI();
  updateBookingSummary();

  const dateInput = $('bookingDate');
  dateInput.min = todayISO();
  if (!dateInput.value || dateInput.value < todayISO()) {
    dateInput.value = tomorrowISO();
  }
  $('bookingQty').value = '1';
  $('custNotes').value = '';
  if (state.user) {
    $('custName').value = state.user.name.replace(' (Admin)', '');
    $('custEmail').value = state.user.email;
  }
  setError('bookingError', '');
  openModal('bookingModal');
}

function renderModalSizes() {
  const shoe = state.selectedShoe;
  if (!shoe) return;
  const sizes = [6, 7, 8, 9, 10, 11, 12, 13];
  $('modalSizes').innerHTML = sizes
    .map((sz) => {
      const stock = Number(shoe.inventory[String(sz)] || 0);
      const active = state.selectedSize === sz;
      return `
        <button type="button" class="size-btn ${active ? 'active' : ''}" data-size="${sz}" ${stock <= 0 ? 'disabled' : ''}>
          US ${sz}
        </button>
      `;
    })
    .join('');
  updateSelectedSizeStock();
}

function updateSelectedSizeStock() {
  const el = $('selectedSizeStock');
  if (!state.selectedShoe || state.selectedSize === null) {
    el.textContent = 'Select a size';
    el.className = 'stock-note out';
    return;
  }
  const stock = Number(state.selectedShoe.inventory[String(state.selectedSize)] || 0);
  if (stock <= 0) {
    el.textContent = 'Out of stock';
    el.className = 'stock-note out';
  } else if (stock <= 2) {
    el.textContent = `Only ${stock} left in US ${state.selectedSize}`;
    el.className = 'stock-note low';
  } else {
    el.textContent = `${stock} pairs available`;
    el.className = 'stock-note';
  }
}

function updateBookingTypeUI() {
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.btype === state.selectedBookingType);
  });
}

function updateBookingSummary() {
  if (!state.selectedShoe) return;
  const qty = Number($('bookingQty').value || 1);
  $('bookingTotal').textContent = formatMoney(state.selectedShoe.price * qty);
}

async function handleBookingSubmit(e) {
  e.preventDefault();
  setError('bookingError', '');

  if (!state.selectedShoe || state.selectedSize === null) {
    return setError('bookingError', 'Please choose an available US shoe size.');
  }

  const submitBtn = $('submitBookingBtn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Booking…';

  try {
    const booking = await api.createBooking({
      shoeId: state.selectedShoe.id,
      size: state.selectedSize,
      colorway: state.selectedColorway,
      quantity: Number($('bookingQty').value || 1),
      bookingType: state.selectedBookingType,
      storeLocation: $('bookingStore').value,
      bookingDate: $('bookingDate').value,
      timeSlot: $('bookingSlot').value,
      customerName: $('custName').value.trim(),
      customerEmail: $('custEmail').value.trim(),
      customerPhone: $('custPhone').value.trim(),
      notes: $('custNotes').value.trim()
    });

    closeModal('bookingModal');
    showConfirmation(booking);
    await loadCatalog();
    if (state.user) await loadBookings();
    toast(`Booked ${booking.shoeName} (${booking.code})`, 'success');
  } catch (err) {
    setError('bookingError', err.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Confirm Booking';
  }
}

function showConfirmation(booking) {
  $('confirmCode').textContent = booking.code;
  $('confirmDetails').innerHTML = `
    <div><span class="muted">Shoe</span><strong>${escapeHTML(booking.shoeName)}</strong></div>
    <div><span class="muted">Color &amp; Size</span><span>${escapeHTML(booking.colorway)} &middot; US ${booking.size}</span></div>
    <div><span class="muted">Service</span><span>${escapeHTML(TYPE_LABELS[booking.bookingType] || booking.bookingType)} (&times;${booking.quantity})</span></div>
    <div><span class="muted">Studio</span><span>${escapeHTML(booking.storeLocation)}</span></div>
    <div><span class="muted">Schedule</span><span>${escapeHTML(booking.bookingDate)} at ${escapeHTML(formatSlot(booking.timeSlot))}</span></div>
    <div><span class="muted">Status</span><span class="status-pill status-${escapeHTML(booking.status)}">${escapeHTML(booking.status)}</span></div>
  `;
  openModal('confirmModal');
}

// ==================== MY BOOKINGS ====================
async function loadBookings(lookup = null) {
  try {
    if (lookup && lookup.code) {
      state.guestLookupActive = true;
      state.bookings = await api.getBookings({ code: lookup.code, email: lookup.email });
    } else {
      state.guestLookupActive = false;
      state.bookings = await api.getBookings();
    }
    updateBookingCountBadge();
    renderBookings();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderBookings() {
  const listEl = $('bookingsList');
  const emptyEl = $('bookingsEmpty');
  const filter = state.bookingStatusFilter;

  const visible =
    filter === 'all' ? state.bookings : state.bookings.filter((b) => b.status === filter);

  if (visible.length === 0) {
    listEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
    if (state.guestLookupActive) {
      $('bookingsEmptyTitle').textContent = 'No reservation found';
      $('bookingsEmptyDesc').textContent = 'Double-check your booking code (for example STR-4821AX) and optional email.';
    } else if (!state.user) {
      $('bookingsEmptyTitle').textContent = 'Sign in to view your bookings';
      $('bookingsEmptyDesc').textContent = 'Use alex@stride.store / Stride@123 for the demo account, or search by booking code above.';
    } else {
      $('bookingsEmptyTitle').textContent = 'No matching bookings';
      $('bookingsEmptyDesc').textContent = 'Reserve a pair from the collection to schedule your next fitting.';
    }
    $('emptySignInBtn').classList.toggle('hidden', Boolean(state.user));
    return;
  }

  emptyEl.classList.add('hidden');
  listEl.innerHTML = visible
    .map((b) => {
      const canModify = b.status === 'pending' || b.status === 'confirmed';
      return `
        <article class="booking-card">
          <img class="booking-thumb" src="${escapeHTML(b.shoeImage || 'images/aero-pulse.jpg')}" alt="${escapeHTML(b.shoeName)}" />
          <div>
            <div class="booking-info-top">
              <span class="booking-code">${escapeHTML(b.code)}</span>
              <span class="status-pill status-${escapeHTML(b.status)}">${escapeHTML(b.status)}</span>
              <span class="muted">${escapeHTML(TYPE_LABELS[b.bookingType] || b.bookingType)}</span>
            </div>
            <h3 class="booking-title">${escapeHTML(b.shoeName)}</h3>
            <div class="booking-meta">
              <span>${escapeHTML(b.colorway)} &middot; <strong>US ${b.size}</strong> (&times;${b.quantity})</span>
              <span>${escapeHTML(b.storeLocation)}</span>
              <span>${escapeHTML(b.bookingDate)} &middot; ${escapeHTML(formatSlot(b.timeSlot))}</span>
            </div>
          </div>
          <div class="booking-side">
            <span class="booking-price">${formatMoney(b.totalPrice)}</span>
            ${
              canModify
                ? `<div class="booking-actions">
                    <button type="button" class="btn btn-outline btn-sm" data-reschedule="${b.id}" data-code="${escapeHTML(b.code)}">Reschedule</button>
                    <button type="button" class="btn btn-danger-ghost btn-sm" data-cancel="${b.id}" data-code="${escapeHTML(b.code)}">Cancel</button>
                  </div>`
                : ''
            }
          </div>
        </article>
      `;
    })
    .join('');
}

function openRescheduleModal(bookingId, code) {
  const b = state.bookings.find((item) => item.id === Number(bookingId));
  if (!b) return;
  $('rescheduleBookingId').value = String(b.id);
  $('rescheduleBookingCode').value = code || b.code;
  $('rescheduleSubtitle').textContent = `${b.shoeName} (${b.code}) · ${b.storeLocation}`;
  $('rescheduleDate').min = todayISO();
  $('rescheduleDate').value = b.bookingDate >= todayISO() ? b.bookingDate : tomorrowISO();
  $('rescheduleSlot').value = b.timeSlot;
  setError('rescheduleError', '');
  openModal('rescheduleModal');
}

// ==================== ADMIN DASHBOARD ====================
async function loadAdmin() {
  if (!state.user || state.user.role !== 'admin') return;
  try {
    const [stats, bookings, shoes] = await Promise.all([
      api.getAdminStats(),
      api.getBookings({ scope: 'all' }),
      api.getShoes({})
    ]);

    $('kpiTotal').textContent = String(stats.totalBookings);
    $('kpiRevenue').textContent = formatMoney(stats.revenueReserved);
    $('kpiPending').textContent = String(stats.pendingBookings);
    $('kpiLowStock').textContent = String(stats.lowStockSizes);

    state.adminBookings = bookings;
    state.adminShoes = shoes;
    renderAdminBookings();
    renderAdminInventory();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderAdminBookings() {
  const body = $('adminBookingsBody');
  const filter = state.adminStatusFilter;
  const rows =
    filter === 'all'
      ? state.adminBookings
      : state.adminBookings.filter((b) => b.status === filter);

  if (rows.length === 0) {
    body.innerHTML = '<tr><td colspan="7" class="muted" style="text-align:center;padding:2rem;">No bookings match this filter.</td></tr>';
    return;
  }

  body.innerHTML = rows
    .map(
      (b) => `
      <tr>
        <td><span class="booking-code">${escapeHTML(b.code)}</span></td>
        <td>
          <strong>${escapeHTML(b.customerName)}</strong><br />
          <span class="muted">${escapeHTML(b.customerEmail)}</span>
        </td>
        <td>${escapeHTML(b.shoeName)} &middot; <strong>US ${b.size}</strong> (&times;${b.quantity})</td>
        <td>${escapeHTML(TYPE_LABELS[b.bookingType] || b.bookingType)}</td>
        <td>${escapeHTML(b.bookingDate)} &middot; ${escapeHTML(formatSlot(b.timeSlot))}</td>
        <td><strong>${formatMoney(b.totalPrice)}</strong></td>
        <td>
          <select class="status-select" data-admin-status="${b.id}" aria-label="Status for ${escapeHTML(b.code)}">
            ${['pending', 'confirmed', 'completed', 'cancelled']
              .map(
                (st) => `<option value="${st}" ${b.status === st ? 'selected' : ''}>${st[0].toUpperCase() + st.slice(1)}</option>`
              )
              .join('')}
          </select>
        </td>
      </tr>
    `
    )
    .join('');
}

function renderAdminInventory() {
  const body = $('adminInventoryBody');
  const sizes = [6, 7, 8, 9, 10, 11, 12, 13];
  body.innerHTML = state.adminShoes
    .map(
      (s) => `
      <tr>
        <td><strong>${escapeHTML(s.name)}</strong></td>
        <td class="muted">${escapeHTML(s.category)}</td>
        ${sizes
          .map((sz) => {
            const val = Number(s.inventory[String(sz)] || 0);
            const cls = val === 0 ? 'is-zero' : val <= 1 ? 'is-low' : '';
            return `<td><input type="number" min="0" max="200" class="inv-input ${cls}" value="${val}" data-inv-shoe="${escapeHTML(s.id)}" data-inv-size="${sz}" aria-label="${escapeHTML(s.name)} US ${sz} stock" /></td>`;
          })
          .join('')}
      </tr>
    `
    )
    .join('');
}

// ==================== AUTH MODAL ====================
function openAuthModal(mode = 'login') {
  state.authMode = mode;
  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.authTab === mode);
  });
  const isReg = mode === 'register';
  $('authModalTitle').textContent = isReg ? 'Create Your Account' : 'Sign In to STRIDE';
  $('authNameField').classList.toggle('hidden', !isReg);
  $('authName').required = isReg;
  $('authSubmitBtn').textContent = isReg ? 'Create Account' : 'Sign In';
  setError('authError', '');
  openModal('authModal');
}

async function performDemoLogin(email, password) {
  setError('authError', '');
  try {
    state.user = await api.login(email, password);
    updateAuthUI();
    closeModal('authModal');
    toast(`Welcome back, ${state.user.name.split(' ')[0]}!`, 'success');
    await loadBookings();
    if (state.user.role === 'admin') switchView('admin');
  } catch (err) {
    setError('authError', err.message);
  }
}

// ==================== EVENT WIRING ====================
function bindEvents() {
  // Navigation
  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-nav]');
    if (navBtn) {
      e.preventDefault();
      switchView(navBtn.dataset.nav);
      return;
    }

    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      closeModal(closeBtn.dataset.closeModal);
      return;
    }

    const bookTrigger = e.target.closest('[data-book-shoe]');
    if (bookTrigger && !bookTrigger.disabled) {
      openBookingModal(bookTrigger.dataset.bookShoe);
      return;
    }

    const colorOpt = e.target.closest('[data-colorway]');
    if (colorOpt) {
      state.selectedColorway = colorOpt.dataset.colorway;
      document.querySelectorAll('.color-opt').forEach((b) => b.classList.remove('active'));
      colorOpt.classList.add('active');
      return;
    }

    const sizeBtn = e.target.closest('[data-size]');
    if (sizeBtn && !sizeBtn.disabled) {
      state.selectedSize = Number(sizeBtn.dataset.size);
      document.querySelectorAll('.size-btn').forEach((b) => b.classList.remove('active'));
      sizeBtn.classList.add('active');
      updateSelectedSizeStock();
      return;
    }

    const segBtn = e.target.closest('[data-btype]');
    if (segBtn) {
      state.selectedBookingType = segBtn.dataset.btype;
      updateBookingTypeUI();
      return;
    }

    const reschedBtn = e.target.closest('[data-reschedule]');
    if (reschedBtn) {
      openRescheduleModal(reschedBtn.dataset.reschedule, reschedBtn.dataset.code);
      return;
    }

    const cancelBtn = e.target.closest('[data-cancel]');
    if (cancelBtn) {
      handleCancelBooking(cancelBtn.dataset.cancel, cancelBtn.dataset.code);
      return;
    }

    if (e.target.classList.contains('modal-backdrop')) {
      closeModal(e.target.id);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => closeModal(m.id));
    }
  });

  // Mobile menu
  $('mobileMenuBtn').addEventListener('click', () => {
    const nav = $('mobileNav');
    const isHidden = nav.classList.toggle('hidden');
    $('mobileMenuBtn').setAttribute('aria-expanded', String(!isHidden));
  });

  // Hero quick actions
  $('heroFeaturedBtn').addEventListener('click', () => openBookingModal('carbon-proto'));
  $('heroQuickBookBtn').addEventListener('click', () => {
    const first = state.shoes[0];
    if (first) openBookingModal(first.id);
  });

  // Auth buttons
  $('authBtn').addEventListener('click', () => openAuthModal('login'));
  $('emptySignInBtn').addEventListener('click', () => openAuthModal('login'));
  $('mobileAuthBtn').addEventListener('click', async () => {
    if (state.user) {
      await handleLogout();
    } else {
      openAuthModal('login');
    }
  });
  $('logoutBtn').addEventListener('click', handleLogout);

  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.addEventListener('click', () => openAuthModal(btn.dataset.authTab));
  });

  $('demoCustomerBtn').addEventListener('click', () =>
    performDemoLogin('alex@stride.store', 'Stride@123')
  );
  $('demoAdminBtn').addEventListener('click', () =>
    performDemoLogin('admin@stride.store', 'Admin@123')
  );

  $('authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    setError('authError', '');
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    try {
      if (state.authMode === 'register') {
        state.user = await api.register($('authName').value.trim(), email, password);
        toast('Account created!', 'success');
      } else {
        state.user = await api.login(email, password);
        toast(`Signed in as ${state.user.name.split(' ')[0]}`, 'success');
      }
      updateAuthUI();
      closeModal('authModal');
      await loadBookings();
    } catch (err) {
      setError('authError', err.message);
    }
  });

  // Catalog filters
  document.querySelectorAll('.category-chips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.category-chips .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.filters.category = chip.dataset.category;
      loadCatalog();
    });
  });

  let searchTimer;
  $('searchInput').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filters.search = e.target.value;
      loadCatalog();
    }, 180);
  });

  $('sizeFilter').addEventListener('change', (e) => {
    state.filters.size = e.target.value;
    loadCatalog();
  });

  $('sortSelect').addEventListener('change', (e) => {
    state.filters.sort = e.target.value;
    loadCatalog();
  });

  $('resetFiltersBtn').addEventListener('click', () => {
    state.filters = { category: 'All', search: '', size: '', sort: 'featured' };
    $('searchInput').value = '';
    $('sizeFilter').value = '';
    $('sortSelect').value = 'featured';
    document.querySelectorAll('.category-chips .chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.category === 'All');
    });
    loadCatalog();
  });

  // Booking form
  $('bookingQty').addEventListener('change', updateBookingSummary);
  $('bookingForm').addEventListener('submit', handleBookingSubmit);
  $('viewMyBookingsBtn').addEventListener('click', () => {
    closeModal('confirmModal');
    switchView('bookings');
  });

  // Bookings view lookup & status tabs
  $('lookupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = $('lookupCode').value.trim();
    const email = $('lookupEmail').value.trim();
    if (!code) return;
    loadBookings({ code, email });
  });

  document.querySelectorAll('#bookingStatusTabs .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#bookingStatusTabs .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.bookingStatusFilter = chip.dataset.bstatus;
      renderBookings();
    });
  });

  // Reschedule form
  $('rescheduleForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    setError('rescheduleError', '');
    try {
      await api.updateBooking($('rescheduleBookingId').value, {
        code: $('rescheduleBookingCode').value,
        bookingDate: $('rescheduleDate').value,
        timeSlot: $('rescheduleSlot').value
      });
      closeModal('rescheduleModal');
      toast('Booking rescheduled.', 'success');
      if (state.guestLookupActive) {
        await loadBookings({
          code: $('rescheduleBookingCode').value,
          email: $('lookupEmail').value.trim()
        });
      } else {
        await loadBookings();
      }
    } catch (err) {
      setError('rescheduleError', err.message);
    }
  });

  // Admin events
  $('refreshAdminBtn').addEventListener('click', loadAdmin);
  $('adminStatusFilter').addEventListener('change', (e) => {
    state.adminStatusFilter = e.target.value;
    renderAdminBookings();
  });

  $('adminBookingsBody').addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-admin-status]');
    if (!sel) return;
    try {
      await api.updateBooking(sel.dataset.adminStatus, { status: sel.value });
      toast(`Booking marked ${sel.value}.`, 'success');
      await loadAdmin();
      await loadCatalog();
    } catch (err) {
      toast(err.message, 'error');
      loadAdmin();
    }
  });

  $('adminInventoryBody').addEventListener('change', async (e) => {
    const input = e.target.closest('[data-inv-shoe]');
    if (!input) return;
    const stock = Math.max(0, Math.min(200, Math.floor(Number(input.value || 0))));
    input.value = String(stock);
    try {
      await api.updateInventory(input.dataset.invShoe, Number(input.dataset.invSize), stock);
      input.classList.toggle('is-zero', stock === 0);
      input.classList.toggle('is-low', stock === 1);
      toast(`Updated US ${input.dataset.invSize} stock to ${stock}.`, 'success');
      loadCatalog();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('openAddShoeBtn').addEventListener('click', () => {
    setError('addShoeError', '');
    $('addShoeForm').reset();
    openModal('addShoeModal');
  });

  $('addShoeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    setError('addShoeError', '');
    try {
      await api.addShoe({
        name: $('newShoeName').value.trim(),
        brand: $('newShoeBrand').value.trim(),
        category: $('newShoeCategory').value,
        price: Number($('newShoePrice').value),
        initialStock: Number($('newShoeStock').value),
        colorName: $('newShoeColor').value.trim(),
        image: $('newShoeImage').value,
        description: $('newShoeDesc').value.trim()
      });
      closeModal('addShoeModal');
      toast('New shoe model added to catalog!', 'success');
      await Promise.all([loadAdmin(), loadCatalog()]);
    } catch (err) {
      setError('addShoeError', err.message);
    }
  });
}

async function handleLogout() {
  try {
    await api.logout();
  } catch {
    // ignore
  }
  state.user = null;
  state.bookings = [];
  state.guestLookupActive = false;
  updateAuthUI();
  updateBookingCountBadge();
  toast('Signed out.');
  if (state.activeView === 'bookings') renderBookings();
  if (state.activeView === 'admin') switchView('catalog');
}

async function handleCancelBooking(id, code) {
  try {
    await api.updateBooking(id, { status: 'cancelled', code });
    toast('Booking cancelled and stock restored.', 'success');
    await loadCatalog();
    if (state.guestLookupActive) {
      await loadBookings({ code, email: $('lookupEmail').value.trim() });
    } else {
      await loadBookings();
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ==================== BOOTSTRAP ====================
async function init() {
  bindEvents();
  await api.init();
  updateModeUI();
  state.user = await api.getMe();
  updateAuthUI();
  await loadCatalog();
  if (state.user) await loadBookings();
}

init();
