# Pilar Admin Portal

The Administrative Portal of the LGU digital platform for the **Municipality of
Pilar, Sorsogon** (Region V — Bicol, 49 barangays). LGU personnel use it to:

- process document requests (Dokyu) and assistance requests (Tulong)
- manage constituents, households and resident profiling
- publish announcements, banners and events (Balita)
- run Sakuna, the disaster-management module (incidents, evacuation centres,
  relief, damage assessment, BDRRMC forms)
- manage personnel, roles and permissions, reports and settings

There is no citizen portal in this repository.

There is no backend yet: in demo mode (the default) the portal runs on sample
data in the browser. When an API exists, the same code talks to it over HTTP.

## Run it locally

Requirements: PHP 8.3, Composer, Node 20.

```bash
composer install
cp .env.example .env
php artisan key:generate
npm ci
npm run build          # required: without the Vite manifest every route 500s
php artisan serve --port=8001
```

Open http://127.0.0.1:8001 — it lands on the LGU personnel sign-in.

### Demo mode (default, no backend needed)

`VITE_DEMO_MODE=true` in `.env` runs the whole portal on sample data inside the
browser: `resources/js/api/demo/` answers every API call the pages make.

- Sign in with any password. The Employee ID picks the role: `SA-001` Super
  Admin, `MA-001` Municipal Admin, `DH-001` Department Head, `DS-001` Staff
  (all personnel are in `config/pilar_rbac.php`).
- Changes you make (approvals, new records) are kept in this browser's
  localStorage. To start over, run `pilarDemoReset()` in the browser console
  and reload.
- The demo reads config fixtures from `resources/js/api/demo/fixtures.json`;
  after editing `config/pilar*.php`, run `php scripts/demo-fixtures.php`.

### With a real backend

Set `VITE_DEMO_MODE=false` and `VITE_API_BASE_URL` to the API (for a local
Laravel API, `http://localhost:8000/api/v1`), then `npm run build` again,
because Vite bakes both into the bundle.

## Building the deployable site

```bash
npm run build && php export.php    # writes dist/ (static HTML, no PHP at runtime)
```

In production there is no PHP: `export.php` renders every route to flat HTML
in `dist/`, so every API call is a browser call to Pilar-Backend.

## Tests

```bash
php artisan test
bash scripts/gate.sh   # full check (build, tests, static export) before an important push
```

There is no pre-push hook: the gate is run by hand.

## Branding

- Seal: `public/images/pilar/pilar-seal.png` (transparent background; 128 and
  64 px sizes beside it, and `public/favicon.ico`).
- Colours come from the seal; see the `--color-seal-*` tokens in
  `resources/css/app.css`.
- Resident photos, ID images and barangay seals under `public/images/pilar/`
  are **placeholders**. Scenic photos are generic stand-ins; replace them with
  real Pilar photography.

## Stack

Laravel 12 (routes and views only) · Blade · TailwindCSS 4 · Alpine.js ·
Chart.js · Lucide · Vite.
