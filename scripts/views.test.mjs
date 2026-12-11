// The search of js/views.js (runSearch()): where a search box's text leads. The pages themselves
// draw into the DOM and are not tested here.
//
//   node --test scripts/
//
// The indexer is a stand-in for fetch: nothing here goes to the network.

import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

// js/api.js reads window.location for the site's own indexer, js/i18n.js sets <html lang>.
globalThis.window = { location: { hostname: 'localhost' } };
globalThis.document = { documentElement: {} };
const { runSearch } = await import('../js/views.js');

/** A ctx that records where it was sent, and the toasts. */
function fakeCtx() {
    const ctx = { went: [], toasts: [] };
    ctx.navigate = (path, force = false) => ctx.went.push([path, force]);
    ctx.toast = (message, isError = false) => ctx.toasts.push([message, isError]);
    return ctx;
}

/** Stands in for the indexer's /v1.0/search, with `results`, or failing; returns the calls made. */
function fakeSearch(results) {
    const calls = [];
    mock.method(globalThis, 'fetch', async (url) => {
        calls.push(url);
        if (results === null) {
            throw new TypeError('Failed to fetch');
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ response: results }) };
    });
    return calls;
}

describe('runSearch', () => {
    afterEach(() => mock.restoreAll());

    it('goes straight to the one thing the text matched, drawn again if it is the page shown', async () => {
        const calls = fakeSearch([{ type: 'name', value: 'a.pivx', exists: true }]);
        const ctx = fakeCtx();
        await runSearch('  A.pivx ', ctx);
        assert.match(calls[0], /\/v1\.0\/search\/a\.pivx$/);
        assert.deepEqual(ctx.went, [['/name/a.pivx', true]]);
    });

    it('lists several matches, or none, on the search page, drawn again if it is the page shown', async () => {
        fakeSearch([{ type: 'name', value: 'a.pivx', exists: true }, { type: 'name', value: 'ab.pivx', exists: true }]);
        const ctx = fakeCtx();
        await runSearch('a', ctx);
        mock.restoreAll();
        fakeSearch([]);
        await runSearch('zzz', ctx);
        assert.deepEqual(ctx.went, [['/search/a', true], ['/search/zzz', true]]);
    });

    it('does not send text that can match nothing', async () => {
        const calls = fakeSearch([]);
        const ctx = fakeCtx();
        await runSearch('a_b', ctx);
        assert.equal(calls.length, 0);
        assert.deepEqual(ctx.went, [['/search/a_b', true]]);
    });

    it('tells an indexer that cannot be reached, and stays where it is', async () => {
        fakeSearch(null);
        const ctx = fakeCtx();
        mock.method(console, 'warn', () => {});
        await runSearch('a.pivx', ctx);
        assert.deepEqual(ctx.went, []);
        assert.equal(ctx.toasts.length, 1);
        assert.equal(ctx.toasts[0][1], true);
    });

    it('ignores empty text', async () => {
        const calls = fakeSearch([]);
        const ctx = fakeCtx();
        await runSearch('   ', ctx);
        assert.equal(calls.length, 0);
        assert.deepEqual(ctx.went, []);
    });
});
