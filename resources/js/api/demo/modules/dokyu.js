// Dokyu (document requests) for the demo backend: the request queue and its
// lifecycle, the document-type catalogue (/services and Settings > catalog),
// issued documents and /verify, payments, Papeles (citizen document storage),
// appointments and their schedules, document templates, staff access and the
// office's record imports. Shapes follow the real API the pages were built
// against; the people are fictional (core.person() and the citizen fixtures).
import { on, collection, persist, page, one, fail, find, nextId, rng, pick, int, daysAgo, dateOnly, person, BARANGAYS, fixtures } from '../core';

const F = fixtures;
const ACCOUNTS = F.pilar_rbac?.accounts || [];
const LOOKUP = F.pilar_document_type_lookup || {};
const SPECS = F.pilar_service_form_specs || {};
const DR = F.data_document_requests || {};
const CITIZENS = F.pilar_citizens?.accounts || [];
const PHOTOS = F.data_constituents?.residentPhotoAsset || {};
const ID_IMAGES = F.data_constituents?.residentIdImageAsset || {};
const REASONS = F.pilar_validation_guide?.standard_reasons || [];

const BARANGAY_OFFICE = 'Barangay Office';
const TERMINAL = ['Rejected', 'Released', 'Completed', 'Archived', 'Cancelled'];
const CLOSED = [...TERMINAL, 'Draft'];
const APPROVED_ON = ['Approved', 'Mark to Release', 'Released', 'Completed', 'Archived'];
const REVIEWABLE = ['Submitted', 'Under Verification', 'Under Review', 'Resubmitted'];
const DAY = 86400000;
const HOUR = 3600000;
const TZ = 'Asia/Manila';
const IMPORT_REF = 'IMP-2026-0007';

/* ---------- small helpers ---------- */

const pad = (n, w = 2) => String(n).padStart(w, '0');
const rel = (u) => (u ? String(u).replace(/^https?:\/\/[^/]+/, '') : null);
const nowIso = () => new Date().toISOString();
const clampNow = (iso) => (new Date(iso).getTime() > Date.now() - 60000 ? new Date(Date.now() - 60000).toISOString() : iso);
const ago = (days, r) => clampNow(daysAgo(days, r));
const later = (iso, hours) => clampNow(new Date(new Date(iso).getTime() + hours * HOUR).toISOString());
const origin = () => (typeof window !== 'undefined' && window.location ? window.location.origin : '');
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function manilaDay(offset = 0, from = new Date()) {
    const d = new Date(from.getTime() + offset * DAY);
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
const dayOf = (iso) => (iso ? manilaDay(0, new Date(iso)) : null);

function addMonths(ymd, months) {
    const d = new Date(ymd + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
}

function shuffle(r, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i -= 1) {
        const j = Math.floor(r() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function hex(r, n) {
    let s = '';
    for (let i = 0; i < n; i += 1) s += '0123456789abcdef'[Math.floor(r() * 16)];
    return s;
}

function serial(r) {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 8; i += 1) s += abc[Math.floor(r() * abc.length)];
    return s.slice(0, 4) + '-' + s.slice(4);
}

function ageOf(ymd) {
    const [y, m, d] = String(ymd || '').split('-').map(Number);
    if (!y) return null;
    const t = new Date();
    let age = t.getFullYear() - y;
    if (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d)) age -= 1;
    return age;
}

/** An error with the API's machine code (err.code), not only a message. */
function failCode(status, code, message, errors) {
    const error = new Error(message);
    error.demoResponse = { status, data: { message, code, ...(errors ? { errors } : {}) } };
    throw error;
}

/** The file a FormData upload carried (core's parse() keeps only its name). */
async function uploaded(config, keys = []) {
    const fd = config?.data;
    if (typeof FormData === 'undefined' || !(fd instanceof FormData)) return null;
    let file = null;
    for (const k of keys) {
        const v = fd.get(k);
        if (v && typeof v === 'object') { file = v; break; }
    }
    if (!file) {
        for (const [, v] of fd.entries()) if (v && typeof v === 'object') { file = v; break; }
    }
    if (!file) return null;
    let url = null;
    // Small files are kept as data: URLs so they survive a reload; larger ones
    // open for this page view only.
    if (file.size <= 250 * 1024 && typeof FileReader !== 'undefined') {
        url = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
        });
    }
    if (!url) {
        try { url = URL.createObjectURL(file); } catch { url = null; }
    }
    return { name: file.name || 'upload', mime: file.type || 'application/octet-stream', size: file.size, url, scan_status: 'clean' };
}

/* ---------- who is signed in (the auth module's key) ---------- */

function me() {
    let id = null;
    try {
        id = localStorage.getItem('pilar_demo_v1:signed_in') || sessionStorage.getItem('pilar_demo_v1:signed_in');
    } catch {
        id = null;
    }
    const k = String(id || '').trim().toLowerCase();
    return ACCOUNTS.find((a) => [a.id, a.email, a.name].filter(Boolean).map((v) => String(v).toLowerCase()).includes(k)) || ACCOUNTS[0] || { id: 'SA-001', name: 'Administrator', roleKey: 'super_admin', dept: '', scope: 'Municipal' };
}

function officerFor(office, barangay) {
    const admin = ACCOUNTS.find((a) => a.roleKey === 'municipal_admin') || ACCOUNTS[0];
    if (office === BARANGAY_OFFICE) return ACCOUNTS.find((a) => a.roleKey === 'barangay_secretary' && a.scope === barangay) || admin;
    return ACCOUNTS.find((a) => a.roleKey === 'department_head' && a.dept === office)
        || ACCOUNTS.find((a) => a.roleKey === 'department_staff' && a.dept === office)
        || admin;
}

/* ====================================================================
   The catalogue: Dokyu document types and Tulong types
   ==================================================================== */

const SPEC_ALIASES = {
    tulong_tupad: 'TUPAD Emergency Employment',
    tulong_tesda: 'TESDA Skills Training Registration',
    tulong_erpat: 'ERPAT Program Registration',
    tulong_solo_parent: 'Solo Parent Cash Assistance',
    tulong_educational: 'Educational Assistance',
    msw_pwd_id: 'PWD Registration (PRPWD)',
    mcro_fetal_death: 'Certificate of Fetal Death',
    osca_senior_citizen: 'Senior Citizen ID',
};

function resolveSpec(name) {
    const s = SPECS[name];
    if (!s) return null;
    return s.alias ? (SPECS[s.alias] || null) : s;
}

function specFor(key, name) {
    return resolveSpec(name)
        || (SPEC_ALIASES[key] ? resolveSpec(SPEC_ALIASES[key]) : null)
        || Object.entries(LOOKUP).filter(([, v]) => v.docKey === key).map(([n]) => resolveSpec(n)).find(Boolean)
        || null;
}

function stepKind(name, i) {
    const s = String(name || '').toLowerCase();
    if (i === 0 && /submit|fil(e|ing)|apply|application/.test(s)) return 'submit';
    if (/\bpay|fee/.test(s)) return 'payment';
    if (/release|claim|issuance|turn-?over/.test(s)) return 'release';
    if (/approv|sign|certification by|endorse/.test(s)) return 'approval';
    return 'office';
}

function workflowFrom(process, office, short) {
    const brgy = office === BARANGAY_OFFICE;
    const who = brgy ? 'Barangay Secretary' : (short || office);
    return (process || []).map((name, i) => {
        const kind = stepKind(name, i);
        const responsible = {
            submit: 'Resident',
            payment: brgy ? 'Barangay Treasurer' : "Municipal Treasurer's Office",
            approval: brgy ? 'Punong Barangay' : who,
            release: who,
            office: who,
        }[kind];
        return { name, kind, responsible, days: kind === 'office' || kind === 'approval' ? 1 : null };
    });
}

let BASE = null;

/** The catalogue as the config files give it (not stored: it is the same every time). */
function base() {
    if (BASE) return BASE;
    const r = rng(7301);
    const firstAt = daysAgo(430, r);
    const out = [];
    const add = (d, type) => {
        if (!d || !d.key || out.some((x) => x.key === d.key)) return;
        const office = d.office || BARANGAY_OFFICE;
        const process = Array.isArray(d.process) ? d.process.slice() : [];
        out.push({
            key: d.key,
            type,
            name: d.name,
            category: d.category || null,
            office,
            office_short: office === BARANGAY_OFFICE ? null : (d.office_short || null),
            level: d.level || (office === BARANGAY_OFFICE ? 'Barangay' : 'Municipal'),
            form_no: d.formNo || null,
            active: true,
            policy_blocked: false,
            policy_gap_note: null,
            processing_kind: d.processingKind || null,
            staff_only: !!d.staffOnly,
            sensitive: !!d.sensitive,
            certificate: d.certificate || null,
            session_couple: !!d.sessionCouple,
            submodule_key: d.submodule || d.key,
            versions: [{
                version: 1,
                fee: d.fee || 'Free',
                days: d.days || null,
                requirements: Array.isArray(d.requirements) ? d.requirements : [],
                process,
                workflow: workflowFrom(process, office, d.office_short),
                fields: Array.isArray(d.fields) ? d.fields : [],
                published_by: 'seed',
                published_at: firstAt,
            }],
        });
    };
    (F.pilar_municipal_documents?.documents || []).forEach((d) => add(d, 'dokyu'));
    const firstBarangay = Object.values(F.pilar_barangay_documents || {})[0] || {};
    (firstBarangay.documents || []).forEach((d) => add({ ...d, office: BARANGAY_OFFICE }, 'dokyu'));
    (F.pilar_tulong_types?.types || []).forEach((t) => add(t, 'tulong'));

    // A second published version on a few types, so History compares something.
    const bump = (key, changeOld, days, by) => {
        const s = out.find((x) => x.key === key);
        if (!s) return;
        const cur = s.versions[0];
        const old = { ...cur };
        changeOld(old);
        s.versions = [old, { ...cur, version: 2, published_by: by, published_at: daysAgo(days, r) }];
    };
    bump('brgy_clearance', (o) => { o.fee = '₱20.00'; }, 150, 'Juan Dela Cruz');
    bump('dokyu_rpt', (o) => { o.requirements = o.requirements.slice(0, -1); }, 95, 'Ferdinand Cortez');
    bump('dokyu_residency', (o) => { o.days = '3-5 working days'; }, 60, 'Marivic Ong');
    BASE = out;
    return out;
}

/** Edits made on Document types / Tulong types: details, new versions, new types. */
const catalogEdits = () => collection('dokyu_catalog_edits', () => ({ overrides: {}, versions: {}, created: [] }));

function services() {
    const e = catalogEdits();
    return [...base(), ...e.created].map((s) => ({ ...s, ...(e.overrides[s.key] || {}), versions: [...s.versions, ...(e.versions[s.key] || [])] }));
}

const svcByKey = (key) => services().find((s) => s.key === key) || null;
const current = (s) => (s && s.versions.length ? s.versions[s.versions.length - 1] : { version: null, fee: 'Free', days: null, requirements: [], process: [], workflow: [], fields: [] });

function feeInfo(display) {
    const s = String(display || '').trim();
    if (!s || /^free$/i.test(s)) return { display: 'Free', kind: 'free', required_inputs: [] };
    if (/per|based on|and up/i.test(s)) {
        const inputs = /income/i.test(s) ? ['income'] : /capital/i.test(s) ? ['capital'] : /gross/i.test(s) ? ['gross_receipts'] : [];
        return { display: s, kind: 'computed', required_inputs: inputs };
    }
    return { display: s, kind: 'fixed', required_inputs: [] };
}

function feeAmount(display, r) {
    const s = String(display || '');
    if (!s.trim() || /^free$/i.test(s.trim())) return { amount: 0, provisional: false };
    if (/income/i.test(s)) return { amount: 5 + int(r, 8, 64), provisional: false };
    if (/capital/i.test(s)) return { amount: pick(r, [500, 750, 1200, 1850, 2400]), provisional: false };
    if (/gross/i.test(s)) return { amount: pick(r, [1450, 2300, 3175, 4820]), provisional: false };
    if (/project/i.test(s)) return { amount: 500, provisional: true };
    const m = s.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
    return { amount: m ? Number(m[1]) : 0, provisional: false };
}

function maxDays(days) {
    const s = String(days || '');
    if (/same day/i.test(s)) return 1;
    const nums = (s.match(/\d+/g) || []).map(Number);
    return nums.length ? Math.max(...nums) : 5;
}

const ruleList = (reqs) => (reqs || [])
    .map((x) => (typeof x === 'string' ? { label: x, showIf: null } : { label: (x && (x.label || x.name)) || '', showIf: (x && x.showIf) || null }))
    .filter((x) => x.label);

/** GET /services/{key}: the public record. */
function serializeService(s) {
    const v = current(s);
    const rules = ruleList(v.requirements);
    return {
        key: s.key,
        type: s.type,
        name: s.name,
        category: s.category,
        office: s.office,
        office_short: s.office_short,
        level: s.level,
        form_no: s.form_no,
        days: v.days,
        fee: feeInfo(v.fee),
        requirements: rules.map((x) => x.label),
        requirement_rules: rules,
        process: v.process || [],
        workflow: v.workflow || null,
        fields: v.fields || [],
        form_spec: specFor(s.key, s.name),
        version: v.version,
        policy_blocked: !!s.policy_blocked,
        policy_gap_note: s.policy_gap_note || null,
        processing_kind: s.processing_kind,
        staff_only: !!s.staff_only,
        sensitive: !!s.sensitive,
        certificate: s.certificate,
        session_couple: !!s.session_couple,
        submodule_key: s.submodule_key,
    };
}

function catalogRow(s) {
    const v = current(s);
    return {
        key: s.key,
        name: s.name,
        type: s.type,
        category: s.category,
        office: s.office,
        level: s.level,
        active: !!s.active,
        policy_blocked: !!s.policy_blocked,
        version: v.version,
        fee: v.fee,
        days: v.days,
        requirements: (v.requirements || []).length,
        steps: (v.process || []).length,
        questions: (v.fields || []).length,
        tracked: true,
    };
}

function catalogDetail(s) {
    const v = current(s);
    return {
        key: s.key,
        name: s.name,
        type: s.type,
        office: s.office,
        category: s.category,
        active: !!s.active,
        policy_blocked: !!s.policy_blocked,
        policy_gap_note: s.policy_gap_note || null,
        current: {
            version: v.version,
            fee: v.fee,
            days: v.days,
            requirements: v.requirements,
            process: v.process,
            workflow: v.workflow,
            tracked: true,
            fields: v.fields || [],
        },
        versions: s.versions.slice().reverse().map((x) => ({
            version: x.version,
            fee: x.fee,
            days: x.days,
            requirements: (x.requirements || []).length,
            steps: (x.process || []).length,
            published_by: x.published_by,
            published_at: x.published_at,
        })),
    };
}

function officeList() {
    const seen = new Map();
    services().forEach((s) => {
        if (s.office && s.office !== BARANGAY_OFFICE && !seen.has(s.office)) seen.set(s.office, s.office_short || null);
    });
    [['Office of the Municipal Mayor', "Mayor's Office"], ['Municipal Health Office', 'MHO'], ["Municipal Assessor's Office", 'Assessor']].forEach(([n, sh]) => {
        if (!seen.has(n)) seen.set(n, sh);
    });
    return [...seen].map(([name, short]) => ({ name, short: short && !/\//.test(short) ? short : null, active: true })).sort((a, b) => a.name.localeCompare(b.name));
}

/* ====================================================================
   Requests
   ==================================================================== */

const PLAN = { Submitted: 10, 'Under Verification': 8, 'Under Review': 5, Resubmitted: 3, Approved: 6, 'Mark to Release': 6, Released: 8, Completed: 20, Rejected: 6, Cancelled: 4, Archived: 1 };
const AGE = {
    Draft: [0, 3], Submitted: [0, 3], 'Under Verification': [1, 5], 'Under Review': [2, 7], Resubmitted: [3, 8], Approved: [2, 6],
    'Mark to Release': [3, 8], Released: [8, 75], Completed: [20, 250], Rejected: [6, 200], Cancelled: [2, 150], Archived: [190, 260],
};

const SECTOR_IDS = {
    osca_senior_citizen: { label: 'OSCA ID number', pattern: null, validity_months: 60 },
    msw_pwd_id: { label: 'PWD ID number', pattern: null, validity_months: 60 },
    msw_solo_parent_id: { label: 'Solo Parent ID number', pattern: null, validity_months: 12 },
};

const OCCUPATIONS = ['Fisherman', 'Farmer', 'Sari-sari store owner', 'Tricycle driver', 'Public school teacher', 'Housekeeper', 'Construction worker', 'Market vendor', 'Barangay health worker', 'Copra buyer'];
const BUSINESSES = ['Gordola Sari-Sari Store', 'Lagarde Bakeshop', 'Pilar Bay Eatery', 'Habla Rice Trading', 'Dioneda Fish Dealer', 'Espinas Hardware & Construction Supply', 'Gamba Carinderia'];

function applicantFromCitizen(c) {
    const bd = new Date(c.birthdate);
    const birthdate = Number.isNaN(bd.getTime()) ? null : `${bd.getFullYear()}-${pad(bd.getMonth() + 1)}-${pad(bd.getDate())}`;
    const middle = String(c.fullName || '').replace(c.firstName || '', '').replace(c.lastName || '', '').trim() || null;
    return {
        ref: c.id,
        account_no: c.id,
        first_name: c.firstName,
        middle_name: middle,
        last_name: c.lastName,
        name: c.fullName || `${c.firstName} ${c.lastName}`,
        sex: c.sex,
        birthdate,
        age: ageOf(birthdate),
        barangay: c.barangay,
        purok: c.purok || 'Purok 1',
        mobile: c.mobile || null,
        civil_status: c.civilStatus || 'Single',
        photo: rel(PHOTOS[c.id]),
        id_image: rel(ID_IMAGES[c.id]),
    };
}

const applicantFromPerson = (p, ref) => ({ ...p, ref, account_no: ref, photo: null, id_image: null });

function lookupFor(row) {
    return LOOKUP[row.service] || Object.values(LOOKUP).find((v) => v.docKey === row.service_key) || null;
}

function validityMonths(row) {
    if (SECTOR_IDS[row.service_key]) return SECTOR_IDS[row.service_key].validity_months;
    const tpl = templatesStore().find((t) => t.doc_key === row.service_key);
    const v = tpl ? tpl.versions[tpl.versions.length - 1].validity_months : null;
    if (v) return v;
    const lk = lookupFor(row);
    if (lk?.validityMonths) return lk.validityMonths;
    return lk?.previewType === 'barangay' ? 6 : null;
}

const reqKind = (label) => {
    const l = String(label || '');
    if (/interview|case study|case assessment|details of the record being requested|thumbmark|to be taken at|^\s*none\b/i.test(l)) return 'office';
    if (/if applicable|if available|if any|required if|\bonly\s*$/i.test(l)) return 'optional';
    return 'required';
};
const isIdLabel = (l) => /\bid\b|identification|government-issued/i.test(String(l));

function requirementLabels(svc) {
    const labels = ruleList(current(svc).requirements).filter((x) => !x.showIf).map((x) => x.label);
    return (labels.length ? labels : ['One (1) valid government-issued ID']).slice(0, 4);
}

function fileFor(label, row, n = 0) {
    if (isIdLabel(label)) {
        const url = row.applicant.id_image || `/images/pilar/residents/citizen-${pad(1 + ((row.id + n) % 10))}-id.png`;
        const ext = url.split('.').pop().toLowerCase();
        return { name: `valid-id-${slug(row.applicant.last_name)}.${ext}`, url, mime: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext, size: 182000 + n * 911, scan_status: 'clean' };
    }
    const l = String(label).toLowerCase();
    const pdf = /birth/.test(l) ? 'certificate-of-live-birth.pdf'
        : /marriage/.test(l) ? 'certificate-of-marriage.pdf'
            : /fetal/.test(l) ? 'certificate-of-fetal-death.pdf'
                : /death/.test(l) ? 'certificate-of-death.pdf'
                    : /business|dti|sec\b|permit|mayor/.test(l) ? 'business-permit-form.pdf'
                        : /locational|lot|zoning|site|vicinity/.test(l) ? 'locational-clearance.pdf'
                            : /pwd|disab|medical|clinical/.test(l) ? 'pwd-id-prpwd.pdf'
                                : /solo parent/.test(l) ? 'solo-parent-application.pdf'
                                    : /senior|osca|pension/.test(l) ? 'social-pension-intake.pdf'
                                        : /affidavit|disinterested/.test(l) ? 'affidavit-of-two-disinterested-persons.pdf'
                                            : 'barangay-certification.pdf';
    return { name: slug(label).slice(0, 40) + '.pdf', url: `/documents/reference-forms/${pdf}`, mime: 'application/pdf', size: 240000 + n * 1733, scan_status: 'clean' };
}

function answerFor(r, f, row) {
    const k = String(f.key || '').toLowerCase();
    const lab = String(f.label || '').toLowerCase();
    const a = row.applicant;
    const t = f.type || 'text';
    const opts = Array.isArray(f.options) ? f.options.map((o) => (o && typeof o === 'object' ? (o.value ?? o.label) : o)).filter((o) => o !== undefined && o !== null) : [];
    if (['derived_age', 'derivedAge', 'table', 'file', 'signature', 'photo', 'heading', 'note'].includes(t)) return undefined;
    if (t === 'checkbox-group' || t === 'multiselect') return opts.length ? [pick(r, opts)] : undefined;
    if (t === 'checkbox' || t === 'boolean') return r() < 0.5;
    if (opts.length) {
        if (/civil/.test(k) && opts.includes(a.civil_status)) return a.civil_status;
        if (/sex|gender/.test(k) && opts.includes(a.sex)) return a.sex;
        if (/purpose/.test(k)) return opts.find((o) => !/^others?$/i.test(o)) || opts[0];
        return pick(r, opts);
    }
    const both = k + ' ' + lab;
    if (/birth.?place|place.?of.?birth/.test(both)) return 'Pilar, Sorsogon';
    if (t === 'date' || /date|dob|birth/.test(k)) {
        if (/birth|dob/.test(both) && !/death|marriage/.test(both)) return a.birthdate;
        return dateOnly(daysAgo(int(r, 30, 900), r));
    }
    if (/(^|_)age$/.test(k)) return a.age;
    if (t === 'number') {
        if (/income|capital|gross|amount|salary/.test(k)) return pick(r, [60000, 96000, 120000, 180000, 250000]);
        return int(r, 1, 5);
    }
    if (/father|mother|spouse|husband|wife|witness|informant|deceased|child|guardian/.test(both)) return person(r).name;
    if (/name/.test(k)) {
        if (/business|trade|store/.test(both)) return pick(r, BUSINESSES);
        return a.name;
    }
    if (/address|residence/.test(both)) return `${a.purok}, Brgy. ${row.barangay}, Pilar, Sorsogon`;
    if (/contact|mobile|phone|cellphone/.test(both)) return a.mobile;
    if (/religion/.test(k)) return pick(r, ['Roman Catholic', 'Roman Catholic', 'Iglesia ni Cristo', 'Born Again Christian']);
    if (/occupation|work|employment|profession/.test(k)) return pick(r, OCCUPATIONS);
    if (/citizenship|nationality/.test(k)) return 'Filipino';
    if (/business/.test(k)) return pick(r, BUSINESSES);
    if (/purok|sitio/.test(k)) return a.purok;
    if (/barangay/.test(k)) return row.barangay;
    if (/civil/.test(k)) return a.civil_status;
    if (/sex|gender/.test(k)) return a.sex;
    if (/purpose|reason/.test(k) || t === 'textarea') return DR.purposeByCategory?.[row.category] || 'For local employment requirement';
    return undefined;
}

function formAnswers(r, svc, row) {
    const out = {};
    (current(svc).fields || []).forEach((f) => {
        if (!f || !f.key) return;
        const v = answerFor(r, f, row);
        if (v !== undefined && v !== null && v !== '') out[f.key] = v;
    });
    if (!('purpose' in out)) out.purpose = DR.purposeByCategory?.[row.category] || 'For local transaction and identification purposes';
    return out;
}

function pathTo(status, correction) {
    const head = correction ? ['Submitted', 'Under Verification', 'Under Review', 'Resubmitted'] : ['Submitted', 'Under Verification'];
    switch (status) {
        case 'Draft': return [];
        case 'Submitted': return ['Submitted'];
        case 'Cancelled': return ['Submitted', 'Cancelled'];
        case 'Under Verification': return ['Submitted', 'Under Verification'];
        case 'Under Review': return ['Submitted', 'Under Verification', 'Under Review'];
        case 'Resubmitted': return ['Submitted', 'Under Verification', 'Under Review', 'Resubmitted'];
        case 'Rejected': return ['Submitted', 'Under Verification', 'Rejected'];
        case 'Approved': return [...head, 'Approved'];
        case 'Mark to Release': return [...head, 'Approved', 'Mark to Release'];
        case 'Released': return [...head, 'Approved', 'Mark to Release', 'Released'];
        case 'Completed': return [...head, 'Approved', 'Mark to Release', 'Released', 'Completed'];
        case 'Archived': return [...head, 'Approved', 'Mark to Release', 'Released', 'Completed', 'Archived'];
        default: return ['Submitted', status];
    }
}

const TRIGGERS = { Submitted: 'citizen:submit', 'Under Verification': 'auto:first-open', 'Under Review': 'auto:requirement-flagged', Resubmitted: 'citizen:resubmit', Cancelled: 'citizen:cancel', Archived: 'admin:archive' };

const DECISIONS = [
    'The ID presented had expired and no current government-issued ID was sent within 15 days. Please file a new request with a valid ID.',
    'The applicant is not a resident of the barangay named in the request. Please file at the barangay hall where you reside.',
    'The record requested is not in the registry books of the Municipal Civil Registrar. Please ask PSA for an advisory on file.',
    'The same document was already issued to the applicant this month. Ask for a reprint at the office if the copy was lost.',
];

function makeDoc(row, seq, at, r, extra = {}) {
    const lk = lookupFor(row);
    const months = validityMonths(row);
    const issuedOn = dayOf(at);
    const code = row.service_key.startsWith('brgy_') ? 'BRGY'
        : row.service_key.startsWith('mcro_') || row.service_key === 'dokyu_residency' ? 'MCR'
            : row.service_key === 'osca_senior_citizen' ? 'OSCA'
                : row.service_key.startsWith('msw_') || row.service_key === 'dokyu_indigency' ? 'MSWD'
                    : row.service_key === 'dokyu_cedula' ? 'CTC'
                        : row.service_key === 'dokyu_rpt' ? 'RPT'
                            : row.service_key.startsWith('dokyu_business') ? 'BPLO'
                                : row.service_key === 'locational_clearance' ? 'MPDO'
                                    : row.service_key === 'municipal_pet_registration' ? 'AGRI' : 'DOC';
    return {
        control_number: `PLR-${code}-${issuedOn.slice(0, 4)}-${pad(seq, 5)}`,
        document_type: row.service_key,
        serial: serial(r),
        issued_on: issuedOn,
        valid_until: months ? addMonths(issuedOn, months) : null,
        is_reprint: false,
        reprint_number: 0,
        revoked: false,
        revoked_at: null,
        revoked_reason: null,
        has_scan: false,
        scan_uploaded_at: null,
        scan_path: null,
        id_number: null,
        content_sha256: hex(r, 64),
        field_values: {
            applicant: row.applicant.name,
            purpose: row.form_data?.purpose ?? null,
            cert_title: lk?.certTitle || String(row.service).toUpperCase(),
            service: row.service,
            office: row.office === BARANGAY_OFFICE ? 'Barangay Hall' : row.office,
        },
        ...extra,
    };
}

function buildRequest(r, s, docSeq) {
    const key = LOOKUP[s.type]?.docKey;
    const svc = svcByKey(key);
    const v = current(svc);
    const isBrgy = svc.office === BARANGAY_OFFICE;
    const barangay = s.applicant.barangay || s.barangay;
    const office = isBrgy ? BARANGAY_OFFICE : svc.office;
    const officer = officerFor(office, barangay);
    const row = {
        id: s.id,
        ref: s.ref,
        service: s.type,
        service_key: key,
        category: svc.category || DR.dokyuClassification?.[s.type]?.category || 'Other Municipal Services',
        office,
        barangay,
        status: s.status,
        submitted: s.submitted,
        released: null,
        assigned: null,
        assigned_employee_id: null,
        imported_from: s.imported_from || null,
        resident_ref: s.applicant.ref,
        applicant: { ...s.applicant, barangay },
        version: v.version,
        form_data: {},
        decision_remarks: null,
        requirements: [],
        remarks: [],
        history: [],
        wf: {},
        prepared: null,
        issued: [],
        proof: { captured: false, note: null, file: null },
        filed: { channel: s.channel || 'online', filed_by_name: s.channel === 'walk_in' ? officer.name : null, referred_by: null, consented_at: s.status === 'Draft' ? null : s.submitted },
        due: null,
    };
    row.due = dueFor(row.submitted, v.days);
    row.form_data = formAnswers(r, svc, row);

    // The status history, oldest first.
    const correction = APPROVED_ON.includes(s.status) && !s.imported_from && r() < 0.25;
    const path = s.imported_from ? ['Completed'] : pathTo(s.status, correction);
    const stamp = {};
    let t = s.submitted;
    path.forEach((to, i) => {
        if (i > 0) t = later(t, to === 'Released' ? int(r, 20, 80) : to === 'Resubmitted' ? int(r, 12, 60) : to === 'Completed' ? int(r, 2, 30) : int(r, 2, 30));
        stamp[to] = t;
        const byResident = ['Submitted', 'Resubmitted', 'Cancelled'].includes(to);
        row.history.push({
            from: i ? path[i - 1] : null,
            to,
            trigger: s.imported_from ? 'import:record' : (TRIGGERS[to] || 'admin:action'),
            actor_name: byResident ? row.applicant.name : officer.name,
            at: t,
            remark: null,
        });
    });
    if (stamp.Released) row.released = stamp.Released;
    if (s.imported_from) row.released = s.submitted;

    // Who handles it.
    if (!['Draft', 'Submitted', 'Cancelled'].includes(s.status) && !s.imported_from && r() < 0.75) {
        row.assigned = officer.name;
        row.assigned_employee_id = officer.id;
    }

    // The papers the resident sent.
    const labels = requirementLabels(svc);
    row.requirements = labels.map((label, i) => {
        const kind = reqKind(label);
        const file = kind === 'office' || (kind === 'optional' && r() < 0.5) ? null : fileFor(label, row, i);
        return { key: `req_${i + 1}`, label, status: 'Pending Review', reason: null, remarks: null, file, versions: [], was_resubmitted: false };
    });
    const target = row.requirements.find((q) => q.file) || row.requirements[0];
    const reason = pick(r, REASONS.length ? REASONS : [{ label: 'Unreadable upload', message: 'The uploaded document is not readable. Please upload a clearer copy.' }]);
    const oldVersion = (q, at) => ({ version: 1, status: 'Flagged for Replacement', reason: reason.label, remarks: reason.message, file_sha256: hex(r, 64), file: q.file ? { ...q.file, name: 'old-' + q.file.name } : null, archived_at: at });
    const st = s.status;
    if (APPROVED_ON.includes(st) || s.imported_from) {
        row.requirements.forEach((q) => { q.status = 'Approved'; });
        if (correction && target) {
            target.versions = [oldVersion(target, stamp.Resubmitted)];
            target.was_resubmitted = true;
        }
    } else if (st === 'Under Verification') {
        row.requirements.forEach((q) => { if (r() < 0.4) q.status = 'Approved'; });
    } else if (st === 'Under Review' || st === 'Rejected') {
        row.requirements.forEach((q) => { if (q !== target && r() < 0.6) q.status = 'Approved'; });
        if (target) Object.assign(target, { status: st === 'Rejected' ? 'Rejected' : 'Flagged for Replacement', reason: reason.label, remarks: reason.message });
    } else if (st === 'Resubmitted') {
        row.requirements.forEach((q) => { if (q !== target) q.status = 'Approved'; });
        if (target) Object.assign(target, { status: 'Resubmitted', versions: [oldVersion(target, stamp.Resubmitted)], was_resubmitted: true });
    }
    if (stamp['Under Review'] && target) row.remarks.push({ kind: 'flag', author: officer.name, body: `${target.label}: ${reason.message}`, at: stamp['Under Review'] });
    if (st === 'Rejected') {
        row.decision_remarks = pick(r, DECISIONS);
        row.remarks.push({ kind: 'decision', author: officer.name, body: row.decision_remarks, at: stamp.Rejected });
        row.history[row.history.length - 1].remark = row.decision_remarks;
    }

    // The office's own steps.
    (v.workflow || []).forEach((step, index) => {
        if (step.kind !== 'office') return;
        const done = APPROVED_ON.includes(st) || s.imported_from
            || (['Under Review', 'Resubmitted', 'Rejected'].includes(st) && r() < 0.5)
            || (st === 'Under Verification' && index === 1 && r() < 0.3);
        if (done) row.wf[index] = { done_by: officer.name, done_at: later(stamp['Under Verification'] || s.submitted, int(r, 1, 6)), note: r() < 0.3 ? 'Checked against the office logbook.' : null };
    });

    // Issued papers and proof of release.
    if (['Mark to Release', 'Released', 'Completed', 'Archived'].includes(st) && !s.imported_from) {
        const doc = makeDoc(row, docSeq(), stamp['Mark to Release'], r);
        if (SECTOR_IDS[key]) doc.id_number = `${key === 'osca_senior_citizen' ? 'OSCA' : key === 'msw_pwd_id' ? '05-6215' : 'SP'}-${pad(int(r, 1, 9999), 4)}-${pad(int(r, 1, 999), 3)}`;
        if (['Released', 'Completed'].includes(st) && r() < 0.5) Object.assign(doc, { has_scan: true, scan_uploaded_at: later(stamp.Released, 2), scan_path: '/documents/reference-forms/barangay-certification.pdf' });
        row.issued.push(doc);
    }
    if (['Released', 'Completed', 'Archived'].includes(st) && !s.imported_from) {
        row.proof = { captured: true, note: `Released to ${row.applicant.name} at the ${isBrgy ? 'barangay hall' : (svc.office_short || 'office')} counter. Recorded by ${officer.name}.`, file: null };
    }
    return row;
}

function dueFor(submittedIso, days) {
    const calendar = Math.max(7, Math.ceil((maxDays(days) * 7) / 5) + 2);
    return manilaDay(calendar, new Date(submittedIso));
}

function seedRequests() {
    const r = rng(5101);
    const fx = (DR.requests || []).filter((x) => LOOKUP[x.type]?.docKey && svcByKey(LOOKUP[x.type].docKey));
    const types = [...new Set(fx.map((x) => x.type))];
    const statuses = shuffle(r, Object.entries(PLAN).flatMap(([status, n]) => Array(n).fill(status)));
    const citizens = CITIZENS.slice();
    let residentNo = 1101;
    const nextPerson = () => applicantFromPerson(person(r), `PLR-RES-2025-${residentNo++}`);
    const skeletons = statuses.map((status, i) => {
        const fxRow = fx[i] || { type: pick(r, types), barangay: pick(r, BARANGAYS) };
        const applicant = i % 4 === 1 && citizens.length ? applicantFromCitizen(citizens.shift()) : nextPerson();
        if (!BARANGAYS.includes(applicant.barangay)) applicant.barangay = BARANGAYS.includes(fxRow.barangay) ? fxRow.barangay : pick(r, BARANGAYS);
        if (!applicant.account_no.startsWith('PLR-RES-2024') && !CITIZENS.some((c) => c.id === applicant.ref) && BARANGAYS.includes(fxRow.barangay)) applicant.barangay = fxRow.barangay;
        const [lo, hi] = AGE[status];
        return { status, type: fxRow.type, barangay: fxRow.barangay, applicant, submitted: ago(int(r, lo, hi), r), channel: r() < 0.7 ? 'online' : 'walk_in' };
    });
    // A few open requests past their processing time.
    skeletons.filter((s) => s.status === 'Under Verification').slice(0, 2).forEach((s) => { s.submitted = ago(int(r, 18, 26), r); });
    skeletons.filter((s) => s.status === 'Under Review').slice(0, 1).forEach((s) => { s.submitted = ago(int(r, 20, 24), r); });
    skeletons.filter((s) => s.status === 'Submitted').slice(0, 1).forEach((s) => { s.submitted = ago(9, r); });
    // Two filed a few days ago and already released (the counter's latest releases).
    skeletons.filter((s) => s.status === 'Released').slice(0, 2).forEach((s) => { s.submitted = ago(int(r, 2, 3), r); });
    // "Assigned to me" has something for the Super and Municipal Administrators.
    // Records brought in from the Civil Registrar's own logbook.
    const imported = ['Certificate of Live Birth (Certified Copy)', 'Certified Copy of Marriage Certificate', 'Delayed Registration of Birth', 'Certificate of Live Birth (Certified Copy)', 'Certificate of Residency', 'Certified Copy of Marriage Certificate']
        .filter((type) => LOOKUP[type])
        .map((type) => ({ status: 'Completed', type, barangay: pick(r, BARANGAYS), applicant: citizens.length ? applicantFromCitizen(citizens.shift()) : nextPerson(), submitted: ago(int(r, 330, 420), r), channel: 'record', imported_from: IMPORT_REF }));
    const drafts = ['Barangay Clearance', 'Cedula'].filter((type) => LOOKUP[type]).map((type) => ({ status: 'Draft', type, barangay: pick(r, BARANGAYS), applicant: nextPerson(), submitted: ago(int(r, 0, 3), r), channel: 'online' }));
    const all = [...skeletons, ...imported, ...drafts].sort((a, b) => a.submitted.localeCompare(b.submitted));
    const seq = {};
    all.forEach((s, i) => {
        const y = s.submitted.slice(0, 4);
        seq[y] = (seq[y] ?? int(r, 380, 420)) + int(r, 2, 9);
        s.ref = `DR-${y}-${pad(seq[y], 4)}`;
        s.id = i + 1;
    });
    let docNo = 100;
    const rows = all.map((s) => buildRequest(r, s, () => { docNo += int(r, 1, 6); return docNo; }));
    // Steps that would fall after now were held at now: space them back a few
    // minutes apart, so filed <= checked <= released still holds in order.
    rows.forEach((row) => {
        const h = row.history;
        const last = h[h.length - 1];
        if (h.length > 1 && Date.now() - new Date(last.at).getTime() < 120000) last.at = new Date(Date.now() - (25 + ((row.id * 37) % 240)) * 60000).toISOString();
        for (let i = h.length - 1; i > 0; i -= 1) {
            if (h[i - 1].at >= h[i].at) h[i - 1].at = new Date(new Date(h[i].at).getTime() - (14 + 9 * i) * 60000).toISOString();
        }
        if (h.length && h[0].at < row.submitted) {
            row.submitted = h[0].at;
            if (row.filed.consented_at) row.filed.consented_at = h[0].at;
        }
        const rel = h.find((x) => x.to === 'Released');
        if (rel && !row.imported_from) row.released = rel.at;
    });
    // Two open requests on the default demo accounts, so "Assigned to me" lists something.
    const sa = ACCOUNTS.find((a) => a.id === 'SA-001');
    const ma = ACCOUNTS.find((a) => a.id === 'MA-001');
    const open = rows.filter((x) => ['Under Verification', 'Under Review', 'Approved'].includes(x.status));
    [[open[0], sa], [open[1], sa], [open[2], ma], [open[3], ma]].forEach(([row, acct]) => {
        if (row && acct) { row.assigned = acct.name; row.assigned_employee_id = acct.id; }
    });
    // One copy revoked for a misspelt surname, and reprinted.
    const fix = rows.find((x) => x.status === 'Completed' && x.issued.length);
    if (fix) {
        const d = fix.issued[0];
        Object.assign(d, { revoked: true, revoked_at: later(d.issued_on + 'T01:00:00.000Z', 30), revoked_reason: 'Surname misspelt on the printed copy; reprinted at the resident\'s request.' });
        docNo += 3;
        fix.issued.push(makeDoc(fix, docNo, later(d.issued_on + 'T02:00:00.000Z', 31), r, { is_reprint: true, reprint_number: 1 }));
    }
    return rows;
}

const requests = () => collection('dokyu_requests', seedRequests);

function nextDocSeq() {
    const nums = requests().flatMap((x) => x.issued.map((d) => Number(String(d.control_number).split('-').pop()) || 0));
    return Math.max(100, ...nums) + 1;
}

function nextRef() {
    const y = String(new Date().getFullYear());
    const max = requests().filter((x) => x.ref.startsWith(`DR-${y}-`)).reduce((m, x) => Math.max(m, Number(x.ref.slice(8)) || 0), 400);
    return `DR-${y}-${pad(max + 1 + Math.floor(Math.random() * 3), 4)}`;
}

const isOverdue = (row) => !CLOSED.includes(row.status) && !!row.due && row.due < manilaDay(0);

function summary(row) {
    return {
        ref: row.ref,
        type: 'dokyu',
        service: row.service,
        service_key: row.service_key,
        category: row.category,
        applicant: row.applicant.name,
        barangay: row.barangay,
        office: row.office,
        status: row.status,
        submitted: row.submitted,
        assigned: row.assigned,
        assigned_employee_id: row.assigned_employee_id,
        due: row.due,
        overdue: isOverdue(row),
        released: row.released,
        imported_from: row.imported_from,
        resident_ref: row.resident_ref,
        restricted: false,
    };
}

/* ---------- staff access (which review steps an office's Staff take) ---------- */

const STAFF_STEPS = [
    ['screen', 'review', 'Screen requirements', "Accept or flag each paper the resident sent, and mark the office's own steps done."],
    ['assess', 'review', 'Write the assessment', "Begin a Tulong case's assessment and send it to the Head with a recommended amount."],
    ['release', 'release', 'Mark ready and release', 'Mark a request ready and record the release, with proof.'],
    ['import', 'release', 'Import past records', "Bring in the office's past records from a file. These change the office's official figures."],
];

const staffAccessStore = () => collection('dokyu_staff_access', () => {
    const r = rng(3307);
    const by = (id) => ACCOUNTS.find((a) => a.id === id)?.name || null;
    return {
        'Municipal Social Welfare & Development Office': { screen: { enabled: true, updated_by: by('DH-001'), updated_at: daysAgo(24, r) }, assess: { enabled: true, updated_by: by('DH-001'), updated_at: daysAgo(24, r) } },
        'Office of the Municipal Civil Registrar': { screen: { enabled: true, updated_by: by('DH-002'), updated_at: daysAgo(11, r) }, release: { enabled: true, updated_by: by('DH-002'), updated_at: daysAgo(11, r) } },
        "Municipal Treasurer's Office": { screen: { enabled: true, updated_by: by('SA-001'), updated_at: daysAgo(6, r) } },
    };
});

function staffStepOn(office, step) {
    return !!staffAccessStore()[office]?.[step]?.enabled;
}

function permittedFor(row) {
    const a = me();
    const all = { review: true, approve: true, reject: true, release: true, assign: true, hand_on: true, attach: true, screen: true, assess: true };
    const none = { review: false, approve: false, reject: false, release: false, assign: false, hand_on: false, attach: false, screen: false, assess: false };
    if (['super_admin', 'municipal_admin', 'department_head'].includes(a.roleKey)) return all;
    if (a.roleKey === 'barangay_secretary') return row.office === BARANGAY_OFFICE && row.barangay === a.scope ? all : none;
    if (a.roleKey === 'department_staff') {
        return { ...none, review: true, attach: true, screen: staffStepOn(row.office, 'screen'), assess: staffStepOn(row.office, 'assess'), release: staffStepOn(row.office, 'release') };
    }
    return none;
}

/* ---------- the request's detail ---------- */

function describeDoc(d, row) {
    return {
        control_number: d.control_number,
        document_type: d.document_type,
        field_values: d.field_values,
        serial: d.serial,
        verification_code: d.serial,
        verify_url: `${origin()}/verify?code=${encodeURIComponent(d.serial)}`,
        issued_on: d.issued_on,
        valid_until: d.valid_until,
        expired: !!d.valid_until && d.valid_until < manilaDay(0),
        is_reprint: !!d.is_reprint,
        reprint_number: d.reprint_number || 0,
        revoked: !!d.revoked,
        revoked_at: d.revoked_at,
        revoked_reason: d.revoked_reason,
        has_scan: !!d.has_scan,
        scan_uploaded_at: d.scan_uploaded_at,
        scan_url: d.has_scan && !d.revoked ? d.scan_path : null,
        id_number: d.id_number || null,
        office: row ? row.office : null,
    };
}

function describeWorkflow(row) {
    const svc = svcByKey(row.service_key);
    const steps = current(svc).workflow || [];
    if (!steps.length) return null;
    const pay = paymentFor(row.ref);
    const approvalAt = row.history.filter((h) => h.to === 'Approved').pop();
    const list = steps.map((st, index) => {
        let done = false;
        let doneBy = null;
        let doneAt = null;
        let note = null;
        if (st.kind === 'submit') {
            done = row.status !== 'Draft';
            doneBy = row.applicant.name;
            doneAt = row.submitted;
        } else if (st.kind === 'payment') {
            done = !pay || !(pay.amount > 0) || pay.status === 'Approved';
            if (pay && pay.status === 'Approved') { doneBy = pay.cashier || 'Cashier'; doneAt = pay.receipt_issued_at; note = pay.receipt_no ? 'OR ' + pay.receipt_no : null; }
        } else if (st.kind === 'approval') {
            done = APPROVED_ON.includes(row.status);
            if (done && approvalAt) { doneBy = approvalAt.actor_name; doneAt = approvalAt.at; }
        } else if (st.kind === 'release') {
            done = ['Released', 'Completed', 'Archived'].includes(row.status);
            doneAt = done ? row.released : null;
        } else {
            const m = row.wf?.[index];
            if (m) { done = true; doneBy = m.done_by; doneAt = m.done_at; note = m.note; }
        }
        return { index, name: st.name, kind: st.kind, responsible: st.responsible || null, days: st.days ?? null, done, done_by: doneBy, done_at: doneAt, note, markable: st.kind === 'office' };
    });
    const stopped = ['Rejected', 'Cancelled'].includes(row.status);
    const next = list.find((x) => !x.done);
    return { steps: list, current: stopped || !next ? null : next.index, stopped };
}

function describePayment(row) {
    const p = paymentFor(row.ref);
    if (!p) return null;
    return { ref: p.ref, amount: p.amount, status: p.status, method: p.method, receipt_no: p.receipt_no, date: p.date, provisional: !!p.provisional };
}

function detail(row) {
    return {
        ...summary(row),
        applicant_photo: row.applicant.photo || null,
        decision_remarks: row.decision_remarks,
        award_amount: null,
        form_data: row.form_data || {},
        permitted: permittedFor(row),
        payment: describePayment(row),
        prepared_document: row.prepared ? { ...row.prepared, editable: true } : null,
        issued_documents: row.issued.map((d) => describeDoc(d, row)),
        id_number: SECTOR_IDS[row.service_key] || null,
        applicant_sector_ids: [],
        workflow: describeWorkflow(row),
        proof_of_release: row.proof,
        requirements: row.requirements.map((q) => ({
            key: q.key,
            label: q.label,
            status: q.status,
            reason: q.reason,
            remarks: q.remarks,
            was_resubmitted: !!q.was_resubmitted,
            file: q.file,
            versions: q.versions || [],
        })),
        remarks: row.remarks,
        history: row.history,
        assessed_against_version: row.version,
        applicant_birth_date: row.applicant.birthdate || null,
        session: null,
        filed: row.filed,
    };
}

function getRequest(ref) {
    const row = find(requests(), ref);
    if (!row || row.status === 'Draft') fail(404, 'No Dokyu request has that reference.');
    return row;
}

function transition(row, to, { trigger = 'admin:action', actor = me().name, remark = null } = {}) {
    row.history.push({ from: row.status, to, trigger, actor_name: actor, at: nowIso(), remark });
    row.status = to;
}

const save = (row) => {
    persist('dokyu_requests');
    return one(detail(row));
};

/** Office steps not yet done before the first step of `kind` (what Approve or Release waits for). */
function waitingBefore(row, kind) {
    const wf = describeWorkflow(row);
    if (!wf) return [];
    const at = wf.steps.findIndex((st) => st.kind === kind);
    if (at < 0) return [];
    return wf.steps.slice(0, at).filter((st) => st.kind === 'office' && !st.done).map((st) => st.name);
}

/* ---------- queue and detail ---------- */

on('get', '/admin/dokyu/requests', ({ query }) => {
    const q = { ...query };
    const mine = String(q.assigned || '') === 'me';
    const overdue = ['1', 'true'].includes(String(q.overdue || ''));
    const asc = ['submitted_at', 'submitted'].includes(String(q.sort || ''));
    delete q.assigned;
    delete q.overdue;
    delete q.sort;
    const acct = me();
    let rows = requests().filter((x) => x.status !== 'Draft');
    if (mine) rows = rows.filter((x) => x.assigned_employee_id === acct.id);
    if (overdue) rows = rows.filter(isOverdue);
    const list = rows.map(summary).sort((a, b) => String(b.submitted).localeCompare(String(a.submitted)));
    if (asc) list.reverse();
    return page(list, q);
});

on('get', '/admin/dokyu/requests/:ref', ({ params }) => {
    const row = getRequest(params.ref);
    // Opening a Submitted request starts its review (RequestLifecycle::open).
    if (row.status === 'Submitted' && permittedFor(row).review) {
        transition(row, 'Under Verification', { trigger: 'auto:first-open' });
        if (!row.assigned) {
            const a = me();
            if (['department_head', 'department_staff', 'barangay_secretary'].includes(a.roleKey)) { row.assigned = a.name; row.assigned_employee_id = a.id; }
        }
        return save(row);
    }
    return one(detail(row));
});

on('get', '/admin/dokyu/requests/:ref/assignees', ({ params }) => {
    const row = getRequest(params.ref);
    const list = ACCOUNTS.filter((a) => !a.status || a.status === 'Approved').filter((a) => {
        if (row.office === BARANGAY_OFFICE) return a.roleKey === 'barangay_secretary' ? a.scope === row.barangay : a.roleKey === 'municipal_admin';
        return ['department_head', 'department_staff'].includes(a.roleKey) ? a.dept === row.office : a.roleKey === 'municipal_admin';
    }).map((a) => ({ employee_id: a.id, name: a.name, role: a.roleKey, dept: a.dept || null, current: a.id === row.assigned_employee_id }));
    return { data: list };
});

on('post', '/admin/dokyu/requests/:ref/assign', ({ params, body }) => {
    const row = getRequest(params.ref);
    if (TERMINAL.includes(row.status)) fail(422, `${row.ref} is ${row.status.toLowerCase()}; it can no longer be assigned.`);
    const acct = body?.employee_id ? ACCOUNTS.find((a) => a.id === body.employee_id) : me();
    if (!acct) failCode(422, 'NOT_AN_ASSIGNEE', 'That officer does not work on this document type.');
    row.assigned = acct.name;
    row.assigned_employee_id = acct.id;
    return save(row);
});

on('delete', '/admin/dokyu/requests/:ref/assign', ({ params }) => {
    const row = getRequest(params.ref);
    row.assigned = null;
    row.assigned_employee_id = null;
    return save(row);
});

on('post', '/admin/dokyu/requests/:ref/steps/:index', ({ params, body }) => {
    const row = getRequest(params.ref);
    if (TERMINAL.includes(row.status)) fail(422, 'The steps of a closed request no longer change.');
    const index = Number(params.index) - 1;
    const steps = current(svcByKey(row.service_key)).workflow || [];
    if (!steps[index] || steps[index].kind !== 'office') fail(422, 'Only an office step is marked by hand; filing, payment, approval and release finish by themselves.');
    row.wf = row.wf || {};
    if (body?.done === false) delete row.wf[index];
    else row.wf[index] = { done_by: me().name, done_at: nowIso(), note: body?.note ? String(body.note).slice(0, 500) : null };
    return save(row);
});

/* ---------- decisions ---------- */

on('post', '/admin/dokyu/requests/:ref/approve', ({ params }) => {
    const row = getRequest(params.ref);
    if (!['Under Verification', 'Under Review', 'Resubmitted'].includes(row.status)) fail(422, `A request that is ${row.status} cannot be approved.`);
    const flagged = row.requirements.filter((q) => ['Flagged for Replacement', 'Rejected'].includes(q.status)).length;
    if (flagged) fail(422, `${flagged} document${flagged === 1 ? ' is' : 's are'} still flagged. Wait for the resident's replacement, then accept it.`);
    const missing = row.requirements.filter((q) => !q.file && reqKind(q.label) === 'required').length;
    if (missing) fail(422, `${missing} required document${missing === 1 ? ' is' : 's are'} missing. Upload the paper the resident brought, or flag it.`);
    const unchecked = row.requirements.filter((q) => q.status !== 'Approved').length;
    if (unchecked) fail(422, `Accept every document first: ${unchecked} not yet accepted.`);
    const waiting = waitingBefore(row, 'approval');
    if (waiting.length) fail(422, 'Approve waits for: ' + waiting.join(', ') + '.');
    transition(row, 'Approved');
    return save(row);
});

on('post', '/admin/dokyu/requests/:ref/reject', ({ params, body }) => {
    const row = getRequest(params.ref);
    const remarks = String(body?.decision_remarks || '').trim();
    if (remarks.length < 5) fail(422, 'Say why the request is rejected. The resident reads it.', { decision_remarks: ['Write at least 5 characters.'] });
    if (TERMINAL.includes(row.status)) fail(422, `${row.ref} is already ${row.status.toLowerCase()}.`);
    transition(row, 'Rejected', { remark: remarks });
    row.decision_remarks = remarks;
    row.remarks.push({ kind: 'decision', author: me().name, body: remarks, at: nowIso() });
    const pay = paymentFor(row.ref);
    if (pay && ['Pending Review', 'Rejected'].includes(pay.status)) { pay.status = 'Cancelled'; persist('dokyu_payments'); }
    return save(row);
});

on('post', '/admin/dokyu/requests/:ref/mark-to-release', ({ params }) => {
    const row = getRequest(params.ref);
    if (row.status !== 'Approved') fail(422, `A request that is ${row.status} cannot be marked to release.`);
    transition(row, 'Mark to Release');
    return save(row);
});

on('post', '/admin/dokyu/requests/:ref/release', async ({ params, body, config }) => {
    const row = getRequest(params.ref);
    if (row.status !== 'Mark to Release') fail(422, `A request that is ${row.status} cannot be released.`);
    const waiting = waitingBefore(row, 'release');
    if (waiting.length) fail(422, 'Release waits for: ' + waiting.join(', ') + '.');
    const file = await uploaded(config, ['proof_file']);
    transition(row, 'Released');
    row.released = nowIso();
    row.proof = { captured: true, note: String(body?.proof_note || `Released to ${row.applicant.name} at the office.`).slice(0, 500), file };
    return save(row);
});

on('put', '/admin/dokyu/requests/:ref/prepared-document', ({ params, body }) => {
    const row = getRequest(params.ref);
    if (!['Approved', 'Mark to Release'].includes(row.status)) fail(422, 'Only a request being prepared (Approved or Mark to Release) keeps an edited copy.');
    row.prepared = { html: String(body?.html || ''), background: body?.background || null, template_key: body?.template_key || null, edited_by: me().name, edited_at: nowIso() };
    return save(row);
});

on('delete', '/admin/dokyu/requests/:ref/prepared-document', ({ params }) => {
    const row = getRequest(params.ref);
    row.prepared = null;
    return save(row);
});

/* ---------- one requirement ---------- */

function requirementOf(row, key) {
    const q = row.requirements.find((x) => x.key === key);
    if (!q) fail(404, 'This request has no such document.');
    return q;
}

function archiveVersion(q) {
    q.versions = q.versions || [];
    q.versions.push({ version: q.versions.length + 1, status: q.status, reason: q.reason, remarks: q.remarks, file_sha256: hex(Math.random, 64), file: q.file, archived_at: nowIso() });
}

on('post', '/admin/dokyu/requests/:ref/requirements/:key/approve', ({ params }) => {
    const row = getRequest(params.ref);
    if (!REVIEWABLE.includes(row.status)) fail(422, 'The documents of this request are no longer reviewed.');
    const q = requirementOf(row, params.key);
    Object.assign(q, { status: 'Approved', reason: null, remarks: null });
    return save(row);
});

function flagOrReject(params, body, outcome) {
    const row = getRequest(params.ref);
    if (!REVIEWABLE.includes(row.status)) fail(422, 'The documents of this request are no longer reviewed.');
    const q = requirementOf(row, params.key);
    const reason = String(body?.reason || '').trim();
    const remarks = String(body?.remarks || '').trim() || reason;
    if (!reason) fail(422, 'Choose a reason. The resident reads it.', { reason: ['Required.'] });
    if (q.file) archiveVersion(q);
    Object.assign(q, { status: outcome, reason, remarks });
    if (row.status !== 'Under Review') transition(row, 'Under Review', { trigger: 'auto:requirement-flagged' });
    row.remarks.push({ kind: outcome === 'Rejected' ? 'reject' : 'flag', author: me().name, body: `${q.label}: ${remarks}`, at: nowIso() });
    return save(row);
}

on('post', '/admin/dokyu/requests/:ref/requirements/:key/flag', ({ params, body }) => flagOrReject(params, body, 'Flagged for Replacement'));
on('post', '/admin/dokyu/requests/:ref/requirements/:key/reject', ({ params, body }) => flagOrReject(params, body, 'Rejected'));

on('post', '/admin/dokyu/requests/:ref/requirements/:key/resubmit', ({ params }) => {
    const row = getRequest(params.ref);
    const q = requirementOf(row, params.key);
    Object.assign(q, { status: 'Resubmitted', was_resubmitted: true });
    if (row.status === 'Under Review' && !row.requirements.some((x) => ['Flagged for Replacement', 'Rejected'].includes(x.status))) {
        transition(row, 'Resubmitted', { trigger: 'citizen:resubmit', actor: row.applicant.name });
    }
    return save(row);
});

on('post', '/admin/dokyu/requests/:ref/requirements/:key/attach', async ({ params, config }) => {
    const row = getRequest(params.ref);
    const q = requirementOf(row, params.key);
    const file = await uploaded(config, ['file']);
    if (!file) fail(422, 'Choose the file to upload.', { file: ['Required.'] });
    if (q.file) archiveVersion(q);
    Object.assign(q, { file, status: 'Pending Review', reason: null, remarks: null });
    return save(row);
});

/* ---------- issuing the document (control number, code, QR) ---------- */

on('post', '/admin/requests/:ref/issue', ({ params, body }) => {
    const row = find(requests(), params.ref);
    // A Tulong case is not this module's: answer as a generic issue.
    if (!row) return { data: { control_number: null }, message: 'Issued.' };
    if (!APPROVED_ON.includes(row.status)) fail(422, 'Only an approved request can be issued.');
    const live = row.issued.find((d) => !d.revoked);
    if (live) return one(describeDoc(live, row));
    const number = String(body?.id_number || '').trim();
    if (SECTOR_IDS[row.service_key] && !number) fail(422, `Write the ${SECTOR_IDS[row.service_key].label} first.`, { id_number: ['Required.'] });
    const doc = makeDoc(row, nextDocSeq(), nowIso(), Math.random, { id_number: number || null });
    row.issued.push(doc);
    persist('dokyu_requests');
    return one(describeDoc(doc, row));
});

function findDoc(cn) {
    const key = String(cn).toUpperCase();
    for (const row of requests()) {
        const d = row.issued.find((x) => x.control_number.toUpperCase() === key);
        if (d) return { row, d };
    }
    return null;
}

on('post', '/admin/documents/:cn/:action', async ({ params, body, config }) => {
    const hit = findDoc(params.cn);
    if (!hit) fail(404, 'No issued document has that control number.');
    const { row, d } = hit;
    const reason = String(body?.reason || '').trim();
    const all = () => one({ documents: row.issued.map((x) => describeDoc(x, row)) });
    if (params.action === 'revoke') {
        if (d.revoked) failCode(409, 'ALREADY_REVOKED', `${d.control_number} was already revoked.`);
        if (reason.length < 5) fail(422, 'Say why it is revoked, in at least 5 characters.', { reason: ['At least 5 characters.'] });
        Object.assign(d, { revoked: true, revoked_at: nowIso(), revoked_reason: reason });
        persist('dokyu_requests');
        return all();
    }
    if (params.action === 'reprint') {
        if (reason.length < 3) fail(422, 'Say why it is reprinted.', { reason: ['At least 3 characters.'] });
        const n = row.issued.filter((x) => x.is_reprint).length + 1;
        const copy = makeDoc(row, nextDocSeq(), nowIso(), Math.random, { is_reprint: true, reprint_number: n, id_number: d.id_number || null });
        row.issued.push(copy);
        persist('dokyu_requests');
        return one(describeDoc(copy, row));
    }
    if (params.action === 'scan') {
        const file = await uploaded(config, ['scan']);
        if (!file) fail(422, 'Choose the scan of the signed copy.', { scan: ['Required.'] });
        Object.assign(d, { has_scan: true, scan_uploaded_at: nowIso(), scan_path: file.url });
        persist('dokyu_requests');
        return all();
    }
    return fail(404, 'Not found.');
});

/* ---------- /verify: anyone checks a printed document ---------- */

on('get', '/verify/:code', ({ params }) => {
    const code = String(params.code || '').trim().toUpperCase();
    const bare = code.replace(/[^A-Z0-9]/g, '');
    for (const row of requests()) {
        for (const d of row.issued) {
            const byCode = d.serial.replace(/-/g, '') === bare;
            if (!byCode && d.control_number.toUpperCase() !== code) continue;
            return one({
                authentic: !d.revoked,
                checked_by: byCode ? 'code' : 'control_number',
                holder: byCode ? d.field_values.applicant : null,
                purpose: byCode && d.field_values.purpose ? [].concat(d.field_values.purpose).join(', ') : null,
                control_number: d.control_number,
                document_type: d.document_type,
                title: d.field_values.cert_title || null,
                service: d.field_values.service || null,
                office: d.field_values.office || null,
                barangay: row.office === BARANGAY_OFFICE ? row.barangay : null,
                issued_on: d.issued_on,
                valid_until: d.valid_until,
                expired: !!d.valid_until && d.valid_until < manilaDay(0),
                is_reprint: !!d.is_reprint,
                revoked: !!d.revoked,
                revoked_on: d.revoked_at ? dayOf(d.revoked_at) : null,
                revoked_reason: d.revoked_reason,
                content_sha256: d.content_sha256,
            });
        }
    }
    return fail(404, 'No document has that code. Check it against the paper.');
});

/* ---------- the resident's own Dokyu (citizen side) ---------- */

on('get', '/dokyu/requests', ({ query }) => page(requests().map(summary).sort((a, b) => String(b.submitted).localeCompare(String(a.submitted))), { ...query, sort: undefined }));

on('post', '/dokyu/requests', ({ body }) => {
    const svc = svcByKey(body?.service_key) || svcByKey('brgy_clearance');
    if (!svc || svc.type !== 'dokyu') fail(422, 'Choose a document to request.', { service_key: ['Required.'] });
    const rows = requests();
    const citizen = CITIZENS[0] ? applicantFromCitizen(CITIZENS[0]) : applicantFromPerson(person(rng(1)), 'PLR-RES-2025-1001');
    const name = Object.entries(LOOKUP).find(([, v]) => v.docKey === svc.key)?.[0] || svc.name;
    const { service_key: _k, ...answers } = body || {};
    const row = {
        id: nextId(rows), ref: nextRef(), service: name, service_key: svc.key, category: svc.category, office: svc.office, barangay: citizen.barangay,
        status: 'Submitted', submitted: nowIso(), released: null, assigned: null, assigned_employee_id: null, imported_from: null, resident_ref: citizen.ref,
        applicant: citizen, version: current(svc).version, form_data: answers, decision_remarks: null,
        requirements: requirementLabels(svc).map((label, i) => ({ key: `req_${i + 1}`, label, status: 'Pending Review', reason: null, remarks: null, file: null, versions: [], was_resubmitted: false })),
        remarks: [], history: [{ from: null, to: 'Submitted', trigger: 'citizen:submit', actor_name: citizen.name, at: nowIso(), remark: null }],
        wf: {}, prepared: null, issued: [], proof: { captured: false, note: null, file: null },
        filed: { channel: 'online', filed_by_name: null, referred_by: null, consented_at: nowIso() }, due: dueFor(nowIso(), current(svc).days),
    };
    rows.push(row);
    addPayment(row, feeAmount(current(svc).fee, Math.random));
    return save(row);
});

/* ====================================================================
   Payments
   ==================================================================== */

const METHODS = ['Payment in Center', 'Payment in Center', 'GCash', 'PayMaya'];

function seedPayments() {
    const r = rng(6203);
    const out = [];
    let seq = 300;
    let receipt = 4512;
    const cashier = ACCOUNTS.find((a) => a.id === 'RO-001')?.name || 'Cashier';
    requests().filter((x) => x.status !== 'Draft' && !x.imported_from).slice().sort((a, b) => a.submitted.localeCompare(b.submitted)).forEach((row) => {
        const svc = svcByKey(row.service_key);
        const fee = feeAmount(current(svc).fee, r);
        if (!(fee.amount > 0)) return;
        seq += int(r, 1, 4);
        let status = 'Pending Review';
        if (['Approved', 'Mark to Release'].includes(row.status) && r() < 0.4) status = 'Pending Review';
        else if (APPROVED_ON.includes(row.status)) status = 'Approved';
        else if (['Rejected', 'Cancelled'].includes(row.status)) status = 'Cancelled';
        else if (r() < 0.25) status = 'Approved';
        else if (r() < 0.15) status = 'Rejected';
        if (fee.provisional) status = ['Rejected', 'Cancelled'].includes(row.status) ? 'Cancelled' : 'Pending Review';
        const paid = status === 'Approved';
        if (paid) receipt += int(r, 3, 17);
        out.push({
            id: out.length + 1,
            ref: `PAY-${row.submitted.slice(0, 4)}-${pad(seq, 4)}`,
            request_ref: row.ref,
            citizen: row.applicant.name,
            barangay: row.barangay,
            type: 'Dokyu',
            item: row.service,
            amount: fee.amount,
            method: paid ? pick(r, METHODS) : (status === 'Rejected' ? 'GCash' : (r() < 0.3 ? pick(r, ['GCash', 'PayMaya']) : null)),
            status,
            date: dayOf(row.submitted),
            provisional: fee.provisional,
            receipt_no: paid ? `OR-${row.submitted.slice(0, 4)}-${pad(receipt, 6)}` : null,
            receipt_issued_at: paid ? later(row.submitted, int(r, 1, 30)) : null,
            cashier: paid ? cashier : null,
            reject_reason: status === 'Rejected' ? 'The GCash reference number does not match any payment received by the Treasurer\'s Office.' : null,
        });
    });
    // A fee paid on a request that was later rejected: a refund to decide.
    const refund = out.find((p) => p.status === 'Cancelled' && requests().find((x) => x.ref === p.request_ref)?.status === 'Rejected');
    if (refund) Object.assign(refund, { status: 'Approved', method: 'GCash', receipt_no: `OR-${refund.date.slice(0, 4)}-${pad(receipt + 9, 6)}`, receipt_issued_at: refund.date + 'T02:15:00.000Z', cashier });
    // Proof of payment the cashier could not match, so the Rejected tab has rows.
    out.filter((p) => p.status === 'Pending Review' && !p.provisional).slice(0, Math.max(0, 2 - out.filter((p) => p.status === 'Rejected').length)).forEach((p) => {
        Object.assign(p, { status: 'Rejected', method: 'GCash', reject_reason: 'The GCash reference number does not match any payment received by the Treasurer\'s Office.' });
    });
    return out;
}

const payments = () => collection('dokyu_payments', seedPayments);
const paymentFor = (ref) => payments().filter((p) => p.request_ref === ref).pop() || null;

function addPayment(row, fee) {
    if (!(fee.amount > 0)) return null;
    const list = payments();
    const y = String(new Date().getFullYear());
    const max = list.filter((p) => p.ref.startsWith(`PAY-${y}-`)).reduce((m, p) => Math.max(m, Number(p.ref.slice(9)) || 0), 300);
    const p = { id: nextId(list), ref: `PAY-${y}-${pad(max + 1, 4)}`, request_ref: row.ref, citizen: row.applicant.name, barangay: row.barangay, type: 'Dokyu', item: row.service, amount: fee.amount, method: null, status: 'Pending Review', date: manilaDay(0), provisional: fee.provisional, receipt_no: null, receipt_issued_at: null, cashier: null, reject_reason: null };
    list.push(p);
    persist('dokyu_payments');
    return p;
}

function paymentRow(p) {
    const req = requests().find((x) => x.ref === p.request_ref);
    const { cashier, receipt_issued_at: issued, ...rest } = p;
    return { ...rest, request_status: req ? req.status : null, receipt_issued_at: issued };
}

on('get', '/admin/payments', ({ query }) => {
    const q = { ...query };
    delete q.ref;
    const list = payments().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id).map(paymentRow);
    return page(list, q);
});

on('post', '/admin/payments/:ref/receipt', ({ params, body }) => {
    const p = find(payments(), params.ref);
    if (!p) fail(404, 'No payment has that reference.');
    const method = String(body?.method || '').trim();
    if (!method) fail(422, 'Choose how it was paid.', { method: ['Required.'] });
    if (p.provisional) failCode(422, 'FEE_SCHEDULE_PENDING', 'No official receipt yet: the LGU has not set the official fee for this document.');
    const req = requests().find((x) => x.ref === p.request_ref);
    const receiptable = p.status === 'Pending Review' || (p.status === 'Rejected' && !['Rejected', 'Cancelled'].includes(req?.status));
    if (!receiptable) fail(422, `A payment that is ${p.status} cannot be receipted.`);
    const y = String(new Date().getFullYear());
    const max = payments().reduce((m, x) => Math.max(m, Number(String(x.receipt_no || '').split('-').pop()) || 0), 4500);
    Object.assign(p, { status: 'Approved', method, receipt_no: `OR-${y}-${pad(max + 1, 6)}`, receipt_issued_at: nowIso(), cashier: me().name, reject_reason: null });
    persist('dokyu_payments');
    return one({ ref: p.ref, receipt_no: p.receipt_no, issued_at: p.receipt_issued_at, method: p.method, amount: p.amount, status: p.status });
});

on('post', '/admin/payments/:ref/reject', ({ params, body }) => {
    const p = find(payments(), params.ref);
    if (!p) fail(404, 'No payment has that reference.');
    const reason = String(body?.reason || '').trim();
    if (reason.length < 5) fail(422, 'Say why the payment is not accepted, in at least 5 characters.', { reason: ['At least 5 characters.'] });
    if (p.status !== 'Pending Review') fail(422, `A payment that is ${p.status} cannot be rejected.`);
    Object.assign(p, { status: 'Rejected', reject_reason: reason });
    persist('dokyu_payments');
    return one(paymentRow(p));
});

on('post', '/admin/payments/:ref/adjust', ({ params, body }) => {
    const p = find(payments(), params.ref);
    if (!p) fail(404, 'No payment has that reference.');
    const amount = Number(body?.amount);
    if (!(amount >= 0)) fail(422, 'Write the corrected amount.', { amount: ['A number of pesos.'] });
    Object.assign(p, { amount, provisional: false });
    persist('dokyu_payments');
    return one(paymentRow(p));
});

/* ====================================================================
   Papeles: the residents' stored documents
   ==================================================================== */

const WALLET_IDS = [
    { name: 'PhilSys National ID', kind: 'philsys', issuer: 'Philippine Statistics Authority', number: (r) => `${pad(int(r, 1000, 9999), 4)}-${pad(int(r, 1000, 9999), 4)}-${pad(int(r, 1000, 9999), 4)}-${pad(int(r, 1000, 9999), 4)}`, years: null },
    { name: 'PhilHealth ID', kind: 'philhealth', issuer: 'PhilHealth', number: (r) => `${pad(int(r, 10, 19), 2)}-${pad(int(r, 0, 999999999), 9)}-${int(r, 0, 9)}`, years: null },
    { name: 'UMID', kind: 'umid', issuer: 'Social Security System', number: (r) => `CRN-0111-${pad(int(r, 0, 9999999), 7)}-${int(r, 0, 9)}`, years: null },
    { name: "Driver's License", kind: 'drivers_license', issuer: 'Land Transportation Office', number: (r) => `E0${int(r, 1, 9)}-${pad(int(r, 10, 99), 2)}-${pad(int(r, 0, 999999), 6)}`, years: 5 },
    { name: 'Postal ID', kind: 'postal', issuer: 'PHLPost', number: (r) => `PRN ${pad(int(r, 100000, 999999), 6)}${pad(int(r, 100000, 999999), 6)}`, years: 3 },
    { name: "Voter's ID", kind: 'voters', issuer: 'COMELEC', number: (r) => `5620-${pad(int(r, 0, 9999), 4)}A-${pad(int(r, 0, 99999), 5)}`, years: null },
];

const PAPERS = [
    { type: 'Birth Certificate', category: 'Civil Registry', issuer: 'Philippine Statistics Authority', pdf: 'certificate-of-live-birth.pdf' },
    { type: 'Marriage Certificate', category: 'Civil Registry', issuer: 'Philippine Statistics Authority', pdf: 'certificate-of-marriage.pdf' },
    { type: 'Barangay Clearance', category: 'Barangay Records', issuer: 'Barangay Hall', pdf: 'barangay-certification.pdf' },
    { type: 'Certificate of Indigency', category: 'Barangay Records', issuer: 'Barangay Hall', pdf: 'barangay-certification.pdf' },
    { type: 'Business Permit', category: 'Business', issuer: 'Business Permits & Licensing Office', pdf: 'business-permit-form.pdf' },
    { type: 'PWD Registration Form', category: 'Social Welfare', issuer: 'MSWDO Pilar', pdf: 'pwd-id-prpwd.pdf' },
    { type: 'Solo Parent Application', category: 'Social Welfare', issuer: 'MSWDO Pilar', pdf: 'solo-parent-application.pdf' },
];

function seedPapeles() {
    const r = rng(8807);
    const owners = [];
    CITIZENS.forEach((c) => owners.push(applicantFromCitizen(c)));
    requests().forEach((x) => {
        if (owners.length < 26 && !owners.some((o) => o.ref === x.applicant.ref)) owners.push(x.applicant);
    });
    const out = [];
    owners.forEach((o) => {
        const add = (doc) => {
            const status = doc.status || (r() < 0.6 ? 'Approved' : r() < 0.75 ? 'Submitted' : 'Rejected');
            const uploadedAt = daysAgo(int(r, 2, 240), r);
            out.push({
                id: out.length + 1,
                citizen_id: o.account_no,
                citizen_name: o.name,
                citizen_barangay: o.barangay,
                citizen_sex: o.sex,
                citizen_birthdate: o.birthdate,
                citizen_address: `${o.purok}, Brgy. ${o.barangay}, Pilar, Sorsogon`,
                status,
                uploaded: uploadedAt,
                verified_at: status === 'Approved' ? later(uploadedAt, int(r, 4, 72)) : null,
                review_remarks: status === 'Rejected' ? pick(r, ['The photo is blurred; the ID number cannot be read. Upload a clearer photo of the front.', 'The name on the document does not match the name on your account.', 'Only the first page was uploaded. Upload every page.']) : null,
                has_back: false,
                archived: false,
                ...doc,
            });
        };
        if (o.id_image) {
            const w = pick(r, WALLET_IDS);
            const ext = o.id_image.split('.').pop().toLowerCase();
            add({
                name: w.name, type: 'government_id', category: 'Government ID', id_kind: w.kind, issuer: w.issuer, file_type: ext, has_file: true,
                file_url: o.id_image, id_number: w.number(r), expires_on: w.years ? manilaDay(int(r, -60, w.years * 330)) : null,
                checked_by_didit_at: r() < 0.5 ? daysAgo(int(r, 1, 90), r) : null,
            });
        }
        const papers = shuffle(r, PAPERS).slice(0, int(r, 1, 2));
        papers.forEach((p) => add({ name: p.type, type: p.type, category: p.category, id_kind: null, issuer: p.issuer, file_type: 'pdf', has_file: true, file_url: `/documents/reference-forms/${p.pdf}`, id_number: null, expires_on: null, checked_by_didit_at: null }));
    });
    return out;
}

const papeles = () => collection('dokyu_papeles', seedPapeles);

function papelesRow(d) {
    return {
        id: d.id, name: d.name, type: d.type, category: d.category, file_type: d.file_type, status: d.status, uploaded: d.uploaded,
        citizen_id: d.citizen_id, citizen_name: d.citizen_name, citizen_barangay: d.citizen_barangay, has_file: !!d.has_file,
        id_kind: d.id_kind, issuer: d.issuer, expires_on: d.expires_on, has_back: !!d.has_back, review_remarks: d.review_remarks,
        verified_at: d.verified_at, checked_by_didit_at: d.checked_by_didit_at,
    };
}

function papelesDoc(id) {
    const d = find(papeles(), id);
    if (!d || d.archived) fail(404, 'No such document in the repository.');
    return d;
}

const mimeOf = (d) => (d.file_type === 'pdf' ? 'application/pdf' : d.file_type === 'jpg' || d.file_type === 'jpeg' ? 'image/jpeg' : 'image/' + d.file_type);

on('get', '/admin/papeles', ({ query }) => page(papeles().filter((d) => !d.archived).map(papelesRow).sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded))), query));

on('post', '/admin/papeles/:id/verify', ({ params }) => {
    const d = papelesDoc(params.id);
    Object.assign(d, { status: 'Approved', verified_at: nowIso(), review_remarks: null });
    persist('dokyu_papeles');
    return one(papelesRow(d));
});

on('post', '/admin/papeles/:id/return', ({ params, body }) => {
    const d = papelesDoc(params.id);
    const reason = String(body?.reason || '').trim();
    if (reason.length < 5) fail(422, 'Say why it is returned, in at least 5 characters.', { reason: ['At least 5 characters.'] });
    Object.assign(d, { status: 'Rejected', review_remarks: reason, verified_at: null });
    persist('dokyu_papeles');
    return one(papelesRow(d));
});

on('post', '/admin/papeles/:id/archive', ({ params, body }) => {
    const d = papelesDoc(params.id);
    if (String(body?.reason || '').trim().length < 5) fail(422, 'Say why it is archived.', { reason: ['At least 5 characters.'] });
    d.archived = true;
    persist('dokyu_papeles');
    return one({ id: d.id, archived: true });
});

on('get', '/admin/papeles/:id/view', ({ params }) => {
    const d = papelesDoc(params.id);
    return one({
        url: d.file_url,
        mime: mimeOf(d),
        name: `${slug(d.name)}.${d.file_type}`,
        expires_in_seconds: 300,
        id_details: d.category === 'Government ID'
            ? { restricted: false, id_number: d.id_number, holder_name: String(d.citizen_name || '').toUpperCase(), birthdate: d.citizen_birthdate, sex: d.citizen_sex, address: d.citizen_address, expires_on: d.expires_on, issuer: d.issuer }
            : null,
    });
});

on('get', '/admin/papeles/:id/download', ({ params }) => {
    const d = papelesDoc(params.id);
    return one({ url: d.file_url, mime: mimeOf(d), name: `${slug(d.name)}.${d.file_type}`, expires_in_seconds: 300 });
});

/* ====================================================================
   Appointments and their schedules
   ==================================================================== */

const APPT_STATUSES = ['Booked', 'Confirmed', 'Completed', 'Cancelled', 'No Show'];
const APPT_ACTIVE = ['Booked', 'Confirmed'];

const SCHEDULE_SEED = [
    { office: 'Office of the Municipal Civil Registrar', barangay: null, service_key: null, label: 'Civil registry window', weekdays: [1, 2, 3, 4, 5], start_time: '08:00', end_time: '12:00', slot_minutes: 30, capacity: 3, book_days_ahead: 30, location: 'Ground floor, Pilar Municipal Hall', notes: 'Bring the registry number of the record if you have it.', active: true },
    { office: "Municipal Treasurer's Office", barangay: null, service_key: 'dokyu_cedula', label: 'Cedula and tax payments', weekdays: [1, 2, 3, 4, 5], start_time: '08:00', end_time: '16:00', slot_minutes: 20, capacity: 4, book_days_ahead: 30, location: 'Window 2, Treasury, Pilar Municipal Hall', notes: "Bring last year's cedula and proof of income.", active: true },
    { office: 'Office of Senior Citizens Affairs', barangay: null, service_key: 'osca_senior_citizen', label: 'Senior Citizen ID photo capture', weekdays: [2, 4], start_time: '09:00', end_time: '12:00', slot_minutes: 30, capacity: 2, book_days_ahead: 45, location: 'OSCA office, Pilar Municipal Hall', notes: 'Bring a birth certificate or any ID showing the date of birth.', active: true },
    { office: 'Municipal Social Welfare & Development Office', barangay: null, service_key: 'msw_pwd_id', label: 'PWD ID assessment', weekdays: [1, 3, 5], start_time: '13:00', end_time: '16:00', slot_minutes: 30, capacity: 2, book_days_ahead: 30, location: 'MSWDO, 2nd floor, Pilar Municipal Hall', notes: 'Bring the medical certificate or clinical abstract.', active: true },
    { office: 'Business Permits & Licensing Office', barangay: null, service_key: 'dokyu_business_renewal', label: 'Business permit assessment', weekdays: [1, 2, 3, 4, 5], start_time: '08:00', end_time: '15:00', slot_minutes: 30, capacity: 3, book_days_ahead: 20, location: 'BPLO, Pilar Municipal Hall', notes: "Bring last year's permit and the sworn declaration of gross receipts.", active: true },
    { office: BARANGAY_OFFICE, barangay: 'Calongay', service_key: 'brgy_clearance', label: 'Barangay clearance signing', weekdays: [1, 3, 5], start_time: '08:00', end_time: '11:00', slot_minutes: 15, capacity: 2, book_days_ahead: 14, location: 'Barangay Hall, Calongay', notes: 'The Punong Barangay signs from 8 to 11 in the morning.', active: true },
    { office: BARANGAY_OFFICE, barangay: 'Dao', service_key: null, label: 'Barangay hall consultations', weekdays: [2, 4], start_time: '13:00', end_time: '16:00', slot_minutes: 30, capacity: 1, book_days_ahead: 14, location: 'Barangay Hall, Dao', notes: null, active: false },
];

const PURPOSES = {
    null: ['Claim a certified copy of a birth certificate', 'Correction of a clerical error (RA 9048)', 'Late registration of birth', 'Claim a certified copy of a marriage certificate'],
    dokyu_cedula: ['Pay for the community tax certificate', 'Real property tax payment'],
    osca_senior_citizen: ['Photo and biometrics for the Senior Citizen ID'],
    msw_pwd_id: ['Assessment for a PWD ID', 'Renewal of an expired PWD ID'],
    dokyu_business_renewal: ['Assessment of the business permit renewal', 'Submit the gross receipts declaration'],
    brgy_clearance: ['Sign and claim a barangay clearance'],
};

const weekdayOf = (ymd) => {
    const d = new Date(ymd + 'T00:00:00Z').getUTCDay();
    return d === 0 ? 7 : d;
};
const toMinutes = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + (m || 0); };
const toHm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

const schedules = () => collection('dokyu_schedules', () => SCHEDULE_SEED.map((s, i) => ({
    id: i + 1,
    ...s,
    weekdays: s.weekdays.slice(),
    closures: i === 4 ? [{ id: 1, date: nextWeekday(9, s.weekdays), reason: 'Business One-Stop Shop at the Pilar Municipal Hall lobby' }] : [],
})));

function nextWeekday(offset, days) {
    for (let k = offset; k < offset + 14; k += 1) {
        const ymd = manilaDay(k);
        if (days.includes(weekdayOf(ymd))) return ymd;
    }
    return manilaDay(offset);
}

function seedAppointments() {
    const r = rng(2609);
    const list = schedules();
    const today = manilaDay(0);
    const people = [...CITIZENS.map(applicantFromCitizen), ...Array.from({ length: 30 }, (_, i) => applicantFromPerson(person(r), `PLR-RES-2025-${1300 + i}`))];
    const out = [];
    let seq = 180;
    const officer = (s) => officerFor(s.office, s.barangay).name;
    for (let off = -12; off <= 14; off += 1) {
        const date = manilaDay(off);
        list.filter((s) => s.active && s.weekdays.includes(weekdayOf(date)) && !s.closures.some((c) => c.date === date)).forEach((s) => {
            const n = off === 0 ? int(r, 1, 3) : (r() < 0.32 ? int(r, 1, 2) : 0);
            const slots = Math.max(1, Math.floor((toMinutes(s.end_time) - toMinutes(s.start_time)) / s.slot_minutes));
            for (let k = 0; k < n; k += 1) {
                const start = toMinutes(s.start_time) + int(r, 0, slots - 1) * s.slot_minutes;
                const p = pick(r, people);
                let status;
                const x = r();
                if (off < 0) status = x < 0.72 ? 'Completed' : x < 0.86 ? 'No Show' : 'Cancelled';
                else if (off === 0) status = x < 0.35 ? 'Confirmed' : x < 0.65 ? 'Booked' : 'Completed';
                else status = x < 0.55 ? 'Booked' : x < 0.9 ? 'Confirmed' : 'Cancelled';
                const cancelled = status === 'Cancelled';
                const byResident = cancelled && r() < 0.5;
                const req = s.service_key ? requests().find((q) => q.service_key === s.service_key && !CLOSED.includes(q.status)) : null;
                seq += int(r, 1, 3);
                out.push({
                    id: out.length + 1,
                    ref: `APT-${date.slice(0, 4)}-${pad(seq, 4)}`,
                    schedule_id: s.id,
                    status,
                    date,
                    start_time: toHm(start),
                    end_time: toHm(start + s.slot_minutes),
                    office: s.office,
                    service_key: s.service_key,
                    request_ref: req && r() < 0.35 ? req.ref : null,
                    purpose: pick(r, PURPOSES[s.service_key] || PURPOSES.null),
                    citizen: { account_no: p.account_no, name: p.name, barangay: p.barangay },
                    staff_note: status === 'Completed' && r() < 0.3 ? 'Documents complete; released at the window.' : null,
                    handled_by: ['Completed', 'No Show'].includes(status) || (status === 'Confirmed' && r() < 0.5) ? officer(s) : null,
                    cancel_reason: cancelled ? (byResident ? 'Hindi po makakarating, may sakit ang anak ko.' : 'The office is closed for the barangay assembly that day.') : null,
                    cancelled_by: cancelled ? (byResident ? 'citizen' : 'office') : null,
                    booked_at: daysAgo(Math.max(1, int(r, 1, 10) - Math.min(0, off)), r),
                });
            }
        });
    }
    if (!out.some((a) => a.date === today) && list[0]) {
        out.push({ id: out.length + 1, ref: `APT-${today.slice(0, 4)}-${pad(seq + 1, 4)}`, schedule_id: list[0].id, status: 'Booked', date: today, start_time: '10:00', end_time: '10:30', office: list[0].office, service_key: null, request_ref: null, purpose: PURPOSES.null[0], citizen: { account_no: people[0].account_no, name: people[0].name, barangay: people[0].barangay }, staff_note: null, handled_by: null, cancel_reason: null, cancelled_by: null, booked_at: daysAgo(3, r) });
    }
    return out;
}

const appointments = () => collection('dokyu_appointments', seedAppointments);

function placeOf(s) {
    if (!s) return null;
    if (s.office === BARANGAY_OFFICE) return `Brgy. ${s.barangay} Barangay Hall`;
    return svcByOffice(s.office)?.office_short || s.office;
}
const svcByOffice = (office) => services().find((x) => x.office === office && x.office_short && !/\//.test(x.office_short)) || null;

function appointmentRow(a) {
    const s = schedules().find((x) => x.id === a.schedule_id);
    const startsAt = new Date(`${a.date}T${a.start_time}:00+08:00`).getTime();
    return {
        ...a,
        place: placeOf(s),
        schedule: s ? s.label : null,
        location: s ? s.location : null,
        service: a.service_key ? svcByKey(a.service_key)?.name || null : null,
        can_cancel: APPT_ACTIVE.includes(a.status) && startsAt > Date.now(),
    };
}

on('get', '/admin/appointments', ({ query }) => {
    const q = { ...query };
    let rows = appointments().slice();
    if (q.date) rows = rows.filter((a) => a.date === String(q.date).slice(0, 10));
    if (q.from) rows = rows.filter((a) => a.date >= String(q.from).slice(0, 10));
    if (q.to) rows = rows.filter((a) => a.date <= String(q.to).slice(0, 10));
    if (q.status) {
        const wanted = String(q.status).split(',').map((x) => x.trim());
        rows = rows.filter((a) => wanted.includes(a.status));
    }
    if (q.schedule_id) rows = rows.filter((a) => String(a.schedule_id) === String(q.schedule_id));
    ['date', 'from', 'to', 'status', 'schedule_id'].forEach((k) => delete q[k]);
    rows.sort((a, b) => `${a.date} ${a.start_time}`.localeCompare(`${b.date} ${b.start_time}`) || a.id - b.id);
    const res = page(rows.map(appointmentRow), q);
    const today = manilaDay(0);
    const counts = {};
    appointments().filter((a) => a.date === today).forEach((a) => { counts[a.status] = (counts[a.status] || 0) + 1; });
    res.meta.today = { date: today, counts };
    res.meta.statuses = APPT_STATUSES;
    return res;
});

on('post', '/admin/appointments/:ref/:action', ({ params, body }) => {
    const a = find(appointments(), params.ref);
    if (!a) fail(404, 'No appointment has that reference.');
    const action = params.action;
    const note = String(body?.note || '').trim();
    const startsAt = new Date(`${a.date}T${a.start_time}:00+08:00`).getTime();
    const s = schedules().find((x) => x.id === a.schedule_id);
    if (!APPT_ACTIVE.includes(a.status)) failCode(409, 'INVALID_APPOINTMENT_ACTION', 'This appointment was already changed.');
    if (action === 'confirm') {
        if (a.status !== 'Booked') failCode(409, 'INVALID_APPOINTMENT_ACTION', 'Only a booked appointment is confirmed.');
        Object.assign(a, { status: 'Confirmed', handled_by: me().name, staff_note: note || a.staff_note });
    } else if (action === 'complete' || action === 'no-show') {
        if (Date.now() < startsAt - HOUR) failCode(422, 'NOT_YET', 'Too early: mark it from an hour before its time.');
        Object.assign(a, { status: action === 'complete' ? 'Completed' : 'No Show', handled_by: me().name, staff_note: note || a.staff_note });
    } else if (action === 'cancel') {
        if (note.length < 5) failCode(422, 'REASON_REQUIRED', 'Say why the appointment is cancelled, in at least 5 characters.');
        Object.assign(a, { status: 'Cancelled', cancel_reason: note, cancelled_by: 'office', handled_by: me().name });
    } else {
        fail(404, 'Not found.');
    }
    if (!s) a.handled_by = a.handled_by || me().name;
    persist('dokyu_appointments');
    return one(appointmentRow(a));
});

function scheduleRow(s) {
    const today = manilaDay(0);
    const slots = Math.max(0, Math.floor((toMinutes(s.end_time) - toMinutes(s.start_time)) / Math.max(1, Number(s.slot_minutes) || 30)));
    return {
        id: s.id,
        office: s.office,
        office_short: s.office === BARANGAY_OFFICE ? null : (svcByOffice(s.office)?.office_short || null),
        barangay: s.barangay,
        place: placeOf(s),
        service_key: s.service_key,
        service: s.service_key ? svcByKey(s.service_key)?.name || null : null,
        label: s.label,
        weekdays: s.weekdays,
        start_time: s.start_time,
        end_time: s.end_time,
        slot_minutes: s.slot_minutes,
        capacity: s.capacity,
        book_days_ahead: s.book_days_ahead,
        location: s.location,
        notes: s.notes,
        active: !!s.active,
        slots_per_day: slots,
        closures: (s.closures || []).filter((c) => c.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
        upcoming: appointments().filter((a) => a.schedule_id === s.id && a.date >= today && APPT_ACTIVE.includes(a.status)).length,
    };
}

function scheduleBody(body, s = {}) {
    const b = body || {};
    const out = {
        office: b.office ?? s.office,
        barangay: (b.office ?? s.office) === BARANGAY_OFFICE ? (b.barangay ?? s.barangay ?? null) : null,
        service_key: b.service_key || null,
        label: String(b.label ?? s.label ?? '').trim(),
        weekdays: (b.weekdays ?? s.weekdays ?? []).map(Number).filter((d) => d >= 1 && d <= 7),
        start_time: String(b.start_time ?? s.start_time ?? '').slice(0, 5),
        end_time: String(b.end_time ?? s.end_time ?? '').slice(0, 5),
        slot_minutes: Number(b.slot_minutes ?? s.slot_minutes),
        capacity: Number(b.capacity ?? s.capacity),
        book_days_ahead: Number(b.book_days_ahead ?? s.book_days_ahead),
        location: b.location ?? s.location ?? null,
        notes: b.notes ?? s.notes ?? null,
        active: b.active === undefined ? (s.active ?? true) : !!b.active,
    };
    const e = {};
    if (!out.office) e.office = ['Choose the office.'];
    if (out.office === BARANGAY_OFFICE && !out.barangay) e.barangay = ['Choose the barangay.'];
    if (out.label.length < 3) e.label = ['Give it a name of at least 3 characters.'];
    if (!out.weekdays.length) e.weekdays = ['Choose at least one day.'];
    if (!out.start_time || !out.end_time || out.end_time <= out.start_time) e.end_time = ['The closing time must be after the opening time.'];
    if (Object.keys(e).length) fail(422, Object.values(e)[0][0], e);
    return out;
}

on('get', '/admin/appointment-schedules', () => {
    const offices = [...new Set([...officeList().map((o) => o.name), BARANGAY_OFFICE])];
    return {
        data: schedules().map(scheduleRow),
        meta: {
            choices: {
                offices,
                barangays: BARANGAYS,
                services: services().filter((s) => s.active).map((s) => ({ key: s.key, name: s.name, office: s.office })),
            },
        },
    };
});

on('post', '/admin/appointment-schedules', ({ body }) => {
    const list = schedules();
    const s = { id: nextId(list), ...scheduleBody(body), closures: [] };
    list.push(s);
    persist('dokyu_schedules');
    return one(scheduleRow(s));
});

on('put', '/admin/appointment-schedules/:id', ({ params, body }) => {
    const s = find(schedules(), params.id);
    if (!s) fail(404, 'No such schedule.');
    Object.assign(s, scheduleBody(body, s));
    persist('dokyu_schedules');
    return one(scheduleRow(s));
});

on('delete', '/admin/appointment-schedules/:id', ({ params }) => {
    const s = find(schedules(), params.id);
    if (!s) fail(404, 'No such schedule.');
    s.active = false;
    persist('dokyu_schedules');
    return one(scheduleRow(s));
});

on('post', '/admin/appointment-schedules/:id/closures', ({ params, body }) => {
    const s = find(schedules(), params.id);
    if (!s) fail(404, 'No such schedule.');
    const date = String(body?.date || '').slice(0, 10);
    const reason = String(body?.reason || '').trim();
    if (!date || reason.length < 3) fail(422, 'Choose the day and say why it is closed.', { reason: ['At least 3 characters.'] });
    s.closures = s.closures || [];
    s.closures.push({ id: s.closures.reduce((m, c) => Math.max(m, c.id), 0) + 1, date, reason });
    let cancelled = 0;
    appointments().forEach((a) => {
        if (a.schedule_id === s.id && a.date === date && APPT_ACTIVE.includes(a.status)) {
            Object.assign(a, { status: 'Cancelled', cancel_reason: `The office is closed that day: ${reason}`, cancelled_by: 'office' });
            cancelled += 1;
        }
    });
    persist('dokyu_schedules');
    persist('dokyu_appointments');
    return one({ ...scheduleRow(s), bookings_cancelled: cancelled });
});

on('delete', '/admin/appointment-schedules/:id/closures/:closureId', ({ params }) => {
    const s = find(schedules(), params.id);
    if (!s) fail(404, 'No such schedule.');
    s.closures = (s.closures || []).filter((c) => String(c.id) !== String(params.closureId));
    persist('dokyu_schedules');
    return one(scheduleRow(s));
});

/* ====================================================================
   Document templates (wording, note, validity; versioned)
   ==================================================================== */

function seedTemplates() {
    const r = rng(9203);
    const seen = new Map();
    Object.entries(LOOKUP).forEach(([name, v]) => {
        if (v && v.docKey && !seen.has(v.docKey)) seen.set(v.docKey, { name, v });
    });
    const firstAt = daysAgo(430, r);
    const rows = [...seen].map(([docKey, { name, v }]) => ({
        doc_key: docKey,
        preview_type: v.previewType === 'barangay' ? 'barangay' : 'municipal',
        versions: [{ version: 1, cert_title: v.certTitle || name.toUpperCase(), cert_subtitle: v.certSubtitle || null, note: null, validity_months: v.validityMonths ?? null, published_by: 'seed', published_at: firstAt }],
    }));
    const edit = (key, changes, days, by) => {
        const t = rows.find((x) => x.doc_key === key);
        if (!t) return;
        const prev = t.versions[t.versions.length - 1];
        t.versions.push({ ...prev, ...changes, version: prev.version + 1, published_by: by, published_at: daysAgo(days, r) });
    };
    edit('brgy_clearance', { note: "Not valid without the barangay's dry seal.", validity_months: 6 }, 120, 'Juan Dela Cruz');
    edit('brgy_indigency', { note: 'Issued free of charge for medical, burial and educational assistance.' }, 75, 'Juan Dela Cruz');
    edit('dokyu_residency', { cert_subtitle: 'Office of the Municipal Civil Registrar', note: 'Valid for transactions within the Province of Sorsogon.' }, 40, 'Marivic Ong');
    return rows;
}

const templatesStore = () => collection('dokyu_templates', seedTemplates);
const tplCurrent = (t) => t.versions[t.versions.length - 1];

function templateRow(t) {
    const c = tplCurrent(t);
    return { doc_key: t.doc_key, service: svcByKey(t.doc_key)?.name || null, preview_type: t.preview_type, cert_title: c.cert_title, cert_subtitle: c.cert_subtitle, note: c.note, validity_months: c.validity_months, version: c.version, versions: t.versions.length };
}

function templateDetail(t) {
    return { ...templateRow(t), versions: t.versions.slice().reverse().map((v) => ({ version: v.version, cert_title: v.cert_title, cert_subtitle: v.cert_subtitle, note: v.note, validity_months: v.validity_months, published_by: v.published_by, published_at: v.published_at })) };
}

on('get', '/document-templates', () => ({ data: templatesStore().map((t) => { const c = tplCurrent(t); return { doc_key: t.doc_key, cert_title: c.cert_title, cert_subtitle: c.cert_subtitle, note: c.note, validity_months: c.validity_months, version: c.version }; }) }));

on('get', '/admin/settings/templates', () => ({ data: templatesStore().map(templateRow) }));

on('get', '/admin/settings/templates/:docKey', ({ params }) => {
    const t = templatesStore().find((x) => x.doc_key === params.docKey);
    if (!t) fail(404, 'No template for that document.');
    return one(templateDetail(t));
});

on('put', '/admin/settings/templates/:docKey', ({ params, body }) => {
    const t = templatesStore().find((x) => x.doc_key === params.docKey);
    if (!t) fail(404, 'No template for that document.');
    const title = String(body?.cert_title || '').trim();
    if (title.length < 3 || title.length > 160) fail(422, 'The title needs 3 to 160 characters.', { cert_title: ['3 to 160 characters.'] });
    const months = body?.validity_months === null || body?.validity_months === undefined || body?.validity_months === '' ? null : Number(body.validity_months);
    if (months !== null && !(Number.isInteger(months) && months >= 1 && months <= 60)) fail(422, 'A whole number of months from 1 to 60.', { validity_months: ['From 1 to 60.'] });
    const prev = tplCurrent(t);
    t.versions.push({ version: prev.version + 1, cert_title: title, cert_subtitle: body?.cert_subtitle ? String(body.cert_subtitle).trim() : null, note: body?.note ? String(body.note).trim() : null, validity_months: months, published_by: me().name, published_at: nowIso() });
    persist('dokyu_templates');
    return one(templateDetail(t));
});

/* ====================================================================
   The catalogue's endpoints
   ==================================================================== */

on('get', '/services', ({ query }) => {
    let list = services().filter((s) => s.active);
    if (query.type) list = list.filter((s) => s.type === query.type);
    if (query.office) list = list.filter((s) => s.office === query.office);
    list.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
    return { data: list.map(serializeService) };
});

on('get', '/services/:key', ({ params }) => {
    const s = svcByKey(params.key);
    if (!s) fail(404, 'No service has that key.');
    return one(serializeService(s));
});

on('get', '/admin/settings/catalog', () => {
    const a = me();
    const own = ['department_head', 'department_staff'].includes(a.roleKey) ? a.dept : null;
    const rows = services()
        .filter((s) => !own || s.office === own)
        .sort((x, y) => x.type.localeCompare(y.type) || String(x.office).localeCompare(String(y.office)) || x.name.localeCompare(y.name))
        .map(catalogRow);
    return { data: rows, meta: { offices: own ? officeList().filter((o) => o.name === own) : officeList(), own_office: own } };
});

on('get', '/admin/settings/catalog/:key', ({ params }) => {
    const s = svcByKey(params.key);
    if (!s) fail(404, 'No service has that key.');
    return one(catalogDetail(s));
});

on('put', '/admin/settings/catalog/:key/details', ({ params, body }) => {
    const s = svcByKey(params.key);
    if (!s) fail(404, 'No service has that key.');
    const b = body || {};
    const change = {};
    if (b.name !== undefined) {
        const name = String(b.name).trim();
        if (name.length < 3 || name.length > 160) fail(422, 'The name needs 3 to 160 characters.', { name: ['3 to 160 characters.'] });
        change.name = name;
    }
    if (b.office !== undefined) {
        const known = b.office === BARANGAY_OFFICE || officeList().some((o) => o.name === b.office);
        if (!known) failCode(422, 'UNKNOWN_OFFICE', 'Choose one of the offices in the Departments list.');
        if ((s.office === BARANGAY_OFFICE) !== (b.office === BARANGAY_OFFICE)) failCode(422, 'LEVEL_FIXED', 'A barangay service cannot move to a municipal office, or the reverse.');
        change.office = b.office;
    }
    if (b.category !== undefined) change.category = b.category ? String(b.category).trim().slice(0, 80) : null;
    if (b.active !== undefined) change.active = !!b.active;
    const e = catalogEdits();
    const made = e.created.find((x) => x.key === s.key);
    if (made) Object.assign(made, change);
    else e.overrides[s.key] = { ...(e.overrides[s.key] || {}), ...change };
    persist('dokyu_catalog_edits');
    return one(catalogDetail(svcByKey(s.key)));
});

on('post', '/admin/settings/catalog/:key', ({ params, body }) => {
    const s = svcByKey(params.key);
    if (!s) fail(404, 'No service has that key.');
    const b = body || {};
    const fee = String(b.fee || '').trim();
    if (!fee) fail(422, 'Write the fee, or Free.', { fee: ['Required.'] });
    const workflow = (Array.isArray(b.workflow) ? b.workflow : []).filter((st) => st && String(st.name || '').trim()).map((st) => ({ name: String(st.name).trim(), kind: st.kind || 'office', responsible: st.responsible || null, days: st.days ?? null }));
    const prev = current(s);
    const version = {
        version: (prev.version || 0) + 1,
        fee,
        days: String(b.days || '').trim() || null,
        requirements: Array.isArray(b.requirements) ? b.requirements : prev.requirements,
        process: workflow.length ? workflow.map((st) => st.name) : prev.process,
        workflow: workflow.length ? workflow : prev.workflow,
        fields: Array.isArray(b.fields) ? b.fields : prev.fields,
        published_by: me().name,
        published_at: nowIso(),
    };
    const e = catalogEdits();
    const made = e.created.find((x) => x.key === s.key);
    if (made) made.versions.push(version);
    else (e.versions[s.key] = e.versions[s.key] || []).push(version);
    persist('dokyu_catalog_edits');
    return one({ key: s.key, version: version.version });
});

on('post', '/admin/settings/catalog', ({ body }) => {
    const b = body || {};
    const type = b.type === 'tulong' ? 'tulong' : 'dokyu';
    const name = String(b.name || '').trim();
    if (name.length < 3) fail(422, 'The name needs at least 3 characters.', { name: ['At least 3 characters.'] });
    if (!b.office) fail(422, 'Choose the office that handles it.', { office: ['Required.'] });
    const like = svcByKey(b.permissions_like);
    if (!like) fail(422, 'Choose whose officers will handle it.', { permissions_like: ['Required.'] });
    let key = `${type === 'dokyu' ? (b.office === BARANGAY_OFFICE ? 'brgy' : 'dokyu') : 'tulong'}_${slug(name)}`.slice(0, 60);
    while (svcByKey(key)) key += '_2';
    const process = ['Submit Request', 'Office Review', 'Approval', 'Release'];
    const e = catalogEdits();
    e.created.push({
        key, type, name, category: b.category ? String(b.category).trim() : null, office: b.office,
        office_short: like.office === b.office ? like.office_short : null, level: b.office === BARANGAY_OFFICE ? 'Barangay' : 'Municipal',
        form_no: null, active: false, policy_blocked: false, policy_gap_note: null, processing_kind: like.processing_kind, staff_only: false, sensitive: false,
        certificate: null, session_couple: false, submodule_key: like.submodule_key,
        versions: [{ version: 1, fee: String(b.fee || 'Free').trim() || 'Free', days: b.days ? String(b.days).trim() : null, requirements: [], process, workflow: workflowFrom(process, b.office, null), fields: [], published_by: me().name, published_at: nowIso() }],
    });
    persist('dokyu_catalog_edits');
    return one({ key, name, type, active: false });
});

/* ====================================================================
   Staff access (Dokyu > Staff access)
   ==================================================================== */

function staffOffices() {
    return [...new Set(services().filter((s) => s.office !== BARANGAY_OFFICE).map((s) => s.office))].sort();
}

function staffAccessFor(office, isSuper) {
    const rows = staffAccessStore()[office] || {};
    const hasTulong = services().some((s) => s.type === 'tulong' && s.office === office);
    return {
        office,
        short: svcByOffice(office)?.office_short || office,
        steps: STAFF_STEPS.map(([step, , label, description]) => ({
            step,
            label,
            description,
            enabled: !!rows[step]?.enabled,
            available: step === 'assess' ? hasTulong : true,
            updated_by: rows[step]?.updated_by || null,
            updated_at: rows[step]?.updated_at || null,
        })),
        head_only: ['Final approval', 'Reject', 'Hand a request to another officer'],
        staff: ACCOUNTS.filter((a) => a.roleKey === 'department_staff' && a.dept === office && (!a.status || a.status === 'Approved')).map((a) => a.name).sort(),
        offices: isSuper ? staffOffices() : null,
    };
}

function staffOffice(asked) {
    const a = me();
    if (a.roleKey === 'super_admin') {
        const list = staffOffices();
        const fallback = list.includes(a.dept) ? a.dept : (list.includes('Municipal Social Welfare & Development Office') ? 'Municipal Social Welfare & Development Office' : list[0]);
        const want = asked && list.includes(asked) ? asked : fallback;
        return { office: want, isSuper: true };
    }
    if (a.roleKey === 'department_head') {
        if (asked && asked !== a.dept) fail(403, 'A Department Head adjusts only their own office.');
        return { office: a.dept, isSuper: false };
    }
    return fail(403, 'Only a Department Head or the Super Administrator adjusts staff access.');
}

on('get', '/admin/staff-access', ({ query }) => {
    const { office, isSuper } = staffOffice(query.office);
    return one(staffAccessFor(office, isSuper));
});

on('put', '/admin/staff-access', ({ body }) => {
    const { office, isSuper } = staffOffice(body?.office || null);
    const step = STAFF_STEPS.find(([key]) => key === body?.step);
    if (!step) fail(422, 'No such step.', { step: ['Unknown step.'] });
    const view = staffAccessFor(office, isSuper);
    if (!view.steps.find((x) => x.step === step[0]).available) fail(422, 'The Head of this office does not hold that step on any of its services, so it cannot be handed to Staff.');
    const store = staffAccessStore();
    store[office] = store[office] || {};
    store[office][step[0]] = { enabled: !!body.enabled, updated_by: me().name, updated_at: nowIso() };
    persist('dokyu_staff_access');
    return one(staffAccessFor(office, isSuper));
});

/* ====================================================================
   An office's own past records, imported (Dokyu > Import records)
   ==================================================================== */

const imports = () => collection('dokyu_imports', () => {
    const r = rng(4417);
    const made = requests().filter((x) => x.imported_from === IMPORT_REF);
    return [{
        id: 7,
        ref: IMPORT_REF,
        filename: 'MCRO-certified-copies-logbook-2025.xlsx',
        format: 'xlsx',
        status: 'Completed',
        total_rows: made.length + 2,
        created: made.length,
        linked: made.filter((x) => x.resident_ref).length,
        skipped: 1,
        failed: 1,
        created_by: ACCOUNTS.find((a) => a.id === 'DH-002')?.name || 'Department Head',
        created_at: daysAgo(38, r),
        scope: null,
        undo_reason: null,
        undo_summary: null,
        undone_by: null,
    }];
});

function knownPeople() {
    const seen = new Map();
    CITIZENS.map(applicantFromCitizen).forEach((p) => seen.set(p.ref, p));
    requests().forEach((x) => { if (x.applicant?.ref && !seen.has(x.applicant.ref)) seen.set(x.applicant.ref, x.applicant); });
    return [...seen.values()];
}

const personOut = (p, reasons) => ({ ref: p.ref, name: p.name, age: p.age ?? ageOf(p.birthdate), barangay: p.barangay, reasons });

on('get', '/admin/dokyu/imports', ({ query }) => {
    const res = page(imports().slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))), { per_page: query.per_page, page: query.page });
    res.meta.services = services().filter((s) => s.type === 'dokyu').map((s) => ({ key: s.key, name: s.name, office: s.office }));
    return res;
});

on('post', '/admin/dokyu/imports/check', ({ body }) => {
    const people = knownPeople();
    const rows = (Array.isArray(body?.rows) ? body.rows : []).map((p) => {
        const errors = [];
        if (!p.first_name || !p.last_name) errors.push({ field: 'name', message: 'The first or last name is missing.' });
        const svc = svcByKey(p.service_key);
        if (!svc || svc.type !== 'dokyu') errors.push({ field: 'service_key', message: 'This is not one of the Dokyu document types.' });
        if (p.barangay && !BARANGAYS.includes(p.barangay)) errors.push({ field: 'barangay', message: `${p.barangay} is not a barangay of Pilar.` });
        if (errors.length) return { status: 'error', errors, candidates: [], resident: null, duplicate_of: null };
        const first = String(p.first_name).trim().toLowerCase();
        const last = String(p.last_name).trim().toLowerCase();
        const same = people.filter((x) => String(x.last_name || '').toLowerCase() === last && String(x.first_name || '').toLowerCase().startsWith(first.split(' ')[0]));
        const exact = same.filter((x) => !p.barangay || x.barangay === p.barangay);
        if (exact.length === 1) {
            const who = exact[0];
            const day = String(p.date_applied || p.date || '').slice(0, 10);
            const twin = requests().find((x) => x.resident_ref === who.ref && x.service_key === p.service_key && day && dayOf(x.submitted) === day);
            const resident = personOut(who, ['Same name', p.barangay ? 'Same barangay' : null, p.dob && p.dob === who.birthdate ? 'Same birth date' : null].filter(Boolean));
            return { status: twin ? 'duplicate' : 'linked', resident, candidates: [], duplicate_of: twin ? twin.ref : null };
        }
        const candidates = (same.length ? same : people.filter((x) => String(x.last_name || '').toLowerCase() === last && x.barangay === p.barangay)).slice(0, 4).map((x) => personOut(x, ['Same surname', x.barangay === p.barangay ? 'Same barangay' : 'Another barangay']));
        return { status: candidates.length ? 'possible' : 'none', resident: null, candidates, duplicate_of: null };
    });
    return one({ rows });
});

on('post', '/admin/dokyu/imports', ({ body }) => {
    const list = imports();
    const y = String(new Date().getFullYear());
    const n = list.filter((x) => x.ref.startsWith(`IMP-${y}-`)).reduce((m, x) => Math.max(m, Number(x.ref.slice(9)) || 0), 0) + 1;
    const imp = {
        id: nextId(list), ref: `IMP-${y}-${pad(n, 4)}`, filename: String(body?.filename || 'records.xlsx'), format: body?.format || 'xlsx', status: 'Running',
        total_rows: Number(body?.total_rows) || 0, created: 0, linked: 0, skipped: 0, failed: 0, created_by: me().name, created_at: nowIso(),
        scope: me().roleKey === 'barangay_secretary' ? me().scope : null, undo_reason: null, undo_summary: null, undone_by: null,
    };
    list.push(imp);
    persist('dokyu_imports');
    return one(imp);
});

const IMPORT_STATUSES = ['Submitted', 'Under Verification', 'Approved', 'Mark to Release', 'Released', 'Completed', 'Rejected', 'Cancelled'];

on('post', '/admin/dokyu/imports/:ref/rows', ({ params, body }) => {
    const imp = find(imports(), params.ref);
    if (!imp) fail(404, 'No such import.');
    if (imp.status === 'Undone') fail(422, 'This import was undone.');
    const rows = requests();
    const people = knownPeople();
    const results = (Array.isArray(body?.rows) ? body.rows : []).map((p) => {
        if (p.action === 'skip') { imp.skipped += 1; return { row: p.row, outcome: 'skipped', message: 'Left out by the officer' }; }
        const svc = svcByKey(p.service_key);
        if (!svc || !p.first_name || !p.last_name) { imp.failed += 1; return { row: p.row, outcome: 'failed', message: 'The name or the document type is missing.' }; }
        const chosen = p.resident && !['none', 'auto'].includes(p.resident) ? people.find((x) => x.ref === p.resident) : null;
        const auto = p.resident === 'auto' ? people.find((x) => String(x.last_name || '').toLowerCase() === String(p.last_name).toLowerCase() && String(x.first_name || '').toLowerCase() === String(p.first_name).toLowerCase()) : null;
        const who = chosen || auto;
        const barangay = BARANGAYS.includes(p.barangay) ? p.barangay : (who?.barangay || BARANGAYS[0]);
        const applicant = who || { ref: null, account_no: null, first_name: p.first_name, middle_name: p.middle_name || null, last_name: p.last_name, name: [p.first_name, p.middle_name ? String(p.middle_name).charAt(0) + '.' : null, p.last_name, p.suffix].filter(Boolean).join(' '), sex: p.sex || null, birthdate: p.dob || null, age: ageOf(p.dob), barangay, purok: p.sitio || null, mobile: p.contact || null, civil_status: null, photo: null, id_image: null };
        const filedDay = String(p.date_applied || p.date || manilaDay(0)).slice(0, 10);
        const filed = new Date(filedDay + 'T09:00:00+08:00');
        const submitted = Number.isNaN(filed.getTime()) ? nowIso() : filed.toISOString();
        const status = IMPORT_STATUSES.includes(p.status) ? p.status : 'Completed';
        const name = Object.entries(LOOKUP).find(([, v]) => v.docKey === svc.key)?.[0] || svc.name;
        const row = {
            id: nextId(rows), ref: nextRef(), service: name, service_key: svc.key, category: svc.category, office: svc.office, barangay, status, submitted,
            released: ['Released', 'Completed'].includes(status) ? (p.date ? new Date(String(p.date).slice(0, 10) + 'T15:00:00+08:00').toISOString() : submitted) : null,
            assigned: null, assigned_employee_id: null, imported_from: imp.ref, resident_ref: applicant.ref, applicant, version: current(svc).version,
            form_data: { purpose: p.purpose || null, ...(p.source_ref ? { source_ref: p.source_ref } : {}), ...(p.remarks ? { remarks: p.remarks } : {}), ...(p.released_to ? { released_to: p.released_to } : {}) },
            decision_remarks: null, requirements: [], remarks: [], history: [{ from: null, to: status, trigger: 'import:record', actor_name: me().name, at: nowIso(), remark: `Imported from ${imp.filename}` }],
            wf: {}, prepared: null, issued: [], proof: { captured: false, note: null, file: null },
            filed: { channel: 'record', filed_by_name: me().name, referred_by: null, consented_at: null }, due: dueFor(submitted, current(svc).days),
        };
        rows.push(row);
        imp.created += 1;
        if (who) imp.linked += 1;
        return { row: p.row, outcome: 'created', ref: row.ref, resident_ref: applicant.ref, message: who ? `Linked to ${who.name}` : null };
    });
    persist('dokyu_requests');
    persist('dokyu_imports');
    return one({ results });
});

on('post', '/admin/dokyu/imports/:ref/finish', ({ params }) => {
    const imp = find(imports(), params.ref);
    if (!imp) fail(404, 'No such import.');
    if (imp.status === 'Running') imp.status = 'Completed';
    persist('dokyu_imports');
    return one(imp);
});

on('post', '/admin/dokyu/imports/:ref/undo', ({ params, body }) => {
    const imp = find(imports(), params.ref);
    if (!imp) fail(404, 'No such import.');
    const reason = String(body?.reason || '').trim();
    if (reason.length < 5) fail(422, 'Say why the import is undone, in at least 5 characters.', { reason: ['At least 5 characters.'] });
    if (imp.status === 'Undone') fail(422, 'This import was already undone.');
    const rows = requests();
    let removed = 0;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i].imported_from === imp.ref) { rows.splice(i, 1); removed += 1; }
    }
    Object.assign(imp, { status: 'Undone', undo_reason: reason, undone_by: me().name, undo_summary: { removed } });
    persist('dokyu_requests');
    persist('dokyu_imports');
    return one(imp);
});

/* ---------- what the dashboards count (modules/dashboard.js) ---------- */

/** The filed requests, as the Dokyu queue lists them, for the dashboards' live counts. */
export function dashboardRequests() {
    return requests().filter((x) => x.status !== 'Draft').map((row) => {
        const pay = paymentFor(row.ref);
        const doc = [...(row.issued || [])].reverse().find((d) => !d.revoked) || null;
        return {
            ...summary(row),
            barangay_office: row.office === BARANGAY_OFFICE,
            channel: row.imported_from ? 'import' : (row.filed?.channel || 'online'),
            filed_by: row.filed?.filed_by_name || null,
            sex: row.applicant?.sex || null,
            birthdate: row.applicant?.birthdate || null,
            fee: pay?.amount || 0,
            fee_paid: pay?.status === 'Approved' ? pay.amount : 0,
            valid_until: doc?.valid_until || null,
        };
    });
}

/** The payments as the Payments page lists them (dashboard.js counts and sums them). */
export function dashboardPayments() {
    return payments().map((p) => ({ ref: p.ref, request_ref: p.request_ref, barangay: p.barangay, item: p.item, amount: Number(p.amount) || 0, method: p.method, status: p.status, date: p.date, receipt_no: p.receipt_no, receipt_issued_at: p.receipt_issued_at, cashier: p.cashier || null }));
}

const STEP_WORDS = {
    'Under Verification': 'Started checking a document request',
    'Under Review': 'Flagged a requirement for replacement',
    Approved: 'Approved a document request',
    'Mark to Release': 'Marked a document ready for release',
    Released: 'Released a document',
    Completed: 'Completed a document request',
    Rejected: 'Rejected a document request',
};

/** What staff did on the requests and payments, newest first (the Overview's activity). */
export function dashboardActivity() {
    const out = [];
    requests().forEach((row) => {
        if (row.imported_from) return;
        (row.history || []).forEach((h) => {
            if (!STEP_WORDS[h.to] || !h.actor_name || h.actor_name === row.applicant?.name) return;
            out.push({ action: 'request.status_changed', actor: h.actor_name, summary: STEP_WORDS[h.to], module: 'dokyu', target: row.ref, at: h.at, office: row.office, barangay: row.barangay });
        });
    });
    payments().forEach((p) => {
        if (p.status !== 'Approved' || !p.receipt_issued_at || !p.cashier) return;
        const online = ['GCash', 'PayMaya'].includes(p.method);
        out.push({ action: 'payment.verified', actor: p.cashier, summary: online ? `Verified a ${p.method === 'PayMaya' ? 'Maya' : 'GCash'} payment` : 'Issued an official receipt', module: 'payments', target: p.receipt_no, at: p.receipt_issued_at, office: "Municipal Treasurer's Office", barangay: p.barangay });
    });
    return out;
}

/** The queues the "Needs your action" list counts, from the same stores as their pages. */
export function dashboardQueues(barangay = null) {
    const today = manilaDay(0);
    const here = (b) => !barangay || b === barangay;
    return {
        payments_to_verify: payments().filter((p) => p.status === 'Pending Review' && here(p.barangay)).length,
        papeles_to_verify: papeles().filter((d) => !d.archived && d.status === 'Submitted' && here(d.citizen_barangay)).length,
        papeles_verified: papeles().filter((d) => !d.archived && d.status === 'Approved' && here(d.citizen_barangay)).length,
        appointments_today: appointments().filter((a) => a.date === today).map((a) => {
            const s = schedules().find((x) => x.id === a.schedule_id);
            return {
                ref: a.ref,
                resident: a.citizen?.name || null,
                time: `${a.start_time}:00`,
                schedule: s ? s.label : null,
                office: placeOf(s),
                status: a.status,
                barangay: a.citizen?.barangay || null,
            };
        }),
    };
}
