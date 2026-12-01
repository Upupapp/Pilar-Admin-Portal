# Pilar Admin Portal — Project Constitution

Municipality of Pilar, Sorsogon (Region V — Bicol Region), 49 barangays.
The canonical barangay list lives in `config/pilar.php` — always pull
barangay names from there rather than hardcoding a list in a view.

## What this project is

The **Administrative Portal** of the Pilar LGU digital platform: LGU personnel
process document (Dokyu) and assistance (Tulong) requests, manage constituents
and resident profiling, publish communications (Balita), and run the Sakuna
disaster-management module. There is **no citizen portal** and no public
website in this repo. It is fully separate from any other LGU's platform.

There is no backend yet (owner, 2026-12-01: UI first). With
`VITE_DEMO_MODE=true` every API call is answered in the browser by
`resources/js/api/demo/` (one module per area, sample data persisted in
localStorage). A future backend is a separate repository; this repo talks to it
only over HTTP via `VITE_API_BASE_URL`.

## Hard rule: frontend only

Never generate: Controllers (beyond a bare `Route::view`/closure to return a
Blade view), Models, Migrations, Seeders, APIs, business logic, DB queries,
auth logic, authorization logic, or middleware. Those belong in Pilar-Backend.

## Tech stack

Laravel 12 (routes/views only) · Blade components · TailwindCSS 4 · Alpine.js ·
Lucide icons · Chart.js · Vite.

## Brand

Colours come from the Pilar municipal seal (`public/images/pilar/pilar-seal.png`):
navy ring `#002967`, sea blue `#1766c4`, sky `#bde0fc`, rice gold `#f9b233`,
palm green `#2e8b3a`, red `#d90102`. They are `--color-seal-*` tokens in
`resources/css/app.css`; the `navy-*`, `brand-*` and `gold-*` scales are built on
them. The Administrative Portal is English-only.

## Administrative Portal structure

Dashboard · Appointments · Document Requests (Dokyu) · Assistance Requests
(Tulong) · Payments · Constituents (registry, profiling, data quality) · Papeles ·
Communications (Balita) · Reports & Analytics · User Management (personnel,
roles, permissions, departments) · Internal Forms · Sakuna · Settings.

## Standard workflows

- **Document Requests (Dokyu)**: Submitted → Under Verification → Approved → Mark to Release → Released, with a correction branch (Under Verification → Under Review → Resubmitted → back into verification) and a terminal Rejected outcome — see PROCESS_TAB_FLOW.txt PART 1.
- **Citizen Assistance (Tulong)**: Submitted → Initial Screening → Assessment → For Approval → Assistance Processing → Ready for Release → Completed, with Needs Requirements / Returned for Reassessment side states and terminal Rejected/Cancelled outcomes — see PROCESS_TAB_FLOW.txt PART 2.
- **Announcements**: Draft → Review → Publish → Archive

## Universal status system

Reuse exactly these names everywhere — never invent new ones. `x-ui.badge`
renders all nineteen, and they fall on **three separate axes**. Do not mix them.

**1. Request lifecycle (15).** The state of a Dokyu or Tulong request:

Draft, Submitted, Pending Review, Under Verification, Assigned, Processing,
Under Review, Resubmitted, Approved, Rejected, Mark to Release, Released,
Completed, Cancelled, Archived.

Documented exception: Tulong (citizen assistance requests) deliberately runs
its own extended, case-management-specific status vocabulary instead of this
list — see PROCESS_TAB_FLOW.txt PART 2 for the full lifecycle and rationale.
Dokyu and all other services still follow the list above unchanged.

**2. Account access tier (2).** The state of an ACCOUNT — never of a request,
and never of a record:

Verified, Unverified.

This is the tier that gates service access: only a `Verified` account gets full
Dokyu/Tulong access. It is binary on purpose — an account either may transact or
may not.

**3. Record verification ladder (4).** How well a CONSTITUENT RECORD is
evidenced — an individual, family or household. Never an account, never a
request:

Unverified → For Validation → Partially Verified → Verified.

Ruled 2026-08-30 (B-022). Axis 2 previously claimed to cover records as well as
accounts and listed only two values, while the `verification` field in
`config/pilar_constituents.php` carries four:

    Verified 36 · Partially Verified 33 · Unverified 15 · For Validation 3

`Partially Verified` is the second most common value in that file. Neither it
nor `For Validation` was listed or styled, and `x-ui.badge` resolved an unlisted
label to **Draft's** styling — so the label read correctly while the colour said
"inactive". A missing vocabulary entry looked like a styling nit rather than a
data defect. Both are now styled, and an unlisted status gets a distinct neutral
treatment plus a `data-unknown-status` marker instead of impersonating Draft.

**Do not collapse axes 2 and 3.** They share two words and mean different
things: an account is Verified when it may transact; a record is Verified when
its evidence is complete. A record can be `Partially Verified` while its owner's
account is plainly `Unverified`. Collapsing them is the same mistake as
collapsing the tier with the lifecycle, one level down — and it is how the
mobile app ended up degrading `Verified` to `Draft` and locking citizens out of
Dokyu.

### Why these axes exist

Both verification axes were absent from this list until 2026-08-30, and the list
is what every other codebase builds its enum from — none of them can see this
repo's Blade or its fixtures. The omission has already cost two clients:

- the **mobile app** built an enum from the 15, had no `Verified`, silently
  degraded it to `Draft`, and locked verified citizens out of Dokyu;
- the **backend** built `Status::ALL` from the same 15, ended up with no access
  tier at all, and accepted requests from citizens this UI refuses — a client
  stricter than the server, about who may request a government document.

The two axes were then added as one, which was still wrong: a single
Verified/Unverified pair cannot describe both `access_level` on an account and
`verification` on a constituent record, because the record field carries four
values and the account field two. Splitting them into axes 2 and 3 is the
correction, and the paragraph above about not collapsing them is the rule that
came out of it.

**Never set a request's status to `Verified`.** A request that has passed
verification is `Approved`. `Verified` describes either an ACCOUNT (axis 2, may
transact) or a RECORD (axis 3, evidence complete) — never a request.

The ACCOUNT tier gates service access. **It is the server's field to own.** Deriving it in a Blade
view (as `admin/constituents.blade.php` still does) means every client
re-derives it, and two of two got it wrong; read it from the API's
`access_level` once that is wired.

**Now in the contract (verified 2026-08-30, backend `de7b449`).** The backend's
owner ruled B-035 and published both record axes on
`GET /api/v1/admin/residents` and `/admin/households`:

    status         Active | Under Review                                    (axis 3a, activity)
    verification   Unverified | For Validation | Partially Verified | Verified  (axis 3, ladder)

Contract field names, not renamed — the collision with the request lifecycle is
handled by pinning the closed sets on both sides, which is what axis 3 and
`ModuleVocabularyTest` do here.

**Still derived in Blade, and that is not yet a defect to fix.** The fields exist
in the CONTRACT; there is no reachable endpoint for a static export to call
(`VITE_API_BASE_URL` is still a placeholder, and production is flat files on a
CDN). So `admin/constituents.blade.php` continues to derive `access_level`, and
switching it is a one-line change per view — TAB 04 gave each view a single data
seam — the moment an API is actually deployed. It belongs with TAB 06's adoption,
for the same reason: wiring a read to an endpoint that does not answer replaces
working data with a guaranteed failure.

### Module-local vocabularies — ruled 2026-08-30 (B-018)

The three axes above govern **requests, accounts and records**. They are not the
only enumerated values in the platform, and "never invent new ones" was never
meant to forbid a module from having its own vocabulary for its own domain —
read that way it would make a data-quality queue illegal.

The Constituents module has three, measured from
`config/pilar_constituents.php`. They are **closed sets too**: add a value
here before using it, exactly as with the axes above.

| Vocabulary | Values | Used by |
| --- | --- | --- |
| **Record activity** | Active · Under Review | `households[].status`, `families[].status`, `individuals[].status` |
| **Profiling coverage** | Not Started (Re-visit Required) · In Progress · Needs Follow-up · Complete | `barangayCoverage[].status` |
| **Issue triage** | Open · In Review · Resolved | `dataQualityIssues[].status`, `individuals[].incident_reports[].status` |
| **Identity verification** (2026-10-09) | Pending · In Progress · Verified · Failed · Requires Review · Revoked | `identity_status` on a citizen account, `identity.status` from `GET /citizen/verification/id` and `GET /admin/citizens/{accountNo}` (backend `CitizenAccount::IDENTITY_STATUSES`) |
| **Sakuna casualty case** (2026-10-30; injured, 2026-11-14) | Missing · Found safe · Found injured · Found deceased · Injured · Died of injuries · Deceased · Unidentified · Identified · Closed; validation For validation · Validated; category dead · injured · missing · safe | a person on the Casualties tab (`sakuna_incident_persons`) |

**Identity verification is not residency.** It says whether the person is who
their ID says (an automated Didit check of the document, the selfie against the
ID's photo, and the selfie's liveness - or an officer, by hand, with a reason).
Residency is still the account `status` the officer decides. An officer can
revoke a verified identity (with a reason); that drops `access_level` to
Unverified without touching `status`, and only an officer restores it. Its
`Verified` is not axis 2's or axis 3's: render it through its own class map
(`identityPillClass` / `identityPill`), never `x-ui.badge`.

Where the ID and selfie are captured is the server's `capture` (on
`GET /citizen/verification/id`): `hosted` sends the resident to Didit's page
(`POST /citizen/verification/session`, `platform: web`) and, back on
`/citizen/profile?verification=done`, asks the server to read the result
(`.../session/{id}/sync`); `own` keeps the portal's form with the live-camera
selfie. The portal never decides the outcome from the redirect itself.

Nested REQUEST rows are not module-local and do use the lifecycle:
`individuals[].document_requests[].status`, `.assistance_requests[].status` and
`.services[].status` all draw from the 15.

**Two name collisions to know about, because both look like typos and are not:**

- `In Review` (issue triage) is **not** `Under Review` (request lifecycle). One
  is a data-quality ticket being worked; the other is a citizen's request needing
  correction.
- `Under Review` appears in BOTH the request lifecycle and record activity. On
  `individuals[].status` it means the record is being checked — currently one
  resident, RES-2026-031, whose `verification` is `Unverified`. That is
  coherent, but if a client builds one enum for "status" across both it will
  merge two unrelated meanings.

None of these values reaches `x-ui.badge`: every badge call site passes a
literal canonical status, and these render through their own class maps. If one
is ever routed through the badge it will render with the unknown-status
treatment and a `data-unknown-status` marker rather than silently borrowing
Draft's grey — which is the point of that change.

`tests/Feature/StatusVocabularyTest.php` asserts that this list, `x-ui.badge`
and the actual constituent DATA all agree, that axes 2 and 3 keep sharing exactly
`Verified` and `Unverified`, and that every module-local vocabulary above matches
the values actually present in the fixtures — so neither a drift, a well-meaning
merge, nor a quietly invented fourth coverage state can pass unnoticed.

## Component architecture

Always build reusable Blade components — never duplicate UI. Expected
component library: buttons, cards, tables, forms, inputs, status badges,
modals, drawers, sidebars, topbars, breadcrumbs, charts, statistic cards,
notifications, empty states, skeleton loaders, pagination, search.

Before writing new markup: check whether an existing component covers it,
extend existing layouts, follow established naming conventions, keep
folders organized, refactor rather than duplicate.

## Mock data

Always realistic Philippine LGU content: Filipino names, real Pilar,
Sorsogon barangays (see `config/pilar.php`), realistic announcements/
document requests/citizen data. No Lorem Ipsum unless explicitly requested.

## Development process for every task

1. Understand the feature.
2. Reuse existing layouts/components before creating new ones.
3. Build modular, scalable code.
4. Add modern interactions by default (see design philosophy above).
5. Make it responsive.
6. Use realistic mock data.
7. Keep visual consistency with what's already built.
8. Keep it structured so backend integration later is straightforward.

Never redesign existing patterns unless the user explicitly instructs it.

## Output bar

Every deliverable: production-ready, enterprise-grade, responsive,
accessible, beautiful, modern, premium, interactive, modular, scalable,
backend-ready, frontend-only.
