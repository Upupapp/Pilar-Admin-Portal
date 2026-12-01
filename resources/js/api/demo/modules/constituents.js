// Constituents: the resident registry (individuals, families, households),
// citizen account verification, data quality and merges, profiling coverage,
// resident imports, data requests, ID scans, the people search, and the
// public list of Pilar's 49 barangays.
//
// One registry is seeded once (rng 4714) and split into collections, so every
// member points at a real household and family, and every citizen account at
// a real resident record. Shapes follow the API contract: list rows carry the
// record axes `status` (Active / Under Review) and `verification`
// (Unverified / For Validation / Partially Verified / Verified); a citizen
// account carries `status` (residency), `identity_status` and `access_level`.
import { on, collection, persist, page, one, fail, rng, pick, int, daysAgo, dateOnly, BARANGAYS, fixtures, FIRST_NAMES_F, FIRST_NAMES_M, SURNAMES } from '../core';

/* ---------------------------------------------------------------- vocab */

const LADDER = ['Unverified', 'For Validation', 'Partially Verified', 'Verified'];
const ACTIVITY = ['Active', 'Under Review'];
const COVERAGE = ['Not Started (Re-visit Required)', 'In Progress', 'Needs Follow-up', 'Complete'];
const TRIAGE = ['Open', 'In Review', 'Resolved'];
const DQ_TYPES = ['Duplicate Suspected', 'Orphaned Record', 'Incomplete Profile'];
const PROGRAMS = ['4Ps (Pantawid Pamilyang Pilipino Program)', 'OSCA (Senior Citizen)', 'PWD Assistance', 'Solo Parent Welfare', 'Other Government Assistance'];
const INCOME = ['Below ₱5,000', '₱5,000–₱9,999', '₱10,000–₱14,999', '₱15,000–₱24,999', '₱25,000–₱49,999'];
const EDU_ADULT = ['Elementary Graduate', 'High School Level', 'High School Graduate', 'High School Graduate', 'Senior High School Graduate', 'Vocational / Tech-Voc', 'College Level', 'College Graduate'];
// Pilar's economy: coconut farming, fishing in Pilar Bay, prawn and mud-crab culture, the
// Panlatuan shipbuilding yards, the port and its ferries, small stores and tricycles.
const OCC_M = ['Fisherfolk', 'Fisherfolk', 'Fisherfolk', 'Coconut Farmer', 'Coconut Farmer', 'Copra Maker', 'Rice Farmer', 'Prawn Pond Caretaker', 'Mud Crab Grower', 'Boat Builder (Shipyard)', 'Tricycle Driver', 'Tricycle Driver', 'Port Worker (Pilar Port)', 'Ferry Crew', 'Abaca Stripper', 'Carpenter', 'Construction Worker', 'Barangay Tanod', 'Government Employee', 'Overseas Filipino Worker', 'Fish Vendor', 'Unemployed'];
const OCC_F = ['Housekeeper', 'Housekeeper', 'Sari-sari Store Owner', 'Sari-sari Store Owner', 'Fish Vendor', 'Dried Fish Processor', 'Coconut Farmer', 'Mud Crab Grower', 'Public School Teacher', 'Barangay Health Worker', 'Day Care Worker', 'Government Employee', 'Market Vendor', 'Dressmaker', 'Online Seller', 'Unemployed'];
const ID_TYPES = ['PhilSys National ID', "Driver's License (LTO)", 'UMID', 'Postal ID', "Voter's ID", 'Senior Citizen ID'];
const TAG_FORMS = {
    senior: ['senior', 'senior citizen'],
    pwd: ['pwd'],
    '4ps': ['4ps', '4ps beneficiary'],
    solo_parent: ['solo_parent', 'solo parent'],
    osca: ['osca', 'osca member'],
};

/* ------------------------------------------------------------- helpers */

const RBAC = fixtures.pilar_rbac?.accounts || [];
const nowIso = () => new Date().toISOString();
const today = () => dateOnly(nowIso());

function actor() {
    let id = null;
    try {
        id = localStorage.getItem('pilar_demo_v1:signed_in') || sessionStorage.getItem('pilar_demo_v1:signed_in');
    } catch {
        id = null;
    }
    const key = String(id || '').toLowerCase();
    return RBAC.find((a) => [a.id, a.email, a.name].filter(Boolean).map((v) => String(v).toLowerCase()).includes(key)) || RBAC[0] || { name: 'Records Officer', scope: 'Municipal' };
}
const inScope = (barangay) => {
    const s = actor().scope;
    return !s || s === 'Municipal' || barangay === s;
};

function failCode(status, code, message) {
    const error = new Error(message);
    error.demoResponse = { status, data: { message, code } };
    throw error;
}
function invalid(errors) {
    fail(422, Object.values(errors)[0][0], errors);
}

function seedOf(text) {
    let h = 2166136261;
    for (const ch of String(text)) {
        h ^= ch.charCodeAt(0);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function ageOf(dob) {
    if (!dob) return null;
    const d = new Date(dob + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return null;
    const n = new Date();
    let a = n.getFullYear() - d.getFullYear();
    if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a -= 1;
    return a;
}
function dobFor(age, r) {
    const d = new Date();
    d.setFullYear(d.getFullYear() - age - 1, int(r, 0, 11), int(r, 1, 28));
    if (ageOf(ymd(d)) > age) d.setFullYear(d.getFullYear() + 1);
    return ymd(d);
}
function ymd(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseDate(text) {
    const d = new Date(text);
    return Number.isNaN(d.getTime()) ? null : ymd(d);
}
const fullName = (p) => `${p.first_name} ${p.middle_name ? p.middle_name.charAt(0) + '. ' : ''}${p.last_name}${p.suffix ? ' ' + p.suffix : ''}`;
const longName = (p) => [p.first_name, p.middle_name, p.last_name, p.suffix].filter(Boolean).join(' ');
const mobile = (r) => `09${int(r, 15, 99)}${String(int(r, 0, 9999999)).padStart(7, '0')}`;
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
const blank = (v) => v === undefined || v === null || String(v).trim() === '';
const clean = (v) => (blank(v) ? null : typeof v === 'string' ? v.trim() : v);
const weighted = (r, pairs) => {
    const total = pairs.reduce((n, [, w]) => n + w, 0);
    let x = r() * total;
    for (const [v, w] of pairs) {
        x -= w;
        if (x <= 0) return v;
    }
    return pairs[pairs.length - 1][0];
};
const tagKey = (t) => {
    const low = String(t || '').trim().toLowerCase();
    return Object.keys(TAG_FORMS).find((k) => TAG_FORMS[k].includes(low)) || low;
};
const avatar = (file) => (file ? '/' + String(file).replace(/^\/+/, '') : null);
const mime = (url) => (/\.png$/i.test(url || '') ? 'image/png' : 'image/jpeg');

function sortBy(list, query, fallback, dirFallback = 'asc') {
    const raw = String(query.sort || fallback || '');
    if (!raw) return list;
    const desc = raw.startsWith('-') || (query.direction || (query.sort ? 'asc' : dirFallback)) === 'desc';
    const key = raw.replace(/^-/, '');
    return [...list].sort((a, b) => {
        const x = a[key] ?? '';
        const y = b[key] ?? '';
        return (x > y ? 1 : x < y ? -1 : 0) * (desc ? -1 : 1);
    });
}
const paging = (query) => ({ page: query.page, per_page: query.per_page });

/* ---------------------------------------------------- barangay figures */

// 2020 census population per barangay (config/pilar.php barangay_profiles).
const PROFILES = fixtures.pilar?.barangay_profiles || {};
const populationOf = (name) => Number(PROFILES[name]?.population_2020) || 0;
const householdsOf = (population) => Math.round(population / 4.6);

/** `n` barangay names, shared out by largest remainder on population, in a shuffled order. */
function populationSlots(n, r) {
    const all = BARANGAYS.reduce((sum, b) => sum + populationOf(b), 0) || 1;
    const quotas = BARANGAYS.map((b) => ({ b, q: (populationOf(b) / all) * n }));
    const slots = [];
    quotas.forEach(({ b, q }) => { for (let k = 0; k < Math.floor(q); k++) slots.push(b); });
    [...quotas].sort((x, y) => (y.q - Math.floor(y.q)) - (x.q - Math.floor(x.q))).slice(0, n - slots.length).forEach(({ b }) => slots.push(b));
    for (let i = slots.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    return slots;
}

/* ----------------------------------------------------------- the world */

let WORLD = null;

function world() {
    if (WORLD) return WORLD;
    const r = rng(4714);
    const residents = [];
    const households = [];
    const families = [];
    let resNo = 1011;
    const secretaryOf = (b) => RBAC.find((a) => a.roleKey === 'barangay_secretary' && a.scope === b)?.name || 'Bienvenido Salazar';

    // The barangays of the households without a citizen account: slots shared
    // out in proportion to each barangay's 2020 census population.
    const holderCount = (fixtures.pilar_citizens?.accounts || []).filter((a) => a.id !== 'PLR-RES-2026-2101').length;
    const pool = populationSlots(Math.max(1, 45 - holderCount), r);

    function makePerson(o) {
        const p = {
            ref: o.ref || `PLR-RES-2025-${resNo++}`,
            first_name: o.first_name,
            middle_name: o.middle_name ?? null,
            last_name: o.last_name,
            suffix: o.suffix ?? null,
            sex: o.sex,
            dob: o.dob,
            civil_status: o.civil_status,
            barangay: o.barangay,
            sitio: o.sitio ?? null,
            relation: o.relation ?? null,
            contact: o.contact ?? null,
            occupation: o.occupation ?? null,
            education: o.education ?? null,
            income_range: o.income_range ?? null,
            livelihood: null,
            tags: [],
            status: 'Active',
            verification: o.verification || 'Unverified',
            review_note: null,
            reviewed_by: null,
            reviewed_at: null,
            household_ref: o.household_ref ?? null,
            family_ref: o.family_ref ?? null,
            imported_from: o.imported_from ?? null,
            guardian: null,
            guardian_withheld: false,
            sector_ids: [],
            created_at: o.created_at || daysAgo(int(r, 120, 900), r),
            updated_at: null,
            archived: null,
            merged_into: null,
            history: [],
        };
        p.name = fullName(p);
        p.updated_at = daysAgo(int(r, 3, 110), r);
        const age = ageOf(p.dob);
        if (age !== null) {
            if (p.occupation === null) {
                if (age < 5) p.occupation = null;
                else if (age < 22) p.occupation = 'Student';
                else if (age >= 66 && r() < 0.6) p.occupation = 'Retired';
                else p.occupation = pick(r, p.sex === 'Female' ? OCC_F : OCC_M);
            }
            if (p.education === null) {
                if (age < 6) p.education = 'No Formal Education';
                else if (age < 13) p.education = 'Elementary Level';
                else if (age < 16) p.education = 'High School Level';
                else if (age < 19) p.education = 'Senior High School Level';
                else p.education = pick(r, EDU_ADULT);
            }
            if (p.income_range === null && age >= 15) {
                p.income_range = ['Student', 'Unemployed', 'Retired'].includes(p.occupation)
                    ? 'No Income'
                    : ['Government Employee', 'Public School Teacher', 'Overseas Filipino Worker'].includes(p.occupation) ? pick(r, INCOME.slice(2)) : pick(r, INCOME.slice(0, 3));
            }
            if (p.contact === null && age >= 16) p.contact = mobile(r);
            if (!p.civil_status) p.civil_status = age < 18 ? 'Single' : pick(r, ['Single', 'Single', 'Married', 'Live-in']);
        }
        residents.push(p);
        return p;
    }

    function verificationPick() {
        return weighted(r, [['Verified', 45], ['Partially Verified', 30], ['Unverified', 18], ['For Validation', 7]]);
    }

    function familyMembers(fam, hh, head, opts) {
        const members = [head];
        const fe = (a, b) => (a.sex === 'Female' ? a : b && b.sex === 'Female' ? b : null);
        let spouse = null;
        if (opts.spouse) {
            spouse = makePerson({
                first_name: pick(r, head.sex === 'Male' ? FIRST_NAMES_F : FIRST_NAMES_M),
                middle_name: pick(r, SURNAMES),
                last_name: head.last_name,
                sex: head.sex === 'Male' ? 'Female' : 'Male',
                dob: dobFor(Math.max(19, ageOf(head.dob) + int(r, -6, 4)), r),
                civil_status: head.civil_status === 'Live-in' ? 'Live-in' : 'Married',
                barangay: hh.barangay,
                sitio: hh.sitio,
                relation: opts.spouseRelation || 'Spouse',
                household_ref: hh.ref,
                family_ref: fam.ref,
                verification: fam.verification,
            });
            members.push(spouse);
        }
        const mother = fe(head, spouse);
        const youngest = Math.min(ageOf(head.dob), spouse ? ageOf(spouse.dob) : 99);
        for (let k = 0; k < opts.kids; k++) {
            const sex = r() < 0.5 ? 'Female' : 'Male';
            const top = youngest - 19;
            if (top < 0) break;
            const age = int(r, Math.max(0, youngest - 42), top);
            members.push(makePerson({
                first_name: pick(r, sex === 'Female' ? FIRST_NAMES_F : FIRST_NAMES_M),
                middle_name: mother ? mother.middle_name : pick(r, SURNAMES),
                last_name: head.last_name,
                sex,
                dob: dobFor(age, r),
                civil_status: 'Single',
                barangay: hh.barangay,
                sitio: hh.sitio,
                relation: opts.kidRelation || (sex === 'Female' ? 'Daughter' : 'Son'),
                household_ref: hh.ref,
                family_ref: fam.ref,
                verification: r() < 0.8 ? fam.verification : pick(r, LADDER),
            }));
        }
        return members;
    }

    function newHousehold(n, barangay, surname) {
        const purok = `Purok ${int(r, 1, 7)}`;
        const h = {
            ref: `HH-PLR-${String(n).padStart(4, '0')}`,
            label: `${surname} Household`,
            status: 'Active',
            verification: verificationPick(),
            barangay,
            sitio: purok,
            address: `${purok}, Brgy. ${barangay}, Pilar, Sorsogon`,
            head_ref: null,
            dwelling_type: weighted(r, [['Single Detached', 6], ['Single Attached', 2], ['Informal Settler', 1], ['Apartment', 1]]),
            housing_tenure: weighted(r, [['Owner', 6], ['Renter', 1], ['Shared', 2]]),
            electricity: weighted(r, [['Yes', 7], ['Solar', 1], ['No', 1]]),
            water: weighted(r, [['Yes', 4], ['Deep Well', 3], ['None', 1]]),
            toilet: weighted(r, [['Yes', 6], ['No', 1]]),
            flood_risk: weighted(r, [['Low', 4], ['Medium', 3], ['High', 2]]),
            created_at: daysAgo(int(r, 200, 900), r),
        };
        households.push(h);
        return h;
    }
    function newFamily(n, hh, surname, type) {
        const f = {
            ref: `FAM-PLR-${String(n).padStart(4, '0')}`,
            label: `${surname} Family`,
            surname,
            family_type: type,
            status: 'Active',
            verification: hh.verification === 'Verified' && r() < 0.8 ? 'Verified' : verificationPick(),
            barangay: hh.barangay,
            sitio: hh.sitio,
            household_ref: hh.ref,
            head_ref: null,
            programs: [],
            notes: null,
            created_at: hh.created_at,
        };
        families.push(f);
        return f;
    }

    // The residents with citizen accounts in config/pilar_citizens.php head
    // the first households; the one still unmatched (2026-2101) has no record.
    const fixtureAccounts = fixtures.pilar_citizens?.accounts || [];
    const holders = fixtureAccounts.filter((a) => a.id !== 'PLR-RES-2026-2101');
    let famNo = 1;

    for (let h = 0; h < 45; h++) {
        const holder = holders[h] || null;
        const barangay = holder ? holder.barangay : pool[(h - holderCount + pool.length) % pool.length];
        let head;
        let hh;
        let famA;
        if (holder) {
            const words = holder.fullName.split(/\s+/);
            const firstCount = holder.firstName.split(/\s+/).length;
            const lastCount = holder.lastName.split(/\s+/).length;
            const middle = words.slice(firstCount, words.length - lastCount).join(' ') || null;
            hh = newHousehold(h + 1, barangay, holder.lastName);
            hh.sitio = holder.purok || hh.sitio;
            hh.address = holder.address || hh.address;
            famA = newFamily(famNo++, hh, holder.lastName, holder.civilStatus === 'Married' ? 'Nuclear' : 'Single Parent');
            head = makePerson({
                ref: holder.id,
                first_name: holder.firstName,
                middle_name: middle,
                last_name: holder.lastName,
                sex: holder.sex,
                dob: parseDate(holder.birthdate) || dobFor(30, r),
                civil_status: holder.civilStatus,
                barangay,
                sitio: hh.sitio,
                relation: 'Head',
                contact: String(holder.mobile || '').replace(/\s+/g, ''),
                occupation: holder.occupation,
                household_ref: hh.ref,
                family_ref: famA.ref,
                verification: holder.status === 'Approved' ? 'Verified' : 'For Validation',
            });
            if (holder.civilStatus !== 'Married') famA.family_type = 'Nuclear';
        } else {
            const old = h >= 30 && h < 40;
            const sex = r() < 0.72 ? 'Male' : 'Female';
            const last = pick(r, SURNAMES);
            hh = newHousehold(h + 1, barangay, last);
            famA = newFamily(famNo++, hh, last, old ? 'Extended' : 'Nuclear');
            const age = old ? int(r, 56, 80) : int(r, 26, 74);
            const married = r() < 0.62;
            head = makePerson({
                first_name: pick(r, sex === 'Female' ? FIRST_NAMES_F : FIRST_NAMES_M),
                middle_name: pick(r, SURNAMES.filter((s) => s !== last)),
                last_name: last,
                sex,
                dob: dobFor(age, r),
                civil_status: married ? 'Married' : age > 62 ? 'Widowed' : pick(r, ['Single', 'Separated']),
                barangay,
                sitio: hh.sitio,
                relation: 'Head',
                household_ref: hh.ref,
                family_ref: famA.ref,
                verification: famA.verification,
            });
        }
        hh.head_ref = head.ref;
        famA.head_ref = head.ref;
        const married = ['Married', 'Live-in'].includes(head.civil_status);
        const kids = r() < 0.15 ? 2 : r() < 0.45 ? 1 : 0;
        const membersA = familyMembers(famA, hh, head, { spouse: married, kids });
        if (!married && membersA.length > 1) famA.family_type = 'Single Parent';

        // Ten households keep a married child's family under the same roof.
        if (h >= 30 && h < 40) {
            const sex = r() < 0.5 ? 'Male' : 'Female';
            const surname = sex === 'Male' ? head.last_name : pick(r, SURNAMES);
            const famB = newFamily(famNo++, hh, surname, 'Nuclear');
            const childHead = makePerson({
                first_name: pick(r, sex === 'Female' ? FIRST_NAMES_F : FIRST_NAMES_M),
                middle_name: sex === 'Male' ? (head.sex === 'Female' ? head.middle_name : membersA[1]?.middle_name || pick(r, SURNAMES)) : head.last_name,
                last_name: surname,
                sex,
                dob: dobFor(int(r, Math.max(22, ageOf(head.dob) - 40), ageOf(head.dob) - 21), r),
                civil_status: 'Married',
                barangay,
                sitio: hh.sitio,
                relation: sex === 'Female' ? 'Daughter' : 'Son',
                household_ref: hh.ref,
                family_ref: famB.ref,
                verification: famB.verification,
            });
            famB.head_ref = childHead.ref;
            familyMembers(famB, hh, childHead, { spouse: r() < 0.7, spouseRelation: 'Other', kids: int(r, 0, 1), kidRelation: 'Grandchild' });
        }
    }

    // Tags, programs and sector IDs from who the members are.
    const famOf = new Map(families.map((f) => [f.ref, f]));
    const hhOf = new Map(households.map((h) => [h.ref, h]));
    let oscaNo = 2201;
    let pwdNo = 4410;
    let soloNo = 610;
    for (const f of families) {
        if (r() < 0.22) f.programs.push(PROGRAMS[0]);
    }
    for (const p of residents) {
        const age = ageOf(p.dob);
        const fam = famOf.get(p.family_ref);
        const hh = hhOf.get(p.household_ref);
        const tags = [];
        if (age >= 60) tags.push('senior');
        if (age >= 60 && r() < 0.55) tags.push('osca');
        if (age < 18) tags.push('child');
        if (age >= 15 && age <= 30) tags.push('youth');
        if (age >= 15 && age <= 24 && p.occupation === 'Unemployed') tags.push('osy');
        if (/Farmer|Abaca/.test(p.occupation || '')) tags.push('farmer');
        if (fam?.programs.includes(PROGRAMS[0])) tags.push('4ps');
        if (r() < 0.05) tags.push('pwd');
        if (hh?.flood_risk === 'High' && r() < 0.6) tags.push('high_risk');
        if (r() < 0.02) tags.push('ip');
        if (p.relation === 'Head' && fam?.family_type === 'Single Parent' && age < 60) tags.push('solo_parent');
        p.tags = tags;
        const issued = dateOnly(daysAgo(int(r, 60, 1500), r));
        if (tags.includes('osca')) {
            p.sector_ids.push({ sector: 'senior', name: 'Senior Citizen ID', id_number: `OSCA-PLR-${oscaNo++}`, category: null, issued_on: issued, application_kind: 'new', valid_until: null, status: 'active' });
        }
        if (tags.includes('pwd')) {
            const cat = pick(r, ['Orthopedic Disability', 'Visual Disability', 'Hearing Disability', 'Psychosocial Disability']);
            const until = new Date(issued);
            until.setFullYear(until.getFullYear() + 5);
            p.sector_ids.push({ sector: 'pwd', name: 'PWD ID', id_number: `05-6213-000-${String(pwdNo++).padStart(7, '0')}`, category: cat, issued_on: issued, application_kind: 'new', valid_until: ymd(until), status: 'active' });
        }
        if (tags.includes('solo_parent')) {
            const until = new Date(issued);
            until.setFullYear(until.getFullYear() + 1);
            p.sector_ids.push({ sector: 'solo_parent', name: 'Solo Parent ID', id_number: `SP-PLR-${soloNo++}`, category: 'Category A', issued_on: issued, application_kind: 'renewal', valid_until: ymd(until), status: 'active' });
        }
        if (fam) {
            if (tags.includes('osca') && !fam.programs.includes(PROGRAMS[1])) fam.programs.push(PROGRAMS[1]);
            if (tags.includes('pwd') && !fam.programs.includes(PROGRAMS[2])) fam.programs.push(PROGRAMS[2]);
            if (tags.includes('solo_parent') && !fam.programs.includes(PROGRAMS[3])) fam.programs.push(PROGRAMS[3]);
        }
        if (p.verification === 'Verified') {
            p.reviewed_by = secretaryOf(p.barangay);
            p.reviewed_at = daysAgo(int(r, 10, 300), r);
        }
    }
    // A resident's own ticks are stored as words (registryTags reads both).
    const ownTicks = residents.filter((p) => p.tags.includes('senior')).slice(0, 2);
    ownTicks.forEach((p) => { p.tags = p.tags.map((t) => (t === 'senior' ? 'Senior Citizen' : t)); });

    families.forEach((f) => {
        const notes = {
            'Single Parent': 'Head is the sole provider; referred to the MSWDO for the Solo Parent ID.',
            Extended: 'Three generations under one roof.',
        };
        if (r() < 0.35) f.notes = notes[f.family_type] || 'Profiled during the house-to-house RBI update.';
    });

    // Two records the resident is still being checked on.
    residents.filter((p) => p.verification === 'Unverified' && p.relation !== 'Head').slice(0, 2).forEach((p) => { p.status = 'Under Review'; });
    // A profile the barangay sent back with a note.
    const returned = residents.find((p) => p.verification === 'Unverified' && p.contact);
    if (returned) {
        returned.review_note = 'Please add your purok and an emergency contact, then send your profile again.';
        returned.reviewed_by = secretaryOf(returned.barangay);
        returned.reviewed_at = daysAgo(6, r);
    }
    // Incomplete profiles (the Data Quality queue raises them).
    const incomplete = residents.filter((p) => p.relation === 'Spouse' && p.verification !== 'Verified').slice(0, 4);
    incomplete.forEach((p, k) => {
        if (k % 2 === 0) p.dob = null;
        else { p.contact = null; p.sitio = null; }
    });
    // Livelihood words an import could not classify.
    residents.filter((p) => p.occupation === 'Abaca Stripper').slice(0, 3).forEach((p) => {
        p.livelihood = { code: null, label: null, full_label: null, group: null, other: null, status: 'needs_review', source: 'import' };
    });
    // A guardian recorded by hand, and one an ID scan will not hand out.
    const pwds = residents.filter((p) => p.tags.includes('pwd') && ageOf(p.dob) >= 18);
    if (pwds[0]) {
        const g = residents.find((x) => x.household_ref === pwds[0].household_ref && x.ref !== pwds[0].ref && ageOf(x.dob) >= 18);
        pwds[0].guardian = { name: g ? g.name : 'Nenita D. Gerona', relationship: g ? 'Sibling' : 'Aunt', contact: g?.contact || '09171234560', address: hhOf.get(pwds[0].household_ref)?.address || null, individual_ref: g?.ref || null, updated_at: daysAgo(40, r), updated_by: 'Corazon Villareal' };
    }
    const minors = residents.filter((p) => p.dob && ageOf(p.dob) < 18);
    if (minors[3]) minors[3].guardian_withheld = true;

    // Records outside any household: three never linked, three suspected
    // duplicates of someone already on file, two merged away.
    const orphans = [];
    for (let k = 0; k < 3; k++) {
        const sex = k === 1 ? 'Female' : 'Male';
        orphans.push(makePerson({
            first_name: pick(r, sex === 'Female' ? FIRST_NAMES_F : FIRST_NAMES_M),
            middle_name: pick(r, SURNAMES),
            last_name: pick(r, SURNAMES),
            sex,
            dob: dobFor(int(r, 24, 70), r),
            barangay: pool[(k * 7 + 3) % pool.length],
            sitio: `Purok ${int(r, 1, 6)}`,
            verification: 'Unverified',
        }));
    }
    const twinsOf = residents.filter((p) => p.relation === 'Head' && !holders.some((h) => h.id === p.ref)).slice(3, 6);
    const dups = twinsOf.map((p, k) => makePerson({
        first_name: p.first_name,
        middle_name: k === 0 ? null : p.middle_name,
        last_name: k === 2 ? p.last_name.slice(0, -1) + (p.last_name.endsWith('a') ? 'e' : 'a') : p.last_name,
        sex: p.sex,
        dob: p.dob,
        barangay: p.barangay,
        sitio: p.sitio,
        contact: k === 1 ? p.contact : null,
        verification: 'Unverified',
        imported_from: 'IMP-2025-0001',
        created_at: daysAgo(int(r, 40, 80), r),
    }));
    const mergedAway = residents.filter((p) => p.relation === 'Son' && ageOf(p.dob) >= 18).slice(0, 2).map((p) => {
        const m = makePerson({ first_name: p.first_name, middle_name: null, last_name: p.last_name, sex: p.sex, dob: p.dob, barangay: p.barangay, verification: 'Unverified', imported_from: 'IMP-2025-0001' });
        m.archived = 'merged';
        m.merged_into = p.ref;
        return { kept: p, merged: m };
    });

    // The registry record the unmatched account (2026-2101) was recognised as.
    const unmatched = fixtureAccounts.find((a) => a.id === 'PLR-RES-2026-2101');
    let matchRecord = null;
    if (unmatched) {
        matchRecord = makePerson({
            first_name: unmatched.firstName,
            middle_name: 'Bonto',
            last_name: unmatched.lastName,
            sex: unmatched.sex,
            dob: parseDate(unmatched.birthdate),
            barangay: unmatched.barangay,
            sitio: unmatched.purok,
            occupation: unmatched.occupation,
            verification: 'Unverified',
            imported_from: 'IMP-2025-0001',
        });
        const hh = households.find((x) => x.barangay === unmatched.barangay);
        if (hh) {
            const fam = families.find((f) => f.household_ref === hh.ref);
            matchRecord.household_ref = hh.ref;
            matchRecord.family_ref = fam?.ref || null;
            matchRecord.relation = 'Other';
        }
    }

    // The 2025 masterlist import brought in one barangay's households too.
    const importedBarangay = households[20]?.barangay;
    residents.filter((p) => p.barangay === importedBarangay && !p.imported_from && !holders.some((h) => h.id === p.ref)).forEach((p) => { p.imported_from = 'IMP-2025-0001'; });

    /* ---- citizen accounts ---- */
    const accounts = [];
    const photos = fixtures.pilar_citizen_avatars?.photoByAccountId || {};
    const officers = ['Bienvenido Salazar', 'Dexter Villamor', 'Leonora Batac', 'Herminia Cordova'];

    function makeAccount(base, o) {
        const registered = o.registered_at || daysAgo(int(r, 20, 420), r);
        const profile = avatar(photos[base.account_no]);
        const idImage = profile ? profile.replace(/-profile\.(png|jpe?g)$/i, '-id.$1') : null;
        const a = {
            account_no: base.account_no,
            first_name: base.first_name,
            middle_name: base.middle_name || null,
            last_name: base.last_name,
            suffix: base.suffix || null,
            sex: base.sex,
            birthdate: base.birthdate,
            barangay: base.barangay,
            purok: base.purok || null,
            address: base.address || `${base.purok || 'Purok 1'}, Brgy. ${base.barangay}, Pilar, Sorsogon`,
            email: base.email,
            mobile: base.mobile,
            email_verified: true,
            mobile_verified: o.mobile_verified ?? true,
            status: o.status,
            identity_status: o.identity,
            id_status: o.id_status || (o.status === 'Approved' ? 'Approved' : o.status === 'Rejected' ? 'Rejected' : 'Pending Review'),
            photo_pending: false,
            profile_completeness: o.completeness ?? int(r, 55, 95),
            registered_at: registered,
            resident_ref: o.resident_ref ?? null,
            registry_match: o.registry_match ?? null,
            match: o.match || null,
            name_history: [],
            identity: { updated_at: null, current_check_id: null, needs_officer: false, note: 'Identity checks do not establish residency.', checks: [], history: [] },
            residency: { approval_revoked: false, history: [] },
            valid_id: {
                id_type: o.id_type || pick(r, ID_TYPES),
                status: o.status === 'Approved' && o.id_status !== 'Pending Review' ? 'Approved' : o.status === 'Rejected' ? 'Rejected' : 'Pending Review',
                remarks: o.status === 'Rejected' ? o.remarks : null,
                front: idImage ? { name: 'id-front' + idImage.slice(-4), url: idImage, mime: mime(idImage), scan_status: 'clean' } : null,
                back: null,
                selfie: profile ? { name: 'selfie' + profile.slice(-4), url: profile, mime: mime(profile), scan_status: 'clean' } : null,
            },
            photo: { current: null, pending: null },
            messages: [],
        };
        a.name = longName(a);
        if (profile) {
            if (o.photoPending) {
                a.photo.pending = { file: { url: profile, mime: mime(profile), scan_status: 'clean' }, uploaded_at: daysAgo(2, r) };
                a.photo_pending = true;
            } else {
                a.photo.current = { file: { url: profile, mime: mime(profile), scan_status: 'clean' }, approved_at: daysAgo(int(r, 5, 200), r) };
            }
        }
        // Identity: what the resident sent, what the check found, who decided.
        const sent = new Date(new Date(registered).getTime() + 3600000).toISOString();
        a.identity.history.push({ from: null, to: 'Pending', method: 'submitted', reason: null, actor_type: 'citizen', actor_name: a.name, check_id: null, at: sent });
        if (o.identity !== 'Pending') {
            const checkStatus = o.identity === 'Revoked' ? 'Verified' : o.identity;
            a.identity.checks.push(checkFor(a, 1, checkStatus, sent));
            a.identity.current_check_id = 1;
            a.identity.history.push({ from: 'Pending', to: checkStatus, method: 'automated', reason: null, actor_type: 'system', actor_name: null, check_id: 1, at: sent });
        }
        if (o.identity === 'Revoked') {
            a.identity.needs_officer = true;
            a.identity.history.push({ from: 'Verified', to: 'Revoked', method: 'revoked', reason: 'The ID number on file belongs to another registered resident. Asked to appear at the barangay hall with the original ID.', actor_type: 'personnel', actor_name: officers[0], check_id: null, at: daysAgo(9, r) });
        }
        a.identity.updated_at = a.identity.history[a.identity.history.length - 1].at;
        if (o.status === 'Approved' || o.status === 'Rejected' || o.status === 'Archived') {
            const to = o.status === 'Archived' ? 'Approved' : o.status;
            a.residency.history.push({ from_status: 'Pending Review', to_status: to, action: to === 'Approved' ? 'approved' : 'rejected', actor_name: pick(r, officers), reason: to === 'Rejected' ? o.remarks : null, at: daysAgo(int(r, 10, 200), r) });
        }
        if (o.status === 'Archived') {
            a.residency.history.push({ from_status: 'Approved', to_status: 'Archived', action: 'archived', actor_name: officers[1], reason: 'Moved out of Pilar (transferred to Sorsogon City).', at: daysAgo(30, r) });
        }
        a.messages.push(message(a, 1, 'Welcome to the Pilar e-Services portal', 'Your account was created. Send a valid ID so the barangay can confirm you are a resident.', 'account', registered));
        if (o.status === 'Approved' || o.status === 'Archived') a.messages.push(message(a, 2, 'Your account was approved', 'Your residency in Pilar is confirmed. You can now request documents and assistance.', 'account', a.residency.history[0].at));
        if (o.status === 'Rejected') a.messages.push(message(a, 2, 'Your account needs changes', o.remarks, 'account', a.residency.history[0].at));
        accounts.push(a);
        return a;
    }

    holders.forEach((h, k) => {
        const res = residents.find((p) => p.ref === h.id);
        const plan = {
            'PLR-RES-2024-1102': { status: 'Pending Review', identity: 'Verified', photoPending: true },
            'PLR-RES-2024-1056': { status: 'Approved', identity: 'Revoked' },
            'PLR-RES-2024-1145': { status: 'Approved', identity: 'Pending', id_status: 'Pending Review' },
        }[h.id] || { status: 'Approved', identity: 'Verified' };
        makeAccount({
            account_no: h.id,
            first_name: h.firstName,
            middle_name: res?.middle_name,
            last_name: h.lastName,
            sex: h.sex,
            birthdate: res?.dob,
            barangay: h.barangay,
            purok: h.purok,
            address: h.address,
            email: h.email,
            mobile: String(h.mobile || '').replace(/\s+/g, ''),
        }, { ...plan, id_type: h.verifiedIds?.[0]?.type, completeness: h.profileCompleteness, resident_ref: res?.ref || null, mobile_verified: h.mobileVerified !== false, registered_at: daysAgo(int(r, 30, 500), r) });
        if (k === 0 && res) res.verification = 'For Validation';
    });

    // Accounts of residents in the generated households.
    const plans = [
        { status: 'Approved', identity: 'Verified' },
        { status: 'Pending Review', identity: 'Requires Review' },
        { status: 'Approved', identity: 'Verified' },
        { status: 'Pending Review', identity: 'Verified' },
        { status: 'Rejected', identity: 'Failed', remarks: 'The ID photo is too blurred to read. Please send a clearer photo of the front of your ID.' },
        { status: 'Approved', identity: 'Verified' },
        { status: 'Pending Review', identity: 'Pending' },
        { status: 'Approved', identity: 'Verified' },
        { status: 'Archived', identity: 'Verified' },
        { status: 'Pending Review', identity: 'In Progress' },
        { status: 'Approved', identity: 'Verified' },
        { status: 'Pending Review', identity: 'Failed' },
        { status: 'Approved', identity: 'Verified' },
        { status: 'Rejected', identity: 'Verified', remarks: 'The address given is in Donsol, not in Pilar.' },
    ];
    const adults = residents.filter((p) => !p.archived && p.household_ref && ageOf(p.dob) >= 19 && p.contact && !holders.some((h) => h.id === p.ref));
    plans.forEach((plan, k) => {
        const p = adults[(k * 5 + 2) % adults.length];
        if (accounts.some((a) => a.account_no === p.ref)) return;
        makeAccount({
            account_no: p.ref,
            first_name: p.first_name,
            middle_name: p.middle_name,
            last_name: p.last_name,
            sex: p.sex,
            birthdate: p.dob,
            barangay: p.barangay,
            purok: p.sitio,
            email: `${slug(p.first_name)}.${slug(p.last_name)}${int(r, 1, 99)}@email.com`,
            mobile: p.contact,
        }, { ...plan, resident_ref: p.ref });
        if (plan.status === 'Pending Review' && p.verification === 'Unverified') p.verification = 'For Validation';
    });

    // Registrants not yet matched to a record.
    if (unmatched && matchRecord) {
        makeAccount({
            account_no: unmatched.id,
            first_name: unmatched.firstName,
            last_name: unmatched.lastName,
            sex: unmatched.sex,
            birthdate: parseDate(unmatched.birthdate),
            barangay: unmatched.barangay,
            purok: unmatched.purok,
            address: unmatched.address,
            email: unmatched.email,
            mobile: String(unmatched.mobile || '').replace(/\s+/g, ''),
        }, { status: 'Pending Review', identity: 'Verified', photoPending: true, id_type: unmatched.verifiedIds?.[0]?.type, completeness: unmatched.profileCompleteness, registry_match: 'pending', match: { record_ref: matchRecord.ref, source: 'id_document', reasons: ['name', 'birth_date', 'barangay'] } });
    }
    [['Princess', 'Lomibao', 'Female', 23, 'Lourdes'], ['Kevin', 'Dasco', 'Male', 31, 'San Rafael']].forEach(([first, last, sex, age, barangay], k) => {
        makeAccount({
            account_no: `PLR-RES-2026-${2102 + k}`,
            first_name: first,
            middle_name: pick(r, SURNAMES),
            last_name: last,
            sex,
            birthdate: dobFor(age, r),
            barangay,
            purok: `Purok ${int(r, 1, 6)}`,
            email: `${slug(first)}.${slug(last)}@email.com`,
            mobile: mobile(r),
        }, { status: 'Pending Review', identity: k === 0 ? 'Requires Review' : 'Pending', registered_at: daysAgo(int(r, 1, 6), r) });
    });

    /* ---- data quality ---- */
    const issues = [];
    let dqNo = 1;
    const assignees = ['Bienvenido Salazar', 'Dexter Villamor', 'Rowena Aguilar', null];
    const issue = (o) => issues.push({
        ref: `DQI-2026-${String(dqNo++).padStart(3, '0')}`,
        type: o.type,
        severity: o.severity,
        barangay: o.barangay,
        status: o.status || 'Open',
        description: o.description,
        record: o.record,
        merge_candidate: o.merge_candidate || null,
        assigned_to: o.assigned_to === undefined ? pick(r, assignees) : o.assigned_to,
        resolution: o.resolution || null,
        created: o.created || daysAgo(int(r, 3, 60), r),
    });
    dups.forEach((d, k) => issue({
        type: 'Duplicate Suspected',
        severity: k === 0 ? 'High' : 'Medium',
        barangay: d.barangay,
        status: k === 2 ? 'In Review' : 'Open',
        description: `${d.name} (imported ${d.imported_from}) has the same ${d.dob ? 'name and birth date' : 'name'} as ${twinsOf[k].name} in Brgy. ${d.barangay}.`,
        record: d.ref,
        merge_candidate: twinsOf[k].ref,
    }));
    orphans.forEach((o, k) => issue({
        type: 'Orphaned Record',
        severity: k === 0 ? 'High' : 'Low',
        barangay: o.barangay,
        status: k === 2 ? 'In Review' : 'Open',
        description: 'Resident has no linked household or family. The link was not completed during field encoding.',
        record: o.ref,
    }));
    incomplete.forEach((p, k) => issue({
        type: 'Incomplete Profile',
        severity: k === 0 ? 'Medium' : 'Low',
        barangay: p.barangay,
        status: k === 3 ? 'Resolved' : 'Open',
        description: p.dob ? 'No contact number and no purok on the record.' : 'Birth date is missing; age-based programs (OSCA, 4Ps) cannot be checked.',
        record: p.ref,
        resolution: k === 3 ? 'Called the household; details to be added on the next visit.' : null,
    }));
    mergedAway.forEach((m) => issue({
        type: 'Duplicate Suspected',
        severity: 'Medium',
        barangay: m.kept.barangay,
        status: 'Resolved',
        description: `${m.merged.name} repeated ${m.kept.name}; merged into the older record.`,
        record: m.merged.ref,
        merge_candidate: m.kept.ref,
        assigned_to: 'Bienvenido Salazar',
        resolution: 'Merged.',
        created: daysAgo(int(r, 40, 90), r),
    }));
    if (issues.length) issues[issues.length - 1].status = 'Resolved';

    const merges = mergedAway.map((m, k) => ({
        id: k + 1,
        record_type: 'individual',
        kept: m.kept.ref,
        merged: m.merged.ref,
        performed_by: 'Bienvenido Salazar',
        at: daysAgo(30 + k * 12, r),
        reverted_at: null,
        note: 'Same person: same birth date, parents and purok.',
        snapshot: { household_ref: null, family_ref: null },
    }));

    /* ---- imports ---- */
    const importedCount = residents.filter((p) => p.imported_from === 'IMP-2025-0001').length;
    const imports = [
        { ref: 'IMP-2025-0001', filename: `RBI_Masterlist_Brgy_${String(importedBarangay || 'Calpi').replace(/\W+/g, '_')}_2025.xlsx`, format: 'xlsx', status: 'Completed', created: importedCount, filled: 4, skipped: 3, failed: 1, households_created: 2, created_by: 'Bienvenido Salazar', created_at: daysAgo(95, r), scope: null, on_match: 'skip', verification: 'Unverified', undone_by: null, undo_reason: null, undo_summary: null, occupations: {} },
        { ref: 'IMP-2025-0002', filename: 'Lungib_Purok_4_household_list.csv', format: 'csv', status: 'Undone', created: 12, filled: 0, skipped: 0, failed: 0, households_created: 3, created_by: 'Victoria C. Salceda', created_at: daysAgo(70, r), scope: 'Lungib', on_match: 'skip', verification: 'Unverified', undone_by: 'Bienvenido Salazar', undo_reason: 'Wrong file: this was the 2019 list, not the current one.', undo_summary: { removed: 12, kept: 0 }, occupations: {} },
    ];

    /* ---- data requests ---- */
    const reqs = [];
    const approved = accounts.filter((a) => a.status === 'Approved');
    const drKinds = [
        ['name_change', 'Submitted', { reason: 'marriage' }],
        ['correction', 'Submitted', { detail: 'My birth date is wrong on my record. It should be the 14th, not the 4th.' }],
        ['access', 'Under Review', { detail: 'I would like to see what personal information the municipality keeps about me.' }],
        ['name_change', 'Under Review', { reason: 'clerical' }],
        ['portability', 'Completed', { detail: 'Please send me a copy of my record for my scholarship application.' }],
        ['correction', 'Completed', { detail: 'My purok should be Purok 5. We moved last year.' }],
        ['erasure', 'Rejected', { detail: 'Please delete my old mobile number from your records.' }],
        ['correction', 'Submitted', { detail: 'My civil status is now Married.' }],
        ['access', 'Completed', { detail: 'Request for a copy of my household profile.' }],
    ];
    drKinds.forEach(([kind, status, extra], k) => {
        const a = approved[(k * 3 + 1) % approved.length];
        const submitted = daysAgo(int(r, 1, 40), r);
        const closed = ['Completed', 'Rejected'].includes(status);
        const row = {
            ref: `DRQ-2026-${String(k + 1).padStart(4, '0')}`,
            kind,
            status,
            detail: extra.detail || null,
            reason: extra.reason || null,
            current_name: kind === 'name_change' ? a.name : null,
            requested: null,
            proof: null,
            citizen: { account_no: a.account_no, name: a.name, barangay: a.barangay },
            submitted_at: submitted,
            resolved_at: closed ? daysAgo(int(r, 0, 1), r) : null,
            resolution: closed ? (status === 'Completed' ? 'Done. The record was updated and the resident was sent a copy.' : 'Kept: the number is the contact on an open assistance case. It will be removed when the case closes.') : status === 'Under Review' ? 'Checking against the civil registry; we will reply within five working days.' : null,
            handled_by: status === 'Submitted' ? null : pick(r, officers),
        };
        if (kind === 'name_change') {
            if (extra.reason === 'marriage') {
                row.requested = { first_name: a.first_name, middle_name: a.last_name, last_name: pick(r, SURNAMES), suffix: null };
                row.proof = { name: 'psa-marriage-certificate.pdf', url: null, scan_status: 'pending' };
                row.detail = 'Married last June; please use my married name.';
            } else {
                row.requested = { first_name: a.first_name, middle_name: a.middle_name, last_name: a.last_name.endsWith('a') ? a.last_name.slice(0, -1) + 'ia' : a.last_name + 'e', suffix: null };
                row.proof = a.valid_id.front ? { name: 'valid-id.png', url: a.valid_id.front.url, scan_status: 'clean' } : null;
                row.detail = 'My surname was misspelled when I registered.';
            }
        }
        reqs.push(row);
    });

    WORLD = { residents, households, families, accounts, issues, merges, imports, requests: reqs };
    return WORLD;
}

function checkFor(a, id, status, at) {
    const mismatch = status === 'Requires Review';
    const idName = mismatch ? `${a.first_name} ${a.last_name.toUpperCase()}${a.last_name.endsWith('s') ? '' : 'S'}` : longName(a);
    return {
        id,
        provider: 'didit',
        environment: 'live',
        status,
        reasons: status === 'Failed' ? ['document_unreadable'] : mismatch ? ['name_mismatch'] : [],
        comparison: [
            { field: 'name', account: longName(a), id: idName, matches: !mismatch },
            { field: 'birthdate', account: a.birthdate, id: status === 'Failed' ? null : a.birthdate, matches: status === 'Failed' ? null : true },
            { field: 'sex', account: a.sex, id: status === 'Failed' ? null : a.sex, matches: status === 'Failed' ? null : true },
        ],
        account_from_id: status === 'Failed' ? null : { first_name: a.first_name, middle_name: a.middle_name, last_name: mismatch ? idName.split(' ').pop() : a.last_name, birthdate: a.birthdate, sex: a.sex },
        document: { status: status === 'Failed' ? 'Declined' : 'Approved', warnings: status === 'Failed' ? ['The document image is blurred.'] : [] },
        face_match: { status: status === 'Verified' ? 'Approved' : 'In Review', score: status === 'Verified' ? 93.6 : status === 'Failed' ? null : 71.2, warnings: [] },
        liveness: { status: status === 'In Progress' ? 'Not Started' : 'Approved', score: status === 'In Progress' ? null : 97.4, warnings: [] },
        extracted: status === 'Failed' ? {} : { full_name: idName, first_name: a.first_name, last_name: idName.split(' ').pop(), date_of_birth: a.birthdate, document_type: 'Identity Card', expiration_date: '2031-06-30', issuing_state: 'PHL', document_number_last: a.account_no.slice(-4) },
        error: null,
        attempts: status === 'Failed' ? 2 : 1,
        started_at: at,
        completed_at: status === 'In Progress' ? null : at,
        created_at: at,
    };
}

function message(a, id, title, body, category, at) {
    return {
        id: `${a.account_no}-${id}`,
        ref: null,
        title,
        body,
        category,
        sent_at: at,
        read: true,
        deliveries: [
            { channel: 'in_app', to: null, status: 'Released', error: null },
            { channel: 'sms', to: a.mobile ? a.mobile.slice(0, 4) + '•••' + a.mobile.slice(-3) : null, status: a.mobile ? 'Released' : 'Cancelled', error: null },
        ],
    };
}

/* --------------------------------------------------------- collections */

const residentsAll = () => collection('constituents_residents', () => world().residents);
const householdsAll = () => collection('constituents_households', () => world().households);
const familiesAll = () => collection('constituents_families', () => world().families);
const accountsAll = () => collection('constituents_citizens', () => world().accounts);
const issuesAll = () => collection('constituents_dq', () => world().issues);
const mergesAll = () => collection('constituents_merges', () => world().merges);
const importsAll = () => collection('constituents_imports', () => world().imports);
const requestsAll = () => collection('constituents_data_requests', () => world().requests);
const linkedAll = () => collection('constituents_office_links', () => ({}));

const findResident = (ref, withArchived = false) => residentsAll().find((p) => p.ref === ref && (withArchived || !p.archived));
const findHousehold = (ref) => householdsAll().find((h) => h.ref === ref);
const findFamily = (ref) => familiesAll().find((f) => f.ref === ref);
const findAccount = (no) => accountsAll().find((a) => a.account_no.toLowerCase() === String(no || '').toLowerCase());
const live = () => residentsAll().filter((p) => !p.archived);

function mustResident(ref) {
    const p = findResident(ref);
    if (!p || !inScope(p.barangay)) fail(404, 'Resident not found.');
    return p;
}
function mustAccount(no) {
    const a = findAccount(no);
    if (!a || !inScope(a.barangay)) fail(404, 'Citizen account not found.');
    return a;
}

/* ---------------------------------------------------------- projections */

function residentRow(p) {
    const hh = p.household_ref ? findHousehold(p.household_ref) : null;
    const fam = p.family_ref ? findFamily(p.family_ref) : null;
    return {
        ref: p.ref,
        name: p.name,
        status: p.status,
        verification: p.verification,
        review_note: p.review_note,
        reviewed_by: p.reviewed_by,
        reviewed_at: p.reviewed_at,
        sex: p.sex,
        age: ageOf(p.dob),
        barangay: p.barangay,
        relation: p.relation,
        occupation: p.occupation,
        livelihood: p.livelihood || null,
        education: p.education,
        civil_status: p.civil_status,
        imported_from: p.imported_from,
        household: hh ? { ref: hh.ref, label: hh.label } : null,
        family: fam ? { ref: fam.ref, label: fam.label } : null,
        tags: [...(p.tags || [])],
        updated_at: p.updated_at,
        dob: p.dob,
        contact: p.contact,
        sitio: p.sitio,
        income_range: p.income_range,
    };
}

function guardianOf(p) {
    if (p.guardian) return { ...p.guardian, source: 'record' };
    const age = ageOf(p.dob);
    if (age === null || age >= 18) return null;
    const fam = p.family_ref ? findFamily(p.family_ref) : null;
    const hh = p.household_ref ? findHousehold(p.household_ref) : null;
    const headRef = (fam && fam.head_ref !== p.ref ? fam.head_ref : null) || (hh && hh.head_ref !== p.ref ? hh.head_ref : null);
    const head = headRef ? findResident(headRef) : null;
    if (!head) return null;
    return {
        name: head.name,
        relationship: p.relation === 'Grandchild' && head.ref === hh?.head_ref ? 'Grandparent' : 'Parent',
        contact: head.contact,
        address: hh?.address || null,
        source: 'household',
        individual_ref: head.ref,
        updated_at: null,
        updated_by: null,
    };
}
function guardianBlock(p) {
    const guardian = guardianOf(p);
    const age = ageOf(p.dob);
    return {
        ref: p.ref,
        guardian_applicable: (age !== null && age < 18) || (p.tags || []).map(tagKey).includes('pwd') || !!p.guardian,
        guardian_withheld_on_scan: !!p.guardian_withheld,
        guardian,
    };
}
function residentDetail(p) {
    const { ref, ...block } = guardianBlock(p);
    return { ...residentRow(p), ...block, ref, sector_ids: (p.sector_ids || []).map((s) => ({ ...s })), services_rendered: null };
}

function memberCounts(key) {
    const counts = new Map();
    for (const p of live()) {
        const ref = p[key];
        if (ref) counts.set(ref, (counts.get(ref) || 0) + 1);
    }
    return counts;
}
function householdRow(h, counts = memberCounts('household_ref')) {
    const head = h.head_ref ? findResident(h.head_ref) : null;
    return {
        ref: h.ref,
        label: h.label,
        status: h.status,
        verification: h.verification,
        barangay: h.barangay,
        sitio: h.sitio,
        address: h.address,
        head_ref: head ? head.ref : null,
        head_name: head ? head.name : null,
        member_count: counts.get(h.ref) || 0,
        dwelling_type: h.dwelling_type,
        housing_tenure: h.housing_tenure,
        electricity: h.electricity,
        water: h.water,
        toilet: h.toilet,
        flood_risk: h.flood_risk,
    };
}
function familyRow(f, counts = memberCounts('family_ref')) {
    const head = f.head_ref ? findResident(f.head_ref) : null;
    return {
        ref: f.ref,
        label: f.label,
        surname: f.surname,
        family_type: f.family_type,
        status: f.status,
        verification: f.verification,
        barangay: f.barangay,
        sitio: f.sitio,
        household_ref: f.household_ref,
        head_ref: head ? head.ref : null,
        head_name: head ? head.name : null,
        member_count: counts.get(f.ref) || 0,
        programs: [...(f.programs || [])],
        notes: f.notes,
    };
}

const accessLevel = (a) => (a.status === 'Approved' && a.identity_status === 'Verified' ? 'Verified' : 'Unverified');

function accountRow(a) {
    const res = a.resident_ref ? findResident(a.resident_ref) : null;
    return {
        account_no: a.account_no,
        name: a.name,
        first_name: a.first_name,
        middle_name: a.middle_name,
        last_name: a.last_name,
        suffix: a.suffix,
        sex: a.sex,
        barangay: a.barangay,
        purok: a.purok,
        address: a.address,
        birthdate: a.birthdate,
        email: a.email,
        mobile: a.mobile,
        email_verified: a.email_verified,
        mobile_verified: a.mobile_verified,
        status: a.status,
        identity_status: a.identity_status,
        access_level: accessLevel(a),
        profile_completeness: a.profile_completeness,
        resident_profile: res ? { ref: res.ref, status: res.status, verification: res.verification } : null,
        id_status: a.id_status,
        photo_pending: !!a.photo_pending,
        registry_match: a.registry_match,
        photo_url: a.photo?.current?.file?.url || null,
        registered_at: a.registered_at,
    };
}
function accountDetail(a) {
    return {
        ...accountRow(a),
        name_history: [...(a.name_history || [])],
        identity: { status: a.identity_status, ...a.identity, checks: [...a.identity.checks].reverse(), history: [...a.identity.history] },
        residency: { approval_revoked: !!a.residency.approval_revoked, history: [...a.residency.history] },
        valid_id: a.valid_id,
        photo: a.photo,
    };
}

/* --------------------------------------------------------------- lists */

function residentQuery(query) {
    let list = live().filter((p) => inScope(p.barangay));
    const q = String(query.q ?? query.search ?? '').trim().toLowerCase();
    if (q) list = list.filter((p) => p.name.toLowerCase().includes(q) || p.ref.toLowerCase().includes(q) || longName(p).toLowerCase().includes(q));
    if (query.import) list = list.filter((p) => p.imported_from === query.import);
    if (query.tag) {
        const want = tagKey(query.tag);
        list = list.filter((p) => (p.tags || []).some((t) => tagKey(t) === want));
    }
    if (query.household) list = list.filter((p) => p.household_ref === query.household);
    if (query.family) list = list.filter((p) => p.family_ref === query.family);
    if (query.barangay) list = list.filter((p) => p.barangay === query.barangay);
    if (query.verification) list = list.filter((p) => String(query.verification).split(',').includes(p.verification));
    if (query.status && ACTIVITY.includes(query.status)) list = list.filter((p) => p.status === query.status);
    if (Array.isArray(query.refs)) list = list.filter((p) => query.refs.includes(p.ref));
    return list;
}

function textFilter(list, query, fields) {
    const q = String(query.q ?? query.search ?? '').trim().toLowerCase();
    let out = list.filter((row) => inScope(row.barangay));
    if (q) out = out.filter((row) => fields.some((f) => String(row[f] ?? '').toLowerCase().includes(q)));
    if (query.barangay) out = out.filter((row) => row.barangay === query.barangay);
    if (query.verification) out = out.filter((row) => String(query.verification).split(',').includes(row.verification));
    if (query.status) out = out.filter((row) => String(query.status).split(',').includes(row.status));
    if (Array.isArray(query.refs)) out = out.filter((row) => query.refs.includes(row.ref));
    return out;
}

on('get', '/admin/residents', ({ query }) => {
    const list = sortBy(residentQuery(query), query, 'created_at', 'desc');
    const out = page(list.map(residentRow), paging(query));
    if (query.counts) {
        const scope = live().filter((p) => inScope(p.barangay));
        out.meta.counts = { verified: scope.filter((p) => p.verification === 'Verified').length, pending: scope.filter((p) => p.verification === 'For Validation').length };
    }
    return out;
});

on('get', '/admin/households', ({ query }) => {
    const counts = memberCounts('household_ref');
    const rows = householdsAll().map((h) => householdRow(h, counts));
    return page(sortBy(textFilter(rows, query, ['label', 'head_name', 'ref', 'barangay']), query, 'label'), paging(query));
});

on('get', '/admin/families', ({ query }) => {
    const counts = memberCounts('family_ref');
    let rows = familiesAll().map((f) => familyRow(f, counts));
    if (query.household) rows = rows.filter((f) => f.household_ref === query.household);
    return page(sortBy(textFilter(rows, query, ['label', 'head_name', 'ref', 'surname', 'barangay']), query, 'label'), paging(query));
});

/* -------------------------------------------------------- one resident */

on('get', '/admin/residents/:ref', ({ params }) => one(residentDetail(mustResident(params.ref))));

const EDITABLE = ['first_name', 'middle_name', 'last_name', 'suffix', 'sex', 'dob', 'civil_status', 'barangay', 'sitio', 'contact', 'occupation', 'education', 'income_range', 'relation', 'verification', 'status'];

function logChange(p, action, changes, note = null) {
    p.history = p.history || [];
    p.history.push({ action, at: nowIso(), actor: actor().name, note, changes });
    p.updated_at = nowIso();
}

function writeResident(p, body, creating) {
    const changes = [];
    const set = (field, value) => {
        const before = p[field] ?? null;
        if (JSON.stringify(before) === JSON.stringify(value)) return;
        if (!creating) changes.push({ field, from: Array.isArray(before) ? before.join(', ') : before, to: Array.isArray(value) ? value.join(', ') : value });
        p[field] = value;
    };
    for (const field of EDITABLE) {
        if (!(field in body)) continue;
        let value = clean(body[field]);
        if (field === 'verification' && value && !LADDER.includes(value)) invalid({ verification: ['Choose one of: ' + LADDER.join(', ') + '.'] });
        if (field === 'status' && value && !ACTIVITY.includes(value)) invalid({ status: ['Choose Active or Under Review.'] });
        if (field === 'barangay' && value && !BARANGAYS.includes(value)) invalid({ barangay: ['Choose a barangay of Pilar.'] });
        if (field === 'verification' && !value) value = 'Unverified';
        if (field === 'status' && !value) value = 'Active';
        set(field, value);
    }
    if (Array.isArray(body.tags)) set('tags', body.tags.map(String).filter(Boolean));
    if ('household_ref' in body) {
        const ref = clean(body.household_ref);
        if (ref && !findHousehold(ref)) invalid({ household_ref: ['That household is not on file.'] });
        set('household_ref', ref);
    }
    if ('family_ref' in body) {
        const ref = clean(body.family_ref);
        if (ref && !findFamily(ref)) invalid({ family_ref: ['That family is not on file.'] });
        set('family_ref', ref);
    }
    if ('livelihood_code' in body || 'livelihood_other' in body) {
        const code = clean(body.livelihood_code);
        const other = clean(body.livelihood_other);
        p.livelihood = code || other ? { code, label: null, full_label: null, group: null, other, status: 'classified', source: 'staff' } : null;
    }
    p.name = fullName(p);
    return changes;
}

on('post', '/admin/residents', ({ body }) => {
    const errors = {};
    if (blank(body.first_name)) errors.first_name = ['Enter the first name.'];
    if (blank(body.last_name)) errors.last_name = ['Enter the last name.'];
    if (blank(body.barangay)) errors.barangay = ['Choose the barangay.'];
    if (Object.keys(errors).length) invalid(errors);
    if (!inScope(body.barangay)) fail(403, 'You may only record constituents for your own barangay.');
    const list = residentsAll();
    const p = {
        ref: nextResidentRef(),
        first_name: '', middle_name: null, last_name: '', suffix: null, sex: null, dob: null, civil_status: null,
        barangay: body.barangay, sitio: null, relation: null, contact: null, occupation: null, education: null, income_range: null,
        livelihood: null, tags: [], status: 'Active', verification: 'Unverified', review_note: null, reviewed_by: null, reviewed_at: null,
        household_ref: null, family_ref: null, imported_from: null, guardian: null, guardian_withheld: false, sector_ids: [],
        created_at: nowIso(), updated_at: nowIso(), archived: null, merged_into: null, history: [],
    };
    writeResident(p, body, true);
    p.history.push({ action: 'constituent.individual.created', at: nowIso(), actor: actor().name, note: null, changes: [] });
    list.push(p);
    persist('constituents_residents');
    return one(residentDetail(p));
});

on('put', '/admin/residents/:ref', ({ params, body }) => {
    const p = mustResident(params.ref);
    const changes = writeResident(p, body, false);
    if (changes.length) logChange(p, 'constituent.individual.updated', changes);
    persist('constituents_residents');
    return one(residentDetail(p));
});

function nextResidentRef() {
    const numbers = [...residentsAll().map((p) => p.ref), ...accountsAll().map((a) => a.account_no)].map((ref) => Number(String(ref).split('-').pop()) || 0);
    return `PLR-RES-${new Date().getFullYear()}-${Math.max(2200, ...numbers) + 1}`;
}

on('post', '/admin/residents/:ref/lifecycle', ({ params, body }) => {
    const p = mustResident(params.ref);
    const action = body.action;
    if (action === 'transfer') {
        if (!BARANGAYS.includes(body.target_barangay)) invalid({ target_barangay: ['Choose the barangay the resident moves to.'] });
        if (body.target_barangay === p.barangay) invalid({ target_barangay: ['The resident already lives in this barangay.'] });
        const changes = [{ field: 'barangay', from: p.barangay, to: body.target_barangay }];
        if (p.household_ref) changes.push({ field: 'household_id', from: p.household_ref, to: null });
        if (p.family_ref) changes.push({ field: 'family_id', from: p.family_ref, to: null });
        p.barangay = body.target_barangay;
        p.household_ref = null;
        p.family_ref = null;
        p.relation = null;
        logChange(p, 'constituent.individual.transfer', changes, clean(body.transfer_reason));
    } else if (action === 'deceased') {
        if (blank(body.date_of_passing)) invalid({ date_of_passing: ['Enter the date of passing.'] });
        p.archived = 'deceased';
        p.deceased = { date_of_passing: body.date_of_passing, cause_of_death: clean(body.cause_of_death), informant_name: clean(body.informant_name), death_cert_ref: clean(body.death_cert_ref) };
        logChange(p, 'constituent.individual.deceased', [], clean(body.cause_of_death));
    } else if (action === 'archive') {
        if (blank(body.archive_reason)) invalid({ archive_reason: ['Give the reason for archiving.'] });
        p.archived = 'archived';
        logChange(p, 'constituent.individual.archive', [], clean(body.archive_reason));
    } else {
        invalid({ action: ['Choose transfer, deceased or archive.'] });
    }
    persist('constituents_residents');
    return one({ ...residentRow(p), lifecycle: action, archived: !!p.archived });
});

function reviewResult(p) {
    return { ref: p.ref, verification: p.verification, review_note: p.review_note, reviewed_by: p.reviewed_by, reviewed_at: p.reviewed_at };
}
on('post', '/admin/residents/:ref/verify', ({ params, body }) => {
    const p = mustResident(params.ref);
    const level = body.level || 'Verified';
    if (!LADDER.includes(level)) invalid({ level: ['Choose one of: ' + LADDER.join(', ') + '.'] });
    const before = p.verification;
    p.verification = level;
    p.review_note = null;
    p.reviewed_by = actor().name;
    p.reviewed_at = nowIso();
    logChange(p, 'constituent.individual.updated', [{ field: 'verification', from: before, to: level }]);
    persist('constituents_residents');
    return one(reviewResult(p));
});
on('post', '/admin/residents/:ref/return', ({ params, body }) => {
    const p = mustResident(params.ref);
    const note = String(body.note || '').trim();
    if (note.length < 5) invalid({ note: ['Say what the resident should change (at least 5 characters).'] });
    const before = p.verification;
    p.verification = 'Unverified';
    p.review_note = note;
    p.reviewed_by = actor().name;
    p.reviewed_at = nowIso();
    logChange(p, 'constituent.individual.updated', [{ field: 'verification', from: before, to: 'Unverified' }, { field: 'review_note', from: null, to: note }]);
    persist('constituents_residents');
    return one(reviewResult(p));
});

on('get', '/admin/residents/:ref/history', ({ params }) => {
    const p = mustResident(params.ref);
    const r = rng(seedOf(p.ref));
    const base = [{ action: 'constituent.individual.created', at: p.created_at, actor: p.imported_from ? 'Bienvenido Salazar' : pick(r, ['Rowena Aguilar', 'Dexter Villamor', 'Leonora Batac']), note: p.imported_from ? `Imported in ${p.imported_from}` : null, changes: [] }];
    if (p.reviewed_at && p.verification === 'Verified' && !(p.history || []).some((h) => h.changes?.some((c) => c.field === 'verification'))) {
        base.push({ action: 'constituent.individual.updated', at: p.reviewed_at, actor: p.reviewed_by, note: null, changes: [{ field: 'verification', from: 'Partially Verified', to: 'Verified' }] });
    }
    const rows = [...base, ...(p.history || []).filter((h) => h.action !== 'constituent.individual.created')].sort((a, b) => (a.at < b.at ? 1 : -1));
    return { data: rows, meta: { sensitive_shown: true } };
});

const DOKYU = ['Barangay Clearance', 'Certificate of Residency', 'Certificate of Indigency', 'Community Tax Certificate (Cedula)', 'Barangay Business Clearance'];
const TULONG = ['Medical Assistance (AICS)', 'Burial Assistance (AICS)', 'Educational Assistance', 'Financial Assistance (AICS)', 'Rice Subsidy'];
const PURPOSES = ['Employment', 'Scholarship application', 'Bank requirement', 'Hospital bill', 'School enrollment', 'Medicines'];

function officeRecordsFor(p) {
    const r = rng(seedOf(p.ref + ':office'));
    if (r() > 0.18 || ageOf(p.dob) < 18) return [];
    return [{
        ref: `AR-2025-${int(r, 3100, 3899)}`,
        type: 'tulong',
        service: pick(r, TULONG),
        date: dateOnly(daysAgo(int(r, 200, 500), r)),
        amount: pick(r, [1500, 2000, 3000, 5000]),
        name_in_file: `${p.last_name.toUpperCase()}, ${p.first_name.toUpperCase()}`,
        strength: r() < 0.5 ? 'strong' : 'possible',
        reasons: r() < 0.5 ? ['name', 'barangay', 'birth_date'] : ['name', 'barangay'],
        source: 'MSWDO payout list 2025',
    }];
}

on('get', '/admin/residents/:ref/requests', ({ params }) => {
    const p = mustResident(params.ref);
    if (ageOf(p.dob) !== null && ageOf(p.dob) < 18) return { data: [] };
    const r = rng(seedOf(p.ref + ':requests'));
    const rows = [];
    const n = int(r, 0, 3);
    for (let k = 0; k < n; k++) {
        const tulong = r() < 0.4;
        rows.push({
            ref: tulong ? `AR-2026-${int(r, 3000, 3999)}` : `DR-2026-${int(r, 3000, 3999)}`,
            type: tulong ? 'tulong' : 'dokyu',
            service: pick(r, tulong ? TULONG : DOKYU),
            purpose: pick(r, PURPOSES),
            status: tulong ? pick(r, ['Completed', 'Completed', 'Approved', 'Under Review']) : pick(r, ['Released', 'Completed', 'Processing', 'Submitted']),
            date: dateOnly(daysAgo(int(r, 3, 320), r)),
            amount: tulong ? pick(r, [1500, 2000, 3000, 5000, 10000]) : null,
            imported_from: null,
            reference: null,
        });
    }
    const linked = linkedAll()[p.ref] || [];
    linked.forEach((m) => rows.push({ ref: m.ref, type: m.type, service: m.service, purpose: null, status: 'Completed', date: m.date, amount: m.amount, imported_from: m.source, reference: null }));
    rows.sort((a, b) => (a.date < b.date ? 1 : -1));
    return { data: rows };
});

on('get', '/admin/residents/:ref/office-records/possible', ({ params }) => {
    const p = mustResident(params.ref);
    const taken = new Set((linkedAll()[p.ref] || []).map((m) => m.ref));
    return { data: officeRecordsFor(p).filter((m) => !taken.has(m.ref)) };
});
on('post', '/admin/residents/:ref/office-records/:record/link', ({ params }) => {
    const p = mustResident(params.ref);
    const m = officeRecordsFor(p).find((x) => x.ref === params.record);
    if (!m) fail(404, 'That office record is not on file.');
    const links = linkedAll();
    links[p.ref] = links[p.ref] || [];
    if (links[p.ref].some((x) => x.ref === m.ref)) fail(409, 'That record is already linked to this resident.');
    links[p.ref].push(m);
    persist('constituents_office_links');
    return one({ ref: m.ref, individual_ref: p.ref, linked: true });
});

on('put', '/admin/residents/:ref/guardian', ({ params, body }) => {
    const p = mustResident(params.ref);
    const errors = {};
    if (blank(body.relationship)) errors.relationship = ['Say how the guardian is related.'];
    let linked = null;
    if (body.individual_ref) {
        linked = findResident(body.individual_ref);
        if (!linked) errors.individual_ref = ['That resident is not on file.'];
        if (body.individual_ref === p.ref) errors.individual_ref = ['A resident cannot be their own guardian.'];
    } else if (blank(body.name) || String(body.name).trim().length < 2) {
        errors.name = ["Enter the guardian's name."];
    }
    if (Object.keys(errors).length) invalid(errors);
    const was = p.guardian || {};
    p.guardian = {
        name: linked ? linked.name : String(body.name).trim(),
        relationship: String(body.relationship).trim(),
        contact: 'contact' in body ? clean(body.contact) : was.contact ?? (linked?.contact || null),
        address: 'address' in body ? clean(body.address) : was.address ?? null,
        individual_ref: linked ? linked.ref : null,
        updated_at: nowIso(),
        updated_by: actor().name,
    };
    persist('constituents_residents');
    return one(guardianBlock(p));
});
on('delete', '/admin/residents/:ref/guardian', ({ params }) => {
    const p = mustResident(params.ref);
    p.guardian = null;
    persist('constituents_residents');
    return one(guardianBlock(p));
});

/* ------------------------------------------------- households, families */

function headFromBody(body, barangay, extra) {
    if (body.head_ref) {
        const p = findResident(body.head_ref);
        if (!p) invalid({ head_ref: ['That resident is not on file.'] });
        return p;
    }
    if (!blank(body.head_name)) {
        const words = String(body.head_name).trim().split(/\s+/);
        const last = words.length > 1 ? words.pop() : words[0];
        const first = words.join(' ') || last;
        const p = {
            ref: nextResidentRef(), first_name: first, middle_name: null, last_name: last, suffix: null, sex: null, dob: null, civil_status: null,
            barangay, sitio: clean(body.sitio), relation: 'Head', contact: null, occupation: null, education: null, income_range: null, livelihood: null,
            tags: [], status: 'Active', verification: 'Unverified', review_note: null, reviewed_by: null, reviewed_at: null,
            household_ref: null, family_ref: null, imported_from: null, guardian: null, guardian_withheld: false, sector_ids: [],
            created_at: nowIso(), updated_at: nowIso(), archived: null, merged_into: null,
            history: [{ action: 'constituent.individual.created', at: nowIso(), actor: actor().name, note: `Created as head of ${extra}`, changes: [] }],
        };
        p.name = fullName(p);
        residentsAll().push(p);
        return p;
    }
    return null;
}
const nextCode = (rows, prefix) => `${prefix}${String(rows.reduce((n, row) => Math.max(n, Number(String(row.ref).split('-').pop()) || 0), 0) + 1).padStart(4, '0')}`;
const AMENITY = ['electricity', 'water', 'toilet'];
const amenityWord = (v) => (v === true ? 'Yes' : v === false ? 'No' : clean(v));

on('post', '/admin/households', ({ body }) => {
    if (blank(body.barangay) || !BARANGAYS.includes(body.barangay)) invalid({ barangay: ['Choose the barangay.'] });
    if (!inScope(body.barangay)) fail(403, 'You may only record constituents for your own barangay.');
    const list = householdsAll();
    const ref = nextCode(list, 'HH-PLR-');
    const head = headFromBody(body, body.barangay, ref);
    const h = {
        ref,
        label: clean(body.label) || `${head ? head.last_name : 'New'} Household`,
        status: ACTIVITY.includes(body.status) ? body.status : 'Active',
        verification: 'Unverified',
        barangay: body.barangay,
        sitio: clean(body.sitio),
        address: clean(body.address) || `${clean(body.sitio) || 'Purok 1'}, Brgy. ${body.barangay}, Pilar, Sorsogon`,
        head_ref: head ? head.ref : null,
        dwelling_type: clean(body.dwelling_type),
        housing_tenure: clean(body.housing_tenure),
        electricity: amenityWord(body.electricity),
        water: amenityWord(body.water),
        toilet: amenityWord(body.toilet),
        flood_risk: clean(body.flood_risk),
        created_at: nowIso(),
    };
    if (head) {
        head.household_ref = h.ref;
        head.relation = 'Head';
    }
    list.push(h);
    persist('constituents_households');
    persist('constituents_residents');
    return one(householdRow(h));
});

function mustHousehold(ref) {
    const h = findHousehold(ref);
    if (!h || !inScope(h.barangay)) fail(404, 'Household not found.');
    return h;
}
function mustFamily(ref) {
    const f = findFamily(ref);
    if (!f || !inScope(f.barangay)) fail(404, 'Family not found.');
    return f;
}

on('get', '/admin/households/:ref', ({ params }) => one(householdRow(mustHousehold(params.ref))));
on('put', '/admin/households/:ref', ({ params, body }) => {
    const h = mustHousehold(params.ref);
    for (const field of ['label', 'sitio', 'address', 'dwelling_type', 'housing_tenure', 'flood_risk']) if (field in body) h[field] = clean(body[field]);
    for (const field of AMENITY) if (field in body) h[field] = amenityWord(body[field]);
    if ('status' in body && ACTIVITY.includes(body.status)) h.status = body.status;
    if (body.head_ref || !blank(body.head_name)) {
        const head = headFromBody(body, h.barangay, h.ref);
        if (head) {
            const old = h.head_ref ? findResident(h.head_ref) : null;
            if (old && old.ref !== head.ref && old.relation === 'Head') old.relation = 'Other';
            h.head_ref = head.ref;
            head.household_ref = h.ref;
            head.relation = 'Head';
        }
    }
    persist('constituents_households');
    persist('constituents_residents');
    return one(householdRow(h));
});
on('delete', '/admin/households/:ref', ({ params }) => {
    const h = mustHousehold(params.ref);
    householdsAll().splice(householdsAll().indexOf(h), 1);
    residentsAll().forEach((p) => { if (p.household_ref === h.ref) p.household_ref = null; });
    familiesAll().forEach((f) => { if (f.household_ref === h.ref) f.household_ref = null; });
    ['constituents_households', 'constituents_residents', 'constituents_families'].forEach(persist);
    return one({ ref: h.ref, deleted: true });
});
on('post', '/admin/households/:ref/verify', ({ params, body }) => {
    const h = mustHousehold(params.ref);
    const level = body.level || 'Verified';
    if (!LADDER.includes(level)) invalid({ level: ['Choose one of: ' + LADDER.join(', ') + '.'] });
    h.verification = level;
    persist('constituents_households');
    return one(householdRow(h));
});

on('post', '/admin/families', ({ body }) => {
    const errors = {};
    if (blank(body.surname)) errors.surname = ['Enter the family surname.'];
    if (blank(body.barangay) || !BARANGAYS.includes(body.barangay)) errors.barangay = ['Choose the barangay.'];
    if (Object.keys(errors).length) invalid(errors);
    if (!inScope(body.barangay)) fail(403, 'You may only record constituents for your own barangay.');
    if (body.household_ref && !findHousehold(body.household_ref)) invalid({ household_ref: ['That household is not on file.'] });
    const list = familiesAll();
    const ref = nextCode(list, 'FAM-PLR-');
    const head = headFromBody(body, body.barangay, ref);
    const surname = String(body.surname).trim();
    const f = {
        ref,
        label: `${surname} Family`,
        surname,
        family_type: clean(body.family_type) || 'Nuclear',
        status: ACTIVITY.includes(body.status) ? body.status : 'Active',
        verification: 'Unverified',
        barangay: body.barangay,
        sitio: clean(body.sitio),
        household_ref: clean(body.household_ref),
        head_ref: head ? head.ref : null,
        programs: Array.isArray(body.programs) ? body.programs.filter(Boolean) : [],
        notes: clean(body.notes),
        created_at: nowIso(),
    };
    if (head) {
        head.family_ref = f.ref;
        if (f.household_ref && !head.household_ref) head.household_ref = f.household_ref;
    }
    list.push(f);
    persist('constituents_families');
    persist('constituents_residents');
    return one(familyRow(f));
});
on('get', '/admin/families/:ref', ({ params }) => one(familyRow(mustFamily(params.ref))));
on('put', '/admin/families/:ref', ({ params, body }) => {
    const f = mustFamily(params.ref);
    if (!blank(body.surname)) {
        f.surname = String(body.surname).trim();
        f.label = `${f.surname} Family`;
    }
    for (const field of ['family_type', 'sitio', 'notes']) if (field in body) f[field] = clean(body[field]);
    if ('household_ref' in body) f.household_ref = clean(body.household_ref);
    if (Array.isArray(body.programs)) f.programs = body.programs.filter(Boolean);
    if ('status' in body && ACTIVITY.includes(body.status)) f.status = body.status;
    if (body.head_ref || !blank(body.head_name)) {
        const head = headFromBody(body, f.barangay, f.ref);
        if (head) {
            f.head_ref = head.ref;
            head.family_ref = f.ref;
        }
    }
    persist('constituents_families');
    persist('constituents_residents');
    return one(familyRow(f));
});
on('delete', '/admin/families/:ref', ({ params }) => {
    const f = mustFamily(params.ref);
    familiesAll().splice(familiesAll().indexOf(f), 1);
    residentsAll().forEach((p) => { if (p.family_ref === f.ref) p.family_ref = null; });
    persist('constituents_families');
    persist('constituents_residents');
    return one({ ref: f.ref, deleted: true });
});
on('post', '/admin/families/:ref/verify', ({ params, body }) => {
    const f = mustFamily(params.ref);
    const level = body.level || 'Verified';
    if (!LADDER.includes(level)) invalid({ level: ['Choose one of: ' + LADDER.join(', ') + '.'] });
    f.verification = level;
    persist('constituents_families');
    return one(familyRow(f));
});

/* ---------------------------------------------------------------- exports */

on('post', '/admin/constituents/exports/:dataset', ({ params, body }) => {
    const query = { ...(body.filters || {}), ...(Array.isArray(body.refs) ? { refs: body.refs } : {}) };
    if (params.dataset === 'residents') {
        return {
            data: residentQuery(query).map((p) => {
                const { household, family, livelihood, ...row } = residentRow(p);
                return { ...row, household_ref: household?.ref || null, family_ref: family?.ref || null, tags: (p.tags || []).join(', ') };
            }),
        };
    }
    if (params.dataset === 'households') return { data: textFilter(householdsAll().map((h) => householdRow(h)), query, ['label', 'ref']) };
    if (params.dataset === 'families') return { data: textFilter(familiesAll().map((f) => ({ ...familyRow(f), programs: f.programs.join(', ') })), query, ['label', 'ref']) };
    if (params.dataset === 'coverage') return { data: coverageRows() };
    return { data: [] };
});

/* ----------------------------------------------------- citizen accounts */

on('get', '/admin/citizens', ({ query }) => {
    const rows = accountsAll().filter((a) => inScope(a.barangay)).map(accountRow);
    const q = String(query.q ?? query.search ?? '').trim().toLowerCase();
    const list = q ? rows.filter((a) => [a.name, a.account_no, a.email, a.barangay].some((v) => String(v || '').toLowerCase().includes(q))) : rows;
    const { q: _q, search: _s, ...rest } = query;
    return page(sortBy(list, query, 'registered_at', 'desc'), { ...rest, sort: undefined, direction: undefined });
});

on('get', '/admin/citizens/:accountNo', ({ params }) => one(accountDetail(mustAccount(params.accountNo))));

function notify(a, title, body) {
    a.messages.push(message(a, a.messages.length + 1, title, body, 'account', nowIso()));
}
function residency(a, to, action, reason = null) {
    a.residency.history.push({ from_status: a.status, to_status: to, action, actor_name: actor().name, reason, at: nowIso() });
    a.status = to;
}
function identityTo(a, to, method, reason = null, checkId = null) {
    a.identity.history.push({ from: a.identity_status, to, method, reason, actor_type: method === 'automated' ? 'system' : 'personnel', actor_name: method === 'automated' ? null : actor().name, check_id: checkId, at: nowIso() });
    a.identity_status = to;
    a.identity.updated_at = nowIso();
}
const saveAccounts = () => persist('constituents_citizens');

on('post', '/admin/citizens/:accountNo/verify', ({ params }) => {
    const a = mustAccount(params.accountNo);
    if (a.status === 'Approved' && a.id_status !== 'Pending Review') failCode(409, 'ALREADY_APPROVED', 'This account is already approved.');
    if (a.identity_status !== 'Verified') failCode(422, 'IDENTITY_NOT_VERIFIED', "Verify the resident's identity first: the ID check has not confirmed it yet.");
    residency(a, 'Approved', a.residency.approval_revoked ? 'restored' : 'approved');
    a.residency.approval_revoked = false;
    a.id_status = 'Approved';
    if (a.valid_id) a.valid_id.status = 'Approved';
    if (a.registry_match === 'pending') {
        a.registry_match = 'confirmed';
        a.match = { ...a.match, decided_by: actor().name, decided_at: nowIso() };
        a.resident_ref = a.match.record_ref;
    }
    notify(a, 'Your account was approved', 'Your residency in Pilar is confirmed. You can now request documents and assistance.');
    saveAccounts();
    return one(accountDetail(a));
});
on('post', '/admin/citizens/:accountNo/reject', ({ params, body }) => {
    const a = mustAccount(params.accountNo);
    const remarks = String(body.remarks || '').trim();
    if (remarks.length < 5) invalid({ remarks: ['Tell the resident what to fix (at least 5 characters).'] });
    residency(a, 'Rejected', 'rejected', remarks);
    a.id_status = 'Rejected';
    if (a.valid_id) {
        a.valid_id.status = 'Rejected';
        a.valid_id.remarks = remarks;
    }
    if (a.registry_match === 'pending') {
        a.registry_match = 'released';
        a.match = { ...a.match, released_ref: a.match.record_ref };
    }
    notify(a, 'Your account needs changes', remarks);
    saveAccounts();
    return one(accountDetail(a));
});
on('post', '/admin/citizens/:accountNo/revoke-approval', ({ params, body }) => {
    const a = mustAccount(params.accountNo);
    const reason = String(body.reason || '').trim();
    if (reason.length < 5) invalid({ reason: ['Give the reason (at least 5 characters).'] });
    if (a.status !== 'Approved') failCode(409, 'NOT_APPROVED', 'Only an approved residency can be revoked.');
    residency(a, 'Rejected', 'revoked', reason);
    a.residency.approval_revoked = true;
    notify(a, 'Your residency approval was withdrawn', reason);
    saveAccounts();
    return one(accountDetail(a));
});
on('post', '/admin/citizens/:accountNo/identity/verify', ({ params, body }) => {
    const a = mustAccount(params.accountNo);
    const reason = String(body.reason || '').trim();
    if (reason.length < 5) invalid({ reason: ['Give the reason (at least 5 characters).'] });
    if (a.identity_status === 'Verified') failCode(409, 'ALREADY_VERIFIED', 'This identity is already verified.');
    identityTo(a, 'Verified', a.identity_status === 'Revoked' ? 'restored' : 'manual', reason);
    a.identity.needs_officer = false;
    notify(a, 'Your identity was confirmed', 'An officer confirmed your identity from your ID.');
    saveAccounts();
    return one(accountDetail(a));
});
on('post', '/admin/citizens/:accountNo/identity/revoke', ({ params, body }) => {
    const a = mustAccount(params.accountNo);
    const reason = String(body.reason || '').trim();
    if (reason.length < 5) invalid({ reason: ['Give the reason (at least 5 characters).'] });
    if (a.identity_status !== 'Verified') failCode(409, 'NOT_VERIFIED', 'Only a verified identity can be revoked.');
    identityTo(a, 'Revoked', 'revoked', reason);
    a.identity.needs_officer = true;
    notify(a, 'Your identity verification was withdrawn', reason);
    saveAccounts();
    return one(accountDetail(a));
});
on('post', '/admin/citizens/:accountNo/identity/recheck', ({ params }) => {
    const a = mustAccount(params.accountNo);
    if (a.identity.needs_officer) failCode(409, 'NEEDS_OFFICER', 'Only an officer can restore a revoked identity.');
    if (a.identity_status === 'Verified') failCode(409, 'ALREADY_VERIFIED', 'This identity is already verified.');
    const id = a.identity.checks.reduce((n, c) => Math.max(n, c.id), 0) + 1;
    const outcome = a.identity_status === 'Failed' || !a.valid_id?.front ? 'Requires Review' : 'Verified';
    a.identity.checks.push(checkFor(a, id, outcome, nowIso()));
    a.identity.current_check_id = id;
    identityTo(a, outcome, 'automated', null, id);
    saveAccounts();
    return one(accountDetail(a));
});
on('post', '/admin/citizens/:accountNo/photo/approve', ({ params }) => {
    const a = mustAccount(params.accountNo);
    if (!a.photo.pending) failCode(409, 'NO_PENDING_PHOTO', 'There is no new photo to decide.');
    a.photo.current = { ...a.photo.pending, approved_at: nowIso() };
    a.photo.pending = null;
    a.photo_pending = false;
    notify(a, 'Your photo was approved', 'It is on your Digital ID now.');
    saveAccounts();
    return one(accountDetail(a));
});
on('post', '/admin/citizens/:accountNo/photo/reject', ({ params, body }) => {
    const a = mustAccount(params.accountNo);
    const remarks = String(body.remarks || '').trim();
    if (remarks.length < 5) invalid({ remarks: ['Tell the resident why (at least 5 characters).'] });
    if (!a.photo.pending) failCode(409, 'NO_PENDING_PHOTO', 'There is no new photo to decide.');
    a.photo.pending = null;
    a.photo_pending = false;
    notify(a, 'Your photo was not accepted', remarks);
    saveAccounts();
    return one(accountDetail(a));
});

on('get', '/admin/citizens/:accountNo/messages', ({ params, query }) => {
    const a = mustAccount(params.accountNo);
    const rows = [...a.messages].sort((x, y) => (x.sent_at < y.sent_at ? 1 : -1));
    return page(rows, paging(query));
});

const IDENTITY_KEYS = ['first_name', 'middle_name', 'last_name', 'suffix', 'birthdate', 'sex', 'barangay'];
on('put', '/admin/citizens/:accountNo/identity', ({ params, body }) => {
    const a = mustAccount(params.accountNo);
    const errors = {};
    if (blank(body.first_name)) errors.first_name = ['Enter the first name.'];
    if (blank(body.last_name)) errors.last_name = ['Enter the last name.'];
    if (blank(body.barangay) || !BARANGAYS.includes(body.barangay)) errors.barangay = ['Choose the barangay.'];
    if (String(body.reason || '').trim().length < 10) errors.reason = ['Give the reason in at least 10 characters.'];
    if (Object.keys(errors).length) invalid(errors);
    const before = Object.fromEntries(IDENTITY_KEYS.map((k) => [k, a[k] ?? null]));
    const after = Object.fromEntries(IDENTITY_KEYS.map((k) => [k, k in body ? clean(body[k]) : before[k]]));
    if (IDENTITY_KEYS.every((k) => String(before[k] ?? '') === String(after[k] ?? ''))) failCode(422, 'NO_CHANGE', 'Nothing was changed: the account has these details already.');
    const oldName = a.name;
    Object.assign(a, after);
    a.name = longName(a);
    if (a.name !== oldName) a.name_history.push({ from: oldName, to: a.name, at: nowIso(), by: actor().name, reason: String(body.reason).trim(), data_request: clean(body.data_request_ref) });
    let verifiedNow = false;
    if (a.identity_status === 'Requires Review' && !a.identity.needs_officer) {
        identityTo(a, 'Verified', 'automated', 'The account now matches the ID.');
        verifiedNow = true;
    }
    if (body.data_request_ref) {
        const req = requestsAll().find((x) => x.ref === body.data_request_ref);
        if (req && ['Submitted', 'Under Review'].includes(req.status)) {
            Object.assign(req, { status: 'Completed', resolution: String(body.reason).trim(), resolved_at: nowIso(), handled_by: actor().name, current_name: req.kind === 'name_change' ? oldName : req.current_name });
            persist('constituents_data_requests');
        }
    }
    notify(a, 'Your account details were corrected', String(body.reason).trim());
    saveAccounts();
    return one({ account_no: a.account_no, before, after, identity_verified_now: verifiedNow });
});

/* ---- registry match ---- */

function compareRows(a, p) {
    const status = (x, y) => (blank(x) || blank(y) ? 'missing' : String(x).toLowerCase() === String(y).toLowerCase() ? 'same' : slug(x).slice(0, 5) === slug(y).slice(0, 5) ? 'similar' : 'different');
    return [
        { field: 'name', label: 'Name', account: longName(a), record: longName(p), record_hidden: false, status: status(`${a.first_name} ${a.last_name}`, `${p.first_name} ${p.last_name}`) },
        { field: 'birthdate', label: 'Birth date', account: a.birthdate, record: p.dob, record_hidden: false, status: status(a.birthdate, p.dob) },
        { field: 'sex', label: 'Sex', account: a.sex, record: p.sex, record_hidden: false, status: status(a.sex, p.sex) },
        { field: 'barangay', label: 'Barangay', account: a.barangay, record: p.barangay, record_hidden: false, status: status(a.barangay, p.barangay) },
    ];
}
function matchRecord(a, p, extra = {}) {
    const hh = p.household_ref ? findHousehold(p.household_ref) : null;
    const imp = p.imported_from ? importsAll().find((i) => i.ref === p.imported_from) : null;
    return { ref: p.ref, name: p.name, sex: p.sex, age: ageOf(p.dob), household: hh ? { ref: hh.ref, label: hh.label } : null, imported_from: imp ? { ref: imp.ref, filename: imp.filename } : null, comparison: compareRows(a, p), ...extra };
}
function registryMatch(a) {
    const m = a.match || {};
    const record = m.record_ref ? findResident(m.record_ref) : a.resident_ref ? findResident(a.resident_ref) : null;
    const linkedRefs = new Set(accountsAll().filter((x) => x.resident_ref && x.account_no !== a.account_no).map((x) => x.resident_ref));
    const candidates = a.registry_match === 'confirmed' || (a.resident_ref && !a.registry_match)
        ? []
        : live().filter((p) => p.barangay === a.barangay && slug(p.last_name) === slug(a.last_name) && p.ref !== record?.ref && !linkedRefs.has(p.ref)).slice(0, 3).map((p) => {
            const reasons = ['name', 'barangay'];
            if (p.dob && p.dob === a.birthdate) reasons.push('birth_date');
            return matchRecord(a, p, { strength: reasons.includes('birth_date') ? 'strong' : 'possible', reasons });
        });
    const claimed = live().filter((p) => p.barangay === a.barangay && slug(p.last_name) === slug(a.last_name) && linkedRefs.has(p.ref) && p.dob === a.birthdate).map((p) => {
        const owner = accountsAll().find((x) => x.resident_ref === p.ref);
        return { ref: p.ref, name: p.name, account_no: owner.account_no, account_status: owner.status, reasons: ['name', 'birth_date'] };
    });
    return {
        status: a.registry_match,
        source: m.source || null,
        record: record && a.registry_match ? matchRecord(a, record) : null,
        reasons: m.reasons || [],
        candidates,
        claimed,
        decided_by: m.decided_by || null,
        decided_at: m.decided_at || null,
        linked_by_officer: !!m.linked_by_officer,
        rejected_ref: m.rejected_ref || null,
        released_ref: m.released_ref || null,
        set_aside: null,
        held_profile: null,
    };
}

on('get', '/admin/citizens/:accountNo/registry-match', ({ params }) => one(registryMatch(mustAccount(params.accountNo))));
on('post', '/admin/citizens/:accountNo/registry-match/confirm', ({ params }) => {
    const a = mustAccount(params.accountNo);
    if (a.registry_match !== 'pending') failCode(409, 'NOTHING_PENDING', 'There is no match waiting for a decision.');
    a.registry_match = 'confirmed';
    a.match = { ...a.match, decided_by: actor().name, decided_at: nowIso() };
    a.resident_ref = a.match.record_ref;
    saveAccounts();
    return one(registryMatch(a));
});
on('post', '/admin/citizens/:accountNo/registry-match/reject', ({ params }) => {
    const a = mustAccount(params.accountNo);
    if (a.registry_match !== 'pending') failCode(409, 'NOTHING_PENDING', 'There is no match waiting for a decision.');
    a.registry_match = 'rejected';
    a.match = { ...a.match, rejected_ref: a.match.record_ref, record_ref: null, decided_by: actor().name, decided_at: nowIso() };
    if (!a.resident_ref) {
        const p = {
            ref: nextResidentRef(), first_name: a.first_name, middle_name: a.middle_name, last_name: a.last_name, suffix: a.suffix, sex: a.sex, dob: a.birthdate,
            civil_status: null, barangay: a.barangay, sitio: a.purok, relation: null, contact: a.mobile, occupation: null, education: null, income_range: null,
            livelihood: null, tags: [], status: 'Active', verification: 'For Validation', review_note: null, reviewed_by: null, reviewed_at: null,
            household_ref: null, family_ref: null, imported_from: null, guardian: null, guardian_withheld: false, sector_ids: [],
            created_at: nowIso(), updated_at: nowIso(), archived: null, merged_into: null,
            history: [{ action: 'constituent.individual.created', at: nowIso(), actor: 'System', note: `From account ${a.account_no}`, changes: [] }],
        };
        p.name = fullName(p);
        residentsAll().push(p);
        a.resident_ref = p.ref;
        persist('constituents_residents');
    }
    saveAccounts();
    return one(registryMatch(a));
});
on('post', '/admin/citizens/:accountNo/registry-match/link', ({ params, body }) => {
    const a = mustAccount(params.accountNo);
    const p = findResident(body.ref);
    if (!p) invalid({ ref: ['That record is not on file.'] });
    if (accountsAll().some((x) => x.resident_ref === p.ref && x.account_no !== a.account_no)) failCode(409, 'RECORD_CLAIMED', 'That record already belongs to another account.');
    const own = a.resident_ref && a.resident_ref !== p.ref ? findResident(a.resident_ref) : null;
    if (own && own.created_at > p.created_at) {
        own.archived = 'merged';
        own.merged_into = p.ref;
        mergesAll().push({ id: mergesAll().reduce((n, m) => Math.max(n, m.id), 0) + 1, record_type: 'individual', kept: p.ref, merged: own.ref, performed_by: actor().name, at: nowIso(), reverted_at: null, note: `Linked account ${a.account_no}`, snapshot: { household_ref: own.household_ref, family_ref: own.family_ref } });
        persist('constituents_merges');
        persist('constituents_residents');
    }
    a.registry_match = 'confirmed';
    a.match = { ...(a.match || {}), record_ref: p.ref, source: a.match?.source || 'resident_profile', reasons: ['name', 'barangay'], decided_by: actor().name, decided_at: nowIso(), linked_by_officer: true };
    a.resident_ref = p.ref;
    saveAccounts();
    return one(registryMatch(a));
});

/* ------------------------------------------------------- data requests */

on('get', '/admin/data-requests', ({ query }) => {
    let rows = requestsAll().filter((r) => inScope(r.citizen?.barangay));
    if (query.open) rows = rows.filter((r) => ['Submitted', 'Under Review'].includes(r.status));
    if (query.status) rows = rows.filter((r) => String(query.status).split(',').includes(r.status));
    if (query.kind) rows = rows.filter((r) => String(query.kind).split(',').includes(r.kind));
    const q = String(query.q ?? '').trim().toLowerCase();
    if (q) rows = rows.filter((r) => [r.ref, r.citizen?.name, r.citizen?.account_no, r.detail].some((v) => String(v || '').toLowerCase().includes(q)));
    rows = [...rows].sort((a, b) => (a.submitted_at < b.submitted_at ? 1 : -1));
    return page(rows, paging(query));
});
on('post', '/admin/data-requests/:ref/resolve', ({ params, body }) => {
    const req = requestsAll().find((r) => r.ref === params.ref);
    if (!req) fail(404, 'Data request not found.');
    if (!['Completed', 'Rejected', 'Under Review'].includes(body.status)) invalid({ status: ['Choose Completed, Rejected or Under Review.'] });
    if (String(body.resolution || '').trim().length < 5) invalid({ resolution: ['Say what was done (at least 5 characters).'] });
    if (['Completed', 'Rejected'].includes(req.status)) failCode(409, 'ALREADY_RESOLVED', 'This request was already resolved.');
    Object.assign(req, { status: body.status, resolution: String(body.resolution).trim(), handled_by: actor().name, resolved_at: body.status === 'Under Review' ? null : nowIso() });
    persist('constituents_data_requests');
    return one(req);
});

/* -------------------------------------------------------- data quality */

const ASSIGNEES = RBAC.map((a, k) => ({ id: k + 1, name: a.name, employee_id: a.id, roleKey: a.roleKey, scope: a.scope }))
    .filter((a) => ['records_officer', 'front_desk', 'barangay_secretary', 'department_staff'].includes(a.roleKey));

on('get', '/admin/data-quality', ({ query }) => {
    let rows = issuesAll().filter((i) => inScope(i.barangay));
    rows = [...rows].sort((a, b) => (a.created < b.created ? 1 : -1));
    if (query.status) rows = rows.filter((i) => String(query.status).split(',').includes(i.status));
    if (query.type) rows = rows.filter((i) => i.type === query.type);
    if (query.barangay) rows = rows.filter((i) => i.barangay === query.barangay);
    return page(rows, paging(query));
});
on('get', '/admin/data-quality/assignees', () => ({ data: ASSIGNEES.filter((a) => inScope(a.scope === 'Municipal' ? actor().scope : a.scope)).map(({ id, name, employee_id }) => ({ id, name, employee_id })) }));

on('post', '/admin/data-quality/detect', () => {
    const issues = issuesAll();
    const open = new Set(issues.filter((i) => i.status !== 'Resolved').map((i) => i.type + '|' + i.record));
    let created = 0;
    let skipped = 0;
    const raise = (type, p, severity, description) => {
        if (open.has(type + '|' + p.ref)) { skipped++; return; }
        open.add(type + '|' + p.ref);
        const n = issues.reduce((m, i) => Math.max(m, Number(i.ref.split('-').pop()) || 0), 0) + 1;
        issues.push({ ref: `DQI-${new Date().getFullYear()}-${String(n).padStart(3, '0')}`, type, severity, barangay: p.barangay, status: 'Open', description, record: p.ref, merge_candidate: null, assigned_to: null, resolution: null, created: nowIso() });
        created++;
    };
    for (const p of live().filter((x) => inScope(x.barangay))) {
        if (!p.household_ref && !p.family_ref) raise('Orphaned Record', p, 'Medium', 'Resident has no linked household or family.');
        const age = ageOf(p.dob);
        if (!p.dob) raise('Incomplete Profile', p, 'Medium', 'Birth date is missing; age-based programs cannot be checked.');
        else if (age >= 18 && !p.contact && !p.sitio) raise('Incomplete Profile', p, 'Low', 'No contact number and no purok on the record.');
    }
    persist('constituents_dq');
    return one({ created, skipped });
});

function mustIssue(ref) {
    const i = issuesAll().find((x) => x.ref === ref);
    if (!i || !inScope(i.barangay)) fail(404, 'Issue not found.');
    return i;
}
on('post', '/admin/data-quality/:ref/assign', ({ params, body }) => {
    const i = mustIssue(params.ref);
    const id = String(body.encoder_id ?? '');
    if (!id) invalid({ encoder_id: ['Choose who to assign.'] });
    const person = ASSIGNEES.find((a) => String(a.id) === id || a.employee_id === id) || RBAC.find((a) => a.id === id);
    i.assigned_to = person ? person.name : 'Assigned officer';
    if (i.status === 'Open') i.status = 'In Review';
    persist('constituents_dq');
    return one({ ref: i.ref, type: i.type, severity: i.severity, status: i.status, assigned_to: i.assigned_to });
});
on('post', '/admin/data-quality/:ref/resolve', ({ params, body }) => {
    const i = mustIssue(params.ref);
    const resolution = String(body.resolution || '').trim();
    if (resolution.length < 3) invalid({ resolution: ['Say how it was resolved.'] });
    i.status = 'Resolved';
    i.resolution = resolution;
    if (!i.assigned_to) i.assigned_to = actor().name;
    persist('constituents_dq');
    return one({ ref: i.ref, type: i.type, severity: i.severity, status: i.status, assigned_to: i.assigned_to });
});

/* -------------------------------------------------------------- merges */

on('get', '/admin/merges', ({ query }) => {
    const visible = mergesAll().filter((m) => {
        const kept = findResident(m.kept, true);
        return !kept || inScope(kept.barangay);
    });
    const rows = [...visible].sort((a, b) => (a.at < b.at ? 1 : -1)).map((m) => ({
        id: m.id,
        record_type: m.record_type,
        kept: findResident(m.kept, true) ? m.kept : null,
        merged: findResident(m.merged, true) ? m.merged : null,
        performed_by: m.performed_by,
        at: m.at,
        created_at: m.at,
        reverted_at: m.reverted_at,
    }));
    return page(rows, paging(query));
});
on('post', '/admin/merges', ({ body }) => {
    if (blank(body.keep) || blank(body.merge)) invalid({ keep: ['Choose the record to keep and the one to merge.'] });
    if (body.keep === body.merge) invalid({ merge: ['Choose two different records.'] });
    const keeper = findResident(body.keep);
    const loser = findResident(body.merge);
    if (!keeper || !loser) fail(404, 'Resident not found.');
    const repointed = [];
    const snapshot = { household_ref: loser.household_ref, family_ref: loser.family_ref, moved: [] };
    for (const field of ['household_ref', 'family_ref', 'contact', 'dob', 'sitio', 'occupation']) {
        if (blank(keeper[field]) && !blank(loser[field])) {
            keeper[field] = loser[field];
            snapshot.moved.push(field);
            if (field.endsWith('_ref')) repointed.push({ table: field === 'household_ref' ? 'households' : 'families', ref: loser[field] });
        }
    }
    const account = accountsAll().find((a) => a.resident_ref === loser.ref);
    if (account) {
        account.resident_ref = keeper.ref;
        snapshot.account_no = account.account_no;
        repointed.push({ table: 'citizen_accounts', ref: account.account_no });
        saveAccounts();
    }
    loser.archived = 'merged';
    loser.merged_into = keeper.ref;
    logChange(loser, 'constituents.merged', [{ field: 'merged_into', from: null, to: keeper.ref }], clean(body.note));
    logChange(keeper, 'constituents.merged', snapshot.moved.map((f) => ({ field: f === 'household_ref' ? 'household_id' : f === 'family_ref' ? 'family_id' : f, from: null, to: keeper[f] })), clean(body.note));
    const merges = mergesAll();
    const merge = { id: merges.reduce((n, m) => Math.max(n, m.id), 0) + 1, record_type: 'individual', kept: keeper.ref, merged: loser.ref, performed_by: actor().name, at: nowIso(), reverted_at: null, note: clean(body.note), snapshot };
    merges.push(merge);
    if (body.issue_ref) {
        const issue = issuesAll().find((i) => i.ref === body.issue_ref);
        if (issue) {
            issue.status = 'Resolved';
            issue.resolution = `Merged ${loser.ref} into ${keeper.ref}.`;
            persist('constituents_dq');
        }
    }
    persist('constituents_merges');
    persist('constituents_residents');
    return one({ merge_id: merge.id, kept: keeper.ref, merged: loser.ref, repointed, reversible: true });
});
on('post', '/admin/merges/:id/revert', ({ params }) => {
    const m = mergesAll().find((x) => String(x.id) === String(params.id));
    if (!m) fail(404, 'Merge not found.');
    if (m.reverted_at) failCode(409, 'ALREADY_REVERTED', 'This merge was already undone.');
    const loser = findResident(m.merged, true);
    const keeper = findResident(m.kept, true);
    if (!loser) failCode(409, 'RECORD_GONE', 'The merged-away record is no longer on file.');
    loser.archived = null;
    loser.merged_into = null;
    if (keeper && m.snapshot?.moved) m.snapshot.moved.forEach((f) => { keeper[f] = null; });
    if (m.snapshot?.account_no) {
        const account = findAccount(m.snapshot.account_no);
        if (account) account.resident_ref = loser.ref;
        saveAccounts();
    }
    m.reverted_at = nowIso();
    logChange(loser, 'constituents.merged', [{ field: 'merged_into', from: m.kept, to: null }], 'Merge undone');
    persist('constituents_merges');
    persist('constituents_residents');
    return one({ merge_id: m.id, restored: loser.ref, reverted_at: m.reverted_at });
});

/* ------------------------------------------------------------ coverage */

// Each barangay's profiling, computed from the registry as it stands: the
// residents and households on record against the PSA 2020 census population
// (and its households, population / 4.6). The status follows the numbers:
// nothing on record yet, every census resident on record, a last visit more
// than 60 days ago, or work in progress.
const ENCODERS = ['Rowena Aguilar', 'Bienvenido Salazar', 'Dexter Villamor', 'Angeline Mercado', 'Ferdinand Cortez'];
const dayMs = (iso) => (iso ? new Date(iso).getTime() || 0 : 0);
const pct1 = (part, whole) => (whole ? Math.round((part * 1000) / whole) / 10 : 0);

function coverageRows() {
    const people = live();
    const homes = householdsAll();
    const followUpBefore = Date.now() - 60 * 86400000;
    return BARANGAYS.map((name, i) => {
        const residents = populationOf(name);
        const hh = householdsOf(residents);
        const mine = people.filter((p) => p.barangay === name);
        const homesHere = homes.filter((h) => h.barangay === name);
        const profiled = mine.length;
        const hhProfiled = homesHere.length;
        const last = Math.max(0, ...mine.map((p) => Math.max(dayMs(p.created_at), dayMs(p.updated_at))), ...homesHere.map((h) => dayMs(h.created_at)));
        const status = profiled === 0 ? 'Not Started (Re-visit Required)'
            : residents && profiled >= residents ? 'Complete'
                : last && last < followUpBefore ? 'Needs Follow-up' : 'In Progress';
        return {
            name,
            residents,
            profiled,
            hh,
            hh_profiled: hhProfiled,
            encoder: profiled === 0 ? null : RBAC.find((a) => a.roleKey === 'barangay_secretary' && a.scope === name)?.name || ENCODERS[i % ENCODERS.length],
            last_visit: last ? dateOnly(new Date(last).toISOString()) : null,
            status: COVERAGE.includes(status) ? status : 'In Progress',
            pct: pct1(profiled, residents),
            hh_pct: pct1(hhProfiled, hh),
        };
    });
}

on('get', '/admin/coverage', () => {
    const rows = coverageRows().filter((b) => inScope(b.name));
    const municipal = actor().scope && actor().scope !== 'Municipal' ? null : (() => {
        const all = coverageRows();
        const residents = all.reduce((n, b) => n + b.residents, 0);
        const profiled = all.reduce((n, b) => n + b.profiled, 0);
        // Households and families on record (the Registry tab's counts); the
        // census population is the denominator of "Residents Profiled".
        return { residents, households: householdsAll().length, families: familiesAll().length, verified: profiled, citizenAccounts: accountsAll().length, coveragePct: pct1(profiled, residents) };
    })();
    return { data: rows, meta: { municipal } };
});

/** The registry's residents with the day each was put on record (dashboard.js). */
export function dashboardResidentDates() {
    return live().map((p) => ({ ref: p.ref, barangay: p.barangay, created_at: p.created_at || null }));
}

/* ------------------------------------------------------------- imports */

const importKey = (row) => `${slug(row.last_name)}|${slug(row.first_name)}`;

function findMatch(row) {
    const key = importKey(row);
    const initial = slug(row.middle_name).charAt(0);
    return live().find((p) => {
        if (p.barangay !== row.barangay || `${slug(p.last_name)}|${slug(p.first_name)}` !== key) return false;
        const theirs = slug(p.middle_name).charAt(0);
        if (initial && theirs && initial !== theirs) return false;
        if (row.dob && p.dob && row.dob !== p.dob) return false;
        return true;
    }) || null;
}
function checkRow(row) {
    const errors = [];
    if (blank(row.first_name)) errors.push({ field: 'first_name', message: 'The first name is missing.' });
    if (blank(row.last_name)) errors.push({ field: 'last_name', message: 'The last name is missing.' });
    if (blank(row.barangay)) errors.push({ field: 'barangay', message: 'The barangay is missing.' });
    else if (!BARANGAYS.includes(row.barangay)) errors.push({ field: 'barangay', message: `"${row.barangay}" is not a barangay of Pilar.` });
    else if (!inScope(row.barangay)) errors.push({ field: 'barangay', message: 'You may only import residents of your own barangay.' });
    if (row.dob && Number.isNaN(new Date(row.dob).getTime())) errors.push({ field: 'dob', message: 'The birth date is not a date.' });
    if (row.sex && !['Male', 'Female'].includes(row.sex)) errors.push({ field: 'sex', message: 'Sex should be Male or Female.' });
    const key = blank(row.first_name) || blank(row.last_name) ? null : importKey(row);
    if (errors.length) return { key, status: 'error', errors, match: null, occupation: { livelihood: null } };
    const p = findMatch(row);
    if (p) {
        const reasons = ['name', 'barangay'];
        if (row.dob && p.dob === row.dob) reasons.push('birth_date');
        if (row.middle_name && p.middle_name) reasons.push(slug(row.middle_name) === slug(p.middle_name) ? 'middle_name' : 'middle_initial');
        return { key, status: 'match', errors: [], match: { ref: p.ref, name: p.name, reasons, has_account: accountsAll().some((a) => a.resident_ref === p.ref) }, occupation: { livelihood: null } };
    }
    return { key, status: 'ok', errors: [], match: null, occupation: { livelihood: null } };
}

on('get', '/admin/resident-imports', ({ query }) => {
    const rows = [...importsAll()].filter((i) => !i.scope || inScope(i.scope)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return page(rows, paging(query));
});
on('post', '/admin/resident-imports/check', ({ body }) => ({ data: { rows: (body.rows || []).map(checkRow) } }));
on('post', '/admin/resident-imports', ({ body }) => {
    if (blank(body.filename)) invalid({ filename: ['The file name is missing.'] });
    const list = importsAll();
    const year = new Date().getFullYear();
    const n = list.filter((i) => i.ref.startsWith(`IMP-${year}-`)).length + 1;
    const scope = actor().scope && actor().scope !== 'Municipal' ? actor().scope : null;
    const imp = {
        ref: `IMP-${year}-${String(n).padStart(4, '0')}`,
        filename: String(body.filename).slice(0, 255),
        format: body.format || null,
        status: 'In Progress',
        total_rows: Number(body.total_rows) || 0,
        on_match: body.on_match === 'fill' ? 'fill' : 'skip',
        verification: LADDER.includes(body.verification) ? body.verification : 'Unverified',
        group_households: !!body.group_households,
        columns: body.columns || {},
        created: 0, filled: 0, skipped: 0, failed: 0, households_created: 0,
        created_by: actor().name,
        created_at: nowIso(),
        scope,
        undone_by: null, undo_reason: null, undo_summary: null,
        occupations: {},
        households: {},
        created_households: [],
        done_rows: [],
    };
    list.push(imp);
    persist('constituents_imports');
    return one(imp);
});
on('post', '/admin/resident-imports/:ref/rows', ({ params, body }) => {
    const imp = importsAll().find((i) => i.ref === params.ref);
    if (!imp) fail(404, 'Import not found.');
    if (imp.status !== 'In Progress') failCode(409, 'IMPORT_CLOSED', 'This import is already closed.');
    const results = [];
    for (const row of body.rows || []) {
        if (imp.done_rows.includes(row.row)) { results.push({ row: row.row, outcome: 'skipped', ref: null, message: 'Already imported' }); continue; }
        const check = checkRow(row);
        if (check.status === 'error') {
            imp.failed++;
            results.push({ row: row.row, outcome: 'failed', ref: null, message: check.errors.map((e) => e.message).join(' ') });
            continue;
        }
        imp.done_rows.push(row.row);
        if (row.action === 'skip') {
            imp.skipped++;
            results.push({ row: row.row, outcome: 'skipped', ref: check.match?.ref || null, message: 'Left out' });
            continue;
        }
        const match = check.match && row.action !== 'new' ? findResident(check.match.ref) : null;
        if (match) {
            if (row.action === 'fill' || (row.action !== 'skip' && imp.on_match === 'fill')) {
                ['dob', 'sex', 'civil_status', 'sitio', 'contact', 'occupation', 'education', 'income_range', 'middle_name'].forEach((f) => { if (blank(match[f]) && !blank(row[f])) match[f] = row[f]; });
                match.name = fullName(match);
                imp.filled++;
                results.push({ row: row.row, outcome: 'filled', ref: match.ref, message: null });
            } else {
                imp.skipped++;
                results.push({ row: row.row, outcome: 'skipped', ref: match.ref, message: null });
            }
            continue;
        }
        const p = {
            ref: nextResidentRef(), first_name: String(row.first_name).trim(), middle_name: clean(row.middle_name), last_name: String(row.last_name).trim(), suffix: clean(row.suffix),
            sex: clean(row.sex), dob: clean(row.dob), civil_status: clean(row.civil_status), barangay: row.barangay, sitio: clean(row.sitio), relation: clean(row.relation),
            contact: clean(row.contact), occupation: clean(row.occupation), education: clean(row.education), income_range: clean(row.income_range),
            livelihood: row.occupation ? { code: clean(row.livelihood_code), label: null, full_label: null, group: null, other: null, status: row.livelihood_code ? 'classified' : 'needs_review', source: 'import' } : null,
            tags: [], status: 'Active', verification: imp.verification, review_note: null, reviewed_by: null, reviewed_at: null,
            household_ref: null, family_ref: null, imported_from: imp.ref, guardian: null, guardian_withheld: false, sector_ids: [],
            created_at: nowIso(), updated_at: nowIso(), archived: null, merged_into: null, history: [],
        };
        p.name = fullName(p);
        if (ageOf(p.dob) >= 60) p.tags.push('senior');
        if (imp.group_households && row.household_key) {
            const hk = `${row.barangay}|${row.household_key}`;
            let hhRef = imp.households[hk];
            if (!hhRef) {
                const list = householdsAll();
                hhRef = nextCode(list, 'HH-PLR-');
                list.push({ ref: hhRef, label: `${p.last_name} Household`, status: 'Active', verification: imp.verification, barangay: row.barangay, sitio: p.sitio, address: clean(row.address), head_ref: null, dwelling_type: null, housing_tenure: null, electricity: null, water: null, toilet: null, flood_risk: null, created_at: nowIso() });
                imp.households[hk] = hhRef;
                imp.created_households.push(hhRef);
                imp.households_created++;
                persist('constituents_households');
            }
            p.household_ref = hhRef;
            if (row.is_head || row.relation === 'Head') {
                const h = findHousehold(hhRef);
                if (h && !h.head_ref) {
                    h.head_ref = p.ref;
                    h.label = `${p.last_name} Household`;
                }
            }
        }
        residentsAll().push(p);
        if (p.occupation) imp.occupations[p.occupation] = (imp.occupations[p.occupation] || 0) + 1;
        imp.created++;
        results.push({ row: row.row, outcome: 'created', ref: p.ref, message: null });
    }
    persist('constituents_residents');
    persist('constituents_imports');
    return one({ ref: imp.ref, results });
});
on('post', '/admin/resident-imports/:ref/finish', ({ params, body }) => {
    const imp = importsAll().find((i) => i.ref === params.ref);
    if (!imp) fail(404, 'Import not found.');
    imp.status = 'Completed';
    imp.left_out = Number(body.left_out) || 0;
    persist('constituents_imports');
    return one({ ref: imp.ref, created: imp.created, filled: imp.filled, skipped: imp.skipped + imp.left_out, failed: imp.failed, households_created: imp.households_created, occupations: imp.occupations, status: imp.status });
});
on('post', '/admin/resident-imports/:ref/undo', ({ params, body }) => {
    const imp = importsAll().find((i) => i.ref === params.ref);
    if (!imp) fail(404, 'Import not found.');
    const reason = String(body.reason || '').trim();
    if (reason.length < 5) invalid({ reason: ['Give the reason (at least 5 characters).'] });
    if (imp.status === 'Undone') failCode(409, 'ALREADY_UNDONE', 'This import was already undone.');
    let removed = 0;
    let kept = 0;
    for (const p of live().filter((x) => x.imported_from === imp.ref)) {
        const inUse = accountsAll().some((a) => a.resident_ref === p.ref) || issuesAll().some((i) => i.merge_candidate === p.ref && i.status !== 'Resolved');
        if (inUse) { kept++; continue; }
        p.archived = 'import_undone';
        removed++;
    }
    const empty = (ref) => !live().some((p) => p.household_ref === ref);
    const hh = householdsAll();
    for (const ref of imp.created_households || []) {
        const at = hh.findIndex((h) => h.ref === ref);
        if (at !== -1 && empty(ref)) hh.splice(at, 1);
    }
    Object.assign(imp, { status: 'Undone', undone_by: actor().name, undo_reason: reason, undo_summary: { removed, kept } });
    ['constituents_imports', 'constituents_residents', 'constituents_households'].forEach(persist);
    return one(imp);
});

/* ------------------------------------------------------- people search */

on('get', '/admin/people/search', ({ query }) => {
    const q = String(query.q || '').trim().toLowerCase();
    if (q.length < 2) invalid({ q: ['Type at least 2 characters.'] });
    const rows = [];
    const seen = new Set();
    const row = (kind, p, a) => ({
        kind,
        individual_ref: p?.ref || null,
        account_no: a?.account_no || null,
        name: a?.name || p?.name,
        sex: p?.sex || a?.sex || null,
        birth_date: p?.dob || a?.birthdate || null,
        age: ageOf(p?.dob || a?.birthdate),
        barangay: a?.barangay || p?.barangay || null,
        has_account: !!a,
    });
    for (const a of accountsAll().filter((x) => x.status !== 'Archived' && inScope(x.barangay))) {
        if (![a.account_no, a.first_name, a.last_name, `${a.first_name} ${a.last_name}`, a.name].some((v) => String(v || '').toLowerCase().includes(q))) continue;
        const p = a.resident_ref ? findResident(a.resident_ref) : null;
        seen.add(p ? p.ref : a.account_no);
        rows.push(row('account', p, a));
    }
    for (const p of live().filter((x) => inScope(x.barangay))) {
        if (seen.has(p.ref)) continue;
        if (!(p.name.toLowerCase().includes(q) || p.ref.toLowerCase().includes(q) || longName(p).toLowerCase().includes(q))) continue;
        const a = accountsAll().find((x) => x.resident_ref === p.ref && x.status !== 'Archived') || null;
        rows.push(row('resident', p, a));
    }
    return { data: rows.slice(0, 25), meta: { q: query.q, max: 25 } };
});

/* ---------------------------------------------------------------- ID scan */

on('get', '/admin/id-scan', ({ query }) => {
    let code = String(query.code || '').trim();
    if (!code) invalid({ code: ['Scan or type a code.'] });
    try {
        const url = new URL(code);
        code = url.searchParams.get('code') || url.pathname.split('/').filter(Boolean).pop() || code;
    } catch {
        // Not a link: the code itself.
    }
    code = decodeURIComponent(code).trim();
    const lower = code.toLowerCase();
    let match = 'digital_id';
    let account = findAccount(code);
    let person = account?.resident_ref ? findResident(account.resident_ref) : null;
    if (!account) {
        person = live().find((p) => p.ref.toLowerCase() === lower) || null;
        if (person) account = accountsAll().find((a) => a.resident_ref === person.ref) || null;
    }
    if (!account && !person) {
        person = live().find((p) => (p.sector_ids || []).some((s) => s.id_number.toLowerCase() === lower)) || null;
        if (person) {
            match = 'sector_id';
            account = accountsAll().find((a) => a.resident_ref === person.ref) || null;
        }
    }
    if (!account && !person) fail(404, 'No ID on file matches this code.');
    if (account && account.status === 'Archived') fail(404, 'No ID on file matches this code.');
    const age = ageOf(person?.dob || account?.birthdate);
    const block = person ? guardianBlock(person) : { guardian_applicable: false, guardian_withheld_on_scan: false, guardian: null };
    const withheld = block.guardian_withheld_on_scan;
    const reveal = String(query.reveal || '') === '1';
    return one({
        match,
        document: null,
        holder: {
            name: account?.name || person?.name,
            individual_ref: person?.ref || null,
            account_no: account?.account_no || null,
            sex: person?.sex || account?.sex || null,
            age,
            is_minor: age !== null && age < 18,
            barangay: account?.barangay || person?.barangay || null,
            photo_url: account?.photo?.current?.file?.url || null,
            sectors: (person?.sector_ids || []).map((s) => ({ sector: s.sector, name: s.name, id_number: s.id_number, valid_until: s.valid_until, category: s.category, status: s.status })),
        },
        guardian_applicable: block.guardian_applicable,
        guardian_available: !!block.guardian && !withheld,
        guardian_withheld: withheld,
        guardian: reveal && !withheld && block.guardian ? { name: block.guardian.name, relationship: block.guardian.relationship, contact: block.guardian.contact, address: block.guardian.address, source: block.guardian.source, individual_ref: block.guardian.individual_ref } : null,
    });
});

/* ------------------------------------------------------------ barangays */

on('get', '/barangays', () => {
    const docs = fixtures.pilar_barangay_documents || {};
    const byLabel = new Map(Object.entries(docs).map(([key, b]) => [b.label, { key, ...b }]));
    const data = BARANGAYS.map((name) => {
        const r = rng(seedOf('brgy:' + name));
        const d = byLabel.get(name);
        const key = d?.key || slug(name);
        const captain = d?.officials?.punong_barangay || `Hon. ${pick(r, [...FIRST_NAMES_M, ...FIRST_NAMES_F])} ${String.fromCharCode(65 + int(r, 0, 25))}. ${pick(r, SURNAMES)}`;
        const secretary = d?.officials?.barangay_secretary || RBAC.find((a) => a.roleKey === 'barangay_secretary' && a.scope === name)?.name || `${pick(r, FIRST_NAMES_F)} ${String.fromCharCode(65 + int(r, 0, 25))}. ${pick(r, SURNAMES)}`;
        const seal = key === 'calongay' ? 'images/pilar/barangays/calongay-seal.png' : 'images/pilar/pilar-seal-128.png';
        return {
            name,
            punong_barangay: captain,
            barangay_secretary: secretary,
            // No published number for the barangay hall: leave it empty rather than make one up.
            contact: d?.contact || null,
            seal_path: seal,
            seal_url: '/' + seal,
            officials: { punong_barangay: captain, barangay_secretary: secretary },
            history: null,
            officials_roster: [],
        };
    });
    return { data, meta: { total: data.length } };
});
