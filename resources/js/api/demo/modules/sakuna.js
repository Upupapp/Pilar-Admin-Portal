// Sakuna (disaster risk reduction and response) in the demo backend: every
// /admin/sakuna/* endpoint the module's tabs call, and the public
// /sakuna/centers, /hotlines and /alerts the resident pages read.
//
// The story: Typhoon Ambo (fictional) made landfall over Pilar about 30 hours
// ago. Its incidents are still being worked: storm surge on the bay front
// (Dao, Binanuahan, San Antonio (Sapa)), the Putiao River over its banks and
// landslides on the Mabanate and San Jose roads. Seven evacuation centres
// (public schools and barangay halls) are open with about seventy families
// inside, relief is going out and the damage reports are coming in. The
// history holds a few recent, fictional incidents and the real past events
// in config/pilar.php hazard_history (Typhoon Tisoy 2019, the Lungib fire
// 2023, STS Kristine 2024, the January 2025 shear-line rains, the Banuyo
// fire 2025). Map points sit at each barangay's PSGC centre plus a small
// jitter. Hotlines are only published numbers. Every person is fictional.
// Data is seeded once with fixed seeds and kept in this browser (core.js);
// every write updates its collection and persists it.
import {
    on, collection, persist, page, fail, rng, pick, int, daysAgo, dateOnly, person,
    BARANGAYS, fixtures, FIRST_NAMES_F, FIRST_NAMES_M, SURNAMES,
} from '../core';

/* ---------- basics ---------- */

const SEED = 41729;
const EVENT = 'Typhoon Ambo';
const OP1 = 'Typhoon Ambo Relief Operation 1';
const OP2 = 'Typhoon Ambo Relief Operation 2';
const OP_PAST = 'Banuyo Flash Flood Relief';
const YEAR = new Date().getFullYear();
const TOWN = 'Pilar';
const PROVINCE = 'Sorsogon';

const pad = (n, w = 2) => String(n).padStart(w, '0');
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const addMinutes = (iso, m) => new Date(new Date(iso).getTime() + m * 60000).toISOString();
const nowIso = () => new Date().toISOString();
const ms = (iso) => (iso ? new Date(iso).getTime() : 0);
const blank = (v) => v === undefined || v === null || String(v).trim() === '';
const orNull = (v) => (blank(v) ? null : v);
const numOrNull = (v) => (blank(v) ? null : Number(v));
const norm = (v) => String(v ?? '').trim().toLowerCase();
const total = (list, fn) => list.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
const newestFirst = (key) => (a, b) => ms(b[key]) - ms(a[key]);
const lastNo = (ref) => Number(String(ref).split('-').pop()) || 0;
const yearRef = (rows, prefix, width = 4) => `${prefix}-${YEAR}-${pad(rows.reduce((m, r) => Math.max(m, lastNo(r.ref)), 0) + 1, width)}`;
const plainRef = (rows, prefix, width = 3) => `${prefix}-${pad(rows.reduce((m, r) => Math.max(m, lastNo(r.ref)), 0) + 1, width)}`;
const countBy = (list, fn) => list.reduce((o, x) => { const k = fn(x); o[k] = (o[k] || 0) + 1; return o; }, {});
const sortedDesc = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));

function localDay(value) {
    const d = new Date(value);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function localStamp(value) {
    const d = new Date(value);
    return `${localDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** An error with the server's code, as errors.js reads it (err.code). */
function refuse(status, code, message, errors) {
    const error = new Error(message);
    error.demoResponse = { status, data: { message, code, ...(errors ? { errors } : {}) } };
    throw error;
}
function need(body, fields) {
    const errors = {};
    fields.forEach((f) => { if (blank(body[f])) errors[f] = ['Required.']; });
    if (Object.keys(errors).length) fail(422, 'Check the highlighted fields.', errors);
}
/** page() with the keys this module filters itself taken out of the generic filter. */
function listOf(rows, query, omit = []) {
    const q = { ...query };
    omit.forEach((k) => delete q[k]);
    return page(rows, q);
}

/* ---------- who is signed in ---------- */

const ACCOUNTS = fixtures.pilar_rbac?.accounts || [];

function me() {
    let id = null;
    try {
        id = localStorage.getItem('pilar_demo_v1:signed_in') || sessionStorage.getItem('pilar_demo_v1:signed_in');
    } catch {
        id = null;
    }
    return ACCOUNTS.find((a) => a.id === id) || ACCOUNTS[0] || { id: 'SA-001', name: 'MDRRMO Duty Officer', scope: 'Municipal', permissions: null };
}
function can(sub, action) {
    const perms = me().permissions;
    return !perms || (perms[sub] || []).includes(action);
}
function scopeOf() {
    const s = me().scope;
    return s && s !== 'Municipal' ? s : null;
}
const inScope = (barangay) => { const s = scopeOf(); return !s || barangay === s; };

// The officers an incident may be assigned to: approved and able to see incidents.
const ASSIGNEES = ACCOUNTS.map((a, i) => ({ a, id: i + 1 }))
    .filter(({ a }) => a.status === 'Approved' && (a.permissions?.sakuna_incidents || []).includes('view'))
    .map(({ a, id }) => ({ id, employee_id: a.id, name: a.name, role: a.role || a.roleKey, dept: a.dept, scope: a.scope }))
    .sort((x, y) => x.name.localeCompare(y.name));
const STAFF = ASSIGNEES.length ? ASSIGNEES.map((p) => p.name) : ['MDRRMO Duty Officer'];
const nameOf = (id) => (id === null || id === undefined || id === '' ? null : ASSIGNEES.find((p) => p.id === Number(id))?.name ?? null);

/* ---------- places (all on land in Pilar) ---------- */

// Each barangay's centre (PSGC / PhilAtlas, config/pilar.php barangay_profiles).
const PROFILES = fixtures.pilar?.barangay_profiles || {};
/** A point in the barangay: its centre plus a small jitter (spread 0.006 = up to ±0.003°). */
function pinNear(barangay, r, spread = 0.006) {
    const p = PROFILES[barangay];
    if (!p || typeof p.lat !== 'number') return { lat: null, lng: null };
    return { lat: +(p.lat + (r() - 0.5) * spread).toFixed(6), lng: +(p.lng + (r() - 0.5) * spread).toFixed(6) };
}
const populationOf = (barangay) => Number(PROFILES[barangay]?.population_2020) || 0;
// Bay-front barangays (storm surge and coastal wash-out; fishing and
// prawn / mud-crab culture), and the upland ones with landslide-prone roads.
const SHORE = ['Dao', 'Binanuahan', 'Banuyo', 'Marifosque', 'San Antonio (Sapa)', 'Guiron'];
const COASTAL = new Set([...SHORE, 'San Rafael', 'Inapugan', 'Lungib', 'Bantayan', 'Dapdap', 'Pangpang']);
const LANDSLIDE = ['Santa Fe', 'San Jose', 'Mabanate'];
/** A barangay picked in proportion to its population. */
function byPopulation(r) {
    const all = BARANGAYS.reduce((n, b) => n + populationOf(b), 0);
    let x = r() * all;
    for (const b of BARANGAYS) {
        x -= populationOf(b);
        if (x < 0) return b;
    }
    return pick(r, BARANGAYS);
}

/* ---------- livelihood (the DRRM list) ---------- */

const LIVELIHOOD_GROUPS = { A: 'Formal Employment', B: 'Informal Employment', C: 'Agriculture, Fisheries and Natural Resources', D: 'Economic or Non-Economic Roles' };
const LIVELIHOOD_ITEMS = {
    'A-1': 'Government Employee', 'A-2': 'Private Sector Employee', 'A-3': 'Contractual / Job Order Workers',
    'B-1-1': 'Small Business Owner', 'B-1-2': 'Online Seller', 'B-1-3': 'Freelancer', 'B-2': 'Vendor / Marketseller',
    'B-3-1': 'Tricycle Driver', 'B-3-2': 'Jeepney Driver', 'B-3-3': 'Habal2x Driver', 'B-3-4': 'Delivery Rider', 'B-3-5': 'Others',
    'B-4-1': 'Carpenter', 'B-4-2': 'Mason', 'B-4-3': 'Welder', 'B-4-4': 'Plumber', 'B-4-5': 'Electrician', 'B-4-6': 'Mechanic',
    'B-5-1': 'Barber', 'B-5-2': 'Beautician', 'B-5-3': 'Laundryworker', 'B-5-4': 'Cook', 'B-5-5': 'Casual Laborer / Seasonal Worker', 'B-5-6': 'Others',
    'C-1': 'Farmer / Farm Laborer', 'C-2': 'Fisherfolk / Fish Vendor', 'C-3-1': 'Charcoal Maker', 'C-3-2': 'Forest Ranger', 'C-3-3': 'Others',
    'D-1': 'Student', 'D-2': 'Housekeeper', 'D-3': 'Unemployed', 'D-4': 'Retired / Pensioner',
};
const LV_WEIGHTS = {
    'A-1': 3, 'A-2': 2, 'A-3': 3, 'B-1-1': 3, 'B-1-2': 1, 'B-1-3': 0.5, 'B-2': 4, 'B-3-1': 4, 'B-3-2': 0.5, 'B-3-4': 0.5,
    'B-4-1': 2, 'B-4-2': 1.5, 'B-4-5': 0.7, 'B-4-6': 0.6, 'B-5-4': 0.8, 'B-5-5': 5, 'C-1': 14, 'C-2': 9, 'C-3-1': 1,
    'D-1': 18, 'D-2': 13, 'D-3': 6, 'D-4': 3,
};
function livelihoodOf(code) {
    if (!code || !LIVELIHOOD_ITEMS[code]) return null;
    const group = code.charAt(0);
    return { code, label: LIVELIHOOD_ITEMS[code], full_label: `${LIVELIHOOD_GROUPS[group]} · ${LIVELIHOOD_ITEMS[code]}`, group, other: null, status: 'classified', source: 'check_in' };
}

/* ---------- households ---------- */

const fullName = (first, middle, last) => `${first} ${middle.charAt(0)}. ${last}`;
function dobFor(r, age) {
    const d = new Date();
    d.setFullYear(d.getFullYear() - age, int(r, 0, 11), int(r, 1, 28));
    return dateOnly(d.toISOString());
}
const mobile = (r) => `09${int(r, 15, 99)}${pad(int(r, 0, 9999999), 7)}`;

function makeHousehold(r) {
    const last = pick(r, SURNAMES);
    const headMale = r() < 0.78;
    const headAge = int(r, 26, 72);
    const members = [];
    const add = (sex, age, relation, extra = {}) => {
        const first = pick(r, sex === 'Female' ? FIRST_NAMES_F : FIRST_NAMES_M);
        const middle = pick(r, SURNAMES.filter((s) => s !== last));
        members.push({ name: fullName(first, middle, last), relation, sex, age, dob: dobFor(r, age), is_head: false, ...extra });
    };
    add(headMale ? 'Male' : 'Female', headAge, 'Head', { is_head: true });
    if (r() < 0.85) add(headMale ? 'Female' : 'Male', Math.max(20, headAge + int(r, -6, 4)), 'Spouse');
    const kids = headAge < 60 ? int(r, 0, 4) : int(r, 0, 1);
    for (let k = 0; k < kids; k += 1) {
        const sex = r() < 0.5 ? 'Female' : 'Male';
        add(sex, Math.min(headAge - 18, int(r, 0, 19)), sex === 'Female' ? 'Daughter' : 'Son');
    }
    if (headAge < 50 && r() < 0.2) {
        const sex = r() < 0.6 ? 'Female' : 'Male';
        add(sex, int(r, 66, 84), sex === 'Female' ? 'Mother' : 'Father');
    }
    return { last, members };
}

/** A household member as an evacuee: needs, sector, schooling and livelihood. */
function enrich(r, m, coastal, ids) {
    const sector = m.age >= 60 ? 'Older person'
        : m.age < 18 ? 'Child (under 18)'
            : (m.relation === 'Spouse' && m.sex === 'Female' && m.age < 40 && r() < 0.18 ? 'Pregnant' : (r() < 0.04 ? 'PWD' : null));
    let code = null;
    if (m.age >= 5 && m.age < 18) code = 'D-1';
    else if (m.age >= 65) code = 'D-4';
    else if (m.age >= 18 && (m.relation === 'Head' || m.sex === 'Male')) code = coastal ? pick(r, ['C-2', 'C-2', 'B-3-1', 'B-5-5']) : pick(r, ['C-1', 'C-1', 'B-4-1', 'B-3-1']);
    else if (m.age >= 18) code = pick(r, ['D-2', 'D-2', 'B-2', 'B-1-1']);
    const needs = [];
    if (m.age <= 2) needs.push('Milk', 'Diapers');
    if (m.age >= 60) needs.push('Maintenance medicine');
    if (sector === 'Pregnant') needs.push('Prenatal check-up');
    if (sector === 'PWD') needs.push('Wheelchair access');
    const education = m.age < 5 ? null : m.age <= 12 ? 'Elementary' : m.age < 18 ? 'High School'
        : pick(r, ['Elementary Graduate', 'High School Graduate', 'High School Graduate', 'College Level', 'Vocational']);
    return {
        id: ids.next++, is_head: !!m.is_head, name: m.name, relation: m.relation, age: m.age, sex: m.sex, needs,
        dob: m.dob, education, occupation: code ? LIVELIHOOD_ITEMS[code] : null, livelihood: livelihoodOf(code),
        vulnerability: sector, individual_id: m.individual_id ?? null,
    };
}

/* ---------- incidents ---------- */

const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];
const CLOSED = ['Completed', 'Archived', 'Rejected'];
const CHAIN = {
    validate: [['Submitted'], 'Under Verification'],
    assign: [['Submitted', 'Under Verification', 'Assigned', 'Processing'], 'Assigned'],
    dispatch: [['Under Verification', 'Assigned'], 'Processing'],
    escalate: [['Submitted', 'Under Verification', 'Assigned', 'Processing'], null],
    resolve: [['Processing', 'Assigned'], 'Completed'],
    close: [['Completed'], 'Archived'],
    reject: [['Submitted', 'Under Verification'], 'Rejected'],
};
const PATH = {
    Submitted: [], 'Under Verification': ['validate'], Assigned: ['validate', 'assign'],
    Processing: ['validate', 'assign', 'dispatch'], Completed: ['validate', 'assign', 'dispatch', 'resolve'],
    Archived: ['validate', 'assign', 'dispatch', 'resolve', 'close'],
};
const STEP_NOTES = { validate: 'Confirmed with the barangay.', dispatch: 'Response team on the way.', resolve: 'Cleared; responders back at base.', close: 'Report complete.' };

// The first twelve belong to the current typhoon (h: hours ago); the next five
// are recent, smaller incidents (d: days ago); the rest are past events on
// record for Pilar (config/pilar.php hazard_history), at their real dates.
const INCIDENT_SPECS = [
    { h: 30, title: 'Storm surge floods the bay-front puroks of Dao', type: 'Flood', severity: 'Critical', escalatedFrom: 'High', barangay: 'Dao', sitio: 'Purok 1 (bay front)', source: 'MDRRMO Hotline', status: 'Processing', description: 'Surge water up to chest level along the bay front. About 40 houses flooded; families are moving to Pilar I Central School. Two boats and a rescue team on site.' },
    { h: 28, title: 'Waves wash out houses along the Binanuahan shoreline', type: 'Flood', severity: 'High', barangay: 'Binanuahan', sitio: 'Purok 2 (bay front)', source: 'Barangay', status: 'Processing', description: 'Big waves reached the houses along the bay; several houses made of light materials were washed out. Residents are moving to Binanuahan Elementary School.' },
    { h: 26, title: 'Family of five stranded on a rooftop', type: 'Rescue Request', severity: 'Critical', barangay: 'San Antonio (Sapa)', sitio: 'Purok 4', source: 'Mobile App', status: 'Completed', citizen: true, description: 'Caller says the sea water is still rising around the house and there are two small children with them.' },
    { h: 22, title: 'Landslide blocks the Mabanate barangay road', type: 'Landslide', severity: 'High', barangay: 'Mabanate', sitio: 'Purok 6 (upland)', source: 'Field Responder', status: 'Assigned', description: 'Soil and boulders cover about 30 metres of the barangay road; the road is impassable. Houses below the slope were evacuated; one resident is not yet accounted for.' },
    { h: 20, title: 'Slope failure and fallen trees close the San Jose road', type: 'Landslide', severity: 'Medium', barangay: 'San Jose', sitio: 'Purok 3', source: 'Police', status: 'Under Verification', description: 'Soil and two coconut trees are blocking both lanes of the barangay road. Chainsaw and clearing team requested.' },
    { h: 18, title: 'Power line down near the chapel', type: 'Downed Power Line', severity: 'High', barangay: 'Lumbang', sitio: 'Purok 2', source: 'Citizen Portal', status: 'Submitted', citizen: true, description: 'A live wire is lying on the flooded street in front of the chapel. Children were seen playing nearby. SORECO II informed.' },
    { h: 15, title: 'Fisherman not back since the storm', type: 'Missing Person', severity: 'High', barangay: 'Guiron', sitio: 'Purok 5', source: 'Barangay', status: 'Processing', description: 'Left before dawn two days ago in a small banca to fish in Pilar Bay and has not returned. Coast Guard informed.' },
    { h: 12, title: 'Putiao River overflows its banks', type: 'Flood', severity: 'High', barangay: 'Putiao', sitio: 'Purok 2 (riverbank)', source: 'Barangay', status: 'Processing', description: 'The river passed the red (peak) marker this morning. Houses along the riverbank are flooded knee- to waist-deep; families are moving to Pilar II Central School.' },
    { h: 9, title: 'Rice fields under water a week before harvest', type: 'Agricultural Damage', severity: 'Medium', barangay: 'San Rafael', sitio: '', source: 'Manual Encoding', status: 'Submitted', unpinned: true, description: 'Farmers report about 35 hectares of palay submerged. The Office of the Municipal Agriculturist will assess.' },
    { h: 6, title: 'Older evacuee with chest pain at the high school', type: 'Medical Emergency', severity: 'High', barangay: 'Marifosque', sitio: 'Pilar National Comprehensive High School', source: 'Health Office', status: 'Processing', description: 'A 74-year-old woman complained of chest pain. The RHU nurse is with her; an ambulance will bring her to the provincial hospital.' },
    { h: 4, title: 'No electricity in the upland barangays', type: 'Power Interruption', severity: 'Low', barangay: 'Sacnangan', sitio: '', source: 'Mobile App', status: 'Submitted', unpinned: true, citizen: true, description: 'Power has been out since the typhoon passed. Residents ask when SORECO II will restore it.' },
    { h: 3, title: 'Flooded house along the bay front', type: 'Flood', severity: 'Low', barangay: 'Dao', sitio: 'Purok 1 (bay front)', source: 'Mobile App', status: 'Rejected', citizen: true, rejectNote: 'Same place and time as the Dao storm surge report, which is already being handled.', description: 'Water inside our house, please help.' },
    { d: 9, title: 'Motorcycle and tricycle collision on the national highway', type: 'Vehicular Accident', severity: 'High', barangay: 'Del Rosario', sitio: 'Purok 6', source: 'Police', status: 'Archived', description: 'Two vehicles collided at the curve near the barangay hall. Three persons hurt and brought to the hospital.' },
    { d: 18, title: 'House fire in Purok 2', type: 'Fire', severity: 'High', barangay: 'Santa Fe', sitio: 'Purok 2', source: 'Fire', status: 'Archived', description: 'One house fully burned and the house next to it partly. The fire was out after 40 minutes. One resident with burns.' },
    { d: 26, title: 'Flash flood after a night of heavy rain', type: 'Flood', severity: 'Medium', barangay: 'Banuyo', sitio: 'Purok 3', source: 'Barangay', status: 'Completed', description: 'The creek overflowed; 12 families moved to the barangay hall overnight and went home the next day.' },
    { d: 41, title: 'Small landslide behind Sta. Fe Elementary School', type: 'Landslide', severity: 'Medium', barangay: 'Santa Fe', sitio: '', source: 'Field Responder', status: 'Archived', description: 'Soil slipped onto the back fence of the school. No one hurt; the area is cordoned off.' },
    { d: 55, title: 'Fire at a copra drier', type: 'Fire', severity: 'Medium', barangay: 'Marifosque', sitio: 'Purok 3', source: 'Fire', status: 'Archived', description: 'A copra drier caught fire; the BFP contained it before it reached the houses.' },
    { at: '2019-12-03T07:00:00+08:00', ref: 'INC-2019-0001', event: 'Typhoon Tisoy (Kammuri)', title: 'Typhoon Tisoy (Kammuri): houses washed out along the bay front', type: 'Flood', severity: 'Critical', barangay: 'Dao', sitio: 'Bay front', source: 'MDRRMO Hotline', status: 'Archived', description: 'Houses in the bay-front Barangays Dao and Binanuahan were washed out. A week later, 62 families were still in evacuation centres.' },
    { at: '2023-03-13T14:00:00+08:00', ref: 'INC-2023-0001', title: 'House fire in Purok 4 (Mulac Bugac)', type: 'Fire', severity: 'Medium', barangay: 'Lungib', sitio: 'Purok 4 (Mulac Bugac)', source: 'Fire', status: 'Archived', description: 'One family (6 persons) affected.' },
    { at: '2024-10-23T08:00:00+08:00', ref: 'INC-2024-0001', event: 'Severe Tropical Storm Kristine (Trami)', title: 'Severe Tropical Storm Kristine (Trami): flooding', type: 'Flood', severity: 'High', barangay: 'Putiao', sitio: '', source: 'MDRRMO Hotline', status: 'Archived', unpinned: true, description: 'Severe flooding across Sorsogon, with 8,658 evacuees province-wide. The provincial social welfare office distributed food packs in Pilar. No barangay-level count was published.' },
    { at: '2025-01-08T07:30:00+08:00', ref: 'INC-2025-0001', event: 'Shear-line rains', title: 'Minor landslide on the Santa Fe road', type: 'Landslide', severity: 'Medium', barangay: 'Santa Fe', sitio: '', source: 'Field Responder', status: 'Archived', description: 'Shear-line rains. The road was passable only to motorcycles and tricycles; the roads to San Jose and Mabanate were impassable.' },
    { at: '2025-01-08T09:05:00+08:00', ref: 'INC-2025-0002', event: 'Shear-line rains', title: 'Putiao River reaches the red (peak) marker', type: 'Flood', severity: 'High', barangay: 'Putiao', sitio: 'Riverbank', source: 'Barangay', status: 'Archived', description: 'Shear-line rains. The Putiao River reached the red (peak) marker at 9:05 a.m.' },
    { at: '2025-03-13T13:00:00+08:00', ref: 'INC-2025-0003', title: 'Fire in Purok 1: 191 houses totally damaged', type: 'Fire', severity: 'Critical', barangay: 'Banuyo', sitio: 'Purok 1', source: 'Fire', status: 'Archived', description: '196 families (588 persons) affected and 191 houses totally damaged. Cause: faulty electrical wiring. Total assistance of PHP 13.87 million, PHP 2.11 million of it from the LGU.' },
];
const incRef = (i) => `INC-${YEAR}-${pad(101 + i, 4)}`;
const REPORTED_BY = { Barangay: (b) => `Brgy. ${b} BDRRMC`, Police: () => 'PNP Pilar desk officer', Fire: () => 'BFP Pilar Fire Station', 'Health Office': () => 'RHU Pilar', 'MDRRMO Hotline': () => 'MDRRMO hotline operator' };

function seedIncidents() {
    const r = rng(SEED);
    return INCIDENT_SPECS.map((s, i) => {
        const reported = s.at ? new Date(s.at).toISOString() : s.h !== undefined ? hoursAgo(s.h) : daysAgo(s.d, r);
        const steps = s.status === 'Rejected' ? ['reject'] : [...PATH[s.status]];
        if (s.escalatedFrom) steps.splice(1, 0, 'escalate');
        const gap = Math.max(4, Math.min(95, Math.floor((Date.now() - ms(reported)) / 60000 / (steps.length + 2))));
        let status = 'Submitted';
        let when = reported;
        let assigned = null;
        const events = steps.map((verb, k) => {
            when = addMinutes(when, gap + int(r, 0, 3));
            const to = verb === 'escalate' ? status : CHAIN[verb][1];
            if (verb === 'assign' && ASSIGNEES.length) assigned = ASSIGNEES[(i * 3 + 1) % ASSIGNEES.length].id;
            const note = verb === 'reject' ? s.rejectNote
                : verb === 'escalate' ? `Severity raised from ${s.escalatedFrom} to ${s.severity}.`
                    : verb === 'assign' ? (assigned ? `Assigned to ${nameOf(assigned)}.` : null) : STEP_NOTES[verb];
            const event = { verb, from: status, to, note, at: when, by: STAFF[(i + k) % STAFF.length] };
            status = to;
            return event;
        });
        let reporter = null;
        let reporterName = (REPORTED_BY[s.source] || (() => STAFF[i % STAFF.length]))(s.barangay);
        if (s.citizen) {
            const p = person(r);
            reporterName = p.name;
            reporter = { account_no: `CIT-${YEAR}-${pad(int(r, 1000, 9999), 5)}`, mobile: p.mobile, email: null, barangay: s.barangay };
        }
        return {
            id: i + 1, ref: s.ref || incRef(i), title: s.title, type: s.type, severity: s.severity, barangay: s.barangay, sitio: s.sitio || null,
            ...(s.unpinned ? { lat: null, lng: null } : pinNear(s.barangay, r)),
            description: s.description, photos: [], source: s.source, status: s.status, reporter_name: reporterName, reporter,
            reported, assigned_to: assigned, events, event: s.h !== undefined ? EVENT : (s.event ?? null),
        };
    }).sort(newestFirst('reported'));
}

function verbsFor(status) {
    return Object.keys(CHAIN).filter((v) => CHAIN[v][0].includes(status) && can('sakuna_incidents', v === 'reject' ? 'validate' : v));
}
function incidentRow(i) {
    return {
        id: i.id, ref: i.ref, title: i.title, type: i.type, severity: i.severity, barangay: i.barangay, sitio: i.sitio,
        lat: i.lat, lng: i.lng, source: i.source, status: i.status, assigned_to: i.assigned_to, assigned_name: nameOf(i.assigned_to),
        reported: i.reported, available_verbs: verbsFor(i.status),
    };
}
function personsOf(ref) {
    if (!can('sakuna_missing', 'view')) return null;
    return CAS().filter((p) => p.incident_ref === ref && (inScope(p.barangay) || inScope(p.place_barangay)))
        .map((p) => ({ ref: p.ref, kind: p.kind, status: p.status, name: p.name, age: p.age, sex: p.sex, last_seen_place: p.last_seen_place, last_seen_at: p.last_seen_at }));
}
function incidentDetail(i, forPrint = false) {
    const out = {
        ...incidentRow(i), description: i.description, reporter_name: i.reporter_name, reporter: i.reporter,
        timeline: i.events.map((e) => ({ ...e })), persons: personsOf(i.ref),
    };
    if (forPrint) out.photo_count = (i.photos || []).length;
    else out.photos = i.photos || [];
    return out;
}
function findIncident(ref) {
    const i = INC().find((x) => x.ref === ref || String(x.id) === String(ref));
    if (!i || !inScope(i.barangay)) fail(404, 'Incident not found.');
    return i;
}

/* ---------- evacuation centres ---------- */

// Public schools (config/pilar.php schools, in their own barangay) and
// barangay halls / covered courts. Capacity in persons.
const CENTER_SPECS = [
    ['Pilar I Central School', 'Dao', 'Brgy. Dao (Poblacion), Pilar, Sorsogon', 450, 'Processing', ['Potable Water', 'Toilets', 'Electricity', 'Kitchen Facility', 'Relief Distribution Point']],
    ['Pilar National Comprehensive High School', 'Marifosque', 'Brgy. Marifosque (Poblacion), Pilar, Sorsogon', 600, 'Processing', ['Potable Water', 'Toilets', 'Electricity', 'Medical Station', 'Kitchen Facility', 'PWD-Accessible', 'Security Post', 'Relief Distribution Point']],
    ['Binanuahan Elementary School', 'Binanuahan', 'Brgy. Binanuahan (Poblacion), Pilar, Sorsogon', 180, 'Processing', ['Potable Water', 'Toilets', 'Electricity']],
    ['San Antonio (Sapa) Covered Court', 'San Antonio (Sapa)', 'Beside the barangay hall, Brgy. San Antonio (Sapa)', 220, 'Processing', ['Toilets', 'Electricity', 'Security Post']],
    ['Mabanate Barangay Hall', 'Mabanate', 'Purok 1, Brgy. Mabanate', 52, 'Processing', ['Potable Water', 'Toilets']],
    ['Pilar II Central School', 'Putiao', 'Brgy. Putiao, Pilar, Sorsogon', 300, 'Processing', ['Potable Water', 'Toilets', 'Electricity', 'Kitchen Facility']],
    ['San Rafael National High School', 'San Rafael', 'Brgy. San Rafael, Pilar, Sorsogon', 320, 'Archived', ['Toilets', 'Electricity']],
    ['Abucay National High School', 'Abucay', 'Brgy. Abucay, Pilar, Sorsogon', 280, 'Draft', ['Toilets', 'PWD-Accessible'], false],
    ['Salvacion National High School', 'Salvacion', 'Brgy. Salvacion, Pilar, Sorsogon', 350, 'Draft', ['Potable Water', 'Toilets', 'Electricity']],
    ['Tingco National High School', 'Inapugan', 'Brgy. Inapugan, Pilar, Sorsogon', 300, 'Draft', ['Potable Water', 'Toilets', 'Electricity']],
    ['Lungib National High School', 'Lungib', 'Brgy. Lungib, Pilar, Sorsogon', 280, 'Draft', ['Toilets', 'Electricity']],
    ['Sta. Fe Elementary School', 'Santa Fe', 'Brgy. Santa Fe, Pilar, Sorsogon', 160, 'Draft', ['Potable Water', 'Toilets']],
    ['San Jose Barangay Hall', 'San Jose', 'Purok 2, Brgy. San Jose', 60, 'Processing', ['Potable Water', 'Toilets']],
];

function seedCenters() {
    const r = rng(SEED + 3);
    return CENTER_SPECS.map((s, i) => ({
        id: i + 1, ref: `EVC-${pad(i + 1, 3)}`, name: s[0], barangay: s[1], address: s[2], capacity: s[3], status: s[4], services: s[5],
        ...(s[6] === false ? { lat: null, lng: null } : pinNear(s[1], r, 0.004)), created_at: daysAgo(int(r, 200, 400), r),
    }));
}
function occupancy(c) {
    const inside = EVAC().filter((f) => f.status === 'Processing' && f.center_ref === c.ref);
    const individuals = total(inside, (f) => f.member_count);
    const capacity = Number(c.capacity) || 0;
    return { families: inside.length, individuals, capacity, pct: capacity > 0 ? Math.round((individuals / capacity) * 100) : 0 };
}
function centerRow(c) {
    return { ref: c.ref, name: c.name, barangay: c.barangay, address: c.address, lat: c.lat, lng: c.lng, status: c.status, services: c.services || [], ...occupancy(c) };
}
const centerName = (ref) => (ref ? CEN().find((c) => c.ref === ref)?.name ?? null : null);
function findCenter(ref) {
    const c = CEN().find((x) => x.ref === ref || x.name === ref);
    if (!c || !inScope(c.barangay)) fail(404, 'Center not found.');
    return c;
}

/* ---------- the family registry (check-in lookup) ---------- */

const REG_HOMES = ['Dao', 'Binanuahan', 'San Antonio (Sapa)', 'Mabanate', 'Banuyo', 'Putiao', 'Dao', 'Binanuahan', 'Marifosque', 'San Jose', 'San Rafael'];

function seedRegistry() {
    const r = rng(SEED + 7);
    let individual = 50001;
    return Array.from({ length: 44 }, (_, i) => {
        const barangay = REG_HOMES[i % REG_HOMES.length];
        const { last, members } = makeHousehold(r);
        return {
            id: 1201 + i, ref: `FAM-PIL-${pad(1201 + i, 5)}`, label: `${last} Family`, surname: last, barangay,
            sitio: `Purok ${int(r, 1, 7)}`, household_ref: `HH-PIL-${pad(3401 + i, 5)}`, verification: r() < 0.8 ? 'Verified' : 'For Verification',
            members: members.map((m) => ({ ...m, individual_id: individual++, occupation_on_record: m.age >= 18 && r() < 0.6 })),
        };
    });
}

/* ---------- evacuees ---------- */

const STAY_PLAN = [
    ['EVC-001', 16, ['Dao', 'Dao', 'Dao', 'Banuyo'], false],
    ['EVC-002', 16, ['Dao', 'Binanuahan', 'Marifosque', 'Banuyo'], false],
    ['EVC-003', 7, ['Binanuahan'], false],
    ['EVC-004', 7, ['San Antonio (Sapa)'], false],
    ['EVC-005', 15, ['Mabanate'], false],
    ['EVC-006', 6, ['Putiao'], false],
    ['EVC-013', 3, ['San Jose'], false],
    ['EVC-007', 4, ['San Rafael'], true],
    ['EVC-001', 4, ['Dao'], true],
];
const INCOMES = ['Below 5,000', '5,000 - 9,999', '5,000 - 9,999', '10,000 - 14,999', '15,000 and above'];

function seedEvacuees() {
    const r = rng(SEED + 11);
    const reg = REG();
    const used = new Set();
    const ids = { next: 1 };
    const rows = [];
    STAY_PLAN.forEach(([centerRef, count, homes, checkedOut]) => {
        for (let k = 0; k < count; k += 1) {
            const barangay = pick(r, homes);
            const linked = r() < 0.6 ? reg.find((x) => x.barangay === barangay && !used.has(x.id)) : null;
            if (linked) used.add(linked.id);
            const coastal = COASTAL.has(barangay);
            const base = linked ? linked.members.map((m) => ({ ...m })) : makeHousehold(r).members;
            const members = base.map((m) => enrich(r, m, coastal, ids));
            const head = members.find((m) => m.is_head) || members[0];
            const n = rows.length + 1;
            const checkedIn = hoursAgo(int(r, 22, 36) + r());
            const movements = [{ verb: 'check_in', from: null, to: centerRef, at: checkedIn }];
            if (checkedOut) movements.push({ verb: 'check_out', from: centerRef, to: null, at: hoursAgo(int(r, 2, 12) + r()) });
            rows.push({
                id: n, ref: `EVF-${YEAR}-${pad(n, 4)}`, head_name: head.name, barangay, sitio: null,
                purok: linked?.sitio || `Purok ${int(r, 1, 7)}`, hh_code: linked?.household_ref ?? null, household_ref: linked?.household_ref ?? null,
                family_id: linked?.id ?? null, member_count: members.length, status: checkedOut ? 'Completed' : 'Processing', center_ref: centerRef,
                checked_in: checkedIn, members, movements,
                faced: {
                    serial: `FACED-${YEAR}-${pad(n, 4)}`, contact: mobile(r), monthly_income: pick(r, INCOMES),
                    house_ownership: pick(r, ['Owner', 'Owner', 'Owner', 'Renter', 'Sharer', 'Informal Settler']),
                    shelter_damage: pick(r, coastal ? ['Partially Damaged', 'Partially Damaged', 'Totally Damaged', 'None'] : ['None', 'None', 'Partially Damaged']),
                    is_4ps: r() < 0.35, is_ip: false, ip_ethnicity: null,
                },
            });
        }
    });
    // Three families moved from the crowded Mabanate hall to the high school.
    rows.filter((f) => f.center_ref === 'EVC-005' && f.status === 'Processing').slice(0, 3).forEach((f) => {
        f.movements.push({ verb: 'transfer', from: 'EVC-005', to: 'EVC-002', at: hoursAgo(int(r, 12, 16) + r()) });
        f.center_ref = 'EVC-002';
    });
    return rows.sort(newestFirst('checked_in'));
}

function familyRow(f) {
    return {
        ref: f.ref, head_name: f.head_name, barangay: f.barangay, sitio: f.sitio, purok: f.purok, member_count: f.member_count,
        status: f.status, center: centerName(f.center_ref), registered: f.family_id !== null, checked_in: f.checked_in,
    };
}
function familyDetail(f) {
    const s = scopeOf();
    const faced = !s || s === f.barangay;
    return {
        ...familyRow(f), hh_code: f.hh_code, household_ref: f.household_ref, faced_restricted: !faced,
        faced: faced ? { ...f.faced } : null,
        members: f.members.map((m) => ({
            id: m.id, is_head: !!m.is_head, name: m.name, relation: m.relation, age: m.age, sex: m.sex, needs: m.needs || [], dob: m.dob,
            education: m.education, occupation: m.occupation, livelihood: m.livelihood, vulnerability: m.vulnerability,
        })),
        movements: f.movements.map((m) => ({ verb: m.verb, from: centerName(m.from), to: centerName(m.to), at: m.at })),
    };
}
function findFamily(ref) {
    const f = EVAC().find((x) => x.ref === ref);
    if (!f) fail(404, 'Evacuee family not found.');
    return f;
}
const memberIds = () => EVAC().reduce((m, f) => Math.max(m, ...f.members.map((x) => x.id)), 0) + 1;
function memberFrom(body, id) {
    const code = orNull(body.livelihood_code);
    return {
        id, is_head: !!body.is_head, name: String(body.name || '').trim(), relation: orNull(body.relation), age: numOrNull(body.age),
        sex: orNull(body.sex), needs: Array.isArray(body.needs) ? body.needs : [], dob: orNull(body.dob), education: orNull(body.education),
        occupation: code ? LIVELIHOOD_ITEMS[code] ?? orNull(body.livelihood_other) : orNull(body.occupation),
        livelihood: livelihoodOf(code), vulnerability: orNull(body.vulnerability), individual_id: body.individual_id ?? null,
    };
}
function setHead(f, member) {
    if (!member.is_head) return;
    f.members.forEach((m) => { if (m !== member) m.is_head = false; });
    f.head_name = member.name;
}

/* ---------- resources ---------- */

// name, category, quantity, unit, readiness, barangay, movements [incident index | null, qty, deployed hours ago, returned hours ago?]
const RESOURCE_SPECS = [
    ['Rubber boat with outboard motor', 'Rescue Equipment', 3, 'boat', 'Ready', null, [[0, 1, 29], [1, 1, 27], [2, 1, 25, 18]]],
    ['Life vest', 'Rescue Equipment', 60, 'piece', 'Ready', null, [[0, 14, 29], [1, 10, 27]]],
    ['Chainsaw', 'Clearing Equipment', 4, 'unit', 'Ready', null, [[3, 1, 21], [4, 1, 19]]],
    ['Generator set (5 kVA)', 'Power', 5, 'unit', 'Ready', null, [[null, 3, 30]]],
    ['Rescue truck', 'Vehicles', 2, 'unit', 'Ready', null, [[1, 1, 27]]],
    ['Ambulance', 'Vehicles', 2, 'unit', 'Ready', null, [[9, 1, 5]]],
    ['Modular tent', 'Shelter', 40, 'tent', 'Ready', null, [[null, 12, 24]]],
    ['Two-way radio', 'Communications', 24, 'unit', 'Ready', null, [[0, 4, 29], [3, 2, 21], [6, 2, 14]]],
    ['Spine board', 'Medical', 6, 'piece', 'Ready', null, [[12, 2, 9 * 24, 9 * 24 - 3]]],
    ['Rescue rope (100 m)', 'Rescue Equipment', 10, 'roll', 'Ready', null, [[0, 2, 29], [3, 1, 21]]],
    ['Headlamp', 'Rescue Equipment', 50, 'piece', 'Ready', null, [[0, 10, 29], [1, 8, 27]]],
    ['Family food pack (stockpile)', 'Relief Goods', 1200, 'pack', 'Ready', null, []],
    ['Bottled water (6 L)', 'Relief Goods', 400, 'gallon', 'Ready', null, []],
    ['Fire hose (50 ft)', 'Firefighting', 8, 'length', 'Ready', null, [[13, 4, 18 * 24, 18 * 24 - 2]]],
    ['Barangay rescue banca', 'Rescue Equipment', 1, 'boat', 'Needs repair', 'Guiron', []],
    ['Barangay first aid kit', 'Medical', 5, 'kit', 'Ready', 'Binanuahan', [[1, 2, 26]]],
];

function seedResources() {
    return RESOURCE_SPECS.map((s, i) => {
        const movements = [];
        let deployed = 0;
        s[6].forEach(([idx, qty, out, back], k) => {
            const incident = idx === null ? null : incRef(idx);
            movements.push({ verb: 'deploy', quantity: qty, incident_ref: incident, actor: STAFF[(i + k) % STAFF.length], at: hoursAgo(out) });
            deployed += qty;
            if (back !== undefined) {
                movements.push({ verb: 'return', quantity: qty, incident_ref: incident, actor: STAFF[(i + k + 1) % STAFF.length], at: hoursAgo(back) });
                deployed -= qty;
            }
        });
        return { id: i + 1, ref: `RES-${pad(i + 1, 3)}`, name: s[0], category: s[1], quantity: s[2], deployed, unit: s[3], readiness: s[4], barangay: s[5], movements };
    });
}
function resourceRow(x) {
    return { ref: x.ref, name: x.name, category: x.category, quantity: x.quantity, deployed: x.deployed, available: x.quantity - x.deployed, unit: x.unit, readiness: x.readiness, barangay: x.barangay };
}
function resourceDetail(x) {
    return {
        ...resourceRow(x),
        movements: [...x.movements].sort((a, b) => ms(a.at) - ms(b.at)).map((m) => {
            const inc = m.incident_ref ? INC().find((i) => i.ref === m.incident_ref) : null;
            return { verb: m.verb, quantity: m.quantity, incident_ref: m.incident_ref, incident_title: inc?.title ?? null, actor_name: m.actor, at: m.at };
        }),
    };
}
function findResource(ref) {
    const x = RES().find((y) => y.ref === ref);
    if (!x) fail(404, 'Resource not found.');
    return x;
}

/* ---------- relief ---------- */

const RELIEF_ITEMS = {
    food: ['Family Food Pack', 'pack', 680, 'DSWD Field Office V'],
    hygiene: ['Hygiene Kit', 'kit', 450, 'MSWDO Pilar'],
    sleeping: ['Sleeping Kit', 'kit', 520, 'DSWD Field Office V'],
    water: ['Bottled Water (6 L)', 'gallon', 85, 'Municipal Government of Pilar'],
};

function seedRelief() {
    const r = rng(SEED + 13);
    const rows = [];
    const add = (o) => { const n = rows.length + 1; rows.push({ id: n, ref: `RLF-${YEAR}-${pad(n, 4)}`, ...o }); };
    const give = (f, op, kind, released, createdH, extra = {}) => {
        const [item, unit, cost, provider] = RELIEF_ITEMS[kind];
        const created = hoursAgo(createdH);
        const distributed = released ? addMinutes(created, int(r, 30, 240)) : null;
        const ack = released && r() < 0.3 ? (r() < 0.9 ? 'received' : 'not_received') : null;
        add({
            operation: op, barangay: f.barangay, beneficiary_name: f.head_name, item, quantity: kind === 'water' ? 2 : 1, unit, cost: kind === 'water' ? cost * 2 : cost,
            provider, center_ref: f.center_ref ?? null, location: null, evacuee_ref: f.ref ?? null, status: released ? 'Released' : 'Submitted',
            created_at: created, distributed_at: distributed, acknowledgement: ack, acknowledged_at: ack ? addMinutes(distributed, int(r, 60, 600)) : null, ...extra,
        });
    };
    const inside = EVAC().filter((f) => f.status === 'Processing').sort((a, b) => ms(a.checked_in) - ms(b.checked_in));
    inside.slice(0, 44).forEach((f, i) => give(f, OP1, 'food', i < 34, 16 + r() * 4));
    inside.slice(0, 44).forEach((f, i) => { if (i % 3 === 0) give(f, OP1, 'water', i < 30, 15 + r() * 3); });
    inside.slice(0, 20).forEach((f, i) => give(f, OP2, i % 2 ? 'sleeping' : 'hygiene', i < 11, 5 + r() * 3));
    // Families who stayed home in flooded puroks, served at the barangay hall.
    for (let k = 0; k < 6; k += 1) {
        const { members } = makeHousehold(r);
        const barangay = k < 4 ? 'Dao' : 'Binanuahan';
        give({ head_name: members[0].name, barangay }, OP1, 'food', k < 4, 13 + r() * 3, { location: `Brgy. ${barangay} hall` });
    }
    // The flash flood last month.
    for (let k = 0; k < 6; k += 1) {
        const { members } = makeHousehold(r);
        give({ head_name: members[0].name, barangay: 'Banuyo' }, OP_PAST, 'food', true, 25 * 24 + r() * 8, { location: 'Brgy. Banuyo hall' });
    }
    return rows.sort(newestFirst('created_at'));
}
function reliefRow(d) {
    return {
        ref: d.ref, operation: d.operation, barangay: d.barangay, beneficiary: d.beneficiary_name, item: d.item, quantity: d.quantity,
        unit: d.unit, cost: d.cost, provider: d.provider, center: centerName(d.center_ref), location: d.location, evacuee_ref: d.evacuee_ref,
        status: d.status, created_at: d.created_at, distributed_at: d.distributed_at, acknowledgement: d.acknowledgement, acknowledged_at: d.acknowledged_at,
    };
}

/* ---------- damage assessments ---------- */

// barangay, sector, units, cost, incident index, hours ago, status, notes
const DAMAGE_SPECS = [
    ['Dao', 'Housing', 46, 2300000, 0, 20, 'Submitted', '31 houses partially and 15 totally damaged along the bay front (Purok 1 and 2).'],
    ['Binanuahan', 'Housing', 28, 980000, 1, 18, 'Submitted', 'Houses along the bay washed out or flooded to the windows; walls and appliances damaged.'],
    ['Guiron', 'Fisheries', 22, 660000, null, 16, 'Submitted', '22 small bancas damaged or lost; fish cages and mud-crab pens along the shore destroyed.'],
    ['Mabanate', 'Infrastructure', 1, 450000, 3, 15, 'Submitted', 'About 30 metres of barangay road buried by the landslide; slope protection needed.'],
    ['San Antonio (Sapa)', 'Housing', 15, 600000, 2, 14, 'Submitted', 'Houses near the shore flooded to the roof; four totally damaged.'],
    ['Dao', 'Business', 9, 380000, null, 13, 'Submitted', 'Nine sari-sari stores and a bakery near the public market flooded; stock lost.'],
    ['Marifosque', 'Agriculture', 18, 540000, null, 12, 'Submitted', 'Coconut and banana trees toppled on about 18 hectares.'],
    ['Lumbang', 'Livestock', 40, 220000, null, 11, 'Submitted', '40 heads of swine, goats and poultry lost to the flood.'],
    ['Putiao', 'Infrastructure', 2, 820000, 7, 10, 'Submitted', 'About 40 metres of riverbank along the Putiao River scoured and a drainage culvert damaged; slope protection needed.'],
    ['San Rafael', 'Agriculture', 35, 1750000, 8, 7, 'Submitted', 'About 35 hectares of palay at the maturing stage submerged; expected yield loss of 60 to 80 percent.'],
    ['Inapugan', 'Fisheries', 6, 310000, null, 6, 'Submitted', 'Dikes of six prawn and mud-crab ponds breached; stock washed out.'],
    ['Santa Fe', 'Housing', 2, 350000, 13, 17 * 24, 'Approved', 'One house fully burned and the next house partly burned.'],
    ['Banuyo', 'Infrastructure', 1, 180000, 14, 25 * 24, 'Approved', 'Footbridge over the creek washed out.'],
    // On record: the Banuyo fire of 13 March 2025 (config/pilar.php hazard_history).
    ['Banuyo', 'Housing', 191, null, 'INC-2025-0003', '2025-03-15T10:00:00+08:00', 'Approved', '191 houses totally damaged; 196 families (588 persons) affected. Cause: faulty electrical wiring. Total assistance PHP 13.87 million (PHP 2.11 million from the LGU).', 'DMG-2025-0001'],
];

function seedDamage() {
    return DAMAGE_SPECS.map((s, i) => ({
        id: i + 1, ref: s[8] || `DMG-${YEAR}-${pad(i + 1, 4)}`, barangay: s[0], sector: s[1], units_affected: s[2], estimated_cost: s[3],
        incident_ref: s[4] === null ? null : typeof s[4] === 'string' ? s[4] : incRef(s[4]),
        created_at: typeof s[5] === 'string' ? new Date(s[5]).toISOString() : hoursAgo(s[5]), status: s[6], notes: s[7], photos: 0,
    })).sort(newestFirst('created_at'));
}
function damageRow(d) {
    return { ref: d.ref, barangay: d.barangay, sector: d.sector, units_affected: Number(d.units_affected) || 0, estimated_cost: d.estimated_cost === null ? null : Number(d.estimated_cost), status: d.status, photos: d.photos || 0 };
}
function damageDetail(d) {
    return { ...damageRow(d), notes: d.notes, incident_ref: d.incident_ref, photos: [] };
}
function applyDamage(d, body, create) {
    ['barangay', 'sector'].forEach((k) => { if (k in body && !blank(body[k])) d[k] = body[k]; });
    if ('units_affected' in body) d.units_affected = numOrNull(body.units_affected) ?? 0;
    else if (create) d.units_affected = 0;
    if ('estimated_cost' in body) d.estimated_cost = numOrNull(body.estimated_cost);
    if ('notes' in body) d.notes = orNull(body.notes);
    if ('incident_id' in body) d.incident_ref = blank(body.incident_id) ? null : (INC().find((i) => String(i.id) === String(body.incident_id))?.ref ?? null);
}

/* ---------- public alerts ---------- */

const ALERT_SPECS = [
    { h: 40, type: 'Typhoon', level: 'Warning', status: 'Released', barangays: [], channels: ['in_app', 'sms'],
        title_en: 'Typhoon Ambo: Signal No. 3 raised over Pilar', title_fil: 'Bagyong Ambo: Nakataas ang Signal No. 3 sa Pilar',
        body_en: 'Typhoon Ambo is expected to cross Sorsogon within 24 hours with strong winds and heavy rain. Secure your homes, keep your phones charged and be ready to evacuate when your barangay calls.',
        body_fil: 'Inaasahang tatawid sa Sorsogon ang Bagyong Ambo sa loob ng 24 oras na may malakas na hangin at ulan. Ihanda ang inyong bahay, i-charge ang mga cellphone at maging handa sa paglikas kapag tumawag ang barangay.' },
    { h: 38, type: 'Storm Surge', level: 'Critical', status: 'Released', barangays: SHORE, channels: ['in_app', 'sms'], expiresH: -12,
        title_en: 'Storm surge warning for the coastal barangays', title_fil: 'Babala sa daluyong para sa mga barangay sa baybayin',
        body_en: 'Waves up to 2 metres above normal tide are possible along Pilar Bay. Families living along the bay front must move to the evacuation centres now.',
        body_fil: 'Maaaring umabot ng 2 metro ang taas ng alon sa baybayin. Ang mga pamilyang nakatira malapit sa dagat ay dapat lumikas na sa mga evacuation center.' },
    { h: 36, type: 'Evacuation', level: 'Warning', status: 'Released', barangays: [...SHORE, 'Putiao', 'San Jose', 'Mabanate'], channels: ['in_app', 'sms', 'email'],
        title_en: 'Pre-emptive evacuation of low-lying and coastal areas', title_fil: 'Pre-emptive na paglikas sa mabababa at baybaying lugar',
        body_en: 'The Municipal DRRM Council orders the pre-emptive evacuation of families in low-lying and coastal puroks. Bring your important papers, medicines and food for three days.',
        body_fil: 'Iniuutos ng Municipal DRRM Council ang pre-emptive na paglikas ng mga pamilya sa mabababa at baybaying purok. Dalhin ang mahahalagang papeles, gamot at pagkain para sa tatlong araw.' },
    { h: 12.5, type: 'Flood', level: 'Critical', status: 'Released', barangays: ['Putiao'], channels: ['in_app', 'sms'],
        title_en: 'Putiao River at the red (peak) marker', title_fil: 'Nasa pulang marka na ang Ilog Putiao',
        body_en: 'The Putiao River has reached the red (peak) marker. Families along the riverbank must move to Pilar II Central School now.',
        body_fil: 'Umabot na sa pulang marka ang Ilog Putiao. Ang mga pamilyang nakatira sa pampang ng ilog ay dapat lumikas na sa Pilar II Central School.' },
    { h: 44, type: 'Gale Warning', level: 'Advisory', status: 'Cancelled', cancelledH: 41, barangays: [], channels: ['in_app'],
        title_en: 'Sea travel suspended', title_fil: 'Suspendido ang biyahe sa dagat',
        body_en: 'All sea travel from Pilar port is suspended until further notice.',
        body_fil: 'Suspendido ang lahat ng biyahe sa dagat mula sa pantalan ng Pilar hanggang sa susunod na abiso.' },
    { h: 34, type: 'Class Suspension', level: 'Advisory', status: 'Released', barangays: [], channels: ['in_app', 'sms'], expiresH: 2,
        title_en: 'No classes at all levels', title_fil: 'Walang pasok sa lahat ng antas',
        body_en: 'Classes at all levels, public and private, are suspended while Typhoon Ambo passes.',
        body_fil: 'Suspendido ang klase sa lahat ng antas, pampubliko at pribado, habang dumadaan ang Bagyong Ambo.' },
    { h: 1, type: 'Rainfall', level: 'Watch', status: 'Draft', barangays: [...LANDSLIDE, 'Sacnangan'], channels: ['in_app'],
        title_en: 'Orange rainfall warning: landslide watch for upland barangays', title_fil: 'Orange rainfall warning: bantayan ang pagguho ng lupa sa mga barangay sa bundok',
        body_en: 'Heavy rain continues over the uplands. Families living below slopes should watch for cracks, leaning trees and muddy water, and move to safer ground.',
        body_fil: 'Patuloy ang malakas na ulan sa kabundukan. Ang mga pamilyang nakatira sa ibaba ng dalisdis ay dapat magbantay sa mga bitak, nakahilig na puno at maputik na tubig, at lumipat sa ligtas na lugar.' },
    { h: 40 * 24, type: 'Heat Index', level: 'Information', status: 'Released', barangays: [], channels: ['in_app'], expiresH: 39 * 24,
        title_en: 'Dangerous heat index this afternoon', title_fil: 'Mapanganib na heat index ngayong hapon',
        body_en: 'The heat index may reach 42 degrees Celsius. Drink water often and avoid staying under the sun from 10 in the morning to 4 in the afternoon.',
        body_fil: 'Maaaring umabot sa 42 degrees Celsius ang heat index. Uminom ng tubig nang madalas at iwasang magbilad mula 10 ng umaga hanggang 4 ng hapon.' },
];

function reachFor(barangays, channels, r) {
    const recipients = barangays.length ? total(barangays, () => int(r, 70, 190)) : 5236;
    const reach = {};
    if (channels.includes('in_app')) reach.in_app = recipients;
    if (channels.includes('sms')) reach.sms = Math.round(recipients * 0.82);
    if (channels.includes('email')) reach.email = Math.round(recipients * 0.21);
    return { recipients, reach };
}
function seedAlerts() {
    const r = rng(SEED + 17);
    return ALERT_SPECS.map((s, i) => {
        const created = hoursAgo(s.h + 0.5);
        const sent = s.status !== 'Draft';
        const { recipients, reach } = sent ? reachFor(s.barangays, s.channels, r) : { recipients: 0, reach: {} };
        return {
            id: i + 1, ref: `ALR-${YEAR}-${pad(i + 1, 4)}`, type: s.type, level: s.level, title_fil: s.title_fil, title_en: s.title_en,
            body_fil: s.body_fil, body_en: s.body_en, status: s.status, target_barangays: s.barangays, channels: s.channels,
            created_at: created, published_at: sent ? hoursAgo(s.h) : null, cancelled_at: s.cancelledH ? hoursAgo(s.cancelledH) : null,
            expires_at: s.expiresH !== undefined ? hoursAgo(s.expiresH) : null, recipients, reach,
        };
    }).sort(newestFirst('created_at'));
}
const expired = (a) => !!a.expires_at && ms(a.expires_at) < Date.now();
function alertRow(a) {
    return {
        ref: a.ref, type: a.type, level: a.level, title: { fil: a.title_fil, en: a.title_en }, status: a.status, barangays: a.target_barangays,
        channels: a.channels, published_at: a.published_at, cancelled_at: a.cancelled_at, expires_at: a.expires_at, expired: expired(a),
        recipients: a.recipients, reach: a.reach,
    };
}
function liveAlerts(barangay) {
    return ALR().filter((a) => a.status === 'Released' && !expired(a) && (!barangay || !a.target_barangays.length || a.target_barangays.includes(barangay)))
        .sort(newestFirst('published_at'));
}
function findAlert(ref) {
    const a = ALR().find((x) => x.ref === ref);
    if (!a) fail(404, 'Alert not found.');
    return a;
}

/* ---------- hotlines ---------- */

// Only published numbers (config/pilar.php hotlines) and the national 911.
// Never make up a number for a real office.
const HOTLINE_ROLES = {
    'Pilar MDRRMO': 'Municipal Disaster Risk Reduction and Management Office',
    'Sorsogon Province DRRMO': 'Provincial Disaster Risk Reduction and Management Office',
    'SORECO II': 'Electric cooperative serving Pilar (power interruptions)',
    'Office of Civil Defense V / RDRRMC Bicol': 'Regional Disaster Risk Reduction and Management Council',
};
function seedHotlines() {
    const published = (fixtures.pilar?.hotlines || []).map((h) => {
        const office = String(h.office).replace(/\s*\(.*\)\s*$/, '');
        return [office, HOTLINE_ROLES[office] || null, h.number];
    });
    return [...published, ['National Emergency Hotline', 'Police, fire, medical and rescue (nationwide)', '911']]
        .map(([office, position, contact], i) => ({ id: i + 1, office, position, contact }));
}

/* ---------- vulnerability ---------- */

// barangay, hazards, share of residents exposed, readiness, risk, completeness, days ago, status.
// Population is the 2020 census (barangay_profiles); households ≈ population / 4.6;
// vulnerable ≈ 27 % (children, older persons, PWDs, pregnant women); evacuation
// capacity is the capacity of the centres listed in the barangay.
const VUL_SPECS = [
    ['Dao', ['Typhoon', 'Flooding'], 0.55, 72, 'High', 95, 60, 'Approved'],
    ['Binanuahan', ['Typhoon', 'Flooding'], 0.6, 58, 'High', 80, 64, 'Approved'],
    ['Banuyo', ['Typhoon', 'Flooding', 'Fire'], 0.4, 63, 'High', 90, 70, 'Approved'],
    ['San Antonio (Sapa)', ['Typhoon', 'Flooding'], 0.5, 46, 'Critical', 85, 75, 'Approved'],
    ['Guiron', ['Typhoon', 'Flooding'], 0.55, 44, 'High', 70, 81, 'Approved'],
    ['Mabanate', ['Landslide', 'Typhoon', 'Road Isolation'], 0.35, 41, 'High', 70, 90, 'Approved'],
    ['San Jose', ['Landslide', 'Typhoon', 'Road Isolation'], 0.3, 48, 'High', 75, 95, 'Approved'],
    ['Santa Fe', ['Landslide', 'Typhoon', 'Fire'], 0.25, 59, 'Moderate', 75, 100, 'Approved'],
    ['Putiao', ['Flooding', 'Flash Flood', 'Typhoon'], 0.35, 66, 'High', 80, 110, 'Approved'],
    ['Marifosque', ['Typhoon', 'Flooding'], 0.3, 70, 'Moderate', 75, 115, 'Approved'],
    ['San Rafael', ['Flooding', 'Typhoon', 'Drought'], 0.3, 55, 'Moderate', 70, 120, 'Draft'],
    ['Lungib', ['Typhoon', 'Fire'], 0.2, 61, 'Moderate', 65, 130, 'Approved'],
    ['Sacnangan', ['Landslide', 'Road Isolation', 'Drought'], 0.2, 38, 'Low', 55, 140, 'Draft'],
    ['Del Rosario', ['Typhoon', 'Fire'], 0.12, 70, 'Low', 70, 150, 'Approved'],
    ['Lourdes', ['Typhoon', 'Landslide'], 0.15, 74, 'Low', 80, 160, 'Draft'],
];
const centreCapacity = (barangay) => CENTER_SPECS.filter((c) => c[1] === barangay).reduce((n, c) => n + c[3], 0);

function seedVulnerability() {
    const r = rng(SEED + 19);
    return VUL_SPECS.map((s, i) => {
        const assessed = daysAgo(s[6], r);
        const focal = person(r);
        const population = populationOf(s[0]);
        return {
            id: i + 1, ref: `VUL-${YEAR}-${pad(i + 1, 4)}`, barangay: s[0], population, households: Math.round(population / 4.6),
            vulnerable: Math.round(population * (0.25 + r() * 0.04)), hazards: s[1], exposed: Math.round(population * s[2]),
            evac_cap: centreCapacity(s[0]), readiness_score: s[3], risk_level: s[4], completeness: s[5], last_assessed: dateOnly(assessed),
            focal: `${focal.name} (BDRRMC focal)`, notes: s[7] === 'Draft' ? 'Draft from the barangay; awaiting the MDRRMO review.' : null,
            status: s[7], approved_at: s[7] === 'Approved' ? addMinutes(assessed, int(r, 600, 9000)) : null,
        };
    });
}
function vulRow(v) {
    const { id, ...row } = v;
    return row;
}
function deriveRisk(v) {
    const ratio = v.population ? (Number(v.exposed) || 0) / Number(v.population) : 0;
    const score = ratio * 100 + (v.hazards || []).length * 6 - (Number(v.readiness_score) || 0) * 0.3;
    return score > 45 ? 'Critical' : score > 25 ? 'High' : score > 10 ? 'Moderate' : 'Low';
}

/* ---------- casualties (Missing Persons) ---------- */

const OPENING = { missing: 'Missing', injured: 'Injured', deceased: 'Deceased', unidentified: 'Unidentified' };
const MOVES = {
    missing: { Missing: ['Found safe', 'Found injured', 'Found deceased'], 'Found safe': ['Closed'], 'Found injured': ['Closed'], 'Found deceased': ['Closed'] },
    injured: { Injured: ['Died of injuries', 'Closed'], 'Died of injuries': ['Closed'] },
    deceased: { Deceased: ['Closed'] },
    unidentified: { Unidentified: ['Identified'], Identified: ['Closed'] },
};
const FOUND = ['Found safe', 'Found injured', 'Found deceased'];
const BASES = {
    dead: ['Death certificate from the MHO', 'Death certificate from a hospital or the DOH'],
    injured: ['Rural Health Unit record', 'Hospital record', 'DOH report'],
    missing: ['PNP report', 'MDM missing persons form'],
    safe: ['PNP report', 'Barangay report', 'Family'],
};
const RESTRICTED = ['injury', 'treatment', 'remains_location', 'remains_ref', 'released_to', 'released_at', 'death_registry_no', 'kin_name', 'kin_relation', 'kin_contact', 'post_consent_by'];
const CASE_FIELDS = [
    'name', 'sex', 'age', 'barangay', 'description', 'last_seen_place', 'last_seen_at', 'home_scope', 'home_address', 'home_town', 'home_province',
    'place_scope', 'place_barangay', 'place_town', 'place_province', 'place_detail', 'occurred_at', 'cause', 'injury', 'treatment',
    'remains_location', 'remains_ref', 'released_to', 'released_at', 'death_registry_no', 'kin_name', 'kin_relation', 'kin_contact', 'source',
];

function categoryOf(kind, status, current = null) {
    if (status === 'Missing') return 'missing';
    if (status === 'Found safe') return 'safe';
    if (['Found injured', 'Injured'].includes(status)) return 'injured';
    if (['Found deceased', 'Died of injuries', 'Deceased', 'Unidentified', 'Identified'].includes(status)) return 'dead';
    return current ?? (kind === 'missing' ? 'missing' : kind === 'injured' ? 'injured' : 'dead');
}
const outcomeOf = (p) => p.outcome ?? categoryOf(p.kind, p.status);
const livesOf = (p) => p.home_scope ?? (p.registry_ref ? 'pilar' : null);
const whenOf = (p) => p.occurred_at || p.last_seen_at || p.recorded_at;

// inc: incident index; when: hours ago; home: barangay in Pilar, or { town, province }.
const CASE_SPECS = [
    { inc: 6, kind: 'missing', status: 'Missing', sex: 'Male', age: 47, home: 'Guiron', place: 'Guiron', detail: 'Fishing grounds in Pilar Bay off Guiron', seen: 40, recorded: 15, cause: 'Went out fishing before the storm warning', source: 'Wife, through the barangay', kin: 'Wife', description: 'Wearing a yellow raincoat; small blue and white banca with no engine.' },
    { inc: 1, kind: 'missing', status: 'Found safe', sex: 'Female', age: 14, home: 'Binanuahan', place: 'Binanuahan', detail: 'Purok 2, along the bay front', seen: 27, recorded: 26, found: 21, foundPlace: 'Binanuahan Elementary School (evacuation centre)', validated: ['Barangay report', 'Brgy. Captain'], source: 'Mother', kin: 'Mother' },
    { inc: 0, kind: 'injured', status: 'Injured', sex: 'Male', age: 35, home: 'Dao', place: 'Dao', detail: 'Purok 1 (bay front)', occurred: 29, recorded: 24, cause: 'Hit by debris during the storm surge', injury: 'Deep cut on the left leg', treatment: 'Sutured at RHU Pilar and sent home', validated: ['Rural Health Unit record', `RHU ${YEAR}-114`], source: 'RHU Pilar', kin: 'Spouse' },
    { inc: 0, kind: 'deceased', status: 'Deceased', sex: 'Male', age: 68, home: 'Dao', place: 'Dao', detail: 'Purok 2, inside his house', occurred: 29, recorded: 22, cause: 'Drowning', remains: ['Funeral home, Poblacion', 'B-01'], released: ['Family (son)', 10], registry: `${YEAR}-087`, validated: ['Death certificate from the MHO', `MHO ${YEAR}-087`], source: 'PNP Pilar', kin: 'Son' },
    { inc: 0, kind: 'unidentified', status: 'Unidentified', sex: 'Male', age: null, home: null, place: 'Dao', detail: 'Bay front near the fish landing', occurred: 8, recorded: 7, cause: 'Found on the shore after the surge', remains: ['RHU Pilar morgue', 'B-02'], source: 'Coast Guard Sub-Station Pilar', description: 'Adult male, about 40 to 50 years old, wearing a blue raincoat.' },
    { inc: 3, kind: 'missing', status: 'Missing', sex: 'Female', age: 52, home: 'Mabanate', place: 'Mabanate', detail: 'Purok 6, below the slope', seen: 23, recorded: 21, cause: 'House near the landslide; not seen since', source: 'Neighbour, through the BDRRMC', kin: 'Daughter' },
    { inc: 9, kind: 'injured', status: 'Injured', sex: 'Female', age: 74, home: 'Dao', place: 'Marifosque', detail: 'Pilar National Comprehensive High School (evacuation centre)', occurred: 6, recorded: 5, cause: 'Chest pain at the evacuation centre', injury: 'Suspected heart attack', treatment: 'Brought to the provincial hospital', source: 'RHU Pilar', kin: 'Son' },
    { inc: 12, kind: 'injured', status: 'Died of injuries', sex: 'Male', age: 23, home: 'Del Rosario', place: 'Del Rosario', detail: 'Curve near the barangay hall', occurred: 9 * 24, recorded: 9 * 24 - 2, cause: 'Motorcycle collision', injury: 'Head injury', treatment: 'Provincial hospital; died the next day', registry: `${YEAR}-071`, validated: ['Death certificate from a hospital or the DOH', `DOH ${YEAR}-0412`], source: 'PNP Pilar', kin: 'Father' },
    { inc: 12, kind: 'injured', status: 'Closed', outcome: 'injured', sex: 'Male', age: 31, home: { town: 'Castilla', province: 'Sorsogon' }, place: 'Del Rosario', detail: 'Curve near the barangay hall', occurred: 9 * 24, recorded: 9 * 24 - 2, closed: 6 * 24, cause: 'Tricycle collision', injury: 'Fractured right arm', treatment: 'Provincial hospital; discharged', validated: ['Hospital record', `SPH ${YEAR}-2231`], source: 'PNP Pilar', kin: 'Wife' },
    { inc: 13, kind: 'injured', status: 'Closed', outcome: 'injured', sex: 'Female', age: 41, home: 'Santa Fe', place: 'Santa Fe', detail: 'Purok 2', occurred: 18 * 24, recorded: 18 * 24 - 1, closed: 12 * 24, cause: 'House fire', injury: 'Second-degree burns on both hands', treatment: 'Treated at RHU Pilar', validated: ['Rural Health Unit record', `RHU ${YEAR}-098`], source: 'BFP Pilar', kin: 'Husband' },
    { inc: null, kind: 'injured', status: 'Injured', sex: 'Male', age: 29, home: 'Banuyo', placeOutside: { town: 'Donsol', province: 'Sorsogon', detail: 'Fish port' }, occurred: 26, recorded: 20, cause: 'Fell while securing a boat during the typhoon', injury: 'Sprained back', treatment: 'Donsol RHU', source: 'Family' },
];

function seedMissing() {
    const r = rng(SEED + 23);
    let resident = 18401;
    return CASE_SPECS.map((s, i) => {
        const sex = s.sex;
        const first = pick(r, sex === 'Female' ? FIRST_NAMES_F : FIRST_NAMES_M);
        const middle = pick(r, SURNAMES);
        const last = pick(r, SURNAMES.filter((x) => x !== middle));
        const name = s.kind === 'unidentified' ? null : fullName(first, middle, last);
        const inPilar = typeof s.home === 'string';
        const recorded = hoursAgo(s.recorded);
        const status = s.status;
        const opening = OPENING[s.kind];
        const history = [{ verb: 'record', from: null, to: opening, note: null, by: STAFF[i % STAFF.length], at: recorded }];
        if (status !== opening) {
            if (s.kind === 'missing' && FOUND.includes(status)) history.push({ verb: 'status', from: opening, to: status, note: s.foundPlace ? `Found at ${s.foundPlace}.` : null, by: STAFF[(i + 1) % STAFF.length], at: hoursAgo(s.found ?? s.recorded - 1) });
            if (status === 'Died of injuries') history.push({ verb: 'status', from: opening, to: status, note: null, by: STAFF[(i + 1) % STAFF.length], at: hoursAgo(s.recorded - 20) });
            if (status === 'Closed') history.push({ verb: 'status', from: opening, to: status, note: 'Recovered; case closed.', by: STAFF[(i + 1) % STAFF.length], at: hoursAgo(s.closed) });
        }
        const validatedAt = s.validated ? hoursAgo(Math.max(1, (s.closed ?? s.recorded) - 2)) : null;
        if (s.validated) history.push({ verb: 'validation', from: 'For validation', to: 'Validated', note: s.validated.join(' · '), by: STAFF[(i + 2) % STAFF.length], at: validatedAt });
        return {
            ref: `MPR-${YEAR}-${pad(i + 1, 4)}`, kind: s.kind, status, outcome: s.outcome ?? categoryOf(s.kind, status),
            name, sex, age: s.age, barangay: inPilar ? s.home : null, registry_ref: inPilar && r() < 0.7 ? `RES-PIL-${pad(resident++, 6)}` : null,
            description: s.description ?? null, last_seen_place: s.seen ? `${s.detail}, Brgy. ${s.place}` : null, last_seen_at: s.seen ? hoursAgo(s.seen) : null,
            found_place: s.foundPlace ?? null, found_at: s.found ? hoursAgo(s.found) : null, outcome_note: null, assigned_name: null,
            home_scope: inPilar ? 'pilar' : (s.home ? 'outside' : null), home_address: inPilar ? `Purok ${int(r, 1, 7)}` : null,
            home_town: s.home && !inPilar ? s.home.town : null, home_province: s.home && !inPilar ? s.home.province : null,
            place_scope: s.placeOutside ? 'outside' : 'pilar', place_barangay: s.placeOutside ? null : s.place,
            place_town: s.placeOutside?.town ?? null, place_province: s.placeOutside?.province ?? null, place_detail: s.placeOutside?.detail ?? s.detail ?? null,
            occurred_at: s.occurred ? hoursAgo(s.occurred) : null, cause: s.cause ?? null, source: s.source ?? null,
            validation: s.validated ? 'Validated' : 'For validation', validated_at: validatedAt, validated_by: s.validated ? STAFF[(i + 2) % STAFF.length] : null,
            validation_basis: s.validated?.[0] ?? null, validation_note: s.validated?.[1] ?? null,
            post_consent_at: null, post_consent_by: null, incident_ref: s.inc === null ? null : incRef(s.inc),
            recorded_at: recorded, updated_at: history[history.length - 1].at, closed_at: s.closed ? hoursAgo(s.closed) : null,
            injury: s.injury ?? null, treatment: s.treatment ?? null, remains_location: s.remains?.[0] ?? null, remains_ref: s.remains?.[1] ?? null,
            released_to: s.released?.[0] ?? null, released_at: s.released ? hoursAgo(s.released[1]) : null, death_registry_no: s.registry ?? null,
            kin_name: s.kin ? fullName(pick(r, s.kin === 'Wife' || s.kin === 'Mother' || s.kin === 'Daughter' ? FIRST_NAMES_F : FIRST_NAMES_M), pick(r, SURNAMES), last) : null,
            kin_relation: s.kin ?? null, kin_contact: s.kin ? mobile(r) : null, history, announcements: [],
        };
    }).sort(newestFirst('recorded_at'));
}

function addressOf(p) {
    if (p.home_scope === 'outside') return [p.home_address, p.home_town, p.home_province].filter(Boolean).join(', ') || null;
    if (livesOf(p) === 'pilar') return [p.home_address, p.barangay ? `Brgy. ${p.barangay}` : null, TOWN, PROVINCE].filter(Boolean).join(', ') || null;
    return null;
}
function caseRow(p) {
    const full = can('sakuna_missing', 'edit');
    const category = outcomeOf(p);
    const inc = p.incident_ref ? INC().find((i) => i.ref === p.incident_ref) : null;
    const row = {
        ref: p.ref, kind: p.kind, status: p.status, category, counted: p.place_scope !== 'outside', next_statuses: MOVES[p.kind]?.[p.status] || [],
        name: p.name, sex: p.sex, age: p.age, barangay: p.barangay, registry_ref: p.registry_ref, description: p.description,
        last_seen_place: p.last_seen_place, last_seen_at: p.last_seen_at, found_place: p.found_place, found_at: p.found_at, outcome_note: p.outcome_note,
        assigned_to: p.assigned_name ?? null,
        lives: { scope: livesOf(p), address: p.home_address, town: p.home_town, province: p.home_province, label: addressOf(p) },
        happened: { scope: p.place_scope || 'pilar', barangay: p.place_barangay, town: p.place_town, province: p.place_province, detail: p.place_detail },
        occurred_at: p.occurred_at, cause: p.cause, source: p.source, validation: p.validation || 'For validation', validated_at: p.validated_at,
        validated_by: p.validated_by, validation_basis: p.validation_basis, validation_note: p.validation_note, validation_bases: BASES[category] || [],
        post_consent: !!p.post_consent_at, post_consent_at: p.post_consent_at,
        incident: inc ? { ref: inc.ref, title: inc.title, type: inc.type, barangay: inc.barangay } : null,
        recorded_at: p.recorded_at, updated_at: p.updated_at, closed_at: p.closed_at, restricted: !full,
    };
    RESTRICTED.forEach((k) => { row[k] = full ? (p[k] ?? null) : null; });
    return row;
}
function caseDetail(p) {
    return { ...caseRow(p), announcements: p.announcements || [], history: p.history || [] };
}
function findCase(ref) {
    const p = CAS().find((x) => x.ref === ref);
    if (!p || !(inScope(p.barangay) || inScope(p.place_barangay))) fail(404, 'Case not found.');
    return p;
}
function applyCase(p, body) {
    CASE_FIELDS.forEach((k) => {
        if (!(k in body)) return;
        p[k] = k === 'age' ? numOrNull(body.age) : orNull(body[k]);
    });
    if ('individual_ref' in body) p.registry_ref = orNull(body.individual_ref);
    if (!p.name && p.registry_ref && p.kind !== 'unidentified') p.name = p.registry_ref;
}
function casesFiltered(q) {
    let rows = CAS().filter((p) => inScope(p.barangay) || inScope(p.place_barangay));
    if (q.incident) rows = rows.filter((p) => p.incident_ref === q.incident);
    if (q.barangay) rows = rows.filter((p) => p.barangay === q.barangay || p.place_barangay === q.barangay);
    if (q.from) rows = rows.filter((p) => localDay(whenOf(p)) >= q.from);
    if (q.to) rows = rows.filter((p) => localDay(whenOf(p)) <= q.to);
    if (q.category) rows = rows.filter((p) => outcomeOf(p) === q.category);
    if (q.validation) rows = rows.filter((p) => (p.validation || 'For validation') === q.validation);
    if (q.lives) rows = rows.filter((p) => (livesOf(p) ?? 'unknown') === q.lives);
    if (q.happened) rows = rows.filter((p) => (p.place_scope || 'pilar') === q.happened);
    if (q.status) rows = rows.filter((p) => p.status === q.status);
    if (q.kind) rows = rows.filter((p) => p.kind === q.kind);
    const s = norm(q.q ?? q.search);
    if (s) rows = rows.filter((p) => [p.name, p.ref, p.incident_ref, p.description, p.registry_ref].some((v) => norm(v).includes(s)));
    return rows;
}
function recordCase(body, incidentRef) {
    if (!OPENING[body.kind]) fail(422, 'Choose what happened to the person.', { kind: ['Required.'] });
    if (body.kind !== 'unidentified' && blank(body.name) && blank(body.individual_ref)) refuse(422, 'NAME_REQUIRED', 'Give the name, or choose the resident from the registry.');
    const inc = incidentRef ? INC().find((i) => i.ref === incidentRef) : null;
    if (incidentRef && !inc) fail(404, 'Incident not found.');
    const rows = CAS();
    const now = nowIso();
    const status = OPENING[body.kind];
    const p = {
        ref: yearRef(rows, 'MPR'), kind: body.kind, status, outcome: categoryOf(body.kind, status), validation: 'For validation',
        incident_ref: inc?.ref ?? null, registry_ref: null, recorded_at: now, updated_at: now, closed_at: null, found_at: null, found_place: null,
        validated_at: null, validated_by: null, validation_basis: null, validation_note: null, post_consent_at: null, post_consent_by: null,
        place_scope: 'pilar', history: [{ verb: 'record', from: null, to: status, note: orNull(body.note), by: me().name, at: now }], announcements: [],
    };
    applyCase(p, body);
    rows.unshift(p);
    persist('sakuna_missing');
    return { data: caseRow(p) };
}
function missingSummary(rows) {
    const people = (set) => new Set(set.map((p) => p.registry_ref || p.ref)).size;
    const here = rows.filter((p) => p.place_scope !== 'outside');
    const hurtKilledMissing = (p) => ['dead', 'injured', 'missing'].includes(outcomeOf(p));
    const counted = here.filter(hurtKilledMissing);
    const elsewhere = rows.filter((p) => p.place_scope === 'outside' && hurtKilledMissing(p));
    const cat = (c) => here.filter((p) => outcomeOf(p) === c);
    const ageGroup = (a) => (a === null || a === undefined ? null : a <= 2 ? '0-2' : a <= 5 ? '3-5' : a <= 12 ? '6-12' : a <= 17 ? '13-17' : a <= 59 ? '18-59' : '60+');
    const bySexAge = {};
    ['Male', 'Female', 'Unknown'].forEach((sex) => {
        const ofSex = counted.filter((p) => (p.sex || 'Unknown') === sex);
        bySexAge[sex] = {};
        ['0-2', '3-5', '6-12', '13-17', '18-59', '60+'].forEach((g) => { bySexAge[sex][g] = people(ofSex.filter((p) => ageGroup(p.age) === g)); });
        bySexAge[sex]['Unknown age'] = people(ofSex.filter((p) => p.age === null || p.age === undefined));
    });
    const casualties = {};
    ['dead', 'injured', 'missing'].forEach((c) => {
        casualties[c] = { validated: people(cat(c).filter((p) => p.validation === 'Validated')), for_validation: people(cat(c).filter((p) => p.validation !== 'Validated')), total: people(cat(c)) };
    });
    casualties.safe = people(cat('safe'));
    return {
        active: people(rows.filter((p) => ['Missing', 'Unidentified'].includes(p.status))),
        missing: people(rows.filter((p) => p.kind === 'missing' && p.status === 'Missing')),
        unidentified: people(rows.filter((p) => p.kind === 'unidentified' && p.status === 'Unidentified')),
        recent: people(rows.filter((p) => ms(p.recorded_at) >= Date.now() - 7 * 864e5)),
        found: people(rows.filter((p) => p.kind === 'missing' && p.found_at)),
        found_deceased: people(rows.filter((p) => outcomeOf(p) === 'dead' && p.kind !== 'injured' && (p.kind !== 'missing' || p.found_at))),
        closed: people(rows.filter((p) => p.status === 'Closed')),
        cases: rows.length,
        casualties,
        for_validation: people(counted.filter((p) => p.validation !== 'Validated')),
        by_sex_age: bySexAge,
        lives: { pilar: people(counted.filter((p) => livesOf(p) === 'pilar')), outside: people(counted.filter((p) => livesOf(p) === 'outside')), unknown: people(counted.filter((p) => !livesOf(p))) },
        happened: { pilar: people(counted), outside: people(elsewhere) },
        elsewhere: { dead: people(elsewhere.filter((p) => outcomeOf(p) === 'dead')), injured: people(elsewhere.filter((p) => outcomeOf(p) === 'injured')), missing: people(elsewhere.filter((p) => outcomeOf(p) === 'missing')), total: people(elsewhere) },
    };
}

/* ---------- BDRRMC capture forms ---------- */

const BRACKETS = ['pre03', 'pre46', 'ch712', 'yth1317', 'ad1859', 'sc60'];
const BRACKET_LABELS = { pre03: '0-3 yrs', pre46: '4-6 yrs', ch712: '7-12 yrs', yth1317: '13-17 yrs', ad1859: '18-59 yrs', sc60: '60 and over' };
const bracketOf = (age) => (age <= 3 ? 'pre03' : age <= 6 ? 'pre46' : age <= 12 ? 'ch712' : age <= 17 ? 'yth1317' : age <= 59 ? 'ad1859' : 'sc60');
const cols = (...specs) => specs.map((s) => { const i = s.indexOf(':'); return { key: s.slice(0, i), label: s.slice(i + 1) }; });

const FORM_DEFS = [
    { key: 'evacuees', name: 'Profile of Evacuees Inside the Evacuation Center', code: 'Dromic Form 1.2', desc: 'The families inside one evacuation centre, by age bracket and sex.',
        columns: cols('purok:Purok', 'hh:HH No.', 'head:Name of Family Head', ...BRACKETS.flatMap((b) => [`${b}m:${BRACKET_LABELS[b]} (M)`, `${b}f:${BRACKET_LABELS[b]} (F)`]), 'assist:Assistance Needed') },
    { key: 'human-housing', name: '"Human, Housing & Flooding" Calamity/Damages Capture and Assessment Form', code: 'BDRRMC Capture Form', desc: 'Casualties, missing and rescued persons, and damage to houses, by household.',
        columns: cols('hh:HH No.', 'head:Household Head', 'deps:Dependents', 'cas_m:Casualties (M)', 'cas_f:Casualties (F)', 'miss_m:Missing (M)', 'miss_f:Missing (F)', 'resc_m:Rescued (M)', 'resc_f:Rescued (F)',
            'roof_slight_nipa:Roof, slight (nipa)', 'roof_slight_gi:Roof, slight (G.I.)', 'roof_partial_nipa:Roof, partial (nipa)', 'roof_partial_gi:Roof, partial (G.I.)', 'roof_total_nipa:Roof, total (nipa)', 'roof_total_gi:Roof, total (G.I.)',
            'wall_partial:Wall, partial', 'wall_total:Wall, total', 'other_partial:Other, partial', 'other_total:Other, total', 'flood_height:Flood Height', 'est_damage:Estimated Damage (PHP)') },
    { key: 'agriculture', name: '"Agricultural Crops & Livestock" Calamity Damages Captured Assessment Form', code: 'BDRRMC Capture Form', desc: 'Crops and livestock lost, by owner.',
        columns: cols('hh:HH No.', 'owner:Owner', 'livestock_type:Livestock', 'heads:Heads', 'age:Age', 'crop:Crop', 'stage:Stage', 'area_recoverable:Area Recoverable (ha)', 'area_unrecoverable:Area Unrecoverable (ha)', 'product:Product', 'metric_tons:Metric Tons') },
    { key: 'fishing', name: '"Fishing" Calamity Damages Captured Assessment Form', code: 'BDRRMC Capture Form', desc: 'Boats and fishing gear damaged, by owner.',
        columns: cols('hh:HH No.', 'owner:Owner', 'qty:Quantity', 'gear:Boat / Gear', 'damage:Damage', 'est_damage:Estimated Damage (PHP)') },
    { key: 'business', name: '"Business" Calamity Damages Captured Assessment Form', code: 'BDRRMC Capture Form', desc: 'Damage to businesses, by establishment.',
        columns: cols('code:Code', 'owner:Owner', 'establishment:Establishment', 'type:Type', 'workers:Workers', 'merch:Merchandise', 'equip:Equipment', 'struct:Structure', 'flood_height:Flood Height', 'est_damage:Estimated Damage (PHP)') },
    { key: 'rds', name: 'Relief Distribution Sheet', code: 'RDS', desc: 'Relief given out, by beneficiary.',
        columns: cols('hh:HH No.', 'beneficiary:Beneficiary', 'deps:Dependents', 'kind:Kind of Relief', 'qty:Quantity') },
];

function evacueeDraft(center, asOfValue) {
    const asOf = asOfValue ? new Date(asOfValue) : new Date();
    const fams = EVAC().filter((f) => f.status === 'Processing' && f.center_ref === center.ref && ms(f.checked_in) <= asOf.getTime())
        .sort((a, b) => ms(a.checked_in) - ms(b.checked_in));
    const rows = [];
    const sources = [];
    fams.forEach((f) => {
        const row = { purok: String(f.purok || '').replace(/^Purok\s*/i, ''), hh: f.hh_code || '', head: f.head_name };
        BRACKETS.forEach((b) => { row[`${b}m`] = ''; row[`${b}f`] = ''; });
        let m = 0;
        let w = 0;
        f.members.forEach((x) => {
            if (x.age === null || x.age === undefined || !x.sex) return;
            const key = bracketOf(x.age) + (x.sex === 'Male' ? 'm' : 'f');
            row[key] = (Number(row[key]) || 0) + 1;
            if (x.sex === 'Male') m += 1; else w += 1;
        });
        row.assist = [...new Set(f.members.flatMap((x) => x.needs || []))].join(', ');
        rows.push(row);
        sources.push({
            ref: f.ref, status: f.status, headcount: f.member_count, classified: m + w, unclassified: Math.max(0, f.member_count - m - w),
            totals: { m, f: w, all: m + w }, hh_source: f.hh_code ? 'registry' : null, household_ref: f.household_ref, sitio: f.sitio,
            home_barangay: f.barangay, head: { state: 'identified', method: 'marked' }, warnings: [],
        });
    });
    const sizes = { lt5: 0, eq5: 0, gt5: 0 };
    sources.forEach((s) => { sizes[s.headcount < 5 ? 'lt5' : s.headcount === 5 ? 'eq5' : 'gt5'] += 1; });
    const tm = total(sources, (s) => s.totals.m);
    const tf = total(sources, (s) => s.totals.f);
    const stamp = localStamp(asOf);
    return {
        form: 'evacuees', rules_version: 1, generated_at: nowIso(), params: { center: center.ref, as_of: stamp },
        header: { region: 'Region V', barangay: center.barangay, evacuation_center: center.name, address: center.address, as_of: stamp },
        rows, sources,
        summary: {
            families: rows.length, headcount: total(sources, (s) => s.headcount), classified: tm + tf, unclassified: total(sources, (s) => s.unclassified),
            total_m: tm, total_f: tf, conflicts: 0, rows_with_warnings: 0, family_sizes: sizes, five_member_rule: 'unresolved', provisional: sizes.eq5 > 0,
        },
        warnings: sizes.eq5 > 0 ? [{ level: 'warning', code: 'five_member_rule_unresolved', message: `${sizes.eq5} ${sizes.eq5 === 1 ? 'family has' : 'families have'} exactly five members. The form does not say whether they belong with fewer or more than five; they are counted on their own until the LGU confirms, and the report is provisional.` }] : [],
    };
}
function rdsDraft({ operation, barangay, date = null, center = null }) {
    const list = REL().filter((d) => d.operation === operation && d.barangay === barangay && (!date || localDay(d.distributed_at || d.created_at) === date) && (!center || d.center_ref === center))
        .sort((a, b) => ms(a.created_at) - ms(b.created_at));
    const rows = list.map((d) => {
        const fam = d.evacuee_ref ? EVAC().find((f) => f.ref === d.evacuee_ref) : null;
        return { hh: fam?.hh_code || '', beneficiary: d.beneficiary_name, deps: fam ? Math.max(0, fam.member_count - 1) : '', kind: d.item, qty: `${d.quantity}${d.unit ? ` ${d.unit}` : ''}` };
    });
    const sources = list.map((d) => ({ ref: d.ref, warnings: d.status === 'Released' ? [] : [{ level: 'warning', code: 'not_released', message: `${d.ref} is recorded but not yet marked released.` }] }));
    const centres = [...new Set(list.map((d) => centerName(d.center_ref)).filter(Boolean))];
    const days = [...new Set(list.map((d) => d.distributed_at).filter(Boolean).map(localDay))];
    return {
        form: 'rds', rules_version: 1, generated_at: nowIso(), params: { operation, barangay, date, center },
        header: { region: 'Region V', province: PROVINCE, municipality: TOWN, barangay, evacuation_center: centres.length === 1 ? centres[0] : '', distribution_date: date || (days.length === 1 ? days[0] : ''), distributed_by: null },
        rows, sources,
        summary: {
            rows: rows.length, beneficiaries: new Set(rows.map((x) => norm(x.beneficiary))).size, not_released: list.filter((d) => d.status !== 'Released').length,
            outside_center: list.filter((d) => !d.center_ref).length, rows_with_warnings: sources.filter((s) => s.warnings.length).length,
        },
        warnings: [],
    };
}

function seedSubmissions() {
    const r = rng(SEED + 31);
    const clerk = () => { const p = person(r); return p.name; };
    const center = CEN().find((c) => c.ref === 'EVC-002');
    const evac = evacueeDraft(center, hoursAgo(14));
    const rds = rdsDraft({ operation: OP1, barangay: 'Dao' });
    const meta = (extra) => ({ prepared_by: clerk(), consolidated_by: clerk(), noted_by: clerk(), region: 'Region V', disaster: EVENT, ...extra });
    const housing = [
        { hh: 'HH-PIL-03401', head: 'Romeo B. Lagarde', deps: '4', cas_m: '', cas_f: '', miss_m: '', miss_f: '', resc_m: '1', resc_f: '2', roof_slight_nipa: '', roof_slight_gi: '', roof_partial_nipa: '', roof_partial_gi: '1', roof_total_nipa: '', roof_total_gi: '', wall_partial: '1', wall_total: '', other_partial: '', other_total: '', flood_height: '1.2 m', est_damage: '45000' },
        { hh: 'HH-PIL-03408', head: 'Nenita G. Dioneda', deps: '3', cas_m: '', cas_f: '', miss_m: '', miss_f: '', resc_m: '', resc_f: '', roof_slight_nipa: '', roof_slight_gi: '', roof_partial_nipa: '', roof_partial_gi: '', roof_total_nipa: '1', roof_total_gi: '', wall_partial: '', wall_total: '1', other_partial: '', other_total: '', flood_height: '1.5 m', est_damage: '80000' },
        { hh: '', head: 'Danilo F. Habla', deps: '5', cas_m: '1', cas_f: '', miss_m: '', miss_f: '', resc_m: '', resc_f: '', roof_slight_nipa: '', roof_slight_gi: '1', roof_partial_nipa: '', roof_partial_gi: '', roof_total_nipa: '', roof_total_gi: '', wall_partial: '', wall_total: '', other_partial: '1', other_total: '', flood_height: '0.9 m', est_damage: '25000' },
        { hh: 'HH-PIL-03411', head: 'Rowena E. Gamba', deps: '2', cas_m: '', cas_f: '', miss_m: '', miss_f: '', resc_m: '', resc_f: '1', roof_slight_nipa: '', roof_slight_gi: '', roof_partial_nipa: '1', roof_partial_gi: '', roof_total_nipa: '', roof_total_gi: '', wall_partial: '1', wall_total: '', other_partial: '', other_total: '', flood_height: '1.1 m', est_damage: '38000' },
    ];
    const fishing = [
        { hh: 'HH-PIL-03405', owner: 'Ernesto L. Berdin', qty: '1', gear: 'Non-motorized banca', damage: 'Totally damaged', est_damage: '18000' },
        { hh: '', owner: 'Jose M. Furio', qty: '1', gear: 'Motorized banca (5 hp)', damage: 'Hull cracked; engine flooded', est_damage: '42000' },
        { hh: 'HH-PIL-03415', owner: 'Ramon D. Lucañas', qty: '3', gear: 'Gill nets', damage: 'Lost at sea', est_damage: '9000' },
        { hh: '', owner: 'Alvin G. Gerona', qty: '2', gear: 'Mud-crab pens (bamboo)', damage: 'Washed out', est_damage: '12000' },
    ];
    const def = (key) => ({ columns: FORM_DEFS.find((f) => f.key === key).columns });
    return [
        { ref: `BDF-${YEAR}-0001`, form: 'human-housing', barangay: 'Dao', period: EVENT, rows: housing, meta: meta({ date: localDay(hoursAgo(12)), purok: 'Purok 1', occurred_on: localDay(hoursAgo(30)), definition: def('human-housing') }), status: 'Approved', submitted_by: clerk(), submitted_at: hoursAgo(12), approved_by: STAFF[0], approved_at: hoursAgo(8) },
        { ref: `BDF-${YEAR}-0002`, form: 'evacuees', barangay: 'Marifosque', period: EVENT, rows: evac.rows.slice(0, 10), meta: meta({ as_of: evac.params.as_of, address: center.address, evacuation_center: center.name, date: localDay(hoursAgo(13)), summary: { headcount: total(evac.sources.slice(0, 10), (s) => s.headcount), grand_total: total(evac.sources.slice(0, 10), (s) => s.classified) }, provisional: false, definition: def('evacuees') }), status: 'Submitted', submitted_by: clerk(), submitted_at: hoursAgo(13), approved_by: null, approved_at: null },
        { ref: `BDF-${YEAR}-0003`, form: 'fishing', barangay: 'Guiron', period: EVENT, rows: fishing, meta: meta({ date: localDay(hoursAgo(9)), purok: 'Purok 5', definition: def('fishing') }), status: 'Submitted', submitted_by: clerk(), submitted_at: hoursAgo(9), approved_by: null, approved_at: null },
        { ref: `BDF-${YEAR}-0004`, form: 'rds', barangay: 'Dao', period: EVENT, rows: rds.rows.slice(0, 18), meta: meta({ province: PROVINCE, municipality: TOWN, distribution_date: rds.header.distribution_date || localDay(hoursAgo(14)), evacuation_center: 'Pilar I Central School', date: localDay(hoursAgo(6)), definition: def('rds') }), status: 'Submitted', submitted_by: clerk(), submitted_at: hoursAgo(6), approved_by: null, approved_at: null },
    ].reverse();
}
function submissionRow(s) {
    const mine = s.submitted_by === me().name;
    return {
        ref: s.ref, form: s.form, barangay: s.barangay, period: s.period, rows: s.rows, row_count: (s.rows || []).length, meta: s.meta, status: s.status,
        submitted_by: s.submitted_by, submitted_at: s.submitted_at, approved_by: s.approved_by, approved_at: s.approved_at,
        submitted_by_me: mine, can_approve: !mine && s.status === 'Submitted' && can('sakuna_damage', 'approve'),
    };
}

/* ---------- livelihood exposure and registered people ---------- */

let livelihoodRows = null;
function livelihoodModel() {
    if (livelihoodRows) return livelihoodRows;
    const r = rng(SEED + 37);
    const rows = [];
    BARANGAYS.forEach((b) => {
        const coastal = COASTAL.has(b);
        // Residents profiled in the barangay: half to four-fifths of its 2020 population.
        const base = Math.round(populationOf(b) * (0.5 + r() * 0.3)) || int(r, 300, 900);
        const risk = coastal ? { High: 0.42, Medium: 0.3, Low: 0.16, 'not recorded': 0.12 } : { High: 0.08, Medium: 0.22, Low: 0.5, 'not recorded': 0.2 };
        const weights = Object.entries(LV_WEIGHTS).map(([code, w]) => [code, w * (code === 'C-2' ? (coastal ? 2.4 : 0.15) : code === 'C-1' ? (coastal ? 0.7 : 1.5) : 1) * (0.7 + r() * 0.6)]);
        const sumW = weights.reduce((s, [, w]) => s + w, 0);
        weights.forEach(([code, w]) => {
            const people = Math.round((base * w) / sumW);
            Object.entries(risk).forEach(([level, share]) => {
                const n = Math.round(people * share);
                if (n > 0) rows.push({ barangay: b, code, risk: level, residents: n });
            });
        });
        rows.push({ barangay: b, code: null, risk: null, residents: Math.round(base * (0.12 + r() * 0.1)) });
    });
    livelihoodRows = rows;
    return rows;
}

const PEOPLE_KINDS = { farmer: ['C-1'], fisherfolk: ['C-2'], business: ['B-1-1', 'B-1-2', 'B-2'] };
let peopleRows = null;
function registeredPeople() {
    if (peopleRows) return peopleRows;
    const r = rng(SEED + 41);
    const coastal = [...COASTAL].filter((b) => BARANGAYS.includes(b));
    const spec = [['C-1', 26], ['C-2', 24], ['B-1-1', 8], ['B-1-2', 4], ['B-2', 10]];
    let n = 30101;
    peopleRows = spec.flatMap(([code, count]) => Array.from({ length: count }, () => {
        const p = person(r);
        const barangay = code === 'C-2' ? pick(r, coastal) : byPopulation(r);
        return { ref: `RES-PIL-${pad(n++, 6)}`, name: p.name, barangay, sitio: p.purok, household_ref: `HH-PIL-${pad(int(r, 1000, 9999), 5)}`, code, livelihood: `${LIVELIHOOD_GROUPS[code.charAt(0)]} · ${LIVELIHOOD_ITEMS[code]}` };
    })).sort((a, b) => a.name.localeCompare(b.name));
    return peopleRows;
}

/* ---------- reports ---------- */

function reportFilters(q) {
    const f = {};
    ['barangay', 'from', 'to', 'type', 'status', 'case_kind', 'livelihood_group', 'livelihood_code', 'all'].forEach((k) => { if (!blank(q[k])) f[k] = q[k]; });
    if (f.all === 'false' || f.all === '0') delete f.all;
    const s = scopeOf();
    if (s) f.barangay = s;
    return f;
}
function periodOf(f) {
    const to = f.to ? new Date(`${f.to}T23:59:59.999`) : new Date();
    if (!f.to) to.setHours(23, 59, 59, 999);
    let from;
    if (f.from) from = new Date(`${f.from}T00:00:00`);
    else if (f.all) from = new Date(Math.min(...INC().map((i) => ms(i.reported)), to.getTime()));
    else { from = new Date(to); from.setDate(from.getDate() - 29); }
    from.setHours(0, 0, 0, 0);
    return { from, to };
}
const within = (iso, p) => !!iso && ms(iso) >= p.from.getTime() && ms(iso) <= p.to.getTime();
function tally(keys, values) {
    const out = Object.fromEntries(keys.map((k) => [k, 0]));
    values.forEach((v) => { out[v] = (out[v] || 0) + 1; });
    return out;
}

function sakunaReport(q) {
    const f = reportFilters(q);
    const p = periodOf(f);
    const byB = (b) => !f.barangay || b === f.barangay;
    const narrows = !!(f.type || f.status || f.case_kind);
    const cases = CAS();
    const incMatch = (i) => !!i && (!f.type || i.type === f.type) && (!f.status || i.status === f.status)
        && (!f.case_kind || cases.some((c) => c.incident_ref === i.ref && c.kind === f.case_kind));
    const incidentOf = (ref) => (ref ? INC().find((i) => i.ref === ref) : null);
    const incidents = INC().filter((i) => within(i.reported, p) && byB(i.barangay) && incMatch(i) && (f.status || i.status !== 'Rejected')).sort(newestFirst('reported'));

    // Trend: days, or weeks (from their Monday) over 62 days.
    const weekly = (p.to - p.from) / 864e5 > 62;
    const bucketOf = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); if (weekly) x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return localDay(x); };
    const buckets = {};
    for (let d = new Date(`${bucketOf(p.from)}T00:00:00`); d <= p.to; d.setDate(d.getDate() + (weekly ? 7 : 1))) buckets[localDay(d)] = 0;
    incidents.forEach((i) => { const k = bucketOf(i.reported); if (k in buckets) buckets[k] += 1; });

    // The people evacuated in the period, narrowed by livelihood.
    const lvOk = (m) => (!f.livelihood_code || m.livelihood?.code === f.livelihood_code)
        && (f.livelihood_code || !f.livelihood_group || String(m.livelihood?.code || '').startsWith(f.livelihood_group));
    const families = EVAC().filter((x) => within(x.checked_in, p) && byB(x.barangay));
    const members = families.flatMap((x) => x.members.filter(lvOk).map((m) => ({ ...m, family: x })));
    const groups = { A: 0, B: 0, C: 0, D: 0 };
    const items = {};
    let unclassified = 0;
    members.forEach((m) => {
        const code = m.livelihood?.code;
        if (code && LIVELIHOOD_ITEMS[code]) { groups[code.charAt(0)] += 1; items[code] = (items[code] || 0) + 1; } else unclassified += 1;
    });
    const profileFamilies = [...new Set(members.map((m) => m.family))];

    const personRows = cases.filter((c) => within(c.recorded_at, p) && c.place_scope !== 'outside' && byB(c.barangay)
        && (!f.case_kind || c.kind === f.case_kind) && (!narrows || incMatch(incidentOf(c.incident_ref))));
    const people = (set) => new Set(set.map((c) => c.registry_ref || c.ref)).size;
    const isUnidentified = (c) => c.kind === 'unidentified' && c.status === 'Unidentified';

    const damage = DMG().filter((d) => within(d.created_at, p) && byB(d.barangay) && (!narrows || incMatch(incidentOf(d.incident_ref))));
    const damageBy = (key) => Object.values(damage.reduce((o, d) => {
        const g = o[d[key]] ||= { [key]: d[key], reports: 0, units_affected: 0, estimated_cost: 0 };
        g.reports += 1; g.units_affected += Number(d.units_affected) || 0; g.estimated_cost += Number(d.estimated_cost) || 0;
        return o;
    }, {})).sort((a, b) => String(a[key]).localeCompare(String(b[key])));

    const centres = CEN().filter((c) => byB(c.barangay)).sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
        const o = occupancy(c);
        return {
            ref: c.ref, name: c.name, barangay: c.barangay, status: c.status === 'Processing' ? 'Open' : c.status === 'Archived' ? 'Closed' : 'Not opened',
            capacity: o.capacity, families: o.families, persons: o.individuals, available: Math.max(0, o.capacity - o.individuals),
            percent_full: o.capacity > 0 ? Math.round((o.individuals * 100) / o.capacity) : null,
        };
    });
    const openCentres = centres.filter((c) => c.status === 'Open');
    const famsB = EVAC().filter((x) => byB(x.barangay));
    const checkedIn = famsB.filter((x) => within(x.checked_in, p));

    const relief = REL().filter((d) => within(d.created_at, p) && byB(d.barangay));
    const beneficiary = (d) => d.evacuee_ref || norm(d.beneficiary_name);
    const group = (set) => {
        const released = set.filter((d) => d.status === 'Released');
        return { records: set.length, families: new Set(set.map(beneficiary)).size, released: released.length, awaiting: set.length - released.length, quantity_released: total(released, (d) => d.quantity), cost: Math.round(total(set, (d) => d.cost) * 100) / 100 };
    };
    const groupBy = (set, fn) => set.reduce((o, d) => { (o[fn(d)] ||= []).push(d); return o; }, {});

    const stock = RES().filter((x) => byB(x.barangay)).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    const stockList = stock.map((x) => ({ name: x.name, category: x.category, unit: x.unit, barangay: x.barangay || 'Municipality-wide', quantity: x.quantity, deployed: x.deployed, available: Math.max(0, x.quantity - x.deployed), readiness: x.readiness }));
    const moves = stock.flatMap((x) => x.movements.filter((m) => within(m.at, p) && (!narrows || incMatch(incidentOf(m.incident_ref)))).map((m) => ({ ...m, resource: x })));
    const deployments = Object.values(moves.reduce((o, m) => {
        const inc = incidentOf(m.incident_ref);
        const key = `${m.resource.name}|${m.incident_ref || ''}`;
        const g = o[key] ||= { resource: m.resource.name, unit: m.resource.unit, incident: inc ? `${inc.ref} · ${inc.title}` : 'No incident', deployed: 0, returned: 0 };
        if (m.verb === 'deploy') g.deployed += m.quantity; else g.returned += m.quantity;
        return o;
    }, {})).sort((a, b) => a.resource.localeCompare(b.resource));

    const alertRows = ALR().filter((a) => (within(a.created_at, p) || within(a.published_at, p) || within(a.cancelled_at, p))
        && (!f.barangay || !a.target_barangays.length || a.target_barangays.includes(f.barangay))).sort((a, b) => ms(a.created_at) - ms(b.created_at));

    const notes = [
        'Right now: evacuation centre occupancy and the resource stock show the situation when the report was made. Everything else counts what was recorded during the period.',
        'Evacuation figures count people and families checked in during the period; they are not linked to a single incident.',
    ];
    if (!f.status) notes.push('Incident reports found not valid (Rejected: duplicates, pranks or reports that could not be confirmed) are not counted unless that status is chosen.');
    if (narrows) notes.push('Disaster type, incident status and case kind narrow incidents, persons, damage reports and resource deployments linked to an incident; evacuation, relief and alerts are not narrowed by them.');
    if (f.livelihood_group || f.livelihood_code) notes.push('The livelihood filter narrows the evacuated people and their profile only.');
    notes.push('Barangay means the home barangay of evacuated families and relief beneficiaries, and where a centre or resource is; alerts to the whole municipality are included.');
    notes.push('Livelihood is the occupation recorded at check-in, kept with the stay; people not yet classified on the DRRM list are counted as unclassified.');
    notes.push('Counts only: no names of evacuees, beneficiaries or missing persons are included.');

    const summary = {
        period: { from: localDay(p.from), to: localDay(p.to) },
        incidents: {
            total: incidents.length,
            by_type: sortedDesc(countBy(incidents, (i) => i.type)),
            by_status: countBy(incidents, (i) => i.status),
            by_barangay: sortedDesc(countBy(incidents, (i) => i.barangay)),
            trend: Object.entries(buckets).map(([label, count]) => ({ label, count })),
        },
        evacuated: { individuals: members.length, families: profileFamilies.length },
        persons: can('sakuna_missing', 'view') ? {
            missing: people(personRows.filter((c) => c.status === 'Missing')),
            found: people(personRows.filter((c) => FOUND.includes(c.status))),
            deceased: people(personRows.filter((c) => outcomeOf(c) === 'dead' && !isUnidentified(c))),
            unidentified: people(personRows.filter(isUnidentified)),
            injured: people(personRows.filter((c) => outcomeOf(c) === 'injured')),
        } : null,
        damage: {
            reports: damage.length, units_affected: total(damage, (d) => d.units_affected), estimated_cost: Math.round(total(damage, (d) => d.estimated_cost) * 100) / 100,
            by_sector: damageBy('sector'), by_barangay: damageBy('barangay'),
        },
        livelihood: {
            groups: Object.entries(LIVELIHOOD_GROUPS).map(([code, label]) => ({ code, label, people: groups[code] })),
            items: Object.entries(items).sort((a, b) => b[1] - a[1]).map(([code, n]) => ({ code, label: livelihoodOf(code).full_label, people: n })),
            unclassified,
        },
        evacuation: {
            now: { open_centres: openCentres.length, capacity: total(openCentres, (c) => c.capacity), families_inside: total(centres, (c) => c.families), persons_inside: total(centres, (c) => c.persons) },
            period: {
                families_checked_in: checkedIn.length, persons_checked_in: total(checkedIn, (x) => x.member_count),
                families_checked_out: famsB.filter((x) => x.movements.some((m) => m.verb === 'check_out' && within(m.at, p))).length,
            },
            centres,
        },
        evacuees: {
            persons: members.length,
            by_sex: tally(['Male', 'Female', 'Not recorded'], members.map((m) => (['Male', 'Female'].includes(m.sex) ? m.sex : 'Not recorded'))),
            by_age: tally(['0-5', '6-17', '18-59', '60 and over', 'Not recorded'], members.map((m) => (m.age === null || m.age === undefined ? 'Not recorded' : m.age < 6 ? '0-5' : m.age < 18 ? '6-17' : m.age < 60 ? '18-59' : '60 and over'))),
            by_sector: tally(['Older person', 'PWD', 'Pregnant', 'Lactating mother', 'Solo parent', 'Child (under 18)'], members.map((m) => m.vulnerability).filter(Boolean)),
            families: profileFamilies.length,
            four_ps: profileFamilies.filter((x) => x.faced?.is_4ps).length,
            indigenous: profileFamilies.filter((x) => x.faced?.is_ip).length,
            shelter_damage: tally(['Totally Damaged', 'Partially Damaged', 'None', 'Not recorded'], profileFamilies.map((x) => x.faced?.shelter_damage || 'Not recorded')),
            house_ownership: tally(['Owner', 'Renter', 'Sharer', 'Informal Settler', 'Not recorded'], profileFamilies.map((x) => x.faced?.house_ownership || 'Not recorded')),
        },
        relief: {
            totals: { ...group(relief), cost_released: Math.round(total(relief.filter((d) => d.status === 'Released'), (d) => d.cost) * 100) / 100, received: relief.filter((d) => d.acknowledgement === 'received').length, not_received: relief.filter((d) => d.acknowledgement === 'not_received').length },
            by_item: Object.values(groupBy(relief, (d) => `${d.item}|${d.unit}`)).map((set) => ({ item: set[0].item, unit: set[0].unit, ...group(set) })).sort((a, b) => b.records - a.records),
            by_operation: Object.entries(groupBy(relief, (d) => d.operation)).map(([operation, set]) => ({ operation, ...group(set) })).sort((a, b) => a.operation.localeCompare(b.operation)),
            by_barangay: Object.entries(groupBy(relief, (d) => d.barangay)).map(([barangay, set]) => ({ barangay, ...group(set) })).sort((a, b) => a.barangay.localeCompare(b.barangay)),
        },
        resources: {
            now: { types: stockList.length, units: total(stockList, (x) => x.quantity), deployed: total(stockList, (x) => x.deployed), available: total(stockList, (x) => x.available) },
            items: stockList,
            deployments,
        },
        alerts: {
            issued: alertRows.filter((a) => within(a.published_at, p)).length,
            cancelled: alertRows.filter((a) => within(a.cancelled_at, p)).length,
            drafts: alertRows.filter((a) => a.status === 'Draft').length,
            list: alertRows.map((a) => ({ ref: a.ref, type: a.type, level: a.level, title: a.title_en, status: a.status, barangays: a.target_barangays.length ? a.target_barangays.join(', ') : 'Municipality-wide', published_at: a.published_at, cancelled_at: a.cancelled_at, reached: a.recipients })),
        },
        as_of: nowIso(),
        notes,
    };

    const showPersons = can('sakuna_missing', 'view');
    const rows = incidents.map((i) => {
        const ps = cases.filter((c) => c.incident_ref === i.ref && c.place_scope !== 'outside' && (!f.case_kind || c.kind === f.case_kind));
        const dm = DMG().filter((d) => d.incident_ref === i.ref);
        const shown = (n) => (showPersons ? n : null);
        return {
            ref: i.ref, reported: i.reported, type: i.type, severity: i.severity, barangay: i.barangay, title: i.title, status: i.status,
            missing: shown(ps.filter((c) => c.status === 'Missing').length), found: shown(ps.filter((c) => FOUND.includes(c.status)).length),
            deceased: shown(ps.filter((c) => c.kind === 'deceased' || c.status === 'Found deceased').length),
            damage_reports: dm.length, units_affected: total(dm, (d) => d.units_affected),
        };
    });
    return { f, summary, rows };
}

/* ---------- the collections ---------- */

const INC = () => collection('sakuna_incidents', seedIncidents);
const CEN = () => collection('sakuna_centers', seedCenters);
const REG = () => collection('sakuna_registry', seedRegistry);
const EVAC = () => collection('sakuna_evacuees', seedEvacuees);
const RES = () => collection('sakuna_resources', seedResources);
const REL = () => collection('sakuna_relief', seedRelief);
const DMG = () => collection('sakuna_damage', seedDamage);
const ALR = () => collection('sakuna_alerts', seedAlerts);
const HOT = () => collection('sakuna_hotlines', seedHotlines);
const VUL = () => collection('sakuna_vulnerability', seedVulnerability);
const CAS = () => collection('sakuna_missing', seedMissing);
const SUB = () => collection('sakuna_bdrrmc', seedSubmissions);

/* ====================================================================
 * Command Center
 * ==================================================================== */

on('get', '/admin/sakuna/command-center', () => {
    const s = scopeOf();
    const inB = (b) => !s || b === s;
    const incs = INC().filter((i) => inB(i.barangay));
    const open = incs.filter((i) => !CLOSED.includes(i.status));
    const centres = CEN().filter((c) => inB(c.barangay));
    const opened = centres.filter((c) => c.status === 'Processing');
    const sheltered = EVAC().filter((f) => inB(f.barangay) && f.status === 'Processing');
    return {
        data: {
            scope: s ?? 'Municipal',
            generated_at: nowIso(),
            counts: {
                incidents_open: open.length,
                incidents_unmapped: open.filter((i) => i.lat === null || i.lng === null).length,
                incidents_total: incs.length,
                centers_open: opened.length,
                families_sheltered: sheltered.length,
                individuals_sheltered: total(sheltered, (f) => f.member_count),
                houses_partially_damaged: sheltered.filter((f) => f.faced?.shelter_damage === 'Partially Damaged').length,
                houses_totally_damaged: sheltered.filter((f) => f.faced?.shelter_damage === 'Totally Damaged').length,
                relief_released: REL().filter((d) => inB(d.barangay) && d.status === 'Released').length,
                damage_reports: DMG().filter((d) => inB(d.barangay)).length,
                alerts_live: liveAlerts(s).length,
            },
            markers: incs.filter((i) => i.lat !== null && i.lng !== null && !['Archived', 'Rejected'].includes(i.status)).map((i) => ({
                ref: i.ref, title: i.title, type: i.type, severity: i.severity, status: i.status, barangay: i.barangay, sitio: i.sitio, source: i.source, reported: i.reported, lat: i.lat, lng: i.lng,
            })),
            centers: opened.map((c) => {
                const o = occupancy(c);
                return { ref: c.ref, name: c.name, barangay: c.barangay, lat: c.lat, lng: c.lng, ...o, over_capacity: o.capacity > 0 && o.individuals > o.capacity };
            }),
            center_markers: centres.filter((c) => c.lat !== null && c.lng !== null).map((c) => ({
                ref: c.ref, name: c.name, barangay: c.barangay, address: c.address, status: c.status, open: c.status === 'Processing', ...occupancy(c), lat: c.lat, lng: c.lng,
            })),
            feed: incs.flatMap((i) => i.events.map((e) => ({ incident: i.ref, verb: e.verb, from: e.from, to: e.to, note: e.note, at: e.at })))
                .sort(newestFirst('at')).slice(0, 25),
            alerts: liveAlerts(s).map((a) => ({ ref: a.ref, type: a.type, level: a.level, title: { fil: a.title_fil, en: a.title_en }, published_at: a.published_at })),
            resources: RES().filter((x) => !s || x.barangay === s).map((x) => ({
                ref: x.ref, name: x.name, category: x.category, quantity: x.quantity, deployed: x.deployed, available: x.quantity - x.deployed, readiness: x.readiness,
            })),
        },
    };
});

on('get', '/admin/sakuna/assignees', () => ({ data: ASSIGNEES.map((p) => ({ ...p })) }));

/* ====================================================================
 * Incidents
 * ==================================================================== */

on('get', '/admin/sakuna/incidents', ({ query }) => listOf(INC().filter((i) => inScope(i.barangay)).map(incidentRow), query));

on('post', '/admin/sakuna/incidents', ({ body }) => {
    need(body, ['title', 'type', 'severity', 'barangay']);
    const rows = INC();
    const pinned = !blank(body.lat) && !blank(body.lng) && !(Number(body.lat) === 0 && Number(body.lng) === 0);
    const severity = SEVERITIES.find((s) => norm(s) === norm(body.severity)) || ({ moderate: 'Medium', severe: 'High', minor: 'Low' })[norm(body.severity)] || 'Medium';
    const i = {
        id: rows.reduce((m, x) => Math.max(m, x.id), 0) + 1, ref: yearRef(rows, 'INC'), title: String(body.title).trim(), type: body.type, severity,
        barangay: body.barangay, sitio: orNull(body.sitio), lat: pinned ? Number(body.lat) : null, lng: pinned ? Number(body.lng) : null,
        description: orNull(body.description), photos: [], source: orNull(body.source) || 'Manual Encoding', status: 'Submitted',
        reporter_name: me().name, reporter: null, reported: nowIso(), assigned_to: null, events: [], event: null,
    };
    rows.unshift(i);
    persist('sakuna_incidents');
    return { data: incidentDetail(i) };
});

on('get', '/admin/sakuna/incidents/:ref', ({ params }) => ({ data: incidentDetail(findIncident(params.ref)) }));

on('put', '/admin/sakuna/incidents/:ref/location', ({ params, body }) => {
    const i = findIncident(params.ref);
    const pinned = !blank(body.lat) && !blank(body.lng) && !(Number(body.lat) === 0 && Number(body.lng) === 0);
    i.lat = pinned ? Number(body.lat) : null;
    i.lng = pinned ? Number(body.lng) : null;
    if ('sitio' in body) i.sitio = orNull(body.sitio);
    persist('sakuna_incidents');
    return { data: incidentDetail(i) };
});

on('post', '/admin/sakuna/incidents/:ref/missing', ({ params, body }) => recordCase(body, params.ref));

on('post', '/admin/sakuna/incidents/:ref/:verb', ({ params, body }) => {
    const verb = params.verb;
    if (!CHAIN[verb]) fail(404, 'Unknown step.');
    if (!can('sakuna_incidents', verb === 'reject' ? 'validate' : verb)) fail(403, 'You may not take this step on an incident.');
    const i = findIncident(params.ref);
    const [from, to] = CHAIN[verb];
    if (!from.includes(i.status)) refuse(409, 'INVALID_TRANSITION', `An incident that is ${i.status} cannot be given this step.`);
    let note = orNull(body.note);
    if (verb === 'reject' && String(note || '').trim().length < 5) fail(422, 'Say why the report is not valid (at least 5 characters).', { note: ['At least 5 characters.'] });
    if (verb === 'assign') {
        if (!nameOf(body.assigned_to)) refuse(422, 'ASSIGNEE_NOT_ELIGIBLE', 'This person cannot be assigned: they must be approved and able to see incidents in this barangay.', { assigned_to: ['Not an officer who can see this incident.'] });
        i.assigned_to = Number(body.assigned_to);
        note = note || `Assigned to ${nameOf(i.assigned_to)}.`;
    }
    if (verb === 'escalate' && body.severity) {
        if (!SEVERITIES.includes(body.severity)) fail(422, 'Choose a severity.', { severity: ['Not a severity.'] });
        if (body.severity !== i.severity) note = note ? `${note} (severity ${i.severity} to ${body.severity})` : `Severity raised from ${i.severity} to ${body.severity}.`;
        i.severity = body.severity;
    }
    const before = i.status;
    i.status = verb === 'escalate' || (verb === 'assign' && before === 'Processing') ? before : to;
    i.events.push({ verb, from: before, to: i.status, note, at: nowIso(), by: me().name });
    persist('sakuna_incidents');
    return { data: incidentDetail(i) };
});

/* ====================================================================
 * Missing Persons (casualties)
 * ==================================================================== */

on('get', '/admin/sakuna/missing/summary', ({ query }) => ({ data: missingSummary(casesFiltered(query)) }));

on('get', '/admin/sakuna/missing/export', ({ query }) => {
    if (!can('sakuna_missing', 'edit')) fail(403, 'Only those who may edit cases can export the casualty list.');
    const order = { dead: 0, injured: 1, missing: 2, safe: 3 };
    const rows = casesFiltered(query)
        .sort((a, b) => (a.place_scope === 'outside') - (b.place_scope === 'outside') || (order[outcomeOf(a)] ?? 9) - (order[outcomeOf(b)] ?? 9) || norm(a.name).localeCompare(norm(b.name)))
        .map((p) => {
            const outside = p.place_scope === 'outside';
            const category = outcomeOf(p);
            const details = category === 'dead'
                ? [p.remains_ref ? `Body ref. ${p.remains_ref}` : null, p.remains_location, p.released_to ? `Released to ${p.released_to}` : null, p.death_registry_no ? `Registry no. ${p.death_registry_no}` : null]
                : category === 'injured' ? [p.injury, p.treatment]
                    : [p.last_seen_place ? `Last seen: ${p.last_seen_place}` : null, p.found_place ? `Found at: ${p.found_place}` : null];
            return {
                category, ref: p.ref, incident: p.incident_ref, province: outside ? p.place_province : PROVINCE, municipality: outside ? p.place_town : TOWN,
                barangay: outside ? null : p.place_barangay, place: p.place_detail, name: p.name, age: p.age, sex: p.sex, address: addressOf(p), lives: livesOf(p),
                cause: p.cause, when: p.occurred_at ?? p.last_seen_at, details: details.filter(Boolean).join('; '), status: p.status, source: p.source,
                validated: p.validation === 'Validated', remarks: [p.validation_basis, p.validation_note].filter(Boolean).join(' · ') || null, counted: !outside,
            };
        });
    return { data: { rows, capped: false, province: PROVINCE, municipality: TOWN } };
});

on('get', '/admin/sakuna/missing', ({ query }) => {
    const rows = casesFiltered(query).sort(newestFirst('recorded_at')).map(caseRow);
    return page(rows, { page: query.page, per_page: query.per_page });
});

on('post', '/admin/sakuna/missing', ({ body }) => recordCase(body, orNull(body.incident_ref)));

on('get', '/admin/sakuna/missing/:ref', ({ params }) => ({ data: caseDetail(findCase(params.ref)) }));

on('put', '/admin/sakuna/missing/:ref', ({ params, body }) => {
    const p = findCase(params.ref);
    applyCase(p, body);
    p.updated_at = nowIso();
    p.history.push({ verb: 'edit', from: p.status, to: p.status, note: orNull(body.note) || 'Details corrected.', by: me().name, at: p.updated_at });
    persist('sakuna_missing');
    return { data: caseRow(p) };
});

on('post', '/admin/sakuna/missing/:ref/status', ({ params, body }) => {
    const p = findCase(params.ref);
    const to = body.status;
    if (!(MOVES[p.kind]?.[p.status] || []).includes(to)) refuse(422, 'INVALID_MOVE', `A case that is ${p.status} cannot become ${to || 'that'}.`, { status: ['Not a next step for this case.'] });
    const from = p.status;
    const before = outcomeOf(p);
    p.status = to;
    if (FOUND.includes(to)) { p.found_at = nowIso(); p.found_place = orNull(body.found_place) ?? p.found_place; }
    if (to === 'Closed') p.closed_at = nowIso();
    else p.outcome = categoryOf(p.kind, to, p.outcome);
    if (outcomeOf(p) !== before) Object.assign(p, { validation: 'For validation', validated_at: null, validated_by: null, validation_basis: null, validation_note: null });
    p.updated_at = nowIso();
    p.history.push({ verb: 'status', from, to, note: orNull(body.note), by: me().name, at: p.updated_at });
    persist('sakuna_missing');
    return { data: caseDetail(p) };
});

on('post', '/admin/sakuna/missing/:ref/validation', ({ params, body }) => {
    const p = findCase(params.ref);
    const v = body.validation;
    if (!['For validation', 'Validated'].includes(v)) fail(422, 'Choose For validation or Validated.', { validation: ['Required.'] });
    if (v === 'Validated' && outcomeOf(p) !== 'safe' && blank(body.validation_basis)) fail(422, 'Choose the document that validates this case.', { validation_basis: ['Required.'] });
    const from = p.validation;
    Object.assign(p, v === 'Validated'
        ? { validation: v, validated_at: nowIso(), validated_by: me().name, validation_basis: orNull(body.validation_basis), validation_note: orNull(body.validation_note) }
        : { validation: v, validated_at: null, validated_by: null, validation_basis: null, validation_note: null });
    p.updated_at = nowIso();
    p.history.push({ verb: 'validation', from, to: v, note: [p.validation_basis, p.validation_note].filter(Boolean).join(' · ') || null, by: me().name, at: p.updated_at });
    persist('sakuna_missing');
    return { data: caseDetail(p) };
});

on('post', '/admin/sakuna/missing/:ref/consent', ({ params, body }) => {
    const p = findCase(params.ref);
    if (blank(body.by)) fail(422, 'Say who gave the written consent.', { by: ['Required.'] });
    p.post_consent_at = nowIso();
    p.post_consent_by = String(body.by).trim();
    p.history.push({ verb: 'consent', from: p.status, to: p.status, note: `Written consent to post from ${p.post_consent_by}.`, by: me().name, at: p.post_consent_at });
    persist('sakuna_missing');
    return { data: caseDetail(p) };
});

on('post', '/admin/sakuna/missing/:ref/announcement', ({ params }) => {
    const p = findCase(params.ref);
    if (p.kind === 'injured') refuse(422, 'NOT_FOR_BALITA', 'An injured person is not posted to Balita.');
    if (!p.post_consent_at) refuse(409, 'CONSENT_REQUIRED', "Record the reporting party's written consent to post first.");
    const who = p.name || 'an unidentified person';
    const post = {
        id: 9000 + (p.announcements.length + 1) * 10 + lastNo(p.ref), title: p.kind === 'missing' ? `Missing: ${who}` : `Help identify ${who}`,
        body: `${p.kind === 'missing' ? `${who} has been missing since ${p.last_seen_at ? new Date(p.last_seen_at).toLocaleString('en-PH') : 'the typhoon'}.` : 'The MDRRMO asks for help identifying this person.'} Anyone with information may call the MDRRMO Pilar Operations Center.`,
        status: 'Draft',
    };
    p.announcements.push({ id: post.id, title: post.title, status: post.status, author: me().name, reviewed_by: null, published_at: null, published: null });
    persist('sakuna_missing');
    return { data: post };
});

/* ====================================================================
 * Evacuation centres and evacuees
 * ==================================================================== */

on('get', '/admin/sakuna/centers', ({ query }) => listOf(CEN().filter((c) => inScope(c.barangay)).map(centerRow), query));

on('post', '/admin/sakuna/centers', ({ body }) => {
    need(body, ['name', 'barangay', 'capacity']);
    const rows = CEN();
    const c = {
        id: rows.reduce((m, x) => Math.max(m, x.id), 0) + 1, ref: plainRef(rows, 'EVC'), name: String(body.name).trim(), barangay: body.barangay,
        address: orNull(body.address), capacity: Number(body.capacity) || 0, status: 'Draft', services: Array.isArray(body.services) ? body.services : [],
        lat: numOrNull(body.lat), lng: numOrNull(body.lng), created_at: nowIso(),
    };
    rows.unshift(c);
    persist('sakuna_centers');
    return { data: centerRow(c) };
});

on('put', '/admin/sakuna/centers/:ref', ({ params, body }) => {
    const c = findCenter(params.ref);
    ['name', 'barangay'].forEach((k) => { if (!blank(body[k])) c[k] = body[k]; });
    if ('address' in body) c.address = orNull(body.address);
    if ('capacity' in body && !blank(body.capacity)) c.capacity = Number(body.capacity);
    if (Array.isArray(body.services)) c.services = body.services;
    if ('lat' in body) c.lat = numOrNull(body.lat);
    if ('lng' in body) c.lng = numOrNull(body.lng);
    persist('sakuna_centers');
    return { data: centerRow(c) };
});

on('post', '/admin/sakuna/centers/:ref/check-in', ({ params, body }) => {
    const c = findCenter(params.ref);
    if (c.status !== 'Processing') refuse(409, 'CENTER_NOT_OPEN', `${c.name} is not open. Open it before checking families in.`);
    need(body, ['head_name', 'barangay']);
    const rows = EVAC();
    const familyId = blank(body.family_id) ? null : Number(body.family_id);
    const staying = rows.find((f) => f.status === 'Processing' && ((familyId && f.family_id === familyId) || (norm(f.head_name) === norm(body.head_name) && f.barangay === body.barangay)));
    if (staying && !body.confirm) refuse(409, 'ALREADY_SHELTERED', `${staying.head_name} is already staying at ${centerName(staying.center_ref)} (${staying.ref}). Check in again only if this is a second stay.`);
    const reg = familyId ? REG().find((x) => x.id === familyId) : null;
    let next = memberIds();
    const members = (Array.isArray(body.members) ? body.members : []).filter((m) => !blank(m.name)).map((m) => memberFrom(m, next++));
    if (!members.some((m) => m.is_head)) {
        const head = members.find((m) => norm(m.name) === norm(body.head_name));
        if (head) head.is_head = true;
        else members.unshift(memberFrom({ name: body.head_name, relation: 'Head', is_head: true }, next++));
    }
    const now = nowIso();
    const n = rows.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    const f = {
        id: n, ref: yearRef(rows, 'EVF'), head_name: String(body.head_name).trim(), barangay: body.barangay, sitio: orNull(body.sitio),
        purok: orNull(body.purok) ?? reg?.sitio ?? null, hh_code: orNull(body.hh_code) ?? reg?.household_ref ?? null, household_ref: reg?.household_ref ?? null,
        family_id: familyId, member_count: Math.max(members.length, Number(body.member_count) || 0, 1), status: 'Processing', center_ref: c.ref,
        checked_in: now, members, movements: [{ verb: 'check_in', from: null, to: c.ref, at: now }],
        faced: {
            serial: orNull(body.faced_serial), contact: orNull(body.contact), monthly_income: orNull(body.monthly_income), house_ownership: orNull(body.house_ownership),
            shelter_damage: orNull(body.shelter_damage), is_4ps: !!body.is_4ps, is_ip: !!body.is_ip, ip_ethnicity: body.is_ip ? orNull(body.ip_ethnicity) : null,
        },
    };
    rows.unshift(f);
    persist('sakuna_evacuees');
    return { data: familyDetail(f) };
});

on('post', '/admin/sakuna/centers/:ref/:verb', ({ params }) => {
    const c = findCenter(params.ref);
    if (params.verb === 'open') {
        c.status = 'Processing';
    } else if (params.verb === 'close') {
        const o = occupancy(c);
        if (o.families > 0) refuse(409, 'CENTER_NOT_EMPTY', `${c.name} still has ${o.families} ${o.families === 1 ? 'family' : 'families'} inside. Check them out or transfer them first.`);
        c.status = 'Archived';
    } else fail(404, 'Unknown action.');
    persist('sakuna_centers');
    return { data: centerRow(c) };
});

on('get', '/admin/sakuna/evacuees', ({ query }) => {
    let rows = EVAC().filter((f) => inScope(f.barangay) || inScope(CEN().find((c) => c.ref === f.center_ref)?.barangay));
    if (query.center) rows = rows.filter((f) => f.center_ref === query.center || centerName(f.center_ref) === query.center);
    const inside = rows.filter((f) => f.status === 'Processing');
    const result = listOf(rows.map(familyRow), query, ['center']);
    result.meta.totals = {
        families: rows.length, individuals: total(rows, (f) => f.member_count), sheltered_families: inside.length,
        sheltered_individuals: total(inside, (f) => f.member_count), checked_out: rows.filter((f) => f.status === 'Completed').length,
        unregistered: rows.filter((f) => f.family_id === null).length,
    };
    return result;
});

on('get', '/admin/sakuna/evacuees/:ref/faced', ({ params }) => {
    const f = findFamily(params.ref);
    return {
        data: {
            ...familyDetail(f),
            assistance: REL().filter((d) => d.evacuee_ref === f.ref).sort((a, b) => ms(a.created_at) - ms(b.created_at)).map(reliefRow),
            choices: { house_ownership: ['Owner', 'Renter', 'Sharer', 'Informal Settler'], shelter_damage: ['None', 'Partially Damaged', 'Totally Damaged'] },
        },
    };
});

on('put', '/admin/sakuna/evacuees/:ref/faced', ({ params, body }) => {
    const f = findFamily(params.ref);
    const map = { faced_serial: 'serial', contact: 'contact', monthly_income: 'monthly_income', house_ownership: 'house_ownership', shelter_damage: 'shelter_damage', ip_ethnicity: 'ip_ethnicity' };
    Object.entries(map).forEach(([k, to]) => { if (k in body) f.faced[to] = orNull(body[k]); });
    if ('is_4ps' in body) f.faced.is_4ps = !!body.is_4ps;
    if ('is_ip' in body) f.faced.is_ip = !!body.is_ip;
    if (!f.faced.is_ip) f.faced.ip_ethnicity = null;
    persist('sakuna_evacuees');
    return { data: familyDetail(f) };
});

on('get', '/admin/sakuna/evacuees/:ref', ({ params }) => ({ data: familyDetail(findFamily(params.ref)) }));

on('put', '/admin/sakuna/evacuees/:ref', ({ params, body }) => {
    const f = findFamily(params.ref);
    ['sitio', 'purok', 'hh_code'].forEach((k) => { if (k in body) f[k] = orNull(body[k]); });
    if ('member_count' in body && !blank(body.member_count)) f.member_count = Math.max(1, Number(body.member_count));
    persist('sakuna_evacuees');
    return { data: familyDetail(f) };
});

on('post', '/admin/sakuna/evacuees/:ref/members', ({ params, body }) => {
    const f = findFamily(params.ref);
    if (blank(body.name)) fail(422, 'Give the member\'s name.', { name: ['Required.'] });
    const m = memberFrom(body, memberIds());
    f.members.push(m);
    setHead(f, m);
    f.member_count = Math.max(f.member_count, f.members.length);
    persist('sakuna_evacuees');
    return { data: familyDetail(f) };
});

on('put', '/admin/sakuna/evacuees/:ref/members/:member', ({ params, body }) => {
    const f = findFamily(params.ref);
    const m = f.members.find((x) => String(x.id) === String(params.member));
    if (!m) fail(404, 'Member not found.');
    ['name', 'relation', 'sex', 'dob', 'vulnerability'].forEach((k) => { if (k in body) m[k] = k === 'name' ? String(body.name || m.name).trim() : orNull(body[k]); });
    if ('age' in body) m.age = numOrNull(body.age);
    if ('is_head' in body) m.is_head = !!body.is_head;
    setHead(f, m);
    persist('sakuna_evacuees');
    return { data: familyDetail(f) };
});

on('post', '/admin/sakuna/evacuees/:ref/transfer', ({ params, body }) => {
    const f = findFamily(params.ref);
    if (f.status !== 'Processing') refuse(409, 'NOT_SHELTERED', 'Only a family staying at a centre can be transferred.');
    const to = findCenter(body.to_center);
    if (to.status !== 'Processing') refuse(409, 'CENTER_NOT_OPEN', `${to.name} is not open.`);
    if (to.ref === f.center_ref) refuse(422, 'SAME_CENTER', 'The family is already at this centre.');
    f.movements.push({ verb: 'transfer', from: f.center_ref, to: to.ref, at: nowIso() });
    f.center_ref = to.ref;
    persist('sakuna_evacuees');
    return { data: familyDetail(f) };
});

on('post', '/admin/sakuna/evacuees/:ref/check-out', ({ params }) => {
    const f = findFamily(params.ref);
    if (f.status !== 'Processing') refuse(409, 'NOT_SHELTERED', 'This family has already checked out.');
    f.status = 'Completed';
    f.movements.push({ verb: 'check_out', from: f.center_ref, to: null, at: nowIso() });
    persist('sakuna_evacuees');
    return { data: familyDetail(f) };
});

on('get', '/admin/sakuna/registry/families', ({ query }) => {
    const q = norm(query.q);
    if (q.length < 3) fail(422, 'Type at least 3 letters.', { q: ['At least 3 characters.'] });
    const staying = EVAC().filter((f) => f.status === 'Processing');
    const hits = REG().filter((f) => [f.ref, f.surname, f.label, f.household_ref, ...f.members.map((m) => m.name)].some((v) => norm(v).includes(q)))
        .sort((a, b) => a.surname.localeCompare(b.surname)).slice(0, 10);
    return {
        data: hits.map((f) => {
            const head = f.members.find((m) => m.is_head) || f.members[0];
            const stay = staying.find((x) => x.family_id === f.id || (norm(x.head_name) === norm(head?.name) && x.barangay === f.barangay));
            return {
                id: f.id, ref: f.ref, label: f.label, barangay: f.barangay, sitio: f.sitio, household_ref: f.household_ref, verification: f.verification,
                head_name: head?.name ?? null, already_sheltered: stay ? { ref: stay.ref, center: centerName(stay.center_ref) } : null,
                members: f.members.map((m) => ({ individual_id: m.individual_id, name: m.name, relation: m.relation, sex: m.sex, dob: m.dob, occupation_on_record: !!m.occupation_on_record, is_head: !!m.is_head })),
                source: 'registry',
            };
        }),
    };
});

/* ====================================================================
 * Resources
 * ==================================================================== */

on('get', '/admin/sakuna/resources', ({ query }) => listOf(RES().filter((x) => !x.barangay || inScope(x.barangay)).map(resourceRow), query));

on('get', '/admin/sakuna/resources/:ref', ({ params }) => ({ data: resourceDetail(findResource(params.ref)) }));

on('post', '/admin/sakuna/resources', ({ body }) => {
    need(body, ['name', 'category', 'quantity']);
    const rows = RES();
    const x = {
        id: rows.reduce((m, y) => Math.max(m, y.id), 0) + 1, ref: plainRef(rows, 'RES'), name: String(body.name).trim(), category: body.category,
        quantity: Math.max(0, Number(body.quantity) || 0), deployed: 0, unit: orNull(body.unit), readiness: orNull(body.readiness), barangay: orNull(body.barangay), movements: [],
    };
    rows.unshift(x);
    persist('sakuna_resources');
    return { data: resourceRow(x) };
});

on('put', '/admin/sakuna/resources/:ref', ({ params, body }) => {
    const x = findResource(params.ref);
    if ('quantity' in body && !blank(body.quantity)) {
        if (Number(body.quantity) < x.deployed) refuse(422, 'BELOW_DEPLOYED', `${x.deployed} ${x.unit || 'units'} are out in the field; the quantity cannot be lower.`, { quantity: ['Below the units deployed.'] });
        x.quantity = Number(body.quantity);
    }
    ['name', 'category'].forEach((k) => { if (!blank(body[k])) x[k] = body[k]; });
    ['unit', 'readiness', 'barangay'].forEach((k) => { if (k in body) x[k] = orNull(body[k]); });
    persist('sakuna_resources');
    return { data: resourceRow(x) };
});

on('post', '/admin/sakuna/resources/:ref/:verb', ({ params, body }) => {
    const x = findResource(params.ref);
    const qty = Number(body.quantity);
    if (!Number.isInteger(qty) || qty < 1) fail(422, 'Give a quantity of at least 1.', { quantity: ['At least 1.'] });
    if (params.verb === 'deploy') {
        if (qty > x.quantity - x.deployed) refuse(422, 'NOT_ENOUGH_UNITS', `Only ${x.quantity - x.deployed} ${x.unit || 'units'} are available.`, { quantity: ['More than available.'] });
        const inc = blank(body.incident_id) ? null : INC().find((i) => String(i.id) === String(body.incident_id));
        x.deployed += qty;
        x.movements.push({ verb: 'deploy', quantity: qty, incident_ref: inc?.ref ?? null, actor: me().name, at: nowIso() });
    } else if (params.verb === 'return') {
        if (qty > x.deployed) refuse(422, 'NOT_DEPLOYED', `Only ${x.deployed} ${x.unit || 'units'} are out.`, { quantity: ['More than deployed.'] });
        x.deployed -= qty;
        x.movements.push({ verb: 'return', quantity: qty, incident_ref: null, actor: me().name, at: nowIso() });
    } else fail(404, 'Unknown action.');
    persist('sakuna_resources');
    return { data: { ref: x.ref, quantity: x.quantity, deployed: x.deployed, available: x.quantity - x.deployed } };
});

/* ====================================================================
 * Relief
 * ==================================================================== */

on('get', '/admin/sakuna/relief', ({ query }) => listOf(REL().filter((d) => inScope(d.barangay)).map(reliefRow), query));

on('post', '/admin/sakuna/relief', ({ body }) => {
    need(body, ['operation', 'barangay', 'beneficiary_name', 'item']);
    const rows = REL();
    const dup = rows.find((d) => norm(d.operation) === norm(body.operation) && norm(d.beneficiary_name) === norm(body.beneficiary_name) && norm(d.item) === norm(body.item));
    if (dup) refuse(409, 'DUPLICATE_DISTRIBUTION', `${body.beneficiary_name} already received ${body.item} in this operation (${dup.ref}).`);
    if (!blank(body.evacuee_ref) && !EVAC().some((f) => f.ref === body.evacuee_ref)) fail(422, 'That family is not on the evacuee list.', { evacuee_ref: ['Not found.'] });
    const centre = blank(body.center) ? null : CEN().find((c) => c.ref === body.center || c.name === body.center);
    const d = {
        id: rows.reduce((m, x) => Math.max(m, x.id), 0) + 1, ref: yearRef(rows, 'RLF'), operation: String(body.operation).trim(), barangay: body.barangay,
        beneficiary_name: String(body.beneficiary_name).trim(), item: String(body.item).trim(), quantity: Number(body.quantity) || 1, unit: orNull(body.unit),
        cost: numOrNull(body.cost), provider: orNull(body.provider), center_ref: centre?.ref ?? null, location: orNull(body.location), evacuee_ref: orNull(body.evacuee_ref),
        status: 'Submitted', created_at: nowIso(), distributed_at: null, acknowledgement: null, acknowledged_at: null,
    };
    rows.unshift(d);
    persist('sakuna_relief');
    return { data: reliefRow(d) };
});

on('post', '/admin/sakuna/relief/:ref/release', ({ params }) => {
    const d = REL().find((x) => x.ref === params.ref);
    if (!d || !inScope(d.barangay)) fail(404, 'Distribution not found.');
    if (d.status === 'Released') refuse(409, 'ALREADY_RELEASED', `${d.ref} was already released.`);
    d.status = 'Released';
    d.distributed_at = nowIso();
    persist('sakuna_relief');
    return { data: reliefRow(d) };
});

/* ====================================================================
 * Damage assessments
 * ==================================================================== */

on('get', '/admin/sakuna/damage', ({ query }) => listOf(DMG().filter((d) => inScope(d.barangay)).map(damageRow), query));

function findDamage(ref) {
    const d = DMG().find((x) => x.ref === ref);
    if (!d || !inScope(d.barangay)) fail(404, 'Assessment not found.');
    return d;
}
function updateDamage({ params, body }) {
    const d = findDamage(params.ref);
    applyDamage(d, body, false);
    persist('sakuna_damage');
    return { data: { ...damageRow(d), notes: d.notes, incident_ref: d.incident_ref } };
}

on('get', '/admin/sakuna/damage/:ref', ({ params }) => ({ data: damageDetail(findDamage(params.ref)) }));

on('post', '/admin/sakuna/damage', ({ body }) => {
    need(body, ['barangay', 'sector']);
    const rows = DMG();
    const d = { id: rows.reduce((m, x) => Math.max(m, x.id), 0) + 1, ref: yearRef(rows, 'DMG'), status: 'Submitted', created_at: nowIso(), photos: 0, notes: null, incident_ref: null, estimated_cost: null };
    applyDamage(d, body, true);
    rows.unshift(d);
    persist('sakuna_damage');
    return { data: { ...damageRow(d), notes: d.notes, incident_ref: d.incident_ref } };
});

// Edits come as POST with _method=PUT (a multipart body); a plain PUT works too.
on('post', '/admin/sakuna/damage/:ref', updateDamage);
on('put', '/admin/sakuna/damage/:ref', updateDamage);

/* ====================================================================
 * Public alerts and hotlines
 * ==================================================================== */

on('get', '/admin/sakuna/alerts', ({ query }) => listOf(ALR().filter((a) => !scopeOf() || !a.target_barangays.length || a.target_barangays.includes(scopeOf())).map(alertRow), query));

on('get', '/admin/sakuna/alerts/:ref', ({ params }) => {
    const a = findAlert(params.ref);
    return { data: { ...alertRow(a), body: { fil: a.body_fil, en: a.body_en } } };
});

function alertFields(a, body) {
    ['type', 'level', 'title_fil', 'title_en', 'body_fil', 'body_en'].forEach((k) => { if (k in body && !blank(body[k])) a[k] = String(body[k]).trim(); });
    if (Array.isArray(body.target_barangays)) a.target_barangays = body.target_barangays;
    if (Array.isArray(body.channels)) a.channels = body.channels;
    if ('expires_at' in body) {
        if (!blank(body.expires_at) && ms(body.expires_at) <= Date.now()) fail(422, 'The end must be in the future.', { expires_at: ['Must be in the future.'] });
        a.expires_at = orNull(body.expires_at);
    }
}

on('post', '/admin/sakuna/alerts', ({ body }) => {
    need(body, ['type', 'level', 'title_fil', 'title_en', 'body_fil', 'body_en']);
    const rows = ALR();
    const a = {
        id: rows.reduce((m, x) => Math.max(m, x.id), 0) + 1, ref: yearRef(rows, 'ALR'), status: 'Draft', target_barangays: [], channels: ['in_app'],
        created_at: nowIso(), published_at: null, cancelled_at: null, expires_at: null, recipients: 0, reach: {},
    };
    alertFields(a, body);
    rows.unshift(a);
    persist('sakuna_alerts');
    return { data: alertRow(a) };
});

on('put', '/admin/sakuna/alerts/:ref', ({ params, body }) => {
    const a = findAlert(params.ref);
    if (a.status !== 'Draft') refuse(409, 'NOT_A_DRAFT', 'Only a draft can be edited. A released alert is cancelled and a new one sent.');
    alertFields(a, body);
    persist('sakuna_alerts');
    return { data: { ...alertRow(a), body: { fil: a.body_fil, en: a.body_en } } };
});

on('post', '/admin/sakuna/alerts/:ref/publish', ({ params }) => {
    const a = findAlert(params.ref);
    if (a.status !== 'Draft') refuse(409, 'ALREADY_RELEASED', `${a.ref} is already ${a.status === 'Released' ? 'released' : a.status.toLowerCase()}.`);
    if (expired(a)) refuse(422, 'EXPIRED', 'This alert has already ended. Change its end time first.');
    const { recipients, reach } = reachFor(a.target_barangays, a.channels, rng(SEED + lastNo(a.ref)));
    Object.assign(a, { status: 'Released', published_at: nowIso(), recipients, reach });
    persist('sakuna_alerts');
    return { data: alertRow(a) };
});

on('post', '/admin/sakuna/alerts/:ref/cancel', ({ params, body }) => {
    const a = findAlert(params.ref);
    if (String(body.reason || '').trim().length < 3) fail(422, 'Give the reason for cancelling.', { reason: ['At least 3 characters.'] });
    if (a.status !== 'Released') refuse(409, 'NOT_RELEASED', 'Only a released alert can be cancelled.');
    Object.assign(a, { status: 'Cancelled', cancelled_at: nowIso(), cancel_reason: String(body.reason).trim() });
    persist('sakuna_alerts');
    return { data: { ...alertRow(a), cancellation_reached: a.recipients } };
});

on('get', '/admin/sakuna/hotlines', () => ({ data: HOT().map((h) => ({ ...h })) }));

on('post', '/admin/sakuna/hotlines', ({ body }) => {
    need(body, ['office', 'contact']);
    const rows = HOT();
    const h = { id: rows.reduce((m, x) => Math.max(m, x.id), 0) + 1, office: String(body.office).trim(), position: orNull(body.position), contact: String(body.contact).trim() };
    rows.push(h);
    persist('sakuna_hotlines');
    return { data: h };
});

on('put', '/admin/sakuna/hotlines/:id', ({ params, body }) => {
    const h = HOT().find((x) => String(x.id) === String(params.id));
    if (!h) fail(404, 'Hotline not found.');
    if (!blank(body.office)) h.office = String(body.office).trim();
    if ('position' in body) h.position = orNull(body.position);
    if (!blank(body.contact)) h.contact = String(body.contact).trim();
    persist('sakuna_hotlines');
    return { data: h };
});

on('delete', '/admin/sakuna/hotlines/:id', ({ params }) => {
    const rows = HOT();
    const idx = rows.findIndex((x) => String(x.id) === String(params.id));
    if (idx === -1) fail(404, 'Hotline not found.');
    const [gone] = rows.splice(idx, 1);
    persist('sakuna_hotlines');
    return { data: gone, message: 'Hotline archived.' };
});

/* ====================================================================
 * Vulnerability
 * ==================================================================== */

on('get', '/admin/sakuna/vulnerability/livelihood', ({ query }) => {
    const b = scopeOf() || orNull(query.barangay);
    const all = livelihoodModel().filter((x) => !b || x.barangay === b);
    const unclassified = total(all.filter((x) => !x.code), (x) => x.residents);
    const rows = all.filter((x) => x.code
        && (!query.livelihood_code || x.code === query.livelihood_code)
        && (query.livelihood_code || !query.livelihood_group || x.code.startsWith(query.livelihood_group))
        && (!query.flood_risk || x.risk === query.flood_risk));
    const byBarangay = {};
    rows.forEach((x) => {
        const o = byBarangay[x.barangay] ||= { barangay: x.barangay, residents: 0, groups: { A: 0, B: 0, C: 0, D: 0 }, flood_risk: { High: 0, Medium: 0, Low: 0, 'not recorded': 0 } };
        o.residents += x.residents;
        o.groups[x.code.charAt(0)] += x.residents;
        o.flood_risk[x.risk] += x.residents;
    });
    const vul = VUL();
    const barangays = Object.values(byBarangay).sort((a, c) => a.barangay.localeCompare(c.barangay)).map((o) => ({
        ...o, households: Math.round(o.residents / 4.2), families: Math.round(o.residents / 3.7), risk_level: vul.find((v) => v.barangay === o.barangay)?.risk_level ?? null,
    }));
    const items = Object.entries(rows.reduce((o, x) => { o[x.code] = (o[x.code] || 0) + x.residents; return o; }, {}))
        .sort((a, c) => c[1] - a[1]).map(([code, n]) => ({ code, label: livelihoodOf(code).full_label, residents: n }));
    const residents = total(rows, (x) => x.residents);
    return {
        data: {
            barangays, items,
            totals: { residents, households: total(barangays, (o) => o.households), families: total(barangays, (o) => o.families) },
            unclassified, flood_risk_recorded: true,
            notes: [
                'A livelihood alone does not make a resident vulnerable; read it with the hazard and exposure of where they live.',
                'Counts are of residents classified on the DRRM list; those not yet classified are counted apart.',
            ],
        },
    };
});

on('get', '/admin/sakuna/registered-people', ({ query }) => {
    const codes = PEOPLE_KINDS[query.kind];
    if (!codes) fail(422, 'Choose farmers, fisherfolk or businesses.', { kind: ['Required.'] });
    const b = scopeOf() || orNull(query.barangay);
    const q = norm(query.q);
    return {
        data: registeredPeople().filter((p) => codes.includes(p.code) && (!b || p.barangay === b) && (!q || norm(p.name).includes(q) || norm(p.ref).includes(q)))
            .slice(0, 20).map(({ code, ...p }) => p),
    };
});

on('get', '/admin/sakuna/vulnerability', ({ query }) => listOf(VUL().filter((v) => inScope(v.barangay)).map(vulRow), query));

function vulPayload(v, body) {
    ['population', 'households', 'vulnerable', 'exposed', 'evac_cap', 'readiness_score', 'completeness'].forEach((k) => { if (k in body) v[k] = numOrNull(body[k]); });
    ['focal', 'notes'].forEach((k) => { if (k in body) v[k] = orNull(body[k]); });
    if (!blank(body.barangay)) v.barangay = body.barangay;
    if (Array.isArray(body.hazards)) v.hazards = body.hazards;
    if (!blank(body.last_assessed)) v.last_assessed = body.last_assessed;
    v.risk_level = orNull(body.risk_level) || deriveRisk(v);
}

on('post', '/admin/sakuna/vulnerability', ({ body }) => {
    need(body, ['barangay']);
    const rows = VUL();
    if (rows.some((v) => v.barangay === body.barangay)) refuse(409, 'ALREADY_ASSESSED', `${body.barangay} already has an assessment; edit it instead.`);
    const v = { id: rows.reduce((m, x) => Math.max(m, x.id), 0) + 1, ref: yearRef(rows, 'VUL'), hazards: [], last_assessed: localDay(new Date()), status: 'Draft', approved_at: null };
    vulPayload(v, body);
    rows.push(v);
    persist('sakuna_vulnerability');
    return { data: vulRow(v) };
});

on('put', '/admin/sakuna/vulnerability/:ref', ({ params, body }) => {
    const v = VUL().find((x) => x.ref === params.ref);
    if (!v || !inScope(v.barangay)) fail(404, 'Assessment not found.');
    vulPayload(v, body);
    persist('sakuna_vulnerability');
    return { data: vulRow(v) };
});

on('post', '/admin/sakuna/vulnerability/:ref/approve', ({ params }) => {
    const v = VUL().find((x) => x.ref === params.ref);
    if (!v || !inScope(v.barangay)) fail(404, 'Assessment not found.');
    if (v.status === 'Approved') refuse(409, 'ALREADY_APPROVED', `${v.barangay}'s assessment is already approved.`);
    v.status = 'Approved';
    v.approved_at = nowIso();
    persist('sakuna_vulnerability');
    return { data: vulRow(v) };
});

/* ====================================================================
 * BDRRMC capture forms
 * ==================================================================== */

on('get', '/admin/sakuna/bdrrmc-forms', () => ({ data: FORM_DEFS.map((d) => ({ key: d.key, name: d.name, code: d.code, desc: d.desc, columns: d.columns, meta: [] })) }));

on('get', '/admin/sakuna/bdrrmc-forms/submissions', ({ query }) => {
    const rows = SUB().filter((s) => inScope(s.barangay)).sort(newestFirst('submitted_at')).map(submissionRow);
    return listOf(rows, query, ['sort']);
});

on('get', '/admin/sakuna/bdrrmc-forms/submissions/:ref', ({ params }) => {
    const s = SUB().find((x) => x.ref === params.ref);
    if (!s || !inScope(s.barangay)) fail(404, 'Submission not found.');
    return { data: submissionRow(s) };
});

on('post', '/admin/sakuna/bdrrmc-forms/submissions/:ref/approve', ({ params }) => {
    const s = SUB().find((x) => x.ref === params.ref);
    if (!s || !inScope(s.barangay)) fail(404, 'Submission not found.');
    if (s.status !== 'Submitted') refuse(409, 'NOT_SUBMITTED', `${s.ref} is already ${s.status.toLowerCase()}.`);
    if (s.submitted_by === me().name) refuse(403, 'OWN_SUBMISSION', 'A form is approved by someone other than the person who saved it.');
    Object.assign(s, { status: 'Approved', approved_by: me().name, approved_at: nowIso() });
    persist('sakuna_bdrrmc');
    return { data: submissionRow(s) };
});

on('get', '/admin/sakuna/bdrrmc-forms/:key/draft', ({ params, query }) => {
    if (params.key === 'evacuees') {
        if (blank(query.center)) fail(422, 'Choose the evacuation centre.', { center: ['Required.'] });
        return { data: evacueeDraft(findCenter(query.center), orNull(query.as_of)) };
    }
    if (params.key === 'rds') {
        need(query, ['operation', 'barangay']);
        if (!inScope(query.barangay)) fail(403, 'That barangay is outside your scope.');
        return { data: rdsDraft({ operation: query.operation, barangay: query.barangay, date: orNull(query.date), center: orNull(query.center) }) };
    }
    return fail(404, 'A draft of this form is not available.');
});

on('post', '/admin/sakuna/bdrrmc-forms/:key/submit', ({ params, body }) => {
    const def = FORM_DEFS.find((d) => d.key === params.key);
    if (!def) fail(404, 'BDRRMC form not found.');
    need(body, ['barangay']);
    if (!Array.isArray(body.rows) || !body.rows.length) fail(422, 'Fill in at least one row.', { rows: ['At least one row.'] });
    if (!inScope(body.barangay)) fail(403, 'That barangay is outside your scope.');
    const rows = SUB();
    const meta = { ...(body.meta || {}), definition: { columns: def.columns }, source: body.source || { kind: 'manual' }, provisional: false };
    if (def.key === 'evacuees') {
        const people = total(body.rows, (r) => BRACKETS.reduce((s, b) => s + (Number(r[`${b}m`]) || 0) + (Number(r[`${b}f`]) || 0), 0));
        meta.summary = { headcount: people, grand_total: people };
    }
    const s = {
        ref: yearRef(rows, 'BDF'), form: def.key, barangay: body.barangay, period: orNull(body.period), rows: body.rows, meta, status: 'Submitted',
        submitted_by: me().name, submitted_at: nowIso(), approved_by: null, approved_at: null,
    };
    rows.unshift(s);
    persist('sakuna_bdrrmc');
    return { data: submissionRow(s) };
});

/* ====================================================================
 * Reports
 * ==================================================================== */

on('get', '/admin/sakuna/reports/summary', ({ query }) => ({ data: sakunaReport(query).summary }));

on('get', '/admin/sakuna/reports/incidents', ({ query }) => page(sakunaReport(query).rows, { page: query.page, per_page: query.per_page }));

on('post', '/admin/sakuna/reports/export', ({ body }) => {
    if (!['XLSX', 'PDF'].includes(body.format)) fail(422, 'Choose XLSX or PDF.', { format: ['Required.'] });
    const { f, summary, rows } = sakunaReport(body);
    return { data: { title: 'Sakuna Disaster Report', generated_at: nowIso(), generated_by: me().name, filters: f, summary, rows } };
});

on('get', '/admin/sakuna/reports/incident/:ref', ({ params }) => {
    const i = findIncident(params.ref);
    const detail = incidentDetail(i, true);
    const { persons, timeline } = detail;
    delete detail.persons;
    delete detail.timeline;
    delete detail.available_verbs;
    const moves = RES().flatMap((x) => x.movements.filter((m) => m.incident_ref === i.ref).map((m) => ({ ...m, resource: x }))).sort((a, b) => ms(a.at) - ms(b.at));
    const byResource = moves.reduce((o, m) => { (o[m.resource.ref] ||= []).push(m); return o; }, {});
    const damage = DMG().filter((d) => d.incident_ref === i.ref).sort((a, b) => ms(a.created_at) - ms(b.created_at));
    return {
        data: {
            title: 'Sakuna Incident Report',
            generated_at: nowIso(),
            generated_by: me().name,
            incident: detail,
            timeline,
            resources: {
                items: Object.values(byResource).map((set) => {
                    const x = set[0].resource;
                    const deployed = total(set.filter((m) => m.verb === 'deploy'), (m) => m.quantity);
                    const returned = total(set.filter((m) => m.verb === 'return'), (m) => m.quantity);
                    const back = set.filter((m) => m.verb === 'return');
                    return {
                        ref: x.ref, name: x.name, category: x.category, unit: x.unit, deployed, returned, still_out: Math.max(0, deployed - returned),
                        first_deployed_at: set.find((m) => m.verb === 'deploy')?.at ?? null, last_returned_at: back.length ? back[back.length - 1].at : null,
                    };
                }),
                movements: moves.map((m) => ({ resource: m.resource.name, unit: m.resource.unit, verb: m.verb, quantity: m.quantity, at: m.at, by: m.actor })),
            },
            damage: {
                reports: damage.length,
                units_affected: total(damage, (d) => d.units_affected),
                estimated_cost: Math.round(total(damage, (d) => d.estimated_cost) * 100) / 100,
                list: damage.map((d) => ({ ref: d.ref, sector: d.sector, barangay: d.barangay, status: d.status, units_affected: Number(d.units_affected) || 0, estimated_cost: Math.round((Number(d.estimated_cost) || 0) * 100) / 100, recorded_at: d.created_at })),
            },
            persons,
            notes: [
                'Evacuation and relief records belong to a centre or a relief operation, not to an incident, so they are not part of this report.',
                persons === null
                    ? 'Persons recorded under the incident are shown only to those who may view Missing Persons, where it is switched on.'
                    : 'Persons recorded under the incident are listed with their current status.',
            ],
        },
    };
});

/* ====================================================================
 * Public (resident) endpoints
 * ==================================================================== */

on('get', '/sakuna/centers', ({ query }) => page(CEN().map(centerRow), { page: query.page, per_page: query.per_page }));

on('get', '/hotlines', () => ({ data: HOT().map((h) => ({ ...h })) }));

on('get', '/alerts', ({ query }) => ({
    data: liveAlerts(orNull(query.barangay)).map((a) => ({
        ref: a.ref, type: a.type, level: a.level, title: { fil: a.title_fil, en: a.title_en }, body: { fil: a.body_fil, en: a.body_en },
        barangays: a.target_barangays, published_at: a.published_at, expires_at: a.expires_at,
    })),
}));

/* ====================================================================
 * What the dashboards and reports count (modules/dashboard.js)
 * ==================================================================== */

/** The Sakuna records as their own pages list them, for the dashboards' counts. */
export function dashboardSakuna() {
    const incidents = INC().map((i) => {
        const last = (i.events || []).reduce((t, e) => (ms(e.at) > ms(t) ? e.at : t), i.reported);
        return {
            ref: i.ref, title: i.title, type: i.type, severity: i.severity, barangay: i.barangay, status: i.status, open: !CLOSED.includes(i.status),
            reported: i.reported, updated: last, lat: i.lat, lng: i.lng, mapped: i.lat !== null && i.lat !== undefined,
            assigned_name: nameOf(i.assigned_to), events: (i.events || []).map((e) => ({ ...e })),
        };
    });
    const centers = CEN().filter((c) => c.status === 'Processing').map((c) => {
        const o = occupancy(c);
        const inside = EVAC().filter((f) => f.status === 'Processing' && f.center_ref === c.ref);
        return { ref: c.ref, name: c.name, barangay: c.barangay, families: o.families, individuals: o.individuals, capacity: o.capacity, members: inside.flatMap((f) => f.members || []) };
    });
    return {
        incidents,
        centers,
        alerts: liveAlerts().map((a) => ({ ref: a.ref, type: a.type, level: a.level, title: { en: a.title_en, fil: a.title_fil }, published_at: a.published_at, barangays: a.target_barangays })),
        alert_drafts: ALR().filter((a) => a.status === 'Draft').length,
        relief: REL().map((d) => ({ ref: d.ref, barangay: d.barangay, beneficiary: d.beneficiary_name, status: d.status, created_at: d.created_at, distributed_at: d.distributed_at })),
        damage: DMG().map((d) => ({ ref: d.ref, barangay: d.barangay, sector: d.sector, estimated_cost: Number(d.estimated_cost) || 0, status: d.status, created_at: d.created_at })),
        persons: CAS().map((p) => ({ ref: p.ref, kind: p.kind, status: p.status, barangay: p.barangay || p.place_barangay || null, validation: p.validation || 'For validation' })),
        forms: SUB().map((s) => ({ ref: s.ref, barangay: s.barangay, status: s.status })),
    };
}
