// How js/api.js talks to the indexer: which indexer, GET or POST, the bodies it sends, and what
// each kind of failure becomes.
//
//   node --test scripts/
//
// The indexer is a stand-in for fetch: nothing here goes to the network.

import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { INDEXERS } from '../js/config.js';

// js/api.js reads window.location for the site's own indexer; no localStorage, so the visitor's
// pick lives in memory (see store in js/util.js).
globalThis.window = { location: { hostname: 'localhost' } };
const api = await import('../js/api.js');

/** Stands in for fetch with one answer, and returns the calls made. */
function fakeIndexer(answer) {
    const calls = [];
    mock.method(globalThis, 'fetch', async (url, init) => {
        calls.push({ url, init });
        return answer(url, init);
    });
    return calls;
}

const reply = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
});

describe('which indexer', () => {
    beforeEach(() => api.setIndexerUrl(null));

    it('reads the first configured indexer from a host that is not explorer.*', () => {
        window.location.hostname = 'localhost';
        assert.equal(api.indexerUrl(), INDEXERS[0].url);
        assert.deepEqual(api.indexerChoices(), INDEXERS);
    });

    it('reads indexer.X from explorer.X, listed first and once', () => {
        window.location.hostname = 'explorer.pivxname.loc';
        assert.equal(api.indexerUrl(), 'https://indexer.pivxname.loc');
        assert.deepEqual(api.indexerChoices()[0], { name: 'pivxname.loc', url: 'https://indexer.pivxname.loc' });
        window.location.hostname = 'explorer.pivx.name';
        assert.equal(api.indexerUrl(), 'https://indexer.pivx.name');
        assert.equal(api.indexerChoices().filter((c) => c.url === 'https://indexer.pivx.name').length, 1);
    });

    it("keeps the visitor's pick until it is cleared", () => {
        window.location.hostname = 'explorer.pivx.name';
        api.setIndexerUrl('https://indexer.example.org');
        assert.equal(api.indexerUrl(), 'https://indexer.example.org');
        api.setIndexerUrl(null);
        assert.equal(api.indexerUrl(), 'https://indexer.pivx.name');
    });
});

describe('call', () => {
    afterEach(() => mock.restoreAll());

    it('GETs without a body, and POSTs JSON with one', async () => {
        const calls = fakeIndexer(() => reply(200, { response: 1 }));
        await api.call('/v1.0/info', undefined, 'https://i.example/');
        await api.call('/v1.0/info', { extended: true }, 'https://i.example');
        assert.equal(calls[0].url, 'https://i.example/v1.0/info');
        assert.equal(calls[0].init.method, undefined);
        assert.equal(calls[1].init.method, 'POST');
        assert.equal(calls[1].init.headers['Content-Type'], 'application/json');
        assert.equal(calls[1].init.body, '{"extended":true}');
        assert.equal(calls[1].init.cache, 'no-store');
    });

    it('answers the response field', async () => {
        fakeIndexer(() => reply(200, { response: { names: 3 } }));
        assert.deepEqual(await api.call('/x', undefined, 'https://i.example'), { names: 3 });
        mock.restoreAll();
        fakeIndexer(() => reply(200, { response: null }));
        assert.equal(await api.call('/x', undefined, 'https://i.example'), null);
    });

    const failsWith = async (answer, message, fromIndexer) => {
        fakeIndexer(answer);
        await assert.rejects(api.call('/x', undefined, 'https://i.example'), (e) =>
            e instanceof api.ApiError && e.message === message && e.fromIndexer === fromIndexer);
        mock.restoreAll();
    };

    it("passes the indexer's own error on, and knows its not-found", async () => {
        fakeIndexer(() => reply(404, { error: { error_message: 'Domain not found' } }));
        const e = await api.call('/x', undefined, 'https://i.example').catch((x) => x);
        assert.equal(e.fromIndexer, true);
        assert.equal(e.notFound, true);
        mock.restoreAll();
        await failsWith(() => reply(400, { error: { error_message: 'Wrong value' } }), 'Wrong value', true);
    });

    it('names every other failure', async () => {
        await failsWith(() => reply(429, 'not json'), 'rate_limited', false);
        await failsWith(() => reply(502, '<html>'), 'bad_answer', false);
        await failsWith(() => reply(200, { something: 'else' }), 'bad_answer', false);
        await failsWith(() => reply(200, 'null'), 'bad_answer', false);
        await failsWith(() => {
            throw new TypeError('Failed to fetch');
        }, 'unreachable', false);
        await failsWith(() => {
            throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        }, 'timeout', false);
    });

    it('does not take a not-found from anyone but the indexer', () => {
        assert.equal(new api.ApiError('Domain not found', false).notFound, false);
    });
});

describe('the endpoints', () => {
    beforeEach(() => api.setIndexerUrl('https://i.example'));
    afterEach(() => mock.restoreAll());

    it('reads the activity with only the options that are set', async () => {
        const calls = fakeIndexer(() => reply(200, { response: [] }));
        await api.activity(null, null, {});
        await api.activity(null, null, { count: 25, op: [] });
        await api.activity('owner', 'ab'.repeat(32), { count: 25, op: ['BUY'], cursor: { block: 7, nonce: 9, name: 'a.pivx' } });
        assert.equal(calls[0].url, 'https://i.example/v1.0/activity');
        assert.equal(calls[0].init.method, undefined);
        assert.equal(calls[1].init.body, '{"count":25}');
        assert.equal(calls[2].url, 'https://i.example/v1.0/activity/owner/' + 'ab'.repeat(32));
        assert.deepEqual(JSON.parse(calls[2].init.body),
            { count: 25, op: ['BUY'], from_block_id: 7, from_nonce: 9, from_name: 'a.pivx' });
    });

    it('reads on after the last row of a page', () => {
        assert.equal(api.cursorAfter([]), null);
        assert.deepEqual(api.cursorAfter([{ domain_block_id: 1, nonce: 2, domain_name: 'a.pivx' },
            { domain_block_id: 3, nonce: 4, domain_name: 'b.pivx' }]), { block: 3, nonce: 4, name: 'b.pivx' });
    });

    it('resolves with the proof and its checkpoint', async () => {
        const calls = fakeIndexer(() => reply(200, { response: {} }));
        await api.resolveName('a.pivx');
        assert.equal(calls[0].url, 'https://i.example/v1.0/resolve/a.pivx');
        assert.deepEqual(JSON.parse(calls[0].init.body), { extended: true, with_checkpoint: true });
    });

    it('reads an empty list of names as no names, and passes other errors on', async () => {
        fakeIndexer(() => reply(404, { error: { error_message: 'Domain not found' } }));
        assert.deepEqual(await api.names('owner', 'ab'.repeat(32)), []);
        mock.restoreAll();
        fakeIndexer(() => reply(400, { error: { error_message: 'Wrong value' } }));
        await assert.rejects(api.names('reverse', 'ps1x'), /Wrong value/);
    });

    it('pages the names with `after`', async () => {
        const calls = fakeIndexer(() => reply(200, { response: [] }));
        await api.names('reverse', 'ps1x', { count: 50, after: 'b.pivx' });
        assert.equal(calls[0].url, 'https://i.example/v1.0/resolve/reverse/ps1x');
        assert.deepEqual(JSON.parse(calls[0].init.body), { count: 50, after: 'b.pivx' });
    });
});
