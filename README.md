# Halal Rizq Khidmaat LLP: Certification Website

Plain **HTML, CSS and JavaScript** front end, a small **Node.js (Express)** server, and an **SQL database (SQLite)**.

## What it does
- **Header and footer:** company name, contact details and Udyam registration are set once in `public/js/app.js` (the `COMPANY` block at the top)
- **Public:** Home (company, Halal types, schemes), About, Pricing (with fee estimator), Track certificate, QR verification page
- **Clients:** register, log in, apply online, see status, download their certificate PDF
- **Company only (admin):** review applications, approve (certificate is generated automatically), reject, revoke, edit fees. The Admin link and pages are invisible and return "not found" for everyone else.
- **Automatic certificate:** company name, logo, unique Certificate No. and Sr. No., QR code and the Halal seal, as a PDF

## Run it
1. Install Node.js 18 or newer from https://nodejs.org
2. In this folder:
```
npm install
copy .env.example .env      (Windows)     or     cp .env.example .env   (Mac/Linux)
npm start
```
3. Open http://localhost:3000. Log in at /login with the admin email and password from `.env`, then open **Admin** in the menu.

## Before going live
1. Edit `.env`: set a long random `AUTH_SECRET`, a strong `ADMIN_PASSWORD` (change it BEFORE the first start; the admin is created once), and set `BASE_URL` to `https://halalrizqkhidmaat.com`. `BASE_URL` is printed in every certificate QR code.
2. Use HTTPS and set `NODE_ENV=production` so login cookies are marked secure.
3. Back up `database/halal.db` regularly. It holds all users, applications and certificates.
4. Hosting: any Node host works (a VPS, Render, Railway, etc.). Use a disk that persists, because SQLite stores its data in a file.
5. Check the company details in the `COMPANY` block at the top of `public/js/app.js`, and update the About text. Set your real fees in Admin > Fee structure.

## Files
| File | Purpose |
|---|---|
| `server.js` | Web server and all API routes (login, apply, admin, track, certificate) |
| `certificate.js` | Fills your certificate design with each client's details, QR code and Halal seal |
| `assets/signature.png` | Authority signature printed on every certificate (transparent PNG; replace to change) |
| `assets/certificate-template.pdf` | YOUR certificate design. Replace this file to change the design (field positions are at the top of `certificate.js`) |
| `database/schema.sql` | SQL tables: users, applications, certificates, fees (runs automatically) |
| `database/schema-mysql.sql` | Same tables for MySQL/MariaDB, if you prefer that |
| `public/*.html` | Pages |
| `public/css/style.css` | All styling |
| `public/js/*.js` | Browser scripts: `app.js` (shared header, footer, helpers) and one file per page |
| `public/images/` | Your logo and Halal seal (replace to change branding) |
| `private/admin.html`, `private/admin.js` | Admin panel, served only to the admin |

## Database tables
- `users` (id, name, email, phone, password_hash, role user/admin)
- `applications` (business details, scheme, products, status pending/under_review/approved/rejected, remarks)
- `certificates` (sr_no, cert_no like HRK-2026-00001, issue and expiry dates, status active/revoked)
- `fees` (registration, renewal, per-product fees, audit fee, GST), editable in Admin

## Security built in
Passwords hashed with bcrypt; login cookie is httpOnly; all database queries are parameterised; text is escaped before it is shown; login attempts are rate limited; the admin API returns "not found" to non-admins.
