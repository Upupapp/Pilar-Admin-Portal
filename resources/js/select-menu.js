/**
 * The option list of every <select> in the portal (2026-12-02): the browser's
 * own list looked generic, so a styled list (.pselect-* in app.css) opens in
 * its place.
 *
 * The <select> stays the control. Its value, x-model, @change handlers and
 * form submission are untouched: choosing an option sets option.selected and
 * dispatches the same input/change events the browser would. Focus never
 * leaves the select; the list is driven by aria-activedescendant.
 *
 * Left native: touch devices (their own pickers are better), <select multiple>,
 * size > 1, disabled selects, and anything marked data-native.
 */

/** The page's CSS zoom (app.css --ui-zoom): rects are in zoomed pixels, styles in CSS pixels. */
export function uiZoom() {
    return parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
}

let current = null;
let seq = 0;
let typed = '';
let typedAt = 0;

const CHECK = '<svg class="pselect-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

function eligible(el) {
    return el instanceof HTMLSelectElement
        && !el.multiple
        && !(el.size > 1)
        && !el.disabled
        && !el.closest('[data-native]');
}

// "Dokyu (6)" -> label "Dokyu", count "6": a count reads as a chip.
function split(text) {
    const m = text.match(/^(.*\S)\s+\((\d[\d,]*)\)$/);
    return m ? { label: m[1], count: m[2] } : { label: text, count: null };
}

function addOption(panel, items, option) {
    if (option.hidden || option.style.display === 'none') return;
    const text = option.textContent.replace(/\s+/g, ' ').trim();
    const { label, count } = split(text);
    const el = document.createElement('div');
    el.className = count ? 'pselect-option has-count' : 'pselect-option';
    el.id = `pselect-${seq}-${items.length}`;
    el.setAttribute('role', 'option');
    el.setAttribute('aria-selected', option.selected ? 'true' : 'false');
    if (option.disabled) el.setAttribute('aria-disabled', 'true');
    el.innerHTML = '<span class="pselect-label"></span>' + (count ? '<span class="pselect-count"></span>' : '') + CHECK;
    el.querySelector('.pselect-label').textContent = label || ' ';
    if (count) el.querySelector('.pselect-count').textContent = count;

    const item = { option, el, text: (label || '').toLowerCase(), disabled: option.disabled };
    // Keep focus on the select, and keep the click from reading as "outside"
    // to a dropdown or dialog the select sits in.
    el.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener('click', (e) => { e.stopPropagation(); choose(item); });
    el.addEventListener('mousemove', () => { if (current?.active !== item) setActive(item, false); });
    panel.appendChild(el);
    items.push(item);
}

function position(select, panel) {
    // Everything in CSS pixels: the rect and the window are zoomed, the
    // panel's own sizes and its style are not.
    const z = uiZoom();
    const b = select.getBoundingClientRect();
    const r = { top: b.top / z, bottom: b.bottom / z, left: b.left / z, width: b.width / z };
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const gap = 6;
    const margin = 8;
    const width = Math.max(r.width, 180);
    panel.style.minWidth = `${width}px`;
    panel.style.maxWidth = `${Math.max(width, Math.min(360, vw - margin * 2))}px`;

    const below = vh - r.bottom - gap - margin;
    const above = r.top - gap - margin;
    const wanted = Math.min(panel.scrollHeight, 440);
    const up = below < wanted && above > below;
    panel.classList.toggle('is-above', up);
    panel.style.maxHeight = `${Math.max(120, Math.min(440, up ? above : below))}px`;
    if (up) {
        panel.style.top = '';
        panel.style.bottom = `${vh - r.top + gap}px`;
    } else {
        panel.style.bottom = '';
        panel.style.top = `${r.bottom + gap}px`;
    }
    const left = Math.min(r.left, vw - panel.offsetWidth - margin);
    panel.style.left = `${Math.max(margin, left)}px`;
}

function open(select) {
    close();
    seq += 1;
    const panel = document.createElement('div');
    panel.className = 'pselect-panel';
    panel.id = `pselect-${seq}`;
    panel.setAttribute('role', 'listbox');
    const name = select.getAttribute('aria-label') || select.labels?.[0]?.textContent?.trim();
    if (name) panel.setAttribute('aria-label', name);

    const items = [];
    for (const child of select.children) {
        if (child instanceof HTMLOptGroupElement) {
            const head = document.createElement('div');
            head.className = 'pselect-group';
            head.textContent = child.label;
            panel.appendChild(head);
            for (const option of child.children) addOption(panel, items, option);
        } else if (child instanceof HTMLOptionElement) {
            addOption(panel, items, child);
        }
    }
    if (!items.length) return;

    panel.style.visibility = 'hidden';
    document.body.appendChild(panel);
    position(select, panel);
    panel.style.visibility = '';

    select.setAttribute('aria-expanded', 'true');
    select.setAttribute('aria-controls', panel.id);
    current = { select, panel, items, active: null };
    setActive(items.find((i) => i.option.selected && !i.disabled) || items.find((i) => !i.disabled), true);

    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, true);
    requestAnimationFrame(() => panel.classList.add('is-open'));
}

function close() {
    if (!current) return;
    const { select, panel } = current;
    current = null;
    select.setAttribute('aria-expanded', 'false');
    select.removeAttribute('aria-activedescendant');
    select.removeAttribute('aria-controls');
    panel.remove();
    window.removeEventListener('resize', close);
    window.removeEventListener('scroll', onScroll, true);
}

function onScroll(e) {
    if (current && !current.panel.contains(e.target)) close();
}

function setActive(item, scroll) {
    if (!current || !item) return;
    current.active?.el.classList.remove('is-active');
    current.active = item;
    item.el.classList.add('is-active');
    current.select.setAttribute('aria-activedescendant', item.el.id);
    if (scroll) item.el.scrollIntoView({ block: 'nearest' });
}

function move(step) {
    const { items, active } = current;
    let i = items.indexOf(active);
    for (let n = 0; n < items.length; n += 1) {
        i = Math.min(items.length - 1, Math.max(0, i + step));
        if (!items[i].disabled) return setActive(items[i], true);
        if (i === 0 || i === items.length - 1) break;
    }
}

function edge(last) {
    const list = last ? [...current.items].reverse() : current.items;
    setActive(list.find((i) => !i.disabled), true);
}

function typeahead(key) {
    const now = Date.now();
    typed = now - typedAt > 700 ? key.toLowerCase() : typed + key.toLowerCase();
    typedAt = now;
    const { items, active } = current;
    const start = items.indexOf(active) + (typed.length === 1 ? 1 : 0);
    const order = [...items.slice(start), ...items.slice(0, start)];
    const hit = order.find((i) => !i.disabled && i.text.startsWith(typed));
    if (hit) setActive(hit, true);
}

function choose(item) {
    if (!current || !item || item.disabled) return;
    const { select } = current;
    const changed = !item.option.selected;
    item.option.selected = true;
    close();
    select.focus({ preventScroll: true });
    if (changed) {
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
    }
}

function onMouseDown(e) {
    if (current?.panel.contains(e.target)) return;
    const select = e.target instanceof Element ? e.target.closest('select') : null;
    if (current && select !== current.select) close();
    if (!select || e.button !== 0 || !eligible(select)) return;
    e.preventDefault();
    if (current?.select === select) {
        close();
        return;
    }
    select.focus({ preventScroll: true });
    open(select);
}

function onKeyDown(e) {
    if (current) {
        if (e.target !== current.select) return;
        switch (e.key) {
            case 'ArrowDown': move(1); break;
            case 'ArrowUp': move(-1); break;
            case 'PageDown': move(6); break;
            case 'PageUp': move(-6); break;
            case 'Home': edge(false); break;
            case 'End': edge(true); break;
            case 'Enter':
            case ' ': choose(current.active); break;
            case 'Escape': close(); break;
            case 'Tab': close(); return;
            default:
                if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(e.key);
                else return;
        }
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    if (!eligible(e.target)) return;
    const opens = e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'));
    if (!opens) return;
    e.preventDefault();
    e.stopPropagation();
    open(e.target);
}

export function installSelectMenus() {
    if (window.matchMedia?.('(hover: none) and (pointer: coarse)').matches) return;
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusout', (e) => {
        if (current && e.target === current.select) close();
    });
}
