// Demo backend: Communications (Balita, banners, events, blotter, the
// Facebook Page), the Feedback desk, Users and roles, offices and the
// Direktoryo, and Settings (general, branding, notifications, site content,
// system status, audit log, staff access).
//
// The personnel list and the roles are config/pilar_rbac.php (fixtures).
// Every list is seeded once, deterministically, and kept in localStorage by
// core.js; each change is written back and recorded in the audit log.
import { on, collection, persist, page, one, fail, find, nextId, rng, pick, int, daysAgo, dateOnly, person, BARANGAYS, fixtures } from '../core';

/* ====================================================================== */
/* Shared helpers                                                          */
/* ====================================================================== */

const IMG = '/images/pilar/';
const STOCK = ['rectangle_beach.jpg', 'rectangle_coconut.jpg', 'rectangle_ocean.jpg', 'rectangle_sunset.jpg', 'rectangle_trees.jpg', 'pilar-boats.jpg', 'pilar_festival.jpg'];
const SEAL = IMG + 'pilar-seal.png';
const ME_KEY = 'pilar_demo_v1:signed_in';
const TZ = 'Asia/Manila';
const CHUNK = 4 * 1024 * 1024;

const clone = (x) => JSON.parse(JSON.stringify(x));
const nowIso = () => new Date().toISOString();
/** YYYY-MM-DD in Manila, `n` days from today (negative = past). */
const dayOffset = (n = 0) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: TZ });
const today = () => dayOffset(0);
const manilaAt = (ymd, hm = '08:00') => new Date(`${ymd}T${hm}:00+08:00`).toISOString();
const isFuture = (iso) => !!iso && new Date(iso).getTime() > Date.now();
const year = () => Number(today().slice(0, 4));
const pad = (n, w = 4) => String(n).padStart(w, '0');
const list = (x) => ({ data: x });

const TRANSITIONS = {
    Draft: { 'Pending Review': 'review', Archived: 'archive' },
    'Pending Review': { Approved: 'approve', Rejected: 'reject', Draft: 'edit' },
    Approved: { Released: 'approve', Draft: 'edit', Archived: 'archive' },
    Released: { Archived: 'archive' },
    Rejected: { Draft: 'edit', Archived: 'archive' },
    Archived: {},
};
const movesFrom = (status) => ({ ...(TRANSITIONS[status] || {}) });
function checkMove(from, to, what) {
    if (!TRANSITIONS[from] || !(to in TRANSITIONS[from])) fail(422, `This ${what} cannot move from ${from} to ${to}.`, { to: [`Not allowed from ${from}.`] });
}

const ACCOUNTS = fixtures.pilar_rbac.accounts;
const RBAC_ROLES = fixtures.pilar_rbac.roles;
// The sitting officials (config/pilar.php officials); everyone else is fictional.
const MAYOR = fixtures.pilar?.officials?.mayor || 'Hon. Dennis A. Sy-Reyes';
const VICE_MAYOR = fixtures.pilar?.officials?.vice_mayor || 'Hon. Celso Y. Lao Jr.';
const MDRRMO_HOTLINE = (fixtures.pilar?.hotlines || []).find((h) => /MDRRMO/.test(h.office) && !/Province/.test(h.office))?.number || '0947-813-3933';
const CITIZENS = (fixtures.pilar_citizens?.accounts || []).map((c) => ({ account_no: c.id, name: c.fullName || `${c.firstName} ${c.lastName}`, barangay: c.barangay, mobile: c.mobile || null }));

/* ====================================================================== */
/* Personnel and roles (config/pilar_rbac.php)                             */
/* ====================================================================== */

const users = () => collection('admin_users', () => {
    const r = rng(701);
    return ACCOUNTS.map((a, i) => ({
        employee_id: a.id,
        name: a.name,
        email: a.email || `${a.id.toLowerCase()}@pilar.gov.ph`,
        role: a.roleKey,
        dept: a.dept,
        scope: a.scope,
        status: a.status,
        created_at: daysAgo(400 - i * 9, r),
        last_login_at: a.status === 'Approved' ? daysAgo(int(r, 0, 6), r) : null,
    }));
});

function me() {
    let id = null;
    try {
        id = localStorage.getItem(ME_KEY) || sessionStorage.getItem(ME_KEY);
    } catch {
        id = null;
    }
    const all = users();
    return all.find((u) => u.employee_id === id) || all[0];
}
const nameOf = (employeeId) => users().find((u) => u.employee_id === employeeId)?.name || 'Pilar LGU';

const roles = () => collection('admin_roles', () => RBAC_ROLES.map((role) => ({
    key: role.key,
    name: role.name,
    description: role.desc || null,
    icon: role.icon || 'shield',
    color: role.color || 'text-slate-600 bg-slate-100',
    editable: role.editable !== false,
    built_in: true,
    archived: false,
    permissions: clone(role.permissions || {}),
})));

function shapeRole(role) {
    const accounts = users().filter((u) => u.role === role.key && u.status !== 'Archived').length;
    const count = Object.values(role.permissions || {}).reduce((n, a) => n + a.length, 0);
    return {
        key: role.key, name: role.name, description: role.description, desc: role.description, icon: role.icon, color: role.color,
        editable: role.editable, built_in: role.built_in, accounts, permission_count: count, permissions: role.permissions,
        requires_mfa: ['super_admin', 'municipal_admin'].includes(role.key),
    };
}
const liveRoles = () => roles().filter((role) => !role.archived);
const grantMap = (triples = []) => {
    const out = {};
    (Array.isArray(triples) ? triples : []).forEach(({ submodule, action }) => {
        if (!submodule || !action) return;
        out[submodule] = out[submodule] || [];
        if (!out[submodule].includes(action)) out[submodule].push(action);
    });
    return out;
};

/* ====================================================================== */
/* Audit log                                                               */
/* ====================================================================== */

const audits = () => collection('admin_audit_logs', () => {
    const r = rng(907);
    const by = (id) => ACCOUNTS.find((a) => a.id === id);
    const rows = [
        [0.1, 'SA-001', 'identity', 'login.succeeded', 'personnel', 'SA-001', null, null, { ip: '10.12.0.21', device: 'Chrome on Windows' }],
        [0.3, 'DH-001', 'tulong', 'request.approved', 'tulong_request', 'TUL-2026-000418', { status: 'Under Review' }, { status: 'Approved', amount: 5000 }],
        [0.6, 'IO-001', 'communications', 'announcement.published', 'announcement', 'Social pension payout for indigent senior citizens', { status: 'Approved' }, { status: 'Released' }],
        [0.9, 'DH-002', 'dokyu', 'request.released', 'dokyu_request', 'DOK-2026-001207', { status: 'Approved' }, { status: 'Released' }],
        [1.2, 'BS-001', 'dokyu', 'request.approved', 'dokyu_request', 'DOK-2026-001199', { status: 'Under Review' }, { status: 'Approved' }],
        [1.5, 'MA-001', 'user_management', 'user.created', 'personnel', 'FD-001', null, { name: 'Angeline Mercado', role: 'front_desk', status: 'Pending Review' }],
        [1.8, 'SA-001', 'settings', 'settings.updated', 'setting', 'default_language', { value: 'Filipino' }, { value: 'English' }],
        [2.1, 'RO-001', 'payments', 'payment.recorded', 'payment', 'OR 4471903', null, { amount: 150, method: 'Cash' }],
        [2.6, 'DS-002', 'tulong', 'assessment.submitted', 'tulong_request', 'TUL-2026-000421', null, { recommended_amount: 3000 }],
        [3.0, 'IO-001', 'communications', 'event.published', 'event', 'Medical and Dental Mission', { status: 'Approved' }, { status: 'Released' }],
        [3.4, 'SA-001', 'user_management', 'role.permissions_updated', 'role', 'front_desk', { granted: 41 }, { granted: 44 }],
        [4.0, 'BS-003', 'sakuna', 'incident.reported', 'incident', 'INC-2026-00087', null, { type: 'Flooding', barangay: 'Calongay' }],
        [4.4, 'DH-003', 'tulong', 'request.rejected', 'tulong_request', 'TUL-2026-000399', { status: 'Under Review' }, { status: 'Rejected', remarks: 'Medical abstract is older than 3 months.' }],
        [5.1, 'MA-001', 'communications', 'banner.transitioned', 'banner', 'Tulong Assistance Programs Now Open', { status: 'Approved' }, { status: 'Released' }],
        [5.7, 'FD-003', 'appointments', 'appointment.checked_in', 'appointment', 'APT-2026-00342', null, { checked_in: true }],
        [6.2, 'SA-001', 'settings', 'office.created', 'office', 'Municipal Tourism Office', null, { name: 'Municipal Tourism Office', short: 'Tourism' }],
        [7.0, 'DH-002', 'dokyu', 'request.returned', 'dokyu_request', 'DOK-2026-001150', { status: 'Under Review' }, { status: 'Returned', remarks: 'Please upload a clearer copy of the PSA birth certificate.' }],
        [8.3, 'IO-001', 'settings', 'site_content.published', 'site_content', 'faqs', { version: 1 }, { version: 2 }],
        [9.1, 'RO-002', 'constituents', 'resident.updated', 'resident', 'Lourdes household 0142', { purok: 'Purok 3' }, { purok: 'Purok 4' }],
        [10.4, 'SA-001', 'user_management', 'user.archived', 'personnel', 'DS-001', { status: 'Approved' }, { status: 'Archived' }],
        [11.2, 'DH-001', 'tulong', 'payout.scheduled', 'tulong_session', 'Social pension payout, Q4', null, { venue: 'LGU Complex, Calongay', slots: 320 }],
        [12.8, 'MA-001', 'reports', 'report.exported', 'report', 'Monthly Dokyu summary', null, null, { format: 'pdf', rows: 386 }],
        [14.0, 'SA-001', 'settings', 'branding.published', 'branding', 'version 2', { theme: 'Navy' }, { theme: 'Brand Blue' }],
        [16.5, 'IO-001', 'communications', 'facebook.connected', 'integration', 'Facebook Page', null, { page_name: 'Pilar Municipal Information Office' }],
        [19.0, 'SA-001', 'settings', 'catalog.service_updated', 'service', 'barangay_clearance', { fee: 50 }, { fee: 75 }],
        [22.0, 'DH-003', 'communications', 'announcement.submitted', 'announcement', 'Rabies awareness month', { status: 'Draft' }, { status: 'Pending Review' }],
    ];
    return rows.map(([days, actor, module, action, targetType, target, before, after, context], i) => {
        const a = by(actor);
        return {
            id: rows.length - i,
            user: a.name, actor_type: 'personnel', role: a.roleKey, scope: a.scope,
            module, action, target_type: targetType, target, before, after, context: context || null,
            row_count: context?.rows ?? null,
            time: new Date(Date.now() - days * 86400000 - int(r, 0, 3600) * 1000).toISOString(),
        };
    });
});

function audit(module, action, targetType, target, before = null, after = null, context = null) {
    const rows = audits();
    const u = me();
    rows.unshift({
        id: nextId(rows), user: u.name, actor_type: 'personnel', role: u.role, scope: u.scope,
        module, action, target_type: targetType, target: target == null ? null : String(target),
        before, after, context, row_count: null, time: nowIso(),
    });
    persist('admin_audit_logs');
}

function auditFilter(query) {
    const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';
    const low = (v) => String(v ?? '').toLowerCase();
    return audits()
        .filter((row) => !has(query.actor) || low(row.user).includes(low(query.actor)))
        .filter((row) => !has(query.target) || low(row.target).includes(low(query.target)))
        .filter((row) => !has(query.target_id) || low(row.target) === low(query.target_id))
        .filter((row) => !has(query.target_type) || row.target_type === query.target_type)
        .filter((row) => !has(query.module) || row.module === query.module)
        .filter((row) => !has(query.action) || row.action === query.action)
        .filter((row) => !has(query.from) || row.time.slice(0, 10) >= String(query.from).slice(0, 10))
        .filter((row) => !has(query.to) || row.time.slice(0, 10) <= String(query.to).slice(0, 10))
        .sort((a, b) => (a.time < b.time ? 1 : -1));
}

on('get', '/admin/audit-logs/export', ({ query }) => {
    const cell = (v) => {
        let s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = auditFilter(query).map((r) => [r.time, r.user, r.role, r.scope, r.module, r.action, [r.target_type, r.target].filter(Boolean).join(' · '), r.before, r.after, r.row_count]);
    return [['Time', 'Person', 'Role', 'Scope', 'Module', 'Action', 'Record', 'Before', 'After', 'Rows'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
});
on('get', '/admin/audit-logs', ({ query }) => {
    const res = page(auditFilter(query), { page: query.page, per_page: query.per_page || 50 });
    res.meta.page = res.meta.current_page;
    return res;
});

/* ====================================================================== */
/* Balita media (uploads go through /admin/balita/uploads)                 */
/* ====================================================================== */

const media = () => collection('admin_balita_media', () => STOCK.map((file, i) => ({
    id: i + 1, kind: 'image', file, url: IMG + file, poster_url: null, mime: 'image/jpeg',
    width: 1600, height: 900, duration_ms: null, ready: true, watermarked: false, created_at: daysAgo(420 - i),
})));
const stockId = (file) => (STOCK.includes(file) ? STOCK.indexOf(file) + 1 : 1);
// Uploaded this page view: the real picture, until the page is reloaded
// (a blob cannot be kept in localStorage; after a reload a stock photo shows).
const sessionUrls = new Map();
const uploads = new Map();

function mediaRow(id) {
    const m = media().find((x) => String(x.id) === String(id));
    if (!m) return null;
    const { file, ...row } = m;
    const live = sessionUrls.get(String(m.id));
    if (live) return { ...row, url: live.url, poster_url: live.poster || row.poster_url };
    if (row.kind === 'video') return { ...row, kind: 'image', url: IMG + file, poster_url: null, duration_ms: null, mime: 'image/jpeg' };
    return row;
}
const mediaRows = (ids = []) => (ids || []).map(mediaRow).filter(Boolean);

const watermark = () => collection('admin_balita_watermark', () => ({ enabled: true, mark: 'seal', size: 'medium', updated_by: 'Paolo Reyes', updated_at: daysAgo(30) }));

on('get', '/admin/balita/watermark', () => {
    const w = watermark();
    return one({ enabled: w.enabled, mark: w.mark, size: w.size, seal_url: SEAL, updated_by: w.updated_by, updated_at: w.updated_at });
});
on('put', '/admin/balita/watermark', ({ body }) => {
    const w = watermark();
    const before = { enabled: w.enabled, mark: w.mark, size: w.size };
    if (typeof body.enabled === 'boolean') w.enabled = body.enabled;
    if (['seal', 'wordmark'].includes(body.mark)) w.mark = body.mark;
    if (['small', 'medium', 'large'].includes(body.size)) w.size = body.size;
    w.updated_by = me().name;
    w.updated_at = nowIso();
    persist('admin_balita_watermark');
    audit('communications', 'balita.watermark_updated', 'setting', 'watermark', before, { enabled: w.enabled, mark: w.mark, size: w.size });
    return one({ enabled: w.enabled, mark: w.mark, size: w.size, seal_url: SEAL });
});

on('post', '/admin/balita/uploads', ({ body }) => {
    const id = 'up-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    uploads.set(id, { id, name: body.name || 'upload', size: Number(body.size) || 0, kind: body.kind === 'video' ? 'video' : 'image', received: 0, parts: [] });
    return one({ id, status: 'open', chunk_bytes: CHUNK, received_bytes: 0 });
});
on('get', '/admin/balita/uploads/:id', ({ params }) => {
    const u = uploads.get(params.id);
    if (!u) fail(404, 'This upload has expired. Start it again.');
    return one({ id: u.id, status: 'open', chunk_bytes: CHUNK, received_bytes: u.received });
});
on('post', '/admin/balita/uploads/:id/chunk', ({ params, body, config }) => {
    const u = uploads.get(params.id);
    if (!u) fail(404, 'This upload has expired. Start it again.');
    const chunk = typeof FormData !== 'undefined' && config.data instanceof FormData ? config.data.get('chunk') : null;
    if (chunk && typeof Blob !== 'undefined' && chunk instanceof Blob) u.parts.push(chunk);
    u.received += chunk?.size ?? body.chunk?.size ?? 0;
    return one({ id: u.id, received_bytes: u.received });
});
on('post', '/admin/balita/uploads/:id/complete', ({ params, body, config }) => {
    const u = uploads.get(params.id);
    if (!u) fail(404, 'This upload has expired. Start it again.');
    const rows = media();
    const id = nextId(rows);
    const file = STOCK[(id - 1) % STOCK.length];
    rows.push({
        id, kind: u.kind, file, url: IMG + file, poster_url: null, mime: u.kind === 'video' ? 'video/mp4' : 'image/jpeg',
        width: Number(body.width) || null, height: Number(body.height) || null, duration_ms: Number(body.duration_ms) || null,
        ready: true, watermarked: u.kind === 'image' && watermark().enabled, created_at: nowIso(),
    });
    persist('admin_balita_media');
    try {
        const form = typeof FormData !== 'undefined' && config.data instanceof FormData ? config.data : null;
        const poster = form?.get('poster');
        if (u.parts.length) {
            sessionUrls.set(String(id), {
                url: URL.createObjectURL(new Blob(u.parts, { type: u.parts[0].type || (u.kind === 'video' ? 'video/mp4' : 'image/jpeg') })),
                poster: poster instanceof Blob ? URL.createObjectURL(poster) : null,
            });
        }
    } catch {
        // No object URLs here: the stock photo stands in.
    }
    uploads.delete(params.id);
    return one(mediaRow(id));
});
on('delete', '/admin/balita/media/:id', ({ params }) => one({ id: Number(params.id) || params.id, deleted: true }));

/* ====================================================================== */
/* Facebook Page                                                           */
/* ====================================================================== */

const facebook = () => collection('admin_facebook', () => ({
    connected: true, page_id: '100094000012345', page_name: 'Pilar Municipal Information Office', page_link: null,
    connected_by_name: 'Paolo Reyes', connected_at: daysAgo(17, rng(5)), auto_post: true, default_share: 'municipal',
    status: 'ok', last_error: null, last_checked_at: daysAgo(0, rng(6)),
}));
const fbView = () => {
    const f = facebook();
    return { ...f, connected: !!f.connected && !!f.page_id };
};

on('get', '/admin/integrations/facebook', () => one(fbView()));
on('put', '/admin/integrations/facebook', ({ body }) => {
    const pageId = String(body.page_id || '').trim();
    if (!/^\d{5,20}$/.test(pageId)) fail(422, 'Enter the Page ID: the number in the Page’s About section.', { page_id: ['The Page ID is a number.'] });
    if (String(body.access_token || '').trim().length < 20) fail(422, 'The Page access token looks too short.', { access_token: ['Paste the whole Page access token.'] });
    Object.assign(facebook(), {
        connected: true, page_id: pageId, page_name: 'Pilar Municipal Information Office', page_link: null,
        connected_by_name: me().name, connected_at: nowIso(), status: 'ok', last_error: null, last_checked_at: nowIso(),
    });
    persist('admin_facebook');
    audit('communications', 'facebook.connected', 'integration', 'Facebook Page', null, { page_id: pageId });
    return one(fbView());
});
on('patch', '/admin/integrations/facebook', ({ body }) => {
    const f = facebook();
    const before = { auto_post: f.auto_post, default_share: f.default_share };
    if (typeof body.auto_post === 'boolean') f.auto_post = body.auto_post;
    if (['municipal', 'all', 'none'].includes(body.default_share)) f.default_share = body.default_share;
    persist('admin_facebook');
    audit('communications', 'facebook.settings_updated', 'integration', 'Facebook Page', before, { auto_post: f.auto_post, default_share: f.default_share });
    return one(fbView());
});
on('post', '/admin/integrations/facebook/check', () => {
    const f = facebook();
    if (!f.page_id) fail(422, 'No Facebook Page is connected.');
    Object.assign(f, { status: 'ok', last_error: null, last_checked_at: nowIso() });
    persist('admin_facebook');
    return one(fbView());
});
on('delete', '/admin/integrations/facebook', () => {
    Object.assign(facebook(), { connected: false, page_id: '', page_name: '', page_link: null, connected_by_name: '', connected_at: null, status: 'ok', last_error: null });
    persist('admin_facebook');
    audit('communications', 'facebook.disconnected', 'integration', 'Facebook Page');
    return one({ connected: false });
});

/* ====================================================================== */
/* Balita (announcements): Draft -> Pending Review -> Approved -> Released  */
/* ====================================================================== */

const COMMENT_POOL = [
    'Salamat po sa paalala!', 'Dios mabalos po sa LGU Pilar.', 'Anong oras po magsisimula?', 'Pwede po ba ang walk-in?',
    'Ang ganda po ng programa, sana tuloy-tuloy.', 'Saan po ang venue sa Brgy. namin?', 'Noted po, ishare ko sa grupo namin.',
    'Kailangan po ba ng ID?', 'Thank you po, very helpful.', 'Sana po may schedule din para sa mga taga-isla.',
    'Ingat po tayong lahat.', 'Salamat po Mayor at sa mga staff!',
];

const ANNOUNCEMENTS = [
    // [status, category, title, body, author, barangay, days ago, images, extra]
    ['Released', 'Advisory', 'Typhoon preparedness: pre-emptive evacuation for coastal barangays',
        'The MDRRMO advises families in low-lying and coastal puroks to prepare go-bags and be ready for pre-emptive evacuation once Signal No. 2 is raised over Sorsogon. Evacuation centers are open at Pilar I Central School (Dao), Pilar II Central School (Putiao) and in every barangay hall. Fishing boats are asked to stay ashore until the advisory is lifted. For rescue, call the MDRRMO hotline ' + MDRRMO_HOTLINE + '.',
        'IO-001', null, 2, ['rectangle_ocean.jpg'], { likes: 318, shares: 141 }],
    ['Released', 'Public Service', 'Social pension payout for indigent senior citizens',
        'The MSWDO will release the social pension of indigent senior citizens this week at the LGU Complex in Barangay Calongay, by barangay schedule posted at each barangay hall. Bring your Senior Citizen ID or any valid ID. Authorized representatives must bring an authorization letter and the senior citizen’s ID.',
        'DH-001', null, 4, ['rectangle_coconut.jpg'], { likes: 206, shares: 77 }],
    ['Released', 'Health', 'Libreng bakuna: supplemental immunization for children 0 to 59 months',
        'Ang Municipal Health Office at RHU Pilar (LGU Complex, Calongay) ay magsasagawa ng house-to-house at fixed-post na bakuna kontra Measles-Rubella at Polio. Libre ito para sa lahat ng batang 0 hanggang 59 buwan. Dalhin ang baby book o immunization card.',
        'DH-003', null, 6, ['rectangle_trees.jpg'], { likes: 154, shares: 63 }],
    ['Released', 'Public Service', 'Iskolar ng Bayan: applications open for the second semester',
        'Graduating senior high school students and college students from Pilar may apply for the municipal educational assistance program. Requirements: certificate of enrollment or registration, latest grades, barangay certificate of residency, and a certificate of indigency. Submit at the MSWDO or apply through Tulong.',
        'IO-001', null, 9, ['rectangle_sunset.jpg'], { likes: 233, shares: 98 }],
    ['Released', 'Advisory', 'Gale warning: small fishing boats advised not to sail',
        'PAGASA has raised a gale warning over the seaboards of Sorsogon. Fisherfolk with small motorized and non-motorized bancas are advised not to go out to sea until the warning is lifted. Sea trips from Pilar Port to Masbate City and Mobo are suspended. The Coast Guard and MDRRMO are monitoring Pilar Bay and the coastline.',
        'IO-001', null, 11, ['pilar-boats.jpg'], { likes: 97, shares: 58, fbFailed: true }],
    ['Released', 'Livelihood', 'Fisherfolk registration (FishR) and boat engine distribution',
        'The Municipal Agriculture Office is updating the FishR registry. Registered fisherfolk may qualify for the distribution of marine engines and fishing gear from the provincial and national government. Bring a valid ID and your barangay certificate to the MAO, Municipal Hall.',
        'MA-001', null, 14, ['pilar-boats.jpg', 'rectangle_beach.jpg'], { likes: 121, shares: 40 }],
    ['Released', 'Governance', 'Business permit renewal: Business One-Stop Shop at the Municipal Hall',
        'The Business Permits and Licensing Office will open the Business One-Stop Shop for the renewal of business permits. Treasurer, Assessor, BFP and Sanitary desks will be in one place at the Municipal Hall lobby. Renewal without surcharge until the 20th of January.',
        'MA-001', null, 16, ['rectangle_sunset.jpg'], { likes: 64, shares: 22 }],
    ['Released', 'Health', 'Barangay Calongay: free blood pressure and blood sugar screening',
        'Every Wednesday morning, the Barangay Health Station of Calongay offers free blood pressure and blood sugar screening for adults. Fasting is required for the blood sugar test.',
        'BS-003', 'Calongay', 18, ['rectangle_coconut.jpg'], { likes: 45, shares: 9 }],
    ['Released', 'Community', 'Barangay Lourdes coastal clean-up this Saturday',
        'Join the barangay coastal clean-up along the Pilar Bay shoreline of Lourdes, 6:00 AM, assembly at the barangay hall. Bring gloves and sacks; snacks will be served. Students may log community service hours.',
        'BS-002', 'Lourdes', 21, ['rectangle_beach.jpg'], { likes: 58, shares: 14 }],
    ['Released', 'Advisory', 'Road repair along the national highway: one-lane traffic',
        'Road concreting along the national highway between Brgy. Dao and Brgy. Calongay continues. Expect one-lane traffic from 7:00 AM to 5:00 PM. Motorists are asked to follow the flag persons and to slow down near the work area.',
        'IO-001', null, 25, ['rectangle_trees.jpg'], { likes: 39, shares: 26 }],
    ['Released', 'Community', 'Salamat sa isang masayang Parau Festival at Pista ni Nuestra Señora del Pilar!',
        'Maraming salamat sa lahat ng nakiisa sa Parau Festival (Oktubre 1–12) at sa Kapistahan ng Our Lady of the Pillar noong Oktubre 12: sa mga barangay na sumali sa street dancing, sa parokya ng Our Lady of the Pillar, sa mga vendor ng trade fair sa municipal plaza, at sa ating PNP, BFP at MDRRMO na nagbantay sa kaligtasan ng lahat. Hanggang sa susunod na taon!',
        'IO-001', null, 49, ['pilar_festival.jpg', 'rectangle_sunset.jpg', 'rectangle_beach.jpg'], { likes: 512, shares: 167 }],
    ['Approved', 'Community', 'Christmas tree lighting at the Municipal Plaza',
        'Everyone is invited to the lighting of the municipal Christmas tree at the Municipal Plaza. Program starts at 6:00 PM with performances from our schools and barangays.',
        'IO-001', null, 1, ['rectangle_sunset.jpg'], { schedule: 3 }],
    ['Pending Review', 'Health', 'Rabies awareness: free anti-rabies vaccination for dogs and cats',
        'The Municipal Agriculture Office and the Municipal Health Office will hold free anti-rabies vaccination for dogs and cats, three months old and above, in all barangays. Pet owners are reminded to keep their pets leashed.',
        'DH-003', null, 1, ['rectangle_trees.jpg'], {}],
    ['Pending Review', 'Public Service', 'AICS payout schedule for approved beneficiaries',
        'Approved beneficiaries of the Assistance to Individuals in Crisis Situation (AICS) may claim their assistance at the MSWDO office. Please bring the claim stub and one valid ID. Schedules are by barangay.',
        'DS-002', null, 0, [], {}],
    ['Pending Review', 'Governance', 'Barangay Dao: barangay assembly day',
        'All residents of Barangay Dao are invited to the barangay assembly at the barangay covered court, 2:00 PM. Agenda: the barangay financial report and the barangay development plan.',
        'BS-001', 'Dao', 0, [], {}],
    ['Draft', 'Public Service', 'Civil registry: free late registration of birth',
        'The Office of the Municipal Civil Registrar will hold a free late registration of birth for unregistered residents. Requirements will be posted soon.',
        'DH-002', null, 0, [], {}],
    ['Draft', 'Public Service', 'Senior citizen ID validation in the barangays',
        'The OSCA and the MSWDO will visit the barangays to validate and replace damaged senior citizen IDs. Schedule to follow.',
        'IO-001', null, 2, ['rectangle_coconut.jpg'], {}],
    ['Rejected', 'Advisory', 'Price freeze on basic goods',
        'A price freeze on basic necessities is in effect in Pilar. Report overpricing to the Municipal Hall.',
        'DS-002', null, 3, [], { remarks: 'Please cite the DTI order and its effective dates, and the hotline for complaints, before this goes out.' }],
    ['Archived', 'Advisory', 'Class suspension: all levels, public and private',
        'Classes at all levels, public and private, are suspended today in Pilar due to the tropical depression. Stay indoors and monitor official announcements.',
        'IO-001', null, 38, ['rectangle_ocean.jpg'], { likes: 402, shares: 210 }],
    ['Archived', 'Community', 'Ika-165 na Anibersaryo ng Pagkakatatag ng Pilar',
        'Ipinagdiriwang ng Bayan ng Pilar ang ika-165 na anibersaryo ng pagkakatatag nito noong Agosto 6, 1861. Inaanyayahan ang lahat sa misa ng pasasalamat sa Church of Our Lady of the Pillar, 7:00 AM, at sa programa sa municipal plaza kasunod ng civic parade ng mga barangay at paaralan.',
        'IO-001', null, 118, ['pilar_festival.jpg', 'rectangle_sunset.jpg'], { likes: 389, shares: 121 }],
    ['Archived', 'Health', 'Summer swimming safety reminder',
        'Parents are reminded to watch over their children at the beach, along Pilar Bay and at the Putiao River. Lifeguards are posted on weekends at the public beach areas.',
        'IO-001', null, 190, ['rectangle_beach.jpg'], { likes: 88, shares: 12 }],
];

const announcements = () => collection('admin_announcements', () => {
    const r = rng(1201);
    return ANNOUNCEMENTS.map(([status, category, title, body, author, barangay, days, images, extra], i) => {
        const created = daysAgo(days + int(r, 1, 3), r);
        const published = ['Released', 'Archived'].includes(status) ? daysAgo(days, r) : null;
        const publishAt = extra.schedule ? manilaAt(dayOffset(extra.schedule), '18:00') : null;
        const municipal = !barangay;
        let fb = null;
        if (status === 'Released' && municipal) {
            fb = extra.fbFailed
                ? { share: true, status: 'failed', permalink: null, error: 'Facebook did not accept the post: the Page token had expired. Post it again.', posted_at: null }
                : { share: true, status: 'posted', permalink: null, error: null, posted_at: published };
        } else if (status === 'Approved' && municipal) {
            fb = { share: true, status: null, permalink: null, error: null, posted_at: null };
        }
        return {
            id: i + 1, title, body, category, barangay, official: true,
            author: nameOf(author), author_id: author, status,
            created_at: created, published_at: published, publish_at: publishAt,
            likes: extra.likes ?? 0, shares: extra.shares ?? 0,
            review_remarks: extra.remarks || null,
            media_ids: images.map(stockId),
            event: null, facebook: fb, archived_at: status === 'Archived' ? daysAgo(Math.max(0, days - 7), r) : null,
        };
    });
});

const comments = () => collection('admin_balita_comments', () => {
    const r = rng(1301);
    const rows = [];
    announcements().filter((a) => ['Released', 'Archived'].includes(a.status)).forEach((a) => {
        const n = int(r, 0, 4);
        for (let k = 0; k < n; k += 1) {
            const c = CITIZENS.length ? pick(r, CITIZENS) : { name: person(r).name };
            rows.push({
                id: rows.length + 1, kind: 'announcements', parent_id: a.id, author: c.name, body: pick(r, COMMENT_POOL),
                created_at: new Date(new Date(a.published_at).getTime() + int(r, 10, 2000) * 60000).toISOString(),
                hidden: false, hidden_by: null, hidden_reason: null,
            });
        }
    });
    rows.push({ id: rows.length + 1, kind: 'announcements', parent_id: 1, author: 'Anonymous Bicolano', body: 'Puro kayo anunsyo, wala namang ginagawa! [link removed]', created_at: daysAgo(1, r), hidden: true, hidden_by: 'Paolo Reyes', hidden_reason: 'Spam link' });
    return rows;
});

/** An approved post whose time has come goes out, as the server's scheduler would. */
function releaseDue() {
    let changed = false;
    announcements().forEach((a) => {
        if (a.status === 'Approved' && a.publish_at && !isFuture(a.publish_at)) {
            a.status = 'Released';
            a.published_at = a.publish_at;
            shareOnFacebook(a);
            changed = true;
        }
    });
    if (changed) persist('admin_announcements');
}

function shareOnFacebook(a) {
    const f = fbView();
    const share = typeof a.facebook?.share === 'boolean'
        ? a.facebook.share
        : f.default_share === 'all' || (f.default_share === 'municipal' && !a.barangay);
    if (!f.connected || !f.auto_post || !share) {
        a.facebook = { share, status: null, permalink: null, error: null, posted_at: null };
        return;
    }
    a.facebook = { share: true, status: 'posted', permalink: null, error: null, posted_at: nowIso() };
}

function shapeAnnouncement(a) {
    const mine = a.author_id === me().employee_id;
    return {
        id: a.id, title: a.title, body: a.body, category: a.category, barangay: a.barangay || null, official: a.official !== false,
        author: a.author, mine, can_change: true, status: a.status,
        published_at: a.published_at, likes: a.likes || 0, shares: a.shares || 0,
        comments_count: comments().filter((c) => c.kind === 'announcements' && c.parent_id === a.id && !c.hidden).length,
        review_remarks: a.status === 'Rejected' ? a.review_remarks : null,
        media: mediaRows(a.media_ids), created_at: a.created_at, publish_at: a.publish_at,
        scheduled: a.status === 'Approved' && isFuture(a.publish_at),
        event: a.event || null,
        available_transitions: movesFrom(a.status),
        facebook: a.facebook || { share: null, status: null, permalink: null, error: null, posted_at: null },
    };
}
const sortedPosts = () => [...announcements()].sort((x, y) => ((y.published_at || y.created_at) > (x.published_at || x.created_at) ? 1 : -1));
const findPost = (id) => announcements().find((a) => String(a.id) === String(id)) || fail(404, 'Announcement not found.');

function applyPostChanges(a, body) {
    ['title', 'body', 'category'].forEach((k) => {
        if (typeof body[k] === 'string' && body[k].trim()) a[k] = body[k].trim();
    });
    if ('barangay' in body) a.barangay = body.barangay || null;
    if (Array.isArray(body.media_ids)) a.media_ids = body.media_ids.map(Number).filter((id) => media().some((m) => m.id === id));
    if ('publish_at' in body) a.publish_at = body.publish_at || null;
    if (typeof body.facebook_share === 'boolean') a.facebook = { ...(a.facebook || { status: null, permalink: null, error: null, posted_at: null }), share: body.facebook_share };
}

on('get', '/admin/announcements/summary', () => {
    releaseDue();
    const all = announcements();
    const n = (s) => all.filter((a) => a.status === s).length;
    return one({
        published: n('Released'), pending_review: n('Pending Review'), drafts: n('Draft'), sent_back: n('Rejected'),
        scheduled: all.filter((a) => a.status === 'Approved' && isFuture(a.publish_at)).length,
    });
});
on('get', '/admin/announcements', ({ query }) => {
    releaseDue();
    return page(sortedPosts().map(shapeAnnouncement), query);
});
on('get', '/admin/announcements/:id', ({ params }) => one(shapeAnnouncement(findPost(params.id))));
on('post', '/admin/announcements', ({ body }) => {
    const errors = {};
    if (!String(body.title || '').trim()) errors.title = ['Give the post a title.'];
    if (!String(body.body || '').trim()) errors.body = ['Write what residents should know.'];
    if (body.publish_at && !isFuture(body.publish_at)) errors.publish_at = ['Choose a time that is still to come.'];
    if (Object.keys(errors).length) fail(422, Object.values(errors)[0][0], errors);
    const rows = announcements();
    const u = me();
    const a = {
        id: nextId(rows), title: '', body: '', category: 'Community', barangay: null, official: true,
        author: u.name, author_id: u.employee_id, status: 'Draft', created_at: nowIso(), published_at: null, publish_at: null,
        likes: 0, shares: 0, review_remarks: null, media_ids: [], event: null, facebook: null, archived_at: null,
    };
    applyPostChanges(a, body);
    rows.push(a);
    persist('admin_announcements');
    audit('communications', 'announcement.created', 'announcement', a.title, null, { status: 'Draft', category: a.category });
    return one(shapeAnnouncement(a));
});
on('put', '/admin/announcements/:id', ({ params, body }) => {
    const a = findPost(params.id);
    if (!['Draft', 'Pending Review', 'Rejected', 'Approved'].includes(a.status)) fail(422, 'A published or archived post cannot be edited.');
    const before = { title: a.title, category: a.category, barangay: a.barangay };
    applyPostChanges(a, body);
    persist('admin_announcements');
    audit('communications', 'announcement.updated', 'announcement', a.title, before, { title: a.title, category: a.category, barangay: a.barangay });
    return one(shapeAnnouncement(a));
});
on('post', '/admin/announcements/:id/transition', ({ params, body }) => {
    const a = findPost(params.id);
    const to = body.to;
    checkMove(a.status, to, 'post');
    if (to === 'Rejected' && !String(body.remarks || '').trim()) fail(422, 'Say why it is sent back.', { remarks: ['Required when sending back.'] });
    const from = a.status;
    a.status = to;
    if (to === 'Rejected') a.review_remarks = String(body.remarks).trim();
    if (to === 'Draft') a.review_remarks = from === 'Rejected' ? a.review_remarks : null;
    if (to === 'Released') {
        a.published_at = nowIso();
        a.publish_at = a.publish_at && isFuture(a.publish_at) ? null : a.publish_at;
        shareOnFacebook(a);
    }
    if (to === 'Approved' && a.publish_at && !isFuture(a.publish_at)) a.publish_at = null;
    if (to === 'Archived') {
        a.archived_at = nowIso();
        if (body.remove_from_facebook && a.facebook) a.facebook = { ...a.facebook, status: null, permalink: null, posted_at: null };
    }
    persist('admin_announcements');
    audit('communications', 'announcement.transitioned', 'announcement', a.title, { status: from }, { status: to }, body.remarks ? { remarks: body.remarks } : null);
    return one(shapeAnnouncement(a));
});
on('post', '/admin/announcements/:id/duplicate', ({ params }) => {
    const src = findPost(params.id);
    const rows = announcements();
    const u = me();
    const a = {
        ...clone(src), id: nextId(rows), status: 'Draft', author: u.name, author_id: u.employee_id, created_at: nowIso(),
        published_at: null, publish_at: null, likes: 0, shares: 0, review_remarks: null, event: null, archived_at: null,
        facebook: src.facebook ? { share: src.facebook.share, status: null, permalink: null, error: null, posted_at: null } : null,
    };
    rows.push(a);
    persist('admin_announcements');
    audit('communications', 'announcement.duplicated', 'announcement', a.title, null, { from_id: src.id });
    return one(shapeAnnouncement(a));
});
on('post', '/admin/announcements/:id/facebook', ({ params }) => {
    const a = findPost(params.id);
    const f = fbView();
    if (!f.connected) fail(422, 'No Facebook Page is connected.');
    if (a.status !== 'Released') fail(422, 'Only a published post can go to Facebook.');
    a.facebook = { share: true, status: 'posted', permalink: null, error: null, posted_at: nowIso() };
    persist('admin_announcements');
    audit('communications', 'facebook.posted', 'announcement', a.title);
    return one({ facebook: a.facebook });
});

// Comments on a post, for the officers who moderate them.
const commentRow = (c) => ({ id: c.id, author: c.author, body: c.body, created_at: c.created_at, hidden: c.hidden, hidden_by: c.hidden_by, hidden_reason: c.hidden_reason });
const findComment = (kind, id, commentId) => comments().find((c) => c.kind === kind && String(c.parent_id) === String(id) && String(c.id) === String(commentId)) || fail(404, 'Comment not found.');
on('get', '/admin/balita/:kind/:id/comments', ({ params, query }) => page(
    comments().filter((c) => c.kind === params.kind && String(c.parent_id) === String(params.id)).sort((a, b) => (a.created_at > b.created_at ? 1 : -1)).map(commentRow),
    { page: query.page, per_page: query.per_page },
));
on('post', '/admin/balita/:kind/:id/comments/:comment/hide', ({ params, body }) => {
    const c = findComment(params.kind, params.id, params.comment);
    Object.assign(c, { hidden: true, hidden_by: me().name, hidden_reason: String(body.reason || '').trim() || null });
    persist('admin_balita_comments');
    audit('communications', 'comment.hidden', 'comment', c.id, { hidden: false }, { hidden: true }, { reason: c.hidden_reason });
    return one(commentRow(c));
});
on('post', '/admin/balita/:kind/:id/comments/:comment/restore', ({ params }) => {
    const c = findComment(params.kind, params.id, params.comment);
    Object.assign(c, { hidden: false, hidden_by: null, hidden_reason: null });
    persist('admin_balita_comments');
    audit('communications', 'comment.restored', 'comment', c.id, { hidden: true }, { hidden: false });
    return one(commentRow(c));
});

// What residents read: published posts only.
on('get', '/announcements', ({ query }) => {
    releaseDue();
    const rows = sortedPosts().filter((a) => a.status === 'Released').map((a) => ({ ...shapeAnnouncement(a), liked: false, mine: false }));
    return page(rows, { page: query.page, per_page: query.per_page, search: query.search || query.q, category: query.category });
});
on('get', '/announcements/:id', ({ params }) => {
    const a = announcements().find((x) => String(x.id) === String(params.id) && x.status === 'Released');
    if (!a) fail(404, 'Announcement not found.');
    return one({ ...shapeAnnouncement(a), liked: false, mine: false });
});

/* ====================================================================== */
/* Banners (the citizen home carousel)                                     */
/* ====================================================================== */

const BANNER_PLAN = [
    // status, start offset, end offset, image (null offsets: the occasion's
    // own dates in config/pilar_site_content.php)
    ['Archived', null, null, 'pilar_festival.jpg'],
    ['Released', -150, 30, 'rectangle_coconut.jpg'],
    ['Released', -20, 45, 'rectangle_sunset.jpg'],
    ['Released', -40, 60, 'rectangle_ocean.jpg'],
    ['Archived', null, null, 'rectangle_sunset.jpg'],
];
const banners = () => collection('admin_banners', () => {
    const r = rng(1401);
    return (fixtures.pilar_site_content?.banners || []).map((b, i) => {
        const [status, start, end, image] = BANNER_PLAN[i] || ['Draft', 0, 30, STOCK[i % STOCK.length]];
        return {
            id: b.id, title: b.title, subtitle: b.subtitle, alt_text: `${b.title}: photo of Pilar, Sorsogon`,
            media_id: stockId(image), cta_label: b.cta_label, cta_route: b.cta_route, theme: b.theme,
            placement: 'home', status, audience: b.audience || 'Municipal', barangays: [], sectors: [],
            start_date: start === null ? b.start_date : dayOffset(start), end_date: end === null ? b.end_date : dayOffset(end), order: b.order ?? i + 1,
            created_by: b.created_by, created_at: daysAgo(150 - i * 10, r), review_remarks: null,
        };
    });
});
function shapeBanner(b) {
    const t = today();
    const live = b.status === 'Released' && (!b.start_date || b.start_date <= t) && (!b.end_date || b.end_date >= t);
    const image = b.media_id ? mediaRow(b.media_id) : null;
    const who = b.barangays?.length ? 'Brgy. ' + b.barangays.join(', Brgy. ') : 'All residents';
    return {
        id: b.id, title: b.title, subtitle: b.subtitle, alt_text: b.alt_text, image, has_image: !!image,
        cta_label: b.cta_label, cta_route: b.cta_route, theme: b.theme, placement: b.placement || 'home',
        status: b.status, audience: b.audience, barangays: b.barangays || [], sectors: b.sectors || [],
        audience_summary: who + (b.sectors?.length ? ' · ' + b.sectors.join(', ') : ''),
        start_date: b.start_date, end_date: b.end_date, order: b.order, live, used_by: [],
        created_by: b.created_by, review_remarks: b.status === 'Rejected' ? b.review_remarks : null,
        available_transitions: movesFrom(b.status),
    };
}
const findBanner = (id) => find(banners(), id) || fail(404, 'Banner not found.');
function applyBanner(b, body) {
    ['title', 'subtitle', 'alt_text', 'cta_label', 'cta_route', 'theme', 'placement', 'start_date', 'end_date'].forEach((k) => {
        if (k in body) b[k] = body[k] === '' ? null : body[k];
    });
    if (Array.isArray(body.barangays)) b.barangays = body.barangays;
    if (Array.isArray(body.sectors)) b.sectors = body.sectors;
    if ('order' in body) b.order = Number(body.order) || 0;
    if ('media_id' in body) b.media_id = body.media_id ? Number(body.media_id) : null;
    b.audience = b.barangays?.length ? 'Barangay' : 'Municipal';
}
on('get', '/admin/banners', ({ query }) => page([...banners()].sort((a, b) => a.order - b.order).map(shapeBanner), query));
on('get', '/admin/banners/:id', ({ params }) => one(shapeBanner(findBanner(params.id))));
on('post', '/admin/banners', ({ body }) => {
    if (!String(body.title || '').trim()) fail(422, 'Give the banner a title.', { title: ['Required.'] });
    const rows = banners();
    const n = rows.length + 1;
    const b = { id: `BNR-${year()}-${pad(n, 3)}`, status: 'Draft', created_by: me().name, created_at: nowIso(), placement: 'home', barangays: [], sectors: [], order: n, media_id: null };
    applyBanner(b, body);
    rows.push(b);
    persist('admin_banners');
    audit('communications', 'banner.created', 'banner', b.title);
    return one(shapeBanner(b));
});
on('put', '/admin/banners/:id', ({ params, body }) => {
    const b = findBanner(params.id);
    applyBanner(b, body);
    persist('admin_banners');
    if (Object.keys(body).some((k) => k !== 'order')) audit('communications', 'banner.updated', 'banner', b.title);
    return one(shapeBanner(b));
});
on('post', '/admin/banners/:id/transition', ({ params, body }) => {
    const b = findBanner(params.id);
    checkMove(b.status, body.to, 'banner');
    const from = b.status;
    b.status = body.to;
    if (body.to === 'Rejected') b.review_remarks = body.remarks || null;
    persist('admin_banners');
    audit('communications', 'banner.transitioned', 'banner', b.title, { status: from }, { status: b.status });
    return one(shapeBanner(b));
});

/* ====================================================================== */
/* Events, their registrations and certificates                            */
/* ====================================================================== */

const CERT_BODY = 'This is to certify that :name actively participated in :event held on :date at :venue.';
const EVENT_PLAN = [
    {
        key: 'christmas-tree-lighting-plaza', title: 'Christmas Tree Lighting at the Municipal Plaza', category: 'Community', status: 'Released', day: 5,
        start: '18:00', end: '21:00', venue: 'Municipal Plaza, Pilar', barangay: null, images: ['rectangle_sunset.jpg'], reminders: 143,
        description: 'The lighting of the municipal Christmas tree, with performances from Pilar schools and barangays, a parol-making contest and food stalls.',
    },
    {
        key: 'medical-dental-mission', title: 'Medical and Dental Mission', category: 'Health', status: 'Released', day: 12,
        start: '08:00', end: '15:00', venue: 'Rural Health Unit, LGU Complex, Calongay', barangay: null, images: ['rectangle_trees.jpg'], reminders: 86,
        description: 'Free consultations, tooth extraction, blood pressure and blood sugar checks, and free medicines while supplies last. Brought by the Municipal Health Office and the Pilar Rural Health Unit with partner doctors and dentists.',
        registration: { open: true, capacity: 150, regs: 18 },
    },
    {
        key: 'community-disaster-drill', title: 'Community-Based Disaster Preparedness Drill', category: 'Advisory', status: 'Released', day: -9,
        start: '08:00', end: '12:00', venue: 'Pilar I Central School, Barangay Dao', barangay: null, images: ['rectangle_ocean.jpg'], reminders: 41,
        description: 'A tsunami and storm-surge evacuation drill for the bay-front barangays of Pilar Bay (Dao, Binanuahan and their neighbours), with first-aid and basic life support training by the MDRRMO.',
        registration: { open: true, capacity: 60, regs: 34, attended: true }, certificate: true,
    },
    {
        key: 'fish-processing-training', title: 'Livelihood Training: Fish Drying and Tinapa Making', category: 'Livelihood', status: 'Pending Review', day: 20,
        start: '09:00', end: '16:00', venue: 'Barangay Lourdes Multi-Purpose Hall', barangay: 'Lourdes', images: ['pilar-boats.jpg'], reminders: 0,
        description: 'A one-day hands-on training for fisherfolk families on fish drying, smoking (tinapa) and packaging, with the Municipal Agriculture Office.',
        registration: { open: true, capacity: 40, regs: 0 }, certificate: true,
    },
    {
        key: 'youth-sports-festival', title: 'Pilar Youth Sports Festival', category: 'Community', status: 'Draft', day: 35,
        start: '07:00', end: null, venue: 'Pilar National Comprehensive High School, Marifosque', barangay: null, images: ['rectangle_beach.jpg'], reminders: 0,
        description: 'Basketball, volleyball and athletics for the youth of all 49 barangays.',
    },
    {
        key: 'mangrove-tree-planting', title: 'Mangrove Tree Planting', category: 'Community', status: 'Rejected', day: 25,
        start: '06:00', end: '10:00', venue: 'Coastal area, Barangay Calongay', barangay: 'Calongay', images: ['rectangle_coconut.jpg'], reminders: 0,
        description: 'Planting of mangrove propagules along the Pilar Bay shoreline.', remarks: 'Please coordinate the site with the MENRO first and add the assembly point.',
    },
    {
        key: 'feast-our-lady-of-the-pillar', title: 'Feast of Our Lady of the Pillar: Fiesta Mass and Procession', category: 'Community', status: 'Archived', day: -50,
        start: '07:00', end: '11:00', venue: 'Church of Our Lady of the Pillar, Pilar', barangay: null, images: ['pilar_festival.jpg'], reminders: 212,
        description: 'The town fiesta on 12 October: the Mass at the parish church and the procession of Our Lady of the Pillar (Nuestra Señora del Pilar), closing the Parau Festival.',
    },
    {
        key: 'parau-festival-street-dancing', title: 'Parau Festival 2026: Street Dancing and Float Parade', category: 'Community', status: 'Archived', day: -51,
        start: '07:00', end: '12:00', venue: 'Municipal Plaza, Pilar', barangay: null, images: ['pilar_festival.jpg', 'pilar-boats.jpg'], reminders: 187,
        description: 'The barangays\' street dancing and parau float parade from Pilar Port to the municipal plaza, the highlight of the Parau Festival (1–12 October).',
    },
    {
        key: 'founding-anniversary-165', title: '165th Founding Anniversary of Pilar', category: 'Community', status: 'Archived', day: -117,
        start: '07:00', end: '12:00', venue: 'Municipal Plaza, Pilar', barangay: null, images: ['rectangle_sunset.jpg'], reminders: 164,
        description: 'Thanksgiving Mass at the Church of Our Lady of the Pillar, civic parade and program marking 165 years since the founding of Pilar on 6 August 1861.',
    },
];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = (r = Math.random) => Array.from({ length: 8 }, () => CODE_CHARS[Math.floor(r() * CODE_CHARS.length)]).join('');
const showCode = (code) => code.slice(0, 4) + '-' + code.slice(4);
const normCode = (text) => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const events = () => collection('admin_events', () => {
    const r = rng(1501);
    const mayor = MAYOR;
    return EVENT_PLAN.map((p, i) => ({
        id: i + 1, key: p.key, name: p.title, title: p.title, description: p.description, date: dayOffset(p.day),
        start_time: p.start, end_time: p.end, venue: p.venue, barangay: p.barangay, category: p.category, status: p.status,
        post_to_balita: true, review_remarks: p.remarks || null, media_ids: p.images.map(stockId),
        registration_open: !!p.registration?.open, capacity: p.registration?.capacity ?? null, registration_closes_at: null,
        certificate: p.certificate ? {
            enabled: true, title: 'Certificate of Participation', body: CERT_BODY,
            signatories: [{ name: mayor, position: 'Municipal Mayor' }, { name: 'Arnel D. Bonto', position: 'MDRRM Officer' }],
        } : null,
        certificates_issued_at: null, reminders_count: p.reminders, cancelled_reason: null,
        created_at: daysAgo(Math.max(1, -p.day + 30), r), created_by: 'Paolo Reyes', balita_post_id: null,
    }));
});

const registrations = () => collection('admin_event_registrations', () => {
    const r = rng(1601);
    const rows = [];
    EVENT_PLAN.forEach((p) => {
        const n = p.registration?.regs || 0;
        for (let k = 0; k < n; k += 1) {
            const fromApp = CITIZENS.length && r() < 0.55;
            const c = fromApp ? pick(r, CITIZENS) : null;
            const who = c || person(r);
            const source = c ? 'resident' : pick(r, ['staff', 'walk_in']);
            let attended = null;
            if (p.registration?.attended) attended = r() < 0.85 ? true : (r() < 0.5 ? false : null);
            const registered = daysAgo(Math.max(-p.day + int(r, 1, 12), 0), r);
            rows.push({
                id: rows.length + 1, event_key: p.key, code: showCode(newCode(r)), name: who.name, barangay: who.barangay,
                contact: c ? c.mobile : who.mobile, account_no: c ? c.account_no : null, individual_ref: null, source,
                registered_at: registered, cancelled_at: k === 3 ? daysAgo(Math.max(-p.day + 1, 0), r) : null,
                attended: k === 3 ? null : attended,
                checked_in_at: attended === true && k !== 3 ? manilaAt(dayOffset(p.day), `0${int(r, 7, 9)}:${pad(int(r, 0, 59), 2)}`) : null,
                certificate: null,
            });
        }
    });
    return rows;
});

function clockWords(hm) {
    if (!hm) return '';
    const [h, m] = String(hm).split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${pad(m, 2)} ${h >= 12 ? 'PM' : 'AM'}`;
}
function shapeEvent(e) {
    const upcoming = !!e.date && e.date >= today();
    const regs = registrations().filter((x) => x.event_key === e.key);
    const live = regs.filter((x) => !x.cancelled_at);
    const count = live.length;
    const cap = e.capacity == null || e.capacity === '' ? null : Number(e.capacity);
    const full = cap != null && count >= cap;
    const closes = e.registration_closes_at || (e.date ? manilaAt(e.date, e.start_time || '23:59') : null);
    const post = e.balita_post_id ? announcements().find((a) => a.id === e.balita_post_id) : null;
    const m = mediaRows(e.media_ids);
    return {
        id: e.id, key: e.key, name: e.name, title: e.title, description: e.description, date: e.date,
        time: e.start_time ? clockWords(e.start_time) + (e.end_time ? ' – ' + clockWords(e.end_time) : '') : (e.time_words || null),
        start_time: e.start_time || null, end_time: e.end_time || null,
        starts_at: e.date ? manilaAt(e.date, e.start_time || '00:00') : null,
        ends_at: e.date && e.end_time ? manilaAt(e.date, e.end_time) : null,
        venue: e.venue, barangay: e.barangay || null, category: e.category, recurrence: null, timezone: TZ,
        image_url: m.find((x) => x.kind === 'image')?.url || null, media: m,
        balita_post_id: post && post.status === 'Released' ? post.id : null,
        balita_post: post ? { id: post.id, status: post.status } : null,
        link: '/events#' + e.key,
        registration: {
            enabled: !!e.registration_open,
            open: !!e.registration_open && e.status === 'Released' && upcoming && !full && (!closes || isFuture(closes)),
            capacity: cap, closes_at: closes, count, full, left: cap == null ? null : Math.max(0, cap - count),
        },
        status: e.status, post_to_balita: e.post_to_balita !== false,
        review_remarks: e.status === 'Rejected' ? e.review_remarks : null,
        cancelled_reason: e.cancelled_reason || null,
        reminders_count: e.reminders_count || 0, upcoming,
        available_transitions: movesFrom(e.status),
        registration_open: !!e.registration_open, registration_closes_at: e.registration_closes_at || null,
        certificate: e.certificate || null, certificates_issued_at: e.certificates_issued_at || null,
        attended_count: regs.filter((x) => x.attended === true).length,
        created_by: e.created_by,
    };
}
const findEvent = (key) => find(events(), key) || fail(404, 'Event not found.');
const regRow = (x) => {
    const { event_key: _key, ...row } = x;
    return row;
};

function applyEvent(e, body) {
    ['description', 'venue', 'category', 'date', 'start_time', 'end_time', 'registration_closes_at'].forEach((k) => {
        if (k in body) e[k] = body[k] === '' ? null : body[k];
    });
    if (body.name || body.title) { e.name = String(body.name || body.title).trim(); e.title = String(body.title || body.name).trim(); }
    if ('time' in body && !body.start_time) e.time_words = body.time || null;
    if ('barangay' in body) e.barangay = body.barangay || null;
    if ('post_to_balita' in body) e.post_to_balita = !!body.post_to_balita;
    if (Array.isArray(body.media_ids)) e.media_ids = body.media_ids.map(Number);
    if ('registration_open' in body) e.registration_open = !!body.registration_open;
    if ('capacity' in body) e.capacity = body.capacity == null || body.capacity === '' ? null : Number(body.capacity);
    if ('certificate' in body) e.certificate = body.certificate || null;
}
function eventProblems(e) {
    const errors = {};
    if (!e.title) errors.name = ['Give the event a title.'];
    if (!e.date) errors.date = ['Give the event a date.'];
    if (e.start_time && e.end_time && e.end_time <= e.start_time) errors.end_time = ['The end time must be after the start time.'];
    if (Object.keys(errors).length) fail(422, Object.values(errors)[0][0], errors);
}

/** Published with "Post in Balita too": the event becomes a Balita post. */
function postEventToBalita(e) {
    if (!e.post_to_balita || e.balita_post_id) return;
    const rows = announcements();
    const u = me();
    const when = new Date(manilaAt(e.date, e.start_time || '08:00')).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' });
    const a = {
        id: nextId(rows), title: e.title, category: e.category || 'Community', barangay: e.barangay || null, official: true,
        body: `${e.description || ''}\n\nWhen: ${when}${e.start_time ? ', ' + clockWords(e.start_time) : ''}\nWhere: ${e.venue || 'Pilar, Sorsogon'}`.trim(),
        author: u.name, author_id: u.employee_id, status: 'Released', created_at: nowIso(), published_at: nowIso(), publish_at: null,
        likes: 0, shares: 0, review_remarks: null, media_ids: [...(e.media_ids || [])],
        event: { key: e.key, title: e.title, date: e.date }, facebook: null, archived_at: null,
    };
    shareOnFacebook(a);
    rows.push(a);
    persist('admin_announcements');
    e.balita_post_id = a.id;
}

on('get', '/admin/events', ({ query }) => page([...events()].sort((a, b) => (a.date < b.date ? 1 : -1)).map(shapeEvent), query));
on('get', '/admin/events/:key', ({ params }) => one(shapeEvent(findEvent(params.key))));
on('post', '/admin/events', ({ body }) => {
    const rows = events();
    const title = String(body.title || body.name || '').trim();
    let key = String(body.key || '').trim() || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now().toString(36);
    if (rows.some((x) => x.key === key)) key += '-' + Date.now().toString(36);
    const e = {
        id: nextId(rows), key, name: title, title, description: null, date: null, start_time: null, end_time: null, venue: null,
        barangay: null, category: 'Community', status: 'Draft', post_to_balita: true, review_remarks: null, media_ids: [],
        registration_open: false, capacity: null, registration_closes_at: null, certificate: null, certificates_issued_at: null,
        reminders_count: 0, cancelled_reason: null, created_at: nowIso(), created_by: me().name, balita_post_id: null,
    };
    applyEvent(e, body);
    eventProblems(e);
    rows.push(e);
    persist('admin_events');
    audit('communications', 'event.created', 'event', e.title, null, { date: e.date, venue: e.venue });
    return one(shapeEvent(e));
});
on('put', '/admin/events/:key', ({ params, body }) => {
    const e = findEvent(params.key);
    if (e.status === 'Archived') fail(422, 'An archived event cannot be changed.');
    const before = { title: e.title, date: e.date, start_time: e.start_time, venue: e.venue };
    applyEvent(e, body);
    eventProblems(e);
    persist('admin_events');
    audit('communications', 'event.updated', 'event', e.title, before, { title: e.title, date: e.date, start_time: e.start_time, venue: e.venue });
    return one(shapeEvent(e));
});
on('post', '/admin/events/:key/transition', ({ params, body }) => {
    const e = findEvent(params.key);
    const to = body.to;
    checkMove(e.status, to, 'event');
    const from = e.status;
    const upcoming = e.date >= today();
    if (to === 'Rejected' && !String(body.remarks || '').trim()) fail(422, 'Say why it is sent back.', { remarks: ['Required when sending back.'] });
    if (from === 'Released' && to === 'Archived' && upcoming && !String(body.remarks || '').trim()) fail(422, 'Give the reason for cancelling: residents are told.', { remarks: ['Required to cancel an event.'] });
    e.status = to;
    if (to === 'Rejected') e.review_remarks = String(body.remarks).trim();
    if (to === 'Released') postEventToBalita(e);
    if (to === 'Archived') {
        if (from === 'Released' && upcoming) e.cancelled_reason = String(body.remarks || '').trim() || null;
        const post = e.balita_post_id ? announcements().find((a) => a.id === e.balita_post_id) : null;
        if (post && post.status !== 'Archived') {
            post.status = 'Archived';
            post.archived_at = nowIso();
            persist('admin_announcements');
        }
    }
    persist('admin_events');
    audit('communications', from === 'Released' && to === 'Archived' && upcoming ? 'event.cancelled' : 'event.transitioned', 'event', e.title, { status: from }, { status: to }, body.remarks ? { remarks: body.remarks } : null);
    return one(shapeEvent(e));
});

on('get', '/admin/events/:key/registrations', ({ params, query }) => {
    const e = findEvent(params.key);
    return page(registrations().filter((x) => x.event_key === e.key).sort((a, b) => (a.registered_at > b.registered_at ? 1 : -1)).map(regRow), { page: query.page, per_page: query.per_page || 100 });
});
on('post', '/admin/events/:key/registrations', ({ params, body }) => {
    const e = findEvent(params.key);
    const rows = registrations();
    let who = null;
    if (body.account_no) {
        const c = CITIZENS.find((x) => x.account_no === body.account_no);
        if (!c) fail(404, 'No resident account has that number.');
        who = { name: c.name, barangay: c.barangay, contact: c.mobile, account_no: c.account_no, individual_ref: null, source: 'staff' };
        const dup = rows.find((x) => x.event_key === e.key && x.account_no === c.account_no && !x.cancelled_at);
        if (dup) fail(422, `${c.name} is already registered (code ${dup.code}).`);
    } else if (body.individual_ref) {
        who = { name: `Resident ${body.individual_ref}`, barangay: null, contact: null, account_no: null, individual_ref: body.individual_ref, source: 'staff' };
    } else {
        if (!String(body.name || '').trim()) fail(422, 'Write the person’s name.', { name: ['Required.'] });
        who = { name: String(body.name).trim(), barangay: body.barangay || null, contact: body.contact || null, account_no: null, individual_ref: null, source: 'walk_in' };
    }
    const onDay = e.date <= today();
    const attended = 'attended' in body ? (body.attended === null ? null : !!body.attended) : (onDay ? true : null);
    const row = {
        id: nextId(rows), event_key: e.key, code: showCode(newCode()), ...who, registered_at: nowIso(), cancelled_at: null,
        attended, checked_in_at: attended === true ? nowIso() : null, certificate: null,
    };
    rows.push(row);
    persist('admin_event_registrations');
    audit('communications', 'event.registration_added', 'event', e.title, null, { name: row.name, source: row.source, attended });
    return one(regRow(row));
});
on('post', '/admin/events/:key/check-in', ({ params, body }) => {
    const e = findEvent(params.key);
    const code = normCode(body.code);
    const row = registrations().find((x) => x.event_key === e.key && normCode(x.code) === code);
    if (!row) fail(404, 'No registration for this event has that code.');
    const already = row.attended === true;
    if (!already) {
        Object.assign(row, { attended: true, checked_in_at: nowIso(), cancelled_at: null });
        persist('admin_event_registrations');
    }
    return one({ ...regRow(row), already_checked_in: already });
});
on('post', '/admin/events/:key/attendance', ({ params, body }) => {
    const e = findEvent(params.key);
    let updated = 0;
    (body.registrations || []).forEach(({ id, attended }) => {
        const row = registrations().find((x) => x.event_key === e.key && String(x.id) === String(id));
        if (!row) return;
        row.attended = attended === null || attended === undefined ? null : !!attended;
        row.checked_in_at = row.attended === true ? (row.checked_in_at || nowIso()) : null;
        if (row.attended === true) row.cancelled_at = null;
        updated += 1;
    });
    persist('admin_event_registrations');
    if (updated) audit('communications', 'event.attendance_saved', 'event', e.title, null, { updated });
    return one({ updated });
});
on('post', '/admin/events/:key/certificates', ({ params }) => {
    const e = findEvent(params.key);
    if (!e.certificate?.enabled) fail(422, 'This event gives no certificate. Turn the certificate on in the event first.');
    if (e.date > today()) fail(422, 'Certificates are issued from the day of the event.');
    const attended = registrations().filter((x) => x.event_key === e.key && x.attended === true && !x.cancelled_at);
    const issued = [];
    attended.forEach((x) => {
        if (x.certificate && !x.certificate.revoked) return;
        const serial = newCode() + newCode().slice(0, 4);
        const control = `EVC-${year()}-${pad(int(Math.random, 1, 99999), 5)}`;
        x.certificate = {
            control_number: control, verify_url: `${window.location.origin}/verify/${serial}`, verification_code: serial,
            title: e.certificate.title, issued_on: today(), revoked: false,
        };
        issued.push({ registration_id: x.id, name: x.name, control_number: control });
    });
    e.certificates_issued_at = e.certificates_issued_at || nowIso();
    persist('admin_event_registrations');
    persist('admin_events');
    audit('communications', 'event.certificates_issued', 'event', e.title, null, { issued: issued.length, total_attended: attended.length });
    return one({ issued: issued.length, total_attended: attended.length, certificates: issued });
});

// What residents see: published events, the coming ones first.
on('get', '/events', ({ query }) => {
    let rows = events().filter((e) => e.status === 'Released').map(shapeEvent);
    if (query.upcoming && query.upcoming !== '0') rows = rows.filter((e) => e.upcoming);
    if (query.from) rows = rows.filter((e) => e.date >= String(query.from).slice(0, 10));
    rows.sort((a, b) => (a.date > b.date ? 1 : -1));
    return page(rows.map((e) => ({ ...e, reminded: false, my_registration: null })), { page: query.page, per_page: query.per_page, category: query.category, search: query.search || query.q });
});
on('get', '/events/:key', ({ params }) => {
    const e = find(events(), params.key);
    if (!e || e.status !== 'Released') fail(404, 'Event not found.');
    return one({ ...shapeEvent(e), reminded: false, my_registration: null });
});

/* ====================================================================== */
/* Blotter                                                                 */
/* ====================================================================== */

const BLOTTER = [
    ['Noise complaint', 'Videoke past 10:00 PM reported by neighbors; parties reminded of the barangay ordinance on quiet hours.', 'Completed'],
    ['Boundary dispute', 'Two lot owners disagree on the fence line between their lots. Referred to the Lupon Tagapamayapa for mediation.', 'Under Review'],
    ['Dog bite', 'A minor was bitten by a neighbor’s dog. The child was brought to the RHU animal bite center; the owner agreed to pay for the vaccine.', 'Completed'],
    ['Theft of fishing net', 'A fisherman reported his gill net missing from his banca overnight. Barangay tanods are checking with neighboring fishers.', 'Under Review'],
    ['Unpaid debt', 'Complaint over an unpaid loan of ₱8,000. Both parties summoned for conciliation on the next Lupon session.', 'Submitted'],
    ['Stray livestock', 'Carabao entered and damaged a vegetable plot. Owner agreed to pay for the damaged crops.', 'Completed'],
    ['Verbal altercation', 'Neighbors quarreled over a shared water line. Both parties signed an agreement to share the line on alternate days.', 'Completed'],
    ['Lost motorcycle plate', 'A resident reported the loss of his motorcycle plate for his LTO affidavit.', 'Completed'],
    ['Minor physical altercation', 'A fistfight between two young men after a basketball game. No serious injuries. Parents were called; case set for mediation.', 'Under Review'],
    ['Trespassing', 'An unknown person was seen entering a copra drier at night. Tanods increased their rounds in the purok.', 'Submitted'],
];
const blotter = () => collection('admin_blotter', () => {
    const r = rng(1701);
    return BLOTTER.map(([type, narrative, status], i) => {
        const date = dateOnly(daysAgo(60 - i * 6, r));
        return {
            id: i + 1, ref: `BLT-${year()}-${pad(i + 1)}`, barangay: pick(r, BARANGAYS), incident_date: date, incident_type: type,
            narrative, status, restricted: false, recorded_by: pick(r, ACCOUNTS.filter((a) => a.roleKey === 'barangay_secretary')).name,
            created_at: daysAgo(60 - i * 6, r),
        };
    }).reverse();
});
on('get', '/admin/blotter', ({ query }) => page(blotter(), query));
on('get', '/admin/blotter/:ref', ({ params }) => one(find(blotter(), params.ref) || fail(404, 'Blotter entry not found.')));
on('post', '/admin/blotter', ({ body }) => {
    const errors = {};
    if (!body.barangay) errors.barangay = ['Choose the barangay.'];
    if (!body.incident_date) errors.incident_date = ['Give the date.'];
    else if (String(body.incident_date) > today()) errors.incident_date = ['The date cannot be in the future.'];
    if (!String(body.incident_type || '').trim()) errors.incident_type = ['Give the incident type.'];
    if (!String(body.narrative || '').trim()) errors.narrative = ['Write the details.'];
    if (Object.keys(errors).length) fail(422, Object.values(errors)[0][0], errors);
    const rows = blotter();
    const n = rows.filter((x) => x.ref.startsWith(`BLT-${year()}-`)).length + 1;
    const row = {
        id: nextId(rows), ref: `BLT-${year()}-${pad(n)}`, barangay: body.barangay, incident_date: String(body.incident_date).slice(0, 10),
        incident_type: String(body.incident_type).trim(), narrative: String(body.narrative).trim(), status: 'Submitted', restricted: false,
        recorded_by: me().name, created_at: nowIso(),
    };
    rows.unshift(row);
    persist('admin_blotter');
    audit('communications', 'blotter.logged', 'blotter', row.ref, null, { barangay: row.barangay, incident_type: row.incident_type });
    return one(row);
});

/* ====================================================================== */
/* Offices and the Direktoryo                                              */
/* ====================================================================== */

const OFFICES = [
    // name, short, head, position, phone, email, services, active.
    // The LGU's offices (config/pilar.php offices). A name that is also an
    // account's department or a catalog office stays exactly as those spell it.
    ['Office of the Municipal Mayor', 'Mayor’s Office', MAYOR, 'Municipal Mayor', '(056) 311-1001', 'mayor@pilar.gov.ph', 3, true],
    ['Office of the Municipal Vice Mayor / Sangguniang Bayan', 'SB', VICE_MAYOR, 'Municipal Vice Mayor and Presiding Officer, Sangguniang Bayan', '(056) 311-1002', 'sb@pilar.gov.ph', 1, true],
    ['Municipal Social Welfare & Development Office', 'MSWDO', 'Corazon Villareal', 'Municipal Social Welfare and Development Officer', '(056) 311-1003', 'mswdo@pilar.gov.ph', 25, true],
    ['Municipal Disaster Risk Reduction and Management Office', 'MDRRMO', 'Arnel D. Bonto', 'MDRRM Officer', MDRRMO_HOTLINE, 'mdrrmo@pilar.gov.ph', 2, true],
    ['Office of the Municipal Civil Registrar', 'MCR', 'Marivic Ong', 'Municipal Civil Registrar', '(056) 311-1005', 'mcr@pilar.gov.ph', 7, true],
    ["Municipal Treasurer's Office", 'MTO', 'Rogelio M. Gamba', 'Municipal Treasurer', '(056) 311-1006', 'treasury@pilar.gov.ph', 2, true],
    ["Municipal Assessor's Office", 'Assessor', 'Analyn P. Habla', 'Municipal Assessor', '(056) 311-1007', 'assessor@pilar.gov.ph', 2, true],
    ['Municipal Accounting Office', 'Accounting', 'Lorna B. Gallanosa', 'Municipal Accountant', '(056) 311-1017', 'accounting@pilar.gov.ph', 0, true],
    ['Municipal Budget Office', 'Budget', 'Josephine D. Hamor', 'Municipal Budget Officer', '(056) 311-1018', 'budget@pilar.gov.ph', 0, true],
    ['Municipal Planning & Development Office', 'MPDO', 'Engr. Noel B. Lomibao', 'Municipal Planning and Development Coordinator', '(056) 311-1008', 'mpdo@pilar.gov.ph', 1, true],
    ['Municipal Engineering Office', 'MEO', 'Engr. Danilo S. Furio', 'Municipal Engineer', '(056) 311-1011', 'engineering@pilar.gov.ph', 2, true],
    ['Municipal Health Office', 'RHU', 'Dr. Leilani Domingo', 'Municipal Health Officer, Rural Health Unit (LGU Complex, Calongay)', '(056) 311-1009', 'rhu@pilar.gov.ph', 4, true],
    ['Municipal Agriculture Office', 'MAO', 'Rodel F. Gerona', 'Municipal Agriculturist', '(056) 311-1010', 'agri@pilar.gov.ph', 1, true],
    ['Human Resource Management Office', 'HRMO', 'Rowena T. Ocfemia', 'HRM Officer', '(056) 311-1013', 'hrmo@pilar.gov.ph', 0, true],
    ['General Services Office', 'GSO', 'Ernesto P. Dasco', 'General Services Officer', '(056) 311-1019', 'gso@pilar.gov.ph', 0, true],
    ['Municipal Environment and Natural Resources Office', 'MENRO', 'Marlon G. Golpeo', 'Municipal Environment and Natural Resources Officer', '(056) 311-1020', 'menro@pilar.gov.ph', 0, true],
    ['Municipal Tourism Office', 'Tourism', 'Grace M. Tolosa', 'Tourism Officer', '(056) 311-1016', 'tourism@pilar.gov.ph', 1, true],
    ['Public Employment Service Office', 'PESO', 'Aileen R. Labalan', 'PESO Manager', '(056) 311-1021', 'peso@pilar.gov.ph', 5, true],
    ['Business Permits & Licensing Office', 'BPLO', 'Kristine A. Lanuza', 'BPLO Head', '(056) 311-1012', 'bplo@pilar.gov.ph', 2, true],
    ['Municipal Information Office', 'MIO', 'Jerome C. Berdin', 'Municipal Information Officer', '(056) 311-1014', 'info@pilar.gov.ph', 0, true],
    ['ICT Office', 'ICT', 'Paolo Reyes', 'ICT Officer', '(056) 333-1099', 'support@pilar.gov.ph', 0, true],
];

const offices = () => collection('admin_offices', () => OFFICES.map(([name, short, , , , , services, active], i) => ({
    id: i + 1, name, short, active, services, created_at: daysAgo(500 - i),
})));
const directory = () => collection('admin_directory', () => OFFICES.filter((o) => o[2]).map(([office, , official, position, contact, email], i) => ({
    id: i + 1, office, official_name: official, position, contact, email, archived: false, updated_at: daysAgo(90 - i),
})));
const dirRow = (d) => ({ id: d.id, office: d.office, official_name: d.official_name, position: d.position, contact: d.contact, email: d.email, updated_at: d.updated_at });
const liveDirectory = () => directory().filter((d) => !d.archived);

function shapeOffice(o) {
    const head = liveDirectory().find((d) => d.office === o.name);
    return {
        id: o.id, name: o.name, short: o.short || null, active: !!o.active,
        staff: users().filter((u) => u.dept === o.name && u.status !== 'Archived').length,
        services: o.services || 0, head: head?.official_name || null, head_position: head?.position || null,
    };
}
const findOffice = (id) => offices().find((o) => String(o.id) === String(id)) || fail(404, 'Office not found.');

on('get', '/admin/offices', () => list(offices().map(shapeOffice)));
on('post', '/admin/offices', ({ body }) => {
    const name = String(body.name || '').trim();
    if (!name) fail(422, 'Give the office a name.', { name: ['Required.'] });
    if (offices().some((o) => o.name.toLowerCase() === name.toLowerCase())) fail(422, 'Another office already has this name.', { name: ['Another office already has this name.'] });
    const rows = offices();
    const o = { id: nextId(rows), name, short: String(body.short || '').trim() || null, active: true, services: 0, created_at: nowIso() };
    rows.push(o);
    persist('admin_offices');
    audit('settings', 'office.created', 'office', o.name, null, { name: o.name, short: o.short });
    return one(shapeOffice(o));
});
on('put', '/admin/offices/:id', ({ params, body }) => {
    const o = findOffice(params.id);
    const before = { name: o.name, short: o.short, active: o.active };
    if (typeof body.name === 'string' && body.name.trim() && body.name.trim() !== o.name) {
        const name = body.name.trim();
        if (offices().some((x) => x.id !== o.id && x.name.toLowerCase() === name.toLowerCase())) fail(422, 'Another office already has this name.', { name: ['Another office already has this name.'] });
        // Renamed everywhere: staff accounts and the Direktoryo follow.
        users().forEach((u) => { if (u.dept === o.name) u.dept = name; });
        directory().forEach((d) => { if (d.office === o.name) d.office = name; });
        persist('admin_users');
        persist('admin_directory');
        o.name = name;
    }
    if ('short' in body) o.short = body.short ? String(body.short).trim() : null;
    if (typeof body.active === 'boolean') o.active = body.active;
    persist('admin_offices');
    audit('settings', 'office.updated', 'office', o.name, before, { name: o.name, short: o.short, active: o.active });
    return one(shapeOffice(o));
});

on('get', '/admin/directory', () => list(liveDirectory().map(dirRow)));
on('get', '/directory', () => list(liveDirectory().map(dirRow)));
on('post', '/admin/directory', ({ body }) => {
    if (!String(body.office || '').trim()) fail(422, 'Give the office name.', { office: ['Required.'] });
    const rows = directory();
    const d = {
        id: nextId(rows), office: String(body.office).trim(), official_name: body.official_name || null, position: body.position || null,
        contact: body.contact || null, email: body.email || null, archived: false, updated_at: nowIso(),
    };
    rows.push(d);
    persist('admin_directory');
    audit('communications', 'directory.created', 'directory_entry', d.office, null, dirRow(d));
    return one(dirRow(d));
});
on('put', '/admin/directory/barangay/:name', ({ params, body }) => {
    audit('communications', 'directory.barangay_updated', 'barangay', params.name, null, { punong_barangay: body.punong_barangay, barangay_secretary: body.barangay_secretary, contact: body.contact });
    return one({ name: params.name, punong_barangay: body.punong_barangay || null, barangay_secretary: body.barangay_secretary || null, contact: body.contact || null });
});
on('put', '/admin/directory/:id', ({ params, body }) => {
    const d = directory().find((x) => String(x.id) === String(params.id)) || fail(404, 'Directory entry not found.');
    const before = dirRow(d);
    ['office', 'official_name', 'position', 'contact', 'email'].forEach((k) => { if (k in body) d[k] = body[k] || null; });
    if (!d.office) fail(422, 'Give the office name.', { office: ['Required.'] });
    d.updated_at = nowIso();
    persist('admin_directory');
    audit('communications', 'directory.updated', 'directory_entry', d.office, before, dirRow(d));
    return one(dirRow(d));
});
on('delete', '/admin/directory/:id', ({ params }) => {
    const d = directory().find((x) => String(x.id) === String(params.id)) || fail(404, 'Directory entry not found.');
    d.archived = true;
    persist('admin_directory');
    audit('communications', 'directory.archived', 'directory_entry', d.office);
    return one({ id: d.id, archived: true });
});

/* ====================================================================== */
/* Users and roles                                                         */
/* ====================================================================== */

const ID_PREFIX = { super_admin: 'SA', municipal_admin: 'MA', department_head: 'DH', department_staff: 'DS', front_desk: 'FD', records_officer: 'RO', info_officer: 'IO', mio_staff: 'MS', mdrrmo_head: 'MH', mdrrmo_staff: 'MD', barangay_secretary: 'BS' };
const userRow = (u) => ({ employee_id: u.employee_id, id: u.employee_id, name: u.name, email: u.email, role: u.role, dept: u.dept, scope: u.scope, status: u.status, created_at: u.created_at, last_login_at: u.last_login_at });
const findUser = (id) => users().find((u) => u.employee_id === id) || fail(404, 'Account not found.');
function guardSuper(u) {
    if (u.role === 'super_admin' && me().role !== 'super_admin') fail(403, 'Only a Super Administrator can change a Super Administrator’s account.');
}

on('get', '/admin/users', ({ query }) => page(users().map(userRow), query));
on('get', '/admin/users/:id', ({ params }) => one(userRow(findUser(params.id))));
on('post', '/admin/users', ({ body }) => {
    const errors = {};
    const email = String(body.email || '').trim().toLowerCase();
    if (!String(body.name || '').trim()) errors.name = ['Give the officer’s name.'];
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.email = ['Give a valid email address.'];
    else if (users().some((u) => u.email.toLowerCase() === email)) errors.email = ['Another account already uses this email.'];
    if (String(body.password || '').length < 10) errors.password = ['The password needs at least 10 characters.'];
    if (!liveRoles().some((r) => r.key === body.role_key)) errors.role_key = ['Choose a role.'];
    if (body.role_key === 'barangay_secretary' && (!body.scope || body.scope === 'Municipal')) errors.scope = ['A Barangay Secretary works for one barangay: choose the barangay.'];
    if (Object.keys(errors).length) fail(422, Object.values(errors)[0][0], errors);
    const prefix = ID_PREFIX[body.role_key] || 'PR';
    const n = users().filter((u) => u.employee_id.startsWith(prefix + '-')).reduce((m, u) => Math.max(m, Number(u.employee_id.split('-')[1]) || 0), 0) + 1;
    const u = {
        employee_id: `${prefix}-${pad(n, 3)}`, name: String(body.name).trim(), email, role: body.role_key,
        dept: body.dept || 'Office of the Municipal Mayor', scope: body.scope || 'Municipal', status: 'Approved', created_at: nowIso(), last_login_at: null,
    };
    users().push(u);
    persist('admin_users');
    audit('user_management', 'user.created', 'personnel', u.employee_id, null, { name: u.name, role: u.role, dept: u.dept, scope: u.scope });
    return one(userRow(u));
});
on('put', '/admin/users/:id', ({ params, body }) => {
    const u = findUser(params.id);
    guardSuper(u);
    const before = userRow(u);
    const role = body.role_key ?? body.role ?? u.role;
    const scope = body.scope ?? u.scope;
    if (role === 'barangay_secretary' && scope === 'Municipal') fail(422, 'A Barangay Secretary works for one barangay: choose the barangay, not Municipality-wide.', { scope: ['Choose the barangay.'] });
    if (body.email) {
        const email = String(body.email).trim().toLowerCase();
        if (users().some((x) => x !== u && x.email.toLowerCase() === email)) fail(422, 'Another account already uses this email.', { email: ['Already in use.'] });
        u.email = email;
    }
    if (body.name) u.name = String(body.name).trim();
    if (!liveRoles().some((r) => r.key === role)) fail(422, 'Choose a role.', { role_key: ['Unknown role.'] });
    u.role = role;
    u.scope = scope;
    if (body.dept) u.dept = body.dept;
    if (body.status) u.status = body.status;
    persist('admin_users');
    audit('user_management', 'user.updated', 'personnel', u.employee_id, before, userRow(u));
    return one(userRow(u));
});
on('post', '/admin/users/:id/archive', ({ params }) => {
    const u = findUser(params.id);
    guardSuper(u);
    if (u.employee_id === me().employee_id) fail(422, 'You cannot archive your own account.');
    const before = u.status;
    u.status = 'Archived';
    persist('admin_users');
    audit('user_management', 'user.archived', 'personnel', u.employee_id, { status: before }, { status: 'Archived' });
    return one(userRow(u));
});
on('post', '/admin/users/:id/reset-password', ({ params, body }) => {
    const u = findUser(params.id);
    guardSuper(u);
    if (String(body.password || '').length < 10) fail(422, 'The temporary password needs at least 10 characters.', { password: ['At least 10 characters.'] });
    audit('user_management', 'user.password_reset', 'personnel', u.employee_id);
    return one({ employee_id: u.employee_id, must_change_password: true, sessions_revoked: true });
});

on('get', '/admin/roles', () => list(liveRoles().map(shapeRole)));
on('get', '/admin/roles/:key', ({ params }) => one(shapeRole(liveRoles().find((r) => r.key === params.key) || fail(404, 'Role not found.'))));
on('post', '/admin/roles', ({ body }) => {
    const key = String(body.key || '').trim();
    const name = String(body.name || '').trim();
    if (name.length < 3) fail(422, 'Give the role a name of at least 3 characters.', { name: ['At least 3 characters.'] });
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(key)) fail(422, 'The role key is lower case letters, digits and underscores.', { key: ['Invalid key.'] });
    if (roles().some((r) => r.key === key)) fail(422, 'A role with this name already exists.', { name: ['Already exists.'] });
    const role = {
        key, name, description: body.description || null, icon: body.icon || 'shield', color: body.color || 'text-slate-600 bg-slate-100',
        editable: true, built_in: false, archived: false, permissions: grantMap(body.permissions),
    };
    roles().push(role);
    persist('admin_roles');
    audit('user_management', 'role.created', 'role', key, null, { name });
    return one(shapeRole(role));
});
on('put', '/admin/roles/:key/permissions', ({ params, body }) => {
    const role = liveRoles().find((r) => r.key === params.key) || fail(404, 'Role not found.');
    if (role.key === 'super_admin' || role.editable === false) fail(403, 'The Super Administrator’s permissions cannot be changed.');
    const before = Object.values(role.permissions).reduce((n, a) => n + a.length, 0);
    role.permissions = grantMap(body.permissions);
    persist('admin_roles');
    audit('user_management', 'role.permissions_updated', 'role', role.key, { granted: before }, { granted: Object.values(role.permissions).reduce((n, a) => n + a.length, 0) });
    return one(shapeRole(role));
});
on('put', '/admin/roles/:key', ({ params, body }) => {
    const role = liveRoles().find((r) => r.key === params.key) || fail(404, 'Role not found.');
    if (role.editable === false) fail(403, 'This role cannot be edited.');
    ['name', 'description', 'icon', 'color'].forEach((k) => { if (k in body && body[k] !== undefined) role[k] = body[k]; });
    persist('admin_roles');
    audit('user_management', 'role.updated', 'role', role.key);
    return one(shapeRole(role));
});
on('delete', '/admin/roles/:key', ({ params }) => {
    const role = liveRoles().find((r) => r.key === params.key) || fail(404, 'Role not found.');
    if (role.editable === false || ['super_admin', 'citizen'].includes(role.key)) fail(403, 'This role cannot be archived.');
    const inUse = users().filter((u) => u.role === role.key && u.status !== 'Archived').length;
    if (inUse) fail(422, `${inUse} staff ${inUse === 1 ? 'account still has' : 'accounts still have'} this role. Give them another role first.`);
    role.archived = true;
    persist('admin_roles');
    audit('user_management', 'role.archived', 'role', role.key);
    return one({ key: role.key, archived: true });
});

/* ====================================================================== */
/* Staff access (the Head's switches for Department Staff)                 */
/* ====================================================================== */

const STEPS = [
    ['screen', 'Screen requirements', 'Accept or flag each paper the resident sent, and mark the office’s own steps done.'],
    ['assess', 'Write the assessment', 'Begin a Tulong case’s assessment and send it to the Head with a recommended amount.'],
    ['release', 'Mark ready and release', 'Mark a request ready and record the release, with proof.'],
    ['import', 'Import past records', 'Bring in the office’s past records from a file. These change the office’s official figures.'],
];
const staffAccess = () => collection('admin_staff_access', () => ({
    'Municipal Social Welfare & Development Office': {
        screen: { enabled: true, updated_by: 'Corazon Villareal', updated_at: daysAgo(12, rng(31)) },
        assess: { enabled: true, updated_by: 'Corazon Villareal', updated_at: daysAgo(12, rng(32)) },
    },
    'Office of the Municipal Civil Registrar': { screen: { enabled: true, updated_by: 'Marivic Ong', updated_at: daysAgo(20, rng(33)) } },
}));
function describeAccess(office) {
    const held = staffAccess()[office] || {};
    const u = me();
    return {
        office,
        short: offices().find((o) => o.name === office)?.short || null,
        steps: STEPS.map(([step, label, description]) => ({
            step, label, description, enabled: !!held[step]?.enabled, available: true,
            updated_by: held[step]?.updated_by || null, updated_at: held[step]?.updated_at || null,
        })),
        head_only: ['Final approval', 'Reject', 'Hand a request to another officer'],
        staff: users().filter((x) => x.role === 'department_staff' && x.status === 'Approved' && x.dept === office).map((x) => x.name).sort(),
        offices: ['super_admin', 'municipal_admin'].includes(u.role) ? offices().filter((o) => o.active && o.services > 0).map((o) => o.name) : null,
    };
}
function accessOffice(asked) {
    const u = me();
    const admin = ['super_admin', 'municipal_admin'].includes(u.role);
    if (!admin && u.role !== 'department_head') fail(403, 'Only a Department Head sets what the office’s Staff may do.');
    if (admin) return asked || 'Municipal Social Welfare & Development Office';
    return u.dept;
}
// /admin/staff-access is served by dokyu.js (per-office step availability).

/* ====================================================================== */
/* Feedback desk (support tickets) and helpfulness                         */
/* ====================================================================== */

const TICKET_CATEGORIES = ['Account & Login', 'Dokyu', 'Tulong', 'Technical Issue', 'App Problem', 'Other'];
const TICKETS = [
    // category, subject, body, status, office, assignee, days ago, request ref, staff reply
    ['Account & Login', 'Hindi ko ma-receive ang OTP sa number ko', 'Good day po. Tatlong beses ko na pong sinubukan mag-sign in pero walang dumarating na OTP sa Globe number ko. Ano po ang dapat kong gawin?', 'Submitted', 'ICT Office', null, 0.2, null, null],
    ['Dokyu', 'Barangay Clearance still under review after 5 days', 'I applied for a barangay clearance last week for my job application. It still says Under Review. Is there anything missing?', 'Under Review', 'Office of the Municipal Mayor', 'FD-001', 1, 'DOK-2026-001211', 'Good day! We have forwarded your request to your barangay. The secretary will review it today.'],
    ['Tulong', 'Follow-up on burial assistance for my father', 'Nagsumite po ako ng burial assistance noong isang linggo. Kailan po kaya ma-release? Salamat po.', 'Under Review', 'Municipal Social Welfare & Development Office', 'DS-002', 2, 'TUL-2026-000431', null],
    ['Technical Issue', 'Upload of valid ID keeps failing', 'Every time I upload my PhilSys ID the page says the upload failed. The photo is from my phone camera.', 'Submitted', null, null, 0.5, null, null],
    ['App Problem', 'The app closes when I open Balita', 'Sa phone ko po, nagsasara ang app pag binubuksan ko ang Balita. Android po gamit ko.', 'Submitted', 'ICT Office', 'IO-001', 3, null, null],
    ['Other', 'Suggestion: add a Bikol (Sorsoganon) language option', 'Mas madali po para sa mga lolo at lola kung may Bikol na option ang app.', 'Completed', 'ICT Office', 'IO-001', 12, null, 'Thank you for the suggestion! We have added it to our list for the next update.'],
    ['Dokyu', 'Wrong spelling of my middle name on the Certificate of Residency', 'The certificate I received spells my middle name as "Gordula" but it should be "Gordola". Can this be corrected?', 'Completed', 'Office of the Municipal Mayor', 'FD-001', 9, 'DOK-2026-001174', 'We corrected your middle name and issued a new certificate. You can download it from Dokyu.'],
    ['Tulong', 'Medical assistance: is a photocopy of the PhilHealth ID okay?', 'For medical assistance, pwede po ba ang photocopy lang ng PhilHealth ID ng pasyente?', 'Completed', 'Municipal Social Welfare & Development Office', 'DS-002', 6, null, 'Yes, a clear photocopy is accepted. Please bring the original when you claim the assistance.'],
    ['Account & Login', 'Changed my mobile number, cannot sign in', 'Nagpalit po ako ng SIM. Paano ko po mapapalitan ang number sa account ko?', 'Under Review', 'ICT Office', 'IO-001', 4, null, null],
    ['Dokyu', 'Cedula: where do I pay?', 'Saan po magbabayad ng cedula, sa barangay o sa munisipyo?', 'Completed', "Municipal Treasurer's Office", 'RO-001', 15, null, 'You can pay at the Municipal Treasurer’s Office, window 2, Monday to Friday, 8:00 AM to 5:00 PM.'],
    ['Other', 'Streetlight broken near the covered court', 'Madilim na po sa may covered court namin, sira ang ilaw ng poste. Delikado po sa gabi.', 'Cancelled', null, null, 20, null, 'This is for the barangay to fix. Please report it to your barangay hall. We are closing this ticket.'],
    ['Technical Issue', 'Payment reference not recognized', 'I paid my business permit fee at the cashier but the request still says unpaid.', 'Under Review', "Municipal Treasurer's Office", 'RO-001', 2, 'DOK-2026-001190', null],
    ['Tulong', 'When is the educational assistance released?', 'Kailan po ang release ng educational assistance para sa mga college students?', 'Submitted', 'Municipal Social Welfare & Development Office', null, 1.5, null, null],
    ['Dokyu', 'Can I renew my business permit online?', 'Is the renewal of business permits available online through Dokyu?', 'Completed', 'Office of the Municipal Mayor', null, 25, null, 'Yes. Choose Business Permit (Renewal) in Dokyu and upload last year’s permit.'],
    ['App Problem', 'Notifications are not showing', 'I do not get any notification when my request is updated. I only see it when I open the app.', 'Submitted', null, null, 0.1, null, null],
];
const shortOf = (office) => offices().find((o) => o.name === office)?.short || null;
const tickets = () => collection('admin_support_tickets', () => {
    const r = rng(1801);
    const residents = CITIZENS.length ? CITIZENS : Array.from({ length: 15 }, () => {
        const p = person(r);
        return { account_no: null, name: p.name, barangay: p.barangay };
    });
    return TICKETS.map(([category, subject, body, status, office, assignee, days, requestRef, reply], i) => {
        const c = residents[i % residents.length];
        const created = new Date(Date.now() - days * 86400000 - int(r, 0, 3000) * 1000).toISOString();
        const replyAt = reply ? new Date(new Date(created).getTime() + int(r, 2, 30) * 3600000).toISOString() : null;
        const a = assignee ? ACCOUNTS.find((x) => x.id === assignee) : null;
        return {
            id: i + 1, ref: `TKT-${year()}-${pad(i + 1)}`, category, subject, body, status, office, barangay: c.barangay,
            request_ref: requestRef, assigned_to: a ? { employee_id: a.id, name: a.name } : null,
            response: reply, responded_at: replyAt, resolved_at: ['Completed', 'Cancelled'].includes(status) ? replyAt : null,
            last_activity_at: replyAt || created,
            citizen: { account_no: c.account_no, name: c.name, barangay: c.barangay },
            attachment: i === 3 ? { name: 'philsys-id.jpg', bytes: 2483112 } : null,
            created_at: created,
            messages: reply ? [{ from: 'staff', name: a?.name || 'LGU staff', body: reply, at: replyAt }] : [],
        };
    });
});
function ticketRow(t, detail = false) {
    const row = {
        ref: t.ref, category: t.category, subject: t.subject, body: t.body, status: t.status, office: t.office, office_short: t.office ? shortOf(t.office) : null,
        barangay: t.barangay, request_ref: t.request_ref, assigned_to: t.assigned_to, response: t.response, responded_at: t.responded_at,
        resolved_at: t.resolved_at, last_activity_at: t.last_activity_at, messages_count: t.messages.length, citizen: t.citizen,
        attachment: t.attachment, created_at: t.created_at,
    };
    if (detail) row.messages = clone(t.messages);
    return row;
}
const findTicket = (ref) => find(tickets(), ref) || fail(404, 'Ticket not found.');
const STAFF_STATUSES = ['Submitted', 'Under Review', 'Completed', 'Cancelled'];

on('get', '/admin/support/tickets', ({ query }) => {
    const all = tickets();
    const q = String(query.q || query.search || '').trim().toLowerCase();
    const mine = me().employee_id;
    const rows = all
        .filter((t) => !(query.open && query.open !== '0') || ['Submitted', 'Under Review'].includes(t.status))
        .filter((t) => !query.status || t.status === query.status)
        .filter((t) => !query.category || t.category === query.category)
        .filter((t) => !query.office || t.office === query.office)
        .filter((t) => !(query.mine && query.mine !== '0') || t.assigned_to?.employee_id === mine)
        .filter((t) => !q || [t.ref, t.subject, t.request_ref, t.citizen?.name].some((v) => String(v || '').toLowerCase().includes(q)))
        .sort((a, b) => (a.last_activity_at < b.last_activity_at ? 1 : -1))
        .map((t) => ticketRow(t));
    const res = page(rows, { page: query.page, per_page: query.per_page });
    const n = (s) => all.filter((t) => t.status === s).length;
    res.meta.counts = { open: n('Submitted') + n('Under Review'), new: n('Submitted'), resolved: n('Completed'), closed: n('Cancelled') };
    res.meta.categories = TICKET_CATEGORIES;
    return res;
});
on('get', '/admin/support/tickets/:ref', ({ params }) => one(ticketRow(findTicket(params.ref), true)));
function replyTo(t, message, status) {
    const text = String(message || '').trim();
    if (!text) fail(422, 'Write the reply.', { message: ['Required.'] });
    if (status && !STAFF_STATUSES.includes(status)) fail(422, 'Choose a status.', { status: ['Unknown status.'] });
    const u = me();
    const at = nowIso();
    const before = t.status;
    t.messages.push({ from: 'staff', name: u.name, body: text, at });
    t.response = text;
    t.responded_at = at;
    t.last_activity_at = at;
    if (status) t.status = status;
    else if (t.status === 'Submitted') t.status = 'Under Review';
    t.resolved_at = ['Completed', 'Cancelled'].includes(t.status) ? at : null;
    persist('admin_support_tickets');
    audit('support', 'ticket.replied', 'support_ticket', t.ref, { status: before }, { status: t.status });
    return one(ticketRow(t, true));
}
on('post', '/admin/support/tickets/:ref/reply', ({ params, body }) => replyTo(findTicket(params.ref), body.message, body.status));
on('post', '/admin/support/tickets/:ref/respond', ({ params, body }) => replyTo(findTicket(params.ref), body.response || body.message, body.status));
on('get', '/admin/support/tickets/:ref/assignees', ({ params, query }) => {
    const t = findTicket(params.ref);
    const office = query.office || t.office;
    const rows = users()
        .filter((u) => u.status === 'Approved' && u.role !== 'citizen' && (!office || u.dept === office))
        .map((u) => ({ employee_id: u.employee_id, name: u.name, dept: u.dept, role: u.role }));
    return { data: rows, meta: { office: office || null } };
});
on('post', '/admin/support/tickets/:ref/assign', ({ params, body }) => {
    const t = findTicket(params.ref);
    const before = { office: t.office, assigned_to: t.assigned_to?.employee_id || null };
    if (body.office) t.office = body.office;
    if (body.employee_id) {
        const u = users().find((x) => x.employee_id === body.employee_id && x.status === 'Approved');
        if (!u || (t.office && u.dept !== t.office)) fail(422, 'That officer cannot take tickets for this office.', { employee_id: ['Not an assignee for this office.'] });
        t.assigned_to = { employee_id: u.employee_id, name: u.name };
    } else if (body.office) {
        t.assigned_to = null;
    }
    if (t.status === 'Submitted') t.status = 'Under Review';
    t.last_activity_at = nowIso();
    persist('admin_support_tickets');
    audit('support', 'ticket.assigned', 'support_ticket', t.ref, before, { office: t.office, assigned_to: t.assigned_to?.employee_id || null });
    return one(ticketRow(t, true));
});

/* ====================================================================== */
/* Site content (privacy, terms, support, FAQs, tutorials)                 */
/* ====================================================================== */

const FAQS = [
    ['How do I request a Barangay Clearance online?', 'Open Dokyu, choose Barangay Clearance, fill in the purpose and upload a valid ID. You are told when it is ready to claim or download.', 'Dokyu', 48, 3],
    ['How long does a document request take?', 'Most barangay documents are ready within 1 to 3 working days. Civil registry documents may take longer when the record has to be checked.', 'Dokyu', 37, 9],
    ['What IDs are accepted?', 'Any government-issued ID with your photo: PhilSys (National ID), driver’s license, passport, UMID, postal ID, voter’s ID or senior citizen ID.', 'Account', 29, 2],
    ['How do I apply for medical or burial assistance?', 'Open Tulong, choose the type of assistance and upload the requirements listed on the form. The MSWDO reviews it and tells you when to claim.', 'Tulong', 33, 6],
    ['I did not receive my OTP. What should I do?', 'Wait one minute and tap Resend. Check that your number is correct and has signal. If it still does not arrive, send a support ticket.', 'Account', 21, 11],
    ['Where do I pay the fees?', 'Fees are paid at the Municipal Treasurer’s Office or at your barangay hall for barangay documents. The cashier issues the official receipt.', 'Payments', 18, 4],
    ['Can someone else claim my document?', 'Yes, with an authorization letter, your ID and their own ID.', 'Dokyu', 12, 1],
    ['How do I change my mobile number?', 'Go to Profile, then Account, and change your number. You will receive an OTP on the new number to confirm it.', 'Account', 9, 5],
];
const TUTORIALS = [
    ['Creating your Pilar account', 'Getting started', '2:45', 'user-round-check', 'Sign up, confirm your number and complete your profile.', 31, 2],
    ['Requesting a document in Dokyu', 'Dokyu', '3:10', 'file-text', 'From choosing a document to downloading or claiming it.', 26, 3],
    ['Applying for assistance in Tulong', 'Tulong', '3:40', 'hand-heart', 'What to prepare and how to follow up your application.', 19, 1],
    ['Reporting an incident', 'Sakuna', '1:55', 'bell', 'Report flooding, landslides and other incidents in your barangay.', 11, 0],
    ['Booking an appointment', 'Appointments', '1:30', 'calendar-clock', 'Choose an office, a day and a time.', 7, 2],
];
const rateKey = (text) => Array.from(String(text || '').trim()).slice(0, 160).join('');
const siteContent = () => collection('admin_site_content', () => {
    const sc = fixtures.pilar_site_content || {};
    const help = (rows, keyIndex, yesIndex) => Object.fromEntries(rows.map((row) => [rateKey(row[keyIndex]), { helpful: row[yesIndex], not_helpful: row[yesIndex + 1] }]));
    return {
        privacy: { ...clone(sc.privacy_policy || {}), version: 3 },
        terms: { ...clone(sc.terms_conditions || {}), version: 2 },
        support: { title: 'Support Information', effective_date: sc.support?.last_updated || dayOffset(-60), ...clone(sc.support || {}), version: 4, sections: [] },
        faqs: {
            title: 'Frequently Asked Questions', intro: 'Answers to what residents ask most about Pilar’s online services.', version: 2,
            effective_date: dayOffset(-40), last_updated: dayOffset(-40), last_updated_by: 'Paolo Reyes',
            sections: FAQS.map(([q, a, category]) => ({ q, a, category })), helpfulness: help(FAQS, 0, 3),
        },
        tutorials: {
            title: 'Video Tutorials', intro: 'Short videos on using the Pilar app and website.', version: 1,
            effective_date: dayOffset(-75), last_updated: dayOffset(-75), last_updated_by: 'Paolo Reyes',
            sections: TUTORIALS.map(([title, category, duration, icon, description]) => ({ title, category, duration, icon, url: '', description })),
            helpfulness: help(TUTORIALS, 0, 5),
        },
    };
});
const DOC_ALIASES = { privacy: 'privacy', privacy_policy: 'privacy', terms: 'terms', terms_conditions: 'terms', support: 'support', faqs: 'faqs', tutorials: 'tutorials' };
const docOut = (key) => {
    const d = siteContent()[key];
    return { key, ...clone(d), sections: d.sections || [] };
};

on('get', '/admin/settings/site-content', () => list(Object.keys(siteContent()).map((key) => {
    const d = siteContent()[key];
    return { key, title: d.title, version: d.version, effective_date: d.effective_date, last_updated: d.last_updated, last_updated_by: d.last_updated_by };
})));
on('get', '/admin/settings/site-content/:key', ({ params }) => {
    const key = DOC_ALIASES[params.key];
    if (!key) fail(404, 'No such document.');
    return one(docOut(key));
});
on('post', '/admin/settings/site-content/:key', ({ params, body }) => {
    const key = DOC_ALIASES[params.key];
    if (!key) fail(404, 'No such document.');
    const d = siteContent()[key];
    if (key === 'faqs' || key === 'tutorials') {
        const need = key === 'faqs' ? ['q', 'a', 'category'] : ['title'];
        const errors = {};
        (body.sections || []).forEach((s, i) => need.forEach((f) => {
            if (!String(s?.[f] || '').trim()) errors[`sections.${i}.${f}`] = ['Required.'];
        }));
        if (Object.keys(errors).length) fail(422, 'Some items need fixing.', errors);
    } else if (!String(body.title || '').trim()) {
        fail(422, 'Give the document a title.', { title: ['Required.'] });
    }
    const before = { version: d.version };
    ['title', 'effective_date', 'intro', 'office_hours', 'office_hours_fil'].forEach((k) => { if (k in body && body[k] !== undefined) d[k] = body[k]; });
    if (Array.isArray(body.sections)) d.sections = clone(body.sections);
    if (key === 'support' && Array.isArray(body.channels)) d.channels = clone(body.channels);
    d.version = (Number(d.version) || 0) + 1;
    d.last_updated = today();
    d.last_updated_by = me().name;
    persist('admin_site_content');
    audit('settings', 'site_content.published', 'site_content', key, before, { version: d.version });
    return one(docOut(key));
});

on('get', '/admin/support/helpfulness', () => {
    const sc = siteContent();
    const rows = [];
    ['faqs', 'tutorials'].forEach((doc) => {
        Object.entries(sc[doc]?.helpfulness || {}).forEach(([item, v]) => rows.push({ doc_key: doc, item, helpful: v.helpful || 0, not_helpful: v.not_helpful || 0 }));
    });
    return list(rows);
});

/* ====================================================================== */
/* Settings: general, notifications, branding, portal settings, system     */
/* ====================================================================== */

const settings = () => collection('admin_settings', () => ({
    general: { default_language: 'English', timezone: TZ },
    notifications: {
        new_document_requests: true, new_assistance_requests: true, new_incident_reports: true,
        overdue_requests: true, weekly_summary: false, balita_reviews: true,
    },
    branding: { theme: 'Brand Blue', municipality_name: null, version: 2, effective_date: dayOffset(-14), published_by: 'Ricardo Villanueva', seal_url: SEAL },
}));
const THEMES = ['Brand Blue', 'Navy', 'Gold', 'Emerald'];

on('get', '/admin/settings/general', () => one({ municipality: 'Pilar', province: 'Sorsogon', region: fixtures.pilar?.region || 'Region V (Bicol Region)', settings: clone(settings().general) }));
on('put', '/admin/settings/general', ({ body }) => {
    const g = settings().general;
    const entries = body.key ? [[body.key, body.value]] : Object.entries(body);
    entries.forEach(([k, v]) => {
        if (k === 'default_language' && !['English', 'Filipino'].includes(v)) fail(422, 'Choose English or Filipino.', { value: ['Unknown language.'] });
        const before = g[k];
        g[k] = v;
        audit('settings', 'settings.updated', 'setting', k, { value: before }, { value: v });
    });
    persist('admin_settings');
    return one({ municipality: 'Pilar', province: 'Sorsogon', settings: clone(g) });
});
on('get', '/admin/settings/notifications', () => one(clone(settings().notifications)));
on('put', '/admin/settings/notifications', ({ body }) => {
    const n = settings().notifications;
    Object.entries(body).forEach(([k, v]) => {
        if (k in n && typeof v === 'boolean') {
            audit('settings', 'settings.updated', 'setting', 'notifications.' + k, { value: n[k] }, { value: v });
            n[k] = v;
        }
    });
    persist('admin_settings');
    return one(clone(n));
});
on('get', '/admin/settings/branding', () => one({ themes: THEMES, current: clone(settings().branding), seal_url: SEAL }));
on('post', '/admin/settings/branding', ({ body }) => {
    if (!THEMES.includes(body.theme)) fail(422, 'Choose one of the themes.', { theme: ['Unknown theme.'] });
    const b = settings().branding;
    const before = { theme: b.theme, municipality_name: b.municipality_name, version: b.version };
    Object.assign(b, {
        theme: body.theme, municipality_name: body.municipality_name ? String(body.municipality_name).trim() : null,
        version: (Number(b.version) || 0) + 1, effective_date: today(), published_by: me().name, seal_url: SEAL,
    });
    persist('admin_settings');
    audit('settings', 'branding.published', 'branding', 'version ' + b.version, before, { theme: b.theme, municipality_name: b.municipality_name, version: b.version });
    return one({ themes: THEMES, current: clone(b) });
});
on('get', '/portal-settings', () => {
    const s = settings();
    return one({
        default_language: s.general.default_language === 'Filipino' ? 'fil' : 'en',
        branding: { theme: s.branding.theme, municipality_name: s.branding.municipality_name, version: s.branding.version, seal_url: SEAL },
        municipality: 'Pilar', province: 'Sorsogon',
    });
});

on('get', '/admin/system/status', () => {
    const now = Date.now();
    const nextAt = (ms) => new Date(Math.ceil(now / ms) * ms).toISOString();
    const nextDaily = (hour, weekday = null) => {
        const d = new Date();
        d.setHours(hour, 0, 0, 0);
        while (d.getTime() <= now || (weekday !== null && d.getDay() !== weekday)) d.setDate(d.getDate() + 1);
        return d.toISOString();
    };
    const backupAt = new Date(now - 6 * 3600000);
    return one({
        health: {
            status: 'ok',
            checks: {
                database: { status: 'ok', latency_ms: 2.4 },
                migrations: { status: 'ok', detail: 'Every migration has run.' },
                storage: { status: 'ok', latency_ms: 1.2 },
                cache: { status: 'ok', latency_ms: 0.6 },
                contract: { status: 'ok', detail: 'The portal and the API agree on contract 1.0.' },
            },
        },
        versions: { release: '2026.12.1', contract: '1.0', environment: 'production', timezone: TZ },
        background: {
            scheduler_last_run: new Date(now - 35000).toISOString(), queued_jobs: 0, failed_jobs: 0,
            scheduled: [
                { task: 'pilar:notifications deliver', expression: '* * * * *', next_due: nextAt(60000) },
                { task: 'scheduler-heartbeat', expression: '* * * * *', next_due: nextAt(60000) },
                { task: 'pilar:identity-checks', expression: '*/5 * * * *', next_due: nextAt(300000) },
                { task: 'pilar:event-reminders', expression: '0 * * * *', next_due: nextAt(3600000) },
                { task: 'pilar:notifications overdue', expression: '0 8 * * *', next_due: nextDaily(8) },
                { task: 'pilar:appointment-reminders', expression: '0 8 * * *', next_due: nextDaily(8) },
                { task: 'pilar:notifications weekly', expression: '0 8 * * 1', next_due: nextDaily(8, 1) },
            ],
        },
        notifications_24h: {
            in_app: { Released: 214 },
            email: { Released: 47, 'Pending Review': 2, Cancelled: 5 },
            push: { Released: 96, Rejected: 3 },
            sms: { Cancelled: 18 },
        },
        integrations: {
            mail: { driver: 'smtp', from: 'no-reply@pilar.gov.ph', sends: true },
            sms: { driver: null, sends: false, note: 'No SMS gateway is connected: residents are told in the app and by email.' },
            identity_checks: { driver: 'didit', key_set: true, environment: 'live' },
            upload_scanning: { mode: 'clamav', note: 'Every upload is scanned before it is kept.', stub_allowed: false },
            payments: { connected: true, providers: ['GCash', 'Maya'], note: 'Residents pay Dokyu fees online with GCash or Maya; the cashier checks each payment and issues the official receipt. Paying at the cashier is still accepted.' },
            web_url: window.location.origin,
        },
        storage: { free_bytes: 171.4 * 1024 ** 3, total_bytes: 256 * 1024 ** 3 },
        backup: {
            status: 'ok', finished_at: backupAt.toISOString(), size_bytes: 1.86 * 1024 ** 3,
            file: `pilar-${backupAt.toLocaleDateString('en-CA', { timeZone: TZ })}.sql.gz`, destination: 'Off-site storage',
        },
    });
});
on('post', '/admin/system/test-email', () => {
    const u = me();
    audit('settings', 'system.test_email', 'setting', 'mail', null, { to: u.email });
    return one({ driver: 'smtp', to: u.email, sent: true });
});

/* ====================================================================== */
/* What the dashboards count (modules/dashboard.js)                        */
/* ====================================================================== */

/** The review queues of Communications and the Feedback desk, from their own stores. */
export function dashboardQueues(employeeId = null) {
    const open = tickets().filter((t) => !['Completed', 'Cancelled'].includes(t.status));
    return {
        tickets_open: open.length,
        tickets_mine: employeeId ? open.filter((t) => t.assigned_to?.employee_id === employeeId).length : 0,
        balita_review: announcements().filter((a) => a.status === 'Pending Review').length,
        events_review: events().filter((e) => e.status === 'Pending Review').length,
        review_queue: [
            ...announcements().filter((a) => a.status === 'Pending Review').map((a) => ({ id: a.id, kind: 'post', title: a.title, writer: a.author, barangay: a.barangay || null, waiting_since: a.created_at })),
            ...events().filter((e) => e.status === 'Pending Review').map((e) => ({ id: e.id, kind: 'event', title: e.title, writer: e.created_by, barangay: e.barangay || null, waiting_since: e.created_at })),
        ],
    };
}

/** The Communications records (Balita posts, events, banners, registrations, comments) for the dashboards. */
export function dashboardCommunications() {
    const t = today();
    return {
        posts: announcements().map((a) => ({ id: a.id, title: a.title, category: a.category, barangay: a.barangay || null, author: a.author, author_id: a.author_id, status: a.status, created_at: a.created_at, published_at: a.published_at, publish_at: a.publish_at, likes: Number(a.likes) || 0, shares: Number(a.shares) || 0, review_remarks: a.review_remarks })),
        events: events().map((e) => ({ id: e.id, key: e.key, title: e.title, date: e.date, status: e.status, created_by: e.created_by, created_at: e.created_at })),
        banners: banners().map((b) => ({ id: b.id, status: b.status, live: b.status === 'Released' && (!b.start_date || b.start_date <= t) && (!b.end_date || b.end_date >= t) })),
        registrations: registrations().map((x) => ({ event_key: x.event_key, cancelled: !!x.cancelled_at })),
        comments: comments().map((c) => ({ parent_id: c.parent_id, kind: c.kind, hidden: !!c.hidden })),
    };
}
