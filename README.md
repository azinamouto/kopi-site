 <div align="center">

# KKEOPI 

### 커피 한 잔, 좋은 순간.
*A cup of coffee. A moment worth keeping.*

**A digital coffeehouse experience, from the first scroll to the final sip.**

[![HTML5](https://img.shields.io/badge/HTML5-3B291F?style=flat-square&logo=html5&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/HTML)
[![CSS3](https://img.shields.io/badge/CSS-3B291F?style=flat-square&logo=css&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/CSS)
[![JavaScript](https://img.shields.io/badge/JavaScript-3B291F?style=flat-square&logo=javascript&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![TypeScript](https://img.shields.io/badge/TypeScript-3B291F?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-3B291F?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/)
[![Vite](https://img.shields.io/badge/Vite-3B291F?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)

[**Explore the Repository**](https://github.com/azinamouto/kopi-site) · [**Report an Issue**](https://github.com/azinamouto/kopi-site/issues)

---

**BREWED WITH CODE. SERVED WITH CHARACTER.**

</div>

## 01 / The Coffeehouse

KKEOPI is a coffee-inspired web application that combines a visually expressive storefront with digital ordering, order tracking, and administration tools.

Built with an emphasis on atmospheric design and practical interactions, the project explores how a simple café website can evolve into a more complete digital customer experience.

The interface draws inspiration from warm espresso tones, fluid motion, soft depth, and contemporary coffeehouse branding.

KKEOPI is more than a static landing page. Its repository includes customer-facing pages, order-management functionality, database integration, and real-time communication components.

> **A good interface is like a good cup of coffee.**
>
> Thoughtfully made, easy to enjoy, and worth coming back to.

---

## 02 / The Experience

| Experience | Description |
|---|---|
| **Coffeehouse Homepage** | Interactive landing page with coffee-inspired visuals and motion |
| **Digital Menu** | Browse products, categories, and coffee selections |
| **Ordering Interface** | Choose pickup or delivery and receive a printable, itemized receipt |
| **Live Order Tracker** | Follow your own order using the receipt code or QR |
| **In-Page Notifications** | Dismissible alerts when a tracked order changes status |
| **Admin Interface** | Administrative pages and server-side order-management functionality |
| **Gallery** | Visual presentation of the coffeehouse |
| **About Page** | Brand-oriented information and storytelling |
| **Responsive Navigation** | Navigation patterns for desktop and mobile visitors |

### From browsing to brewing

```text
DISCOVER THE CAFE
       │
       ▼
EXPLORE THE MENU
       │
       ▼
SELECT YOUR ORDER
       │
       ▼
SUBMIT ORDER
       │
       ▼
TRACK ORDER STATUS
       │
       ▼
RECEIVED → PREPARING → READY FOR PICKUP / OUT FOR DELIVERY → COMPLETED
```

Orders may also be cancelled through the supported order lifecycle.

---

## 03 / Visual Direction

### A little warmth in every interaction.

KKEOPI's visual design is built around a recognizable coffeehouse identity rather than a conventional application dashboard.

**Design elements include:**

- Espresso, caramel, cream, and coffee-inspired colors
- Liquid and wave-inspired graphic treatments
- Interactive motion and hover effects
- Atmospheric depth and layered backgrounds
- Visual product presentation
- Responsive storefront layouts
- Typography chosen to balance warmth and readability

The design aims to make the experience feel less like filling out an online form and more like stepping into a digital café.

**Design philosophy:** Visual personality should support usability, not compete with it.

---

## 04 / Technology Behind the Brew

<div align="center">

<img src="https://skillicons.dev/icons?i=html,css,js,ts,react,vite,tailwind,bootstrap,nodejs,express,supabase,postgres,vercel,git,github&theme=dark&perline=8" alt="KKEOPI Technology Stack" />

</div>

| Layer | Technology |
|---|---|
| **Customer Interface** | HTML, CSS, JavaScript |
| **Application Tooling** | TypeScript, React, Vite |
| **Styling** | Custom CSS, Bootstrap, Tailwind tooling |
| **Server** | Vercel Functions; Express for local development |
| **Live Updates** | Private order polling; separate live menu updates |
| **Database Integration** | Supabase / PostgreSQL |
| **Static Deployment** | Vercel configuration |
| **Development** | Git and npm |

The repository combines traditional multipage frontend files with modern JavaScript tooling and a separate Node.js server entry point.

---

## 05 / Project Architecture

```text
kopi-site/
│
├── index.html              # Coffeehouse homepage
├── KKEOPI.html             # Storefront entry
├── KKEOPI.css              # Storefront styling
├── KKEOPI.js               # Storefront interactions
│
├── products.html           # Product menu
├── products.css
├── products.js
│
├── order-status.html       # Order tracking
├── kkeopisecretportal.html # Administration UI
├── about.html              # About the coffeehouse
├── gallery.html            # Coffeehouse gallery
│
├── assets/                 # Images and browser assets
├── api/                    # Vercel order and tracking functions
├── lib/orders.mjs          # Shared server-side order handlers
├── migrations/             # Supabase schema updates
├── public/                 # Public static assets
├── src/                    # Application source
├── server/                 # Backend and data access
│
├── server.ts               # Express + WebSocket server
├── supabase_schema.sql     # Database schema
├── NOTIFICATIONS.md        # Notification documentation
├── scripts/                # Build and test utilities
│
├── package.json
├── vite.config.ts
├── vercel.json
└── .env.example
```

### Application flow

```text
              KKEOPI
                 │
       ┌─────────┴─────────┐
       │                   │
   CUSTOMER             ADMIN
       │                   │
   Browse Menu       Administration
       │                   │
   Place Order       Manage Orders
       │                   │
   Order Tracking ──────────┘
       │
       ▼
   Code-matched status polling
       │
   Server API → Supabase / PostgreSQL
```

Express and Vercel use the same order and tracking handlers.

---

## 06 / Run Locally

### Requirements

- Node.js and npm
- Git
- A configured Supabase project for database-backed features
- Appropriate environment credentials

### 1. Clone the repository

```bash
git clone https://github.com/azinamouto/kopi-site.git
cd kopi-site
```

### 2. Install dependencies

```bash
npm install
```

Or use `npm ci` for installation from the committed lockfile.

### 3. Configure your environment

Create a `.env` file using the provided example:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Configure the relevant variables:

```dotenv
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

GOOGLE_CLIENT_ID=
```

Other variables are documented in `.env.example`.

**Security:** Never commit real credentials, service-role keys, administrator passwords, or private API keys to the repository. Service-role credentials must remain server-side.

Apply the database migrations and set up staff accounts as described in [Deployment Notes](#08--deployment-notes) before testing checkout.

### 4. Start the development server

```bash
npm run dev
```

The Express development server is configured to use:

```text
http://localhost:3005
```

### 5. Additional commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start the local server with `tsx` |
| `npm run build` | Build the storefront and bundled Express server |
| `npm run start` | Start the bundled server |
| `npm run preview` | Preview static pages from `npm run build` without the order API |
| `npm run lint` | Run TypeScript checking |
| `npm run build:vercel` | Generate the static deployment output |

Run the order UI and API regression checks without connecting to the hosted database:

```bash
node scripts/test-order-ui.mjs
node scripts/test-private-orders.mjs
node scripts/test-staff-session.mjs
node scripts/test-order-archive.mjs
```

---

## 07 / Live Order Tracking

Choosing **Card / Apple Pay** reveals an optional demo: copy the sample card’s details or choose a card from the mock wallet. Neither preview collects a full card number, connects to Apple Wallet, or sends sample details with the order. Payment is still due at pickup or on delivery.

The menu reads current stock and prices from `GET /api/products` on Express or Vercel. If that service is unavailable, customers can still search the last loaded menu or the bundled public catalog. The preview cannot be ordered from, and a successful empty catalog stays empty.

Checkout asks customers to choose a memorable receipt passcode of 1–8 characters (for example, `MinJi7`). Passcodes ignore case. On the checkout browser the passcode is enough; on another browser, enter it with the full checkout mobile number, or the checkout email if no valid Philippine mobile was supplied. Contact details are optional for pickup. Customers without a recovery contact can use the private receipt link or scan the printed QR on another device. Clearing cookies removes same-browser recovery. If a passcode is already used on this browser or with the same contact, choose another; the bag is kept.

The private link and locally generated QR contain an opaque token in the URL fragment, never the passcode or contact. Anyone with that link can see the order’s status, fulfillment method and order time, but not names, addresses, phone numbers, or cart contents. Previously issued 32-character receipt codes and links continue to work.

Status updates appear automatically while the tracker is open and visible. Only signed-in staff can change the status. Older numeric tickets remain available to staff but cannot be looked up on the customer tracker.

See [NOTIFICATIONS.md](./NOTIFICATIONS.md) for polling and alert behavior.

---

## 08 / Deployment Notes

Vercel serves the static storefront and runs the Node handlers in `api/` separately. The full Express or WebSocket server isn't required for ordering or tracking.

1. Back up the existing Supabase database and rehearse [`migrations/001-private-orders.sql`](./migrations/001-private-orders.sql) against a staging copy. Verify the `public` tables and order ID sequences match the repo schema; review any custom order views, RPCs, publications, or policies for browser access. Never rerun [`supabase_schema.sql`](./supabase_schema.sql) on an existing shop: its seed upsert can overwrite menu edits. Use it only for a fresh project.
2. In **Vercel > Project Settings > Environment Variables**, add all three variables from the same Supabase project: `SUPABASE_URL` (HTTPS project root), `SUPABASE_ANON_KEY` (public anon or publishable key), and `SUPABASE_SERVICE_ROLE_KEY` (mark Sensitive; use a secret or legacy service-role key). Keep Vercel system variables enabled, and use separate staging credentials for Preview. Only the URL and public key are copied to `config.js`.
3. Rehearse [`migrations/002-receipt-passcodes.sql`](./migrations/002-receipt-passcodes.sql) after migration 001. Set a stable, random, server-only `RECEIPT_LOOKUP_SECRET` (at least 32 random bytes) before enabling passcodes. If omitted, the service-role key is used; changing the lookup secret breaks short-code recovery for existing orders, but not their private links. Set up [staff sign-in](#staff-sign-in) before releasing.
4. Rehearse [`migrations/003-order-archive.sql`](./migrations/003-order-archive.sql) after 002. The new staff queue requires it even if archiving is disabled. Once authorized, apply outstanding migrations **in numeric order** before deploying. They retain existing rows. Do not restore public order policies as a rollback. If using Supabase Realtime, include `public.products` only, not order tables; visible menus also poll every 15 seconds.
5. Verify pickup and delivery receipts, scan a QR, test a staff status change, and confirm public and customer order reads/writes are denied. Edit a test product as staff and check a separate customer session updates without reload.

The repository's deployment script:

```bash
npm run build:vercel
```

The build creates the allowlisted `dist/` static output, including the browser QR encoder. Private environment files, SQL, and server source are not copied there. Serving `dist/` alone doesn't provide the order APIs.

### Staff Sign-In

Open `/kkeopisecretportal` directly or, on a customer page, hold **Ctrl + A + S + D** together. The shortcut only reveals the sign-in screen; staff credentials and server-side authorization are still required.

- **Owner username (no Supabase Auth account required):** Set `ADMIN_USER` to your existing username and `ADMIN_PASSWORD` to a new unique password of 16–256 characters. For Vercel, add them in **Project Settings → Environment Variables** and mark the password **Sensitive**. Locally, put them in the git-ignored `.env` and restart `npm run dev`. Then enter the username and new password at `/kkeopisecretportal`. The order migration and server-only Supabase key are required for the login rate limit; no additional migration is needed. Do not reuse any password previously shared or stored in frontend configuration.
- **Individual staff accounts:** Create confirmed email/password users in Supabase Auth and set `app_metadata.role` to `staff` or `admin` through the Auth Admin API. Staff use their email and password at `/kkeopisecretportal` and must sign in again after a role change. Neither `user_metadata` nor the public profile table grants staff access.

### Order Archive

In **Admin → Orders**, **Archive finished orders** moves every completed or cancelled order out of the shared queue, regardless of the current search or filter. It never hides pending, confirmed, preparing, or ready orders. Staff can open **Archived** to review tickets; admins can **Restore** an individual ticket without changing its final status. Both lists show the latest 250 in their respective view. Daily totals use the full Manila business day, and the recent-orders CSV and customer tracking still include archived receipts.

Both archiving and restoring require a signed-in owner or verified `admin` and a fresh archive password on every request. A regular `staff` account cannot change the archive, even with the password. Set `ORDER_ARCHIVE_PASSWORD` separately from the login password in the server environment (a Sensitive variable on Vercel), then restart or redeploy. If it is missing, archive writes are disabled. Use a unique production secret, not one shared in chat. Never put it in `config.js` or other browser assets.

---

## 09 / Development Philosophy

```text
01  DESIGN WITH CHARACTER
    A recognizable experience is better than a generic template.

02  INTERACTION WITH PURPOSE
    Motion should guide attention and support the interface.

03  FUNCTION BEFORE ILLUSION
    A working flow matters more than an impressive screenshot.

04  ENGINEER FOR REAL USE
    Reliability, maintainability, and security are part of design.

05  KEEP EVOLVING
    Explore, test, refine, repeat.
```

KKEOPI serves as both a coffeehouse website concept and a practical exercise in connecting frontend design with application functionality.

The project continues to explore expressive web interfaces, digital ordering workflows, and real-time user experiences.

---

## 10 / Credits

**Project:** KKEOPI — Coffeehouse Web Experience

**Development:** [azinamouto](https://github.com/azinamouto)

**Focus:** Frontend engineering, user experience, application development, and digital coffeehouse systems.

Built with code, curiosity, and a very reasonable appreciation for coffee.

---

<div align="center">

### ONE MORE CUP?

*Some ideas are brewed. Others are built.*

**커피와 코드, 그리고 작은 아이디어들.**

*Coffee, code, and little ideas.*

[![Repository](https://img.shields.io/badge/EXPLORE_REPOSITORY-3B291F?style=for-the-badge&logo=github&logoColor=white)](https://github.com/azinamouto/kopi-site)

<sub>DESIGNED TO FEEL GOOD. ENGINEERED TO WORK.</sub>

**KKEOPI © — Crafted with care.**

</div> 
