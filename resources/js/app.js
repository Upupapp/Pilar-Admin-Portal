import './bootstrap';
import api, { DEMO_MODE } from './api/client';
import { resource } from './api/resource';
import { specForm } from './api/form';
import { residentImport, reasonText } from './resident-import-ui';
import { requestImport } from './request-import-ui';
import { docTemplatesStore, verifyStrip, qrSvg } from './shared-docs';
import { dashboardHost, deptDashboard, brgyDashboard, areaDashboard, printableReports, reportSheet, tulongReport } from './dashboards';
import { sakunaReport, incidentReportPrint } from './sakuna-report';
import Alpine from 'alpinejs';
import focus from '@alpinejs/focus';
import { createIcons } from 'lucide';
import icons from './lucide-icons';
import * as DokyuEditor from './dokyu-editor';
import { registerLazyPartials } from './lazy-partial';
import { registerNotifications } from './notifications';
import { installSelectMenus, uiZoom } from './select-menu';

// Every <select>'s option list is the portal's own (resources/js/select-menu.js).
installSelectMenus();
// The page's CSS zoom, for inline handlers that place popups from a rect.
window.uiZoom = uiZoom;

// x-trap gives modals a real focus trap and, on close, restores focus to the
// element that opened them. Both are required for a keyboard-only user to get
// back out of a dialog (TAB 10), and doing it in the plugin rather than by hand
// keeps Tab/Shift-Tab correct across x-teleport.
Alpine.plugin(focus);
// x-lazy-partial: a window kept out of the page's HTML (see lazy-partial.js).
registerLazyPartials(Alpine);

window.Alpine = Alpine;
// The one HTTP client (resources/js/api/client.js). Exposed globally for the
// same reason html2pdf is: inline Alpine expressions call it
// directly. Do NOT add a per-page fetch() -- base URL, auth header, request id,
// timeout, cancellation and the 401/403/422/5xx mapping all live in there.
window.PilarApi = api;
// TAB 11: html2pdf.js is loaded ON DEMAND, not on every page. It was a static
// import, so the login screen shipped a PDF engine (html2pdf bundles jsPDF and
// html2canvas) it can never use. The loader caches its promise, so concurrent
// callers share one download. (Chart.js went 2026-10-08: every chart is the
// clay SVG doughnut and trend, or the pressed track bars.)
let pdfModulePromise = null;

window.loadHtml2Pdf = () => {
    if (!pdfModulePromise) {
        pdfModulePromise = import('html2pdf.js').then((m) => {
            window.html2pdf = m.default;

            return m.default;
        });
    }

    return pdfModulePromise;
};

// A list as a PDF, next to every CSV/Excel download (owner, 2026-10-15). The
// table renderer and jsPDF load on the first click only (resources/js/table-pdf.js).
let tablePdfModule = null;
const tablePdfLoad = () => (tablePdfModule ??= import('./table-pdf'));
window.tablePdf = (rows, options) => tablePdfLoad().then((m) => m.tablePdf(rows, options));
window.reportPdf = (sections, options) => tablePdfLoad().then((m) => m.reportPdf(sections, options));
window.rowsFromCsv = (csv) => tablePdfLoad().then((m) => m.rowsFromCsv(csv));

// Reading an uploaded PDF inside the portal (Pilar bugs QA, 2026-10-06:
// staff had to download every document to read it). The backend serves
// uploads as downloads only ("never serve an uploaded file inline from the
// application origin", the backend master command's file-upload section), and
// that still holds: the file is fetched as data and PDF.js draws its pages as
// pictures. It is never opened as a document on the portal's own origin, and
// none of its scripts run (no evaluation, no XFA, no scripting layer).
// Loaded only when a PDF is first shown, like Chart.js above.
let pdfjsPromise = null;
window.loadPdfJs = () => {
    if (!pdfjsPromise) {
        pdfjsPromise = Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([pdfjs, worker]) => {
            pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

            return pdfjs;
        });
    }

    return pdfjsPromise;
};

// What the viewer can show for an uploaded file: 'pdf', an image type
// (raster only: png, jpeg, gif, webp), or null for anything else. `mime` may
// also carry the file name, since a stored file's URL has no extension.
window.previewKind = (url, mime) => {
    if (!url) return null;
    const s = String(mime || '');
    const image = (ext) => 'image/' + (ext.toLowerCase() === 'jpg' ? 'jpeg' : ext.toLowerCase());
    if (/application\/pdf/i.test(s)) return 'pdf';
    let m = s.match(/image\/(png|jpe?g|gif|webp)\b/i);
    if (m) return image(m[1]);
    if (/\.pdf\b/i.test(s)) return 'pdf';
    m = s.match(/\.(png|jpe?g|gif|webp)\b/i);
    return m ? image(m[1]) : null;
};

// An uploaded photo, shown in the portal (Pilar bugs QA follow-up,
// 2026-10-06: the eye icon showed "cannot be shown here" for every image).
// The API sends each file as a download (octet-stream, nosniff) from its own
// origin, so the page reads the bytes and shows them as the raster type the
// upload declared, the way PDF.js draws a PDF. Nothing in a raster image runs.
window.imageBlobUrl = async (url, type) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error('file ' + res.status);
    return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }));
};

// An <img> source for a photo that may be the API's file (a download, which a
// plain <img> will not draw) or one just taken here (data: or blob:, drawn as
// is). The reopened proof of release was blank for exactly that reason
// (Pilar QA, 2026-10-07).
window.viewableImage = async (url, mime) => {
    if (!url) return '';
    if (/^(data|blob):/.test(url)) return url;
    return window.imageBlobUrl(url, window.previewKind(url, mime) || 'image/jpeg');
};

// `canvasClass` styles each page; a thumbnail draws page 1 only, edge to edge.
// `isCurrent`: false once the viewer has moved on to another file. Nothing more
// is drawn into `el` then, and the result is null: a long scan still drawing
// put its pages under the next file's title, so an officer read the wrong
// document while checking requirements (sweep 2026-11-18).
window.renderPdfInto = async (el, url, { maxPages = 15, canvasClass = 'block w-full h-auto rounded-lg border border-slate-200 bg-white mb-2', isCurrent = () => true } = {}) => {
    const pdfjs = await window.loadPdfJs();
    const res = await fetch(url);
    if (!res.ok) throw new Error('file ' + res.status);
    const data = await res.arrayBuffer();
    if (!isCurrent()) return null;
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false }).promise;
    const stale = () => {
        if (isCurrent()) return false;
        doc.destroy();
        return true;
    };
    if (stale()) return null;
    el.replaceChildren();
    const width = el.clientWidth || 600;
    for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
        const page = await doc.getPage(n);
        if (stale()) return null;
        const scale = (width / page.getViewport({ scale: 1 }).width) * Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.className = canvasClass;
        canvas.setAttribute('aria-label', 'Page ' + n + ' of ' + doc.numPages);
        el.appendChild(canvas);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        if (stale()) return null;
    }

    return doc.numPages;
};

// Saving an uploaded file under a readable name (resident portal, 2026-10-07:
// "Aking mga Dokumento" had no download). The API's signed link is a download
// from its own origin, and a browser ignores a link's download name across
// origins, so the page reads the bytes and saves them itself.
window.downloadFile = async (url, name) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error('file ' + res.status);
    const blobUrl = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = name || 'document';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
};

// A file name from a document's title and stored extension: no path or
// reserved characters, at most 80 characters, the extension once.
window.downloadName = (name, ext) => {
    let base = String(name || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'document';
    const e = String(ext || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (e && !base.toLowerCase().endsWith('.' + e)) base += '.' + e;
    return base;
};

// Windows stacked on one another: the Prepared Document over its request, or a
// document viewer or the camera opened inside one. Every <x-ui.modal> listens
// for Escape on the whole window, so one key closed the viewer AND the request
// behind it, and the officer was back on the list (live check, 2026-10-06).
// Escape now closes only the window opened last; a viewer or the camera
// ([data-modal-overlay]) closes itself first. The page behind stays locked
// while any window is still open.
const openLayers = [];
window.modalLayer = (layer, open) => {
    const i = openLayers.indexOf(layer);
    if (open && i === -1) openLayers.push(layer);
    if (!open && i !== -1) openLayers.splice(i, 1);
    document.body.classList.toggle('overflow-hidden', openLayers.length > 0);
    document.querySelector('main')?.classList.toggle('overflow-hidden', openLayers.length > 0);
};
// A sitio as a list line: "Sitio Ilaya" for "Ilaya", but a value that already
// says Sitio or Purok as it is (an imported file wrote "Sitio Ilaya", and the
// list read "Sitio Sitio Ilaya": flows review, 2026-11-20).
window.sitioLabel = (sitio) => {
    const v = String(sitio ?? '').trim();
    if (!v) return '';
    return /^(sitio|purok|zone|prk)\b/i.test(v) ? v : 'Sitio ' + v;
};
window.closesOnEscape = (layer) => openLayers[openLayers.length - 1] === layer
    && ![...document.querySelectorAll('[data-modal-overlay]')].some((o) => o.getClientRects().length > 0);

// "Take Photo" for Proof of Release. A desktop browser ignores <input capture>,
// so the button opened the file picker like "Upload Photo" (Pilar bugs QA,
// 2026-10-06). On a computer this opens the webcam in a dialog and resolves
// with the captured JPEG, or null when cancelled. It resolves undefined when
// the caller should fall back to the file input instead: on a phone (whose
// own camera input is better), with no camera, or with access refused.
window.takePhoto = async () => {
    if (window.matchMedia?.('(pointer: coarse)').matches) return undefined;
    return openCamera({ facingMode: 'environment', title: 'Take a photo', capture: 'Capture', cancel: 'Cancel', fileName: 'proof-of-release' });
};

// The registration selfie (2026-10-09): LIVE camera only, front-facing, on a
// phone and a computer alike - never a file, so the identity check's
// liveness test sees a capture taken now, not an old photo. Resolves the
// JPEG, null when cancelled, or undefined with no camera or access refused
// (the caller says so; there is deliberately no file fallback).
window.takeSelfie = (labels = {}) => openCamera({
    facingMode: 'user',
    mirror: true,
    title: labels.title || 'Take a selfie',
    capture: labels.capture || 'Capture',
    cancel: labels.cancel || 'Cancel',
    fileName: 'selfie',
});

async function openCamera({ facingMode, mirror = false, title, capture, cancel, fileName }) {
    if (!navigator.mediaDevices?.getUserMedia) return undefined;
    let stream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode }, audio: false });
    } catch (e) {
        return undefined;
    }

    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'fixed inset-0 z-[100] flex items-center justify-center p-4 bg-navy-950/70';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', title);
        overlay.setAttribute('data-modal-overlay', '');
        overlay.innerHTML = '<div class="bg-white rounded-2xl shadow-float w-full max-w-lg p-4 space-y-3">'
            + '<p class="text-sm font-semibold text-navy-900"></p>'
            + '<video autoplay playsinline muted class="w-full rounded-xl bg-black aspect-video object-contain"></video>'
            + '<div class="flex justify-end gap-2">'
            + '<button type="button" data-act="cancel" class="px-4 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl"></button>'
            + '<button type="button" data-act="shoot" class="px-4 py-2 text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 rounded-xl"></button>'
            + '</div></div>';
        // Labels as text, never as markup.
        overlay.querySelector('p').textContent = title;
        overlay.querySelector('[data-act=cancel]').textContent = cancel;
        overlay.querySelector('[data-act=shoot]').textContent = capture;
        if (mirror) overlay.querySelector('video').style.transform = 'scaleX(-1)';
        document.body.appendChild(overlay);
        const video = overlay.querySelector('video');
        video.srcObject = stream;
        // Escape cancels the camera only, not the request window under it.
        const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
        const done = (file) => {
            stream.getTracks().forEach((t) => t.stop());
            overlay.remove();
            document.removeEventListener('keydown', onKey);
            resolve(file);
        };
        document.addEventListener('keydown', onKey);
        overlay.querySelector('[data-act=cancel]').addEventListener('click', () => done(null));
        overlay.querySelector('[data-act=shoot]').addEventListener('click', () => {
            if (!video.videoWidth) return;
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            canvas.getContext('2d').drawImage(video, 0, 0);
            canvas.toBlob((blob) => done(blob ? new File([blob], fileName + '-' + Date.now() + '.jpg', { type: 'image/jpeg' }) : null), 'image/jpeg', 0.9);
        });
        overlay.querySelector('[data-act=shoot]').focus();
    });
}

// Scan ID, the admin top bar's button (welfare round 2026-10-29): the window,
// the camera loop and the QR reader are a chunk of their own
// (resources/js/id-scan.js), fetched on the first press.
let idScanChunk = null;
window.openIdScan = () => (idScanChunk ??= import('./id-scan'))
    .then((m) => m.open(Alpine))
    .catch(() => { idScanChunk = null; toast('Could not open the scanner. Check the connection and try again.'); });

// Exposed globally for the same reason — the admin Dokyu "Edit Document"
// rich-text editor (document-requests.blade.php + document-editor-toolbar/
// document-editor-background-panel.blade.php) calls these directly from
// inline Alpine expressions.
window.DokyuEditor = DokyuEditor;
// Pairs with the body.dp-printing print-isolation rules in app.css — any
// page can toggle this class on before window.print() to show only its own
// #dp-print-area element; this listener is the one place that clears it
// back off afterward, regardless of which page's button triggered print.
window.addEventListener('afterprint', () => document.body.classList.remove('dp-printing'));

/**
 * End the session on this device now, and tell the server with a request
 * that survives the page being left (keepalive), so signing out cannot be
 * undone by the navigation that follows it (scope round 2026-10-15).
 */
function endSession() {
    const token = api.getToken();
    api.setToken(null);
    // Demo mode has no server session to end.
    if (!token || DEMO_MODE) return;
    try {
        fetch(api.baseUrl.replace(/\/$/, '') + '/auth/logout', {
            method: 'POST',
            keepalive: true,
            headers: { Accept: 'application/json', Authorization: 'Bearer ' + token, 'X-Requested-With': 'XMLHttpRequest' },
        }).catch(() => {});
    } catch {
        // The token is gone from this device either way.
    }
}

// Offline notice (scope round 2026-10-15): residents on slow or patchy
// connections are told when the connection drops instead of seeing requests
// fail one by one, and when it is back.
(function offlineNotice() {
    let bar = null;
    const show = (online) => {
        if (online) {
            if (bar) { bar.textContent = document.documentElement.lang === 'fil' ? 'May koneksyon na muli.' : 'You are back online.'; bar.dataset.state = 'online'; setTimeout(() => { if (bar && navigator.onLine) { bar.remove(); bar = null; } }, 2500); }
            return;
        }
        if (!bar) {
            bar = document.createElement('div');
            bar.setAttribute('role', 'status');
            bar.setAttribute('aria-live', 'polite');
            bar.className = 'offline-bar';
            document.body.appendChild(bar);
        }
        bar.dataset.state = 'offline';
        bar.textContent = document.documentElement.lang === 'fil'
            ? 'Walang koneksyon sa internet. Hindi masi-save ang mga pagbabago hangga’t walang koneksyon.'
            : 'No internet connection. Nothing can be saved until you are back online.';
    };
    window.addEventListener('offline', () => show(false));
    window.addEventListener('online', () => show(true));
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        document.addEventListener('DOMContentLoaded', () => show(false));
    }
})();

/**
 * 'super_admin' -> 'Super Admin'. The exact display name (with icon/color)
 * lives in the roles table and comes back from GET /admin/roles, but that
 * route is itself gated by perm:um_roles,view -- not every signed-in role can
 * call it. This title-cases the key so every account always has SOMETHING to
 * show immediately after login, independent of what that account can see.
 */
// A role whose label is not its key in words (owner, 2026-10-21); the
// MDRRMO's roles, in the role contract since 2026-11-05, keep their acronym (2026-10-28).
const ROLE_LABELS = { info_officer: 'Municipal Information Officer', mio_staff: 'MIO Staff', mdrrmo_head: 'MDRRMO Head', mdrrmo_staff: 'MDRRMO Staff' };

function formatRoleLabel(roleKey) {
    if (!roleKey) return '';
    if (ROLE_LABELS[roleKey]) return ROLE_LABELS[roleKey];

    return roleKey
        .split('_')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
}

// GET /auth/me sends the role's grants as a list of {module, submodule,
// action} triples; canPerm() and canExportReports() look them up by
// submodule. Read as a map, the list matched nothing, so every officer,
// the municipal admin included, lost every action button behind canPerm()
// (Verify Account, Sakuna's create buttons...). Accepts either shape, so an
// account cached before this fix is read correctly too.
/** An office's short name from its full one: "Municipal Social Welfare & Development Office" is MSWDO. */
function officeShort(name) {
    const s = String(name || '');
    const inBrackets = /\(([A-Z]{2,})\)/.exec(s);
    if (inBrackets) return inBrackets[1];
    const words = s.replace(/'s\b/g, '').split(/[\s&,/-]+/).filter((w) => w && !/^(of|and|the|for)$/i.test(w));
    return words.length > 1 ? words.map((w) => w[0].toUpperCase()).join('') : s;
}

function permissionMap(raw) {
    if (!raw) return {};
    if (!Array.isArray(raw)) return raw;
    const map = {};
    for (const p of raw) {
        if (!p || !p.submodule || !p.action) continue;
        (map[p.submodule] ||= []).push(p.action);
    }
    return map;
}

function withPermissionMap(account) {
    return account ? { ...account, permissions: permissionMap(account.permissions) } : account;
}

// The resident's own details for the fields a request form asks again
// (their name, age, purok...), so they are not typed twice. Only fields the
// form left blank are filled, and they stay editable: a request can be for
// someone else.
function profileDefaults(fields, account) {
    if (!account) return {};
    const age = (() => {
        const dob = account.birthdate ? new Date(account.birthdate) : null;
        if (!dob || isNaN(dob)) return '';
        const today = new Date();
        let years = today.getFullYear() - dob.getFullYear();
        const months = today.getMonth() - dob.getMonth();
        if (months < 0 || (months === 0 && today.getDate() < dob.getDate())) years--;
        return years;
    })();
    // The MSWDO forms name the same details their own way (the OSCA paper's
    // "Marital Status", the PRPWD's "Residence Address"): those names are
    // filled too (2026-10-26).
    const byKey = {
        requester_name: account.fullName,
        applicant_name: account.fullName,
        full_name: account.fullName,
        subject_name: account.fullName,
        age,
        purok: account.purok,
        address: account.address,
        address_purok: [account.purok, account.barangay].filter(Boolean).join(', ') || account.address,
        residence_address: account.address,
        date_of_birth: account.birthdate,
        birthdate: account.birthdate,
        civil_status: account.civilStatus,
        marital_status: account.civilStatus,
        sex: account.sex,
        occupation: account.occupation,
        present_occupation: account.occupation,
        mobile_no: account.mobile,
        contact_number: account.mobile,
        email: account.email,
    };
    const out = {};
    for (const field of fields || []) {
        // A detail of someone else on the record (the deceased's sex and birth
        // date, the child's, the person on a delayed registration) is never
        // the resident's own: the form marks it 'prefill: false' (MCRO papers,
        // 2026-11-03).
        if (field.prefill === false) continue;
        const value = byKey[field.key];
        if (value === undefined || value === null || value === '') continue;
        if (!['text', 'number', 'date', 'select', 'tel'].includes(field.type)) continue;
        if (field.type === 'select') {
            const option = matchOption(field.options, value);
            if (option !== null) out[field.key] = option;
            continue;
        }
        out[field.key] = field.type === 'date' ? String(value).slice(0, 10) : value;
    }
    return out;
}

// The profile's word and the paper's can differ: the profile says
// "Widowed", the PRPWD form "Widow/er", and the box was left empty
// (20 Nov MSWDO guide). The same word ignoring case and marks, else the one
// option that starts the same way; none when it is not clear.
function matchOption(options, value) {
    const list = (options || []).filter((o) => typeof o === 'string');
    if (list.includes(value)) return value;
    const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
    const v = norm(value);
    if (v.length < 4) return null;
    const same = list.find((o) => norm(o) === v);
    if (same !== undefined) return same;
    const near = list.filter((o) => norm(o).length >= 4 && (norm(o).startsWith(v.slice(0, 5)) || v.startsWith(norm(o).slice(0, 5))));
    return near.length === 1 ? near[0] : null;
}

window.profileDefaults = profileDefaults;
window.matchOption = matchOption;

// A vulnerable-sector tag as people read it (owner, 25 Nov: the edit form showed
// 'solo_parent', 'high_risk', 'ip'). The same names the profile shows.
const SECTOR_TAG_LABELS = { senior: 'Senior Citizen', osca: 'OSCA', pwd: 'PWD', youth: 'Youth', child: 'Child', osy: 'Out-of-School Youth', '4ps': '4Ps Beneficiary', solo_parent: 'Solo Parent', farmer: 'Farmer', high_risk: 'High Risk', ip: 'Indigenous Peoples' };
window.sectorTagLabel = (tag) => SECTOR_TAG_LABELS[tag] || String(tag || '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

// The site may not be framed, its own PDFs included (X-Frame-Options DENY,
// frame-ancestors 'none' on every path), so a reference form shown in an
// iframe was the browser's broken-page icon for everyone (20 Nov MSWDO
// guide). Fetched and shown from a blob: URL instead, which frame-src allows.
const pdfFrames = new WeakMap();
window.framePdf = async (frame, url) => {
    const before = pdfFrames.get(frame);
    if (before?.url === url) return;
    if (before?.blob) URL.revokeObjectURL(before.blob);
    pdfFrames.set(frame, { url, blob: null });
    if (!url) { frame.removeAttribute('src'); return; }
    try {
        const res = await fetch(url, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blob = URL.createObjectURL(new Blob([await res.blob()], { type: 'application/pdf' }));
        if (pdfFrames.get(frame)?.url !== url) { URL.revokeObjectURL(blob); return; }
        pdfFrames.set(frame, { url, blob });
        frame.src = blob;
    } catch {
        frame.removeAttribute('src');
    }
};

// The family a resident listed in their Resident Profile (GET
// /citizen/resident-profile, family.members), as rows of a form's family
// table: each column is filled from the member's detail of the same meaning,
// whatever the form calls it (relation or relationship, dob or birthday...).
// Only an empty table is filled, and every row stays editable (2026-10-26).
function familyRows(columns, members) {
    const ageOf = (dob) => {
        const d = dob ? new Date(dob) : null;
        if (!d || isNaN(d)) return '';
        const t = new Date();
        let y = t.getFullYear() - d.getFullYear();
        if (t.getMonth() < d.getMonth() || (t.getMonth() === d.getMonth() && t.getDate() < d.getDate())) y--;
        return y;
    };
    const pick = (col, m) => {
        const k = String(col.key || '').toLowerCase();
        if (k === 'name') return m.name;
        if (k === 'relation' || k === 'relationship') return m.relation;
        if (k === 'age') return ageOf(m.dob);
        if (k === 'dob' || k === 'birthday' || k === 'birthdate' || k === 'date_of_birth') return m.dob ? String(m.dob).slice(0, 10) : '';
        if (k === 'sex') return m.sex;
        if (k === 'civil_status') return m.civil_status;
        if (k === 'education' || k === 'educational_attainment') return m.education;
        if (k === 'occupation') return m.occupation;
        return '';
    };
    return (members || []).filter((m) => m && m.name).map((m) => {
        const row = {};
        for (const col of columns || []) {
            let v = pick(col, m) ?? '';
            // A choice column takes the member's value only when it is one of the choices.
            if (v !== '' && Array.isArray(col.options) && col.options.length && !col.options.includes(v)) {
                const hit = col.options.find((o) => String(o).toLowerCase() === String(v).toLowerCase());
                v = hit || '';
            }
            row[col.key] = v;
        }
        return row;
    });
}
window.familyRows = familyRows;

// The resident's family members, read once per page (null when they have no
// Resident Profile yet or it cannot be read: the table then starts empty).
let familyLoad = null;
window.residentFamily = () => {
    if (!familyLoad) {
        familyLoad = api.get('/citizen/resident-profile')
            .then((res) => (res?.data?.family?.members || []))
            .catch(() => []);
    }
    return familyLoad;
};
// Fill a request form's family tables (a table whose name says family,
// household or members) from the Resident Profile, when still empty.
window.prefillFamilyTables = (fields, formData) => {
    const tables = (fields || []).filter((f) => f.type === 'table' && /famil|household|member/i.test(String(f.key || '')));
    if (!tables.length) return;
    window.residentFamily().then((members) => {
        if (!members.length) return;
        tables.forEach((f) => {
            if (!Array.isArray(formData[f.key]) || formData[f.key].length) return;
            formData[f.key].push(...familyRows(f.columns, members));
        });
    });
};

// A form question or a requirement shown only for some answers (showIf):
// { field, contains } where contains is a text or a list of texts (any of
// them), or a list of such rules (all of them). The server applies the same
// test to the requirements a request is filed with (App\Domain\Catalog\
// ShowIf). Added for the Solo Parent ID's category documents (2026-10-26).
function showIfMet(rule, answers) {
    if (!rule) return true;
    if (Array.isArray(rule)) return rule.every((r) => showIfMet(r, answers));
    const value = String((answers || {})[rule.field] ?? '');
    const wanted = Array.isArray(rule.contains) ? rule.contains : [rule.contains];
    return wanted.some((c) => value.includes(String(c ?? '')));
}
window.showIfMet = showIfMet;

// Fifty rows a page for a long list drawn in the browser (the Tulong and
// Dokyu case lists, 2026-11-21: 1,094 imported records drew 57,000
// elements). Spread into the page's x-data; x-admin.pager draws the controls.
window.listPager = (size = 50) => ({
    pageSize: size,
    pages: {},
    pageCount(list) { return Math.max(1, Math.ceil((list || []).length / this.pageSize)); },
    pageOf(key, list) { return Math.min(Math.max(1, this.pages[key] || 1), this.pageCount(list)); },
    paged(list, key) { const p = this.pageOf(key, list); return (list || []).slice((p - 1) * this.pageSize, p * this.pageSize); },
    turnPage(key, step, list) { this.pages = { ...this.pages, [key]: this.pageOf(key, list) + step }; this.$nextTick(() => window.renderIcons?.()); },
});

// A catalog's requirements as {label, showIf}: staff and the config may give
// each as text or as an object carrying its condition.
window.requirementRules = (list) => (list || []).map((r) => (typeof r === 'string'
    ? { label: r, showIf: null }
    : { label: (r && (r.label || r.name || r.title || r.text)) || '', showIf: (r && r.showIf) || null })).filter((r) => r.label);

// Why an uploaded file cannot be opened. The server links a file only once
// the malware scan has cleared it; every other case used to read "Still
// being scanned", including a scan that had failed and never would finish.
function fileNotice(file) {
    if (!file || file.url) return '';
    switch (file.scan_status) {
        case 'pending': return 'Being checked for viruses. Reopen this in a minute.';
        case 'infected': return 'Blocked: this file failed the virus check. Ask the resident for a new copy.';
        case 'error': return 'The virus check could not run, so the file cannot be opened yet. Ask ICT to rescan the uploads.';
        default: return 'This file cannot be opened right now. Try again later.';
    }
}

window.fileNotice = fileNotice;

// How a requirement line reads: the server's RequestRequirement::needsFile
// and the phone app's requirement_document_type.dart use the same rule.
// 'office': a step the office or the hall does (an interview, a thumbmark
// taken at the hall, 'None'); 'optional': the line says it is conditional;
// otherwise 'required'. The resident could not tell which they owed
// (Pilar bugs QA, 2026-10-06).
function reqKind(label) {
    const l = String(label || '');
    if (/interview|case study|case assessment|details of the record being requested|thumbmark|to be taken at|^\s*none\b/i.test(l)) return 'office';
    if (/if applicable|if available|if any|required if|\bonly\s*$/i.test(l)) return 'optional';
    return 'required';
}
window.reqKind = reqKind;
window.reqKindLabel = (label) => {
    const en = window.Alpine?.store('lang')?.current === 'en';
    return { required: en ? 'Required' : 'Kailangan', optional: en ? 'If it applies' : 'Kung kailangan', office: en ? 'Done at the office' : 'Gagawin sa opisina' }[reqKind(label)];
};
window.reqKindClass = (label) => ({ required: 'bg-rose-50 text-rose-700', optional: 'bg-slate-100 text-slate-600', office: 'bg-sky-50 text-sky-700' }[reqKind(label)]);

// The status history's trigger codes, in words. "admin:action" says
// nothing the officer's name beside it does not already say.
const TRIGGER_NOTES = {
    'auto:first-open': 'automatically, when the request was first opened',
    'auto:requirement-flagged': 'automatically, when a document was flagged',
    'citizen:resubmit': 'resubmitted by the resident',
};

window.historyNote = (trigger) => TRIGGER_NOTES[trigger] || '';

// A person's age today, in whole years, from a birth date the API or a form
// sends (2000-12-25, or with a time: 2000-12-25T00:00:00.000). One year is
// taken off until this year's birthday has come. Only the date part is read,
// so the day never shifts with the time zone. null when it is not a date.
// The officer review pages' Age field used to say 2026 minus the birth year,
// a year too old before the birthday and a year too young from 2027
// (sweep 2026-11-18).
window.ageFromBirthDate = (iso, today = new Date()) => {
    const [y, m, d] = String(iso ?? '').slice(0, 10).split('-').map(Number);
    if (!y || !m || !d) return null;
    let age = today.getFullYear() - y;
    if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age--;
    return age >= 0 ? age : null;
};

// A path the API hands back unprefixed (`images/pilar/...`), because the
// file it names is one of THIS site's own bundled static assets (public/...),
// not something the backend hosts. An <img> given that raw string resolves it
// against the current page instead of the site root and 404s — only visible
// once a row actually carries a path, which is why it went unnoticed: of the
// 49 barangays only Calongay has ever had a seal file (B-finding
// 2026-10-05). Already-absolute values (http(s):// or a leading /) pass through.
// A Philippine mobile number, as every citizen form takes it: 11 digits,
// 09XXXXXXXXX, numbers only (Pilar QA, 2026-10-07: contact fields took
// letters and any length). The API checks the same rule (PhilippineMobile).
window.phMobile = {
    // What may stay in the box as it is typed: digits, at most 11.
    clean(value) {
        return String(value ?? '').replace(/\D+/g, '').slice(0, 11);
    },
    // The problem with a number, or '' when it is fine. Empty is fine unless required.
    error(value, required = false, lang = 'en') {
        const v = String(value ?? '').trim();
        if (!v) return required ? (lang === 'en' ? 'Please enter a contact number.' : 'Pakilagay ang contact number.') : '';
        return /^09\d{9}$/.test(v) ? '' : (lang === 'en'
            ? 'Contact number must contain 11 digits and numbers only.'
            : 'Ang contact number ay dapat 11 digit at numero lamang.');
    },
    // On an <input>: keep only digits, and let the browser's own validity carry
    // the message, so a step that checks checkValidity() stops on it.
    bind(el, required = false) {
        el.value = this.clean(el.value);
        el.setCustomValidity(this.error(el.value, required, window.Alpine?.store('lang')?.current || 'en'));
        return el.value;
    },
};

window.staticAssetUrl = (path) => {
    if (!path) return null;
    return /^https?:\/\//.test(path) || path.startsWith('/') ? path : `/${path}`;
};

function readJson(key) {
    try {
        return JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
        return null;
    }
}

function writeJson(key, value) {
    try {
        if (value === null) {
            localStorage.removeItem(key);
        } else {
            localStorage.setItem(key, JSON.stringify(value));
        }
    } catch {
        // Private mode with storage disabled -- the session still works for
        // this page load, it just will not survive a reload.
    }
}

// The resident's cached profile (name, birth date, address, mobile...) is kept
// beside the sign-in: in localStorage only when the sign-in is ("Remember me"
// ticked), else for the tab only, so it goes when the tab closes on a shared
// or internet-cafe computer. It used to stay in localStorage for good (sweep
// 2026-11-18). 'pilar_token' is api/client.js's TOKEN_KEY.
const CITIZEN_CACHE_KEY = 'pilar_citizen_session';
function citizenCacheStorage() {
    try {
        if (localStorage.getItem('pilar_token')) return localStorage;
        if (sessionStorage.getItem('pilar_token')) return sessionStorage;
    } catch { /* storage blocked */ }
    return null;
}
function readCitizenCache() {
    const store = citizenCacheStorage();
    try {
        // One left in localStorage by a tab-only sign-in (or by an older build)
        // is removed at once.
        if (store !== localStorage) localStorage.removeItem(CITIZEN_CACHE_KEY);
        if (!store) { sessionStorage.removeItem(CITIZEN_CACHE_KEY); return null; }
        return JSON.parse(store.getItem(CITIZEN_CACHE_KEY) || 'null');
    } catch {
        return null;
    }
}
function writeCitizenCache(value) {
    try {
        localStorage.removeItem(CITIZEN_CACHE_KEY);
        sessionStorage.removeItem(CITIZEN_CACHE_KEY);
        const store = value === null ? null : citizenCacheStorage();
        if (store) store.setItem(CITIZEN_CACHE_KEY, JSON.stringify(value));
    } catch { /* storage blocked: the profile stays for this page load */ }
}

document.addEventListener('alpine:init', () => {
    Alpine.magic('api', () => api);

    // TAB 06: the four states (loading / empty / error / loaded) for any data
    // surface, in one place. See resources/js/api/resource.js for the three
    // rules it encodes -- chiefly that "empty" is never true until a load has
    // actually resolved, and that a failure never degrades to an empty list.
    Alpine.data('resource', resource);

    // TAB 07: one submission path for every write -- in-flight state, a
    // double-submit guard, 422 field errors mapped onto the same keys the spec
    // uses, input preserved on failure, and an unsaved-changes warning.
    Alpine.data('specForm', specForm);

    // The Resident Profile form on the website (live test 2026-10-07, UX-8).

    // Constituents -> Import from a file (owner, 2026-10-09). Reading the
    // file is a separate chunk, loaded when the window first opens.
    Alpine.data('residentImport', residentImport);
    Alpine.data('requestImport', requestImport);
    // The DRRM employment and livelihood list (owner, 2026-10-28/29): the two
    // dropdowns every occupation field uses, loaded once from the backend so
    // the website, the app and imports share one list.
    Alpine.store('livelihood', {
        groups: [],
        loaded: false,
        failed: false,
        pending: null,
        load() {
            if (this.loaded) return Promise.resolve();
            this.pending ??= api.get('/livelihood-classes')
                .then((res) => { this.groups = res.data || []; this.loaded = true; this.failed = false; })
                .catch(() => { this.failed = true; this.pending = null; });
            return this.pending;
        },
        items(group) { return (this.groups.find((g) => g.code === group) || { items: [] }).items; },
        item(code) {
            for (const g of this.groups) { const i = g.items.find((x) => x.code === code); if (i) return i; }
            return null;
        },
        isOther(code) { return !!this.item(code)?.other; },
        // "Transport Worker › Tricycle Driver" for a code, or '' when unknown.
        label(code) { const i = this.item(code); return i ? (i.heading ? i.heading + ' › ' + i.label : i.label) : ''; },
    });

    // Document wording staff edit, and the verification strip (2026-10-15).
    Alpine.store('docTemplates', docTemplatesStore);
    Alpine.data('verifyStrip', verifyStrip);
    window.qrSvg = qrSvg;
    // Office and barangay dashboards and the printed reports (2026-10-14).
    Alpine.data('dashboardHost', dashboardHost);
    Alpine.data('deptDashboard', deptDashboard);
    Alpine.data('brgyDashboard', brgyDashboard);
    // Balita, Sakuna, Records and the front desk, one scoped answer each (18 Nov).
    Alpine.data('areaDashboard', areaDashboard);
    // Sakuna's Reports tab: one server calculation, exports checked and logged (2026-10-30).
    Alpine.data('sakunaReport', sakunaReport);
    // One incident's printed report, from the incident window (2026-11-05).
    Alpine.data('incidentReportPrint', incidentReportPrint);
    Alpine.data('printableReports', printableReports);
    Alpine.data('reportSheet', reportSheet);
    Alpine.data('tulongReport', tulongReport);
    // Why a record matched, for the account review's Registry record panel.
    window.registryReasonText = reasonText;

    // The staff site is English-only by owner ruling (TAB 09). The document
    // editor it shares with the resident site follows this store, so staff saw
    // "Kanselahin" and "I-save ang Pagbabago" beside the English buttons.
    const staffSite = window.location.pathname.startsWith('/admin');
    // The page's own lang follows the language shown, so a screen reader reads
    // Filipino with a Filipino voice (live test 2026-10-07, UX-6).
    const applyDocumentLang = (lang) => { document.documentElement.lang = lang === 'en' ? 'en' : 'fil'; };
    Alpine.store('lang', {
        current: staffSite ? 'en' : (localStorage.getItem('pilar_lang') || 'fil'),
        set(lang) {
            this.current = lang;
            localStorage.setItem('pilar_lang', lang);
            applyDocumentLang(lang);
        },
    });
    applyDocumentLang(Alpine.store('lang').current);
    // Settings that reach the portals before anyone signs in (GET /portal-settings):
    // the Default Language, until the resident picks one (not stored, so a later
    // change by the LGU still applies), and the Branding in force.
    api.get('/portal-settings')
        .then((res) => {
            const lang = res?.data?.default_language;
            if (!staffSite && (lang === 'en' || lang === 'fil') && !localStorage.getItem('pilar_lang')) { Alpine.store('lang').current = lang; applyDocumentLang(lang); }
            applyBranding(res?.data?.branding ?? null, true);
        })
        .catch(() => {});

    // Real personnel session for the Administrative Portal, backed by
    // Sanctum bearer tokens (production-readiness programme, 2026-09-25).
    // The account object is cached to localStorage for a warm reload, but it
    // is never the source of truth: refresh() always re-fetches GET /auth/me
    // and overwrites it, so a newly granted module or edited role bundle
    // (see UserManagementTest) is visible on the very next request rather
    // than only after a manual logout/login.
    //
    // No session -> fail CLOSED (TAB 08). What this gating is for: hiding
    // what the user cannot use. It is NOT the security boundary. The server
    // enforces every permission triple, and a check here must never be
    // presented as protection.
    Alpine.store('session', {
        account: withPermissionMap(readJson('pilar_session')),
        booting: false,

        setAccount(raw) {
            this.account = {
                id: raw.employee_id,
                name: raw.name,
                roleKey: raw.role,
                role: formatRoleLabel(raw.role),
                dept: raw.dept,
                scope: raw.scope,
                status: raw.status,
                moduleKeys: raw.moduleKeys || [],
                permissions: permissionMap(raw.permissions),
                // The work steps per submodule (screen, assess, release,
                // import) from /auth/me: Staff hold release without the import
                // step (bug hunt 25 Nov, A2/A3). Null from an older server.
                steps: raw.steps || null,
                // A password an administrator set: My Profile opens by itself and
                // asks for the officer's own before anything else (PR-8).
                mustChangePassword: !!raw.must_change_password,
            };
            writeJson('pilar_session', this.account);
        },

        /** Step 1 (and, if MFA is required, step 2) of personnel sign-in. */
        async login(identifier, password, mfaCode = null) {
            const result = await api.post('/auth/personnel/login', { identifier, password, mfa_code: mfaCode });
            const data = result.data;

            // Even an MFA-pending login issues a token — one that can do
            // nothing but answer the challenge (see AuthController).
            api.setToken(data.token);

            // The account's real scope, so the sign-in page can tell an
            // officer who chose a different one (the choice is not a filter).
            const scope = data.account?.scope ?? null;

            if (data.mfa?.required && !data.mfa.satisfied) {
                return { mfaRequired: true, scope };
            }

            this.setAccount(data.account);

            return { mfaRequired: false, scope };
        },

        /** Re-derive the account from the server. Never trust a cached copy for a decision. */
        async refresh() {
            this.booting = true;
            this.pending = api.get('/auth/me')
                .then((result) => this.setAccount(result.data))
                .finally(() => { this.booting = false; });
            return this.pending;
        },

        /** True once the account carries its permissions (sign-in sends none; /auth/me does). */
        get permsReady() {
            return Object.keys(this.account?.permissions || {}).length > 0;
        },

        /**
         * Resolves when canPerm() can be trusted: at once with the cached copy,
         * otherwise after the /auth/me every page load runs. A page asks this
         * before calling an endpoint the role may not hold, because every 403
         * pops up "Walang pahintulot" (QA run 2026-10-05).
         */
        whenReady() {
            if (this.permsReady || !this.pending) return Promise.resolve(this.account);
            return this.pending.then(() => this.account, () => this.account);
        },

        clear() {
            this.account = null;
            writeJson('pilar_session', null);
            // Sakuna's last copies (kept for a weak connection) leave with the person.
            try { Object.keys(sessionStorage).filter((k) => k.startsWith('sakuna-copy:')).forEach((k) => sessionStorage.removeItem(k)); } catch { /* storage blocked */ }
        },

        async logout() {
            // Cleared here first: the Sign Out link navigates away at once,
            // and leaving a page cancels its requests, so a token cleared
            // only after the server answered stayed saved (scope round
            // 2026-10-15). The server is told with a request that outlives
            // the page.
            endSession();
            this.clear();
        },

        can(moduleKey) {
            if (!this.account) return false;
            if (this.account.roleKey === 'super_admin') return true;
            return (this.account.moduleKeys || []).includes(moduleKey);
        },
        // The Settings page: the settings module without the Service Catalog
        // (round 2, 2026-10-30). Department Heads hold set_service_catalog to
        // keep their office's Dokyu and Tulong types on those tabs' own pages;
        // it is a settings submodule, so can('settings') turned true for them
        // and would have opened a Settings of tabs they cannot use.
        canSettings() {
            if (!this.can('settings')) return false;
            if (this.account.roleKey === 'super_admin') return true;
            return Object.entries(this.account.permissions || {}).some(([sub, acts]) => sub.startsWith('set_') && sub !== 'set_service_catalog' && (Array.isArray(acts) ? acts.length > 0 : !!acts));
        },
        canPerm(submoduleKey, permission) {
            if (!this.account) return false;
            // The Super Administrator can do everything, even actions no role
            // carries (Reject on a barangay certificate): the server agrees.
            if (this.account.roleKey === 'super_admin') return true;
            const perms = (this.account.permissions || {})[submoduleKey];
            if (!perms) return false;
            return Array.isArray(perms) ? perms.includes(permission) : perms === '*';
        },
        // One step of the work (StaffAccess::STEPS), as the server decides it
        // (Authorizer::canStep). Without the server's list, the step's own
        // action: screen and assess are review, release and import release.
        canStep(submoduleKey, step) {
            if (!this.account) return false;
            if (this.account.roleKey === 'super_admin') return true;
            const steps = this.account.steps;
            if (steps && typeof steps === 'object' && !Array.isArray(steps)) return (steps[submoduleKey] || []).includes(step);
            return this.canPerm(submoduleKey, ['screen', 'assess'].includes(step) ? 'review' : 'release');
        },
        inScope(barangay) {
            if (!this.account) return false;
            if (this.account.roleKey === 'super_admin') return true;
            if (this.account.scope === 'Municipal') return true;
            return this.account.scope === barangay;
        },
        // Department-based row visibility for Dokyu/Tulong, mirroring inScope()
        // above. Only Department Head / Department Staff (and the MDRRMO's own
        // roles, 2026-10-28, and MIO Staff, 2026-11-02) are office-restricted — Front Desk, Records
        // Officer, Municipal/Super Admin see across offices (per the Dokyu &
        // Tulong routing plan's role x scope matrix; backend Scope.php).
        inDeptScope(office) {
            if (!this.account) return false;
            if (!this.deptRestricted()) return true;
            return this.account.dept === office;
        },
        // Staff access (owner decision 2026-11-20): the steps an office's
        // Department Staff take, set by the office's own Department Head and
        // by the Super Administrator (GET/PUT /admin/staff-access decides).
        canStaffAccess() {
            return !!this.account && ['department_head', 'super_admin'].includes(this.account.roleKey);
        },
        // Whether the account is held to its own office (above). The Dokyu
        // and Tulong types pages fix such an officer's office (round 2).
        deptRestricted() {
            return !!this.account && ['department_head', 'department_staff', 'mdrrmo_head', 'mdrrmo_staff', 'mio_staff'].includes(this.account.roleKey);
        },
        // The scope pill under the name (sidebar, top bar). An office-bound
        // account read "Municipality-wide" (18 Nov); it is held to its office,
        // in every barangay: "MSWDO · all barangays".
        scopePill() {
            const a = this.account;
            if (!a) return '';
            if (a.scope && a.scope !== 'Municipal') return 'Brgy. ' + a.scope;
            if (this.deptRestricted() && a.dept) return officeShort(a.dept) + ' · all barangays';
            return 'Municipality-wide';
        },
        // Report-download gate: true if the account has 'export' on any
        // Reports & Analytics submodule (rep_population/assistance/document/
        // financial). Matches config/pilar_rbac.php's 'reports' grant —
        // Super Admin, Municipal Admin, Department Head, and Records Officer
        // get it via the 'full'/'view_export' preset; Information Officer
        // (view-only) and everyone else without the reports module do not.
        canExportReports() {
            if (!this.account) return false;
            if (this.account.roleKey === 'super_admin') return true;
            const perms = this.account.permissions || {};
            return ['rep_population', 'rep_assistance', 'rep_document', 'rep_financial'].some((k) => (perms[k] || []).includes('export'));
        },
        initials() {
            if (!this.account) return 'GP';
            return this.account.name
                .split(/\s+/)
                .filter(Boolean)
                .map((part) => part[0])
                .slice(0, 2)
                .join('')
                .toUpperCase();
        },
    });

    // Real citizen session for the Citizen Portal, backed by the same
    // Sanctum bearer tokens as $store.session above (production-readiness
    // programme, 2026-09-25). refresh() re-reads GET /citizen/profile, the
    // one endpoint with every field the portal's views already read this
    // account object for (name parts, contact, barangay, verification tier).
    Alpine.store('citizenSession', {
        // Nothing cached is trusted without a sign-in: one kept for a tab only
        // ("Remember me" unticked) is gone once the tab closes.
        account: readCitizenCache(),

        setAccount(p) {
            this.account = {
                id: p.account_no,
                firstName: p.first_name,
                middleName: p.middle_name,
                lastName: p.last_name,
                suffix: p.suffix,
                fullName: p.name,
                email: p.email,
                mobile: p.mobile,
                barangay: p.barangay,
                purok: p.purok,
                address: p.address,
                birthdate: p.birthdate,
                sex: p.sex,
                civilStatus: p.civil_status,
                occupation: p.occupation,
                // The DRRM classification of that occupation, or null.
                livelihood: p.livelihood ?? null,
                residentSince: p.resident_since,
                status: p.status,
                accessLevel: p.access_level,
                fullServiceAccess: p.full_service_access,
                // Identity, apart from residency (`status`): Pending, In
                // Progress, Verified, Failed, Requires Review, Revoked.
                identityStatus: p.identity_status ?? null,
                capabilities: p.capabilities,
                profileCompleteness: p.profile_completeness,
                identityLocked: p.identity_locked,
                // The LGU-approved photo: a short-lived signed link, renewed by
                // refresh() on every page (the top bar showed initials only).
                photoUrl: p.photo?.url || null,
            };
            writeCitizenCache(this.account);
        },

        async login(identifier, password, remember = true) {
            const result = await api.post('/auth/citizen/login', { identifier, password });
            api.setToken(result.data.token, { remember });
            await this.refresh();
        },

        async refresh() {
            const result = await api.get('/citizen/profile');
            this.setAccount(result.data);
        },

        clear() {
            this.account = null;
            writeCitizenCache(null);
        },

        async logout() {
            // Same reasoning as $store.session.logout() above.
            endSession();
            this.clear();
        },

        initials() {
            if (!this.account) return 'CI';
            return ((this.account.firstName?.[0] || '') + (this.account.lastName?.[0] || '')).toUpperCase();
        },

        // <x-citizen.avatar>: the photo, or null for the initials. A link that
        // has run out falls back to the initials until refresh() renews it.
        photo() {
            return this.account?.photoUrl || null;
        },
        photoFailed() {
            if (this.account?.photoUrl) this.account = { ...this.account, photoUrl: null };
        },
    });

    // Settings → Branding, applied to both portals. Tailwind 4 compiles the
    // brand colours to --color-brand-* variables, so a theme is a set of those.
    // The last branding seen is kept so the next page opens in it at once.
    const BRAND_THEMES = {
        'Brand Blue': null,
        Navy: ['#eef2f9', '#dbe3f2', '#b9c7e4', '#8ea3cf', '#5f78b2', '#3d5795', '#2c437a', '#243766', '#1d2c52', '#172340'],
        Gold: ['#fdf9e7', '#fbf0c2', '#f7e28a', '#f2d24f', '#ecc02a', '#c99716', '#a57a12', '#8a6412', '#6f4f10', '#5a400e'],
        Emerald: ['#ecfdf5', '#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857', '#065f46', '#064e3b'],
    };
    function applyBranding(branding, remember = false) {
        const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
        const root = document.documentElement;
        const palette = branding ? (BRAND_THEMES[branding.theme] ?? null) : null;
        shades.forEach((shade, i) => {
            if (palette) root.style.setProperty('--color-brand-' + shade, palette[i]);
            else root.style.removeProperty('--color-brand-' + shade);
        });
        const name = branding?.municipality_name;
        if (name) {
            document.querySelectorAll('[data-brand-name]').forEach((el) => { el.textContent = name + ' LGU'; });
            document.title = document.title.replace(/Pilar LGU/g, name + ' LGU');
        }
        if (remember) {
            try { localStorage.setItem('pilar_branding', JSON.stringify(branding)); } catch { /* applied for this page only */ }
        }
    }
    try { applyBranding(JSON.parse(localStorage.getItem('pilar_branding') || 'null')); } catch { /* nothing remembered */ }
    document.addEventListener('DOMContentLoaded', () => {
        try { applyBranding(JSON.parse(localStorage.getItem('pilar_branding') || 'null')); } catch { /* nothing remembered */ }
    });

    // The bell, the pop-ups and the Notifications pages: resources/js/notifications.js.
    registerNotifications(Alpine);

    // Live updates (owner, 2026-11-15: "auto refreshing every second ... like
    // the data changes real time"). The API keeps one small public file,
    // <API origin>/live/changes.json: { v, t: { requests: 41, sakuna: 7, ... }, at },
    // a counter per kind of data (requests, sakuna, balita, appointments,
    // notifications, residents, other) that moves whenever that kind changes
    // anywhere. Numbers only: nothing personal, no sign-in. While the tab is in
    // view it is read every second, and at once when the tab comes back into
    // view, one read at a time. The first read is only remembered; after that
    // each topic whose number moved fires live:<topic> on window, then live:any
    // with { topics }, and each page reloads its own data through $api as
    // usual (signed in, in its scope). A plain GET with no headers of our own,
    // so the browser sends no CORS preflight. A 404 or any failure is no news.
    // Started by the staff and resident topbars, next to the bells.
    const LIVE_EVERY_MS = 1000;
    const LIVE_URL = (() => {
        try { return new URL(api.baseUrl, window.location.href).origin + '/live/changes.json'; } catch { return '/live/changes.json'; }
    })();
    // A field being typed in: a text field with focus AND a key pressed in the
    // last 3 s. A filter dropdown or a search box keeps focus after use; that
    // alone must not stop the page from updating (2026-11-15).
    const LIVE_TYPING = 'textarea, [contenteditable]:not([contenteditable="false"]), input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([type="range"]):not([type="color"])';
    let liveLastKey = 0;
    document.addEventListener('keydown', () => { liveLastKey = Date.now(); }, true);
    const liveTyping = () => !!document.activeElement?.matches?.(LIVE_TYPING) && Date.now() - liveLastKey < 3000;
    // A dialog open anywhere on the page: x-ui.modal, Sakuna's forms, the inline confirms.
    const liveDialogOpen = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')].some((d) => d.getClientRects().length > 0);
    let liveSeen = null;
    let liveReading = false;
    Alpine.store('live', {
        started: false,
        start() {
            // Demo mode: no server publishes changes.json.
            if (this.started || DEMO_MODE) return;
            this.started = true;
            setInterval(() => this.read(), LIVE_EVERY_MS);
            document.addEventListener('visibilitychange', () => this.read());
            this.read();
        },
        async read() {
            if (document.visibilityState !== 'visible' || liveReading) return;
            liveReading = true;
            const abort = new AbortController();
            const slow = setTimeout(() => abort.abort(), 8000);
            try {
                const res = await fetch(LIVE_URL, { cache: 'no-store', signal: abort.signal });
                if (!res.ok) return;
                const body = await res.json();
                const t = body && body.t && typeof body.t === 'object' ? body.t : null;
                if (!t) return;
                const before = liveSeen;
                liveSeen = { ...t };
                if (!before) return;
                const topics = Object.keys(t).filter((k) => t[k] !== before[k]);
                if (!topics.length) return;
                topics.forEach((topic) => window.dispatchEvent(new CustomEvent('live:' + topic, { detail: { topics } })));
                // "other" alone (a sign-in, a setting) changes nothing a dashboard counts.
                if (topics.some((topic) => topic !== 'other')) window.dispatchEvent(new CustomEvent('live:any', { detail: { topics } }));
            } catch {
                // No news: offline, the file not there yet, or no answer in time.
            } finally {
                clearTimeout(slow);
                liveReading = false;
            }
        },
        /**
         * A page's quiet reload when one of its topics moves: run() once, about
         * 700 ms after the last move, never two at once. It waits, trying again
         * until it may, while the person is in the middle of something - a
         * field being typed in, a dialog open (dialogs: false lets a dialog's
         * own refresh through), or busy() says so - and while el is hidden (a
         * tab not shown). The listener goes when el leaves the page.
         */
        on(el, topics, run, { busy = null, dialogs = true, typing = true, wait = 700 } = {}) {
            const names = [].concat(topics).map((topic) => 'live:' + topic);
            let timer = null;
            let running = false;
            let again = false;
            const held = () => (typing && liveTyping()) || (dialogs && liveDialogOpen()) || !!(busy && busy()) || !!el?.closest?.('[style*="display: none"]');
            const schedule = () => { clearTimeout(timer); timer = setTimeout(fire, wait); };
            const fire = async () => {
                timer = null;
                if (held()) { timer = setTimeout(fire, wait); return; }
                if (running) { again = true; return; }
                running = true;
                try {
                    await run();
                } catch {
                    // What is on screen stays.
                } finally {
                    running = false;
                    if (again) { again = false; schedule(); }
                }
            };
            names.forEach((name) => window.addEventListener(name, schedule));
            const off = () => { clearTimeout(timer); names.forEach((name) => window.removeEventListener(name, schedule)); };
            if (el) Alpine.onElRemoved(el, off);
            return off;
        },
    });

    // The sidebar's Dokyu/Tulong badges. They were fixed numbers in the markup
    // (18 and 9 for staff, 2 and 1 for residents) whatever the queues held.
    // Staff see new requests waiting to be opened (Submitted or Resubmitted)
    // in their own scope; a resident sees their own requests still in
    // progress. Each is one per_page=1 list read for meta.total, once per
    // page and again on each live update; a count that cannot be read stays
    // null and the badge stays hidden.
    Alpine.store('queueCounts', {
        dokyu: null,
        tulong: null,
        loaded: false,
        // What a badge means, for its title: "3 requests need action".
        needsAction(n) { return n === 1 ? '1 request needs action' : n + ' requests need action'; },
        async load(side, needsAction = null) {
            if (this.loaded) return;
            this.loaded = true;
            // Live updates (2026-11-15): counted again when requests or
            // appointments change anywhere; a count that fails then keeps
            // the badge it had.
            Alpine.store('live').on(null, ['requests', 'appointments'], () => this.recount(side, needsAction, true), { dialogs: false, typing: false });
            await this.recount(side, needsAction);
        },
        async recount(side, needsAction = null, quiet = false) {
            const total = (result) => result?.meta?.total ?? null;
            const failed = (type) => () => (quiet ? this[type] : null);
            if (side === 'admin') {
                const session = Alpine.store('session');
                if (!session.account) return;
                // What each page's "Needs Action" card counts (the sidebar
                // passes resources/data/admin/*.php actionStatuses), so the
                // badge and the page agree; each page also updates it when its
                // list loads.
                const waiting = {
                    dokyu: (needsAction?.dokyu || ['Submitted', 'Under Verification', 'Under Review', 'Resubmitted']).join(','),
                    tulong: (needsAction?.tulong || ['Submitted', 'Initial Screening', 'Assessment', 'For Approval', 'Returned for Reassessment', 'Assistance Processing']).join(','),
                };
                const count = (type) => (session.can(type)
                    ? api.get('/admin/' + type + '/requests', { params: { status: waiting[type], per_page: 1 } }).then(total).catch(failed(type))
                    : Promise.resolve(null));
                [this.dokyu, this.tulong] = await Promise.all([count('dokyu'), count('tulong')]);
            } else {
                if (!Alpine.store('citizenSession').account) return;
                // Still open, in each type's own vocabulary (Tulong's is
                // config/pilar_tulong_lifecycle.php, not the fifteen).
                const open = {
                    dokyu: 'Submitted,Under Verification,Under Review,Resubmitted,Approved,Mark to Release',
                    tulong: 'Submitted,Initial Screening,Needs Requirements,Assessment,For Approval,Returned for Reassessment,Assistance Processing,Ready for Release',
                };
                const count = (type) => api.get('/citizen/requests', { params: { type, status: open[type], per_page: 1 } }).then(total).catch(failed(type));
                [this.dokyu, this.tulong] = await Promise.all([count('dokyu'), count('tulong')]);
            }
        },
    });

    // Per-barangay directory (see components/layouts/citizen.blade.php, which
    // injects window.__barangayCatalog from config/pilar_barangay_documents.php).
    // `.mine` lets any Citizen Portal page show the signed-in resident's own
    // barangay seal/officials/contact without re-declaring the catalog per view.
    // The per-barangay directory (seal, officials, contact, history), read
    // from GET /barangays instead of a window.__barangayCatalog the layout
    // used to inject from config/pilar_barangay_documents.php
    // (production-readiness programme, 2026-09-25). Public and unauthenticated
    // — a resident chooses their barangay before they have an account (see
    // auth/citizen-register.blade.php). `officials` here is the two-name
    // captain/secretary pair the barangays table actually stores; the fuller
    // per-official roster with photos/committees that citizen/directory's
    // barangay profile panel used to show from a fixture is NOT backed by
    // any column yet (see PRODUCTION_READINESS.md).
    Alpine.store('barangay', {
        catalog: {},
        state: 'idle',
        async load() {
            if (this.state === 'loading' || this.state === 'loaded') return;
            this.state = 'loading';
            try {
                const result = await api.get('/barangays');
                const map = {};
                (result.data || []).forEach((b) => {
                    map[b.name] = {
                        label: b.name,
                        // Deliberately raw: every citizen-facing template that
                        // reads $store.barangay.mine?.seal (sidebar, dashboard,
                        // profile, directory, document-requests) already wraps
                        // it with `{{ rtrim(asset(''), '/') }}/` + seal itself.
                        // Prefixing it here too would double it. Only the admin
                        // Balita page skipped that wrapping — fixed there
                        // instead, in its own component (see staticAssetUrl).
                        seal: b.seal_path,
                        officials: b.officials || {},
                        contact: b.contact,
                        history: b.history,
                    };
                });
                this.catalog = map;
                this.state = 'loaded';
            } catch {
                this.state = 'error';
            }
        },
        get mine() {
            const b = Alpine.store('citizenSession').account?.barangay;
            return b ? this.catalog[b] || null : null;
        },
    });
    Alpine.store('barangay').load();

    // On any full page load, if a bearer token exists, re-validate the
    // session against the server rather than trusting what localStorage
    // cached at login -- a revoked token, an edited role bundle (see
    // UserManagementTest), or an account archived from another tab must all
    // take effect on the very next request, not only after a manual
    // logout/login.
    if (api.getToken()) {
        // The token is either an officer's or a resident's: refresh the store
        // that holds it. Every page outside /admin used to refresh the
        // resident's, so an officer opening the public Verify page sent the
        // staff token to /citizen/profile and got a red "Walang pahintulot"
        // (2026-10-15). With nothing cached, only a resident page tries.
        const staff = Alpine.store('session');
        const citizen = Alpine.store('citizenSession');
        const onAdmin = window.location.pathname.startsWith('/admin');
        const bootStore = onAdmin ? staff
            : citizen.account ? citizen
            : staff.account ? null
            : window.location.pathname.startsWith('/citizen') ? citizen : null;
        bootStore?.refresh().catch(() => {
            // A 401 already dispatches api:unauthorized and redirects; any
            // other failure (offline, 5xx) just leaves the cached account in
            // place for this page load.
        });
    }

    // <div x-data="pdfPreview" x-effect="show(url, mime)"><div x-ref="pages"></div></div>
    // Draws a PDF in place (window.renderPdfInto); anything else is left to
    // the page's own image preview or download link.
    // Also shows an uploaded photo: <img x-show="image" :src="image"> inside.
    Alpine.data('pdfPreview', () => {
        // Which opening of the viewer is current: reset() and every new file move
        // it on, so a file still loading from before (even the same file, closed
        // and opened again) never draws or counts into this one. Kept out of the
        // reactive data: show() runs in an x-effect.
        let run = 0;
        return {
            loading: false,
            failed: false,
            pages: 0,
            shown: null,
            image: null,
            async show(url, mime) {
                const kind = window.previewKind(url, mime);
                if (!kind) { this.reset(); return; }
                if (this.shown === url) return;
                this.reset();
                this.shown = url;
                this.loading = true;
                const mine = run;
                const current = () => run === mine;
                try {
                    if (kind === 'pdf') {
                        const pages = await window.renderPdfInto(this.$refs.pages, url, { isCurrent: current });
                        if (current()) this.pages = pages;
                    } else {
                        const blobUrl = await window.imageBlobUrl(url, kind);
                        // Another file was opened meanwhile: drop this one.
                        if (!current()) { URL.revokeObjectURL(blobUrl); return; }
                        this.image = blobUrl;
                        this.pages = 1;
                    }
                } catch (e) {
                    if (current()) this.failed = true;
                } finally {
                    if (current()) this.loading = false;
                }
            },
            reset() {
                run += 1;
                if (this.image) URL.revokeObjectURL(this.image);
                this.image = null;
                this.shown = null;
                this.pages = 0;
                this.failed = false;
                this.loading = false;
                this.$refs.pages?.replaceChildren();
            },
            destroy() {
                run += 1;
                if (this.image) URL.revokeObjectURL(this.image);
            },
        };
    });

    Alpine.data('dropdown', () => ({
        open: false,
        toggle() {
            this.open = !this.open;
        },
        close() {
            this.open = false;
        },
    }));

    Alpine.data('sidebar', () => ({
        collapsed: false,
        mobileOpen: false,
        toggleCollapsed() {
            this.collapsed = !this.collapsed;
        },
    }));

    // ---- Clay charts (design_handoff_dashboard_clay README "Donut cards",
    // "Requests trend"; STYLE_GUIDE §3.13). SVG built here, so the markup
    // stays a <g x-ref> and the charts need no charting library.
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const svgEl = (name, attrs = {}) => {
        const el = document.createElementNS(SVG_NS, name);
        Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
        return el;
    };
    // Chart palette, largest slice first (§3.13).
    const CLAY_PALETTE = ['#1766c4', '#55a3f0', '#f9b233', '#001b44', '#b9c7e8', '#2a82e0', '#d9860a', '#12397a', '#8cc5f8', '#7a4a00'];

    // <x-ui.clay-donut rows="..."> -- rounded arcs with even ~10px gaps, a 16°
    // minimum slice (the legend keeps the exact share), the hovered slice pops
    // out 7px and the rest dim; the centre and the legend follow the hover.
    // <x-ui.global-search>: the top bar's search, both portals (owner,
    // 2026-10-08: "make the search bars work"). The staff box did nothing and
    // the resident one matched page names only. On first focus it loads what
    // the account may open, then filters as you type: every word must appear,
    // the best matches first, a few per group. Arrows and Enter pick one.
    //   resident: pages, their own requests, the documents and programmes they
    //             can apply for (the wizard opens on it), Balita, events
    //   staff:    pages they hold, Dokyu and Tulong requests (opened), residents
    //             (their record opens), barangays (the registry, filtered)
    const searchRequestItem = (type, base) => (r) => ({
        group: type, icon: type === 'tulong' ? 'hand-heart' : 'file-text', photo: r.applicant_photo || null,
        title: r.ref + ' · ' + (r.applicant || ''),
        sub: [r.service, r.status, r.barangay ? 'Brgy. ' + r.barangay : null].filter(Boolean).join(' · '),
        href: base + '?ref=' + encodeURIComponent(r.ref),
    });
    const searchResidentItem = (base) => (r) => ({
        group: 'residents', icon: 'user-round', title: r.name || r.ref,
        sub: [r.ref, r.barangay ? 'Brgy. ' + r.barangay : null].filter(Boolean).join(' · '),
        href: base + '?ref=' + encodeURIComponent(r.ref),
    });
    Alpine.data('globalSearch', (cfg) => ({
        q: '',
        open: false,
        // The lists loaded on first focus, or (staff) a search the server is
        // answering: either one shows Searching… in the list.
        listsLoading: false,
        finding: false,
        get loading() { return this.listsLoading || this.finding; },
        loaded: false,
        active: 0,
        items: [],
        // Staff: what the server found for the text typed (find() below).
        found: [],
        findSeq: 0,
        findTimer: null,
        // A request list longer than one load holds (getAll stops at 2,000).
        partial: {},
        init() {
            if (cfg.portal !== 'admin') return;
            this.$watch('q', (value) => {
                clearTimeout(this.findTimer);
                const seq = ++this.findSeq;
                const text = String(value || '').trim();
                if (text.length < 2) { this.found = []; this.finding = false; return; }
                this.finding = true;
                this.findTimer = setTimeout(() => this.find(text, seq), 300);
            });
        },
        // Residents come from the server for each search (sweep 2026-11-18).
        // The registry list is sorted by name from Z, and a load stops at
        // 2,000 rows, so once a municipality was imported the names early in
        // the alphabet were never there to match. GET /admin/residents?q=
        // matches a name or a ref across the whole registry. A request list
        // longer than its load is asked by reference the same way (?q= matches
        // the ref).
        async find(text, seq) {
            const session = Alpine.store('session');
            await session.whenReady?.();
            const can = (m) => session.can(m);
            const R = cfg.routes || {};
            const params = { q: text, per_page: 10 };
            const ask = (url, p = params) => api.get(url, { params: p }).then((r) => r?.data || []).catch(() => []);
            const byRef = /\d/.test(text) && !/\s/.test(text);
            // The server matches the text as one phrase, so "dela cruz juan"
            // or "juan cruz" found no Juan Dela Cruz, which the loaded list
            // matched word by word. Several words also ask by the longest
            // one, and results (below) keeps the names holding every word.
            const words = text.split(/\s+/);
            const longest = words.reduce((a, w) => (w.length > a.length ? w : a), '');
            const residentsFound = () => Promise.all([
                ask('/admin/residents'),
                words.length > 1 ? ask('/admin/residents', { q: longest, per_page: 100 }) : [],
            ]).then(([phrase, word]) => [...phrase, ...word.filter((r) => !phrase.some((x) => x.ref === r.ref))]);
            const [residents, dokyu, tulong] = await Promise.all([
                can('constituents') ? residentsFound() : [],
                can('dokyu') && byRef && (this.partial.dokyu || !this.loaded) ? ask('/admin/dokyu/requests') : [],
                can('tulong') && byRef && (this.partial.tulong || !this.loaded) ? ask('/admin/tulong/requests') : [],
            ]);
            if (seq !== this.findSeq) return;
            this.found = [
                ...dokyu.map(searchRequestItem('dokyu', R.dokyu)),
                ...tulong.map(searchRequestItem('tulong', R.tulong)),
                ...residents.map(searchResidentItem(R.constituents)),
            ];
            this.finding = false;
        },
        t(en, fil) {
            if (cfg.portal === 'admin') return en;
            return Alpine.store('lang')?.current === 'en' ? en : (fil || en);
        },
        focus() {
            this.open = true;
            this.load();
        },
        async load() {
            if (this.loaded || this.listsLoading) return;
            this.listsLoading = true;
            const rows = (promise) => promise.then((r) => r?.data || []).catch(() => []);
            const R = cfg.routes || {};
            const out = [];
            try {
                if (cfg.portal === 'citizen') {
                    const [requests, dokyu, tulong, posts, events] = await Promise.all([
                        rows(api.getAll('/citizen/requests', { params: { sort: '-submitted_at' } })),
                        rows(api.get('/services', { params: { type: 'dokyu' } })),
                        rows(api.get('/services', { params: { type: 'tulong' } })),
                        rows(api.get('/announcements', { params: { per_page: 50 } })),
                        rows(api.get('/events', { params: { per_page: 50 } })),
                    ]);
                    requests.forEach((r) => out.push({
                        group: 'requests', icon: r.type === 'tulong' ? 'hand-heart' : 'file-text',
                        title: r.ref + ' · ' + (r.service || ''), sub: r.status || '',
                        href: (r.type === 'tulong' ? R.tulong : R.dokyu) + '?ref=' + encodeURIComponent(r.ref),
                    }));
                    dokyu.forEach((sv) => out.push({
                        group: 'dokyu', icon: sv.level === 'Barangay' ? 'map-pinned' : 'landmark',
                        title: sv.name, sub: [sv.category, sv.fee?.display].filter(Boolean).join(' · '),
                        href: R.dokyu + '?new=' + encodeURIComponent(sv.key),
                    }));
                    tulong.forEach((sv) => out.push({
                        group: 'tulong', icon: 'hand-heart', title: sv.name, sub: sv.category || '',
                        href: R.tulong + '?new=' + encodeURIComponent(sv.key),
                    }));
                    posts.forEach((p) => out.push({ group: 'balita', icon: 'megaphone', title: p.title || '', sub: p.category || '', href: R.balita + '?post=' + p.id }));
                    events.forEach((e) => out.push({ group: 'events', icon: 'calendar', title: e.title || '', sub: [e.date, e.venue].filter(Boolean).join(' · '), href: R.events }));
                } else {
                    const session = Alpine.store('session');
                    await session.whenReady?.();
                    const can = (m) => session.can(m);
                    // Residents are not loaded here: find() asks the server.
                    const listed = (key, promise) => promise
                        .then((r) => { this.partial[key] = !!r?.meta?.truncated; return r?.data || []; })
                        .catch(() => []);
                    const [dokyu, tulong] = await Promise.all([
                        can('dokyu') ? listed('dokyu', api.getAll('/admin/dokyu/requests')) : [],
                        can('tulong') ? listed('tulong', api.getAll('/admin/tulong/requests')) : [],
                    ]);
                    dokyu.forEach((r) => out.push(searchRequestItem('dokyu', R.dokyu)(r)));
                    tulong.forEach((r) => out.push(searchRequestItem('tulong', R.tulong)(r)));
                    if (can('constituents')) {
                        (cfg.barangays || []).forEach((b) => out.push({ group: 'barangays', icon: 'map-pin', title: 'Brgy. ' + b, sub: '', href: R.constituents + '?barangay=' + encodeURIComponent(b) }));
                    }
                }
            } finally {
                this.items = out;
                this.loaded = true;
                this.listsLoading = false;
            }
        },
        get pages() {
            const session = cfg.portal === 'admin' ? Alpine.store('session') : null;
            return (cfg.pages || [])
                .filter((pg) => !pg.module || !session || session.can(pg.module))
                .map((pg) => ({ group: 'pages', icon: pg.icon, title: this.t(pg.en, pg.fil), alt: pg.fil || '', sub: '', href: pg.href }));
        },
        get results() {
            const words = this.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
            if (!words.length) return [];
            const phrase = words.join(' ');
            const order = ['pages', 'requests', 'dokyu', 'tulong', 'residents', 'barangays', 'balita', 'events'];
            const groups = {};
            // What the server found, less what the loaded lists already hold.
            const listedHrefs = this.found.length ? new Set(this.items.map((it) => it.href)) : null;
            const found = this.found.filter((it) => !listedHrefs.has(it.href));
            [...this.pages, ...this.items, ...found].forEach((it) => {
                const hay = (it.title + ' ' + (it.alt || '') + ' ' + it.sub).toLowerCase();
                if (!words.every((w) => hay.includes(w))) return;
                const title = it.title.toLowerCase();
                const rank = (title.startsWith(phrase) ? 4 : 0) + (title.includes(phrase) ? 2 : 0) + (title.split(/[\s·(-]+/).some((w) => w.startsWith(words[0])) ? 1 : 0);
                (groups[it.group] ||= []).push({ ...it, rank });
            });
            // The group holding the best match comes first: a name puts Residents
            // on top, a barangay's name its barangay, a reference its request.
            const best = (g) => Math.max(...groups[g].map((it) => it.rank));
            return order.filter((g) => groups[g])
                .sort((x, y) => best(y) - best(x) || order.indexOf(x) - order.indexOf(y))
                .flatMap((g) => groups[g].sort((a, b) => b.rank - a.rank).slice(0, g === 'pages' ? 4 : 6));
        },
        groupLabel(g) {
            const staff = cfg.portal === 'admin';
            const labels = {
                pages: ['Pages', 'Mga Pahina'],
                requests: ['My requests', 'Aking mga kahilingan'],
                dokyu: staff ? ['Dokyu requests'] : ['Request a document', 'Humiling ng dokumento'],
                tulong: staff ? ['Tulong requests'] : ['Apply for assistance', 'Mag-apply ng tulong'],
                residents: ['Residents'],
                barangays: ['Barangays'],
                balita: ['Balita', 'Balita'],
                events: ['Events', 'Mga Kaganapan'],
            };
            const [en, fil] = labels[g] || [g];
            return this.t(en, fil);
        },
        move(step) {
            const n = this.results.length;
            if (!n) return;
            this.open = true;
            this.active = (this.active + step + n) % n;
        },
        go() {
            const it = this.results[this.active];
            if (it) window.location.href = it.href;
        },
    }));

    Alpine.data('clayDonut', (opts = {}) => {
        // `last`: x-effect can run before the <g x-ref> is registered; init()
        // draws it again once the refs exist.
        let paths = [], last = null;
        return {
            hover: null,
            rows: [],
            get total() { return this.rows.reduce((n, r) => n + r.value, 0); },
            pct(row) {
                if (!this.total || !row.value) return 0;
                const p = Math.round((row.value / this.total) * 100);
                if (p === 0) return '<1';
                return p === 100 && row.value < this.total ? '>99' : p;
            },
            draw(rows) {
                let list = (rows || []).map((r) => ({ label: r.label, value: Number(r.value) || 0, color: r.color })).filter((r) => r.value > 0);
                if (!opts.keep) list = list.sort((a, b) => b.value - a.value).map((r, i) => ({ ...r, color: CLAY_PALETTE[i % CLAY_PALETTE.length] }));
                this.rows = list;
                this.hover = null;
                last = list;
                this.build(list);
            },
            // Reads only `list`, never this.hover or this.rows: draw() runs in an
            // x-effect, and reading the hover here would redraw on every hover.
            build(list) {
                const g = this.$refs.segs;
                if (!g) return;
                g.replaceChildren();
                paths = [];
                const total = list.reduce((n, r) => n + r.value, 0);
                if (!total) return;
                const cx = 100, cy = 100, R = 94, r = 68, TAU = 2 * Math.PI;
                const pt = (rad, a) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
                const add = (d, row, i, mid) => {
                    const el = svgEl('path', { d, fill: row.color, stroke: row.color, 'stroke-width': 5, 'stroke-linejoin': 'round', 'fill-rule': 'evenodd' });
                    el.style.cssText = 'cursor:pointer;transition:transform .25s cubic-bezier(.2,0,0,1),opacity .2s,filter .2s;';
                    el.addEventListener('mouseenter', () => { this.hover = i; });
                    g.appendChild(el);
                    paths.push({ el, mid });
                };
                if (list.length === 1) {
                    // A single slice is the whole ring.
                    add(`M${cx + R} ${cy}A${R} ${R} 0 1 1 ${cx - R} ${cy}A${R} ${R} 0 1 1 ${cx + R} ${cy}Z M${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}Z`, list[0], 0, -Math.PI / 2);
                    return;
                }
                const gap = 10 / ((R + r) / 2), minA = (16 * Math.PI) / 180;
                let spans = list.map((s) => (s.value / total) * TAU);
                const small = spans.map((a) => a < minA);
                const nSmall = small.filter(Boolean).length;
                const bigSum = spans.reduce((a, s, i) => a + (small[i] ? 0 : s), 0);
                const k = bigSum ? (TAU - nSmall * minA) / bigSum : 1;
                spans = spans.map((a, i) => (small[i] ? minA : a * k));
                let cur = -Math.PI / 2;
                list.forEach((row, i) => {
                    const a0 = cur + gap / 2, a1 = cur + spans[i] - gap / 2;
                    cur += spans[i];
                    const L = a1 - a0 > Math.PI ? 1 : 0;
                    add(`M${pt(R, a0)}A${R} ${R} 0 ${L} 1 ${pt(R, a1)}L${pt(r, a1)}A${r} ${r} 0 ${L} 0 ${pt(r, a0)}Z`, row, i, (a0 + a1) / 2);
                });
            },
            paint() {
                paths.forEach((p, i) => {
                    const on = this.hover === i, dim = this.hover !== null && !on;
                    p.el.style.transform = on ? `translate(${(Math.cos(p.mid) * 7).toFixed(1)}px,${(Math.sin(p.mid) * 7).toFixed(1)}px)` : 'none';
                    p.el.style.opacity = dim ? '.35' : '1';
                    p.el.style.filter = on ? 'drop-shadow(0 8px 12px rgba(0,27,68,.32))' : 'drop-shadow(0 2px 3px rgba(0,27,68,.16))';
                });
            },
            init() {
                this.$watch('hover', () => this.paint());
                this.$nextTick(() => { if (last && !paths.length) this.build(last); });
            },
        };
    });

    // <x-ui.clay-trend data="{ labels: [...], series: [{ label, values, color, fill }] }">
    // -- smooth curves with horizontal tangents, area fades, dashed grid; a hover
    // column shows a guide, a dot on each line and a glass tooltip.
    let trendSeq = 0;
    // '2026-05' from the API reads 'May' on the axis and 'May 2026' in the tooltip.
    const trendMonth = (m, year) => {
        const k = /^(\d{4})-(\d{2})$/.exec(String(m));
        return k ? new Date(+k[1], +k[2] - 1, 1).toLocaleDateString('en-US', year ? { month: 'short', year: 'numeric' } : { month: 'short' }) : String(m);
    };
    Alpine.data('clayTrend', () => {
        const id = 'trend' + (++trendSeq);
        let guide = null, dots = [], data = null, geo = null, last = null;
        return {
            tip: null,
            // Drawn at the card's own width, so the 11px labels stay 11px in a
            // narrow card (a fixed 600-wide viewBox shrank them to ~5px).
            init() {
                this.$nextTick(() => { if (last && !this.$refs.svg?.childNodes.length) this.draw(last); });
                let width = 0, frame = 0;
                new ResizeObserver(() => {
                    const w = Math.round(this.$refs.svg?.clientWidth || 0);
                    if (!w || w === width) return;
                    width = w;
                    cancelAnimationFrame(frame);
                    frame = requestAnimationFrame(() => { if (last) this.draw(last); });
                }).observe(this.$el);
            },
            draw(input) {
                last = input;
                const svg = this.$refs.svg;
                if (!svg) return;
                data = { labels: [...(input?.labels || [])], straight: !!input?.straight, bars: !!input?.bars, series: (input?.series || []).map((s) => ({ ...s, values: [...(s.values || [])].map((v) => Number(v) || 0) })) };
                svg.replaceChildren();
                dots = [];
                this.tip = null;
                const n = data.labels.length;
                if (!n) return;
                const W = Math.max(280, Math.round(svg.clientWidth) || 600), H = 250, left = 40, right = 16, top = 16, bottom = 34;
                svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
                const max = Math.max(1, ...data.series.flatMap((s) => s.values));
                const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => s * 4 >= max) || Math.ceil(max / 4);
                const yMax = step * 4;
                const x = (i) => left + (n === 1 ? (W - left - right) / 2 : (i * (W - left - right)) / (n - 1));
                const y = (v) => +(top + (1 - v / yMax) * (H - top - bottom)).toFixed(2);
                geo = { W, x, y, n };
                const line = (vals) => vals.map((v, i) => {
                    if (!i) return `M${x(0)} ${y(v)}`;
                    if (data.straight) return `L${x(i)} ${y(v)}`;
                    const x0 = x(i - 1), x1 = x(i), c = (x1 - x0) / 2;
                    return `C${x0 + c} ${y(vals[i - 1])} ${x1 - c} ${y(v)} ${x1} ${y(v)}`;
                }).join('');
                const defs = svgEl('defs');
                data.series.forEach((s, k) => {
                    const lg = svgEl('linearGradient', { id: `${id}-${k}`, x1: 0, y1: 0, x2: 0, y2: 1 });
                    lg.append(svgEl('stop', { offset: '0%', 'stop-color': s.fill || s.color, 'stop-opacity': s.fillOpacity ?? 0.38 }));
                    lg.append(svgEl('stop', { offset: '100%', 'stop-color': s.fill || s.color, 'stop-opacity': 0 }));
                    defs.append(lg);
                });
                svg.append(defs);
                for (let t = 0; t <= 4; t++) {
                    const v = step * t, yy = y(v);
                    svg.append(svgEl('line', { x1: left, x2: W - right, y1: yy, y2: yy, stroke: 'rgba(23,102,196,.12)', 'stroke-dasharray': '4 6' }));
                    const label = svgEl('text', { x: left - 10, y: yy + 4, 'text-anchor': 'end', 'font-size': 12, fill: '#7d89a8' });
                    label.textContent = String(v);
                    svg.append(label);
                }
                // Fourteen days in a half-width card overlapped: every k-th label,
                // counted back from the latest so the current month is always named.
                const every = Math.max(1, Math.ceil((n * 46) / (W - left - right)));
                data.labels.forEach((m, i) => {
                    if ((n - 1 - i) % every) return;
                    const label = svgEl('text', { x: x(i), y: H - 10, 'text-anchor': 'middle', 'font-size': 12, fill: '#7d89a8', 'font-family': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' });
                    label.textContent = trendMonth(m);
                    svg.append(label);
                });
                // Counts per day are separate amounts: columns, not a joined line.
                if (data.bars) {
                    const w = Math.max(3, Math.min(18, ((W - left - right) / Math.max(n, 1)) * 0.6));
                    data.series.forEach((s) => s.values.forEach((v, i) => {
                        if (v > 0) svg.append(svgEl('rect', { x: x(i) - w / 2, y: y(v), width: w, height: Math.max(0, y(0) - y(v)), rx: 2, fill: s.color }));
                    }));
                }
                if (!data.bars) data.series.forEach((s, k) => {
                    svg.append(svgEl('path', { d: line(s.values) + `L${x(n - 1)} ${y(0)}L${x(0)} ${y(0)}Z`, fill: `url(#${id}-${k})` }));
                });
                if (!data.bars) data.series.forEach((s) => {
                    svg.append(svgEl('path', { d: line(s.values), fill: 'none', stroke: s.color, 'stroke-width': data.straight ? 2.5 : 3.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
                    if (data.straight) s.values.forEach((v, i) => { if (v > 0) svg.append(svgEl('circle', { cx: x(i), cy: y(v), r: 3.5, fill: '#fff', stroke: s.color, 'stroke-width': 2 })); });
                });
                guide = svgEl('line', { y1: top, y2: H - bottom, stroke: 'rgba(0,27,68,.28)', 'stroke-dasharray': '4 4', visibility: 'hidden' });
                svg.append(guide);
                data.series.forEach((s) => {
                    const dot = svgEl('circle', { r: 6.5, fill: s.color, stroke: '#fff', 'stroke-width': 3, visibility: 'hidden' });
                    svg.append(dot);
                    dots.push(dot);
                });
                const colW = n === 1 ? W - left - right : (W - left - right) / (n - 1);
                data.labels.forEach((m, i) => {
                    const hit = svgEl('rect', { x: x(i) - colW / 2, y: 0, width: colW, height: H, fill: 'transparent' });
                    hit.addEventListener('mouseenter', () => this.show(i));
                    svg.append(hit);
                });
            },
            show(i) {
                if (!data || !geo) return;
                const xx = geo.x(i);
                guide.setAttribute('x1', xx); guide.setAttribute('x2', xx); guide.setAttribute('visibility', 'visible');
                data.series.forEach((s, k) => { dots[k].setAttribute('cx', xx); dots[k].setAttribute('cy', geo.y(s.values[i])); dots[k].setAttribute('visibility', 'visible'); });
                this.tip = {
                    label: trendMonth(data.labels[i], true),
                    text: data.series.map((s) => `${s.label} ${s.values[i].toLocaleString()}`).join(' · '),
                    left: Math.min(84, Math.max(16, (xx / geo.W) * 100)).toFixed(1) + '%',
                };
            },
            hide() {
                this.tip = null;
                guide?.setAttribute('visibility', 'hidden');
                dots.forEach((d) => d.setAttribute('visibility', 'hidden'));
            },
        };
    });

    Alpine.data('passwordField', () => ({
        visible: false,
        toggle() {
            this.visible = !this.visible;
            window.renderIcons?.();
        },
    }));

    // Progressive-enhancement haptics: fires only for meaningful, user-triggered
    // confirmations (never on load, scroll, hover, typing, or negative/rejection
    // states). Feature-detected, reduced-motion-gated, and never throws — every
    // call site should also carry a visible/textual signal, never rely on this
    // alone (iOS Safari has no navigator.vibrate at all).
    Alpine.store('haptics', {
        enabled: true,
        canVibrate() {
            return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
        },
        prefersReducedMotion() {
            return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        },
        fire(pattern) {
            if (!this.enabled || !this.canVibrate() || this.prefersReducedMotion()) return;
            try { navigator.vibrate(pattern); } catch { /* never throw */ }
        },
        selection() { this.fire([8]); },
        press() { this.fire([6]); },
        success() { this.fire([12]); },
        warning() { this.fire([20]); },
        actionComplete() { this.fire([8, 30, 8]); },
        uploadComplete() { this.fire([10, 20, 10]); },
        submitted() { this.fire([12, 30, 12]); },
    });

    // Toasts are a status channel, not an alert — auto-dismiss timing gives
    // the user enough time to actually read before it disappears, and errors
    // never self-dismiss since the user may still need to act on them.
    // Never more than 2 on screen at once (oldest drops first).
    Alpine.data('toast', () => ({
        items: [],
        push(message, variant = 'success') {
            // One failure can be reported twice (the client's api:forbidden
            // toast and the page's own catch). The same words twice read as
            // two problems, so a toast already on screen is not repeated.
            if (this.items.some((item) => item.message === message && item.variant === variant)) return;
            const id = Date.now() + Math.random();
            while (this.items.length >= 2) this.dismiss(this.items[0].id);
            this.items.push({ id, message, variant });
            this.$nextTick(() => window.renderIcons?.());

            if (variant === 'success') Alpine.store('haptics').success();
            if (variant === 'warning') Alpine.store('haptics').warning();

            if (variant === 'error') return; // stays until the user dismisses it
            const dismissAfter = variant === 'warning' ? 8000 : 5000;
            setTimeout(() => this.dismiss(id), dismissAfter);
        },
        dismiss(id) {
            this.items = this.items.filter((item) => item.id !== id);
        },
    }));
});

// Lucide swaps each <i data-lucide> for a brand new <svg> node. Any Alpine
// directive on that icon (x-show, :class) only binds if Alpine walks the
// DOM *after* the swap — so icons must render before Alpine.start().
//
// Only the icons the site names are in the bundle (resources/js/lucide-icons.js,
// written by scripts/lucide-icons.mjs): all ~1,700 were, and they were most of
// the initial JavaScript (the 150 KB budget, 2026-10-08). An <i data-lucide>
// left undrawn names one outside that set (a record's own icon); the full set
// is then fetched once, in its own chunk, and draws it.
let allIcons = null;
let allIconsLoading = null;
function renderIcons() {
    createIcons({ icons: allIcons || icons });
    if (!allIcons && !allIconsLoading && document.querySelector('i[data-lucide]:not([data-lucide=""])')) {
        allIconsLoading = import('./lucide-all').then((m) => {
            allIcons = m.icons;
            createIcons({ icons: allIcons });
        }).catch(() => { allIconsLoading = null; });
    }
}

window.renderIcons = renderIcons;

renderIcons();

// Modals use x-teleport to escape transformed ancestors (see modal.blade.php).
// Teleported content lives inside an inert <template> until Alpine relocates
// it during its initial walk, so icons inside modals aren't in the live DOM
// yet when renderIcons() runs above — catch them once Alpine finishes init.
document.addEventListener('alpine:initialized', () => renderIcons());

// Rows and cards Alpine draws later (a list that loads from the API, a tab
// opened later) bring new <i data-lucide> placeholders, which stayed blank
// unless that page remembered to call renderIcons(): on staging the personnel
// list's Edit and Archive buttons were empty and invisible (QA run
// 2026-10-05). One watcher draws them on the next frame. Lucide's <svg>
// replacements do not match, so it never feeds itself.
let iconFrame = null;
new MutationObserver((mutations) => {
    if (iconFrame) return;
    const placeholders = mutations.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches('i[data-lucide]') || n.querySelector('i[data-lucide]'))));
    if (placeholders) iconFrame = requestAnimationFrame(() => { iconFrame = null; renderIcons(); });
}).observe(document.documentElement, { childList: true, subtree: true });

// The scope round's screens (2026-10-15) live in one chunk per area, loaded
// only where they are used, so neither the shared bundle nor the heaviest
// pages grow: Alpine starts once the page's chunk has registered its
// components (a few KB, cached after the first visit). A chunk that fails to
// load leaves the rest of the page working.
const areaPath = window.location.pathname;
const areaChunks = [];
const area = (used, load) => { if (used) areaChunks.push(load().then((m) => m.register(Alpine))); };
area(/^\/(citizen|verify)(\/|$)/.test(areaPath), () => import('./scope-citizen'));
area(/^\/admin\/(settings|users)(\/|$)/.test(areaPath), () => import('./scope-admin-settings'));
// /admin/announcements opens the Communications page too (its Balita tab), so
// it needs its components (2026-10-18).
area(/^\/admin\/(constituents|communications|announcements)(\/|$)/.test(areaPath), () => import('./scope-admin-records'));
// The Feedback desk, a tab of Settings since 2026-11-18 (it was Balita's): on
// every Settings address, since its tabs change without a page load.
area(/^\/admin\/settings(\/|$)/.test(areaPath), () => import('./feedback-desk'));
area(/^\/admin\/(appointments|dashboard\/appointments|document-requests|assistance-requests)(\/|$)/.test(areaPath), () => import('./scope-admin-requests'));
// Dokyu's Document types and Tulong's Tulong types (round 2, 2026-10-30):
// the catalog editor, moved out of Settings, on those two pages only.
area(/^\/admin\/(document-requests|assistance-requests)\/types(\/|$)/.test(areaPath), () => import('./catalog-editor'));
// Staff access (2026-11-20): the Head's switches, on those two tabs' own page.
area(/^\/admin\/(document-requests|assistance-requests)\/staff-access(\/|$)/.test(areaPath), () => import('./staff-access'));
// Sakuna's maps (2026-10-26): Leaflet only where a map is drawn.
area(/^\/(admin\/sakuna|citizen\/emergency)(\/|$)/.test(areaPath), () => import('./sakuna-map'));
// Two BDRRMC forms filled from records, and saved forms reopened (2026-10-27).
area(/^\/admin\/sakuna(\/|$)/.test(areaPath), () => import('./sakuna-bdrrmc'));
// Shelter and relief records, Phase 2 (2026-10-27).
area(/^\/admin\/sakuna(\/|$)/.test(areaPath), () => import('./sakuna-shelter'));
// Casualties: the dead, injured and missing, from anywhere (2026-11-14).
area(/^\/admin\/sakuna\/missing-persons(\/|$)/.test(areaPath), () => import('./sakuna-casualties'));
// Apply for New Tulong, case notes, group sessions and their certificates,
// on the staff Tulong page (welfare round, 2026-10-29). Constituents no
// longer needs it: its services-rendered list left in round 2 (2026-10-30).
area(/^\/admin\/assistance-requests(\/|$)/.test(areaPath), () => import('./welfare-admin'));
// An event's registrations, attendance and certificates, on Balita > Events
// (round 2, 2026-10-30): the page's addresses, as scope-admin-records'.
area(/^\/admin\/(communications|announcements)(\/|$)/.test(areaPath), () => import('./event-desk'));
// The Notifications page, both portals (28 Nov 2026).
area(/^\/(admin|citizen)\/notifications(\/|$)/.test(areaPath), () => import('./notifications-page'));
Promise.allSettled(areaChunks).finally(() => Alpine.start());


// -- API failure handling, in one place -------------------------------------
// The client rethrows every failure as an ApiError and emits these two events
// for the cases no individual page should be deciding on its own.

function toast(message, variant = 'error') {
    window.dispatchEvent(new CustomEvent('toast', { detail: { message, variant } }));
}

window.addEventListener('api:unauthorized', (event) => {
    const lang = window.Alpine?.store('lang')?.current || 'fil';
    api.setToken(null);

    // Clear locally rather than calling logout() -- the token this event is
    // reporting on is already rejected, so a second round trip to revoke it
    // would just 401 again. clear() is the sync, no-network half of logout().
    window.Alpine?.store('session')?.clear?.();
    window.Alpine?.store('citizenSession')?.clear?.();

    toast(event.detail.error.localised(lang));

    // Send them to the right door rather than a generic one.
    const target = window.location.pathname.startsWith('/admin') ? '/admin/login' : '/citizen/login';
    setTimeout(() => { window.location.href = target; }, 1200);
});

window.addEventListener('api:forbidden', (event) => {
    const lang = window.Alpine?.store('lang')?.current || 'fil';
    // A password an administrator set: not a missing permission. My Profile
    // opens and asks for the officer's own (PR-8).
    if (event.detail.error.code === 'PASSWORD_CHANGE_REQUIRED') {
        window.dispatchEvent(new CustomEvent('password-change-required'));
        return;
    }
    // The server appends the permission it checked, '(um_audit.view)', for
    // the log; people saw it in red toasts (live test 2026-10-07, NAV-3).
    toast(String(event.detail.error.localised(lang)).replace(/\s*\([a-z_]+\.[a-z_]+\)\s*$/, ''));
});
