// The explorer's pages. Each one draws itself into the view element and reads the indexer; `ctx`
// tells it whether it is still the page shown (ctx.alive()) after each wait, takes the clean-up of
// anything it keeps running (ctx.onCleanup()), and moves to another page (ctx.navigate()).

import * as api from './api.js';
import { ANCHOR, COIN, LINKS, LIVE_REFRESH_MS, NAMES_PAGE_SIZE, PAGE_SIZE } from './config.js';
import { currentLanguage, quoted, t, tHtml } from './i18n.js';
import {
    activityFrame, activityRows, blockLink, chip, emptyState, errorState, errorText, externalUrl, field, ICONS,
    nameLink, OPS, opBadge, pageHead, sectionTitle, spinner, timeCell,
} from './ui.js';
import { setIndexed, setPageMeta, shortValue } from './seo.js';
import { escapeHtml, formatDate, formatInt, formatPiv, store } from './util.js';
import { anchoredRoot, isAddress, isName, isRootValid, pinnedBlock, verifyName } from './verify.js';

const HEX64 = /^[0-9a-f]{64}$/;
// What a search text may hold: the characters of names, hex and addresses. Anything else matches
// nothing, and is never sent.
const SEARCH_TEXT = /^[a-z0-9.-]{1,128}$/;
// The most pages a live list reads to catch up with the changes since its last look (see
// api.rowsSince()); past that it is read again from the top.
const REFRESH_MAX_PAGES = 4;

/**
 * An activity list on the page: its first page read at once, the next ones by its button, from the
 * last row's cursor. `fetchPage(cursor)` reads one page of PAGE_SIZE rows.
 */
function mountActivity(container, id, fetchPage, { hideName = false, emptyKey = 'activity.empty' } = {}) {
    container.innerHTML = activityFrame(id, { hideName });
    const rowsEl = container.querySelector(`#${id}-rows`);
    const cardsEl = container.querySelector(`#${id}-cards`);
    const stateEl = container.querySelector(`#${id}-state`);
    const more = container.querySelector(`#${id}-more`);
    const tableWrap = container.querySelector(`#${id}-table`);
    let rows = [];
    let fresh = new Set();
    let busy = false;
    let generation = 0;

    function draw() {
        const html = activityRows(rows, { hideName, fresh });
        rowsEl.innerHTML = html.table;
        cardsEl.innerHTML = html.cards;
        // No table head over an empty list: the empty state says it.
        tableWrap.style.display = rows.length === 0 ? 'none' : '';
    }

    async function load(reset) {
        if (busy && !reset) {
            return;
        }
        const mine = ++generation;
        busy = true;
        more.disabled = true;
        if (reset) {
            rows = [];
            fresh = new Set();
            draw();
            stateEl.innerHTML = spinner();
            more.classList.add('hidden');
        } else {
            more.textContent = t('common.loading');
        }
        try {
            const page = await fetchPage(reset ? null : api.cursorAfter(rows));
            if (mine !== generation) {
                return;
            }
            rows = rows.concat(page);
            stateEl.innerHTML = rows.length === 0 ? emptyState(escapeHtml(t(emptyKey))) : '';
            more.classList.toggle('hidden', page.length < PAGE_SIZE);
            draw();
        } catch (e) {
            if (mine !== generation) {
                return;
            }
            stateEl.innerHTML = errorState(e);
            stateEl.querySelector('[data-retry]')?.addEventListener('click', () => load(reset || rows.length === 0));
        } finally {
            if (mine === generation) {
                busy = false;
                more.disabled = false;
                more.textContent = t('common.load_more');
            }
        }
    }

    more.addEventListener('click', () => load(false));
    load(true);

    return {
        reload: () => load(true),
        /**
         * The rows that came since the last look go on top, highlighted: all of them, however many
         * pages they fill (up to REFRESH_MAX_PAGES; past that the list is read again). A list that
         * was empty, or could not be read, gets its first page.
         */
        async refresh() {
            if (busy) {
                return;
            }
            const mine = generation;
            const empty = rows.length === 0;
            let added;
            try {
                added = empty ? await fetchPage(null) : await api.rowsSince(rows, fetchPage, PAGE_SIZE, REFRESH_MAX_PAGES);
            } catch (e) {
                return;
            }
            if (mine !== generation || busy) {
                return;
            }
            if (added === null) {
                load(true);
                return;
            }
            if (added.length === 0) {
                return;
            }
            if (empty) {
                stateEl.innerHTML = '';
                more.classList.toggle('hidden', added.length < PAGE_SIZE);
            }
            fresh = new Set(added.map(api.rowKey));
            rows = added.concat(rows);
            draw();
        },
    };
}

/** Where a search result leads. */
function resultHref(r) {
    switch (r.type) {
        case 'block': return '/block/' + r.block_id;
        case 'tx': return '/tx/' + r.value;
        case 'owner': return '/owner/' + r.value;
        case 'address': return '/address/' + r.value;
        default: return '/name/' + r.value;
    }
}

// The answer of the search just run, for the results page it opens not to ask again. That page
// takes it once: shown again later (the back button, a reload), it asks anew.
let lastSearch = null;

/**
 * Runs a search box's text: straight to the one thing it matched, else to the list of matches. The
 * page is drawn again when it is the one shown already (the same text searched again, after an
 * error, say).
 */
export async function runSearch(text, ctx) {
    const q = String(text).trim().toLowerCase();
    if (q === '') {
        return;
    }
    if (!SEARCH_TEXT.test(q)) {
        lastSearch = null;
        ctx.navigate('/search/' + encodeURIComponent(q), true);
        return;
    }
    let results;
    try {
        results = await api.search(q);
    } catch (e) {
        ctx.toast(errorText(e), true);
        return;
    }
    if (results.length === 1) {
        lastSearch = null;
        ctx.navigate(resultHref(results[0]), true);
    } else {
        lastSearch = { q, results };
        ctx.navigate('/search/' + q, true);
    }
}

function searchForm(id, large) {
    return `<form id="${id}" class="search-form ${large ? 'search-form-large' : ''}" role="search" autocomplete="off">
            <span class="search-icon">${ICONS.search}</span>
            <input type="search" name="q" spellcheck="false" autocapitalize="off" maxlength="128"
                   placeholder="${escapeHtml(t('search.placeholder'))}" aria-label="${escapeHtml(t('search.placeholder'))}">
            <button type="submit" class="search-submit">${escapeHtml(t('search.button'))}</button>
        </form>`;
}

export function wireSearch(form, ctx) {
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const input = form.querySelector('input');
        const button = form.querySelector('button');
        button.disabled = true;
        try {
            await runSearch(input.value, ctx);
        } finally {
            button.disabled = false;
        }
    });
}

// --- home -----------------------------------------------------------------------------------

const FILTER_KEY = 'explorer.ops';

function savedFilter() {
    const saved = (store.get(FILTER_KEY) || '').split(',').filter((op) => OPS.includes(op));
    return saved.length && saved.length < OPS.length ? saved : [];
}

/**
 * A figure of the home page: a tile from 640px, on a phone a row with the value after its label,
 * and under it when the two do not fit. Two tiles a row left a phone too little room for the block
 * height, and for a label of one long word some languages have ("Синхронизирован").
 */
function statCard(icon, labelKey, valueHtml, href = null) {
    const inner = `<div class="flex items-center gap-2 text-white/50 text-xs font-semibold uppercase tracking-wider">${icon}<span>${escapeHtml(t(labelKey))}</span></div>
            <div class="ms-auto sm:ms-0 sm:mt-2 text-end sm:text-start text-xl sm:text-2xl font-bold tracking-tight">${valueHtml}</div>`;
    const cls = 'stat-card glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 sm:block';
    return href
        ? `<a href="${href}" data-link class="${cls} hover:bg-white/10 transition-colors">${inner}</a>`
        : `<div class="${cls}">${inner}</div>`;
}

/** The indexer's state in a word, from /v1.0/info. */
function syncState(info) {
    if (info.sync_stopped) {
        return { key: 'status.stopped', cls: 'pill-bad' };
    }
    if (info.indexer_synced) {
        return { key: 'status.synced', cls: 'pill-good' };
    }
    return { key: 'status.catching_up', cls: 'pill-warn' };
}

export async function homeView(view, params, ctx) {
    setPageMeta({ description: t('seo.home'), path: '/' });
    let filter = savedFilter();
    view.innerHTML = `
        <section class="text-center pt-6 sm:pt-12 pb-10">
            <h1 class="hero-title text-4xl sm:text-6xl font-bold tracking-tight">${escapeHtml(t('home.title'))}</h1>
            <p class="mt-4 text-white/60 text-base sm:text-lg max-w-2xl mx-auto">${escapeHtml(t('home.subtitle'))}</p>
            <div class="mt-8 max-w-3xl mx-auto">${searchForm('homeSearch', true)}</div>
            <p class="mt-3 text-xs text-white/40">${escapeHtml(t('home.search_hint'))}</p>
        </section>
        <section id="stats" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-12">
            ${['home.stat_names', 'home.stat_block', 'home.stat_checkpoint', 'home.stat_status']
                .map((k) => statCard('', k, '<span class="skeleton w-24 h-7"></span>')).join('')}
        </section>
        <section>
            ${sectionTitle('home.latest', `<span class="live-dot" title="${escapeHtml(t('home.live'))}"><span></span>${escapeHtml(t('home.live'))}</span>`)}
            <div id="opFilter" class="flex flex-wrap gap-2 mb-5" role="group" aria-label="${escapeHtml(t('home.filter'))}"></div>
            <div id="homeActivity"></div>
        </section>`;
    wireSearch(view.querySelector('#homeSearch'), ctx);
    if (window.matchMedia('(min-width: 768px)').matches) {
        view.querySelector('#homeSearch input').focus();
    }

    const filterEl = view.querySelector('#opFilter');
    const drawFilter = () => {
        const chipFor = (op, active) => `<button type="button" class="filter-chip ${active ? 'is-active' : ''}" data-op="${op}" aria-pressed="${active}">` +
            `${escapeHtml(op === '' ? t('home.filter_all') : t('op.' + op))}</button>`;
        filterEl.innerHTML = chipFor('', filter.length === 0) + OPS.map((op) => chipFor(op, filter.includes(op))).join('');
    };
    drawFilter();

    const list = mountActivity(view.querySelector('#homeActivity'), 'home',
        (cursor) => api.activity(null, null, { count: PAGE_SIZE, op: filter, cursor }));

    filterEl.addEventListener('click', (event) => {
        const button = event.target.closest('[data-op]');
        if (!button) {
            return;
        }
        const op = button.dataset.op;
        if (op === '') {
            filter = [];
        } else {
            filter = filter.includes(op) ? filter.filter((x) => x !== op) : filter.concat(op);
            if (filter.length === OPS.length) {
                filter = [];
            }
        }
        store.set(FILTER_KEY, filter.length ? filter.join(',') : null);
        drawFilter();
        list.reload();
    });

    const timer = setInterval(() => {
        if (document.visibilityState === 'visible') {
            list.refresh();
        }
    }, LIVE_REFRESH_MS);
    ctx.onCleanup(() => clearInterval(timer));

    try {
        const info = await api.info();
        if (!ctx.alive()) {
            return;
        }
        const state = syncState(info);
        const cp = info.last_checkpoint;
        view.querySelector('#stats').innerHTML = [
            statCard(ICONS.tag, 'home.stat_names', escapeHtml(formatInt(info.domains_count))),
            statCard(ICONS.cube, 'home.stat_block', blockLink(info.last_processed_coin_block)),
            statCard(ICONS.shield, 'home.stat_checkpoint', cp ? `#${escapeHtml(formatInt(cp.idx))}` +
                `<span class="block text-xs font-normal text-white/50 mt-1">${tHtml('home.at_block', { block: formatInt(cp.block_id) })}</span>` : '—'),
            statCard(ICONS.pulse, 'home.stat_status', `<span class="pill ${state.cls}">${escapeHtml(t(state.key))}</span>`, '/status'),
        ].join('');
    } catch (e) {
        if (ctx.alive()) {
            view.querySelector('#stats').innerHTML = `<div class="col-span-full">${emptyState(escapeHtml(errorText(e)))}</div>`;
        }
    }
}

// --- name ---------------------------------------------------------------------------------

function verifyBox(state, answer, result = {}) {
    const cp = answer?.checkpoint;
    const styles = {
        checking: ['verify-checking', ICONS.shield, 'verify.checking', 'verify.checking_text'],
        verified: ['verify-good', ICONS.shield, 'verify.verified', 'verify.verified_text'],
        earlier: ['verify-warn', ICONS.alert, 'verify.earlier', 'verify.earlier_text'],
        mismatch: ['verify-bad', ICONS.alert, 'verify.mismatch', 'verify.mismatch_text'],
        unanchored: ['verify-bad', ICONS.alert, 'verify.unanchored', 'verify.unanchored_text'],
        unchecked: ['verify-unknown', ICONS.question, 'verify.unchecked', 'verify.unchecked_text'],
    };
    const [cls, icon, titleKey, textKey] = styles[state];
    const root = result.root || answer?.smt_root || '';
    // The checkpoint of the proof's root: the block the contract recorded for it once that is read,
    // with the indexer's number for it only when the indexer names the same block. Until then (and
    // when the chain could not say), the indexer's word.
    const indexerCp = cp ? tHtml('verify.checkpoint_value', { idx: formatInt(cp.idx), block: { html: blockLink(cp.block_id) } }) : '';
    const cpHtml = result.height ? (cp && cp.block_id === result.height ? indexerCp : blockLink(result.height)) : indexerCp;
    return `<div class="verify-box ${cls}">
            <div class="verify-icon">${state === 'checking' ? '<span class="spinner"></span>' : icon}</div>
            <div class="min-w-0">
                <div class="font-semibold">${escapeHtml(t(titleKey))}</div>
                <p class="text-sm mt-1 opacity-80">${tHtml(textKey, { chain: ANCHOR.chainName })}</p>
                <dl class="verify-figures mt-3 text-xs">
                    <dt class="opacity-60">${escapeHtml(t('verify.root'))}</dt><dd>${chip(root, { keep: 10 })}</dd>
                    ${cpHtml ? `<dt class="opacity-60">${escapeHtml(t('verify.checkpoint'))}</dt><dd>${cpHtml}</dd>` : ''}
                    ${result.block ? `<dt class="opacity-60">${escapeHtml(t('verify.evm_block'))}</dt><dd class="font-mono">${escapeHtml(formatInt(result.block))}</dd>` : ''}
                    <dt class="opacity-60">${escapeHtml(t('verify.contract'))}</dt><dd><a class="ext-link" dir="ltr" href="${escapeHtml(ANCHOR.contractUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ANCHOR.contract.slice(0, 10) + '…' + ANCHOR.contract.slice(-8))} ${ICONS.external}</a></dd>
                </dl>
                ${state !== 'checking' && state !== 'verified' ? `<button type="button" data-reverify class="btn-glass mt-3 text-xs">${escapeHtml(t('verify.again'))}</button>` : ''}
            </div>
        </div>`;
}

export async function nameView(view, { value }, ctx) {
    const name = value.toLowerCase();
    setPageMeta({ subject: name, description: t('seo.name', { name }), path: '/name/' + encodeURIComponent(name), index: isName(name) });
    if (!isName(name)) {
        view.innerHTML = pageHead('kind.name', ICONS.tag, `<bdi>${escapeHtml(name)}</bdi>`) + emptyState(escapeHtml(t('name.invalid')));
        return;
    }
    view.innerHTML = `${pageHead('kind.name', ICONS.tag, `<span class="name-title" dir="ltr">${escapeHtml(name)}</span> <span id="nameStatus" class="align-middle"></span>`)}
        <div id="nameState" class="grid grid-cols-1 lg:grid-cols-[1fr,380px] gap-4 sm:gap-6 mb-12">${spinner()}</div>
        <section>${sectionTitle('name.history')}<div id="nameActivity"></div></section>`;
    mountActivity(view.querySelector('#nameActivity'), 'name',
        (cursor) => api.activity('name', name, { count: PAGE_SIZE, cursor }), { hideName: true, emptyKey: 'name.no_history' });

    const stateEl = view.querySelector('#nameState');
    let answer;
    try {
        answer = await api.resolveName(name);
    } catch (e) {
        if (!ctx.alive()) {
            return;
        }
        setIndexed(false);
        if (e instanceof api.ApiError && e.notFound) {
            view.querySelector('#nameStatus').innerHTML = `<span class="pill pill-muted">${escapeHtml(t('name.not_registered'))}</span>`;
            stateEl.className = 'mb-12';
            stateEl.innerHTML = emptyState(`<p>${escapeHtml(t('name.free', { name }))}</p>
                <a href="${escapeHtml(LINKS.app)}" target="_blank" rel="noopener noreferrer" class="btn-primary mt-5">${escapeHtml(t('name.register'))} ${ICONS.external}</a>`);
        } else {
            stateEl.className = 'mb-12';
            stateEl.innerHTML = errorState(e);
            stateEl.querySelector('[data-retry]')?.addEventListener('click', () => nameView(view, { value }, ctx));
        }
        return;
    }
    if (!ctx.alive()) {
        return;
    }
    const forSale = answer.price !== 0 && answer.price !== '0';
    view.querySelector('#nameStatus').innerHTML = forSale
        ? `<span class="pill pill-sale">${escapeHtml(t('name.for_sale', { price: formatPiv(answer.price), ticker: COIN.ticker }))}</span>`
        : `<span class="pill pill-good">${escapeHtml(t('name.registered'))}</span>`;
    stateEl.innerHTML = `
        <div class="glass-panel rounded-3xl p-6">
            <h2 class="text-sm font-semibold uppercase tracking-wider text-white/50 mb-4">${escapeHtml(t('name.now'))}</h2>
            <dl class="space-y-4">
                ${field('col.owner', chip(answer.owner_pubkey, { href: '/owner/' + answer.owner_pubkey, full: true }))}
                ${field('col.destination', chip(answer.target_address, { href: '/address/' + answer.target_address, full: true }))}
                ${forSale ? field('name.price', `<span class="text-fuchsia-200 font-semibold">${escapeHtml(formatPiv(answer.price))} ${COIN.ticker}</span>`) : ''}
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    ${field('name.created', answer.created_block_id ? blockLink(answer.created_block_id) : '—')}
                    ${field('name.updated', answer.updated_block_id ? blockLink(answer.updated_block_id) : '—')}
                </div>
                ${field('name.last_tx', answer.domain_tx ? chip(answer.domain_tx, { href: '/tx/' + answer.domain_tx, keep: 12 }) : '—')}
                ${field('name.nonce', `<span class="font-mono">${escapeHtml(String(answer.nonce))}</span>`)}
            </dl>
        </div>
        <div id="verifyBox">${verifyBox('checking', answer)}</div>`;

    // Not waited for: the page is drawn, and the check (which can take seconds) fills its box in.
    const verifyEl = stateEl.querySelector('#verifyBox');
    verifyName(answer, name).catch((e) => ({ state: 'unchecked', reason: e.message })).then((result) => {
        if (!ctx.alive()) {
            return;
        }
        verifyEl.innerHTML = verifyBox(result.state, answer, result);
        // Checked again from a new answer of the indexer: one that has caught up since gives a
        // newer root, and the same answer could only be read as it was.
        verifyEl.querySelector('[data-reverify]')?.addEventListener('click', () => nameView(view, { value }, ctx));
    });
}

// --- owner and address ------------------------------------------------------------------------

/** The names an owner holds, or that point at an address, now: a page at a time. */
function mountNames(container, kind, value) {
    container.innerHTML = `<div id="namesList" class="flex flex-wrap gap-2"></div><div id="namesState"></div>
        <div class="flex justify-center mt-4"><button type="button" id="namesMore" class="btn-glass hidden">${escapeHtml(t('common.load_more'))}</button></div>`;
    const listEl = container.querySelector('#namesList');
    const stateEl = container.querySelector('#namesState');
    const more = container.querySelector('#namesMore');
    let after = null;
    let count = 0;
    const load = async () => {
        more.disabled = true;
        if (after === null) {
            stateEl.innerHTML = spinner();
        }
        try {
            const page = await api.names(kind, value, { count: NAMES_PAGE_SIZE, after: after ?? undefined });
            count += page.length;
            listEl.insertAdjacentHTML('beforeend', page.map((n) => {
                const sale = n.price !== 0 && n.price !== '0';
                return `<a href="/name/${escapeHtml(n.domain_name)}" data-link class="name-pill">${escapeHtml(n.domain_name)}` +
                    `${sale ? `<span class="pill pill-sale text-[10px]">${escapeHtml(t('name.on_sale'))}</span>` : ''}</a>`;
            }).join(''));
            stateEl.innerHTML = count === 0 ? emptyState(escapeHtml(t(kind === 'owner' ? 'owner.no_names' : 'address.no_names'))) : '';
            more.classList.toggle('hidden', page.length < NAMES_PAGE_SIZE);
            if (page.length) {
                after = page[page.length - 1].domain_name;
            }
        } catch (e) {
            stateEl.innerHTML = errorState(e);
            stateEl.querySelector('[data-retry]')?.addEventListener('click', load);
        } finally {
            more.disabled = false;
        }
    };
    more.addEventListener('click', load);
    load();
}

function holderView(kind) {
    return async (view, { value }, ctx) => {
        const v = value.toLowerCase();
        const isOwner = kind === 'owner';
        const valid = isOwner ? HEX64.test(v) : isAddress(v);
        setPageMeta({
            subject: isOwner ? t('kind.owner') + ' ' + v.slice(0, 8) : t('kind.address') + ' ' + v.slice(0, 10),
            description: isOwner ? t('seo.owner', { key: shortValue(v, 16) }) : t('seo.address', { address: shortValue(v, 20) }),
            path: `/${kind}/` + encodeURIComponent(v),
            index: valid,
        });
        const head = pageHead(isOwner ? 'kind.owner' : 'kind.address', isOwner ? ICONS.key : ICONS.wallet,
            chip(v, { full: true, className: 'chip-lg' }),
            escapeHtml(t(isOwner ? 'owner.subtitle' : 'address.subtitle')));
        if (!valid) {
            view.innerHTML = head + emptyState(escapeHtml(t(isOwner ? 'owner.invalid' : 'address.invalid')));
            return;
        }
        view.innerHTML = `${head}
            <section class="mb-12">${sectionTitle(isOwner ? 'owner.names' : 'address.names')}<div id="holderNames"></div></section>
            <section>${sectionTitle('owner.activity')}<p class="text-sm text-white/50 -mt-2 mb-4">${escapeHtml(t(isOwner ? 'owner.activity_note' : 'address.activity_note'))}</p><div id="holderActivity"></div></section>`;
        mountNames(view.querySelector('#holderNames'), isOwner ? 'owner' : 'reverse', v);
        mountActivity(view.querySelector('#holderActivity'), 'holder',
            (cursor) => api.activity(isOwner ? 'owner' : 'address', v, { count: PAGE_SIZE, cursor }));
    };
}

export const ownerView = holderView('owner');
export const addressView = holderView('address');

// --- block and transaction ---------------------------------------------------------------------

export async function blockView(view, { value }, ctx) {
    const v = value.toLowerCase();
    const byHeight = /^\d{1,10}$/.test(v) && Number(v) <= 0xffffffff;
    if (!byHeight && !HEX64.test(v)) {
        setPageMeta({ subject: t('kind.block'), description: t('seo.block', { block: shortValue(v, 16) }), path: '/block/' + encodeURIComponent(v), index: false });
        view.innerHTML = pageHead('kind.block', ICONS.cube, escapeHtml(v)) + emptyState(escapeHtml(t('block.invalid')));
        return;
    }
    const height = byHeight ? Number(v) : null;
    setPageMeta({
        subject: t('kind.block') + ' ' + (byHeight ? formatInt(height) : v.slice(0, 12)),
        description: t('seo.block', { block: byHeight ? formatInt(height) : shortValue(v, 16) }),
        path: '/block/' + v,
    });
    // nofollow: most blocks change no name, and a crawler is not sent walking through all of them.
    const nav = byHeight ? `<div class="flex items-center gap-2">
            ${height > 0 ? `<a href="/block/${height - 1}" data-link rel="nofollow" class="btn-glass text-xs"><span class="rtl-flip">←</span> ${escapeHtml(formatInt(height - 1))}</a>` : ''}
            <a href="/block/${height + 1}" data-link rel="nofollow" class="btn-glass text-xs">${escapeHtml(formatInt(height + 1))} <span class="rtl-flip">→</span></a></div>` : '';
    view.innerHTML = `${pageHead('kind.block', ICONS.cube, byHeight ? escapeHtml(formatInt(height)) : chip(v, { full: true, className: 'chip-lg' }),
        '<span id="blockSub"></span>')}
        <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
            <a id="blockExternal" class="ext-link" href="${escapeHtml(externalUrl(COIN.blockUrl, v))}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('common.view_on', { site: COIN.explorerName }))} ${ICONS.external}</a>
            ${nav}
        </div>
        <section>${sectionTitle('block.changes')}<div id="blockActivity"></div></section>`;
    const sub = view.querySelector('#blockSub');
    let seen = false;
    mountActivity(view.querySelector('#blockActivity'), 'block', async (cursor) => {
        let page;
        try {
            page = await api.activity('block', v, { count: PAGE_SIZE, cursor });
        } catch (e) {
            if (cursor === null && ctx.alive()) {
                setIndexed(false);
            }
            throw e;
        }
        // The first page again after a failed read (its retry) may make the page worth indexing.
        if (cursor === null && ctx.alive()) {
            setIndexed(page.length > 0);
        }
        if (!seen && page.length && ctx.alive()) {
            seen = true;
            const first = page[0];
            sub.innerHTML = byHeight
                ? (first.domain_block_hash ? `${escapeHtml(t('block.hash'))} ${chip(first.domain_block_hash, { href: '/block/' + first.domain_block_hash, keep: 12 })}` : '')
                : `${escapeHtml(t('block.height'))} ${blockLink(first.domain_block_id)}`;
            sub.insertAdjacentHTML('beforeend', ` <span class="text-white/40">·</span> ${timeCell(first.domain_ts)}`);
        }
        return page;
    }, { emptyKey: byHeight ? 'block.empty' : 'block.empty_hash' });
}

export async function txView(view, { value }, ctx) {
    const v = value.toLowerCase();
    setPageMeta({
        subject: t('kind.tx') + ' ' + v.slice(0, 12),
        description: t('seo.tx', { tx: shortValue(v, 16) }),
        path: '/tx/' + encodeURIComponent(v),
        index: HEX64.test(v),
    });
    const head = pageHead('kind.tx', ICONS.swap, chip(v, { full: true, className: 'chip-lg' }));
    if (!HEX64.test(v)) {
        view.innerHTML = head + emptyState(escapeHtml(t('tx.invalid')));
        return;
    }
    view.innerHTML = head + `<div id="txBody">${spinner()}</div>`;
    const body = view.querySelector('#txBody');
    let rows;
    try {
        rows = await api.activity('tx', v, {});
    } catch (e) {
        if (ctx.alive()) {
            setIndexed(false);
            body.innerHTML = errorState(e);
            body.querySelector('[data-retry]')?.addEventListener('click', () => txView(view, { value }, ctx));
        }
        return;
    }
    if (!ctx.alive()) {
        return;
    }
    const external = `<a class="ext-link" href="${escapeHtml(externalUrl(COIN.txUrl, v))}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('common.view_on', { site: COIN.explorerName }))} ${ICONS.external}</a>`;
    if (rows.length === 0) {
        setIndexed(false);
        body.innerHTML = emptyState(`<p>${escapeHtml(t('tx.none'))}</p><div class="mt-4">${external}</div>`);
        return;
    }
    const r = rows[0];
    const ownerChanged = r.prev_owner_pubkey && r.prev_owner_pubkey !== r.owner_pubkey;
    const targetChanged = r.prev_target_address && r.prev_target_address !== r.target_address;
    const paid = r.op === 'BUY' ? r.prev_price : r.op === 'LST' ? r.price : null;
    body.innerHTML = `<div class="glass-panel rounded-3xl p-6 sm:p-8 max-w-4xl">
            <div class="flex flex-wrap items-center gap-3 mb-6">${opBadge(r.op)} ${nameLink(r.domain_name, 'text-2xl')}</div>
            <p class="text-white/70 mb-6">${escapeHtml(t('tx.summary.' + r.op, { name: r.domain_name }))}</p>
            <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5">
                ${field('col.block', blockLink(r.domain_block_id))}
                ${field('col.time', `${timeCell(r.domain_ts)} <span class="text-white/40 text-xs block">${escapeHtml(formatDate(r.domain_ts, currentLanguage()))}</span>`)}
                ${field('col.block_hash', r.domain_block_hash ? chip(r.domain_block_hash, { href: '/block/' + r.domain_block_hash, keep: 12 }) : `<span class="text-white/40">${escapeHtml(t('activity.hash_pending'))}</span>`)}
                ${field('name.nonce', `<span class="font-mono">${escapeHtml(String(r.nonce))}</span>`)}
                ${ownerChanged ? field('tx.owner_before', chip(r.prev_owner_pubkey, { href: '/owner/' + r.prev_owner_pubkey, keep: 12 })) : ''}
                ${field(ownerChanged ? 'tx.owner_after' : 'col.owner', chip(r.owner_pubkey, { href: '/owner/' + r.owner_pubkey, keep: 12 }))}
                ${targetChanged ? field('tx.destination_before', chip(r.prev_target_address, { href: '/address/' + r.prev_target_address, keep: 12 })) : ''}
                ${field(targetChanged ? 'tx.destination_after' : 'col.destination', chip(r.target_address, { href: '/address/' + r.target_address, keep: 12 }))}
                ${paid !== null && paid !== 0 && paid !== '0' ? field(r.op === 'BUY' ? 'tx.paid' : 'name.price', `<span class="text-fuchsia-200 font-semibold">${escapeHtml(formatPiv(paid))} ${COIN.ticker}</span>`) : ''}
            </dl>
            <div class="mt-8">${external}</div>
        </div>`;
}

// --- search results -----------------------------------------------------------------------------

export async function searchView(view, { value }, ctx) {
    const q = value.toLowerCase();
    setPageMeta({ subject: t('search.title'), description: t('seo.search'), path: '/search/' + encodeURIComponent(q), index: false });
    view.innerHTML = `${pageHead('search.title', ICONS.search, quoted(`<bdi>${escapeHtml(q)}</bdi>`))}
        <div class="max-w-3xl mb-8">${searchForm('pageSearch', false)}</div><div id="searchResults">${spinner()}</div>`;
    const form = view.querySelector('#pageSearch');
    form.querySelector('input').value = q;
    wireSearch(form, ctx);
    let results;
    const given = lastSearch;
    lastSearch = null;
    if (given && given.q === q) {
        results = given.results;
    } else if (!SEARCH_TEXT.test(q)) {
        results = [];
    } else {
        try {
            results = await api.search(q);
        } catch (e) {
            if (ctx.alive()) {
                view.querySelector('#searchResults').innerHTML = errorState(e);
                view.querySelector('[data-retry]')?.addEventListener('click', () => searchView(view, { value }, ctx));
            }
            return;
        }
    }
    if (!ctx.alive()) {
        return;
    }
    const icon = { block: ICONS.cube, tx: ICONS.swap, owner: ICONS.key, address: ICONS.wallet, name: ICONS.tag };
    const detail = (r) => {
        switch (r.type) {
            case 'block': return tHtml('search.block_detail', { block: formatInt(r.block_id), count: formatInt(r.operations) });
            case 'tx': return tHtml('search.tx_detail', { name: r.domain_name });
            case 'owner': return escapeHtml(t('search.owner_detail'));
            case 'address': return escapeHtml(t(r.exists ? 'search.address_detail' : 'search.address_unused'));
            default: return escapeHtml(t(r.exists ? 'name.registered' : 'name.not_registered'));
        }
    };
    view.querySelector('#searchResults').innerHTML = results.length === 0
        ? emptyState(escapeHtml(t('search.nothing', { text: q })))
        : `<div class="space-y-3 max-w-3xl">${results.map((r) => `
            <a href="${escapeHtml(resultHref(r))}" data-link class="search-result glass rounded-2xl p-4 flex items-center gap-4 hover:bg-white/10 transition-colors">
                <span class="result-icon">${icon[r.type] ?? ICONS.tag}</span>
                <span class="min-w-0">
                    <span class="block text-xs uppercase tracking-wider text-white/50">${escapeHtml(t('kind.' + r.type))}</span>
                    <span class="block font-semibold ${r.type === 'name' ? '' : 'font-mono'} truncate"><span dir="ltr">${escapeHtml(r.type === 'name' || r.type === 'block' && /^\d+$/.test(r.value) ? r.value : r.value.slice(0, 16) + '…' + r.value.slice(-12))}</span></span>
                    <span class="block text-sm text-white/60">${detail(r)}</span>
                </span>
            </a>`).join('')}</div>`;
}

// --- status -----------------------------------------------------------------------------------

export async function statusView(view, params, ctx) {
    setPageMeta({ subject: t('status.title'), description: t('seo.status', { chain: ANCHOR.chainName }), path: '/status' });
    const choices = api.indexerChoices();
    const current = api.indexerUrl();
    const options = choices.map((c) => `<option value="${escapeHtml(c.url)}" ${c.url === current ? 'selected' : ''}>${escapeHtml(c.name)} — ${escapeHtml(c.url)}</option>`).join('');
    const custom = !choices.some((c) => c.url === current);
    view.innerHTML = `${pageHead('status.kind', ICONS.pulse, escapeHtml(t('status.title')), escapeHtml(t('status.subtitle')))}
        <section class="glass-panel rounded-3xl p-6 mb-6">
            <h2 class="text-sm font-semibold uppercase tracking-wider text-white/50 mb-3">${escapeHtml(t('status.indexer'))}</h2>
            <form id="indexerForm" class="flex flex-col md:flex-row gap-3">
                <select id="indexerSelect" class="glass-input md:w-1/2">${options}<option value="" ${custom ? 'selected' : ''}>${escapeHtml(t('status.custom'))}</option></select>
                <input id="indexerCustom" type="url" class="glass-input flex-1 ${custom ? '' : 'hidden'}" placeholder="https://indexer.example.org" value="${custom ? escapeHtml(current) : ''}">
                <button type="submit" class="btn-primary">${escapeHtml(t('status.use'))}</button>
            </form>
            <p class="text-xs text-white/40 mt-3">${escapeHtml(t('status.indexer_note'))}</p>
        </section>
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-12">
            <section id="indexerInfo" class="glass-panel rounded-3xl p-6">${spinner()}</section>
            <section id="chainInfo" class="glass-panel rounded-3xl p-6">${spinner('status.reading_chain')}</section>
        </div>
        <section>${sectionTitle('status.checkpoints')}<div id="checkpoints">${spinner()}</div></section>`;

    const select = view.querySelector('#indexerSelect');
    const customInput = view.querySelector('#indexerCustom');
    select.addEventListener('change', () => customInput.classList.toggle('hidden', select.value !== ''));
    view.querySelector('#indexerForm').addEventListener('submit', (event) => {
        event.preventDefault();
        let url = select.value || customInput.value.trim();
        if (!/^https?:\/\/[^\s/?#]+(?::\d+)?\/?$/i.test(url)) {
            ctx.toast(t('status.bad_url'), true);
            return;
        }
        url = url.replace(/\/+$/, '');
        api.setIndexerUrl(choices.length && url === choices[0].url ? null : url);
        ctx.toast(t('status.switched', { url }));
        ctx.navigate('/status', true);
    });

    // The three parts are read at once: the indexer's state, the chain's word, and the checkpoints.
    // Only the comparison of the indexer's root with the chain's waits for both.
    const infoEl = view.querySelector('#indexerInfo');
    const chainEl = view.querySelector('#chainInfo');
    const cpEl = view.querySelector('#checkpoints');
    const infoRead = api.info().then((info) => ({ info }), (error) => ({ error }));

    const showInfo = async () => {
        const { info, error } = await infoRead;
        if (!ctx.alive()) {
            return;
        }
        if (error) {
            infoEl.innerHTML = errorState(error);
            infoEl.querySelector('[data-retry]')?.addEventListener('click', () => statusView(view, params, ctx));
            return;
        }
        const state = syncState(info);
        const cp = info.last_checkpoint;
        infoEl.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-5">
                <h2 class="text-lg font-semibold">${escapeHtml(t('status.indexer_state'))}</h2><span class="pill ${state.cls}">${escapeHtml(t(state.key))}</span></div>
            <p class="text-sm text-white/60 mb-5">${escapeHtml(t(state.key + '_text'))}</p>
            <dl class="space-y-4">
                ${field('status.last_block', blockLink(info.last_processed_coin_block))}
                ${field('status.last_checkpoint', cp ? tHtml('verify.checkpoint_value', { idx: formatInt(cp.idx), block: { html: blockLink(cp.block_id) } }) : '—')}
                ${field('status.indexer_root', chip(info.indexer_smt_root, { keep: 12 }))}
                ${field('status.anchored_root', chip(info.anchored_smt_root, { keep: 12 }))}
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    ${field('status.epoch', `<span class="font-mono">${escapeHtml(String(info.anchored_epoch))}</span>`)}
                    ${field('status.names', escapeHtml(formatInt(info.domains_count)))}
                </div>
                ${field('status.zones', (info.zones || []).map((z) => `<span class="pill pill-muted me-1" dir="ltr">.${escapeHtml(z)}</span>`).join(''))}
                ${info.registrar_address ? field('status.registrar', chip(info.registrar_address, { keep: 12 })) : ''}
                ${info.registrar_viewing_key ? field('status.viewing_key', chip(info.registrar_viewing_key, { keep: 12 })) : ''}
            </dl>
            ${info.registrar_viewing_key ? `<p class="text-xs text-white/40 mt-4">${escapeHtml(t('status.registrar_note'))}</p>` : ''}`;
    };

    // The chain's own word, read here and not through the indexer.
    const drawChain = (inner) => {
        chainEl.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-5"><h2 class="text-lg font-semibold">${escapeHtml(t('status.chain'))}</h2>
            <span class="pill pill-muted">${escapeHtml(ANCHOR.chainName)}</span></div>
            <dl class="space-y-4">
                ${field('verify.contract', `<a class="ext-link font-mono" dir="ltr" href="${escapeHtml(ANCHOR.contractUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ANCHOR.contract.slice(0, 12) + '…' + ANCHOR.contract.slice(-10))} ${ICONS.external}</a>`)}
                ${inner}
            </dl>`;
    };
    const showChain = async () => {
        try {
            const block = await pinnedBlock();
            const root = await anchoredRoot(block);
            const { info } = await infoRead;
            if (!ctx.alive()) {
                return;
            }
            let compare = '';
            if (info) {
                if (info.indexer_smt_root === root) {
                    compare = `<span class="pill pill-good">${escapeHtml(t('status.matches'))}</span>`;
                } else {
                    // Behind is normal for a while after an anchoring; anything else is not. A root
                    // that is not 64 hex digits is no root the contract could hold, and is not sent.
                    const known = typeof info.indexer_smt_root === 'string' && HEX64.test(info.indexer_smt_root)
                        ? await isRootValid(info.indexer_smt_root, block).catch(() => null) : false;
                    compare = known === true
                        ? `<span class="pill pill-warn">${escapeHtml(t('status.behind'))}</span>`
                        : `<span class="pill pill-bad">${escapeHtml(t(known === false ? 'status.not_anchored' : 'status.unknown'))}</span>`;
                }
            }
            if (!ctx.alive()) {
                return;
            }
            drawChain(`${field('status.chain_root', chip(root, { keep: 12 }))}
                ${field('verify.evm_block', `<span class="font-mono">${escapeHtml(formatInt(block))}</span>`)}
                ${compare ? field('status.compare', compare) : ''}
                <p class="text-xs text-white/40">${escapeHtml(t('status.quorum_note', { count: ANCHOR.minAgree, total: ANCHOR.rpcs.length }))}</p>`);
        } catch (e) {
            if (ctx.alive()) {
                drawChain(`<p class="text-sm text-amber-200">${escapeHtml(t('status.chain_error'))}</p><p class="text-xs text-white/40 font-mono break-all">${escapeHtml(e.message)}</p>`);
            }
        }
    };

    const showCheckpoints = async () => {
        try {
            const list = await api.checkpoints(20);
            if (!ctx.alive()) {
                return;
            }
            cpEl.innerHTML = list.length === 0 ? emptyState(escapeHtml(t('status.no_checkpoints'))) : `<div class="glass-panel rounded-3xl overflow-hidden"><div class="overflow-x-auto">
                <table class="activity-table w-full text-sm"><thead><tr><th>${escapeHtml(t('status.cp_idx'))}</th><th>${escapeHtml(t('col.block'))}</th><th>${escapeHtml(t('status.cp_root'))}</th></tr></thead>
                <tbody>${list.map((c) => `<tr><td class="font-mono">#${escapeHtml(formatInt(c.idx))}</td><td>${blockLink(c.block_id)}</td><td>${chip(c.smt_root, { keep: 16 })}</td></tr>`).join('')}</tbody></table></div></div>`;
        } catch (e) {
            if (ctx.alive()) {
                cpEl.innerHTML = errorState(e);
            }
        }
    };

    await Promise.all([showInfo(), showChain(), showCheckpoints()]);
}

export function notFoundView(view) {
    setPageMeta({ subject: t('notfound.title'), description: t('notfound.text'), path: window.location.pathname, index: false });
    view.innerHTML = `<div class="text-center py-20"><div class="text-7xl font-bold hero-title">404</div>
        <p class="mt-4 text-white/60">${escapeHtml(t('notfound.text'))}</p>
        <a href="/" data-link class="btn-primary mt-8">${escapeHtml(t('notfound.home'))}</a></div>`;
}
