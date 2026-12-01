/**
 * Demo backend core: an in-browser stand-in for the Pilar API, so the
 * Administrative Portal can be used with no server (VITE_DEMO_MODE=true).
 *
 * Module files under ./modules register handlers with on(); client.js swaps
 * axios's adapter for handle() below. Data is seeded once and kept in this
 * browser's localStorage, so an approval on one page is still there on the
 * next. "Reset demo data" = clear site data, or call window.pilarDemoReset().
 */
import fixtures from './fixtures.json';

export { fixtures };

const routes = [];
const PREFIX = 'pilar_demo_v3:';

/** Register a handler: on('get', '/admin/residents/:id', ({ params, query, body }) => ...). */
export function on(method, pattern, handler) {
    const keys = [];
    const source = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\/:([A-Za-z_]+)/g, (_, key) => {
        keys.push(key);
        return '/([^/]+)';
    });
    routes.push({ method: method.toLowerCase(), re: new RegExp(`^${source}/?$`), keys, handler });
}

/* ---------- persistence ---------- */

const memory = new Map();

function storage() {
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

/** A named, persisted array (or object). seed() runs once per browser. */
export function collection(name, seed) {
    if (memory.has(name)) return memory.get(name);
    let value = null;
    try {
        const raw = storage()?.getItem(PREFIX + name);
        if (raw) value = JSON.parse(raw);
    } catch {
        value = null;
    }
    if (value === null) value = seed();
    memory.set(name, value);
    persist(name);
    return value;
}

export function persist(name) {
    try {
        storage()?.setItem(PREFIX + name, JSON.stringify(memory.get(name)));
    } catch {
        // Storage full or blocked: the demo keeps working for this page view.
    }
}

window.pilarDemoReset = () => {
    const store = storage();
    if (store) Object.keys(store).filter((k) => k.startsWith(PREFIX)).forEach((k) => store.removeItem(k));
    memory.clear();
};

/* ---------- deterministic randomness ---------- */

export function rng(seed = 1) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const pick = (r, list) => list[Math.floor(r() * list.length)];
export const int = (r, min, max) => min + Math.floor(r() * (max - min + 1));

/** ISO date `days` before today (negative = future), at a random working hour. */
export function daysAgo(days, r = Math.random) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    d.setHours(8 + Math.floor(r() * 9), Math.floor(r() * 60), 0, 0);
    return d.toISOString();
}

export const dateOnly = (iso) => iso.slice(0, 10);

/* ---------- Pilar reference data ---------- */

export const BARANGAYS = fixtures.pilar.barangays;
export const MUNICIPALITY = 'Pilar';
export const PROVINCE = 'Sorsogon';

// Common Bicol given names and surnames. Fictional people only.
export const FIRST_NAMES_F = ['Maricel', 'Liza', 'Rosario', 'Joy', 'Grace', 'Analyn', 'Cristina', 'Josephine', 'Marites', 'Lorna', 'Rowena', 'Jocelyn', 'Elvira', 'Nenita', 'Shiela', 'Kristine', 'Mylene', 'Aileen', 'Princess', 'Jenny', 'Teresita', 'Erlinda', 'Rhea', 'Divina'];
export const FIRST_NAMES_M = ['Ramon', 'Felipe', 'Arnel', 'Rodel', 'Noel', 'Romeo', 'Kevin', 'Jose', 'Eduardo', 'Rogelio', 'Danilo', 'Reynaldo', 'Marlon', 'Jerome', 'Ronnie', 'Alvin', 'Benjie', 'Christian', 'Nestor', 'Ernesto', 'Juanito', 'Allan', 'Mark', 'Dennis'];
export const SURNAMES = ['Lagarde', 'Gordola', 'Dioneda', 'Habla', 'Lomibao', 'Gamba', 'Espinas', 'Berdin', 'Ferreras', 'Dematera', 'Gerona', 'Jamisola', 'Bonto', 'Grajo', 'Dichoso', 'Baldo', 'Gallanosa', 'Escandor', 'Hamor', 'Lasala', 'Fortes', 'Dasco', 'Gotladera', 'Labalan', 'Golpeo', 'Bermas', 'Encinares', 'Furio', 'Guab', 'Lucañas', 'Destura', 'Ditan', 'Jardin', 'Lanuza', 'Mendones', 'Ocfemia', 'Rebusi', 'Tolosa', 'Villareal', 'Yanson'];

export function person(r) {
    const sex = r() < 0.52 ? 'Female' : 'Male';
    const first = pick(r, sex === 'Female' ? FIRST_NAMES_F : FIRST_NAMES_M);
    const middle = pick(r, SURNAMES);
    const last = pick(r, SURNAMES.filter((s) => s !== middle));
    const age = int(r, 18, 82);
    const birth = new Date();
    birth.setFullYear(birth.getFullYear() - age, int(r, 0, 11), int(r, 1, 28));
    return {
        first_name: first,
        middle_name: middle,
        last_name: last,
        name: `${first} ${middle.charAt(0)}. ${last}`,
        sex,
        age,
        birthdate: dateOnly(birth.toISOString()),
        barangay: pick(r, BARANGAYS),
        purok: `Purok ${int(r, 1, 7)}`,
        mobile: `09${int(r, 15, 99)}${String(int(r, 0, 9999999)).padStart(7, '0')}`,
        civil_status: pick(r, ['Single', 'Married', 'Married', 'Widowed', 'Separated']),
    };
}

/* ---------- response helpers ---------- */

function matches(row, query) {
    const search = query.search ?? query.q ?? query.query ?? '';
    if (search && !JSON.stringify(row).toLowerCase().includes(String(search).toLowerCase())) return false;
    for (const [key, value] of Object.entries(query)) {
        if (['search', 'q', 'query', 'page', 'per_page', 'sort', 'include', 'fields', 'from', 'to', 'period'].includes(key)) continue;
        if (value === undefined || value === null || value === '' || value === 'all' || value === 'All') continue;
        if (!(key in row) || typeof row[key] === 'object') continue;
        const wanted = String(value).split(',').map((v) => v.trim().toLowerCase());
        if (!wanted.includes(String(row[key]).toLowerCase())) return false;
    }
    return true;
}

/** A Laravel-style paginated list envelope, filtered and sorted from the query. */
export function page(rows, query = {}) {
    let list = rows.filter((row) => matches(row, query));
    if (query.sort) {
        const desc = String(query.sort).startsWith('-');
        const key = String(query.sort).replace(/^-/, '');
        list = [...list].sort((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * (desc ? -1 : 1));
    }
    const perPage = Math.max(1, Math.min(100, Number(query.per_page) || 25));
    const current = Math.max(1, Number(query.page) || 1);
    const total = list.length;
    const lastPage = Math.max(1, Math.ceil(total / perPage));
    const data = list.slice((current - 1) * perPage, current * perPage);
    return {
        data,
        meta: { current_page: current, last_page: lastPage, per_page: perPage, total, from: total ? (current - 1) * perPage + 1 : null, to: (current - 1) * perPage + data.length },
        links: { first: null, last: null, prev: null, next: null },
    };
}

export const one = (data) => ({ data });

/** Throw from a handler to answer with an error status. */
export function fail(status, message, errors = undefined) {
    const error = new Error(message);
    error.demoResponse = { status, data: { message, ...(errors ? { errors } : {}) } };
    throw error;
}

/** Find a row by any of the usual id fields. */
export function find(rows, id) {
    const key = decodeURIComponent(String(id));
    return rows.find((row) => [row.id, row.ref, row.code, row.key, row.uuid, row.account_no, row.employee_id, row.control_no].map(String).includes(key));
}

export function nextId(rows) {
    return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1;
}

/* ---------- the axios adapter ---------- */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parse(config) {
    let url = config.url || '';
    const base = config.baseURL || '';
    if (base && url.startsWith(base)) url = url.slice(base.length);
    url = url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/api\/v1(?=\/)/, '').replace(/^\/api(?=\/)/, '');
    const [path, search] = url.split('?');
    const query = { ...Object.fromEntries(new URLSearchParams(search || '')), ...(config.params || {}) };
    let body = config.data;
    if (typeof body === 'string') {
        try {
            body = JSON.parse(body);
        } catch {
            // Not JSON: leave as is.
        }
    } else if (typeof FormData !== 'undefined' && body instanceof FormData) {
        body = Object.fromEntries([...body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : { name: v.name, size: v.size }]));
    }
    return { method: (config.method || 'get').toLowerCase(), path: path.replace(/\/+$/, '') || '/', query, body: body || {} };
}

function respond(config, status, data) {
    if (config.responseType === 'blob' && !(data instanceof Blob)) {
        const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
        data = new Blob([text], { type: typeof data === 'string' ? 'text/csv' : 'application/json' });
    }
    return { data, status, statusText: status < 400 ? 'OK' : 'Error', headers: { 'content-type': 'application/json' }, config, request: {} };
}

export async function handle(config) {
    const { method, path, query, body } = parse(config);
    // keepalive: a write sent as the page navigates away lands at once.
    if (!config.keepalive) await sleep(120 + Math.random() * 230);
    if (config.signal?.aborted) {
        const error = new Error('canceled');
        error.name = 'CanceledError';
        error.code = 'ERR_CANCELED';
        throw error;
    }

    let result;
    try {
        const route = routes.find((r) => r.method === method && r.re.test(path));
        if (route) {
            const match = path.match(route.re);
            const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
            result = await route.handler({ params, query, body, config, path });
        } else if (method === 'get') {
            // Not modelled: an empty list reads as "nothing yet", never an error.
            result = page([], query);
        } else {
            result = { data: { id: Date.now(), ...body }, message: 'Saved.' };
        }
    } catch (err) {
        if (err.demoResponse) {
            const error = new Error(err.message);
            error.isAxiosError = true;
            error.config = config;
            error.response = respond(config, err.demoResponse.status, err.demoResponse.data);
            throw error;
        }
        console.error('[demo api]', method.toUpperCase(), path, err);
        const error = new Error(err.message);
        error.isAxiosError = true;
        error.config = config;
        error.response = respond(config, 500, { message: 'Demo data error: ' + err.message });
        throw error;
    }
    return respond(config, 200, result ?? { data: null });
}
