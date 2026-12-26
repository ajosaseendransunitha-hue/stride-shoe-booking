# STRIDE — Full-Stack Shoe Booking Platform

A modern, responsive full-stack shoe booking and in-store fitting reservation platform built with **Node.js + SQLite** (zero external npm dependencies required) and a **GitHub Pages-ready frontend**.

When running locally with `npm start`, every booking, user account, session, and stock update is persisted atomically in SQLite (`data/stride.db`). When published to **GitHub Pages**, the frontend automatically switches to **Demo Mode** (`localStorage`) so visitors can browse, filter, book shoes, manage reservations, and explore the Admin dashboard directly in the browser.

## Features

- **Live Shoe Catalog** — Browse studio-photographed silhouettes with category chips, keyword search, US size availability filtering, and sorting.
- **Size-Level Booking Flow** — Choose colorway, US size (6–13) with real-time stock checks, booking type (**In-Store Try-On**, **48-hr Size Hold**, or **Express Pickup**), studio location, date, and time slot.
- **Atomic Inventory & Confirmation Codes** — Server-side SQLite transactions prevent overselling and generate unique confirmation codes (`STR-XXXXXX`). Cancelling automatically restores stock.
- **Authentication** — Register/Sign In with salted `scrypt` password hashing and `HttpOnly` session cookies stored in SQLite.
- **My Bookings & Guest Lookup** — View, filter, reschedule, or cancel reservations. Guest shoppers can look up any reservation by code.
- **Admin Dashboard** — Protected KPI overview, all-bookings status manager, live size-by-size inventory editor, and new shoe creation form.
- **GitHub Pages Auto-Deploy** — Includes `.github/workflows/deploy-pages.yml` to publish `public/` automatically on every push to `main`.

## Demo Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| Customer | `alex@stride.store` | `Stride@123` |
| Admin | `admin@stride.store` | `Admin@123` |

## Run Locally (Full-Stack Mode)

Requires **Node.js 22.13+** (uses Node's built-in `node:sqlite` — no `npm install` needed).

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000) in your browser. The header badge will show **Live SQLite API**.

## Project Structure

```text
├── server.js                      # Zero-dependency Node.js HTTP & REST API server
├── db.js                          # SQLite schema, password hashing, and seed catalog
├── package.json
├── .github/workflows/
│   └── deploy-pages.yml           # Automatic GitHub Pages deployment workflow
└── public/                        # Static frontend (deployed to GitHub Pages)
    ├── index.html
    ├── css/styles.css
    ├── js/
    │   ├── api.js                 # Dual-mode API client (Live SQLite / GitHub Pages Demo)
    │   └── app.js                 # UI state, catalog, booking, auth & admin logic
    └── images/                    # Local studio product photography
```

## REST API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Backend mode & health check |
| `GET` | `/api/shoes` | Filter/search/sort shoes with live size inventory |
| `GET` | `/api/shoes/:id` | Single shoe details & inventory |
| `POST` | `/api/auth/register` | Register a new customer account |
| `POST` | `/api/auth/login` | Sign in with email & password |
| `POST` | `/api/auth/logout` | Sign out and clear session |
| `GET` | `/api/auth/me` | Current signed-in user |
| `GET` | `/api/bookings` | User bookings (or `?code=STR-...` guest lookup) |
| `POST` | `/api/bookings` | Create booking (atomic stock decrement) |
| `PATCH` | `/api/bookings/:id` | Reschedule, cancel (restores stock), or admin status update |
| `GET` | `/api/admin/stats` | Admin KPI summary |
| `POST` | `/api/admin/shoes` | Admin: add a new shoe model |
| `PATCH` | `/api/admin/shoes/:id/inventory` | Admin: update size stock count |

## Publish & Display on GitHub Pages

1. Create a new **public** repository on GitHub (for example, `stride-shoe-booking`).
2. Push this project to GitHub:

   ```bash
   git add .
   git commit -m "Initial commit: STRIDE full-stack shoe booking app"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```

3. On GitHub, go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
4. Wait ~30 seconds for the **Deploy STRIDE Frontend to GitHub Pages** workflow to finish under the **Actions** tab.
5. Your live website will be available at:

   ```text
   https://<your-username>.github.io/<your-repo>/
   ```

> **Note on Hosting the Backend:** GitHub Pages hosts static sites only (so the frontend automatically switches to **Demo Mode**). To run the live Node.js + SQLite backend in production, deploy this same repo to Render, Railway, Fly.io, or any Node.js 22+ host (`npm start`).
