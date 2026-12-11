// The pieces the pages are built of, as HTML strings. Every value from the indexer goes through
// escapeHtml() (or t()/tHtml() escaping it) on its way in.

import { rowKey } from './api.js';
import { COIN } from './config.js';
import { currentLanguage, t, tHtml } from './i18n.js';
import { escapeHtml, formatDate, formatInt, formatPiv, shorten, timeAgo } from './util.js';

export const ICONS = {
    copy: '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" stroke-width="2"/><path stroke-width="2" stroke-linecap="round" d="M5 15V6a2 2 0 012-2h9"/></svg>',
    external: '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>',
    search: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" stroke-width="2"/><path stroke-width="2" stroke-linecap="round" d="M20 20l-3.5-3.5"/></svg>',
    shield: '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="2" stroke-linejoin="round" d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z"/><path stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
    alert: '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="2" stroke-linejoin="round" d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z"/><path stroke-width="2" stroke-linecap="round" d="M12 8v5M12 16.5v.5"/></svg>',
    question: '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="2" stroke-linejoin="round" d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z"/><path stroke-width="2" stroke-linecap="round" d="M9.8 9.5a2.3 2.3 0 114 1.6c-.8.6-1.8 1-1.8 2.2M12 16.5v.5"/></svg>',
    arrow: '<svg class="w-3.5 h-3.5 flex-shrink-0 text-white/40 rtl-flip" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M5 12h14M13 6l6 6-6 6"/></svg>',
    cube: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="1.8" stroke-linejoin="round" d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path stroke-width="1.8" stroke-linejoin="round" d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>',
    tag: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="1.8" stroke-linejoin="round" d="M3 12V4a1 1 0 011-1h8l9 9-9 9-9-9z"/><circle cx="7.5" cy="7.5" r="1.5" fill="currentColor"/></svg>',
    key: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4" stroke-width="1.8"/><path stroke-width="1.8" stroke-linecap="round" d="M11 12l9-9M17 6l3 3M15 8l2 2"/></svg>',
    wallet: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2" stroke-width="1.8"/><path stroke-width="1.8" d="M3 10h18M16 14.5h2"/></svg>',
    swap: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>',
    pulse: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
};

// The operations, in the order a name meets them, with their badge colours. The classes are
// written out whole so that Tailwind finds them here.
export const OPS = ['REG', 'UPD', 'CHG', 'LST', 'ULT', 'BUY'];
const OP_STYLE = {
    REG: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    UPD: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    CHG: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    LST: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/30',
    ULT: 'bg-slate-400/15 text-slate-300 border-slate-300/30',
    BUY: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
};

/**
 * An operation's badge: its code and its name.
 *
 * @param {string} op
 * @param {{compact?: boolean}} options `compact`: the code only from the xl width up (the table
 *        is tight below it in the longer languages)
 */
export function opBadge(op, { compact = false } = {}) {
    const style = OP_STYLE[op] ?? OP_STYLE.ULT;
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-semibold whitespace-nowrap ${style}" title="${escapeHtml(op)}">` +
        `<span class="font-mono text-[10px] opacity-70${compact ? ' hidden xl:inline' : ''}">${escapeHtml(op)}</span>${escapeHtml(t('op.' + op))}</span>`;
}

/** An external page with a value in it ({id} in the template). */
export function externalUrl(template, id) {
    return template.replace('{id}', encodeURIComponent(String(id)));
}

/**
 * A long value in its "begin…end" form, the whole of it in the tooltip, a link to its page when
 * `href` is given, and a button that copies it.
 *
 * @param {string} value
 * @param {{href?: string, keep?: number, full?: boolean, className?: string}} options `full`: the
 *        whole value, broken where it must (for a page's own subject)
 */
export function chip(value, { href, keep = 8, full = false, className = '' } = {}) {
    if (value === null || value === undefined || value === '') {
        return '<span class="text-white/30">—</span>';
    }
    const v = String(value);
    const text = escapeHtml(full ? v : shorten(v, keep));
    // dir="ltr": a key, a hash or an address reads left to right on a right-to-left page too.
    const body = href
        ? `<a href="${escapeHtml(href)}" data-link dir="ltr" class="hover:text-purple-200 text-purple-300 transition-colors">${text}</a>`
        : `<span dir="ltr">${text}</span>`;
    return `<span class="value-chip font-mono ${full ? 'break-all' : 'whitespace-nowrap'} ${className}" title="${escapeHtml(v)}">${body}` +
        `<button type="button" class="copy-btn" data-copy="${escapeHtml(v)}" aria-label="${escapeHtml(t('common.copy'))}" title="${escapeHtml(t('common.copy'))}">${ICONS.copy}</button></span>`;
}

export function nameLink(name, className = '') {
    return `<a href="/name/${escapeHtml(encodeURIComponent(name))}" data-link dir="ltr" class="font-semibold text-white hover:text-purple-200 transition-colors ${className}">${escapeHtml(name)}</a>`;
}

/** A block height and its link. The height is the indexer's, so it is escaped like any of its values. */
export function blockLink(block, className = '') {
    return `<a href="/block/${escapeHtml(encodeURIComponent(String(block)))}" data-link class="tabular-nums font-medium text-purple-300 hover:text-purple-200 transition-colors whitespace-nowrap ${className}">${escapeHtml(formatInt(block))}</a>`;
}

/**
 * How long ago, the date and time in the tooltip.
 *
 * @param {number} ts unix time
 * @param {{wrap?: boolean}} options `wrap`: the short form, which may break into lines (in the
 *        table, where width is short)
 */
export function timeCell(ts, { wrap = false } = {}) {
    const lang = currentLanguage();
    return `<span class="${wrap ? '' : 'whitespace-nowrap '}text-white/60" title="${escapeHtml(formatDate(ts, lang))}">${escapeHtml(timeAgo(ts, lang, wrap))}</span>`;
}

/**
 * A change from one value to another, or the value alone when it did not change. `stacked`: the
 * value before on one line and the arrow with the value after on the next (for the table, where a
 * column two values wide would squeeze the others).
 */
function changed(prev, now, render, stacked = false) {
    if (prev === null || prev === undefined || prev === now) {
        return render(now);
    }
    if (stacked) {
        return `<span class="inline-flex flex-col items-start gap-1">${render(prev, 'opacity-60')}` +
            `<span class="inline-flex items-center gap-1.5">${ICONS.arrow}${render(now)}</span></span>`;
    }
    return `<span class="inline-flex items-center gap-1.5 flex-wrap">${render(prev, 'opacity-60')}${ICONS.arrow}${render(now)}</span>`;
}

const ownerChip = (pk, cls = '') => chip(pk, { href: '/owner/' + pk, className: cls });
const addressChip = (a, cls = '') => chip(a, { href: '/address/' + a, className: cls });
// Narrower, for the table's columns.
const ownerCell = (pk, cls = '') => chip(pk, { href: '/owner/' + pk, className: cls, keep: 6 });
const addressCell = (a, cls = '') => chip(a, { href: '/address/' + a, className: cls, keep: 6 });

/** The price column: a listing's price, a sale's price paid, nothing otherwise. */
function priceCell(row) {
    if (row.op === 'LST' || row.op === 'BUY') {
        const sats = row.op === 'BUY' ? row.prev_price : row.price;
        if (sats && sats !== '0') {
            return `<span class="whitespace-nowrap font-medium text-fuchsia-200">${escapeHtml(formatPiv(sats))} ${COIN.ticker}</span>`;
        }
    }
    return '';
}

/**
 * Changes of names as a table on wide screens and as cards on narrow ones: block, block hash,
 * operation, name, owner and destination (from what to what, for the changes that move them: a CHG
 * the owner, an UPD the destination, a BUY both, as the buyer sets its own address), and when.
 *
 * @param {object[]} rows /v1.0/activity rows
 * @param {{hideName?: boolean, fresh?: Set<string>}} options `fresh`: the keys of rows to highlight
 */
export function activityRows(rows, { hideName = false, fresh = new Set() } = {}) {
    const table = rows.map((r) => {
        // Whatever the operation: changed() shows a value that stayed the same once.
        const owner = changed(r.prev_owner_pubkey, r.owner_pubkey, ownerCell, true);
        const target = changed(r.prev_target_address, r.target_address, addressCell, true);
        const price = priceCell(r);
        return `<tr class="activity-row ${fresh.has(rowKey(r)) ? 'row-fresh' : ''}">
            <td>${blockLink(r.domain_block_id)}</td>
            <td>${r.domain_block_hash ? chip(r.domain_block_hash, { href: '/block/' + r.domain_block_hash, keep: 6 }) : '<span class="text-white/30" title="' + escapeHtml(t('activity.hash_pending')) + '">—</span>'}</td>
            <td><a href="/tx/${escapeHtml(r.domain_tx)}" data-link class="inline-block" title="${escapeHtml(t('activity.open_tx'))}">${opBadge(r.op, { compact: true })}</a>${price ? '<div class="mt-1">' + price + '</div>' : ''}</td>
            ${hideName ? '' : `<td>${nameLink(r.domain_name)}</td>`}
            <td>${owner}</td>
            <td>${target}</td>
            <td class="text-end">${timeCell(r.domain_ts, { wrap: true })}</td>
        </tr>`;
    }).join('');
    // The time goes under the operation, to the end, when the two do not fit side by side (a
    // phone, a long name of the operation or of the time in some languages).
    const cards = rows.map((r) => `<div class="activity-card glass rounded-2xl p-4 space-y-2.5 ${fresh.has(rowKey(r)) ? 'row-fresh' : ''}">
            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <a href="/tx/${escapeHtml(r.domain_tx)}" data-link>${opBadge(r.op)}</a>
                <span class="ms-auto">${timeCell(r.domain_ts)}</span>
            </div>
            ${hideName ? '' : `<div class="text-lg">${nameLink(r.domain_name)}</div>`}
            ${priceCell(r) ? `<div>${priceCell(r)}</div>` : ''}
            <dl class="activity-fields text-sm">
                <dt class="text-white/50">${escapeHtml(t('col.block'))}</dt><dd class="flex flex-wrap items-center gap-2">${blockLink(r.domain_block_id)}${r.domain_block_hash ? chip(r.domain_block_hash, { href: '/block/' + r.domain_block_hash, keep: 6 }) : ''}</dd>
                <dt class="text-white/50">${escapeHtml(t('col.owner'))}</dt><dd>${changed(r.prev_owner_pubkey, r.owner_pubkey, ownerChip)}</dd>
                <dt class="text-white/50">${escapeHtml(t('col.destination'))}</dt><dd>${changed(r.prev_target_address, r.target_address, addressChip)}</dd>
            </dl>
        </div>`).join('');
    return { table, cards };
}

/** The frame of an activity list: the table head, and the places rows and cards go. */
export function activityFrame(id, { hideName = false } = {}) {
    const th = (key, cls = '') => `<th class="${cls}">${escapeHtml(t(key))}</th>`;
    return `<div id="${id}-table" class="hidden lg:block glass-panel rounded-3xl overflow-hidden">
            <div class="overflow-x-auto">
                <table class="activity-table w-full text-sm">
                    <thead><tr>
                        ${th('col.block')}${th('col.block_hash')}${th('col.operation')}${hideName ? '' : th('col.name')}${th('col.owner')}${th('col.destination')}${th('col.time', 'text-end')}
                    </tr></thead>
                    <tbody id="${id}-rows"></tbody>
                </table>
            </div>
        </div>
        <div id="${id}-cards" class="lg:hidden space-y-3"></div>
        <div id="${id}-state"></div>
        <div class="flex justify-center mt-6"><button type="button" id="${id}-more" class="btn-glass hidden">${escapeHtml(t('common.load_more'))}</button></div>`;
}

export function spinner(textKey = 'common.loading') {
    return `<div class="flex items-center justify-center gap-3 py-12 text-white/60"><span class="spinner"></span><span>${escapeHtml(t(textKey))}</span></div>`;
}

export function emptyState(html) {
    return `<div class="glass rounded-2xl py-10 px-6 text-center text-white/60">${html}</div>`;
}

/** What went wrong reading the indexer, for a visitor. */
export function errorText(error) {
    const known = {
        unreachable: 'error.unreachable',
        timeout: 'error.timeout',
        rate_limited: 'error.rate_limited',
        bad_answer: 'error.bad_answer',
        'The names are being updated, repeat the request': 'error.updating',
        'One or several params provided have wrong value': 'error.wrong_value',
    };
    const key = known[error?.message];
    return key ? t(key) : t('error.indexer', { message: String(error?.message ?? error) });
}

export function errorState(error) {
    return `<div class="glass rounded-2xl py-8 px-6 text-center border border-rose-400/30">
            <p class="text-rose-200 font-medium">${escapeHtml(errorText(error))}</p>
            <button type="button" data-retry class="btn-glass mt-4">${escapeHtml(t('common.retry'))}</button>
        </div>`;
}

/** A page's heading: what kind of thing it is, the thing, and a line under it. */
export function pageHead(kindKey, icon, titleHtml, subtitleHtml = '') {
    return `<div class="mb-8">
            <div class="flex items-center gap-2 text-purple-300/80 text-xs font-semibold uppercase tracking-[0.2em] mb-3">${icon}<span>${escapeHtml(t(kindKey))}</span></div>
            <h1 class="text-2xl sm:text-4xl font-bold tracking-tight">${titleHtml}</h1>
            ${subtitleHtml ? `<div class="mt-3 text-white/60">${subtitleHtml}</div>` : ''}
        </div>`;
}

/** A label and its value, for the detail cards. */
export function field(labelKey, valueHtml) {
    return `<div class="detail-field"><dt>${escapeHtml(t(labelKey))}</dt><dd>${valueHtml}</dd></div>`;
}

export function sectionTitle(key, extraHtml = '') {
    return `<div class="flex flex-wrap items-end justify-between gap-3 mb-4"><h2 class="text-xl font-semibold">${escapeHtml(t(key))}</h2>${extraHtml}</div>`;
}

export { tHtml };
