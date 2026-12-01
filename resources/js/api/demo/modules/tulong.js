// Tulong (citizen assistance) for the demo backend: the MSWDO's cases and
// their own eleven-status lifecycle (config/pilar_tulong_lifecycle.php), the
// requirements screened inside a case, case notes (services rendered), group
// sessions with their e-certificates, and three small neighbours the welfare
// pages also read: the DRRM livelihood list and its review queue, the ERPAT
// associations, and Occasions & Pop-ups.
//
// Everything is fictional and seeded deterministically; a move made on one
// page is kept in this browser (see ../core.js).
import { on, collection, persist, page, one, fail, rng, pick, int, daysAgo, person, BARANGAYS, fixtures } from '../core';

/* ================================================================ helpers */

const pad = (n, w = 2) => String(n).padStart(w, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Local Y-m-d, `n` days before today (negative = ahead). */
const dayOffset = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return ymd(d);
};
const today = () => ymd(new Date());
const nowIso = () => new Date().toISOString();
const readable = (iso) => {
    if (!iso) return '';
    const s = String(iso);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00') : new Date(s);
    return isNaN(d) ? s : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
const hash = (text) => {
    let h = 2166136261;
    for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h >>> 0;
};
const clone = (v) => JSON.parse(JSON.stringify(v));
const roundTo = (n, step) => Math.round(n / step) * step;
const between = (r, min, max, step) => roundTo(min + r() * (max - min), step);
const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const blank = (v) => v === undefined || v === null || String(v).trim() === '';

/* ------------------------------------------------------------ reference */

const TYPES = fixtures.pilar_tulong_types?.types || [];
const TYPE_BY_KEY = Object.fromEntries(TYPES.map((t) => [t.key, t]));
const LIFECYCLE = fixtures.pilar_tulong_lifecycle || {};
const TRANSITIONS = LIFECYCLE.transitions || {};
const REQUIRES_REASON = LIFECYCLE.requires_reason || ['Rejected', 'Cancelled', 'Returned for Reassessment'];
const TERMINAL = ['Completed', 'Rejected', 'Cancelled'];
const ACCOUNTS = fixtures.pilar_rbac?.accounts || [];
const MSWDO = 'Municipal Social Welfare & Development Office';

const typeOf = (key) => TYPE_BY_KEY[key] || { key, name: key || 'Assistance', processingKind: null, requirements: [], office: MSWDO, category: 'Social Protection' };
const kindOf = (c) => typeOf(c.service_key).processingKind || 'general';
const reqLabels = (t) => (t.requirements || []).map((x) => (typeof x === 'string' ? x : (x && (x.label || x.name || x.title || x.text)) || '')).filter(Boolean);

/** The officer signed in to the demo (auth.js keeps the id), else the first account. */
function me() {
    let id = null;
    try {
        id = localStorage.getItem('pilar_demo_v1:signed_in') || sessionStorage.getItem('pilar_demo_v1:signed_in');
    } catch {
        id = null;
    }
    const a = ACCOUNTS.find((x) => String(x.id).toLowerCase() === String(id || '').toLowerCase()) || ACCOUNTS[0] || { id: 'SA-001', name: 'System Administrator', roleKey: 'super_admin', dept: MSWDO };
    return a;
}

// The office's caseworkers in the seeded history: the MSWDO Head and staff
// from the RBAC fixture, with two fictional social workers beside them.
const OFFICE_STAFF = (() => {
    const own = ACCOUNTS.filter((a) => /social welfare/i.test(a.dept || '')).map((a) => ({ employee_id: a.id, name: a.name }));
    return own.length ? own : [{ employee_id: 'DH-001', name: 'MSWDO Head' }];
})();
const SOCIAL_WORKERS = ['Ma. Teresa Gotladera, RSW', 'Kristine Labalan, RSW'];

/* ---------------------------------------------------- requirement files */

// The office's own blank forms stand in for the uploaded scans, so the
// document viewer has a real file to show.
const FORMS = '/documents/reference-forms/';
function fileFor(label, ref) {
    const l = String(label).toLowerCase();
    const slug = l.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'document';
    let url = FORMS + 'barangay-certification.pdf';
    if (/death/.test(l)) url = FORMS + 'certificate-of-death.pdf';
    else if (/birth/.test(l)) url = FORMS + 'certificate-of-live-birth.pdf';
    else if (/marriage|license/.test(l)) url = FORMS + 'marriage-license.pdf';
    else if (/solo parent/.test(l)) url = FORMS + 'solo-parent-application.pdf';
    else if (/pwd|disab/.test(l)) url = FORMS + 'pwd-id-prpwd.pdf';
    else if (/pension|osca|senior/.test(l)) url = FORMS + 'social-pension-intake.pdf';
    else if (/tupad/.test(l)) url = FORMS + 'tupad-profile-form.pdf';
    else if (/tesda/.test(l)) url = FORMS + 'tesda-registration.pdf';
    else if (/business plan/.test(l)) url = FORMS + 'individual-business-plan.pdf';
    else if (/kabuhayan|livelihood/.test(l)) url = FORMS + 'kabuhayan-beneficiary-profile.pdf';
    else if (/burial|funeral/.test(l)) url = FORMS + 'burial-assistance.pdf';
    else if (/\bid\b|photo|picture/.test(l)) return { name: slug + '.jpg', url: '/images/pilar/pilar_people.jpg', mime: 'image/jpeg', size: 182000 + (hash(ref + l) % 90000) };
    return { name: slug + '.pdf', url, mime: 'application/pdf', size: 96000 + (hash(ref + l) % 240000) };
}

function requirementRows(t, ref) {
    return reqLabels(t).map((label, i) => ({
        key: 'req_' + (i + 1),
        label,
        status: 'Pending Review',
        reason: null,
        remarks: null,
        file: /if applicable|if available|if any/i.test(label) ? null : fileFor(label, ref),
        versions: [],
    }));
}

/* ------------------------------------------------------------ case words */

const HOSPITALS = [
    ['Sorsogon Provincial Hospital', 'Sorsogon City, Sorsogon'],
    ['Bicol Regional Hospital and Medical Center', 'Daraga, Albay'],
    ['Pilar Rural Health Unit', 'LGU Complex, Calongay, Pilar, Sorsogon'],
];
const DIAGNOSES = ['Pneumonia', 'Dengue fever', 'Hypertensive cardiovascular disease', 'Chronic kidney disease (dialysis)', 'Diabetes mellitus type 2', 'Fracture, right femur (vehicular accident)', 'Acute gastroenteritis', 'Pulmonary tuberculosis'];
const SCHOOLS = ['Salvacion National High School', 'Sorsogon State University', 'Bicol University', 'Pilar National Comprehensive High School', 'Annunciation College of Bacon Sorsogon Unit'];
const OCCUPATIONS = ['Fisherman', 'Farmer', 'Tricycle driver', 'Vendor', 'Construction worker', 'Copra maker', 'Housekeeper', 'Barangay health worker', 'Laundrywoman', 'None'];

/** The applicant's answers, in the keys the type's own form uses where it has one. */
function formDataFor(t, p, r, c) {
    const base = {
        purpose: '',
        applicant_address: `${p.purok}, Brgy. ${p.barangay}, Pilar, Sorsogon`,
        applicant_mobile: p.mobile,
    };
    const relative = person(r);
    switch (t.key) {
        case 'tulong_medical': {
            const [h] = pick(r, HOSPITALS);
            const dx = pick(r, DIAGNOSES);
            const self = r() < 0.5;
            return { ...base, purpose: `Hospital bill and medicines (${dx.toLowerCase()})`, patient_name: self ? p.name : relative.name, patient_relationship: self ? 'Self' : pick(r, ['Son', 'Daughter', 'Mother', 'Father', 'Spouse']), hospital: h, diagnosis: dx, amount_of_bill: between(r, 8000, 85000, 50) };
        }
        case 'tulong_burial':
            return { ...base, purpose: 'Funeral and burial expenses', deceased_name: relative.name, relationship_to_deceased: pick(r, ['Spouse', 'Son', 'Daughter', 'Parent', 'Sibling']), date_of_death: dayOffset(int(r, 3, 20) + c.age), place_of_death: pick(r, ['Residence', 'Sorsogon Provincial Hospital', 'Pilar Rural Health Unit']), funeral_parlor: pick(r, ['St. Peter Funeral Homes, Sorsogon City', 'Pilar Funeral Services', 'Divine Mercy Funeral Parlor, Donsol']) };
        case 'tulong_educational':
            return { ...base, purpose: 'Tuition and school expenses, SY 2026-2027', schoolName: pick(r, SCHOOLS), yearOrGradeLevel: pick(r, ['Grade 11', 'Grade 12', '1st Year College', '2nd Year College', '3rd Year College']), degreeProgramOrCourse: pick(r, ['BS Education', 'BS Agriculture', 'BS Fisheries', 'BS Nursing', 'STEM', 'TVL - Agri-Fishery']), lastSchoolAverageGrade: int(r, 84, 95), fatherName: person(r).name, fatherOccupation: pick(r, OCCUPATIONS), motherName: person(r).name, motherOccupation: pick(r, OCCUPATIONS) };
        case 'tulong_financial':
            return { ...base, purpose: pick(r, ['Loss of livelihood after the boat engine broke down', 'Family emergency: house damaged by fire', 'Daily needs while the household head is hospitalized', 'Loss of income after the copra price drop']) };
        case 'tulong_food':
            return { ...base, purpose: 'Food packs for the family after Typhoon flooding', evacuation_center: `Brgy. ${p.barangay} Covered Court`, sex: p.sex, date_of_birth: p.birthdate, civil_status: p.civil_status, occupation: pick(r, OCCUPATIONS), house_ownership: pick(r, ['Owned', 'Rented', 'Sharer']), shelter_damage: pick(r, ['Partially damaged', 'No damage', 'Totally damaged']) };
        case 'tulong_pension':
            return { ...base, purpose: 'Social pension, 2nd semester 2026' };
        case 'tulong_solo_parent':
            return { ...base, purpose: 'Solo parent cash assistance', age: p.age, sex: p.sex, civil_status: p.civil_status, occupation: pick(r, OCCUPATIONS), monthly_income: pick(r, ['Below ₱5,000', '₱5,000 - ₱10,000']), solo_parent_circumstance: pick(r, ['Death of spouse', 'Abandonment', 'Spouse is an OFW who no longer supports the family']) };
        case 'tulong_transport':
            return { ...base, purpose: 'Fare to a referral hospital for treatment', destination: pick(r, ['Legazpi City', 'Manila (Philippine General Hospital)', 'Naga City']), travel_reason: 'Medical', travel_date: dayOffset(-int(r, 3, 14)), companions: int(r, 0, 2) };
        case 'tulong_shelter':
            return { ...base, purpose: 'Repair of a house damaged by strong winds', incident: pick(r, ['Typhoon', 'Fire', 'Flood']), incident_date: dayOffset(int(r, 10, 40)), damage: pick(r, ['Partially damaged', 'Totally damaged']), house_ownership: 'Owned', household_members: int(r, 3, 8) };
        case 'tulong_assistive_device':
            return { ...base, purpose: 'Wheelchair for daily mobility', device: pick(r, ['Wheelchair', 'Walker', 'Crutches', 'Hearing aid']), pwd_id_number: `05-6213-000-${pad(int(r, 1000, 9999), 7)}` };
        case 'tulong_tupad':
            return { ...base, purpose: 'TUPAD emergency employment', nature_of_work: 'Coastal clean-up and drainage de-clogging', type_of_workers: 'Underemployed', sex: p.sex, date_of_birth: p.birthdate, civil_status: p.civil_status, no_of_dependents: int(r, 1, 5) };
        case 'tulong_tesda':
            return { ...base, purpose: 'Skills training enrollment', course_qualification: pick(r, ['Food Processing NC II', 'Bread and Pastry Production NC II', 'Electrical Installation and Maintenance NC II', 'Driving NC II']), sex: p.sex, date_of_birth: p.birthdate };
        case 'tulong_kabuhayan':
            return { ...base, purpose: 'Livelihood starter kit', project_title: pick(r, ['Sari-sari store expansion', 'Dried fish processing', 'Hog fattening', 'Rice retailing']), project_type: 'Individual' };
        case 'tulong_cdc':
            return { ...base, purpose: 'Child Development Center enrollment', child_name: `${pick(r, ['Althea', 'Jhon Paul', 'Princess', 'Kian', 'Mikaela', 'Rhian'])} ${p.last_name}`, child_birth_date: dayOffset(int(r, 1100, 1700)), relationship: 'Parent', center: `Brgy. ${p.barangay} Child Development Center` };
        case 'tulong_erpat':
            return { ...base, purpose: 'ERPAT membership', age: p.age, sex: 'Male', status: 'Married', occupation: pick(r, OCCUPATIONS) };
        case 'tulong_counseling':
            return { ...base, purpose: 'Individual counseling', concern: pick(r, ['Grief and loss', 'Family conflict', 'Stress after a disaster']), preferred_contact: 'Mobile', safe_to_contact: true };
        case 'tulong_marriage_counseling':
            return { ...base, purpose: 'Marriage and family counseling', who_attends: 'Both spouses', partner_name: relative.name, concern: 'Communication problems' };
        case 'tulong_social_case_study':
            return { ...base, purpose: 'Social case study report for a hospital assistance request', requesting_agency: 'Philippine Charity Sweepstakes Office, Sorsogon Branch' };
        case 'tulong_referral_letter':
            return { ...base, purpose: 'Guarantee letter for the hospital bill', letter_type: 'Guarantee Letter', addressed_to: 'Sorsogon Provincial Hospital', amount_requested: between(r, 5000, 20000, 500) };
        case 'tulong_vawc':
            return { ...base, purpose: 'VAWC assistance and referral', referred_by: 'Barangay VAW Desk', children_involved: int(r, 0, 3) };
        case 'tulong_pfa':
            return { ...base, purpose: 'Stress debriefing after a fire', incident: 'Residential fire', setting: 'Evacuation center' };
        default:
            return { ...base, purpose: t.name };
    }
}

const AMOUNTS = {
    tulong_medical: [3000, 15000, 500], tulong_burial: [5000, 10000, 1000], tulong_educational: [2000, 5000, 500],
    tulong_financial: [2000, 5000, 500], tulong_pension: [6000, 6000, 1], tulong_solo_parent: [3000, 3000, 1],
    tulong_transport: [1000, 3500, 250], tulong_shelter: [5000, 10000, 1000], tulong_food: [800, 1500, 100],
    tulong_assistive_device: [3500, 8000, 500],
};
function amountFor(key, r) {
    const kind = typeOf(key).processingKind;
    if (!['cash', 'goods', 'medical'].includes(kind)) return null;
    const [min, max, step] = AMOUNTS[key] || [1000, 5000, 500];
    return between(r, min, max, step);
}

function assessmentText(c, r) {
    const t = typeOf(c.service_key);
    const hh = int(r, 3, 8);
    const income = pick(r, ['₱3,500', '₱4,000', '₱5,500', '₱6,000', '₱7,500']);
    const lines = {
        medical: `Interviewed the client at the MSWDO. ${c.form_data.patient_name || c.applicant} is confined at ${c.form_data.hospital || 'the hospital'}; the balance after PhilHealth is beyond the family's means. Household of ${hh}, monthly income about ${income}. Eligible under AICS.`,
        cash: `Interviewed the client and verified the documents. Household of ${hh}, monthly income about ${income} from irregular work. In crisis and not assisted for the same need in the last three months. Eligible.`,
        goods: `Validated with the barangay's list of affected families. Household of ${hh}; ${c.form_data.shelter_damage ? (c.form_data.shelter_damage === 'No damage' ? 'no damage to the house, but the family lost its food stock in the flood' : 'house ' + String(c.form_data.shelter_damage).toLowerCase()) : 'needs are verified'}. Eligible for the package.`,
        registration: `Profiled the applicant for ${t.name}. Meets the program's age and residency criteria; documents complete. Recommended for enrollment.`,
        referral: 'Gathered the facts for the report and confirmed them with the barangay. Recommended for the letter.',
        counseling: 'Intake done. Case opened for counseling sessions.',
    };
    return lines[t.processingKind] || lines.cash;
}

const RETURN_REASONS = [
    'Recommended amount is above the usual AICS grant for this case without a social case study. Please re-verify the hospital bill balance after the PhilHealth deduction.',
    'Please confirm with the Punong Barangay that the family has not received burial aid from the barangay for the same death.',
    'The household income in the intake does not match the barangay certificate. Re-interview the client and correct the assessment.',
];
const REJECT_REASONS = [
    'The applicant received Medical Assistance (AICS) for the same illness within the last three months. One grant per crisis in three months only.',
    'The household income verified at the home visit is above the threshold for Financial Assistance.',
    'The documents do not establish residency in Pilar. The applicant is a resident of Donsol and was referred to the Donsol MSWDO.',
];
const CANCEL_REASONS = [
    'The client withdrew the request: the Provincial Social Welfare Office already gave the assistance.',
    'The client could not be reached after three attempts and did not return to the office within 30 days.',
];
const FLAGS = [
    ['Expired document', 'The Barangay Certificate of Indigency is more than six months old. Please get a new one from your barangay.'],
    ['Unreadable', 'The photo is blurred; the name and date cannot be read. Please upload a clearer copy.'],
    ['Wrong document', 'This is a medical certificate, not the hospital bill (Statement of Account). Please upload the bill.'],
];

/* ============================================================ the seed */

// Regular cases by status (session cases are made separately below).
const STATUS_PLAN = [
    ['Submitted', 5, 0, 3], ['Initial Screening', 5, 1, 6], ['Needs Requirements', 3, 4, 12],
    ['Assessment', 4, 5, 15], ['Returned for Reassessment', 2, 10, 20], ['For Approval', 5, 7, 18],
    ['Assistance Processing', 4, 12, 25], ['Ready for Release', 4, 14, 30], ['Completed', 18, 20, 240],
    ['Rejected', 5, 10, 200], ['Cancelled', 3, 8, 150],
];
const MAIN_POOL = [
    'tulong_medical', 'tulong_medical', 'tulong_medical', 'tulong_medical', 'tulong_medical', 'tulong_burial', 'tulong_burial', 'tulong_burial',
    'tulong_financial', 'tulong_financial', 'tulong_financial', 'tulong_educational', 'tulong_educational', 'tulong_educational',
    'tulong_solo_parent', 'tulong_solo_parent', 'tulong_pension', 'tulong_pension', 'tulong_transport', 'tulong_transport',
    'tulong_food', 'tulong_food', 'tulong_shelter', 'tulong_assistive_device', 'tulong_tupad', 'tulong_tesda', 'tulong_kabuhayan', 'tulong_cdc', 'tulong_erpat',
].filter((k) => TYPE_BY_KEY[k]);
const CASEWORK_POOL = ['tulong_counseling', 'tulong_marriage_counseling', 'tulong_social_case_study', 'tulong_referral_letter', 'tulong_vawc', 'tulong_pfa'].filter((k) => TYPE_BY_KEY[k]);

/** The stage path to a status, from Submitted. */
function pathTo(status, kind, r) {
    const casework = ['counseling', 'referral', 'session'].includes(kind);
    const full = ['Initial Screening', 'Assessment', 'For Approval', 'Assistance Processing', 'Ready for Release', 'Completed'];
    switch (status) {
        case 'Submitted': return [];
        case 'Initial Screening': return ['Initial Screening'];
        case 'Needs Requirements': return ['Initial Screening', 'Needs Requirements'];
        case 'Assessment': return ['Initial Screening', 'Assessment'];
        case 'For Approval': return ['Initial Screening', 'Assessment', 'For Approval'];
        case 'Returned for Reassessment': return ['Initial Screening', 'Assessment', 'For Approval', 'Returned for Reassessment'];
        case 'Assistance Processing': return full.slice(0, 4);
        case 'Ready for Release': return full.slice(0, 5);
        case 'Completed': return casework ? ['Initial Screening', 'Assessment', 'Completed'] : full;
        case 'Rejected': return [...pick(r, [['Initial Screening'], ['Initial Screening', 'Assessment'], ['Initial Screening', 'Assessment', 'For Approval']]), 'Rejected'];
        case 'Cancelled': return [...pick(r, [[], ['Initial Screening'], ['Initial Screening', 'Assessment']]), 'Cancelled'];
        default: return [];
    }
}

let refSeq = 0;
function baseCase(r, key, status, ageDays, overrides = {}) {
    const t = typeOf(key);
    const p = overrides.person || person(r);
    if (key === 'tulong_pension' && p.age < 60) p.age = int(r, 62, 84);
    if (key === 'tulong_erpat') p.sex = 'Male';
    const submitted = new Date(daysAgo(ageDays, r));
    refSeq += 1;
    const c = {
        id: refSeq,
        ref: '',
        service_key: key,
        applicant: p.name,
        sex: p.sex,
        applicant_birth_date: p.birthdate,
        barangay: p.barangay,
        purok: p.purok,
        mobile: p.mobile,
        last_name: p.last_name,
        resident_ref: r() < 0.82 ? `PLR-RES-2025-${1001 + int(r, 0, 3800)}` : null,
        account_no: r() < 0.45 ? `PLR-${int(r, 100000, 999999)}` : null,
        office: t.office || MSWDO,
        submitted_at: submitted.toISOString(),
        status,
        age: ageDays,
        assigned: null,
        assigned_employee_id: null,
        imported_from: null,
        form_data: {},
        requirements: [],
        history: [],
        case: { recommended_amount: null, assessment_notes: null, intake: null, assessed_at: null, approved_amount: null, approved_at: null, released_to: null, released_amount: null, release_reference: null, released_at: null, cancelled_at: null, return_reason: null },
        decision_remarks: null,
        proof: { captured: false, file: null, note: null },
        issued_documents: [],
        session_ref: null,
        did_not_attend: null,
        filed: { channel: pick(r, ['online', 'online', 'walk_in', 'walk_in', 'referral']), referred_by: null },
    };
    if (c.filed.channel === 'referral') c.filed.referred_by = pick(r, ['Punong Barangay', 'Rural Health Unit', 'Sangguniang Bayan Member', 'Barangay VAW Desk']);
    c.form_data = formDataFor(t, { ...p }, r, c);
    return c;
}

function intakeFor(c, r) {
    if (!/social welfare/i.test(c.office)) return null;
    const kind = kindOf(c);
    const medical = kind === 'medical';
    const service = { tulong_medical: 'Medical', tulong_burial: 'Burial', tulong_educational: 'Educational', tulong_transport: 'Transportation', tulong_food: 'Food Pack', tulong_assistive_device: 'Assistive Device', tulong_counseling: 'Counseling', tulong_marriage_counseling: 'Counseling', tulong_referral_letter: 'Referral', tulong_social_case_study: 'Referral' }[c.service_key] || 'Financial Assistance';
    const category = c.service_key === 'tulong_assistive_device' ? 'Person with Disability' : (c.service_key === 'tulong_vawc' ? 'Women in Especially Difficult Circumstances' : 'Family Head and Other Needy Adult');
    const hospital = HOSPITALS.find(([h]) => h === c.form_data.hospital) || HOSPITALS[0];
    return {
        mode_of_admission: c.filed.channel === 'referral' ? 'Referral' : 'Walk-in',
        referring_party: c.filed.referred_by || '',
        beneficiary_name: c.form_data.patient_name && c.form_data.patient_name !== c.applicant ? c.form_data.patient_name : '',
        beneficiary_relation: c.form_data.patient_name && c.form_data.patient_name !== c.applicant ? (c.form_data.patient_relationship || '') : '',
        problem_presented: c.form_data.purpose || '',
        client_category: category,
        client_sub_category: pick(r, ['Indigent', 'Indigent', 'Senior citizen', 'Fisherfolk', 'Solo parent']),
        services: [service],
        referral_to: '',
        mode: medical ? 'Guarantee Letter' : 'Cash',
        source_of_funds: pick(r, ['Regular Funds', 'Regular Funds', 'Regular Funds', 'Donation']),
        legislator: '',
        payee_name: medical ? hospital[0] : c.applicant,
        payee_address: medical ? hospital[1] : `${c.purok}, Brgy. ${c.barangay}, Pilar, Sorsogon`,
    };
}

/** Walk a case along its path, filling what each stage records. */
function walk(c, r, path) {
    const start = new Date(c.submitted_at).getTime();
    const end = c._until ? new Date(c._until).getTime() : Date.now();
    const span = Math.max(3600e3, end - start - 3600e3);
    const worker = pick(r, OFFICE_STAFF);
    const head = OFFICE_STAFF[0];
    let from = 'Submitted';
    path.forEach((to, i) => {
        const at = new Date(start + (span * (i + 1)) / (path.length + 1)).toISOString();
        let trigger = 'admin:action';
        let remark = null;
        let actor = worker.name;
        if (to === 'Initial Screening' && from === 'Submitted') trigger = 'auto:first-open';
        if (to === 'Needs Requirements') trigger = 'auto:requirement-flagged';
        if (['Assistance Processing', 'Returned for Reassessment'].includes(to)) actor = head.name;
        if (to === 'For Approval') {
            c.case.assessment_notes = assessmentText(c, r);
            c.case.recommended_amount = amountFor(c.service_key, r);
            c.case.intake = intakeFor(c, r);
            c.case.assessed_at = at;
        }
        if (to === 'Assistance Processing') {
            const rec = c.case.recommended_amount;
            c.case.approved_amount = rec === null ? null : (r() < 0.25 && rec > 3000 ? rec - roundTo(rec * 0.2, 500) : rec);
            c.case.approved_at = at;
        }
        if (to === 'Returned for Reassessment') {
            remark = pick(r, RETURN_REASONS);
            c.case.return_reason = remark;
        }
        if (to === 'Completed') {
            const amount = c.case.approved_amount;
            c.case.released_to = c.applicant;
            c.case.released_amount = amount;
            c.case.release_reference = ['counseling', 'referral', 'session'].includes(kindOf(c)) ? null : `ASSIST-2026-${pad(1000 + c.id * 7 + int(r, 0, 6), 4)}`;
            c.case.released_at = at;
            if (c.case.release_reference) {
                c.proof = { captured: true, file: { name: `proof-of-release-${c.id}.jpg`, url: pick(r, ['/images/pilar/pilar_people.jpg', '/images/pilar/pilar-community.jpg', '/images/pilar/pilar_community1.jpg']), mime: 'image/jpeg' }, note: `Received by ${c.applicant} at the MSWDO, Pilar Municipal Hall. Signed the acknowledgement receipt.` };
            }
            if (['counseling', 'referral'].includes(kindOf(c))) remark = 'Case closed: the client completed the sessions and the goals in the case plan were met.';
        }
        if (to === 'Rejected') {
            remark = pick(r, REJECT_REASONS);
            c.decision_remarks = remark;
            actor = head.name;
        }
        if (to === 'Cancelled') {
            remark = pick(r, CANCEL_REASONS);
            c.decision_remarks = remark;
            c.case.cancelled_at = at;
        }
        c.history.push({ from, to, at, actor_name: actor, trigger, remark });
        from = to;
    });
    if (c.status !== 'Submitted') {
        c.assigned = worker.name;
        c.assigned_employee_id = worker.employee_id;
    }
}

/** Requirement states that fit the case's status. */
function settleRequirements(c, r) {
    const rows = c.requirements;
    if (!rows.length) return;
    const approve = (q) => Object.assign(q, { status: 'Approved', remarks: q.file ? null : 'Presented at the office.' });
    if (c.status === 'Submitted' || !c.history.some((h) => h.to === 'Initial Screening')) return;
    if (c.status === 'Initial Screening') {
        rows.forEach((q, i) => { if (i < Math.ceil(rows.length / 2) || r() < 0.3) approve(q); });
        if (c.id % 5 === 0 && rows.length > 1) {
            const q = rows[rows.length - 1];
            Object.assign(q, { status: 'Rejected', reason: 'Unreadable', remarks: 'The scan is cut off; the name and the date of issue cannot be read.' });
        }
        return;
    }
    if (c.status === 'Needs Requirements') {
        rows.forEach(approve);
        const q = rows[rows.length - 1];
        const [reason, remarks] = pick(r, FLAGS);
        Object.assign(q, { status: 'Flagged for Replacement', reason, remarks });
        return;
    }
    rows.forEach(approve);
}

function seedWelfare() {
    const r = rng(77031);
    refSeq = 0;
    const cases = [];

    // Regular cases.
    for (const [status, count, minAge, maxAge] of STATUS_PLAN) {
        for (let i = 0; i < count; i += 1) {
            const casework = (status === 'Assessment' && i < 2) || (status === 'Completed' && i === 0);
            const key = casework ? pick(r, CASEWORK_POOL) : pick(r, MAIN_POOL);
            const c = baseCase(r, key, status, int(r, minAge, maxAge));
            // A closed case was worked within its processing days, not up to today.
            if (TERMINAL.includes(status)) {
                const closed = new Date(c.submitted_at).getTime() + int(r, status === 'Completed' ? 4 : 2, status === 'Completed' ? 18 : 12) * 86400000;
                c._until = new Date(Math.min(closed, Date.now() - 3600e3)).toISOString();
            }
            cases.push(c);
        }
    }

    // Session cases (pre-marriage orientation / counseling, parent effectiveness).
    const sessionPlan = [
        // [service, status, session slot or null, attended]
        ['tulong_pmo', 'Completed', 'pmo_done_1'], ['tulong_pmo', 'Completed', 'pmo_done_1'], ['tulong_pmo', 'Completed', 'pmo_done_1'],
        ['tulong_pmo', 'Completed', 'pmo_done_2'], ['tulong_pmo', 'Completed', 'pmo_done_2'], ['tulong_pmo', 'Assessment', 'pmo_done_2_absent'],
        ['tulong_pmo', 'Assessment', 'pmo_today'], ['tulong_pmo', 'Assessment', 'pmo_today'], ['tulong_pmo', 'Assessment', null],
        ['tulong_pmc', 'Completed', 'pmc_done'], ['tulong_pmc', 'Assessment', 'pmc_next'], ['tulong_pmc', 'Assessment', null],
        ['tulong_pes', 'Completed', 'pes_done'], ['tulong_pes', 'Completed', 'pes_done'], ['tulong_pes', 'Assessment', 'pes_next'],
    ].filter(([k]) => TYPE_BY_KEY[k]);
    const slotAge = { pmo_done_1: 48, pmo_done_2: 22, pmo_done_2_absent: 22, pmo_today: 9, pmc_done: 26, pmc_next: 6, pes_done: 35, pes_next: 5 };
    for (const [key, status, slot] of sessionPlan) {
        const c = baseCase(r, key, status, (slotAge[slot] || 4) + int(r, 4, 12));
        const partner = person(r);
        if (key !== 'tulong_pes') {
            const partnerSex = c.sex === 'Female' ? 'Male' : 'Female';
            const youthful = key === 'tulong_pmc' || r() < 0.5;
            c.applicant_birth_date = dayOffset(int(r, youthful ? 7000 : 9500, youthful ? 9100 : 12500));
            c.form_data = {
                purpose: 'Marriage license requirement',
                applicant_address: `${c.purok}, Brgy. ${c.barangay}, Pilar, Sorsogon`,
                applicant_mobile: c.mobile,
                partner_name: `${pick(r, partnerSex === 'Female' ? ['Maricel', 'Jenny', 'Kristine', 'Rhea', 'Aileen', 'Princess'] : ['Mark', 'Kevin', 'Jerome', 'Christian', 'Alvin', 'Dennis'])} ${partner.middle_name.charAt(0)}. ${partner.last_name}`,
                partner_birth_date: dayOffset(int(r, 7300, 11000)),
                partner_sex: partnerSex,
                partner_address: `${partner.purok}, Brgy. ${partner.barangay}, Pilar, Sorsogon`,
                planned_wedding_date: dayOffset(-int(r, 20, 120)),
                ...(key === 'tulong_pmo' ? { license_status: pick(r, ['Applied', 'Not yet applied']) } : { pmo_certificate_no: `PLR-CERT-2026-${pad(int(r, 10, 60), 4)}` }),
            };
        } else {
            c.form_data = { purpose: 'Parent Effectiveness Service', applicant_address: `${c.purok}, Brgy. ${c.barangay}, Pilar, Sorsogon`, applicant_mobile: c.mobile, role_in_family: pick(r, ['Mother', 'Father', 'Grandparent']), children_count: int(r, 1, 5), youngest_child_age: int(r, 1, 12) };
        }
        c._slot = slot;
        // A case that closed with a finished session was worked before that day.
        if (['pmo_done_1', 'pmo_done_2', 'pmo_done_2_absent', 'pmc_done', 'pes_done'].includes(slot)) c._until = `${dayOffset(slotAge[slot])}T08:00:00`;
        cases.push(c);
    }

    // Requirements, then the history along each case's path.
    cases.sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
    cases.forEach((c, i) => {
        c.id = i + 1;
        c.ref = `AR-2026-${pad(271 + i, 4)}`;
        c.requirements = requirementRows(typeOf(c.service_key), c.ref);
        walk(c, r, pathTo(c.status, kindOf(c), r));
        settleRequirements(c, r);
        if (c.status === 'Submitted' && r() < 0.3 && c.requirements.length) c.requirements[0].file = null;
    });

    // A few rows brought in from the office's own logbook.
    cases.filter((c) => c.status === 'Completed' && c.age > 90).slice(0, 2).forEach((c) => { c.imported_from = 'IMP-2026-0003'; c.filed.channel = 'record'; });

    const sessions = seedSessions(r, cases);
    const notes = seedNotes(r, cases);
    cases.forEach((c) => { delete c._slot; delete c._until; });
    return { cases, sessions, notes };
}

/* ------------------------------------------------------------- sessions */

const VENUES = ['MSWDO Conference Room, Pilar Municipal Hall', 'Sangguniang Bayan Session Hall, Pilar Municipal Hall', 'Pilar Rural Health Unit Training Room, LGU Complex, Calongay'];
const FACILITATORS = {
    team_leader: { name: OFFICE_STAFF[0].name, position: 'Municipal Social Welfare and Development Officer', role: 'team_leader', accreditation_no: null, accreditation_valid_until: null },
    counselor: { name: 'Ma. Teresa Gotladera, RSW', position: 'Social Welfare Officer II', role: 'counselor', accreditation_no: 'PMC-R5-2025-0142', accreditation_valid_until: `${new Date().getFullYear() + 1}-06-30` },
    health: { name: 'Dr. Ramon Escandor', position: 'Municipal Health Officer', role: 'member', accreditation_no: null, accreditation_valid_until: null },
    population: { name: 'Liza Dichoso', position: 'Municipal Population Officer', role: 'member', accreditation_no: null, accreditation_valid_until: null },
};

function certificateFor(s, c, names, seq, r) {
    const serial = (hash(c.ref + s.ref + seq).toString(16).toUpperCase() + 'A7C3').slice(0, 8);
    return {
        control_number: `PLR-CERT-2026-${pad(seq, 4)}`,
        document_type: s.service_key,
        serial,
        issued_on: s.date,
        verify_url: `https://pilar.gov.ph/verify/${serial}`,
        valid_until: null,
        revoked: false,
        revoked_at: null,
        revoked_reason: null,
        has_scan: false,
        scan_url: null,
        is_reprint: false,
        reprint_number: 0,
        field_values: {
            service_key: s.service_key,
            holder_names: names,
            session_date: s.date,
            venue: s.venue,
            facilitators: clone(s.facilitators),
            office_head: OFFICE_STAFF[0].name,
            office_head_position: 'Municipal Social Welfare and Development Officer',
        },
    };
}

function participantsFor(c, startId) {
    const list = [{ id: startId, name: c.applicant, role: c.service_key === 'tulong_pes' ? 'participant' : 'applicant', request_ref: c.ref, account_no: c.account_no, attended: null, marked_at: null, certificate: null }];
    if (c.form_data.partner_name) list.push({ id: startId + 1, name: c.form_data.partner_name, role: 'partner', request_ref: c.ref, account_no: null, attended: null, marked_at: null, certificate: null });
    return list;
}

function seedSessions(r, cases) {
    const mk = (ref, key, title, offset, start, end, venue, capacity, facilitators, status, extra = {}) => ({
        ref, service_key: key, title, date: dayOffset(offset), start_time: start, end_time: end, venue, capacity, notes: extra.notes || null,
        facilitators: facilitators.map((f) => clone(FACILITATORS[f])), status, office: MSWDO, cancel_reason: extra.cancel_reason || null,
        finished_at: null, finished_by_name: null, participants: [], created_at: daysAgo(offset + 14, r),
    });
    const list = [
        mk('SES-2026-0031', 'tulong_pmo', 'Pre-Marriage Orientation and Counseling (PMOC)', 48, '08:00', '17:00', VENUES[0], 20, ['team_leader', 'health', 'population'], 'Done'),
        mk('SES-2026-0034', 'tulong_pes', 'Parent Effectiveness Service: Session 1, Roles of Parents', 35, '13:00', '16:00', VENUES[2], 25, ['team_leader', 'population'], 'Done'),
        mk('SES-2026-0036', 'tulong_pmo', 'PMOC for couples, October batch', 30, '08:00', '17:00', VENUES[1], 20, ['team_leader', 'health'], 'Cancelled', { cancel_reason: 'Moved because of the typhoon signal no. 2 raised over Sorsogon. The couples were told of the new date.' }),
        mk('SES-2026-0038', 'tulong_pmc', 'Pre-Marriage Counseling (Art. 16)', 26, '09:00', '12:00', VENUES[0], 6, ['counselor', 'team_leader'], 'Done'),
        mk('SES-2026-0040', 'tulong_pmo', 'Pre-Marriage Orientation and Counseling (PMOC)', 22, '08:00', '17:00', VENUES[0], 20, ['team_leader', 'health', 'population'], 'Done'),
        mk('SES-2026-0043', 'tulong_pmo', 'PMOC for couples, December batch', 0, '08:00', '17:00', VENUES[0], 20, ['team_leader', 'health', 'population'], 'Scheduled', { notes: 'Bring the marriage license application form and one valid ID each.' }),
        mk('SES-2026-0044', 'tulong_pmc', 'Pre-Marriage Counseling (Art. 16)', -6, '09:00', '12:00', VENUES[0], 6, ['counselor', 'team_leader'], 'Scheduled'),
        mk('SES-2026-0045', 'tulong_pes', 'Parent Effectiveness Service: Session 2, Positive Discipline', -5, '13:00', '16:00', VENUES[2], 25, ['team_leader', 'population'], 'Scheduled'),
        mk('SES-2026-0047', 'tulong_pmo', 'PMOC for couples, Christmas wedding batch', -15, '08:00', '17:00', VENUES[1], 20, ['team_leader', 'health', 'population'], 'Scheduled'),
    ].filter((s) => TYPE_BY_KEY[s.service_key]);
    const bySlot = { pmo_done_1: 'SES-2026-0031', pes_done: 'SES-2026-0034', pmc_done: 'SES-2026-0038', pmo_done_2: 'SES-2026-0040', pmo_done_2_absent: 'SES-2026-0040', pmo_today: 'SES-2026-0043', pmc_next: 'SES-2026-0044', pes_next: 'SES-2026-0045' };
    let pid = 101;
    let certSeq = 12;
    for (const c of cases.filter((x) => x._slot)) {
        const s = list.find((x) => x.ref === bySlot[c._slot]);
        if (!s) continue;
        const people = participantsFor(c, pid);
        pid += people.length;
        if (s.status === 'Done') {
            const attended = c._slot !== 'pmo_done_2_absent';
            people.forEach((p) => { p.attended = attended; p.marked_at = `${s.date}T08:30:00.000Z`; });
            if (attended) {
                certSeq += 1;
                const doc = certificateFor(s, c, people.map((p) => p.name), certSeq, r);
                c.issued_documents.push(doc);
                people.forEach((p) => { p.certificate = { control_number: doc.control_number, verify_url: doc.verify_url }; });
                c.session_ref = s.ref;
                // The case closed with the session.
                const last = c.history[c.history.length - 1];
                if (last && last.to === 'Completed') {
                    last.at = `${s.date}T09:00:00.000Z`;
                    last.remark = 'Completed with the session: everyone in the case attended.';
                    c.case.released_at = last.at;
                }
            } else {
                c.did_not_attend = s.date;
            }
            s.finished_at = `${s.date}T09:00:00.000Z`;
            s.finished_by_name = OFFICE_STAFF[0].name;
        } else {
            c.session_ref = s.ref;
        }
        s.participants.push(...people);
    }
    return list;
}

/* ---------------------------------------------------------- case notes */

let noteSeq = 0;
function noteRow(c, fields) {
    const t = typeOf(c.service_key);
    noteSeq += 1;
    return {
        id: noteSeq,
        ref: `SR-2026-${pad(400 + noteSeq, 4)}`,
        service_key: c.service_key,
        service_name: t.name,
        category: t.category || null,
        kind: t.processingKind || null,
        office: c.office,
        person: { name: c.applicant, individual_ref: c.resident_ref, account_no: c.account_no, barangay: c.barangay },
        rendered_on: today(),
        mode: 'office',
        referral_source: null,
        referred_to: null,
        details: '',
        amount: null,
        request_ref: c.ref,
        session_ref: null,
        source: 'note',
        confidential: !!t.sensitive,
        restricted: false,
        rendered_by_name: me().name,
        voided_at: null,
        void_reason: null,
        created_at: nowIso(),
        ...fields,
    };
}

function seedNotes(r, cases) {
    noteSeq = 0;
    const out = [];
    const at = (h) => (h ? h.at.slice(0, 10) : today());
    for (const c of cases) {
        if (c.status === 'Submitted') continue;
        const screened = c.history.find((h) => h.to === 'Initial Screening');
        const worker = c.assigned || OFFICE_STAFF[0].name;
        if (!screened) continue;
        const kind = kindOf(c);
        out.push(noteRow(c, { rendered_on: at(screened), mode: 'office', rendered_by_name: worker, details: `Initial interview with ${c.applicant} at the MSWDO. Explained the requirements and the steps of ${typeOf(c.service_key).name}.`, created_at: screened.at }));
        const assessed = c.history.find((h) => h.to === 'For Approval');
        if (assessed && r() < 0.55) {
            out.push(noteRow(c, { rendered_on: at(assessed), mode: 'home_visit', rendered_by_name: worker, details: `Home visit at ${c.purok}, Brgy. ${c.barangay}. Validated the household's living condition and composition with the barangay health worker.`, created_at: assessed.at }));
        }
        if (['counseling', 'referral'].includes(kind) && ['Assessment', 'Completed'].includes(c.status)) {
            const a = c.history.find((h) => h.to === 'Assessment');
            out.push(noteRow(c, { rendered_on: at(a), mode: 'office', rendered_by_name: SOCIAL_WORKERS[0], details: kind === 'referral' ? 'Collateral interview with the Punong Barangay and the attending physician. Facts for the report gathered.' : 'Session 1: rapport building and assessment of the presenting problem. Client agreed to a case plan of four sessions.', created_at: a ? a.at : nowIso() }));
            if (c.status === 'Completed' || r() < 0.5) out.push(noteRow(c, { rendered_on: at(a), mode: pick(r, ['online', 'home_visit']), rendered_by_name: SOCIAL_WORKERS[0], details: kind === 'referral' ? 'Referred to the Provincial Social Welfare and Development Office for additional hospital assistance.' : 'Session 2: coping strategies and family support discussed. Client reports better sleep and fewer conflicts at home.', referred_to: kind === 'referral' ? 'PSWDO Sorsogon' : null, created_at: a ? a.at : nowIso() }));
        }
        const done = c.history.find((h) => h.to === 'Completed');
        if (done && c.case.release_reference) {
            out.push(noteRow(c, { rendered_on: at(done), mode: 'office', source: 'release', rendered_by_name: worker, amount: c.case.released_amount, details: `${typeOf(c.service_key).name} released to ${c.case.released_to}${c.case.released_amount ? ': ' + peso(c.case.released_amount) : ''}. Reference ${c.case.release_reference}.`, created_at: done.at }));
        }
        if (done && kind === 'session') {
            out.push(noteRow(c, { rendered_on: at(done), mode: 'office', source: 'session', session_ref: c.session_ref, rendered_by_name: OFFICE_STAFF[0].name, details: `Attended ${typeOf(c.service_key).name} (${c.session_ref}). Certificate issued.`, created_at: done.at }));
        }
    }
    // One note entered on the wrong case and voided.
    const wrong = out.find((n) => n.mode === 'home_visit');
    if (wrong) Object.assign(wrong, { voided_at: daysAgo(2, r), void_reason: 'Entered on the wrong case: the visit was for the applicant\'s sister.' });
    return out;
}

/* --------------------------------------------------------- collections */

let seeded = null;
const seedOnce = () => (seeded ||= seedWelfare());
const cases = () => collection('tulong_requests', () => seedOnce().cases);
const sessions = () => collection('tulong_sessions', () => seedOnce().sessions);
const notes = () => collection('tulong_notes', () => seedOnce().notes);
const saveCases = () => persist('tulong_requests');
const saveSessions = () => persist('tulong_sessions');
const saveNotes = () => persist('tulong_notes');

function caseByRef(ref) {
    const key = decodeURIComponent(String(ref)).toLowerCase();
    const c = cases().find((x) => x.ref.toLowerCase() === key);
    if (!c) fail(404, `No case has the reference ${ref}.`);
    return c;
}
const sessionByRef = (ref) => sessions().find((s) => s.ref.toLowerCase() === String(ref).toLowerCase()) || fail(404, `No session has the reference ${ref}.`);

/* ------------------------------------------------------------ presenters */

function dueOf(c) {
    const d = new Date(c.submitted_at);
    d.setDate(d.getDate() + 7);
    return ymd(d);
}
const isOverdue = (c) => !TERMINAL.includes(c.status) && c.status !== 'Needs Requirements' && dueOf(c) < today();

function listRow(c) {
    const t = typeOf(c.service_key);
    return {
        id: c.id,
        ref: c.ref,
        type: 'tulong',
        service: t.name,
        service_key: c.service_key,
        category: t.category || null,
        applicant: c.applicant,
        applicant_photo: null,
        office: c.office,
        barangay: c.barangay,
        submitted: c.submitted_at,
        submitted_at: c.submitted_at,
        status: c.status,
        assigned: c.assigned,
        assigned_employee_id: c.assigned_employee_id,
        due: dueOf(c),
        overdue: isOverdue(c),
        imported_from: c.imported_from,
        resident_ref: c.resident_ref,
    };
}

function sessionBrief(c) {
    if (!c.session_ref) return null;
    const s = sessions().find((x) => x.ref === c.session_ref);
    return s ? { ref: s.ref, date: s.date, start_time: s.start_time, venue: s.venue, status: s.status } : null;
}

function art16(c) {
    if (c.service_key !== 'tulong_pmc') return null;
    const onDay = sessionBrief(c)?.date || today();
    const age = (b) => {
        if (!b) return null;
        const [y, m, d] = b.split('-').map(Number);
        const [oy, om, od] = onDay.split('-').map(Number);
        return oy - y - (om < m || (om === m && od < d) ? 1 : 0);
    };
    const ages = [age(c.applicant_birth_date), age(c.form_data.partner_birth_date)];
    if (ages.some((a) => a !== null && a >= 18 && a <= 25)) return { required: true, ages };
    return ages.every((a) => a !== null) ? { required: false, ages } : null;
}

function detail(c) {
    const kind = typeOf(c.service_key).processingKind || null;
    return {
        ...listRow(c),
        applicant_birth_date: c.applicant_birth_date,
        form_data: clone(c.form_data),
        requirements: clone(c.requirements),
        history: clone(c.history),
        decision_remarks: c.decision_remarks,
        permitted: { review: true, screen: true, assess: true, approve: true, reject: true, release: true, assign: true, hand_on: true, attach: true },
        case: {
            processing_kind: kind,
            next: [...(TRANSITIONS[c.status] || [])],
            requires_reason: REQUIRES_REASON,
            ...clone(c.case),
            intake_options: /social welfare/i.test(c.office) ? {
                client_categories: ['Children in Need of Special Protection', 'Youth in Need of Special Protection', 'Women in Especially Difficult Circumstances', 'Person with Disability', 'Family Head and Other Needy Adult'],
                services: ['Counseling', 'Legal Assistance', 'Referral', 'Financial Assistance', 'Food Subsidy', 'Livelihood', 'Educational', 'Medical', 'Burial', 'Transportation', 'Food Pack', 'Used Clothing', 'Hot Meal', 'Assistive Device'],
                modes: ['Cash', 'Check', 'Guarantee Letter'],
                sources: ['Regular Funds', 'Donation', 'Priority Development Assistance Fund', 'Others'],
                admission: ['Walk-in', 'Referral'],
            } : null,
            art16: art16(c),
        },
        proof_of_release: clone(c.proof),
        issued_documents: clone(c.issued_documents),
        session: sessionBrief(c),
        filed: clone(c.filed),
        art16: art16(c),
        workflow: null,
        payment: null,
    };
}

/* -------------------------------------------------------------- moves */

function move(c, to, { remark = null, trigger = 'admin:action', actor = null } = {}) {
    if (!(TRANSITIONS[c.status] || []).includes(to)) {
        fail(409, `${c.ref} is ${c.status}: it cannot move to ${to} from there.`);
    }
    if (REQUIRES_REASON.includes(to) && blank(remark)) fail(422, 'Give the reason.', { reason: ['Required.'] });
    c.history.push({ from: c.status, to, at: nowIso(), actor_name: actor || me().name, trigger, remark: remark || null });
    c.status = to;
}

function caseAction(action, handler) {
    on('post', `/admin/tulong/requests/:ref/${action}`, (ctx) => {
        const c = caseByRef(ctx.params.ref);
        handler(c, ctx.body || {}, ctx);
        saveCases();
        return one(detail(c));
    });
}

/* ============================================================ requests */

on('get', '/admin/tulong/requests', ({ query }) => {
    const q = { ...query };
    const self = me();
    let rows = cases().map(listRow);
    if (q.assigned === 'me') rows = rows.filter((x) => x.assigned_employee_id === self.id);
    if (String(q.overdue) === '1' || q.overdue === true) rows = rows.filter((x) => x.overdue);
    delete q.assigned;
    delete q.overdue;
    if (!q.sort) q.sort = '-submitted_at';
    return page(rows, q);
});

// Apply for New Tulong (an officer files for a person at the office).
function personFrom(body) {
    const p = body.person || {};
    if (p.name) {
        const parts = String(p.name).trim().split(/\s+/);
        return { name: String(p.name).trim(), sex: p.sex || null, birthdate: p.birth_date || null, barangay: p.barangay || pick(rng(hash(p.name)), BARANGAYS), purok: 'Purok 1', mobile: p.contact || null, last_name: parts[parts.length - 1], resident_ref: null, account_no: null };
    }
    const key = p.individual_ref || p.account_no;
    if (!key) fail(422, 'Find the person, or choose "Not in the list".', { person: ['Required.'] });
    // The registry is another module's: a person the demo does not hold is
    // given a stable fictional identity from the reference.
    const known = cases().find((c) => c.resident_ref === key || c.account_no === key);
    const g = known ? { name: known.applicant, sex: known.sex, birthdate: known.applicant_birth_date, barangay: known.barangay, purok: known.purok, mobile: known.mobile, last_name: known.last_name } : person(rng(hash(key)));
    return { ...g, birthdate: g.birthdate, resident_ref: p.individual_ref || known?.resident_ref || null, account_no: p.account_no || known?.account_no || null };
}

function nextRef() {
    const max = cases().reduce((m, c) => Math.max(m, Number(String(c.ref).split('-').pop()) || 0), 0);
    return `AR-${new Date().getFullYear()}-${pad(max + 1, 4)}`;
}

function fileCase(body, { status = 'Submitted' } = {}) {
    const t = TYPE_BY_KEY[body.service_key];
    if (!t) fail(422, 'Choose the Tulong type.', { service_key: ['Required.'] });
    if (body.consent === false) fail(422, 'The person must agree to the privacy notice first.', { consent: ['Required.'] });
    const p = personFrom(body);
    const list = cases();
    const ref = nextRef();
    const c = {
        id: list.reduce((m, x) => Math.max(m, x.id), 0) + 1,
        ref,
        service_key: t.key,
        applicant: p.name,
        sex: p.sex,
        applicant_birth_date: p.birthdate || null,
        barangay: p.barangay,
        purok: p.purok || 'Purok 1',
        mobile: p.mobile || null,
        last_name: p.last_name || '',
        resident_ref: p.resident_ref || null,
        account_no: p.account_no || null,
        office: t.office || MSWDO,
        submitted_at: nowIso(),
        status: 'Submitted',
        assigned: null,
        assigned_employee_id: null,
        imported_from: null,
        form_data: { applicant_address: `Brgy. ${p.barangay}, Pilar, Sorsogon`, applicant_mobile: p.mobile || null, ...(body.form_data || {}) },
        requirements: requirementRows(t, ref).map((q) => ({ ...q, file: null })),
        history: [],
        case: { recommended_amount: null, assessment_notes: null, intake: null, assessed_at: null, approved_amount: null, approved_at: null, released_to: null, released_amount: null, release_reference: null, released_at: null, cancelled_at: null, return_reason: null },
        decision_remarks: null,
        proof: { captured: false, file: null, note: null },
        issued_documents: [],
        session_ref: null,
        did_not_attend: null,
        filed: { channel: body.channel || 'walk_in', referred_by: body.referred_by || null },
    };
    const actor = me();
    const rec = body.record_only;
    if (rec) {
        // Help already given, recorded for the books.
        if (!rec.completed_on) fail(422, 'Give the date the assistance was given.', { 'record_only.completed_on': ['Required.'] });
        if (blank(rec.released_to)) fail(422, 'Write who received it.', { 'record_only.released_to': ['Required.'] });
        const at = new Date(rec.completed_on + 'T10:00:00').toISOString();
        c.submitted_at = at;
        c.history.push({ from: 'Submitted', to: 'Completed', at, actor_name: actor.name, trigger: 'admin:record', remark: rec.note || 'Recorded as help already given.' });
        c.status = 'Completed';
        c.requirements.forEach((q) => { q.status = 'Approved'; q.remarks = 'Presented at the office.'; });
        Object.assign(c.case, { released_to: rec.released_to, released_amount: rec.amount ?? null, approved_amount: rec.amount ?? null, released_at: at, release_reference: `ASSIST-${new Date().getFullYear()}-${pad(int(rng(c.id), 1000, 9999), 4)}` });
        c.proof = { captured: true, file: null, note: rec.note || 'Acknowledgement receipt on file at the MSWDO.' };
        notes().unshift(noteRow(c, { rendered_on: rec.completed_on, source: 'release', amount: rec.amount ?? null, details: `${t.name} given to ${rec.released_to}${rec.amount ? ': ' + peso(rec.amount) : ''} (recorded after the fact).` }));
        saveNotes();
    } else if (status !== 'Submitted') {
        for (const to of ['Initial Screening', 'Assessment'].slice(0, status === 'Assessment' ? 2 : 1)) {
            c.history.push({ from: c.status, to, at: nowIso(), actor_name: actor.name, trigger: 'admin:action', remark: null });
            c.status = to;
        }
        c.requirements.forEach((q) => { q.status = 'Approved'; q.remarks = 'Presented at the office.'; });
    }
    list.unshift(c);
    saveCases();
    return c;
}

on('post', '/admin/tulong/requests', ({ body }) => one(detail(fileCase(body))));

on('get', '/admin/tulong/requests/:ref', ({ params }) => {
    const c = caseByRef(params.ref);
    // Opening a Submitted case starts its screening (RequestLifecycle::open).
    if (c.status === 'Submitted') {
        move(c, 'Initial Screening', { trigger: 'auto:first-open' });
        saveCases();
    }
    return one(detail(c));
});

// Assignment.
on('get', '/admin/tulong/requests/:ref/assignees', ({ params }) => {
    const c = caseByRef(params.ref);
    const officers = ACCOUNTS.filter((a) => /social welfare/i.test(a.dept || '') || ['super_admin', 'municipal_admin'].includes(a.roleKey));
    return { data: officers.map((a) => ({ employee_id: a.id, name: a.name, role: a.roleKey, dept: a.dept, current: a.id === c.assigned_employee_id })) };
});
on('post', '/admin/tulong/requests/:ref/assign', ({ params, body }) => {
    const c = caseByRef(params.ref);
    const who = body.employee_id ? ACCOUNTS.find((a) => a.id === body.employee_id) : me();
    if (!who) fail(422, 'That officer cannot take this case.');
    c.assigned = who.name;
    c.assigned_employee_id = who.id;
    saveCases();
    return { data: { ref: c.ref, assigned: c.assigned, assigned_employee_id: c.assigned_employee_id } };
});
on('delete', '/admin/tulong/requests/:ref/assign', ({ params }) => {
    const c = caseByRef(params.ref);
    c.assigned = null;
    c.assigned_employee_id = null;
    saveCases();
    return { data: { ref: c.ref, assigned: null, assigned_employee_id: null } };
});
on('post', '/admin/tulong/requests/:ref/steps/:index', ({ params }) => {
    caseByRef(params.ref);
    return { data: { workflow: null } };
});

// Requirements, screened one by one inside the case.
function requirementOf(c, key) {
    const q = c.requirements.find((x) => x.key === key);
    if (!q) fail(404, 'This case has no such requirement.');
    if (TERMINAL.includes(c.status) && c.filed.channel !== 'record') fail(409, `${c.ref} is ${c.status}: its documents can no longer change.`);
    return q;
}
/** Back to screening once nothing is flagged any more. */
function resumeScreening(c) {
    if (c.status === 'Needs Requirements' && !c.requirements.some((q) => q.status === 'Flagged for Replacement')) {
        move(c, 'Initial Screening', { trigger: 'auto:requirements-corrected' });
    }
}
const archive = (q) => q.file && q.versions.push({ file: clone(q.file), status: q.status, reason: q.reason, remarks: q.remarks, archived_at: nowIso() });

on('post', '/admin/tulong/requests/:ref/requirements/:key/approve', ({ params }) => {
    const c = caseByRef(params.ref);
    const q = requirementOf(c, params.key);
    Object.assign(q, { status: 'Approved', reason: null, remarks: q.file ? null : 'Presented at the office.' });
    saveCases();
    return one(detail(c));
});
on('post', '/admin/tulong/requests/:ref/requirements/:key/flag', ({ params, body }) => {
    const c = caseByRef(params.ref);
    const q = requirementOf(c, params.key);
    if (blank(body.reason)) fail(422, 'Give the reason.', { reason: ['Required.'] });
    Object.assign(q, { status: 'Flagged for Replacement', reason: body.reason, remarks: body.remarks || body.reason });
    if (c.status === 'Initial Screening') move(c, 'Needs Requirements', { trigger: 'auto:requirement-flagged', remark: `${q.label}: ${q.remarks}` });
    saveCases();
    return one(detail(c));
});
on('post', '/admin/tulong/requests/:ref/requirements/:key/reject', ({ params, body }) => {
    const c = caseByRef(params.ref);
    const q = requirementOf(c, params.key);
    if (blank(body.reason)) fail(422, 'Give the reason.', { reason: ['Required.'] });
    Object.assign(q, { status: 'Rejected', reason: body.reason, remarks: body.remarks || body.reason });
    saveCases();
    return one(detail(c));
});
function replaceFile(c, q, upload, status) {
    archive(q);
    const name = (upload && upload.name) || `${q.key}.pdf`;
    const image = /\.(jpe?g|png|webp|heic)$/i.test(name);
    q.file = { name, url: image ? '/images/pilar/pilar_people.jpg' : FORMS + 'barangay-certification.pdf', mime: image ? 'image/jpeg' : 'application/pdf', size: upload?.size || 120000 };
    Object.assign(q, { status, reason: null, remarks: status === 'Approved' ? 'Uploaded at the office.' : null });
    resumeScreening(c);
}
on('post', '/admin/tulong/requests/:ref/requirements/:key/attach', ({ params, body }) => {
    const c = caseByRef(params.ref);
    const q = requirementOf(c, params.key);
    replaceFile(c, q, body.file, 'Approved');
    saveCases();
    return one(detail(c));
});
on('post', '/admin/tulong/requests/:ref/requirements/:key/resubmit', ({ params, body }) => {
    const c = caseByRef(params.ref);
    const q = requirementOf(c, params.key);
    if (q.status !== 'Flagged for Replacement') fail(409, 'Only a document flagged for replacement can be marked resubmitted.');
    replaceFile(c, q, body.file, 'Resubmitted');
    saveCases();
    return one(detail(c));
});

// The whole-case moves (PROCESS_TAB_FLOW.txt PART 2, section 10).
caseAction('begin-assessment', (c) => {
    if (c.status === 'Initial Screening' && !c.requirements.every((q) => q.status === 'Approved')) {
        fail(422, 'Accept every requirement first. A rejected one must be replaced and accepted.');
    }
    move(c, 'Assessment');
});
caseAction('recommend', (c, body) => {
    const kind = kindOf(c);
    if (blank(body.assessment_notes)) fail(422, 'Write the eligibility findings first.', { assessment_notes: ['Required.'] });
    if (['cash', 'goods', 'medical'].includes(kind) && !(Number(body.recommended_amount) > 0)) fail(422, 'Enter the recommended amount (₱) first.', { recommended_amount: ['Required.'] });
    if (kind === 'session') fail(409, 'A session case completes with its session, not by an approval.');
    move(c, 'For Approval');
    c.case.assessment_notes = String(body.assessment_notes).trim();
    c.case.recommended_amount = body.recommended_amount === null || body.recommended_amount === undefined || body.recommended_amount === '' ? null : Number(body.recommended_amount);
    if (body.intake && typeof body.intake === 'object') c.case.intake = { ...(c.case.intake || {}), ...clone(body.intake) };
    c.case.assessed_at = nowIso();
});
caseAction('approve-assistance', (c, body) => {
    if (['cash', 'goods', 'medical'].includes(kindOf(c)) && !(Number(body.approved_amount) > 0)) fail(422, 'Enter the approved amount (₱) first.', { approved_amount: ['Required.'] });
    move(c, 'Assistance Processing');
    c.case.approved_amount = body.approved_amount === null || body.approved_amount === undefined || body.approved_amount === '' ? null : Number(body.approved_amount);
    c.case.approved_at = nowIso();
});
caseAction('return-for-reassessment', (c, body) => {
    move(c, 'Returned for Reassessment', { remark: body.reason });
    c.case.return_reason = String(body.reason).trim();
});
caseAction('ready-for-release', (c) => move(c, 'Ready for Release'));
caseAction('complete', (c, body) => {
    if (blank(body.released_to)) fail(422, 'Record who received the assistance.', { released_to: ['Required.'] });
    if (!body.proof_file && blank(body.proof_note)) fail(422, 'Capture Proof of Release first.', { proof_file: ['Required.'] });
    move(c, 'Completed');
    const amount = blank(body.released_amount) ? c.case.approved_amount : Number(body.released_amount);
    Object.assign(c.case, {
        released_to: String(body.released_to).trim(),
        released_amount: amount,
        release_reference: blank(body.release_reference) ? `ASSIST-${new Date().getFullYear()}-${pad(1000 + (hash(c.ref) % 9000), 4)}` : String(body.release_reference).trim(),
        released_at: nowIso(),
    });
    c.proof = {
        captured: true,
        file: body.proof_file ? { name: body.proof_file.name || 'proof-of-release.jpg', url: '/images/pilar/pilar_people.jpg', mime: 'image/jpeg' } : null,
        note: blank(body.proof_note) ? null : String(body.proof_note).trim(),
    };
    notes().unshift(noteRow(c, { source: 'release', amount, details: `${typeOf(c.service_key).name} released to ${c.case.released_to}${amount ? ': ' + peso(amount) : ''}. Reference ${c.case.release_reference}.` }));
    saveNotes();
});
caseAction('complete-service', (c, body) => {
    if (!['counseling', 'referral'].includes(kindOf(c))) fail(409, 'Only a counseling or referral case closes this way.');
    if (c.status !== 'Assessment') fail(409, `${c.ref} is ${c.status}: only a case in Assessment can be closed with a summary.`);
    if (String(body.note || '').trim().length < 5) fail(422, 'Write a short closing summary (at least 5 characters).', { note: ['Required.'] });
    if (!notes().some((n) => n.request_ref === c.ref && !n.voided_at)) fail(422, 'Add a case note first: the notes are the case\'s work.');
    c.history.push({ from: c.status, to: 'Completed', at: nowIso(), actor_name: me().name, trigger: 'admin:action', remark: String(body.note).trim() });
    c.status = 'Completed';
    c.case.released_at = nowIso();
    notes().unshift(noteRow(c, { details: 'Case closed. ' + String(body.note).trim() }));
    saveNotes();
});
caseAction('reject', (c, body) => {
    const reason = body.decision_remarks || body.reason;
    move(c, 'Rejected', { remark: reason });
    c.decision_remarks = String(reason).trim();
});
caseAction('cancel', (c, body) => {
    move(c, 'Cancelled', { remark: body.reason });
    c.decision_remarks = String(body.reason).trim();
    c.case.cancelled_at = nowIso();
    if (c.session_ref) {
        const s = sessions().find((x) => x.ref === c.session_ref && x.status === 'Scheduled');
        if (s) {
            s.participants = s.participants.filter((p) => p.request_ref !== c.ref);
            c.session_ref = null;
            saveSessions();
        }
    }
});

/* ============================================================= notes */

on('get', '/admin/services-rendered', ({ query }) => {
    let rows = notes();
    if (query.request_ref) rows = rows.filter((n) => n.request_ref === query.request_ref);
    if (!(String(query.include_voided) === '1' || query.include_voided === true)) rows = rows.filter((n) => !n.voided_at);
    rows = [...rows].sort((a, b) => (b.rendered_on + b.created_at).localeCompare(a.rendered_on + a.created_at));
    const q = { ...query };
    delete q.request_ref;
    delete q.include_voided;
    return page(rows, q);
});
on('post', '/admin/services-rendered', ({ body }) => {
    const c = caseByRef(body.request_ref || '');
    if (blank(body.rendered_on)) fail(422, 'Give the date.', { rendered_on: ['Required.'] });
    if (body.rendered_on > today()) fail(422, 'The date cannot be in the future.', { rendered_on: ['Future.'] });
    if (String(body.details || '').trim().length < 3) fail(422, 'Write what was done.', { details: ['Required.'] });
    if (['Rejected', 'Cancelled'].includes(c.status)) fail(409, `${c.ref} is ${c.status}: no notes can be added.`);
    const row = noteRow(c, { rendered_on: body.rendered_on, mode: body.mode || null, details: String(body.details).trim(), confidential: !!body.confidential || !!typeOf(c.service_key).sensitive, referred_to: body.referred_to || null, amount: body.amount ?? null });
    notes().unshift(row);
    saveNotes();
    return one(row);
});
on('post', '/admin/services-rendered/:ref/void', ({ params, body }) => {
    const row = notes().find((n) => n.ref === params.ref) || fail(404, 'No such note.');
    if (String(body.reason || '').trim().length < 5) fail(422, 'Write why the note is voided (at least 5 characters).', { reason: ['Required.'] });
    if (row.voided_at) fail(409, 'The note is already voided.');
    row.voided_at = nowIso();
    row.void_reason = String(body.reason).trim();
    saveNotes();
    return one(row);
});

/* ============================================================= sessions */

function sessionSummary(s) {
    const t = typeOf(s.service_key);
    const people = s.participants || [];
    const counselors = (s.facilitators || []).filter((f) => f.role === 'counselor' && f.accreditation_no && (!f.accreditation_valid_until || f.accreditation_valid_until >= s.date));
    return {
        ref: s.ref,
        service_key: s.service_key,
        service_name: t.name,
        title: s.title,
        date: s.date,
        start_time: s.start_time,
        end_time: s.end_time,
        venue: s.venue,
        facilitators: clone(s.facilitators),
        capacity: s.capacity,
        notes: s.notes,
        status: s.status,
        office: s.office,
        counts: {
            participants: people.length,
            attended: people.filter((p) => p.attended === true).length,
            certificates: new Set(people.map((p) => p.certificate?.control_number).filter(Boolean)).size,
            cases: new Set(people.map((p) => p.request_ref).filter(Boolean)).size,
        },
        certificate_title: t.certificate?.title || null,
        session_couple: !!t.sessionCouple,
        requires_accreditation: !!t.certificate?.requiresAccreditation,
        couples_limit: t.certificate?.requiresAccreditation ? 6 * counselors.length : null,
        cancel_reason: s.cancel_reason,
        finished_at: s.finished_at,
        finished_by_name: s.finished_by_name,
    };
}
const describe = (s) => ({ ...sessionSummary(s), participants: clone(s.participants || []) });

function sessionInput(body, existing = null) {
    const errors = {};
    const t = TYPE_BY_KEY[body.service_key];
    if (!t || t.processingKind !== 'session') errors.service_key = ['Choose the Tulong type.'];
    if (String(body.title || '').trim().length < 3) errors.title = ['Give the session a title.'];
    if (!body.date) errors.date = ['Give the date.'];
    else if (!existing && body.date < today()) errors.date = ['The date has passed.'];
    if (!body.start_time) errors.start_time = ['Give the start time.'];
    if (body.end_time && body.end_time <= body.start_time) errors.end_time = ['The end time must be after the start time.'];
    if (String(body.venue || '').trim().length < 3) errors.venue = ['Give the venue.'];
    const facilitators = (body.facilitators || []).filter((f) => f && String(f.name || '').trim());
    if (!facilitators.length) errors.facilitators = ['Name at least one facilitator.'];
    const keys = Object.keys(errors);
    if (keys.length) fail(422, errors[keys[0]][0], errors);
    return {
        service_key: body.service_key,
        title: String(body.title).trim(),
        date: body.date,
        start_time: String(body.start_time).slice(0, 5),
        end_time: body.end_time ? String(body.end_time).slice(0, 5) : null,
        venue: String(body.venue).trim(),
        capacity: body.capacity === null || body.capacity === undefined || body.capacity === '' ? null : Number(body.capacity),
        notes: body.notes || null,
        facilitators: facilitators.map((f) => ({ name: String(f.name).trim(), position: String(f.position || '').trim(), role: f.role || 'member', accreditation_no: f.accreditation_no || null, accreditation_valid_until: f.accreditation_valid_until || null })),
    };
}

on('get', '/admin/tulong/sessions', ({ query }) => {
    let rows = sessions().map(sessionSummary);
    const q = { ...query };
    if (!q.sort) rows = rows.sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time));
    return page(rows, q);
});

on('get', '/admin/tulong/sessions/waiting', ({ query }) => {
    const rows = cases()
        .filter((c) => kindOf(c) === 'session' && !c.session_ref && !TERMINAL.includes(c.status) && ['Initial Screening', 'Assessment'].includes(c.status))
        .filter((c) => !query.service_key || c.service_key === query.service_key)
        .map((c) => ({ ref: c.ref, service_key: c.service_key, service_name: typeOf(c.service_key).name, applicant: c.applicant, partner_name: c.form_data.partner_name || null, barangay: c.barangay, status: c.status, submitted: c.submitted_at, did_not_attend: c.did_not_attend }));
    return { data: rows };
});

on('post', '/admin/tulong/sessions', ({ body }) => {
    const list = sessions();
    const max = list.reduce((m, s) => Math.max(m, Number(s.ref.split('-').pop()) || 0), 0);
    const s = { ref: `SES-${new Date().getFullYear()}-${pad(max + 1, 4)}`, ...sessionInput(body), status: 'Scheduled', office: MSWDO, cancel_reason: null, finished_at: null, finished_by_name: null, participants: [], created_at: nowIso() };
    list.push(s);
    saveSessions();
    return one(describe(s));
});

on('get', '/admin/tulong/sessions/:ref', ({ params }) => one(describe(sessionByRef(params.ref))));

const openSession = (ref) => {
    const s = sessionByRef(ref);
    if (s.status !== 'Scheduled') fail(409, `The session is ${s.status === 'Done' ? 'finished' : s.status.toLowerCase()}: it can no longer change.`);
    return s;
};

on('put', '/admin/tulong/sessions/:ref', ({ params, body }) => {
    const s = openSession(params.ref);
    Object.assign(s, sessionInput({ service_key: s.service_key, ...body }, s));
    saveSessions();
    return one(describe(s));
});

on('post', '/admin/tulong/sessions/:ref/cancel', ({ params, body }) => {
    const s = openSession(params.ref);
    if (String(body.reason || '').trim().length < 5) fail(422, 'Write why the session is cancelled (at least 5 characters).', { reason: ['Required.'] });
    s.status = 'Cancelled';
    s.cancel_reason = String(body.reason).trim();
    cases().forEach((c) => { if (c.session_ref === s.ref) c.session_ref = null; });
    saveSessions();
    saveCases();
    return one(describe(s));
});

function addCase(s, c) {
    const t = typeOf(s.service_key);
    if (c.service_key !== s.service_key) fail(422, `${c.ref} is ${typeOf(c.service_key).name}, not ${t.name}.`);
    if (TERMINAL.includes(c.status)) fail(409, `${c.ref} is ${c.status}.`);
    if (c.session_ref && sessions().some((x) => x.ref === c.session_ref && x.status === 'Scheduled')) fail(409, `${c.ref} is already in the session ${c.session_ref}.`);
    // Participant ids are unique across sessions, as the server's rows are.
    const nextId = sessions().reduce((m, x) => Math.max(m, ...(x.participants || []).map((p) => p.id)), 100) + 1;
    const people = participantsFor(c, nextId);
    if (s.capacity && s.participants.length + people.length > s.capacity) fail(422, `The session is full (${s.capacity} participants).`, { code: ['SESSION_FULL'] });
    if (t.certificate?.requiresAccreditation) {
        const ok = s.facilitators.some((f) => f.role === 'counselor' && f.accreditation_no && (!f.accreditation_valid_until || f.accreditation_valid_until >= s.date));
        if (!ok) fail(422, 'Pre-marriage counseling needs an accredited counselor on the session day. Add one to the session first.', { code: ['ACCREDITATION_REQUIRED'] });
    }
    if (c.status === 'Initial Screening') move(c, 'Assessment', { remark: 'Requirements complete; waiting for the session.' });
    s.participants.push(...people);
    c.session_ref = s.ref;
    c.did_not_attend = null;
}

on('post', '/admin/tulong/sessions/:ref/participants', ({ params, body }) => {
    const s = openSession(params.ref);
    addCase(s, caseByRef(body.request_ref || ''));
    saveSessions();
    saveCases();
    return one(describe(s));
});

on('post', '/admin/tulong/sessions/:ref/participants/walk-in', ({ params, body }) => {
    const s = openSession(params.ref);
    const c = fileCase({ ...body, service_key: body.service_key || s.service_key }, { status: 'Assessment' });
    addCase(s, c);
    saveSessions();
    saveCases();
    return one(describe(s));
});

on('delete', '/admin/tulong/sessions/:ref/participants/:id', ({ params }) => {
    const s = openSession(params.ref);
    const p = s.participants.find((x) => String(x.id) === String(params.id)) || fail(404, 'No such participant.');
    s.participants = s.participants.filter((x) => (p.request_ref ? x.request_ref !== p.request_ref : x.id !== p.id));
    const c = p.request_ref ? cases().find((x) => x.ref === p.request_ref) : null;
    if (c) c.session_ref = null;
    saveSessions();
    saveCases();
    return one(describe(s));
});

on('post', '/admin/tulong/sessions/:ref/attendance', ({ params, body }) => {
    const s = openSession(params.ref);
    for (const row of body.participants || []) {
        const p = s.participants.find((x) => String(x.id) === String(row.id));
        if (p) {
            p.attended = !!row.attended;
            p.marked_at = nowIso();
        }
    }
    saveSessions();
    return one(describe(s));
});

on('post', '/admin/tulong/sessions/:ref/finish', ({ params }) => {
    const s = openSession(params.ref);
    if (s.date > today()) fail(422, `The session is on ${readable(s.date)}. It can be finished on that day or after.`);
    if (!s.participants.length) fail(422, 'Add the participants first.');
    if (s.participants.some((p) => p.attended === null || p.attended === undefined)) fail(422, 'Mark everyone present or absent first.');
    const t = typeOf(s.service_key);
    let certSeq = cases().reduce((m, c) => Math.max(m, ...c.issued_documents.map((d) => Number(String(d.control_number).split('-').pop()) || 0), 0), 0);
    const byCase = {};
    s.participants.forEach((p) => { (byCase[p.request_ref] ||= []).push(p); });
    for (const [ref, people] of Object.entries(byCase)) {
        const c = cases().find((x) => x.ref === ref);
        if (!c) continue;
        if (people.every((p) => p.attended)) {
            if (t.certificate) {
                certSeq += 1;
                const doc = certificateFor(s, c, people.map((p) => p.name), certSeq, rng(certSeq));
                doc.issued_on = today();
                c.issued_documents.push(doc);
                people.forEach((p) => { p.certificate = { control_number: doc.control_number, verify_url: doc.verify_url }; });
            }
            c.history.push({ from: c.status, to: 'Completed', at: nowIso(), actor_name: me().name, trigger: 'admin:session-finished', remark: `Completed with the session ${s.ref}: everyone in the case attended.` });
            c.status = 'Completed';
            c.case.released_at = nowIso();
            notes().unshift(noteRow(c, { source: 'session', session_ref: s.ref, details: `Attended ${t.name} (${s.ref}).${t.certificate ? ' Certificate issued.' : ''}` }));
        } else {
            c.session_ref = null;
            c.did_not_attend = s.date;
        }
    }
    s.status = 'Done';
    s.finished_at = nowIso();
    s.finished_by_name = me().name;
    saveSessions();
    saveCases();
    saveNotes();
    return one(describe(s));
});

/* ================================================= livelihood (DRRM list) */

const LV_GROUPS = { A: 'Formal Employment', B: 'Informal Employment', C: 'Agriculture, Fisheries and Natural Resources', D: 'Economic or Non-Economic Roles' };
const LV_HEADINGS = { 'B-1': 'Self-Employed / Entrepreneur', 'B-3': 'Transport Worker', 'B-4': 'Skilled Worker / Tradesperson', 'B-5': 'Service Worker', 'C-3': 'Forestry / Environmental Worker' };
const LV_ITEMS = [
    ['A-1', 'Government Employee'], ['A-2', 'Private Sector Employee'], ['A-3', 'Contractual / Job Order Workers'],
    ['B-1-1', 'Small Business Owner'], ['B-1-2', 'Online Seller'], ['B-1-3', 'Freelancer'], ['B-2', 'Vendor / Marketseller'],
    ['B-3-1', 'Tricycle Driver'], ['B-3-2', 'Jeepney Driver'], ['B-3-3', 'Motorcycle-for-hire Driver'], ['B-3-4', 'Delivery Rider'], ['B-3-5', 'Others'],
    ['B-4-1', 'Carpenter'], ['B-4-2', 'Mason'], ['B-4-3', 'Welder'], ['B-4-4', 'Plumber'], ['B-4-5', 'Electrician'], ['B-4-6', 'Mechanic'],
    ['B-5-1', 'Barber'], ['B-5-2', 'Beautician'], ['B-5-3', 'Laundryworker'], ['B-5-4', 'Cook'], ['B-5-5', 'Casual Laborer / Seasonal Worker'], ['B-5-6', 'Others'],
    ['C-1', 'Farmer / Farm Laborer'], ['C-2', 'Fisherfolk / Fish Vendor'], ['C-3-1', 'Charcoal Maker'], ['C-3-2', 'Forest Ranger'], ['C-3-3', 'Others'],
    ['D-1', 'Student'], ['D-2', 'Housekeeper'], ['D-3', 'Unemployed'], ['D-4', 'Retired / Pensioner'],
];
const LV_OTHERS = ['B-3-5', 'B-5-6', 'C-3-3'];
const lvHeading = (code) => (code.split('-').length === 3 ? code.split('-').slice(0, 2).join('-') : null);
const LV_TREE = Object.entries(LV_GROUPS).map(([code, label]) => ({
    code,
    label,
    items: LV_ITEMS.filter(([c]) => c.startsWith(code + '-')).map(([c, l]) => ({ code: c, label: l, heading_code: lvHeading(c), heading: lvHeading(c) ? LV_HEADINGS[lvHeading(c)] : null, other: LV_OTHERS.includes(c) })),
}));
const lvLabel = (code) => {
    const item = LV_ITEMS.find(([c]) => c === code);
    if (!item) return null;
    const h = lvHeading(code);
    return h ? `${LV_HEADINGS[h]} › ${item[1]}` : item[1];
};

on('get', '/livelihood-classes', () => ({ data: clone(LV_TREE) }));

// What the matcher left for a person: the typed words, grouped.
const LV_REVIEW_SEED = [
    ['magsasaka/mangingisda', 'needs_review', 14, 3], ['OFW', 'needs_review', 11, 4], ['barangay tanod', 'needs_review', 9, 1],
    ['BHW', 'needs_review', 8, 2], ['sari-sari store', 'needs_review', 7, 3], ['copra', 'needs_review', 6, 0],
    ['tricy', 'needs_review', 5, 2], ['habal-habal', 'needs_review', 4, 1], ['seaman', 'needs_review', 3, 1],
    ['abaca stripper', 'needs_review', 3, 0], ['test', 'likely_test', 2, 1], ['asdf', 'likely_test', 1, 0], ['xxx', 'likely_test', 1, 1],
    ['fisherman', 'conflict', 0, 4], ['housewife', 'conflict', 0, 3], ['driver', 'conflict', 0, 2],
];
const lvRows = () => collection('livelihood_review', () => LV_REVIEW_SEED.map(([value, status, residents, accounts]) => ({ value, status, residents, accounts, done: [] })));

function lvRecords(row) {
    const r = rng(hash(row.value + row.status));
    const out = [];
    for (let i = 0; i < row.residents + row.accounts; i += 1) {
        const p = person(r);
        const ref = `PLR-RES-2025-${1001 + (hash(row.value) % 3000) + i}`;
        const linked = i >= row.residents || r() < 0.2;
        const accountCode = row.status === 'conflict' ? pick(r, ['C-2', 'C-1', 'B-3-1', 'D-2']) : null;
        out.push({
            kind: i < row.residents ? 'resident' : 'account',
            ref,
            name: p.name,
            barangay: p.barangay,
            occupation: row.value,
            livelihood: null,
            account: linked ? { account_no: `PLR-${int(r, 100000, 999999)}`, occupation: row.status === 'conflict' ? pick(r, ['Fisherfolk', 'Farmer', 'Tricycle driver', 'Housekeeper']) : row.value, livelihood: accountCode ? { code: accountCode, label: lvLabel(accountCode), other: null } : null } : null,
        });
    }
    return out.filter((x) => !row.done.includes(x.ref));
}
const lvFind = (value, status) => lvRows().find((x) => x.value.toLowerCase() === String(value || '').trim().toLowerCase() && (!status || x.status === status));

on('get', '/admin/livelihood/review', ({ query }) => {
    const rows = lvRows().filter((x) => x.residents + x.accounts > 0);
    const counts = { needs_review: 0, likely_test: 0, conflict: 0 };
    rows.forEach((x) => { counts[x.status] = (counts[x.status] || 0) + x.residents + x.accounts; });
    const shown = rows.filter((x) => !query.status || x.status === query.status)
        .sort((a, b) => (b.residents + b.accounts) - (a.residents + a.accounts) || a.value.localeCompare(b.value))
        .map(({ value, status, residents, accounts }) => ({ value, status, residents, accounts }));
    return { data: shown, meta: { counts } };
});
on('get', '/admin/livelihood/review/records', ({ query }) => {
    const row = lvFind(query.value, query.status);
    const records = row ? lvRecords(row) : [];
    return page(records, { page: query.page, per_page: query.per_page });
});
on('post', '/admin/livelihood/review/classify', ({ body }) => {
    if (!lvLabel(body.livelihood_code || '')) fail(422, 'Choose an occupation from the list.', { livelihood_code: ['Required.'] });
    const row = lvFind(body.value, body.status) || fail(404, 'Nothing is waiting under that occupation.');
    const records = lvRecords(row);
    const chosen = Array.isArray(body.refs) && body.refs.length ? records.filter((x) => body.refs.includes(x.ref)) : records;
    // A record whose resident chose another occupation on their account stays in conflict.
    const stuck = chosen.filter((x) => row.status === 'conflict' && x.account?.livelihood?.code && x.account.livelihood.code !== body.livelihood_code);
    const settled = chosen.filter((x) => !stuck.includes(x));
    settled.forEach((x) => {
        row.done.push(x.ref);
        if (x.kind === 'resident') row.residents = Math.max(0, row.residents - 1);
        else row.accounts = Math.max(0, row.accounts - 1);
    });
    persist('livelihood_review');
    return { data: { classified: settled.length, still_conflict: stuck.length, code: body.livelihood_code } };
});

/* ===================================================== ERPAT associations */

function seedErpat() {
    const r = rng(52417);
    const male = () => {
        let p = person(r);
        while (p.sex !== 'Male') p = person(r);
        return p;
    };
    const chosen = [...BARANGAYS].sort((a, b) => hash(a + 'erpat') - hash(b + 'erpat')).slice(0, 16);
    let formNo = 40;
    const activitiesPool = ['ERPAT Session 1: Ang Papel ng Ama sa Pamilya', 'ERPAT Session 2: Understanding the Child', 'Positive Discipline Workshop', "Father's Day Family Fun Run", 'Bayanihan Coastal Clean-up', 'Responsible Parenthood and Family Planning Talk', 'ERPAT Session 3: Anger Management'];
    const barangays = chosen.map((b, i) => {
        const hasOfficers = i < 12;
        const officers = hasOfficers ? {
            ref: `IF-2026-${pad((formNo += 1), 4)}`,
            submitted: readable(dayOffset(int(r, 30, 200))),
            president: male().name, vice_president: male().name, secretary: male().name, treasurer: male().name, auditor: male().name,
            public_relations_officers: Array.from({ length: int(r, 1, 2) }, () => male().name),
            peace_courting_officers: Array.from({ length: int(r, 0, 2) }, () => male().name),
        } : null;
        const members = Array.from({ length: int(r, i < 12 ? 6 : 2, i < 12 ? 18 : 5) }, () => ({ name: male().name, occupation: pick(r, ['Fisherman', 'Farmer', 'Tricycle driver', 'Carpenter', 'Copra maker', 'Barangay tanod', 'Vendor', 'Construction worker']), status: pick(r, ['Married', 'Married', 'Married', 'Live-in', 'Widowed', 'Solo parent']) }));
        const activities = Array.from({ length: int(r, 0, 4) }, () => ({ ref: `IF-2026-${pad((formNo += 1), 4)}`, activity: pick(r, activitiesPool), date: readable(dayOffset(int(r, 5, 180))), venue: pick(r, [`Brgy. ${b} Hall`, `Brgy. ${b} Covered Court`, `Brgy. ${b} Day Care Center`]), attendees: int(r, 8, 35) }));
        return { barangay: b, officers, members, activities };
    }).sort((a, b) => a.barangay.localeCompare(b.barangay));
    const meetings = [
        ['General Assembly', null, 170], ['Federation Meeting', 1, 140], ['Federation Meeting', 2, 110], ['Federation Meeting', 3, 75], ['Federation Meeting', 4, 40], ['Federation Meeting', 5, 12],
    ].map(([kind, no, ago], i, all) => ({
        ref: `IF-2026-${pad((formNo += 1), 4)}`,
        kind,
        meeting_no: no,
        date: readable(dayOffset(ago)),
        venue: pick(r, ['MSWDO Conference Room, Pilar Municipal Hall', 'Sangguniang Bayan Session Hall, Pilar Municipal Hall']),
        next: i + 1 < all.length ? readable(dayOffset(all[i + 1][2])) : readable(dayOffset(-25)),
        status: 'Approved',
    })).reverse();
    return {
        barangays,
        meetings,
        totals: {
            barangays_with_officers: barangays.filter((b) => b.officers).length,
            members: barangays.reduce((n, b) => n + b.members.length, 0),
            activities: barangays.reduce((n, b) => n + b.activities.length, 0),
            meetings: meetings.length,
        },
    };
}
on('get', '/admin/associations/erpat', () => ({ data: collection('erpat_associations', seedErpat) }));

/* ================================================ occasions and pop-ups */

const OCC = fixtures.pilar_occasions || {};
const OCC_TRANSITIONS = {
    Draft: { 'Pending Review': 'review', Archived: 'archive' },
    'Pending Review': { Approved: 'approve', Rejected: 'reject', Draft: 'edit' },
    Approved: { Released: 'approve', Draft: 'edit', Archived: 'archive' },
    Released: { Archived: 'archive' },
    Rejected: { Draft: 'edit', Archived: 'archive' },
    Archived: {},
};
const labelOf = (list, key) => {
    const row = (OCC[list] || []).find((x) => x.key === key);
    return row ? { en: row.en, fil: row.fil } : { en: key, fil: key };
};
function audienceSummary(barangays = [], sectors = []) {
    const sectorRows = (OCC.audience_sectors || []);
    const en = sectors.map((s) => sectorRows.find((x) => x.key === s)?.en || s).join(', ');
    const fil = sectors.map((s) => sectorRows.find((x) => x.key === s)?.fil || s).join(', ');
    const places = barangays.map((b) => 'Brgy. ' + b).join(', ');
    if (!places && !en) return { en: 'All residents of Pilar', fil: 'Lahat ng residente ng Pilar' };
    if (!places) return { en: `${en} in all barangays`, fil: `${fil} sa lahat ng barangay` };
    if (!en) return { en: 'Residents of ' + places, fil: 'Mga residente ng ' + places };
    return { en: `${en} in ${places}`, fil: `${fil} sa ${places}` };
}
const SECTOR_SHARE = { senior: 0.14, pwd: 0.03, solo_parent: 0.04, '4ps': 0.18, ip: 0.01 };
function reachOf(barangays = [], sectors = []) {
    const per = (b) => 120 + (hash('accounts:' + b) % 260);
    const base = (barangays.length ? barangays : BARANGAYS).reduce((n, b) => n + per(b), 0);
    const share = sectors.length ? Math.min(1, sectors.reduce((s, k) => s + (SECTOR_SHARE[k] || 0.02), 0)) : 1;
    const residents = Math.round(base * share);
    return { residents, with_birthdate: Math.round(residents * 0.93), from_barangay_records: sectors.some((s) => s !== 'senior') };
}
function stateOf(o) {
    if (o.status === 'Archived') return 'archived';
    if (o.status !== 'Released') return 'draft';
    if (o.paused_at) return 'paused';
    const now = Date.now();
    if (o.trigger === 'annual') {
        const w = annualWindow(o);
        return w && new Date(w[0]).getTime() <= now && now <= new Date(w[1]).getTime() ? 'active' : 'scheduled';
    }
    if (o.ends_at && new Date(o.ends_at).getTime() <= now) return 'completed';
    if (o.starts_at && new Date(o.starts_at).getTime() > now) return 'scheduled';
    return 'active';
}
/** This year's (or next year's) window of an annual occasion: [from, to]. */
function annualWindow(o) {
    if (!o.starts_at || !o.ends_at) return null;
    const s = new Date(o.starts_at);
    const e = new Date(o.ends_at);
    const span = e.getTime() - s.getTime();
    for (let y = new Date().getFullYear() - 1; y <= new Date().getFullYear() + 1; y += 1) {
        const from = new Date(s);
        from.setFullYear(y);
        const to = new Date(from.getTime() + span);
        if (to.getTime() >= Date.now()) return [from.toISOString(), to.toISOString()];
    }
    return null;
}
function occasionWarnings(o, all) {
    const out = [];
    if (o.trigger !== 'birthday' && o.status === 'Released') {
        const st = stateOf(o);
        const overlap = all.filter((x) => x.id !== o.id && x.status === 'Released' && x.trigger !== 'birthday' && stateOf(x) === st && st === 'active').map((x) => x.name);
        if (overlap.length) out.push({ code: 'POPUP_OVERLAP', en: 'Residents see one pop-up at a time. These are on at the same time for some of the same residents: ' + overlap.join(', ') + '. Each shows on a later opening.', fil: 'Isang pop-up lang ang nakikita ng residente sa isang pagkakataon.' });
    }
    if ((o.sectors || []).some((s) => s !== 'senior')) out.push({ code: 'AUDIENCE_PARTIAL', en: 'PWD, solo parent, 4Ps and IP come from barangay constituent records: residents whose record is not linked or tagged will not see this.', fil: 'Mula sa talaan ng barangay ang PWD, solo parent, 4Ps at IP.' });
    if (o.trigger === 'birthday') out.push({ code: 'BIRTHDATE_NEEDED', en: 'Residents with no birthdate on their account do not get this.', fil: 'Hindi ito makukuha ng residenteng walang petsa ng kapanganakan sa account.' });
    return out;
}
function occasionRow(o, all = occasions()) {
    const state = stateOf(o);
    const w = o.trigger === 'annual' ? annualWindow(o) : null;
    return {
        id: o.id,
        name: o.name,
        description: o.description,
        type: o.type,
        type_label: labelOf('types', o.type),
        trigger: o.trigger,
        trigger_label: labelOf('triggers', o.trigger),
        starts_at: o.starts_at,
        ends_at: o.ends_at,
        next_starts_at: w ? w[0] : o.starts_at,
        next_ends_at: w ? w[1] : o.ends_at,
        barangays: [...(o.barangays || [])],
        sectors: [...(o.sectors || [])],
        audience_summary: audienceSummary(o.barangays, o.sectors),
        popup: clone(o.popup),
        banner: null,
        banner_sync: false,
        banner_display: null,
        status: o.status,
        state,
        state_label: labelOf('states', state),
        paused_at: o.paused_at,
        review_remarks: o.status === 'Rejected' ? o.review_remarks : null,
        published_at: o.published_at,
        created_by: o.created_by,
        created_at: o.created_at,
        updated_at: o.updated_at,
        editable: ['Draft', 'Pending Review', 'Rejected'].includes(o.status) || (o.status === 'Released' && !!o.paused_at),
        warnings: occasionWarnings(o, all),
        seen_by: o.seen_by || 0,
        available_transitions: { ...(OCC_TRANSITIONS[o.status] || {}) },
    };
}

function seedOccasions() {
    const year = new Date().getFullYear();
    const at = (date, time = '00:00') => new Date(`${date}T${time}:00+08:00`).toISOString();
    const img = (id, url) => ({ id, url, mime: 'image/jpeg', width: 1080, height: 1080 });
    const popup = (title, body, extra = {}) => ({ title, body, image: null, image_from_banner: false, button_label: null, button_url: null, post_id: null, post_title: null, frequency: 'once', dismissal: 'seen', ...extra });
    const rows = [
        { name: 'Maligayang Kaarawan', type: 'birthday', trigger: 'birthday', status: 'Released', starts_at: null, ends_at: null, popup: popup('Maligayang kaarawan!', 'The Municipality of Pilar greets you on your birthday. Senior citizens may claim their birthday cake at the OSCA office within the month.', { image: img(9101, '/images/pilar/pilar_festival.jpg') }), seen_by: 412 },
        { name: 'Pasko sa Pilar ' + year, type: 'lgu_event', trigger: 'window', status: 'Released', starts_at: at(`${year}-12-16`), ends_at: at(`${year}-12-26`, '23:59'), popup: popup('Maligayang Pasko, Pilareño!', 'Join the Simbang Gabi at the Church of Our Lady of the Pillar and the Christmas lighting at the municipal plaza. The Municipal Hall is closed on December 24 and 25.', { image: img(9102, '/images/pilar/pilar-community.jpg'), frequency: 'daily' }), seen_by: 0 },
        { name: 'Parau Festival and Pista ni Nuestra Señora del Pilar', type: 'municipal_fiesta', trigger: 'annual', status: 'Released', starts_at: at(`${year}-10-01`), ends_at: at(`${year}-10-12`, '23:59'), popup: popup('Viva la Virgen del Pilar!', 'Happy Parau Festival (1–12 October)! See the schedule of the novena at the Church of Our Lady of the Pillar, the street dancing, the cultural nights at the municipal plaza, and the fiesta procession on 12 October.', { image: img(9103, '/images/pilar/pilar_event2.jpg'), button_label: 'See the schedule', button_url: 'https://pilar.gov.ph/fiesta' }), seen_by: 2318 },
        { name: 'Bagong Taon ' + (year + 1), type: 'national_holiday', trigger: 'window', status: 'Approved', starts_at: at(`${year}-12-31`), ends_at: at(`${year + 1}-01-01`, '23:59'), popup: popup('Manigong Bagong Taon!', 'Celebrate safely: no firecrackers inside the poblacion. Report injuries to the Pilar RHU or call the MDRRMO hotline.'), seen_by: 0 },
        { name: 'Brgy. Banuyo Fiesta', type: 'barangay_fiesta', trigger: 'window', status: 'Pending Review', starts_at: at(dayOffset(-18)), ends_at: at(dayOffset(-20), '23:59'), barangays: ['Banuyo'], popup: popup('Pista sa Banuyo', 'Join the barangay fiesta: basketball finals, a fluvial procession and a free medical mission at the barangay hall.'), seen_by: 0 },
        { name: 'Undas ' + year + ' paalala', type: 'national_holiday', trigger: 'window', status: 'Released', starts_at: at(`${year}-10-30`), ends_at: at(`${year}-11-02`, '23:59'), popup: popup('Undas reminders', 'Public cemetery hours are 5:00 AM to 10:00 PM. Bring water and an umbrella; no sharp objects and no liquor.', { frequency: 'daily' }), seen_by: 3104 },
        { name: 'Elderly Filipino Week', type: 'lgu_event', trigger: 'window', status: 'Released', starts_at: at(`${year}-10-01`), ends_at: at(`${year}-10-07`, '23:59'), sectors: ['senior'], popup: popup('Mabuhay ang ating mga lolo at lola!', 'Free check-ups at the RHU and the social pension payout schedule for the week, by barangay.'), seen_by: 688 },
        { name: '18-Day Campaign to End VAW', type: 'lgu_event', trigger: 'window', status: 'Released', starts_at: at(`${year}-11-25`), ends_at: at(`${year}-12-12`, '23:59'), sectors: ['solo_parent'], paused_at: daysAgo(1), popup: popup('VAW-free Pilar', 'Help is here: the MSWDO and the Women and Children Protection Desk of Pilar MPS are open 24/7. Call or walk in.', { dismissal: 'until_dismissed' }), seen_by: 145 },
        { name: 'Rizal Day', type: 'national_holiday', trigger: 'window', status: 'Draft', starts_at: at(`${year}-12-30`), ends_at: at(`${year}-12-30`, '23:59'), popup: popup('Rizal Day', 'The Municipal Hall is closed on December 30. Online services stay open.'), seen_by: 0 },
        { name: 'Christmas Bazaar at the Plaza', type: 'custom', trigger: 'window', status: 'Rejected', starts_at: at(dayOffset(-8)), ends_at: at(dayOffset(-20), '23:59'), review_remarks: 'Please add the vendor registration deadline and the contact number of the Market Supervisor before this is published.', popup: popup('Christmas Bazaar', 'Shop local at the plaza every weekend until Christmas.'), seen_by: 0 },
        { name: '165th Founding Anniversary of Pilar', type: 'lgu_event', trigger: 'window', status: 'Archived', starts_at: at(`${year}-08-06`), ends_at: at(`${year}-08-06`, '23:59'), popup: popup('Maligayang ika-165 na anibersaryo, Pilar!', 'Pilar was founded on 6 August 1861. Join the thanksgiving Mass at the Church of Our Lady of the Pillar and the program at the municipal plaza.', { image: img(9104, '/images/pilar/pilar_festival.jpg') }), seen_by: 1874 },
        { name: 'Nutrition Month ' + year, type: 'lgu_event', trigger: 'window', status: 'Archived', starts_at: at(`${year}-07-01`), ends_at: at(`${year}-07-31`, '23:59'), sectors: ['4ps'], popup: popup('Nutrition Month', 'Free weighing for children under five at your barangay health station this July.'), seen_by: 901 },
    ];
    return rows.map((o, i) => ({
        id: i + 1,
        description: null,
        barangays: [],
        sectors: [],
        paused_at: null,
        review_remarks: null,
        published_at: o.status === 'Released' ? daysAgo(20 + i) : null,
        created_by: pick(rng(i + 7), ['Paolo Reyes', 'Angeline Mercado', 'Juan Dela Cruz']),
        created_at: daysAgo(30 + i * 3),
        updated_at: daysAgo(2 + i),
        ...o,
    }));
}
const occasions = () => collection('occasions', seedOccasions);
const saveOccasions = () => persist('occasions');
const occasionById = (id) => occasions().find((o) => String(o.id) === String(id)) || fail(404, 'No such occasion.');

on('get', '/admin/occasions', ({ query }) => {
    const all = occasions();
    const counts = Object.fromEntries((OCC.states || []).map((s) => [s.key, 0]));
    const state = query.state || 'all';
    const q = String(query.q || '').trim().toLowerCase();
    const rows = [];
    [...all].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).forEach((o) => {
        if (q && !o.name.toLowerCase().includes(q)) return;
        const s = stateOf(o);
        counts[s] = (counts[s] || 0) + 1;
        if (state === 'all' ? s !== 'archived' : s === state) rows.push(occasionRow(o, all));
    });
    const out = page(rows, { page: query.page, per_page: query.per_page });
    out.meta.counts = counts;
    return out;
});
on('get', '/admin/occasions/audience', ({ query }) => {
    const list = (v) => (Array.isArray(v) ? v : (v ? String(v).split(',') : [])).filter(Boolean);
    const barangays = list(query.barangays ?? query['barangays[]']);
    const sectors = list(query.sectors ?? query['sectors[]']);
    return { data: { ...reachOf(barangays, sectors), summary: audienceSummary(barangays, sectors) } };
});
on('get', '/admin/occasions/:id', ({ params }) => one(occasionRow(occasionById(params.id))));

function occasionInput(body, o = null) {
    const errors = {};
    if (blank(body.name)) errors.name = ['Name the occasion.'];
    if (body.trigger !== 'birthday' && (!body.starts_at || !body.ends_at)) errors.starts_at = ['Choose the days it runs.'];
    if (body.starts_at && body.ends_at && new Date(body.ends_at) <= new Date(body.starts_at)) errors.ends_at = ['It must end after it starts.'];
    if (blank(body.popup_title)) errors.popup_title = ["Write the pop-up's title."];
    if (blank(body.popup_body)) errors.popup_body = ["Write the pop-up's message."];
    const keys = Object.keys(errors);
    if (keys.length) fail(422, errors[keys[0]][0], errors);
    let image = o?.popup?.image || null;
    if ('media_id' in body) image = body.media_id ? (image && image.id === body.media_id ? image : { id: body.media_id, url: '/images/pilar/pilar_festival.jpg', mime: 'image/jpeg', width: 1080, height: 1080 }) : null;
    if (body.picture_from_banner) image = { id: 9900 + (o?.id || 0), url: '/images/pilar/rectangle_sunset.jpg', mime: 'image/jpeg', width: 1800, height: 600 };
    return {
        name: String(body.name).trim(),
        description: body.description || null,
        type: body.type || 'custom',
        trigger: body.trigger || 'window',
        starts_at: body.starts_at || null,
        ends_at: body.ends_at || null,
        barangays: [...(body.barangays || [])],
        sectors: [...(body.sectors || [])],
        popup: {
            title: String(body.popup_title).trim(),
            body: String(body.popup_body).trim(),
            image,
            image_from_banner: !!body.picture_from_banner,
            button_label: body.popup_button_label || null,
            button_url: body.popup_button_url || null,
            post_id: body.popup_post_id || null,
            post_title: body.popup_post_id ? 'Balita post #' + body.popup_post_id : null,
            frequency: body.popup_frequency || 'once',
            dismissal: body.popup_dismissal || 'seen',
        },
        updated_at: nowIso(),
    };
}

on('post', '/admin/occasions', ({ body }) => {
    const list = occasions();
    const o = { id: list.reduce((m, x) => Math.max(m, x.id), 0) + 1, status: 'Draft', paused_at: null, review_remarks: null, published_at: null, created_by: me().name, created_at: nowIso(), seen_by: 0, ...occasionInput(body) };
    list.push(o);
    saveOccasions();
    return one(occasionRow(o));
});
on('put', '/admin/occasions/:id', ({ params, body }) => {
    const o = occasionById(params.id);
    if (!(['Draft', 'Pending Review', 'Rejected'].includes(o.status) || (o.status === 'Released' && o.paused_at))) fail(409, 'Pause it first, or make a copy: a running occasion cannot be edited.');
    Object.assign(o, occasionInput(body, o));
    saveOccasions();
    return one(occasionRow(o));
});
on('post', '/admin/occasions/:id/transition', ({ params, body }) => {
    const o = occasionById(params.id);
    const to = body.to;
    if (!OCC_TRANSITIONS[o.status]?.[to]) fail(409, `An occasion that is ${o.status} cannot move to ${to}.`);
    if (to === 'Rejected' && String(body.remarks || '').trim().length < 5) fail(422, 'Write what to change (at least 5 characters).', { remarks: ['Required.'] });
    o.status = to;
    o.review_remarks = to === 'Rejected' ? String(body.remarks).trim() : null;
    if (to === 'Released') {
        o.published_at = nowIso();
        o.paused_at = null;
    }
    o.updated_at = nowIso();
    saveOccasions();
    return one(occasionRow(o));
});
on('post', '/admin/occasions/:id/pause', ({ params }) => {
    const o = occasionById(params.id);
    if (o.status !== 'Released') fail(409, 'Only an activated occasion can be paused.');
    o.paused_at = nowIso();
    o.updated_at = nowIso();
    saveOccasions();
    return one(occasionRow(o));
});
on('post', '/admin/occasions/:id/resume', ({ params }) => {
    const o = occasionById(params.id);
    if (o.status !== 'Released' || !o.paused_at) fail(409, 'Only a paused occasion can be resumed.');
    o.paused_at = null;
    o.updated_at = nowIso();
    saveOccasions();
    return one(occasionRow(o));
});
on('post', '/admin/occasions/:id/duplicate', ({ params }) => {
    const list = occasions();
    const o = occasionById(params.id);
    const copy = { ...clone(o), id: list.reduce((m, x) => Math.max(m, x.id), 0) + 1, name: (o.name + ' (copy)').slice(0, 160), status: 'Draft', paused_at: null, review_remarks: null, published_at: null, created_by: me().name, created_at: nowIso(), updated_at: nowIso(), seen_by: 0 };
    list.push(copy);
    saveOccasions();
    return one(occasionRow(copy));
});

/* ----------------------------------- what the dashboards count (dashboard.js) */

/** The cases, as the Tulong queue lists them, for the dashboards' live counts. */
export function dashboardRequests() {
    return cases().map((c) => ({
        ...listRow(c),
        channel: c.imported_from ? 'import' : (c.filed?.channel || 'walk_in'),
        filed_by: c.filed?.filed_by_name || null,
        sex: c.sex || null,
        birthdate: c.applicant_birth_date || null,
        released: c.case?.released_at || null,
        amount: Number(c.case?.released_amount ?? c.case?.approved_amount ?? 0) || 0,
    }));
}

const STEP_WORDS = {
    'Initial Screening': 'Started the initial screening of a case',
    'Needs Requirements': 'Asked a client for a missing requirement',
    'For Approval': 'Assessed an assistance case',
    'Returned for Reassessment': 'Returned a case for reassessment',
    'Assistance Processing': 'Approved an assistance case',
    'Ready for Release': 'Readied assistance for release',
    Completed: 'Released assistance and closed a case',
    Rejected: 'Rejected an assistance request',
};

/** What staff did on the cases, newest first (the Overview's activity). */
export function dashboardActivity() {
    const out = [];
    cases().forEach((c) => {
        if (c.imported_from) return;
        (c.history || []).forEach((h) => {
            if (!STEP_WORDS[h.to] || !h.actor_name || h.actor_name === c.applicant) return;
            out.push({ action: 'request.status_changed', actor: h.actor_name, summary: STEP_WORDS[h.to], module: 'tulong', target: c.ref, at: h.at, office: c.office, barangay: c.barangay });
        });
    });
    return out;
}

/** Group sessions still to be held in the next seven days. */
export function dashboardSessionsThisWeek() {
    const from = today();
    const until = new Date();
    until.setDate(until.getDate() + 6);
    const to = ymd(until);
    return sessions().filter((s) => s.status === 'Scheduled' && s.date >= from && s.date <= to).length;
}
