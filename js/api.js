// The indexer's public API: the only place the explorer gets its data from. Every endpoint answers
// {"response": ...} or {"error": {"error_message": ...}}; options go in a JSON body (POST), as the
// indexer refuses query strings.

import { FETCH_TIMEOUT_MS, INDEXERS } from './config.js';
import { store } from './util.js';

const STORE_KEY = 'explorer.indexer';

/** An indexer answer that is no answer: its own error message, or what went wrong getting it. */
export class ApiError extends Error {
    /**
     * @param {string} message the indexer's error_message, or one of 'unreachable', 'timeout',
     *        'rate_limited', 'bad_answer'
     * @param {boolean} fromIndexer whether the indexer itself said so
     */
    constructor(message, fromIndexer) {
        super(message);
        this.fromIndexer = fromIndexer;
    }

    get notFound() {
        return this.fromIndexer && this.message === 'Domain not found';
    }
}

/** The indexer of the domain this page is served from (explorer.X reads indexer.X), if any. */
function siteIndexer() {
    const host = window.location.hostname;
    return host.startsWith('explorer.') ? 'https://indexer.' + host.slice('explorer.'.length) : null;
}

/** The indexer the explorer reads: the visitor's pick, else the site's, else the first configured. */
export function indexerUrl() {
    return store.get(STORE_KEY) || siteIndexer() || INDEXERS[0].url;
}

/** The indexers to pick from: the site's own first, then the configured ones, each once. */
export function indexerChoices() {
    const list = [];
    const site = siteIndexer();
    if (site) {
        list.push({ name: window.location.hostname.slice('explorer.'.length), url: site });
    }
    for (const one of INDEXERS) {
        if (!list.some((x) => x.url === one.url)) {
            list.push(one);
        }
    }
    return list;
}

/** Makes `url` the indexer read from now on; null goes back to the default. */
export function setIndexerUrl(url) {
    store.set(STORE_KEY, url);
}

/**
 * One call. `body` undefined: a GET; otherwise a POST of it as JSON.
 *
 * @returns {Promise<any>} the `response` field
 * @throws {ApiError}
 */
export async function call(path, body = undefined, base = indexerUrl()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let response;
    try {
        response = await fetch(base.replace(/\/+$/, '') + path, body === undefined
            ? { signal: controller.signal, cache: 'no-store' }
            : {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: controller.signal,
                cache: 'no-store',
            });
    } catch (e) {
        throw new ApiError(e.name === 'AbortError' ? 'timeout' : 'unreachable', false);
    } finally {
        clearTimeout(timer);
    }
    if (response.status === 429) {
        throw new ApiError('rate_limited', false);
    }
    let json;
    try {
        json = await response.json();
    } catch (e) {
        throw new ApiError('bad_answer', false);
    }
    if (json && typeof json.error === 'object' && json.error !== null) {
        throw new ApiError(String(json.error.error_message ?? 'bad_answer'), true);
    }
    if (!json || !('response' in json)) {
        throw new ApiError('bad_answer', false);
    }
    return json.response;
}

/** The fields of `options` that are set, or undefined when none is (then the call is a GET). */
function bodyOf(options) {
    const body = {};
    for (const [key, value] of Object.entries(options)) {
        if (value !== undefined && value !== null) {
            body[key] = value;
        }
    }
    return Object.keys(body).length ? body : undefined;
}

/**
 * The changes of the names, newest first (/v1.0/activity).
 *
 * @param {string|null} mode null (every change), 'name', 'owner', 'address', 'block' or 'tx'
 * @param {string|null} value what the mode is about
 * @param {{count?: number, op?: string[], cursor?: {block: number, nonce: number, name: string}}} options
 */
export function activity(mode, value, { count, op, cursor } = {}) {
    const path = mode ? `/v1.0/activity/${mode}/${value}` : '/v1.0/activity';
    return call(path, bodyOf({
        count,
        op: op && op.length ? op : undefined,
        from_block_id: cursor?.block,
        from_nonce: cursor?.nonce,
        from_name: cursor?.name,
    }));
}

/** The cursor that reads on after the last row of a page. */
export function cursorAfter(rows) {
    const last = rows[rows.length - 1];
    return last ? { block: last.domain_block_id, nonce: last.nonce, name: last.domain_name } : null;
}

/** What a search text stands for (/v1.0/search). The text must be one path segment. */
export function search(text) {
    return call(`/v1.0/search/${text}`);
}

/** A name's state now, with its proof and the checkpoint the proof's root belongs to. */
export function resolveName(name) {
    return call(`/v1.0/resolve/${name}`, { extended: true, with_checkpoint: true });
}

/**
 * A page of the names an owner holds ('owner') or that point at an address ('reverse'), in name
 * order. A list with nothing in it is the error "Domain not found" on the first page.
 */
export async function names(kind, value, { count, after } = {}) {
    try {
        return await call(`/v1.0/resolve/${kind}/${value}`, bodyOf({ count, after }));
    } catch (e) {
        if (e instanceof ApiError && e.notFound) {
            return [];
        }
        throw e;
    }
}

export function info(base = indexerUrl()) {
    return call('/v1.0/info', { extended: true }, base);
}

export function checkpoints(count) {
    return call('/v1.0/checkpoints', { count });
}
