// Dashboards, Reports, Notifications and Internal Forms for the demo backend.
//
//   GET  /admin/dashboard                      the Overview (resources/views/admin/dashboard.blade.php)
//   GET  /admin/dashboard/subjects             which views, offices and barangays an account has
//   GET  /admin/dashboard/inbox                "Needs your action"
//   GET  /admin/dashboard/department           an office's dashboard (resources/js/dashboards.js deptDashboard)
//   GET  /admin/dashboard/barangay             a barangay's dashboard (brgyDashboard)
//   GET  /admin/dashboard/summary?area=        desk, records, balita, sakuna (areaDashboard)
//   GET  /admin/reports                        the data exports and the printable catalog (meta.printable)
//   GET  /admin/reports/runs                   Recently Generated
//   GET  /admin/reports/{key}                  an analytics report, or a printed report sheet
//   POST /admin/reports/{key}/print|export     recorded as a run
//   GET  /admin/notifications                  the bell and the Notifications page
//   POST /admin/notifications/{id}/read, /admin/notifications/read-all
//   GET  /admin/internal-forms                 the forms (config/pilar_internal_forms.php)
//   GET  /admin/internal-forms/submissions(/{ref}), POST .../{ref}/decide, POST /admin/internal-forms/{key}/submit
//
// Every figure is computed from the records the other pages list: the Dokyu
// requests and payments, the Tulong cases, the Constituents registry, the
// Communications posts and events, and the Sakuna incidents, centres, relief
// and damage reports, each by its own dates. Totals, status breakdowns,
// "today" and "this month" figures, per-barangay rows, trend charts and the
// printed reports therefore agree with the pages they link to. Only what the
// user changes here is kept in localStorage: notifications read, internal
// forms filed and decided, report runs.
import { on, collection, persist, page, one, fail, rng, pick, int, handle, BARANGAYS, fixtures, FIRST_NAMES_F, FIRST_NAMES_M, SURNAMES } from '../core';
import { dashboardRequests as dokyuRequests, dashboardQueues as dokyuQueues, dashboardPayments as dokyuPayments, dashboardActivity as dokyuActivity } from './dokyu';
import { dashboardRequests as tulongRequests, dashboardSessionsThisWeek, dashboardActivity as tulongActivity } from './tulong';
import { dashboardQueues as adminQueues, dashboardCommunications } from './admin';
import { dashboardSakuna } from './sakuna';
import { dashboardResidentDates } from './constituents';

/* ================================================================ time */

const DAY = 86400000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n, w = 2) => String(n).padStart(w, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TODAY = (() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
})();
const TODAY_YMD = ymd(TODAY);
const THIS_YEAR = TODAY.getFullYear();

function dayDate(ago) {
    const d = new Date(TODAY);
    d.setDate(d.getDate() - ago);
    return d;
}

/** Days before today of a Y-m-d (negative for a day still to come). */
function agoOf(value) {
    const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
    return Math.round((TODAY.getTime() - new Date(y, m - 1, d).getTime()) / DAY);
}

/** An ISO time on that day at a working hour, never later than now. */
function atTime(ago, r) {
    const d = dayDate(ago);
    d.setHours(8 + Math.floor(r() * 9), Math.floor(r() * 60), 0, 0);
    if (d.getTime() > Date.now()) return new Date(Date.now() - (5 + Math.floor(r() * 110)) * 60000).toISOString();
    return d.toISOString();
}

const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const longDate = (v) => {
    const [y, m, d] = String(v).slice(0, 10).split('-').map(Number);
    return `${MONTHS[m - 1]} ${d}, ${y}`;
};

function periodLabel(from, to) {
    const [fy, fm, fd] = from.split('-').map(Number);
    const [ty, tm, td] = to.split('-').map(Number);
    if (fy === ty && fm === tm) return fd === td ? `${MONTHS[fm - 1]} ${fd}, ${fy}` : `${MONTHS[fm - 1]} ${fd}–${td}, ${fy}`;
    if (fy === ty) return `${MONTHS[fm - 1]} ${fd} – ${MONTHS[tm - 1]} ${td}, ${fy}`;
    return `${MONTHS[fm - 1]} ${fd}, ${fy} – ${MONTHS[tm - 1]} ${td}, ${ty}`;
}

/** The period asked for (from/to), this month to date by default. */
function periodOf(query = {}) {
    let from = isYmd(query.from) ? query.from : TODAY_YMD.slice(0, 8) + '01';
    let to = isYmd(query.to) ? query.to : TODAY_YMD;
    if (from > to) [from, to] = [to, from];
    return { from, to, label: periodLabel(from, to), fromAgo: agoOf(from), toAgo: agoOf(to) };
}

const inP = (ago, p) => ago !== null && ago !== undefined && ago <= p.fromAgo && ago >= p.toAgo;
const periodOut = (p) => ({ from: p.from, to: p.to, label: p.label });

const SPAN = 730;
const MONTH_OF = Array.from({ length: SPAN + 1 }, (_, ago) => ymd(dayDate(ago)).slice(0, 7));
const monthOf = (ago) => (ago === null || ago === undefined ? null : ago >= 0 && ago <= SPAN ? MONTH_OF[ago] : ymd(dayDate(ago)).slice(0, 7));
const monthWord = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return MONTHS[m - 1].slice(0, 3) + ' ' + y;
};

/** The last n months, 'YYYY-MM', oldest first. */
function monthsBack(n) {
    const out = [];
    for (let i = n - 1; i >= 0; i -= 1) out.push(ymd(new Date(TODAY.getFullYear(), TODAY.getMonth() - i, 1)).slice(0, 7));
    return out;
}

/** The months a period touches, 'YYYY-MM', at most 24. */
function monthsOf(p) {
    const out = [];
    const [fy, fm] = p.from.split('-').map(Number);
    const [ty, tm] = p.to.split('-').map(Number);
    let y = fy;
    let m = fm;
    while ((y < ty || (y === ty && m <= tm)) && out.length < 24) {
        out.push(`${y}-${pad(m)}`);
        m += 1;
        if (m > 12) { m = 1; y += 1; }
    }
    return out;
}

/* ============================================================ helpers */

function hash(s) {
    let h = 2166136261;
    for (const ch of String(s)) {
        h ^= ch.charCodeAt(0);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

const sumBy = (rows, key) => rows.reduce((s, row) => s + (Number(typeof key === 'function' ? key(row) : row[key]) || 0), 0);
const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n) => Number(n || 0).toLocaleString('en-PH');
const pct = (part, whole) => (whole ? Math.round((part * 1000) / whole) / 10 : 0);

function fullName(r, sex = r() < 0.55 ? 'female' : 'male') {
    const first = pick(r, sex === 'female' ? FIRST_NAMES_F : FIRST_NAMES_M);
    const middle = pick(r, SURNAMES);
    let last = pick(r, SURNAMES);
    if (last === middle) last = SURNAMES[(SURNAMES.indexOf(middle) + 1) % SURNAMES.length];
    return `${first} ${middle.charAt(0)}. ${last}`;
}

/* ============================================================ accounts */

const ACCOUNTS = fixtures.pilar_rbac?.accounts || [];
const ADMIN = new Set(['super_admin', 'municipal_admin']);
const DEPT_ROLES = new Set(['department_head', 'department_staff']);

/** The signed-in demo account (auth.js keeps its id in localStorage). */
function me() {
    let id = null;
    try {
        id = localStorage.getItem('pilar_demo_v1:signed_in') || sessionStorage.getItem('pilar_demo_v1:signed_in');
    } catch {
        id = null;
    }
    return ACCOUNTS.find((a) => a.id === id) || ACCOUNTS[0] || { id: 'SA-001', name: 'Administrator', roleKey: 'super_admin', dept: 'Office of the Municipal Mayor', scope: 'Municipal', moduleKeys: [] };
}

const brgyOf = (a) => (a.scope && a.scope !== 'Municipal' ? a.scope : null);
const canModule = (a, m) => ADMIN.has(a.roleKey) || !(a.moduleKeys && a.moduleKeys.length) || a.moduleKeys.includes(m);
const MAYOR = fixtures.pilar?.officials?.mayor || 'Hon. Dennis A. Sy-Reyes';
const VICE_MAYOR = fixtures.pilar?.officials?.vice_mayor || 'Hon. Celso Y. Lao Jr.';

/* ============================================================= offices */

const TULONG_TYPES = fixtures.pilar_tulong_types?.types || [];
const MUNI_DOCS = fixtures.pilar_municipal_documents?.documents || [];
const BRGY_DOC_BOOK = fixtures.pilar_barangay_documents || {};
const BRGY_DOC_LIST = Object.values(BRGY_DOC_BOOK)[0]?.documents || [];

const OFFICE_DEFS = [
    { name: 'Municipal Social Welfare & Development Office', short: 'MSWDO', head: 'Corazon Villareal', head_position: 'Municipal Social Welfare and Development Officer', staff: 'Social Welfare Officer I' },
    { name: 'Office of Senior Citizens Affairs', short: 'OSCA', head_position: 'OSCA Head', staff: 'Administrative Aide III' },
    { name: 'Public Employment Service Office', short: 'PESO', head: 'Aileen R. Labalan', head_position: 'PESO Manager', staff: 'Labor and Employment Assistant' },
    { name: 'Office of the Municipal Civil Registrar', short: 'MCRO', head: 'Marivic Ong', head_position: 'Municipal Civil Registrar', staff: 'Registration Officer I' },
    { name: "Municipal Treasurer's Office", short: 'MTO', head: 'Rogelio M. Gamba', head_position: 'Municipal Treasurer', staff: 'Revenue Collection Clerk II' },
    { name: 'Business Permits & Licensing Office', short: 'BPLO', head: 'Kristine A. Lanuza', head_position: 'BPLO Head', staff: 'Licensing Officer I' },
    { name: 'Municipal Planning & Development Office', short: 'MPDO', head: 'Engr. Noel B. Lomibao', head_position: 'Municipal Planning and Development Coordinator', staff: 'Project Development Officer I' },
    { name: 'Municipal Agriculture Office', short: 'MAO', head: 'Rodel F. Gerona', head_position: 'Municipal Agriculturist', staff: 'Agricultural Technologist' },
];

// How often each is asked for, against the others of its kind.
const TULONG_W = { tulong_medical: 30, tulong_burial: 7, tulong_financial: 14, tulong_educational: 9, tulong_food: 6, tulong_shelter: 2, tulong_pension: 9, tulong_tupad: 6, tulong_solo_parent: 3, tulong_transport: 3, tulong_assistive_device: 2, tulong_referral_letter: 4, tulong_social_case_study: 3, tulong_cdc: 3, tulong_kabuhayan: 2, tulong_tesda: 2 };
const TULONG_AMOUNT = { tulong_medical: [2000, 10000], tulong_burial: [5000, 10000], tulong_financial: [1000, 5000], tulong_educational: [2000, 3000], tulong_shelter: [3000, 10000], tulong_pension: [6000, 6000], tulong_tupad: [3950, 3950], tulong_solo_parent: [1000, 1000], tulong_transport: [500, 2000], tulong_kabuhayan: [5000, 15000], tulong_food: [0, 0] };
const DOC_W = { mcro_live_birth: 14, mcro_death: 3, mcro_marriage: 4, mcro_marriage_license: 2, mcro_fetal_death: 0.3, mcro_delayed_registration: 1.5, dokyu_residency: 6, dokyu_cedula: 12, dokyu_rpt: 3, dokyu_business_new: 1.5, dokyu_business_renewal: 4, dokyu_indigency: 8, msw_pwd_id: 1.5, msw_solo_parent_id: 1, osca_senior_citizen: 2.5, municipal_pet_registration: 1, locational_clearance: 0.6 };
const BRGY_DOC_W = { brgy_clearance: 10, brgy_residency: 6, brgy_indigency: 7, brgy_business_clearance: 2, brgy_first_time_jobseeker: 2, brgy_cert_general: 3, brgy_business_permit: 1.5 };

/** The calendar days a service allows, from "3-5 working days" or "Same day". */
function allowedDays(text, fallback) {
    if (/same day/i.test(String(text || ''))) return 2;
    const nums = String(text || '').match(/\d+/g);
    const n = nums ? Math.max(...nums.map(Number)) : fallback;
    return Math.ceil(n * 1.4);
}

const OFFICES = OFFICE_DEFS.map((def) => {
    const r = rng(hash('office' + def.short));
    const aid = TULONG_TYPES.filter((t) => t.office === def.name).map((t) => ({ key: t.key, name: t.name, type: 'tulong', office: def.name, w: TULONG_W[t.key] ?? 0.8, allowed: allowedDays(t.days, 7), amount: TULONG_AMOUNT[t.key] || null }));
    const docs = MUNI_DOCS.filter((d) => d.office === def.name).map((d) => ({ key: d.key, name: d.name, type: 'dokyu', office: def.name, w: DOC_W[d.key] ?? 1, allowed: allowedDays(d.days, 5), feeText: d.fee }));
    const services = [...aid, ...docs];
    const officers = ACCOUNTS.filter((a) => a.dept === def.name && a.roleKey === 'department_staff').map((a) => a.name);
    while (officers.length < (def.short === 'MSWDO' ? 5 : 3)) officers.push(fullName(r));
    return { ...def, head: def.head || fullName(r), services, types: [...new Set(services.map((s) => s.type))], officers };
}).filter((o) => o.services.length);

const OFFICE_BY_NAME = Object.fromEntries(OFFICES.map((o) => [o.name, o]));
const BRGY_SERVICES = BRGY_DOC_LIST.map((d) => ({ key: d.key, name: d.name, type: 'dokyu', office: 'Barangay Hall', brgy: true, w: BRGY_DOC_W[d.key] ?? 0.6, allowed: allowedDays(d.days, 1), feeText: d.fee }));
const serviceOut = (s) => ({ key: s.key, name: s.name, type: s.type });

function officeOfAccount(a) {
    return OFFICES.find((o) => o.name === a.dept) || null;
}

/** The offices whose dashboard and reports an account may open. */
function officesFor(a) {
    if (DEPT_ROLES.has(a.roleKey)) {
        const own = officeOfAccount(a);
        return own ? [own] : [];
    }
    if (ADMIN.has(a.roleKey) || ['front_desk', 'records_officer'].includes(a.roleKey)) return OFFICES;
    return [];
}

/** The barangays whose dashboard an account may open. */
function barangaysFor(a) {
    const own = brgyOf(a);
    if (own) return BARANGAYS.includes(own) ? [own] : [];
    if (ADMIN.has(a.roleKey) || ['front_desk', 'records_officer'].includes(a.roleKey)) return [...BARANGAYS];
    return [];
}

const officeEntry = (o) => ({ name: o.name, short: o.short, types: o.types, services: o.services.map(serviceOut), head: o.head, head_position: o.head_position });

/* ========================================================== barangays */

// Each barangay's share of the requests over time follows its PSA 2020
// census population (config/pilar.php barangay_profiles), 1 = the average.
const POP_2020 = BARANGAYS.map((b) => Number(fixtures.pilar?.barangay_profiles?.[b]?.population_2020) || 0);
const POP_AVG = (POP_2020.reduce((s, n) => s + n, 0) / Math.max(1, POP_2020.filter(Boolean).length)) || 1;
const BRGY_W = BARANGAYS.map((b, i) => (POP_2020[i] ? POP_2020[i] / POP_AVG : 0.45 + rng(7100 + i * 13)() * 1.6));
const BRGY_TOTAL_W = BRGY_W.reduce((s, w) => s + w, 0);
function pickBrgy(r) {
    let t = r() * BRGY_TOTAL_W;
    for (let i = 0; i < BARANGAYS.length; i += 1) {
        t -= BRGY_W[i];
        if (t <= 0) return BARANGAYS[i];
    }
    return BARANGAYS[BARANGAYS.length - 1];
}

/** PSA census population of a barangay (2020), or of the municipality (2024 if published). */
const PROFILES = fixtures.pilar?.barangay_profiles || {};
const CENSUS = fixtures.pilar?.population || {};
const censusOf = (b) => (b ? PROFILES[b]?.population_2020 ?? null : CENSUS['2024'] ?? CENSUS['2020'] ?? null);
const censusYear = (b) => (b ? '2020' : CENSUS['2024'] ? '2024' : '2020');
const censusLabel = (b) => `PSA ${censusYear(b)} census`;

/* The registry as the Constituents pages list it: residents, households,
   families, citizen accounts and open data issues, read through the same
   routes (core.js handle()) once per page load and kept here. */
let REGISTRY = { residents: [], households: [], families: [], accounts: [], issues: [] };
let registryAt = 0;
let registryLoading = null;

async function listAll(url, params = {}) {
    const rows = [];
    for (let p = 1; p <= 60; p += 1) {
        const res = await handle({ method: 'get', url, params: { ...params, per_page: 100, page: p }, keepalive: true });
        const body = res?.data || {};
        rows.push(...(body.data || []));
        if (!body.meta || p >= (body.meta.last_page || 1)) break;
    }
    return rows;
}

async function loadRegistry() {
    const safe = (promise) => promise.catch(() => null);
    const [residents, households, families, accounts, issues] = await Promise.all([
        safe(listAll('/admin/residents')),
        safe(listAll('/admin/households')),
        safe(listAll('/admin/families')),
        safe(listAll('/admin/citizens')),
        safe(listAll('/admin/data-quality', { status: 'Open,In Review' })),
    ]);
    REGISTRY = {
        residents: residents ?? REGISTRY.residents,
        households: households ?? REGISTRY.households,
        families: families ?? REGISTRY.families,
        accounts: accounts ?? REGISTRY.accounts,
        issues: issues ?? REGISTRY.issues,
    };
    rebuildStats();
    registryAt = Date.now();
}

/** Bring the registry up to date (at most every few seconds), then answer. */
async function freshRegistry() {
    if (Date.now() - registryAt < 4000) return;
    registryLoading ||= loadRegistry().finally(() => { registryLoading = null; });
    await registryLoading;
}

const withRegistry = (handler) => async (ctx) => {
    await freshRegistry();
    return handler(ctx);
};

/** A barangay's registry figures: residents, households, profiling, what waits. */
const BRGY_STATS = {};
// Profiling is the registry against the PSA 2020 census: residents on record
// over the population, households on record over population / 4.6 (the same
// rule as the Constituents > Profiling page).
const censusHouseholds = (b) => Math.round((Number(PROFILES[b]?.population_2020) || 0) / 4.6);

function rebuildStats() {
    BARANGAYS.forEach((b, i) => {
        BRGY_STATS[b] = {
            residents: 0, households: 0, families: 0, profiled: 0,
            profiling_pct: 0, households_profiled_pct: 0,
            to_review: 0, partial: 0, verified: 0, unverified: 0,
            accounts: 0, accounts_to_verify: 0, identity_to_review: 0, dq_open: 0,
            weight: BRGY_W[i],
        };
    });
    const at = (b) => BRGY_STATS[b] || null;
    REGISTRY.residents.forEach((p) => {
        const s = at(p.barangay);
        if (!s) return;
        s.residents += 1;
        if (p.verification === 'Verified') s.verified += 1;
        else if (p.verification === 'Partially Verified') s.partial += 1;
        else if (p.verification === 'For Validation') s.to_review += 1;
        else s.unverified += 1;
    });
    REGISTRY.households.forEach((h) => { const s = at(h.barangay); if (s) s.households += 1; });
    REGISTRY.families.forEach((f) => { const s = at(f.barangay); if (s) s.families += 1; });
    REGISTRY.accounts.forEach((a) => {
        const s = at(a.barangay);
        if (!s) return;
        if (a.status === 'Approved') s.accounts += 1;
        if (a.status === 'Pending Review') s.accounts_to_verify += 1;
        if (a.status === 'Approved' && a.identity_status !== 'Verified' && a.id_status === 'Pending Review') s.identity_to_review += 1;
    });
    REGISTRY.issues.forEach((x) => { const s = at(x.barangay); if (s) s.dq_open += 1; });
    Object.entries(BRGY_STATS).forEach(([b, s]) => {
        s.profiled = s.residents;
        s.profiling_pct = pct(s.residents, Number(PROFILES[b]?.population_2020) || 0);
        s.households_profiled_pct = pct(s.households, censusHouseholds(b));
    });
}
rebuildStats();

const statSum = (key, list = BARANGAYS) => list.reduce((s, b) => s + (BRGY_STATS[b]?.[key] || 0), 0);
const residentsIn = (scope) => {
    const set = new Set(scope);
    return REGISTRY.residents.filter((p) => set.has(p.barangay));
};

/** Accounts registered within the last `fromAgo`..`toAgo` days, in the barangays given. */
function accountsRegistered(scope, fromAgo, toAgo = 0) {
    const set = new Set(scope);
    return REGISTRY.accounts.filter((a) => set.has(a.barangay) && a.registered_at && inP(agoOf(a.registered_at), { fromAgo, toAgo })).length;
}

/** The residents' profile (sex, age groups, sectors) of the registry records in scope. */
function residentsDemo(scope) {
    const rows = residentsIn(scope);
    const out = { people: rows.length, female: 0, male: 0, unknown_sex: 0, ages: { child: 0, adult: 0, senior: 0 }, unknown_age: 0, sectors: { senior: 0, pwd: 0, solo_parent: 0, '4ps': 0, ip: 0 } };
    rows.forEach((p) => {
        const sex = String(p.sex || '').toLowerCase();
        if (sex === 'female') out.female += 1;
        else if (sex === 'male') out.male += 1;
        else out.unknown_sex += 1;
        const age = Number.isFinite(Number(p.age)) && p.age !== null ? Number(p.age) : null;
        if (age === null) out.unknown_age += 1;
        else out.ages[ageGroup(age)] += 1;
        const tags = p.tags || [];
        if (age !== null && age >= 60) out.sectors.senior += 1;
        ['pwd', 'solo_parent', '4ps', 'ip'].forEach((k) => { if (tags.includes(k)) out.sectors[k] += 1; });
    });
    return out;
}

/* =============================================================== cases */

const DOKYU_FLOW = ['Submitted', 'Under Verification', 'Under Review', 'Resubmitted', 'Approved', 'Mark to Release', 'Released', 'Completed', 'Archived', 'Rejected', 'Cancelled'];
const TULONG_FLOW = ['Submitted', 'Initial Screening', 'Needs Requirements', 'Assessment', 'Returned for Reassessment', 'For Approval', 'Assistance Processing', 'Ready for Release', 'Completed', 'Rejected', 'Cancelled'];
const FLOW = { dokyu: DOKYU_FLOW, tulong: TULONG_FLOW };
const TERMINAL = new Set(['Released', 'Completed', 'Archived', 'Rejected', 'Cancelled']);
const DONE = new Set(['Released', 'Completed', 'Archived']);
const NEEDS = {
    dokyu: new Set(fixtures.data_document_requests?.actionStatuses || ['Submitted', 'Under Verification', 'Resubmitted', 'Approved']),
    tulong: new Set(fixtures.data_assistance_requests?.actionStatuses || ['Submitted', 'Initial Screening', 'Assessment', 'For Approval', 'Returned for Reassessment', 'Assistance Processing']),
};
const READY_APPROVE = { dokyu: new Set(['Under Verification', 'Under Review', 'Resubmitted']), tulong: new Set(['For Approval']) };
const READY_CLAIM = { dokyu: 'Mark to Release', tulong: 'Ready for Release' };
const WAITS_ON_RESIDENT = new Set(['Under Review', 'Needs Requirements', 'Mark to Release', 'Ready for Release']);

const isOpen = (c) => !TERMINAL.has(c.status);
// Past its due date, by the rule of the request's own queue (Dokyu's and
// Tulong's "Overdue" filter), so the tile and the filtered list agree.
const isOverdue = (c) => isOpen(c) && !!c.overdue;
const ageGroup = (age) => (age < 18 ? 'child' : age < 60 ? 'adult' : 'senior');
const AGE_LABELS = { child: 'Children (0-17)', adult: 'Adults (18-59)', senior: 'Seniors (60+)' };
const SECTOR_LABELS = { senior: 'Senior citizens (60+)', pwd: 'Persons with disability', solo_parent: 'Solo parents', '4ps': '4Ps beneficiaries', ip: 'Indigenous peoples' };
const SEX_LABELS = { female: 'Female', male: 'Male' };
const SOURCE_LABELS = { filed: 'Filed in Pilar', imported: 'Imported past records' };
const CHANNEL_LABELS = { online: 'Online', walk_in: 'Walk-in', referral: 'Referral', record: 'Recorded after the fact', import: 'Imported past records' };

function hasSector(c, sector) {
    if (sector === 'senior') return c.age !== null && c.age >= 60;
    if (sector === 'pwd') return c.pwd;
    if (sector === 'solo_parent') return c.solo;
    if (sector === '4ps') return c.fourps;
    if (sector === 'ip') return c.ip;
    return false;
}

/** Days before today of an ISO time, by the local calendar. */
function agoAt(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    d.setHours(0, 0, 0, 0);
    return Math.round((TODAY.getTime() - d.getTime()) / DAY);
}

function ageOn(birthdate) {
    if (!isYmd(String(birthdate || '').slice(0, 10))) return null;
    const [y, m, d] = String(birthdate).slice(0, 10).split('-').map(Number);
    const now = new Date();
    return now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
}

/** A request from the Dokyu or Tulong store, as a dashboard case. */
function liveCase(row, type, i) {
    const brgyDoc = type === 'dokyu' && !!row.barangay_office;
    const status = row.status;
    const d = Math.max(0, agoAt(row.submitted || row.submitted_at) ?? 0);
    const done = DONE.has(status);
    const rd = done ? Math.max(0, Math.min(d, agoAt(row.released) ?? d)) : null;
    const office = brgyDoc ? 'Barangay Hall' : row.office;
    const o = OFFICE_BY_NAME[office];
    const at = o && row.assigned ? o.officers.indexOf(row.assigned) : -1;
    const dueAgo = row.due ? agoOf(row.due) : null;
    const sex = String(row.sex || '').toLowerCase();
    const key = String(row.service_key || '');
    return {
        i: 500000 + i, ref: row.ref, type, svc: row.service_key, service: row.service, office, brgyDoc, brgy: row.barangay,
        d, rd, status, amount: type === 'tulong' && done ? Number(row.amount) || 0 : 0,
        fee: type === 'dokyu' ? Number(row.fee) || 0 : 0, paid: type === 'dokyu' ? Number(row.fee_paid) || 0 : 0,
        channel: CHANNEL_LABELS[row.channel] ? row.channel : 'online', filed_by: row.filed_by || null,
        sex: sex === 'female' || sex === 'male' ? sex : null, age: ageOn(row.birthdate),
        pwd: /pwd|assistive/.test(key), solo: /solo_parent/.test(key), fourps: false, ip: false,
        officer: at >= 0 ? at : null, assignee: row.assigned || null, assignee_id: row.assigned_employee_id || null,
        proc: done ? Math.max(0, d - rd) : 0, allowed: dueAgo === null ? d : d - dueAgo, overdue: !!row.overdue,
        valid_until: row.valid_until || null, name: row.applicant || null, live: true,
    };
}

let LIVE = null;
let liveAt = 0;

/** Every request in the Dokyu and Tulong queues today (re-read on each call burst). */
function liveCases() {
    if (LIVE && Date.now() - liveAt < 300) return LIVE;
    const rows = [
        ...dokyuRequests().map((row) => ['dokyu', row]),
        ...tulongRequests().map((row) => ['tulong', row]),
    ];
    LIVE = rows.map(([type, row], i) => liveCase(row, type, i)).sort((x, y) => y.d - x.d);
    liveAt = Date.now();
    return LIVE;
}

/** Every Dokyu and Tulong case on record: what the two queues list, nothing else. */
const cases = () => liveCases();

/** The person a case is for (fictional, the same every time). */
function nameOf(c) {
    if (c.name) return c.name;
    const r = rng(90000 + c.i * 7);
    const first = pick(r, c.sex === 'male' ? FIRST_NAMES_M : FIRST_NAMES_F);
    const middle = pick(r, SURNAMES);
    let last = pick(r, SURNAMES);
    if (last === middle) last = SURNAMES[(SURNAMES.indexOf(middle) + 1) % SURNAMES.length];
    return `${first} ${middle.charAt(0)}. ${last}`;
}

const filedOn = (c) => ymd(dayDate(c.d));
const officeShort = (c) => (c.brgyDoc ? 'Brgy. ' + c.brgy : OFFICE_BY_NAME[c.office]?.short || c.office);

/** The cases an account's own scope holds: its barangay, its office. */
function visibleCases(a) {
    const b = brgyOf(a);
    const own = DEPT_ROLES.has(a.roleKey) ? officeOfAccount(a) : null;
    return cases().filter((c) => (!b || c.brgy === b) && (!own || c.office === own.name));
}

/** The filters of an office dashboard and its reports (the backend's ReportFilters). */
function narrow(list, q) {
    return list.filter((c) => (!q.service || c.svc === q.service)
        && (!q.type || c.type === q.type)
        && (!q.sex || c.sex === q.sex)
        && (!q.age || (c.age !== null && ageGroup(c.age) === q.age))
        && (!q.sector || hasSector(c, q.sector))
        && (!q.source || (q.source === 'imported') === (c.channel === 'import')));
}

function filterInfo(o, q) {
    const parts = [];
    if (q.service) parts.push(o.services.find((s) => s.key === q.service)?.name || q.service);
    if (q.type) parts.push(q.type === 'tulong' ? 'Tulong' : 'Dokyu');
    if (q.sex && SEX_LABELS[q.sex]) parts.push(SEX_LABELS[q.sex]);
    if (q.age && AGE_LABELS[q.age]) parts.push(AGE_LABELS[q.age]);
    if (q.sector && SECTOR_LABELS[q.sector]) parts.push(SECTOR_LABELS[q.sector]);
    if (q.source && SOURCE_LABELS[q.source]) parts.push(SOURCE_LABELS[q.source]);
    if (!parts.length) return null;
    const person = q.sex || q.age || q.sector;
    return {
        label: parts.join(' · '),
        note: person ? "Counting only cases linked to a resident record, with each person's age as it was on the day counted." : null,
        service: q.service || null, sex: q.sex || null, age: q.age || null, sector: q.sector || null, source: q.source || null,
    };
}

/** Who was helped, for the doughnuts and bars. */
function demographics(rows) {
    const out = { people: rows.length, female: 0, male: 0, unknown_sex: 0, ages: { child: 0, adult: 0, senior: 0 }, unknown_age: 0, sectors: { senior: 0, pwd: 0, solo_parent: 0, '4ps': 0, ip: 0 } };
    rows.forEach((c) => {
        if (c.sex === 'female') out.female += 1;
        else if (c.sex === 'male') out.male += 1;
        else out.unknown_sex += 1;
        if (c.age === null) out.unknown_age += 1;
        else out.ages[ageGroup(c.age)] += 1;
        Object.keys(out.sectors).forEach((k) => { if (hasSector(c, k)) out.sectors[k] += 1; });
    });
    return out;
}

function countBy(rows, keyOf) {
    const out = {};
    rows.forEach((row) => {
        const k = keyOf(row);
        if (k === null || k === undefined) return;
        out[k] = (out[k] || 0) + 1;
    });
    return out;
}

function channelRows(rows) {
    const counts = countBy(rows, (c) => c.channel);
    return Object.keys(CHANNEL_LABELS).map((channel) => ({ channel, label: CHANNEL_LABELS[channel], count: counts[channel] || 0 }));
}

function pipelineRows(open) {
    const out = [];
    ['dokyu', 'tulong'].forEach((type) => {
        const counts = countBy(open.filter((c) => c.type === type), (c) => c.status);
        FLOW[type].filter((s) => !TERMINAL.has(s)).forEach((status) => {
            if (counts[status]) out.push({ type, status, count: counts[status], needs_action: NEEDS[type].has(status) });
        });
    });
    return out;
}

/* ============================================================ sakuna */

// The Sakuna pages' own records (modules/sakuna.js), re-read on each call
// burst: incidents, open evacuation centres, live alerts, relief, damage,
// missing and casualty records and the BDRRMC forms.
let SAKUNA = null;
let sakunaAt = 0;
function sakuna() {
    if (SAKUNA && Date.now() - sakunaAt < 300) return SAKUNA;
    const s = dashboardSakuna();
    s.incidents.forEach((x) => { x.d = Math.max(0, agoAt(x.reported) ?? 0); });
    SAKUNA = s;
    sakunaAt = Date.now();
    return s;
}

const incidents = (b = null) => sakuna().incidents.filter((x) => !b || x.barangay === b);
const openIncidents = (b) => incidents(b).filter((x) => x.open);
const openCenters = (b = null) => sakuna().centers.filter((x) => !b || x.barangay === b);
const liveAlerts = (b = null) => sakuna().alerts.filter((x) => !b || !x.barangays.length || x.barangays.includes(b)).map(({ barangays, ...x }) => x);

/* ============================================================ the inbox */

/** The sector IDs (PWD, Solo Parent, Senior Citizen) released and still valid, and those lapsing within 30 days. */
const ID_KINDS = {
    msw_pwd_id: { sector: 'pwd', name: 'PWD ID' },
    msw_solo_parent_id: { sector: 'solo_parent', name: 'Solo Parent ID' },
    osca_senior_citizen: { sector: 'senior', name: 'Senior Citizen ID' },
};
function idFigures(key, list = cases()) {
    const soon = ymd(dayDate(-30));
    const held = list.filter((c) => c.svc === key && DONE.has(c.status) && (!c.valid_until || c.valid_until >= TODAY_YMD));
    return { valid: held.length, lapsing: held.filter((c) => c.valid_until && c.valid_until <= soon).length };
}
const idsLapsing = () => Object.keys(ID_KINDS).reduce((n, key) => n + idFigures(key).lapsing, 0);

/** The Sakuna queues of the "Needs your action" list, in the barangay given (or all). */
function sakunaQueues(b = null) {
    const s = sakuna();
    const here = (x) => !b || x.barangay === b;
    return {
        casualties_to_validate: s.persons.filter((p) => here(p) && p.validation !== 'Validated').length,
        alerts_drafts: s.alert_drafts,
        relief_to_release: s.relief.filter((x) => here(x) && x.status === 'Submitted').length,
        forms_to_approve: s.forms.filter((x) => here(x) && x.status === 'Submitted').length,
    };
}


/** The review queues, from the stores their own pages list. */
function queues(a) {
    const own = adminQueues(a.id);
    const docs = dokyuQueues(brgyOf(a));
    const issues = REGISTRY.issues;
    return {
        ...own,
        payments_to_verify: docs.payments_to_verify,
        papeles_to_verify: docs.papeles_to_verify,
        papeles_verified: docs.papeles_verified,
        dq_mine: issues.filter((x) => x.assigned_to && x.assigned_to === a.name).length,
        dq_unassigned: issues.filter((x) => !x.assigned_to).length,
        sessions_week: dashboardSessionsThisWeek(),
    };
}

function inboxItems(a) {
    const role = a.roleKey;
    const admin = ADMIN.has(role);
    const b = brgyOf(a);
    const own = DEPT_ROLES.has(role) ? officeOfAccount(a) : null;
    const items = [];
    const q = queues(a);
    const sq = sakunaQueues(b);
    const add = (key, label, count, href, tone = 'brand', sublabel = null, group = null) => {
        if (count > 0) items.push({ key, group: group || key, label, sublabel, count, href, tone });
    };
    const open = visibleCases(a).filter(isOpen);
    const types = ['dokyu', 'tulong'].filter((t) => canModule(a, t) && (!own || own.types.includes(t)));
    const list = (t) => (t === 'tulong' ? '/admin/assistance-requests?' : '/admin/document-requests?');
    const word = (t) => (t === 'tulong' ? 'Tulong' : 'Dokyu');
    const oldest = (rows) => {
        if (!rows.length) return null;
        const d = Math.max(...rows.map((c) => c.d));
        return 'Oldest since ' + dayDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    };
    const perType = (key, label, test, query, tone, sub = null) => {
        const counted = types.map((t) => [t, open.filter((c) => c.type === t && test(c, t))]);
        const split = counted.length > 1;
        counted.forEach(([t, rows]) => add(split ? `${key}_${t}` : key, split ? `${label}: ${word(t)}` : label, rows.length, list(t) + query(t), tone, sub ? sub(rows) : null, key));
    };
    const head = admin || role === 'department_head';
    const officer = DEPT_ROLES.has(role);
    const desk = role === 'front_desk';
    const records = role === 'records_officer';
    const brgySec = role === 'barangay_secretary';
    const sakunaRole = /mdrrmo/.test(role);

    if (head) {
        if (types.includes('dokyu')) {
            const n = open.filter((c) => c.type === 'dokyu' && READY_APPROVE.dokyu.has(c.status)).length;
            add('dokyu_ready', 'Dokyu ready for your approval', n, '/admin/document-requests?status=' + encodeURIComponent([...READY_APPROVE.dokyu].join(',')), 'warning', 'Every document accepted');
        }
        if (types.includes('tulong')) {
            const n = open.filter((c) => c.type === 'tulong' && c.status === 'For Approval').length;
            add('tulong_ready', 'Tulong cases for your approval', n, '/admin/assistance-requests?status=For%20Approval', 'warning', 'Assessed by the social worker');
        }
    }
    if (officer && !head) {
        perType('assigned_to_me', 'Requests assigned to you', (c) => c.assignee_id === a.id, () => 'assigned=me', 'brand');
    }
    if (admin || officer || desk || brgySec || records) {
        perType('waiting_on_staff', 'Requests waiting on staff', (c, t) => NEEDS[t].has(c.status), (t) => 'status=' + encodeURIComponent([...NEEDS[t]].join(',')), 'brand', oldest);
    }
    if (admin || desk || brgySec || officer) {
        perType('ready_to_claim', 'Ready for the resident to claim', (c, t) => c.status === READY_CLAIM[t], (t) => 'status=' + encodeURIComponent(READY_CLAIM[t]), 'success');
    }
    if (admin || officer || desk) {
        perType('overdue', 'Overdue requests', (c) => isOverdue(c), () => 'overdue=1', 'danger', () => 'Past the processing days allowed');
    }
    if (admin || (officer && own?.short === 'MTO')) add('payments_to_verify', 'Payments to verify', q.payments_to_verify, '/admin/payments', 'warning');
    if (admin || desk || records || brgySec) {
        const scope = b ? [b] : BARANGAYS;
        add('accounts_to_verify', 'Resident accounts to verify', statSum('accounts_to_verify', scope), '/admin/constituents?tab=citizen-verification', 'warning');
        add('identity_to_review', 'ID checks to review', statSum('identity_to_review', scope), '/admin/constituents?tab=citizen-verification', 'warning');
    }
    if (admin || records) add('papeles_to_verify', 'Papeles to verify', q.papeles_to_verify, '/admin/papeles');
    if (admin || records || brgySec) add('records_to_review', 'Resident profiles to review', statSum('to_review', b ? [b] : BARANGAYS), '/admin/constituents?tab=registry&verification=For%20Validation');
    if (records) add('dq_mine', 'Data issues assigned to you', q.dq_mine, '/admin/constituents?tab=data-quality&mine=1', 'warning');
    if (admin || records) add('dq_unassigned', 'Data issues not yet assigned', q.dq_unassigned, '/admin/constituents?tab=data-quality');
    if (admin || role === 'info_officer') {
        if (role === 'info_officer') add('balita_second_look', 'Sent to you for a second look', 1, '/admin/communications?tab=balita&status=Pending%20Review', 'warning');
        add('balita_review', 'Balita waiting for your review', q.balita_review, '/admin/communications?tab=balita&status=Pending%20Review', 'warning');
        add('events_review', 'Events waiting for your review', q.events_review, '/admin/communications?tab=events&status=Pending%20Review', 'warning');
    }
    if (role === 'mio_staff') add('balita_sent_back', 'Your posts sent back', dashboardCommunications().posts.filter((x) => x.status === 'Rejected' && x.author_id === a.id).length, '/admin/communications?tab=balita&mine=1&status=Rejected', 'danger', 'Needs your changes');
    if (admin || desk) add('tickets_open', 'Open feedback and tickets', q.tickets_open, '/admin/settings/feedback', 'brand', `${q.tickets_mine} assigned to you`);
    if (admin || desk || (officer && ['MCRO', 'MSWDO'].includes(own?.short))) add('appointments_today', 'Appointments today', appointmentsToday().length, '/admin/appointments', 'brand');
    if (officer && own?.short === 'MSWDO') add('sessions_week', 'Group sessions this week', q.sessions_week, '/admin/assistance-requests?view=sessions');
    if (admin || sakunaRole || role === 'info_officer' || brgySec) {
        const openInc = openIncidents(b);
        if (admin || sakunaRole) {
            add('sakuna_to_validate', 'Incident reports to validate', openInc.filter((x) => x.status === 'Submitted').length, '/admin/sakuna/incidents?status=Submitted', 'warning');
            add('incidents_mine', 'Incidents assigned to you', openInc.filter((x) => x.mine).length, '/admin/sakuna/incidents?assigned=me');
            add('casualties_to_validate', 'Casualty records to validate', sq.casualties_to_validate, '/admin/sakuna/missing-persons?validation=For%20validation', 'warning');
        }
        if (admin || sakunaRole || role === 'info_officer') add('sakuna_alert_drafts', 'Public alerts to publish', sq.alerts_drafts, '/admin/sakuna/alerts', 'warning');
        if (admin || sakunaRole || brgySec) {
            add('relief_to_release', 'Relief to release', sq.relief_to_release, '/admin/sakuna/relief');
            add('forms_to_approve', 'BDRRMC forms to approve', sq.forms_to_approve, '/admin/sakuna/bdrrmc-forms', 'warning');
        }
    }
    if ((admin || (role === 'department_head' && ['MSWDO', 'OSCA'].includes(own?.short)))) add('ids_lapsing', 'Sector IDs lapsing within 30 days', idsLapsing(), '/admin/dashboard?view=department', 'warning', 'MSWDO');
    return items;
}

/* ============================================================ the overview */

const INCIDENT_WORDS = { validate: 'Validated an incident report', assign: 'Assigned an incident to a responder', dispatch: 'Dispatched a response team', resolve: 'Marked an incident resolved', close: 'Closed an incident report', reject: 'Rejected a duplicate incident report', escalate: 'Raised the severity of an incident' };
const MDRRMO_NAME = 'Municipal Disaster Risk Reduction & Management Office';

/** What staff did, newest first, from the records' own histories. */
function activityLog() {
    const out = [...dokyuActivity(), ...tulongActivity()];
    sakuna().incidents.forEach((x) => (x.events || []).forEach((e) => {
        if (INCIDENT_WORDS[e.verb] && e.by) out.push({ action: 'incident.' + e.verb, actor: e.by, summary: INCIDENT_WORDS[e.verb], module: 'sakuna', target: x.ref, at: e.at, office: MDRRMO_NAME, barangay: x.barangay });
    }));
    dashboardCommunications().posts.forEach((p) => {
        if (p.published_at && ['Released', 'Archived'].includes(p.status)) out.push({ action: 'post.published', actor: p.author, summary: 'Published a Balita post', module: 'communications', target: p.title, at: p.published_at, office: null, barangay: p.barangay });
    });
    const now = Date.now();
    return out.filter((x) => x.at && new Date(x.at).getTime() <= now).sort((x, y) => String(y.at).localeCompare(String(x.at)));
}

function activities(a, scope) {
    const b = brgyOf(a);
    const list = activityLog().filter((x) => (scope === 'own' ? x.actor === a.name : scope === 'office' ? x.office === a.dept : true) && (!b || x.barangay === b));
    return list.slice(0, 10).map(({ action, actor, summary, module, target, at }) => ({ action, actor, summary, module, target, at }));
}

function activityScope(a) {
    if (ADMIN.has(a.roleKey)) return 'all';
    if (a.roleKey === 'department_head') return 'office';
    return 'own';
}

const byCountThenName = (key, name = 'barangay') => (x, y) => y[key] - x[key] || String(x[name]).localeCompare(String(y[name]));
const thisMonthOf = (iso) => !!iso && monthOf(agoAt(iso)) === MONTH_OF[0];

on('get', '/admin/dashboard', withRegistry(() => {
    const a = me();
    const b = brgyOf(a);
    const list = visibleCases(a);
    const open = list.filter(isOpen);
    const thisMonth = MONTH_OF[0];
    const byStatus = (type) => {
        const counts = countBy(list.filter((c) => c.type === type), (c) => c.status);
        const out = {};
        FLOW[type].forEach((s) => { if (counts[s]) out[s] = counts[s]; });
        return out;
    };
    const months = monthsBack(6);
    const brgyOpen = {};
    open.forEach((c) => {
        const row = brgyOpen[c.brgy] || (brgyOpen[c.brgy] = { barangay: c.brgy, open: 0, dokyu: 0, tulong: 0 });
        row.open += 1;
        row[c.type] += 1;
    });
    const scope = activityScope(a);
    const incOpen = openIncidents(b);
    const refs = new Set(list.map((c) => c.ref));
    const paid = dokyuPayments().filter((p) => refs.has(p.request_ref) && p.status === 'Approved' && thisMonthOf(p.receipt_issued_at));
    return one({
        scope: b || 'Municipal',
        generated_at: new Date().toISOString(),
        requests: {
            open: open.length,
            submitted_today: list.filter((c) => c.d === 0).length,
            released_this_month: list.filter((c) => DONE.has(c.status) && monthOf(c.rd) === thisMonth).length,
            needing_action: open.filter((c) => NEEDS[c.type].has(c.status)).length,
            open_by_type: { dokyu: open.filter((c) => c.type === 'dokyu').length, tulong: open.filter((c) => c.type === 'tulong').length },
            needing_action_by_type: {
                dokyu: open.filter((c) => c.type === 'dokyu' && NEEDS.dokyu.has(c.status)).length,
                tulong: open.filter((c) => c.type === 'tulong' && NEEDS.tulong.has(c.status)).length,
            },
            documents_by_status: byStatus('dokyu'),
            assistance_by_status: byStatus('tulong'),
            by_barangay: Object.values(brgyOpen).sort(byCountThenName('open')),
            trend: {
                labels: months,
                documents: months.map((m) => list.filter((c) => c.type === 'dokyu' && monthOf(c.d) === m).length),
                assistance: months.map((m) => list.filter((c) => c.type === 'tulong' && monthOf(c.d) === m).length),
            },
        },
        residents: { total: statSum('residents', b ? [b] : BARANGAYS), scope: b || 'Municipal' },
        citizens: {
            pending_verification: statSum('accounts_to_verify', b ? [b] : BARANGAYS),
            verified: statSum('accounts', b ? [b] : BARANGAYS),
            registered_this_month: accountsRegistered(b ? [b] : BARANGAYS, TODAY.getDate() - 1),
        },
        payments: {
            collected_this_month: sumBy(paid, 'amount'),
            awaiting_verification: dokyuQueues(b).payments_to_verify,
        },
        sakuna: { active_incidents: incOpen.length, open_centers: openCenters(b).length, alerts: liveAlerts(b) },
        activities: activities(a, scope),
        activities_scope: scope,
    });
}));

/* ============================================================ subjects */

const VIEWS = {
    super_admin: ['overview', 'department', 'barangay', 'desk', 'records', 'balita', 'sakuna'],
    municipal_admin: ['overview', 'department', 'barangay', 'balita', 'sakuna'],
    department_head: ['department'],
    department_staff: ['department'],
    front_desk: ['desk', 'department', 'barangay'],
    records_officer: ['records', 'department', 'barangay'],
    info_officer: ['balita', 'sakuna'],
    mio_staff: ['balita'],
    mdrrmo_head: ['sakuna'],
    mdrrmo_staff: ['sakuna'],
    barangay_secretary: ['barangay'],
};

on('get', '/admin/dashboard/subjects', () => {
    const a = me();
    const offices = officesFor(a);
    const barangays = barangaysFor(a);
    let views = (VIEWS[a.roleKey] || ['overview']).filter((v) => (v === 'department' ? offices.length > 0 : v === 'barangay' ? barangays.length > 0 : true));
    if (!views.length) views = ['overview'];
    return one({
        home: views[0],
        views,
        offices: offices.map(officeEntry),
        barangays,
        filter_barangays: brgyOf(a) ? barangays : [...BARANGAYS],
        today: TODAY_YMD,
    });
});

on('get', '/admin/dashboard/inbox', withRegistry(() => one({ items: inboxItems(me()), generated_at: new Date().toISOString() })));

/* ======================================================= office dashboard */

function deptContext(a, query) {
    const offices = officesFor(a);
    const asked = query.office;
    const o = asked ? offices.find((x) => x.name === asked || x.short === asked) : offices[0];
    if (!o) fail(asked ? 403 : 404, asked ? "You may not open this office's dashboard." : 'There is no office for this account.');
    if (query.service && !o.services.some((s) => s.key === query.service)) fail(422, "The program chosen is not one of this office's services.");
    const p = periodOf(query);
    const scopeB = brgyOf(a);
    const base = cases().filter((c) => c.office === o.name && (!scopeB || c.brgy === scopeB) && (!query.barangay || c.brgy === query.barangay));
    const list = narrow(base, query);
    return {
        o, p, list,
        rec: list.filter((c) => inP(c.d, p)),
        served: list.filter((c) => DONE.has(c.status) && inP(c.rd, p)),
        rejected: list.filter((c) => c.status === 'Rejected' && inP(c.d, p)),
        open: list.filter(isOpen),
        filters: filterInfo(o, query),
    };
}

function serviceRows(ctx) {
    const { o, rec, served, rejected, open } = ctx;
    return o.services.map((s) => ({
        type: s.type,
        key: s.key,
        service: s.name,
        received: rec.filter((c) => c.svc === s.key).length,
        served: served.filter((c) => c.svc === s.key).length,
        rejected: rejected.filter((c) => c.svc === s.key).length,
        open: open.filter((c) => c.svc === s.key).length,
        amount_released: sumBy(served.filter((c) => c.svc === s.key), 'amount'),
        fees: sumBy(served.filter((c) => c.svc === s.key), 'fee'),
    })).filter((r) => r.received || r.served || r.open).sort((x, y) => y.served - x.served || y.received - x.received);
}

function barangayRows(ctx) {
    const rows = Object.fromEntries(BARANGAYS.map((b) => [b, { barangay: b, served: 0, persons: 0, amount_released: 0, open: 0 }]));
    ctx.served.forEach((c) => {
        const row = rows[c.brgy];
        row.served += 1;
        row.amount_released += c.amount;
    });
    ctx.open.forEach((c) => { rows[c.brgy].open += 1; });
    return Object.values(rows).map((row) => ({ ...row, persons: row.served })).sort((x, y) => y.served - x.served || y.open - x.open || x.barangay.localeCompare(y.barangay));
}

function isHeadOf(a, o) {
    return ADMIN.has(a.roleKey) || (a.roleKey === 'department_head' && a.dept === o.name);
}

on('get', '/admin/dashboard/department', ({ query }) => {
    const a = me();
    const ctx = deptContext(a, query);
    const { o, p, list, rec, served, open } = ctx;
    const head = isHeadOf(a, o);
    const mine = (c) => c.assignee_id === a.id;
    const overdue = open.filter(isOverdue);
    const servedDokyu = served.filter((c) => c.type === 'dokyu');
    const timed = servedDokyu.filter((c) => c.channel !== 'import');
    const kpis = {
        received: rec.length,
        served: served.length,
        served_dokyu: servedDokyu.length,
        served_tulong: served.length - servedDokyu.length,
        people_served: served.length,
        people_served_tulong: served.length - servedDokyu.length,
        rejected: ctx.rejected.length,
        open: open.length,
        needs_action: open.filter((c) => NEEDS[c.type].has(c.status)).length,
        overdue: overdue.length,
        avg_working_days: timed.length ? Math.round((sumBy(timed, 'proc') / timed.length) * (5 / 7) * 10) / 10 : null,
        amount_released: sumBy(served, 'amount'),
    };
    if (head) {
        kpis.ready_to_approve = {};
        o.types.forEach((t) => { kpis.ready_to_approve[t] = open.filter((c) => c.type === t && READY_APPROVE[t].has(c.status)).length; });
    } else {
        kpis.assigned_to_me = open.filter(mine).length;
        kpis.my_overdue = overdue.filter(mine).length;
    }
    const feeServices = o.services.some((s) => s.type === 'dokyu' && s.feeText && !/free/i.test(s.feeText));
    const kinds = o.services.filter((s) => ID_KINDS[s.key]).map((s) => ({ ...ID_KINDS[s.key], ...idFigures(s.key), released: served.filter((c) => c.svc === s.key).length }));
    const months = monthsBack(12);
    const out = {
        office: o.name,
        short: o.short,
        head: o.head,
        head_position: o.head_position,
        types: o.types,
        barangay: query.barangay || null,
        period: periodOut(p),
        filters: ctx.filters,
        kpis,
        payments: feeServices ? (() => {
            const refs = new Set(list.filter((c) => c.type === 'dokyu').map((c) => c.ref));
            const mine = dokyuPayments().filter((x) => refs.has(x.request_ref));
            return {
                awaiting_verification: mine.filter((x) => x.status === 'Pending Review').length,
                collected: sumBy(mine.filter((x) => x.status === 'Approved' && x.receipt_issued_at && inP(agoAt(x.receipt_issued_at), p)), 'amount'),
            };
        })() : null,
        pipeline: pipelineRows(open),
        by_channel: channelRows(rec),
        by_barangay: barangayRows(ctx).filter((r) => r.served || r.open),
        by_service: serviceRows(ctx),
        demographics: demographics(served),
        trend: {
            months,
            received: months.map((m) => list.filter((c) => monthOf(c.d) === m).length),
            served: months.map((m) => list.filter((c) => DONE.has(c.status) && monthOf(c.rd) === m).length),
        },
        ids: kinds.length ? { valid: sumBy(kinds, 'valid'), lapsing: sumBy(kinds, 'lapsing'), kinds } : null,
        overdue: overdue.sort((x, y) => y.d - x.d).slice(0, 12).map((c) => ({
            ref: c.ref, type: c.type, applicant: nameOf(c), service: c.service, barangay: c.brgy, status: c.status, filed: filedOn(c), days_overdue: c.d - c.allowed,
        })),
    };
    if (head) {
        const rows = o.officers.map((name, i) => ({ officer_id: i + 1, name, open: 0, overdue: 0 }));
        const none = { officer_id: null, name: 'Not yet assigned', open: 0, overdue: 0 };
        open.forEach((c) => {
            let row = c.assignee ? rows.find((x) => x.name === c.assignee) : none;
            if (!row) {
                row = { officer_id: rows.length + 1, name: c.assignee, open: 0, overdue: 0 };
                rows.push(row);
            }
            row.open += 1;
            if (isOverdue(c)) row.overdue += 1;
        });
        out.by_assignee = [...rows, none].filter((r) => r.open > 0).sort(byCountThenName('open', 'name'));
    } else if (o.officers.includes(a.name) || a.dept === o.name) {
        out.pipeline_mine = pipelineRows(open.filter(mine));
    }
    return one(out);
});

/* ===================================================== barangay dashboard */

function brgyContext(a, query) {
    const list = barangaysFor(a);
    const asked = String(query.barangay || '').toLowerCase();
    const b = list.find((x) => x.toLowerCase() === asked) || (asked ? null : list[0]);
    if (!b) fail(asked ? 403 : 404, asked ? "You may not open this barangay's dashboard." : 'There is no barangay for this account.');
    const p = periodOf(query);
    const bc = cases().filter((c) => c.brgy === b);
    const docs = bc.filter((c) => c.brgyDoc);
    const aid = bc.filter((c) => c.type === 'tulong');
    return {
        b, p, bc, docs, aid,
        docsRec: docs.filter((c) => inP(c.d, p)),
        docsServed: docs.filter((c) => DONE.has(c.status) && inP(c.rd, p)),
        docsOpen: docs.filter(isOpen),
        aidServed: aid.filter((c) => c.status === 'Completed' && inP(c.rd, p)),
        stats: BRGY_STATS[b],
    };
}

/** Fees written only in a barangay logbook: none, every fee on record is a payment on the platform. */
const logbookFees = () => 0;

function brgyBoard(a, query) {
    const ctx = brgyContext(a, query);
    const { b, p, docs, aid, docsRec, docsServed, docsOpen, aidServed, stats } = ctx;
    const byDoc = countBy(docsServed, (c) => c.service);
    const programs = {};
    aidServed.forEach((c) => {
        const row = programs[c.svc] || (programs[c.svc] = { program: c.service, office: OFFICE_BY_NAME[c.office]?.short || c.office, served: 0, amount_released: 0 });
        row.served += 1;
        row.amount_released += c.amount;
    });
    const months = monthsBack(12);
    const docCounts = countBy(docsOpen, (c) => c.status);
    const own = openIncidents(b);
    const sheltered = sumBy(openCenters(b), 'families');
    return {
        ctx,
        out: {
            barangay: b,
            period: periodOut(p),
            people: {
                residents: stats.residents,
                households: stats.households,
                families: stats.families,
                verified: stats.verified,
                profiling_pct: stats.profiling_pct,
                households_profiled_pct: stats.households_profiled_pct,
                profiles_to_review: stats.to_review,
                data_quality_open: stats.dq_open,
                accounts_registered_in_period: accountsRegistered([b], p.fromAgo, Math.max(0, p.toAgo)),
                accounts_to_verify: stats.accounts_to_verify,
                demographics: residentsDemo([b]),
            },
            documents: {
                received: docsRec.length,
                released: docsServed.length,
                open: docsOpen.length,
                needs_action: docsOpen.filter((c) => NEEDS.dokyu.has(c.status)).length,
                fees_collected: sumBy(docsServed, 'paid'),
                fees_from_office_records: logbookFees(b, p),
                receipts: docsServed.filter((c) => c.paid > 0).length,
                by_document: Object.entries(byDoc).map(([document, released]) => ({ document, released })).sort(byCountThenName('released', 'document')),
                pipeline: DOKYU_FLOW.filter((s) => !TERMINAL.has(s) && docCounts[s]).map((status) => ({ status, count: docCounts[status], needs_action: NEEDS.dokyu.has(status) })),
            },
            assistance: {
                served: aidServed.length,
                people: aidServed.length,
                amount_released: sumBy(aidServed, 'amount'),
                by_program: Object.values(programs).sort(byCountThenName('served', 'program')),
                demographics: demographics(aidServed),
            },
            sakuna: { active_incidents: own.length, families_sheltered: sheltered },
            trend: {
                months,
                documents: months.map((m) => docs.filter((c) => DONE.has(c.status) && monthOf(c.rd) === m).length),
                assistance: months.map((m) => aid.filter((c) => c.status === 'Completed' && monthOf(c.rd) === m).length),
            },
        },
    };
}

on('get', '/admin/dashboard/barangay', withRegistry(({ query }) => one(brgyBoard(me(), query).out)));

/* ========================================================= area dashboards */

/** Today's appointments, from the Appointments page's own store. */
function appointmentsToday(b = null) {
    return dokyuQueues().appointments_today.filter((x) => !b || x.barangay === b);
}

function dailySeries(list, p) {
    const effTo = Math.max(p.toAgo, 0);
    const days = p.fromAgo - effTo + 1;
    if (days <= 0) return { labels: [], dokyu: [], tulong: [], weekly: false };
    const weekly = days > 45;
    const buckets = weekly ? Math.ceil(days / 7) : days;
    const labels = Array.from({ length: buckets }, (_, i) => ymd(dayDate(p.fromAgo - (weekly ? i * 7 : i))));
    const dokyu = Array(buckets).fill(0);
    const tulong = Array(buckets).fill(0);
    list.forEach((c) => {
        if (c.d > p.fromAgo || c.d < effTo) return;
        const idx = weekly ? Math.floor((p.fromAgo - c.d) / 7) : p.fromAgo - c.d;
        (c.type === 'tulong' ? tulong : dokyu)[idx] += 1;
    });
    return { labels, dokyu, tulong, weekly };
}

function deskArea(a, b, p) {
    const list = cases().filter((c) => !b || c.brgy === b);
    const open = list.filter(isOpen);
    const rec = list.filter((c) => inP(c.d, p));
    const appts = appointmentsToday(b);
    const apptStatus = countBy(appts, (x) => x.status);
    const byOffice = {};
    open.forEach((c) => {
        const k = c.brgyDoc ? 'Barangay halls' : OFFICE_BY_NAME[c.office]?.short || c.office;
        byOffice[k] = (byOffice[k] || 0) + 1;
    });
    const brgyRows = {};
    open.forEach((c) => {
        const row = brgyRows[c.brgy] || (brgyRows[c.brgy] = { barangay: c.brgy, open: 0, dokyu: 0, tulong: 0 });
        row.open += 1;
        row[c.type] += 1;
    });
    const ready = open.filter((c) => c.status === READY_CLAIM[c.type]).sort((x, y) => y.d - x.d);
    const statsScope = b ? [b] : BARANGAYS;
    const q = queues(a);
    return {
        kpis: {
            filed_today: list.filter((c) => c.d === 0).length,
            filed: rec.length,
            walk_ins_by_me: rec.filter((c) => c.channel === 'walk_in' && c.filed_by === a.name).length,
            waiting: { dokyu: open.filter((c) => c.type === 'dokyu' && NEEDS.dokyu.has(c.status)).length, tulong: open.filter((c) => c.type === 'tulong' && NEEDS.tulong.has(c.status)).length },
            ready_to_claim: { dokyu: ready.filter((c) => c.type === 'dokyu').length, tulong: ready.filter((c) => c.type === 'tulong').length },
            appointments_today: { total: appts.length, by_status: apptStatus },
            accounts_to_verify: statSum('accounts_to_verify', statsScope),
            identity_to_review: statSum('identity_to_review', statsScope),
            tickets_open: b ? 0 : q.tickets_open,
            tickets_mine: b ? 0 : q.tickets_mine,
        },
        charts: {
            by_channel: channelRows(rec),
            daily: dailySeries(list, p),
            open_by_office: Object.entries(byOffice).map(([office, n]) => ({ office, open: n })).sort(byCountThenName('open', 'office')),
            open_by_barangay: Object.values(brgyRows).sort(byCountThenName('open')),
        },
        lists: {
            ready_to_claim: ready.slice(0, 8).map((c) => ({ ref: c.ref, type: c.type, applicant: nameOf(c), service: c.service, office: officeShort(c), barangay: c.brgy, since: filedOn(c) })),
            appointments_today: appts,
        },
    };
}

function recordsArea(a, b, p) {
    const scope = b ? [b] : BARANGAYS;
    const residents = statSum('residents', scope);
    const census = scope.reduce((n, name) => n + (Number(PROFILES[name]?.population_2020) || 0), 0);
    const ladder = { Unverified: statSum('unverified', scope), 'For Validation': statSum('to_review', scope), 'Partially Verified': statSum('partial', scope), Verified: statSum('verified', scope) };
    const dqOpen = statSum('dq_open', scope);
    const months = monthsBack(12);
    const inScope = new Set(scope);
    const rows = residentsIn(scope);
    const accounts = REGISTRY.accounts.filter((x) => inScope.has(x.barangay));
    const issues = REGISTRY.issues.filter((x) => inScope.has(x.barangay));
    // Records put on the registry, by the day each was added; accounts by their registration dates.
    const added = dashboardResidentDates().filter((x) => inScope.has(x.barangay) && x.created_at).map((x) => agoAt(x.created_at));
    const addedMonth = months.map((m) => added.filter((ago) => monthOf(ago) === m).length);
    const regMonth = months.map((m) => accounts.filter((x) => String(x.registered_at || '').slice(0, 7) === m).length);
    const reviewNames = rows.filter((x) => x.verification === 'For Validation').slice(0, 8).map((x) => ({
        ref: x.ref, name: x.name, barangay: x.barangay, since: String(x.updated_at || '').slice(0, 10) || TODAY_YMD, verification: 'For Validation',
    }));
    const dqMine = issues.filter((x) => x.assigned_to && x.assigned_to === a.name).map((x) => ({
        ref: x.ref, type: x.type, description: x.description, severity: x.severity, barangay: x.barangay, status: x.status, since: String(x.created || '').slice(0, 10),
    }));
    const dqTypes = countBy(issues, (x) => x.type);
    const papeles = dokyuQueues(b);
    return {
        kpis: {
            residents,
            households: statSum('households', scope),
            families: statSum('families', scope),
            profiled_pct: pct(residents, census),
            profiled: residents,
            of: census,
            records_to_review: ladder['For Validation'],
            ladder,
            accounts_to_verify: statSum('accounts_to_verify', scope),
            identity_to_review: statSum('identity_to_review', scope),
            dq_open: dqOpen,
            dq_mine: dqMine.length,
            papeles_to_verify: papeles.papeles_to_verify,
            papeles_verified: papeles.papeles_verified,
            residents_added: added.filter((ago) => inP(ago, p)).length,
        },
        charts: {
            ladder: Object.entries(ladder).map(([label, count]) => ({ label, count })),
            coverage_by_barangay: scope.map((name) => ({ name, residents: BRGY_STATS[name].residents, pct: BRGY_STATS[name].profiling_pct })).sort((x, y) => x.pct - y.pct || x.name.localeCompare(y.name)),
            trend: { months, residents_added: addedMonth, accounts_registered: regMonth },
            dq_by_type: Object.entries(dqTypes).map(([type, count]) => ({ type, count })).sort(byCountThenName('count', 'type')),
            demographics: residentsDemo(scope),
        },
        lists: { to_review: reviewNames, dq_mine: dqMine },
    };
}

/** The office a post's writer belongs to, as the dashboards name it. */
function officeOfWriter(id, name) {
    const acct = ACCOUNTS.find((x) => x.id === id) || ACCOUNTS.find((x) => x.name === name);
    if (!acct) return null;
    const dept = acct.dept || '';
    if (dept === 'Office of the Municipal Mayor') return "Mayor's Office";
    return OFFICES.find((o) => o.name === dept)?.short || (/Information/i.test(dept) ? 'MIO' : /Disaster/i.test(dept) ? 'MDRRMO' : dept) || null;
}

function balitaArea(a, b, p) {
    const editor = ADMIN.has(a.roleKey) || a.roleKey === 'info_officer';
    const comms = dashboardCommunications();
    const mine = (x) => x.author_id === a.id || x.author === a.name;
    const posts = comms.posts.filter((x) => (!b || !x.barangay || x.barangay === b) && (editor || mine(x)));
    const months = monthsBack(12);
    const written = months.map((m) => posts.filter((x) => monthOf(agoAt(x.created_at)) === m).length);
    const published = months.map((m) => posts.filter((x) => x.published_at && monthOf(agoAt(x.published_at)) === m).length);
    const commentsOf = (id) => comms.comments.filter((c) => c.kind === 'announcements' && c.parent_id === id && !c.hidden).length;
    const out = posts.filter((x) => ['Released', 'Archived'].includes(x.status) && x.published_at);
    const live = posts.filter((x) => x.status === 'Released');
    const top = out.map((x) => ({
        id: x.id, title: x.title, office: officeOfWriter(x.author_id, x.author), published_at: x.published_at,
        likes: x.likes, comments: commentsOf(x.id), shares: x.shares, mine: !editor && mine(x),
    })).sort((x, y) => y.likes - x.likes || String(y.published_at).localeCompare(String(x.published_at))).slice(0, 6);
    const review = adminQueues(a.id).review_queue;
    const queue = review.map((x) => {
        const days = Math.max(0, agoAt(x.waiting_since) ?? 0);
        return { id: x.id, kind: x.kind, title: x.title, writer: x.writer, office: officeOfWriter(null, x.writer), barangay: x.barangay, days, waiting_since: x.waiting_since, second_look: false };
    });
    const waitingPosts = queue.filter((x) => x.kind === 'post').length;
    const waitingEvents = queue.length - waitingPosts;
    const upcoming = comms.events.filter((e) => e.date >= TODAY_YMD && !['Draft', 'Rejected', 'Cancelled', 'Archived'].includes(e.status) && (editor || e.created_by === a.name));
    const upcomingKeys = new Set(upcoming.map((e) => e.key));
    const registrations = comms.registrations.filter((x) => upcomingKeys.has(x.event_key) && !x.cancelled).length;
    const count = (status) => posts.filter((x) => x.status === status).length;
    const nowIso = new Date().toISOString();
    const kpis = editor ? {
        waiting_review: queue.length,
        waiting_review_parts: { posts: waitingPosts, events: waitingEvents, banners: 0 },
        review_other_offices: a.roleKey === 'info_officer' ? queue.filter((x) => x.office && x.office !== 'MIO').length : 0,
        published: published[published.length - 1],
        scheduled: posts.filter((x) => x.status === 'Approved' && x.publish_at && x.publish_at > nowIso).length,
        live_now: live.length,
        banners_live: comms.banners.filter((x) => x.live).length,
        events_upcoming: upcoming.length,
        registrations,
        reactions: sumBy(out, 'likes'),
        comments: sumBy(out, (x) => commentsOf(x.id)),
        shares: sumBy(out, 'shares'),
        alerts_live: liveAlerts(b).length,
        alerts_drafts: sakunaQueues(b).alerts_drafts,
    } : {
        drafts: count('Draft'),
        waiting_review: count('Pending Review'),
        waiting_review_parts: { posts: count('Pending Review'), events: 0, banners: 0 },
        sent_back: count('Rejected'),
        published: sumBy(published.slice(-3), (x) => x),
        live_now: live.length,
        reactions: sumBy(out, 'likes'),
        comments: sumBy(out, (x) => commentsOf(x.id)),
        shares: sumBy(out, 'shares'),
        events_upcoming: upcoming.length,
        registrations,
    };
    const statuses = [['Draft', 'Draft'], ['Pending Review', 'Waiting for review'], ['Approved', 'Scheduled'], ['Released', 'Published'], ['Rejected', 'Sent back'], ['Archived', 'Archived']];
    const byOffice = countBy(posts, (x) => officeOfWriter(x.author_id, x.author) || 'Other offices');
    const byCategory = countBy(posts, (x) => x.category || 'Uncategorized');
    return {
        mode: editor ? 'editor' : 'writer',
        kpis,
        charts: {
            by_status: statuses.map(([status, label]) => ({ status, label, count: count(status) })),
            trend: { months, written, published },
            by_office: Object.entries(byOffice).map(([office, n]) => ({ office, count: n })).sort(byCountThenName('count', 'office')),
            by_category: Object.entries(byCategory).map(([category, n]) => ({ category, count: n })).sort(byCountThenName('count', 'category')),
            top_posts: top,
        },
        lists: editor ? { review_queue: queue } : {
            sent_back: posts.filter((x) => x.status === 'Rejected').map((x) => ({ id: x.id, kind: 'post', title: x.title, review_remarks: x.review_remarks, updated_at: x.created_at })),
            my_waiting: posts.filter((x) => x.status === 'Pending Review').map((x) => ({ id: x.id, kind: 'post', title: x.title, days: Math.max(0, agoAt(x.created_at) ?? 0), waiting_since: x.created_at })),
        },
    };
}

const INCIDENT_STAGES = ['Submitted', 'Under Verification', 'Assigned', 'Processing', 'Completed'];

function sakunaArea(a, b, p) {
    const s = sakuna();
    const here = (x) => !b || x.barangay === b;
    const all = incidents(b);
    const open = all.filter((x) => x.open);
    const inPeriod = all.filter((x) => inP(x.d, p));
    const shelters = openCenters(b);
    const centers = shelters.map(({ members, ref, ...x }) => ({ ...x, pct: x.capacity ? Math.round((x.individuals * 100) / x.capacity) : 0, over_capacity: x.individuals > x.capacity }));
    const inside = shelters.flatMap((x) => x.members || []);
    const trendLabels = [];
    const effTo = Math.max(0, p.toAgo);
    const span = p.fromAgo - effTo + 1;
    if (span > 0 && span <= 62) for (let ago = p.fromAgo; ago >= effTo; ago -= 1) trendLabels.push(ago);
    const trend = span > 62
        ? monthsOf(p).map((m) => ({ label: m, count: inPeriod.filter((x) => monthOf(x.d) === m).length }))
        : trendLabels.map((ago) => ({ label: ymd(dayDate(ago)), count: inPeriod.filter((x) => x.d === ago).length }));
    const relief = {};
    s.relief.filter(here).forEach((x) => {
        const row = relief[x.barangay] || (relief[x.barangay] = { barangay: x.barangay, records: 0, released: 0, names: new Set(), awaiting: 0 });
        row.records += 1;
        if (x.status === 'Released') row.released += 1;
        else if (x.status === 'Submitted') row.awaiting += 1;
        row.names.add(x.beneficiary);
    });
    const reliefBrgys = Object.values(relief).map(({ names, ...row }) => ({ ...row, families: names.size })).sort(byCountThenName('records'));
    const sectors = {};
    s.damage.filter(here).forEach((d) => {
        const row = sectors[d.sector] || (sectors[d.sector] = { sector: d.sector, reports: 0, estimated_cost: 0 });
        row.reports += 1;
        row.estimated_cost += d.estimated_cost;
    });
    const damage = Object.values(sectors).sort(byCountThenName('reports', 'sector'));
    const pipeline = INCIDENT_STAGES.map((status) => ({ status, count: (status === 'Completed' ? inPeriod : open).filter((x) => x.status === status).length }));
    const feed = [...open].sort((x, y) => String(y.updated).localeCompare(String(x.updated))).slice(0, 8).map((x) => {
        const last = x.events[x.events.length - 1] || null;
        return { incident: x.ref, at: x.updated, from: last ? last.from : null, to: x.status, verb: last ? 'status_changed' : 'reported', note: last ? last.note : null };
    });
    const typeCounts = countBy(inPeriod, (x) => x.type);
    const brgyCounts = countBy(inPeriod, (x) => x.barangay);
    const persons = s.persons.filter(here);
    const needs = countBy(inside, (m) => m.vulnerability);
    return {
        kpis: {
            incidents_open: open.length,
            incidents_in_period: inPeriod.length,
            incidents_to_validate: open.filter((x) => x.status === 'Submitted').length,
            incidents_mine: open.filter((x) => x.assigned_name === a.name).length,
            incidents_dispatched: open.filter((x) => x.status === 'Processing').length,
            incidents_unmapped: open.filter((x) => !x.mapped).length,
            alerts_live: liveAlerts(b).length,
            alerts_drafts: s.alert_drafts,
            missing: persons.filter((x) => x.status === 'Missing').length,
            unidentified: persons.filter((x) => x.status === 'Unidentified').length,
            centers_open: centers.length,
            families_sheltered: sumBy(centers, 'families'),
            individuals_sheltered: sumBy(centers, 'individuals'),
            relief_released: sumBy(reliefBrgys, 'released'),
            relief_to_release: sumBy(reliefBrgys, 'awaiting'),
            damage_reports: sumBy(damage, 'reports'),
            damage_cost: sumBy(damage, 'estimated_cost'),
        },
        charts: {
            by_type: Object.entries(typeCounts).map(([type, count]) => ({ type, count })).sort(byCountThenName('count', 'type')),
            trend,
            by_barangay: Object.entries(brgyCounts).map(([barangay, count]) => ({ barangay, count })).sort(byCountThenName('count')),
            centers,
            damage_by_sector: damage,
            pipeline,
            support_needs: centers.length ? { by_sector: { 'Older person': needs['Older person'] || 0, PWD: needs.PWD || 0, Pregnant: needs.Pregnant || 0, 'Child (under 18)': needs['Child (under 18)'] || 0 }, young_children: inside.filter((m) => m.age !== null && m.age < 5).length } : null,
            relief_by_barangay: reliefBrgys,
        },
        lists: {
            feed,
            alerts: liveAlerts(b),
            queue: [...open].sort((x, y) => String(y.updated).localeCompare(String(x.updated))).slice(0, 8).map((x) => ({ ref: x.ref, type: x.type, barangay: x.barangay, status: x.status, severity: x.severity, updated_at: x.updated })),
            map: open.filter((x) => x.mapped).map((x) => ({ ref: x.ref, lat: x.lat, lng: x.lng, status: x.status, type: x.type, severity: x.severity, barangay: x.barangay })),
        },
    };
}

const AREAS = { desk: deskArea, records: recordsArea, balita: balitaArea, sakuna: sakunaArea };

on('get', '/admin/dashboard/summary', withRegistry(({ query }) => {
    const area = String(query.area || '');
    if (!AREAS[area]) fail(422, 'Choose one of the dashboards: desk, records, balita or sakuna.', { area: ['The area is not one of the dashboards.'] });
    const a = me();
    const own = brgyOf(a);
    const asked = query.barangay && BARANGAYS.includes(query.barangay) ? query.barangay : null;
    if (own && asked && asked !== own) fail(403, "You may not open another barangay's figures.");
    const b = own || asked;
    const p = periodOf(query);
    const built = AREAS[area](a, b, p);
    return one({
        area,
        mode: built.mode || null,
        barangay: b,
        period: periodOut(p),
        generated_at: new Date().toISOString(),
        kpis: built.kpis,
        charts: built.charts,
        lists: built.lists,
    });
}));

/* ============================================================== reports */

const ANALYTICS = [
    ['document_requests_summary', 'Document Requests Summary', 'rep_document'],
    ['assistance_programs', 'Assistance Programs Report', 'rep_assistance'],
    ['resident_profiling_coverage', 'Resident Profiling Coverage', 'rep_population'],
    ['revenue_and_fees', 'Revenue & Fees Collected', 'rep_financial'],
    ['barangay_activity', 'Barangay Activity Report', 'rep_population'],
    ['citizen_satisfaction', 'Citizen Satisfaction Survey', 'rep_population'],
    ['internal_forms_submissions', 'Internal Forms Submissions', 'rep_document'],
    ['sakuna_incident_reports', 'Sakuna Incident Reports', 'rep_document'],
];
const ANALYTICS_BY_KEY = Object.fromEntries(ANALYTICS.map(([key, title, submodule]) => [key, { key, title, submodule }]));
const PRINTABLE = [
    ['dept_summary', 'Summary Report', 'department', null],
    ['dept_services_extended', null, 'department', null],
    ['dept_by_barangay', 'Summary by Barangay', 'department', null],
    ['dept_masterlist', 'Masterlist of Clients Served', 'department', null],
    ['dept_pending', 'Pending and Overdue Cases', 'department', null],
    ['dept_accomplishment', 'Accomplishment Report', 'department', null],
    ['brgy_summary', 'Barangay Summary Report', 'barangay', 'rep_population'],
    ['brgy_monthly', 'Barangay Report', 'barangay', 'rep_population'],
    ['brgy_collections', 'Report of Collections', 'barangay', 'rep_financial'],
    ['brgy_population', 'Population Summary', 'barangay', 'rep_population'],
    ['brgy_assistance', 'Assistance Received by Residents', 'barangay', 'rep_assistance'],
];
const PRINTABLE_BY_KEY = Object.fromEntries(PRINTABLE.map(([key, title, kind, submodule]) => [key, { key, title, kind, submodule }]));

function analyticsFor(a) {
    if (a.roleKey === 'barangay_secretary') return ANALYTICS.filter(([key]) => ['resident_profiling_coverage', 'barangay_activity', 'revenue_and_fees'].includes(key));
    if (DEPT_ROLES.has(a.roleKey)) return ANALYTICS.filter(([key]) => key !== 'resident_profiling_coverage');
    return ANALYTICS;
}

function printableCatalog(a) {
    const canExport = a.roleKey !== 'department_staff';
    const offices = officesFor(a).map((o) => ({
        ...officeEntry(o),
        submodule: o.types.includes('tulong') ? 'rep_assistance' : 'rep_document',
        can_view: true,
        can_print: true,
        can_export: canExport,
    }));
    const barangays = ['info_officer', 'mio_staff'].includes(a.roleKey) ? [] : barangaysFor(a);
    const reports = PRINTABLE.filter(([, , kind]) => (kind === 'department' ? offices.length > 0 : barangays.length > 0)).map(([key, title, kind, submodule]) => ({
        key, title, kind, with_names: key === 'dept_masterlist',
        ...(kind === 'barangay' ? { submodule, can_view: true, can_print: true, can_export: true } : {}),
    }));
    return { reports, offices, barangays: reports.some((r) => r.kind === 'barangay') ? barangays : [] };
}

function seedRuns() {
    const r = rng(8080);
    const who = ['Ricardo Villanueva', 'Corazon Villareal', 'Juan Dela Cruz', 'Marivic Ong', 'Bienvenido Salazar'];
    const picks = [['document_requests_summary', 'CSV', 'Document Requests Summary'], ['dept_summary', 'PDF', 'Summary Report'], ['assistance_programs', 'CSV', 'Assistance Programs Report'], ['barangay_activity', 'PDF', 'Barangay Activity Report'], ['dept_masterlist', 'XLSX', 'Masterlist of Clients Served'], ['revenue_and_fees', 'CSV', 'Revenue & Fees Collected'], ['brgy_monthly', 'Print', 'Barangay Report'], ['sakuna_incident_reports', 'PDF', 'Sakuna Incident Reports']];
    let ago = 0;
    return picks.map(([key, format, title], i) => {
        ago += int(r, 0, 4);
        return { id: 9000 - i, key, title, by: who[i % who.length], scope: 'Municipal', format, row_count: int(r, 12, 260), status: 'Completed', generated: atTime(ago, r) };
    });
}

const runs = () => collection('report_runs', seedRuns);

function recordRun(a, key, title, format, rowCount) {
    const list = runs();
    const id = list.reduce((m, x) => Math.max(m, Number(x.id) || 0), 9000) + 1;
    const run = { id, key, title, by: a.name, scope: brgyOf(a) || 'Municipal', format, row_count: rowCount, status: 'Completed', generated: new Date().toISOString() };
    list.unshift(run);
    if (list.length > 60) list.length = 60;
    persist('report_runs');
    return run;
}

/* ---- the eight data exports ---- */

function analyticsReport(key, a, query) {
    const b = brgyOf(a);
    const p = query.from || query.to ? periodOf(query) : null;
    const scoped = visibleCases(a).filter((c) => !p || inP(c.d, p));
    const forType = (type) => scoped.filter((c) => c.type === type);
    const requestRows = (type) => {
        const rows = {};
        forType(type).forEach((c) => {
            const row = rows[c.svc] || (rows[c.svc] = { service: c.service, office: officeShort(c).startsWith('Brgy.') ? 'Barangay halls' : officeShort(c), total: 0, released: 0, rejected: 0, cancelled: 0, in_progress: 0, amount_released: 0, days: 0, timed: 0, imported: 0 });
            row.total += 1;
            if (DONE.has(c.status)) {
                row.released += 1;
                row.amount_released += c.amount;
                if (c.channel !== 'import') { row.days += c.proc; row.timed += 1; }
            } else if (c.status === 'Rejected') row.rejected += 1;
            else if (c.status === 'Cancelled') row.cancelled += 1;
            else row.in_progress += 1;
            if (c.channel === 'import') row.imported += 1;
        });
        const list = Object.values(rows).sort((x, y) => y.total - x.total || String(x.service).localeCompare(String(y.service)));
        const timed = sumBy(list, 'timed');
        const totals = {
            requests: sumBy(list, 'total'), released: sumBy(list, 'released'), rejected: sumBy(list, 'rejected'), cancelled: sumBy(list, 'cancelled'), in_progress: sumBy(list, 'in_progress'),
            avg_days_to_release: timed ? Math.round((sumBy(list, 'days') / timed) * (5 / 7) * 10) / 10 : null, avg_days_count: timed, imported: sumBy(list, 'imported'),
        };
        if (type === 'tulong') totals.amount_released = sumBy(list, 'amount_released');
        return {
            rows: list.map(({ days, timed: t, imported, amount_released: amt, ...row }) => ({ ...row, ...(type === 'tulong' ? { amount_released: amt } : {}), avg_days_to_release: t ? Math.round((days / t) * (5 / 7) * 10) / 10 : null })),
            totals,
        };
    };
    const scope = b ? [b] : BARANGAYS;
    if (key === 'document_requests_summary') return requestRows('dokyu');
    if (key === 'assistance_programs') return requestRows('tulong');
    if (key === 'resident_profiling_coverage') {
        // Residents: the PSA 2020 census population; profiled: the residents on record.
        const rows = scope.map((name) => ({ barangay: name, residents: Number(PROFILES[name]?.population_2020) || 0, profiled: BRGY_STATS[name].profiled, coverage_pct: BRGY_STATS[name].profiling_pct, households: BRGY_STATS[name].households }));
        const residents = sumBy(rows, 'residents');
        const profiled = sumBy(rows, 'profiled');
        return { rows, totals: { residents, profiled, coverage_pct: pct(profiled, residents), barangays: rows.length } };
    }
    if (key === 'revenue_and_fees') {
        // The Payments page's records: assessed = every payment not cancelled or
        // rejected, collected = those receipted, by the payment's date.
        const refs = new Set(visibleCases(a).filter((c) => c.type === 'dokyu').map((c) => c.ref));
        const brgyDoc = new Set(visibleCases(a).filter((c) => c.brgyDoc).map((c) => c.ref));
        const rows = {};
        dokyuPayments().filter((x) => refs.has(x.request_ref) && x.amount > 0 && !['Cancelled', 'Rejected'].includes(x.status) && (!p || inP(agoOf(x.date), p))).forEach((x) => {
            const row = rows[x.item] || (rows[x.item] = { item: x.item, type: brgyDoc.has(x.request_ref) ? 'Barangay fee' : 'Municipal fee', count: 0, assessed: 0, collected: 0, receipts: 0 });
            row.count += 1;
            row.assessed += x.amount;
            if (x.status === 'Approved') {
                row.collected += x.amount;
                row.receipts += 1;
            }
        });
        const list = Object.values(rows).sort((x, y) => y.assessed - x.assessed || x.item.localeCompare(y.item));
        const assessed = sumBy(list, 'assessed');
        const collected = sumBy(list, 'collected');
        return { rows: list, totals: { assessed, collected, receipts: sumBy(list, 'receipts'), outstanding: assessed - collected } };
    }
    if (key === 'barangay_activity') {
        const rows = Object.fromEntries(scope.map((name) => [name, { barangay: name, residents: BRGY_STATS[name].residents, dokyu: 0, tulong: 0, released: 0, rejected: 0 }]));
        scoped.forEach((c) => {
            const row = rows[c.brgy];
            if (!row) return;
            row[c.type] += 1;
            if (DONE.has(c.status)) row.released += 1;
            if (c.status === 'Rejected') row.rejected += 1;
        });
        const list = Object.values(rows);
        return { rows: list, totals: { barangays: list.length, requests: sumBy(list, (x) => x.dokyu + x.tulong), residents: sumBy(list, 'residents') } };
    }
    if (key === 'citizen_satisfaction') {
        const r = rng(4242);
        const done = scoped.filter((c) => DONE.has(c.status) && c.channel === 'online');
        const bySvc = countBy(done, (c) => c.svc);
        const names = Object.fromEntries(done.map((c) => [c.svc, c.service]));
        const rows = Object.entries(bySvc).sort((x, y) => y[1] - x[1]).slice(0, 12).map(([service_key, n]) => ({ service_key, service: names[service_key], responses: Math.max(1, Math.round(n * (0.18 + r() * 0.1))), average_rating: Math.round((4.1 + r() * 0.8) * 10) / 10 }));
        const responses = sumBy(rows, 'responses');
        const avg = responses ? Math.round((sumBy(rows, (x) => x.responses * x.average_rating) / responses) * 10) / 10 : null;
        return { rows, totals: { responses, average_rating: avg, note: responses ? null : 'No ratings yet.' } };
    }
    if (key === 'internal_forms_submissions') {
        const rows = {};
        submissions().forEach((s) => {
            const row = rows[s.office] || (rows[s.office] = { office: s.office, submissions: 0, completed: 0, pending: 0, rejected: 0 });
            row.submissions += 1;
            if (s.status === 'Completed') row.completed += 1;
            else if (s.status === 'Rejected') row.rejected += 1;
            else row.pending += 1;
        });
        const list = Object.values(rows).sort((x, y) => y.submissions - x.submissions);
        return { rows: list, totals: { submissions: sumBy(list, 'submissions') } };
    }
    if (key === 'sakuna_incident_reports') {
        const list = incidents().filter((x) => (!b || x.barangay === b) && (!p || inP(x.d, p)));
        const rows = {};
        list.forEach((x) => {
            const row = rows[x.barangay] || (rows[x.barangay] = { barangay: x.barangay, incidents: 0, resolved: 0, closed: 0, by_severity: { Critical: 0, High: 0, Medium: 0, Low: 0 } });
            row.incidents += 1;
            if (x.status === 'Completed') row.resolved += 1;
            if (x.status === 'Archived') row.closed += 1;
            row.by_severity[x.severity] += 1;
        });
        return { rows: Object.values(rows).sort(byCountThenName('incidents')), totals: { incidents: list.length } };
    }
    return { rows: [], totals: {} };
}

function exportSummary(key, title, result) {
    const t = result.totals || {};
    if (key === 'document_requests_summary' || key === 'assistance_programs') {
        return [
            `${title}: ${num(t.requests)} requests on file, ${num(t.released)} ${key === 'assistance_programs' ? 'completed' : 'released'}, ${num(t.in_progress)} still in progress.`,
            `On average a request took ${t.avg_days_to_release ?? '—'} working days from filing to release, over ${num(t.avg_days_count)} requests filed in Pilar; imported past records are left out of the average.`,
        ];
    }
    if (key === 'revenue_and_fees') return [`${peso(t.collected)} collected of ${peso(t.assessed)} assessed; ${peso(t.outstanding)} is still to be paid on requests in progress.`];
    if (key === 'resident_profiling_coverage') return [`${num(t.profiled)} residents are on the registry, ${t.coverage_pct}% of the ${num(t.residents)} counted by the PSA 2020 census, across ${num(t.barangays)} barangays.`];
    if (key === 'sakuna_incident_reports') return [`${num(t.incidents)} incidents were logged; the busiest barangay was ${result.rows[0]?.barangay ? 'Brgy. ' + result.rows[0].barangay : '—'}.`];
    return [`${title}: ${num((result.rows || []).length)} rows.`];
}

/* ---- the printed reports ---- */

const C = (key, label, format = null) => (format ? { key, label, format } : { key, label });
const tilesSection = (title, rows) => ({ title, display: 'tiles', columns: [C('item', 'Item'), C('value', 'Figure'), C('hint', 'Note')], rows, totals: null });

function slugOf(b) {
    return String(b).toLowerCase().replace(/[()]/g, '').trim().replace(/\s+/g, '-');
}

function brgyOfficials(b) {
    const book = BRGY_DOC_BOOK[slugOf(b)];
    const r = rng(hash('officials' + b));
    const secretary = ACCOUNTS.find((x) => x.roleKey === 'barangay_secretary' && x.scope === b)?.name || book?.officials?.barangay_secretary || fullName(r, 'female');
    const captain = book?.officials?.punong_barangay || 'Hon. ' + fullName(r);
    return { secretary, captain, treasurer: fullName(r) };
}

function staffPosition(o) {
    return o.staff || 'Administrative Aide IV';
}

function deptSheet(key, a, query) {
    const ctx = deptContext(a, query);
    const { o, p, rec, served, open, list } = ctx;
    const tulong = o.types.includes('tulong') && query.type !== 'dokyu';
    const servedWord = tulong ? 'clients served' : 'documents released';
    const preparer = o.officers.includes(a.name) || a.dept === o.name ? a.name : o.officers[0];
    const signatories = [
        { role: 'Prepared by', name: preparer, position: a.name === o.head ? o.head_position : staffPosition(o) },
        { role: 'Noted by', name: o.head, position: o.head_position },
        { role: 'Approved by', name: MAYOR, position: 'Municipal Mayor' },
    ];
    const subject = { office: o.name, short: o.short, barangay: query.barangay || null };
    const svcRows = serviceRows(ctx);
    const amount = sumBy(served, 'amount');
    const overdue = open.filter(isOverdue);
    const base = { p, subject, filters: ctx.filters, signatories };

    if (key === 'dept_summary') {
        const demo = demographics(served);
        const months = monthsOf(p);
        const monthRows = months.map((m) => ({
            month: monthWord(m),
            received: rec.filter((c) => monthOf(c.d) === m).length,
            served: served.filter((c) => monthOf(c.rd) === m).length,
            amount: sumBy(served.filter((c) => monthOf(c.rd) === m), 'amount'),
        }));
        const brgyRows = barangayRows(ctx).filter((r) => r.served > 0);
        const chan = channelRows(rec).filter((r) => r.count > 0).map((r) => ({ channel: r.label, count: r.count }));
        const top = svcRows[0];
        const timed = served.filter((c) => c.type === 'dokyu' && c.channel !== 'import');
        const avg = timed.length ? Math.round((sumBy(timed, 'proc') / timed.length) * (5 / 7) * 10) / 10 : null;
        const tiles = [
            { item: 'Received', value: num(rec.length), hint: 'Filed in the period' },
            { item: tulong ? 'Clients served' : 'Documents released', value: num(served.length), hint: 'Released or completed' },
            { item: 'Persons served', value: num(demo.people), hint: `${num(demo.female)} female · ${num(demo.male)} male` },
            ...(tulong ? [{ item: 'Amount released', value: peso(amount), hint: 'Cash and guarantee letters' }] : [{ item: 'Processing time', value: avg === null ? '—' : avg + (avg === 1 ? ' day' : ' days'), hint: 'Working days, filing to release' }]),
            { item: 'Still open', value: num(open.length), hint: 'As of today' },
            { item: 'Overdue', value: num(overdue.length), hint: 'Past the days allowed' },
        ];
        const moneyCol = tulong ? [C('amount', 'Amount Released', 'money')] : [];
        return {
            ...base,
            summary: [
                `The ${o.name} received ${num(rec.length)} ${tulong ? 'requests for assistance and documents' : 'document requests'} and recorded ${num(served.length)} ${servedWord} in ${p.label}${tulong && amount ? `, releasing ${peso(amount)} in assistance` : ''}.`,
                top ? `The most availed ${tulong ? 'program' : 'document'} was ${top.service} with ${num(top.served)} served. ${brgyRows[0] ? `Barangay ${brgyRows[0].barangay} had the most persons served (${num(brgyRows[0].served)}), and ${num(brgyRows.length)} of the 49 barangays were reached.` : ''}` : 'Nothing was served in the period.',
                `Of the persons served, ${pct(demo.female, demo.people)}% were women; ${num(demo.sectors.senior)} were senior citizens and ${num(demo.sectors.pwd)} persons with disability. As of today ${num(open.length)} cases remain open, ${num(overdue.length)} of them past the processing days allowed.`,
            ],
            sections: [
                tilesSection('A. At a Glance', tiles),
                {
                    title: 'B. By Month', columns: [C('month', 'Month'), C('received', 'Received', 'int'), C('served', 'Served', 'int'), ...moneyCol],
                    rows: monthRows, totals: { month: 'Total', received: sumBy(monthRows, 'received'), served: sumBy(monthRows, 'served'), ...(tulong ? { amount: sumBy(monthRows, 'amount') } : {}) },
                    chart: { type: 'columns', label: 'month', series: [{ key: 'received', label: 'Received' }, { key: 'served', label: 'Served' }] },
                },
                {
                    title: tulong ? 'C. By Program' : 'C. By Document', columns: [C('service', tulong ? 'Program / Document' : 'Document'), C('received', 'Received', 'int'), C('served', 'Served', 'int'), C('rejected', 'Rejected', 'int'), C('open', 'Open', 'int'), ...(tulong ? [C('amount_released', 'Amount Released', 'money')] : [])],
                    rows: svcRows, totals: { service: 'Total', received: sumBy(svcRows, 'received'), served: sumBy(svcRows, 'served'), rejected: sumBy(svcRows, 'rejected'), open: sumBy(svcRows, 'open'), ...(tulong ? { amount_released: sumBy(svcRows, 'amount_released') } : {}) },
                    chart: { type: 'bars', label: 'service', series: [{ key: 'served', label: 'Served' }] },
                },
                {
                    title: 'D. By Barangay', columns: [C('barangay', 'Barangay'), C('served', 'Served', 'int'), C('open', 'Still Open', 'int'), ...(tulong ? [C('amount_released', 'Amount Released', 'money')] : [])],
                    rows: brgyRows, totals: { barangay: 'Total', served: sumBy(brgyRows, 'served'), open: sumBy(brgyRows, 'open'), ...(tulong ? { amount_released: sumBy(brgyRows, 'amount_released') } : {}) },
                    chart: { type: 'bars', label: 'barangay', series: [{ key: 'served', label: 'Served' }] },
                    note: brgyRows.length > 24 ? 'The graph shows the first 24 barangays; the table lists them all.' : null,
                },
                {
                    title: 'E. By Sex', columns: [C('sex', 'Sex'), C('people', 'Persons', 'int')],
                    rows: [{ sex: 'Female', people: demo.female }, { sex: 'Male', people: demo.male }, ...(demo.unknown_sex ? [{ sex: 'Not recorded', people: demo.unknown_sex }] : [])],
                    totals: { sex: 'Total', people: demo.people }, chart: { type: 'pie', label: 'sex', series: [{ key: 'people', label: 'Persons' }] },
                },
                {
                    title: 'F. By Age Group', columns: [C('group', 'Age Group'), C('people', 'Persons', 'int')],
                    rows: [...Object.entries(AGE_LABELS).map(([k, label]) => ({ group: label, people: demo.ages[k] })), ...(demo.unknown_age ? [{ group: 'No birth date on record', people: demo.unknown_age }] : [])],
                    totals: { group: 'Total', people: demo.people }, chart: { type: 'bars', label: 'group', series: [{ key: 'people', label: 'Persons' }] },
                },
                {
                    title: 'G. By Sector', columns: [C('sector', 'Sector'), C('people', 'Persons', 'int')],
                    rows: Object.entries(SECTOR_LABELS).map(([k, label]) => ({ sector: label, people: demo.sectors[k] })), totals: null,
                    chart: { type: 'bars', label: 'sector', series: [{ key: 'people', label: 'Persons' }] },
                    note: 'A person may belong to more than one sector, so the sectors do not add up to the persons served.',
                },
                {
                    title: 'H. How the Cases Came In', columns: [C('channel', 'Channel'), C('count', 'Cases', 'int')],
                    rows: chan, totals: { channel: 'Total', count: sumBy(chan, 'count') }, chart: { type: 'pie', label: 'channel', series: [{ key: 'count', label: 'Cases' }] },
                },
            ],
        };
    }
    if (key === 'dept_services_extended') {
        const rows = o.services.map((s) => {
            const mine = served.filter((c) => c.svc === s.key);
            return { service: s.name, female: mine.filter((c) => c.sex === 'female').length, male: mine.filter((c) => c.sex === 'male').length, total: mine.length, senior: mine.filter((c) => hasSector(c, 'senior')).length, pwd: mine.filter((c) => c.pwd).length, solo_parent: mine.filter((c) => c.solo).length, amount: sumBy(mine, 'amount') };
        }).filter((r) => r.total > 0).sort((x, y) => y.total - x.total);
        const cols = [C('service', tulong ? 'Type of Assistance' : 'Document'), C('female', 'Female', 'int'), C('male', 'Male', 'int'), C('total', 'Total', 'int'), C('senior', 'Senior Citizens', 'int'), C('pwd', 'PWD', 'int'), C('solo_parent', 'Solo Parents', 'int'), ...(tulong ? [C('amount', 'Amount', 'money')] : [])];
        const totals = { service: 'Total' };
        cols.slice(1).forEach((c) => { totals[c.key] = sumBy(rows, c.key); });
        return {
            ...base,
            title: tulong ? 'Report of Assistance Extended' : 'Report of Documents Issued',
            summary: [`${num(totals.total)} ${servedWord} in ${p.label}: ${num(totals.female)} female and ${num(totals.male)} male${tulong ? `, with ${peso(totals.amount)} released` : ''}.`],
            sections: [{ title: tulong ? 'Clients Served by Type of Assistance' : 'Documents Issued', columns: cols, rows, totals, chart: { type: 'bars', label: 'service', series: [{ key: 'female', label: 'Female' }, { key: 'male', label: 'Male' }] } }],
        };
    }
    if (key === 'dept_by_barangay') {
        const rows = barangayRows(ctx).sort((x, y) => x.barangay.localeCompare(y.barangay)).map((r) => ({ barangay: r.barangay, cases: r.served, persons: r.persons, amount: r.amount_released, pending: r.open }));
        const cols = [C('barangay', 'Barangay'), C('cases', 'Cases Served', 'int'), C('persons', 'Persons', 'int'), ...(tulong ? [C('amount', 'Amount Released', 'money')] : []), C('pending', 'Still Pending', 'int')];
        return {
            ...base,
            summary: [`All 49 barangays of Pilar: ${num(sumBy(rows, 'cases'))} cases served in ${p.label}, ${num(rows.filter((r) => r.cases > 0).length)} barangays reached, ${num(sumBy(rows, 'pending'))} cases still pending.`],
            sections: [{ title: 'Cases Served by Barangay', columns: cols, rows, totals: { barangay: 'Total', cases: sumBy(rows, 'cases'), persons: sumBy(rows, 'persons'), amount: sumBy(rows, 'amount'), pending: sumBy(rows, 'pending') } }],
        };
    }
    if (key === 'dept_masterlist') {
        const rows = [...served].sort((x, y) => y.rd - x.rd).slice(0, 500).map((c, i) => ({
            no: i + 1, date: ymd(dayDate(c.rd)), ref: c.ref, name: nameOf(c), sex: c.sex ? SEX_LABELS[c.sex] : '', age: c.age, barangay: c.brgy, service: c.service, amount: tulong ? c.amount : c.fee, received_by: c.age !== null && c.age < 18 ? 'Parent/guardian' : 'Self',
        }));
        return {
            ...base,
            summary: [`${num(served.length)} persons served in ${p.label}${served.length > 500 ? '; the first 500 by release date are listed' : ''}. This list contains personal information: keep it within the office.`],
            sections: [{
                title: null,
                columns: [C('no', 'No.', 'int'), C('date', 'Date', 'date'), C('ref', 'Reference'), C('name', 'Name'), C('sex', 'Sex'), C('age', 'Age', 'int'), C('barangay', 'Barangay'), C('service', tulong ? 'Assistance' : 'Document'), C('amount', tulong ? 'Amount' : 'Fee', 'money'), C('received_by', 'Received by')],
                rows, totals: { no: '', date: 'Total', amount: sumBy(rows, 'amount') },
            }],
        };
    }
    if (key === 'dept_pending') {
        const rows = [...open].sort((x, y) => y.d - x.d).map((c) => ({
            ref: c.ref, filed: filedOn(c), name: nameOf(c), barangay: c.brgy, service: c.service, status: c.status,
            waiting_on: WAITS_ON_RESIDENT.has(c.status) ? 'Resident' : c.assignee || 'Not yet assigned',
            days: c.d, overdue: isOverdue(c) ? `${c.d - c.allowed} days` : '',
        }));
        return {
            ...base,
            as_of: longDate(TODAY_YMD),
            summary: [`${num(rows.length)} cases are open as of today; ${num(overdue.length)} are past the processing days allowed and ${num(rows.filter((r) => r.waiting_on === 'Resident').length)} wait on the resident.`],
            sections: [{ title: null, columns: [C('ref', 'Reference'), C('filed', 'Filed', 'date'), C('name', 'Client'), C('barangay', 'Barangay'), C('service', tulong ? 'Program' : 'Document'), C('status', 'Status'), C('waiting_on', 'Waiting On'), C('days', 'Days Open', 'int'), C('overdue', 'Overdue')], rows, totals: null }],
        };
    }
    if (key === 'dept_accomplishment') {
        const groups = {};
        served.forEach((c) => {
            const k = c.rd + '|' + c.svc;
            const g = groups[k] || (groups[k] = { rd: c.rd, date: ymd(dayDate(c.rd)), activity: (tulong ? 'Released ' : 'Issued ') + c.service, clients: 0, amount: 0 });
            g.clients += 1;
            g.amount += tulong ? c.amount : c.fee;
        });
        const rows = Object.values(groups).sort((x, y) => y.rd - x.rd || y.clients - x.clients).map(({ rd, ...row }) => ({ ...row, remarks: row.clients > 4 ? 'Served at the office and the barangay hall' : '' }));
        return {
            ...base,
            signatories: [{ role: 'Submitted by', name: o.head, position: o.head_position }, { role: 'Approved by', name: MAYOR, position: 'Municipal Mayor' }],
            summary: [`Accomplishments of the ${o.name} for ${p.label}: ${num(served.length)} ${servedWord} over ${num(new Set(rows.map((r) => r.date)).size)} working days${amount ? `, ${peso(amount)} released` : ''}.`],
            sections: [{ title: null, columns: [C('date', 'Date', 'date'), C('activity', 'Activity / Service Delivered'), C('clients', 'Clients', 'int'), C('amount', tulong ? 'Amount' : 'Fees', 'money'), C('remarks', 'Remarks')], rows, totals: { date: 'Total', clients: sumBy(rows, 'clients'), amount: sumBy(rows, 'amount') } }],
        };
    }
    return fail(404, 'Report not found.');
}

function brgySheet(key, a, query) {
    const { ctx, out } = brgyBoard(a, query);
    const { b, p, docsServed, aidServed } = ctx;
    const off = brgyOfficials(b);
    const signatories = [
        { role: 'Prepared by', name: off.secretary, position: 'Barangay Secretary' },
        { role: 'Attested by', name: off.captain, position: 'Punong Barangay' },
    ];
    const base = { p, subject: { barangay: b }, filters: null, signatories };
    const people = out.people;
    const demo = people.demographics;
    const docRows = out.documents.by_document;
    const programRows = out.assistance.by_program.map((r) => ({ program: r.program, office: r.office, cases: r.served, persons: r.served, amount: r.amount_released }));
    const programTotals = { program: 'Total', cases: sumBy(programRows, 'cases'), persons: sumBy(programRows, 'persons'), amount: sumBy(programRows, 'amount') };
    const programSection = (title) => ({ title, columns: [C('program', 'Program'), C('office', 'Office'), C('cases', 'Cases', 'int'), C('persons', 'Persons', 'int'), C('amount', 'Amount', 'money')], rows: programRows, totals: programTotals, chart: { type: 'bars', label: 'program', series: [{ key: 'cases', label: 'Cases' }] } });
    const feeRows = {};
    docsServed.forEach((c) => {
        const row = feeRows[c.service] || (feeRows[c.service] = { document: c.service, issued: 0, fees: 0 });
        row.issued += 1;
        row.fees += c.paid;
    });
    const docFeeRows = Object.values(feeRows).sort(byCountThenName('issued', 'document'));
    const docSection = (title) => ({ title, columns: [C('document', 'Certificate / Clearance'), C('issued', 'Issued', 'int'), C('fees', 'Fees', 'money')], rows: docFeeRows, totals: { document: 'Total', issued: sumBy(docFeeRows, 'issued'), fees: sumBy(docFeeRows, 'fees') }, chart: { type: 'bars', label: 'document', series: [{ key: 'issued', label: 'Issued' }] } });

    if (key === 'brgy_summary') {
        const months = monthsOf(p);
        const monthRows = months.map((m) => ({ month: monthWord(m), certificates: ctx.docs.filter((c) => DONE.has(c.status) && monthOf(c.rd) === m).length, assistance: ctx.aid.filter((c) => c.status === 'Completed' && monthOf(c.rd) === m).length }));
        return {
            ...base,
            summary: [
                `Barangay ${b} has ${num(people.residents)} registered residents in ${num(people.households)} households; ${people.profiling_pct}% are profiled.`,
                `In ${p.label} the barangay issued ${num(out.documents.released)} certificates and clearances (${peso(out.documents.fees_collected)} in fees), and ${num(out.assistance.people)} residents received assistance worth ${peso(out.assistance.amount_released)} from the municipal offices.`,
            ],
            sections: [
                tilesSection('A. At a Glance', [
                    ...(censusOf(b) ? [{ item: 'Population', value: num(censusOf(b)), hint: censusLabel(b) }] : []),
                    { item: 'Registered residents', value: num(people.residents), hint: `${num(people.households)} households` },
                    { item: 'Profiled', value: people.profiling_pct + '%', hint: `${num(people.verified)} records verified` },
                    { item: 'Certificates issued', value: num(out.documents.released), hint: `${num(out.documents.received)} filed` },
                    { item: 'Fees collected', value: peso(out.documents.fees_collected + out.documents.fees_from_office_records), hint: `${num(out.documents.receipts)} receipts` },
                    { item: 'Residents assisted', value: num(out.assistance.people), hint: peso(out.assistance.amount_released) },
                ]),
                { title: 'B. By Month', columns: [C('month', 'Month'), C('certificates', 'Certificates Released', 'int'), C('assistance', 'Assistance Completed', 'int')], rows: monthRows, totals: { month: 'Total', certificates: sumBy(monthRows, 'certificates'), assistance: sumBy(monthRows, 'assistance') }, chart: { type: 'columns', label: 'month', series: [{ key: 'certificates', label: 'Certificates' }, { key: 'assistance', label: 'Assistance' }] } },
                { title: 'C. Residents by Sex', columns: [C('sex', 'Sex'), C('people', 'Residents', 'int')], rows: [{ sex: 'Female', people: demo.female }, { sex: 'Male', people: demo.male }], totals: { sex: 'Total', people: demo.people }, chart: { type: 'pie', label: 'sex', series: [{ key: 'people', label: 'Residents' }] } },
                { title: 'D. Residents by Age Group', columns: [C('group', 'Age Group'), C('people', 'Residents', 'int')], rows: Object.entries(AGE_LABELS).map(([k, label]) => ({ group: label, people: demo.ages[k] })), totals: { group: 'Total', people: demo.ages.child + demo.ages.adult + demo.ages.senior }, chart: { type: 'bars', label: 'group', series: [{ key: 'people', label: 'Residents' }] } },
                docSection('E. Certificates and Clearances Issued'),
                programSection('F. Assistance Received by Residents'),
            ],
        };
    }
    if (key === 'brgy_monthly') {
        const records = [
            { item: 'Registered residents', count: people.residents }, { item: 'Households', count: people.households }, { item: 'Families', count: people.families },
            { item: 'Records verified', count: people.verified }, { item: 'Profiles to review', count: people.profiles_to_review }, { item: 'Resident accounts registered in the period', count: people.accounts_registered_in_period },
            { item: 'Resident accounts to verify', count: people.accounts_to_verify }, { item: 'Data quality issues open', count: people.data_quality_open },
        ];
        const disasters = [
            { item: 'Incidents reported', count: incidents().filter((x) => x.barangay === b && inP(x.d, p)).length },
            { item: 'Incidents still open', count: out.sakuna.active_incidents },
            { item: 'Families in evacuation centers today', count: out.sakuna.families_sheltered },
        ];
        return {
            ...base,
            summary: [`Barangay ${b}, ${p.label}: ${num(out.documents.released)} certificates issued, ${num(out.assistance.people)} residents assisted, ${num(disasters[0].count)} incidents reported.`],
            sections: [
                docSection('A. Certificates Issued and Fees'),
                { title: 'B. Residents and Records', columns: [C('item', 'Item'), C('count', 'Count', 'int')], rows: records, totals: null },
                programSection('C. Assistance Received'),
                { title: 'D. Disasters and Incidents', columns: [C('item', 'Item'), C('count', 'Count', 'int')], rows: disasters, totals: null },
            ],
        };
    }
    if (key === 'brgy_collections') {
        // Oldest first, so the receipt numbers run in order.
        // The official receipts on the Payments page for the certificates released in the period.
        const byRef = new Map(docsServed.map((c) => [c.ref, c]));
        const rows = dokyuPayments().filter((x) => byRef.has(x.request_ref) && x.status === 'Approved' && x.receipt_no)
            .sort((x, y) => String(x.receipt_issued_at).localeCompare(String(y.receipt_issued_at)))
            .map((x) => ({ or_no: x.receipt_no, date: x.receipt_issued_at ? ymd(new Date(x.receipt_issued_at)) : x.date, payor: nameOf(byRef.get(x.request_ref)), nature: x.item, amount: x.amount }));
        const logbook = out.documents.fees_from_office_records;
        return {
            ...base,
            signatories: [signatories[0], { role: 'Certified correct', name: off.treasurer, position: 'Barangay Treasurer' }, signatories[1]],
            summary: [`${num(rows.length)} official receipts issued in ${p.label} for ${peso(sumBy(rows, 'amount'))}${logbook ? `, and ${peso(logbook)} written in the barangay logbook before the platform` : ''}.`],
            sections: [
                { title: 'A. Official Receipts Issued', columns: [C('or_no', 'O.R. No.'), C('date', 'Date', 'date'), C('payor', 'Payor'), C('nature', 'Nature of Collection'), C('amount', 'Amount', 'money')], rows, totals: { or_no: '', date: 'Total', amount: sumBy(rows, 'amount') } },
                { title: 'B. Fees in the Barangay Logbook', columns: [C('item', 'Item'), C('amount', 'Amount', 'money')], rows: logbook ? [{ item: 'Certificates and clearances (logbook)', amount: logbook }] : [], totals: logbook ? { item: 'Total', amount: logbook } : null },
            ],
        };
    }
    if (key === 'brgy_population') {
        const bands = [['Under 1', 0, 0], ['1-4', 1, 4], ['5-14', 5, 14], ['15-24', 15, 24], ['25-59', 25, 59], ['60 and over', 60, 200]];
        const registered = residentsIn([b]);
        const rows = bands.map(([group, lo, hi]) => {
            const inBand = registered.filter((x) => x.age !== null && x.age !== undefined && Number(x.age) >= lo && Number(x.age) <= hi);
            const female = inBand.filter((x) => String(x.sex || '').toLowerCase() === 'female').length;
            const male = inBand.filter((x) => String(x.sex || '').toLowerCase() === 'male').length;
            return { group, female, male, total: inBand.length };
        });
        const census = censusOf(b);
        return {
            ...base,
            summary: [
                `Barangay ${b} has ${num(people.residents)} registered residents: ${num(demo.female)} female and ${num(demo.male)} male, in ${num(people.households)} households and ${num(people.families)} families.`,
                ...(census ? [`Population by the ${censusLabel(b)}: ${num(census)}. The registry counts the residents profiled on the platform so far.`] : []),
            ],
            sections: [
                { title: 'A. Residents by Age Group and Sex', columns: [C('group', 'Age Group'), C('female', 'Female', 'int'), C('male', 'Male', 'int'), C('total', 'Total', 'int')], rows, totals: { group: 'Total', female: sumBy(rows, 'female'), male: sumBy(rows, 'male'), total: sumBy(rows, 'total') }, chart: { type: 'bars', label: 'group', series: [{ key: 'female', label: 'Female' }, { key: 'male', label: 'Male' }] } },
                { title: 'B. Sectors', columns: [C('sector', 'Sector'), C('count', 'Residents', 'int')], rows: Object.entries(SECTOR_LABELS).map(([k, label]) => ({ sector: label, count: demo.sectors[k] })), totals: null, chart: { type: 'bars', label: 'sector', series: [{ key: 'count', label: 'Residents' }] } },
                { title: 'C. Households and Families', columns: [C('item', 'Item'), C('count', 'Count', 'int')], rows: [...(census ? [{ item: `Population (${censusLabel(b)})`, count: census }] : []), { item: 'Registered residents', count: people.residents }, { item: 'Households', count: people.households }, { item: 'Families', count: people.families }, { item: 'Households profiled', count: Math.round((people.households * (people.households_profiled_pct || 0)) / 100) }], totals: null },
            ],
        };
    }
    if (key === 'brgy_assistance') {
        return {
            ...base,
            summary: [`${num(aidServed.length)} residents of Barangay ${b} received assistance in ${p.label}, worth ${peso(sumBy(aidServed, 'amount'))}, from ${num(new Set(programRows.map((r) => r.office)).size)} municipal offices.`],
            sections: [programSection('Assistance Received by Program')],
        };
    }
    return fail(404, 'Report not found.');
}

function reportSheet(key, a, query) {
    const def = PRINTABLE_BY_KEY[key];
    const p = periodOf(query);
    if (p.fromAgo - p.toAgo > 731) fail(422, 'A printed report covers at most two years. Choose a shorter period.', { from: ['The period is longer than two years.'] });
    const built = def.kind === 'department' ? deptSheet(key, a, query) : brgySheet(key, a, query);
    const rowCount = built.sections.reduce((n, s) => n + (s.display === 'tiles' ? 0 : (s.rows || []).length), 0);
    return {
        key,
        kind: def.kind,
        title: built.title || def.title,
        subject: built.subject,
        period: periodOut(built.p),
        as_of: built.as_of || null,
        filters: built.filters || null,
        summary: built.summary || [],
        sections: built.sections.map((s) => ({ chart: null, note: null, ...s })),
        signatories: built.signatories,
        row_count: rowCount,
        can_print: true,
        can_export: !(DEPT_ROLES.has(a.roleKey) && a.roleKey === 'department_staff' && key === 'dept_masterlist'),
        generated_at: new Date().toISOString(),
        generated_by: a.name,
    };
}

function analyticsOut(key, a, query) {
    const def = ANALYTICS_BY_KEY[key];
    if (!analyticsFor(a).some(([k]) => k === key)) fail(403, 'Your role may not open this report.');
    const result = analyticsReport(key, a, query);
    return {
        key,
        title: def.title,
        scope: { geographic: brgyOf(a) || 'Municipal', department: DEPT_ROLES.has(a.roleKey) ? a.dept : null },
        filters: Object.fromEntries(['from', 'to', 'barangay'].filter((k) => query[k]).map((k) => [k, query[k]])),
        rows: result.rows,
        totals: result.totals,
        row_count: result.rows.length,
        generated_at: new Date().toISOString(),
    };
}

on('get', '/admin/reports', () => {
    const a = me();
    const data = analyticsFor(a).map(([key, title, submodule]) => ({ key, title, submodule, can_export: a.roleKey !== 'department_staff' || key !== 'assistance_programs', can_print: true }));
    return { data, meta: { scope: brgyOf(a) || 'Municipal', printable: printableCatalog(a), total: data.length } };
});

on('get', '/admin/reports/runs', ({ query }) => page([...runs()].sort((x, y) => String(y.generated).localeCompare(String(x.generated))), { per_page: query.per_page, page: query.page }));

on('get', '/admin/reports/:key', withRegistry(({ params, query }) => {
    const a = me();
    if (ANALYTICS_BY_KEY[params.key]) return one(analyticsOut(params.key, a, query));
    if (PRINTABLE_BY_KEY[params.key]) return one(reportSheet(params.key, a, query));
    return fail(404, 'Report not found.');
}));

on('post', '/admin/reports/:key/print', withRegistry(({ params, body }) => {
    const a = me();
    const def = PRINTABLE_BY_KEY[params.key];
    if (!def) fail(404, 'Report not found.');
    const sheet = reportSheet(params.key, a, body || {});
    const run = recordRun(a, params.key, sheet.title, 'Print', sheet.row_count);
    return one({ ok: true, run_id: run.id, key: params.key, row_count: sheet.row_count });
}));

on('post', '/admin/reports/:key/export', withRegistry(({ params, body }) => {
    const a = me();
    const q = body || {};
    const format = ['PDF', 'CSV', 'XLSX'].includes(String(q.format || '').toUpperCase()) ? String(q.format).toUpperCase() : 'PDF';
    if (ANALYTICS_BY_KEY[params.key]) {
        const res = analyticsOut(params.key, a, q);
        const run = recordRun(a, params.key, res.title, format, res.row_count);
        return one({ ...res, run_id: run.id, format, status: 'Completed', summary: exportSummary(params.key, res.title, res) });
    }
    if (PRINTABLE_BY_KEY[params.key]) {
        const sheet = reportSheet(params.key, a, q);
        if (!sheet.can_export) fail(403, 'Your role may view this report but not save a copy.');
        const run = recordRun(a, params.key, sheet.title, format, sheet.row_count);
        return one({ ...sheet, run_id: run.id, format, status: 'Completed' });
    }
    return fail(404, 'Report not found.');
}));

/* ======================================================== notifications */

function seedNotifications() {
    const r = rng(3030);
    const all = cases();
    const openOf = (type) => all.filter((c) => c.type === type && isOpen(c) && !c.brgyDoc);
    const dokyu = openOf('dokyu').slice(-30);
    const tulong = openOf('tulong').slice(-30);
    // Each notice names a record in the state the notice says (else any open one).
    const inStatus = (list, status) => { const hit = list.filter((c) => c.status === status); return hit.length ? hit : list; };
    const pendingPay = dokyuPayments().filter((x) => x.status === 'Pending Review');
    const reported = incidents().filter((x) => x.status === 'Submitted');
    const posts = dashboardCommunications().posts.filter((x) => x.status === 'Pending Review');
    const minutes = [4, 18, 35, 52, 70, 95, 140, 200, 260, 330, 480, 600, 900, 1300, 1500, 1700, 2100, 2600, 3000, 3500, 4300, 5000, 6200, 7400, 8600, 10000, 11500, 13000, 15800, 18000, 21600, 26000, 30000, 36000, 41000, 47000];
    const lastWeekEnd = dayDate(TODAY.getDay() + 1);
    const lastWeekStart = dayDate(TODAY.getDay() + 7);
    const weekLabel = `${lastWeekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}–${lastWeekEnd.toLocaleDateString('en-US', { day: 'numeric' })}`;
    const make = [
        () => { const c = pick(r, inStatus(dokyu, 'Submitted')); return ['dokyu', `New Dokyu request: ${c.service}`, `Bagong Dokyu request: ${c.service}`, `${nameOf(c)} of Brgy. ${c.brgy} filed ${c.ref} online.`, `Nag-file si ${nameOf(c)} ng Brgy. ${c.brgy} ng ${c.ref} online.`, { ref: c.ref, pill: 'Submitted' }]; },
        () => { const c = pick(r, inStatus(tulong, 'Submitted')); return ['tulong', `New Tulong case: ${c.service}`, `Bagong Tulong na kaso: ${c.service}`, `${c.ref} from Brgy. ${c.brgy} is waiting for initial screening.`, `Naghihintay ng initial screening ang ${c.ref} mula Brgy. ${c.brgy}.`, { ref: c.ref, pill: 'Submitted' }]; },
        () => { const c = pick(r, inStatus(tulong, 'For Approval')); return ['tulong', 'Case ready for your approval', 'Kaso na handa nang aprubahan', `${c.ref} (${c.service}) was assessed and waits for your approval.`, `Na-assess na ang ${c.ref} (${c.service}) at naghihintay ng pag-apruba.`, { ref: c.ref, pill: 'For Approval' }]; },
        () => { const c = pick(r, inStatus(dokyu, 'Resubmitted')); return ['dokyu', 'Requirement resubmitted', 'Muling isinumite ang requirement', `${nameOf(c)} uploaded the missing requirement for ${c.ref}.`, `In-upload ni ${nameOf(c)} ang kulang na requirement para sa ${c.ref}.`, { ref: c.ref, pill: 'Resubmitted' }]; },
        () => { const x = pendingPay.length ? pick(r, pendingPay) : null; if (!x) { const c = pick(r, dokyu); return ['dokyu', 'Requirement resubmitted', 'Muling isinumite ang requirement', `${nameOf(c)} uploaded the missing requirement for ${c.ref}.`, `In-upload ni ${nameOf(c)} ang kulang na requirement para sa ${c.ref}.`, { ref: c.ref, pill: 'Resubmitted' }]; } const via = x.method === 'PayMaya' ? 'Maya' : 'GCash'; return ['dokyu', 'Online payment to verify', 'Online na bayad na susuriin', `A ${via} payment of ${peso(x.amount)} was sent for ${x.request_ref}.`, `May ${via} na bayad na ${peso(x.amount)} para sa ${x.request_ref}.`, { ref: x.request_ref, link: '/admin/payments', pill: 'Payment' }]; },
        () => { const t = `T-${THIS_YEAR}-0${int(r, 120, 199)}`; return ['messages', `Reply from a resident on ${t}`, `Sagot ng residente sa ${t}`, '"Salamat po. Pwede ko na po bang kunin bukas ng umaga?"', '"Salamat po. Pwede ko na po bang kunin bukas ng umaga?"', { ref: t, link: `/admin/settings/feedback?ticket=${t}` }]; },
        () => { const b = pickBrgy(r); return ['account', 'Resident account waiting for verification', 'Account ng residente na naghihintay ng beripikasyon', `${fullName(r)} of Brgy. ${b} registered and uploaded a valid ID.`, `Nagparehistro at nag-upload ng valid ID si ${fullName(r)} ng Brgy. ${b}.`, { link: '/admin/constituents?tab=citizen-verification', pill: 'For Review' }]; },
        () => { const x = pick(r, reported.length ? reported : incidents()); return ['sakuna', `Incident report: ${x.type} in Brgy. ${x.barangay}`, `Ulat ng insidente: ${x.type} sa Brgy. ${x.barangay}`, `${x.ref} was reported and waits for validation.`, `Naiulat ang ${x.ref} at naghihintay ng validation.`, { ref: x.ref, link: '/admin/sakuna/incidents' }]; },
        () => ['community', 'Balita post waiting for your review', 'Balita na naghihintay ng iyong review', (posts.length ? `"${pick(r, posts).title}" was sent for review.` : 'A post was sent for review.'), 'May ipinadalang Balita para sa review.', { link: '/admin/communications?tab=balita&status=Pending%20Review', pill: 'Pending Review' }],
        () => ['events', 'Appointment booked for tomorrow', 'May appointment bukas', `${fullName(r)} booked 9:00 AM at the MCRO for a birth registration consultation.`, `Nag-book si ${fullName(r)} ng 9:00 AM sa MCRO.`, { link: '/admin/appointments', pill: 'Confirmed' }],
    ];
    const rows = [];
    minutes.forEach((m, i) => {
        const [category, en, fil, bodyEn, bodyFil, extra] = make[(i * 7 + 3) % make.length]();
        rows.push({ id: 5000 + minutes.length - i, category, title: { en, fil }, body: { en: bodyEn, fil: bodyFil }, pill: extra.pill || null, ref: extra.ref || null, link: extra.link || null, pinned: false, unread: m < 900 ? r() < 0.8 : r() < 0.06, popup: false, time: minutesAgo(m) });
    });
    rows.push({ id: 4990, category: 'summary', title: { en: `Weekly summary, ${weekLabel}`, fil: `Lingguhang buod, ${weekLabel}` }, body: { en: 'Requests filed, released and still open last week, with the assistance released.', fil: 'Mga request na na-file, na-release at bukas pa noong nakaraang linggo.' }, pill: null, ref: null, link: '/admin/reports', pinned: false, unread: true, popup: false, time: minutesAgo(60 * 24 * TODAY.getDay() + 60 * 7) });
    rows.push({ id: 4989, category: 'summary', title: { en: 'Overdue requests: past the days allowed', fil: 'Mga request na lampas na sa takdang araw' }, body: { en: 'Some Dokyu and Tulong requests are past their processing days. Open the office dashboard to see them.', fil: 'May mga Dokyu at Tulong request na lampas na sa takdang araw.' }, pill: null, ref: null, link: '/admin/dashboard?view=department', pinned: false, unread: false, popup: false, time: minutesAgo(60 * 9 + 5) });
    const alert = liveAlerts()[0];
    if (alert) rows.push({ id: 4988, category: 'sakuna', title: { en: `Public alert published: ${alert.title.en}`, fil: `Nailabas ang alerto: ${alert.title.fil}` }, body: { en: `The MDRRMO published a ${String(alert.level).toLowerCase()} for ${alert.type.toLowerCase()}.`, fil: `Naglabas ang MDRRMO ng ${String(alert.level).toLowerCase()} para sa ${alert.type.toLowerCase()}.` }, pill: alert.level, ref: alert.ref, link: '/admin/sakuna/alerts', pinned: false, unread: false, popup: false, time: alert.published_at });
    return rows.sort((x, y) => String(y.time).localeCompare(String(x.time)));
}

const notifications = () => collection('admin_notifications', seedNotifications);

on('get', '/admin/notifications', ({ query }) => {
    const all = [...notifications()].sort((x, y) => String(y.time).localeCompare(String(x.time)));
    const unreadOnly = ['1', 'true', 1, true].includes(query.unread);
    const words = String(query.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const since = query.since ? new Date(query.since).getTime() : null;
    const until = query.until ? new Date(query.until).getTime() : null;
    const list = all.filter((n) => {
        if (unreadOnly && !n.unread) return false;
        if (query.category && n.category !== query.category) return false;
        const at = new Date(n.time).getTime();
        if (since !== null && !(at >= since)) return false;
        if (until !== null && !(at < until)) return false;
        if (words.length) {
            const text = [n.title.en, n.title.fil, n.body.en, n.body.fil, n.ref].filter(Boolean).join(' ').toLowerCase();
            if (!words.every((w) => text.includes(w))) return false;
        }
        return true;
    });
    const perPage = Math.max(1, Math.min(100, Number(query.per_page) || 25));
    const lastPage = Math.max(1, Math.ceil(list.length / perPage));
    const current = Math.min(lastPage, Math.max(1, Number(query.page) || 1));
    const data = list.slice((current - 1) * perPage, current * perPage);
    const kinds = {};
    all.forEach((n) => {
        const k = kinds[n.category] || (kinds[n.category] = { key: n.category, total: 0, unread: 0 });
        k.total += 1;
        if (n.unread) k.unread += 1;
    });
    return {
        data,
        meta: {
            current_page: current, last_page: lastPage, per_page: perPage, total: list.length, total_all: all.length,
            from: data.length ? (current - 1) * perPage + 1 : null, to: (current - 1) * perPage + data.length,
            unread: all.filter((n) => n.unread).length,
            categories: Object.values(kinds).sort((x, y) => y.total - x.total),
            filtered: true,
        },
        links: { first: null, last: null, prev: null, next: null },
    };
});

on('post', '/admin/notifications/read-all', () => {
    let updated = 0;
    notifications().forEach((n) => {
        if (n.unread) { n.unread = false; updated += 1; }
    });
    persist('admin_notifications');
    return { data: { updated }, message: 'All notifications marked as read.' };
});

on('post', '/admin/notifications/:id/read', ({ params }) => {
    const row = notifications().find((n) => String(n.id) === String(params.id));
    if (!row) fail(404, 'Notification not found.');
    row.unread = false;
    persist('admin_notifications');
    return one(row);
});

/* ======================================================= internal forms */

const IF_OFFICES = fixtures.pilar_internal_forms?.offices || {};
// The offices' names as the LGU writes them (config/pilar.php offices).
const LGU_OFFICES = fixtures.pilar?.offices || [];
const IF_SHORT = { hr: 'HRMO', gso: 'GSO', mswd: 'MSWDO', agriculture: 'MAO' };
const IF_MATCH = { hr: /Human Resource/, gso: /General Services/, mswd: /Social Welfare/, agriculture: /Agricultur/ };
const ifShort = (key, off) => IF_SHORT[key] || off.shortLabel || off.label;
const ifLabel = (key, off) => (IF_MATCH[key] && LGU_OFFICES.find((name) => IF_MATCH[key].test(name))) || off.label;
const SUBMITTERS_OFFICE = "Head of the filer's office";

function chainOf(form, officeShort) {
    return (form.process || []).slice(1).map((s, i) => {
        const o = typeof s === 'string' ? { label: s } : s || {};
        const bySubmitter = o.office === 'submitter';
        return { step: i + 1, label: o.label || `Step ${i + 1}`, office: bySubmitter ? SUBMITTERS_OFFICE : o.office || officeShort, by: bySubmitter ? 'submitter' : 'office', part: o.part || null, signatory: o.signatory || null, fields: o.fields || [] };
    });
}

const FORM_DEFS = Object.entries(IF_OFFICES).flatMap(([officeKey, off]) => (off.forms || []).map((f) => ({
    key: f.key,
    office_key: officeKey,
    office: ifShort(officeKey, off),
    office_label: ifLabel(officeKey, off),
    form: f.name,
    print_template: f.formNo || null,
    paper: { title: f.title || f.name, formNo: f.formNo || null, ...(f.paper || {}) },
    sensitive: /personal_data|intake|medical|faced/.test(f.key),
    fields: f.fields || [],
    requirements: f.requirements || [],
    days: f.days || null,
    approval_chain: chainOf(f, ifShort(officeKey, off)),
})));
const FORM_BY_KEY = Object.fromEntries(FORM_DEFS.map((f) => [f.key, f]));

const PURPOSES = ['Attend the provincial coordination meeting at the Sorsogon Provincial Capitol', 'Deliver relief goods to the coastal barangays', 'Field validation of assistance applicants', 'Submit reports to the DSWD field office', 'Inspection of the municipal water system', 'Barangay visit for the livestock census'];
const ITEMS = ['Laptop computer', 'LCD projector', 'Monoblock chairs (20 pcs.)', 'Sound system with two speakers', 'Tent, 10 x 10 ft', 'Portable generator set'];

/** A plausible answer to one field of a form. */
function sampleValue(f, r, ctx) {
    const key = String(f.key || '').toLowerCase();
    const label = String(f.label || '').toLowerCase();
    const has = (...words) => words.some((w) => key.includes(w) || label.includes(w));
    switch (f.type) {
        case 'select':
            return (f.options || []).length ? pick(r, f.options) : '';
        case 'checkbox-group':
            return (f.options || []).length ? [pick(r, f.options)] : [];
        case 'checkbox':
            return r() < 0.6;
        case 'number':
            return has('amount', 'salary', 'cost') ? int(r, 5, 40) * 500 : has('liter', 'fuel') ? int(r, 10, 40) : int(r, 1, 15);
        case 'date':
            return ymd(dayDate(Math.max(0, ctx.ago - int(r, -5, 3))));
        case 'time':
            return pick(r, ['07:30', '08:00', '08:30', '09:00', '13:00', '13:30', '16:30', '17:00']);
        case 'table': {
            const n = int(r, 1, 3);
            return Array.from({ length: n }, () => Object.fromEntries((f.columns || []).map((c) => [c.key, sampleValue({ ...c, type: c.type || 'text' }, r, ctx)])));
        }
        default:
            break;
    }
    if (has('first')) return ctx.first;
    if (has('middle')) return ctx.middle;
    if (has('last', 'surname')) return ctx.last;
    if (has('passenger')) return [fullName(r), fullName(r)].join('\n');
    if (has('driver')) return fullName(r, 'male');
    if (has('name')) return ctx.name;
    if (has('office', 'department', 'division')) return ctx.dept;
    if (has('position', 'designation')) return pick(r, ['Administrative Aide IV', 'Administrative Assistant II', 'Social Welfare Assistant', 'Agricultural Technologist', 'Utility Worker I']);
    if (has('salary')) return '₱' + num(int(r, 14, 32) * 1000);
    if (has('plate', 'vehicle')) return pick(r, ['SJH 482', 'SAA 1934', 'Ambulance SKN 207', 'L300 SGP 615']);
    if (has('address')) return `Purok ${int(r, 1, 7)}, Brgy. ${pickBrgy(r)}, Pilar, Sorsogon`;
    if (has('barangay')) return pickBrgy(r);
    if (has('place', 'destination', 'venue')) return `Brgy. ${pickBrgy(r)}, Pilar`;
    if (has('purpose', 'reason', 'activit')) return pick(r, PURPOSES);
    if (has('item', 'property', 'article', 'equipment')) return pick(r, ITEMS);
    if (has('contact', 'mobile', 'phone', 'cellphone')) return `09${int(r, 15, 99)}${pad(int(r, 0, 9999999), 7)}`;
    if (has('remarks', 'note')) return '';
    if (f.type === 'textarea') return pick(r, PURPOSES);
    return '';
}

function sampleData(def, r, ctx) {
    const out = {};
    (def.fields || []).forEach((f, i) => {
        // A long form (the Personal Data Sheet) is filled in part, as most are.
        if (def.fields.length > 30 && i > 18 && !f.required && r() < 0.65) return;
        const v = sampleValue(f, r, ctx);
        if (v !== '' && !(Array.isArray(v) && !v.length)) out[f.key] = v;
    });
    return out;
}

function stepData(step, r, ctx) {
    const out = {};
    (step.fields || []).forEach((f) => {
        const v = sampleValue(f, r, ctx);
        if (v !== '' && !(Array.isArray(v) && !v.length)) out[f.key] = v;
    });
    return Object.keys(out).length ? out : null;
}

function approverFor(step, row) {
    if (step.by === 'submitter') return /Municipal Mayor/.test(row.submitter_dept || '') ? MAYOR : fullName(rng(hash('head' + row.submitter_dept)));
    if (/Vice Mayor|Sangguniang/i.test(step.office || '')) return VICE_MAYOR;
    if (/Municipal Mayor|Mayor's Office|Mayor’s Office/i.test(step.office || '')) return MAYOR;
    const own = ACCOUNTS.find((x) => x.roleKey === 'department_head' && x.dept && (step.office || '').length > 2 && x.dept.toLowerCase().includes(String(step.office).toLowerCase()));
    return own?.name || fullName(rng(hash('approver' + step.office + step.label)));
}

function approvalsUpTo(def, row, upTo, r, ago) {
    const out = [];
    def.approval_chain.filter((s) => s.step < upTo).forEach((s) => {
        out.push({ step: s.step, decision: 'approve', remarks: null, data: stepData(s, r, { ...row.ctx, ago }), by: approverFor(s, row), decided_at: atTime(Math.max(0, ago - s.step), r) });
    });
    return out;
}

function seedSubmissions() {
    const r = rng(6060);
    const rows = [];
    const staff = ACCOUNTS.filter((x) => !x.id.startsWith('BS-')).map((x) => ({ name: x.name, dept: x.dept }));
    const statusOf = { Approved: 'Completed', Completed: 'Completed', Released: 'Completed', 'Pending Review': 'Under Review', 'Under Review': 'Under Review', Rejected: 'Rejected', Submitted: 'Submitted' };
    const build = (def, ref, who, ago, status, step) => {
        const [first, ...rest] = who.name.split(' ');
        const ctx = { name: who.name, first, middle: rest.length > 1 ? rest[0] : '', last: rest[rest.length - 1] || '', dept: who.dept, ago };
        const row = {
            ref, form_key: def.key, office_key: def.office_key, office: def.office, form: def.form, submitted_by: who.name, submitter_dept: who.dept,
            submitted: atTime(ago, r), status, current_step: 1, barangay: null, data: sampleData(def, r, ctx), approvals: [], ctx,
        };
        const n = def.approval_chain.length;
        if (!n) row.status = 'Completed';
        if (row.status === 'Completed') {
            row.current_step = n;
            row.approvals = approvalsUpTo(def, row, n + 1, r, ago);
        } else if (row.status === 'Rejected') {
            const at = Math.min(n, Math.max(1, step));
            row.current_step = at;
            row.approvals = approvalsUpTo(def, row, at, r, ago);
            row.approvals.push({ step: at, decision: 'reject', remarks: pick(r, ['Not enough leave credits for the dates asked.', 'Please attach the signed travel order.', 'The item is already on loan to another office.']), data: null, by: approverFor(def.approval_chain[at - 1], row), decided_at: atTime(Math.max(0, ago - 1), r) });
        } else {
            const at = Math.min(n, Math.max(1, step));
            row.current_step = at;
            row.status = at > 1 ? 'Under Review' : 'Submitted';
            row.approvals = approvalsUpTo(def, row, at, r, ago);
        }
        delete row.ctx;
        return row;
    };
    (fixtures.pilar_internal_forms?.submissions || []).forEach((s) => {
        const def = FORM_DEFS.find((f) => f.form === s.form && f.office_key === s.officeKey) || FORM_DEFS.find((f) => f.form === s.form);
        if (!def) return;
        const when = new Date(s.submitted);
        const ago = Number.isNaN(when.getTime()) ? int(r, 100, 150) : Math.max(0, Math.round((TODAY.getTime() - when.setHours(0, 0, 0, 0)) / DAY));
        const who = staff.find((x) => x.name === s.submittedBy) || { name: s.submittedBy || fullName(r), dept: 'Office of the Municipal Mayor' };
        rows.push(build(def, s.ref, who, ago, statusOf[s.status] || 'Submitted', 2));
    });
    if (FORM_DEFS.length) {
        const common = ['hr_application_for_leave', 'hr_pass_slip', 'hr_locator_slip', 'gso_trip_ticket', 'gso_fuel_pass', 'gso_borrowers_slip', 'mswd_general_intake_sheet', 'agri_dog_vaccination_report', 'agri_accomplishment_report', 'mswd_faced_assistance_record'];
        const plan = Array.from({ length: 28 }, () => int(r, 0, 135)).sort((x, y) => y - x);
        plan.forEach((ago, i) => {
            const def = (r() < 0.75 ? FORM_BY_KEY[pick(r, common)] : null) || pick(r, FORM_DEFS);
            const who = def.office_key === 'mswd' ? pick(r, staff.filter((x) => /Social Welfare/.test(x.dept)).concat([{ name: fullName(r), dept: 'Municipal Social Welfare & Development Office' }])) : def.office_key === 'agriculture' ? { name: fullName(r), dept: 'Municipal Agriculture Office' } : pick(r, staff);
            const n = def.approval_chain.length;
            const x = r();
            const status = ago > 14 ? (x < 0.85 ? 'Completed' : x < 0.93 ? 'Rejected' : 'Under Review') : x < 0.45 ? 'Submitted' : x < 0.85 ? 'Under Review' : 'Completed';
            rows.push(build(def, `IF-${dayDate(ago).getFullYear()}-${pad(1100 + i, 4)}`, who, ago, status, int(r, 1, Math.max(1, n))));
        });
    }
    return rows.sort((x, y) => String(y.submitted).localeCompare(String(x.submitted)));
}

const submissions = () => collection('internal_form_submissions', seedSubmissions);

function mayDecideForm(a, step) {
    if (!step) return false;
    if (ADMIN.has(a.roleKey)) return true;
    if (a.roleKey === 'department_head') return true;
    return false;
}

function submissionOut(row, a = me()) {
    const def = FORM_BY_KEY[row.form_key];
    const chain = def ? def.approval_chain : [];
    const open = !['Completed', 'Rejected'].includes(row.status);
    const step = open ? chain.find((c) => c.step === row.current_step) || null : null;
    return {
        ref: row.ref,
        form_key: row.form_key,
        office_key: row.office_key,
        office: row.office,
        form: row.form,
        submitted_by: row.submitted_by,
        submitted: row.submitted,
        status: row.status,
        current_step: open ? row.current_step : null,
        barangay: row.barangay ?? null,
        step: step ? { number: step.step, label: step.label, office: step.office } : null,
        can_decide: open && mayDecideForm(a, step),
    };
}

function submissionDetail(row) {
    const def = FORM_BY_KEY[row.form_key];
    const chain = def ? def.approval_chain : [];
    return {
        ...submissionOut(row),
        data: row.data || {},
        restricted: false,
        chain: chain.map((c) => ({ ...c, decided: (row.approvals || []).some((x) => x.step === c.step) })),
        approvals: row.approvals || [],
        fields: def ? def.fields : [],
        paper: def ? def.paper : null,
        submitted_by_office: row.submitter_dept || null,
    };
}

on('get', '/admin/internal-forms', () => ({
    data: FORM_DEFS.map(({ office_label, ...d }) => d),
    meta: { total: FORM_DEFS.length },
}));

on('get', '/admin/internal-forms/submissions', ({ query }) => {
    const a = me();
    return page(submissions().map((row) => submissionOut(row, a)), query);
});

on('get', '/admin/internal-forms/submissions/:ref', ({ params }) => {
    const row = submissions().find((x) => x.ref === params.ref);
    if (!row) fail(404, 'Form not found.');
    return one(submissionDetail(row));
});

on('post', '/admin/internal-forms/submissions/:ref/decide', ({ params, body }) => {
    const a = me();
    const list = submissions();
    const row = list.find((x) => x.ref === params.ref);
    if (!row) fail(404, 'Form not found.');
    const decision = String(body.decision || '');
    if (!['approve', 'reject'].includes(decision)) fail(422, 'Choose Approve or Reject.', { decision: ['Approve or reject.'] });
    if (decision === 'reject' && !String(body.remarks || '').trim()) fail(422, 'Say why the form is rejected.', { remarks: ['Required when rejecting.'] });
    const out = submissionOut(row, a);
    if (!out.step) fail(409, 'This form has already been decided.');
    if (!out.can_decide) fail(403, 'It is not your turn to decide this form.');
    const def = FORM_BY_KEY[row.form_key];
    const missing = decision === 'approve' ? (def.approval_chain[row.current_step - 1]?.fields || []).filter((f) => f.required && f.type !== 'table' && (body.data?.[f.key] === undefined || body.data?.[f.key] === '')) : [];
    if (missing.length) fail(422, 'Fill in this step\'s part of the form.', Object.fromEntries(missing.map((f) => [`data.${f.key}`, ['Required.']])));
    row.approvals = row.approvals || [];
    row.approvals.push({ step: row.current_step, decision, remarks: String(body.remarks || '').trim() || null, data: body.data || null, by: a.name, decided_at: new Date().toISOString() });
    if (decision === 'reject') row.status = 'Rejected';
    else if (row.current_step < def.approval_chain.length) {
        row.current_step += 1;
        row.status = 'Under Review';
    } else row.status = 'Completed';
    persist('internal_form_submissions');
    return one(submissionOut(row, a));
});

on('post', '/admin/internal-forms/:key/submit', ({ params, body }) => {
    const a = me();
    const def = FORM_BY_KEY[params.key];
    if (!def) fail(404, 'Form not found.');
    const data = body && typeof body.data === 'object' && body.data ? body.data : {};
    const empty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
    const missing = def.fields.filter((f) => f.required && !['table', 'checkbox'].includes(f.type) && empty(data[f.key]));
    if (missing.length) fail(422, 'Fill in the required fields: ' + missing.slice(0, 3).map((f) => f.label).join('; ') + (missing.length > 3 ? '…' : '') + '.', Object.fromEntries(missing.map((f) => [`data.${f.key}`, ['Required.']])));
    const list = submissions();
    const year = THIS_YEAR;
    const seq = list.filter((x) => String(x.ref).startsWith(`IF-${year}-`)).reduce((m, x) => Math.max(m, Number(String(x.ref).split('-')[2]) || 0), 1000) + 1;
    const row = {
        ref: `IF-${year}-${pad(seq, 4)}`, form_key: def.key, office_key: def.office_key, office: def.office, form: def.form,
        submitted_by: a.name, submitter_dept: a.dept, submitted: new Date().toISOString(),
        status: def.approval_chain.length ? 'Submitted' : 'Completed', current_step: 1, barangay: brgyOf(a), data, approvals: [],
    };
    list.unshift(row);
    persist('internal_form_submissions');
    return one(submissionOut(row, a));
});
