// How js/api.js talks to the indexer: which indexer, GET or POST, the bodies it sends, and what
// each kind of failure becomes.
//
//   node --test scripts/
//
// The indexer is a stand-in for fetch: nothing here goes to the network.

import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { FETCH_TIMEOUT_MS, INDEXERS } from '../js/config.js';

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
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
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

    it('keeps a price past 2^53 exact, as a string', async () => {
        // As PHP's json_encode() writes them: numbers. 2^53 + 1 and 2^64 - 1 are no doubles.
        fakeIndexer(() => reply(200, '{"response":[{"price":18446744073709551615,"prev_price": 9007199254740993 ,' +
            '"nonce":1786604913,"domain_block_id":5679998,"domain_name":"a.pivx"},{"price":0,"prev_price":null}]}'));
        const rows = await api.call('/x', undefined, 'https://i.example');
        assert.deepEqual(rows, [{ price: '18446744073709551615', prev_price: '9007199254740993', nonce: 1786604913,
            domain_block_id: 5679998, domain_name: 'a.pivx' }, { price: 0, prev_price: null }]);
    });

    it('leaves the rest of an answer as JSON.parse() reads it', () => {
        for (const text of ['{"text":"\\"price\\":12345678901234567890"}', '{"price":12345678901234567.5}',
            '{"price":-12345678901234567890}', '{"count":12345678901234567890}']) {
            assert.deepEqual(api.parseAnswer(text), JSON.parse(text), text);
        }
    });

    it('times out an answer whose body stalls', async () => {
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            fakeIndexer((url, init) => ({
                ok: true,
                status: 200,
                text: () => new Promise((resolve, reject) => init.signal.addEventListener('abort', () =>
                    reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
            }));
            const pending = api.call('/x', undefined, 'https://i.example');
            await new Promise((resolve) => setImmediate(resolve));
            mock.timers.tick(FETCH_TIMEOUT_MS);
            await assert.rejects(pending, (e) => e instanceof api.ApiError && e.message === 'timeout');
        } finally {
            mock.timers.reset();
        }
    });
});

describe('rowsSince', () => {
    const r = (block, name = 'a.pivx') => ({ domain_block_id: block, nonce: 1, domain_name: name });
    /** The activity newest first, `size` rows a page, read from a cursor as the indexer does. */
    const pages = (all, size, log = []) => async (cursor) => {
        log.push(cursor);
        const from = cursor === null ? 0 : all.findIndex((x) => api.rowKey(x) === api.rowKey({
            domain_block_id: cursor.block, nonce: cursor.nonce, domain_name: cursor.name })) + 1;
        return all.slice(from, from + size);
    };

    it('gives the rows newer than the list, from the newest page', async () => {
        const list = [r(10), r(9), r(8)];
        const all = [r(12), r(11), ...list];
        assert.deepEqual(await api.rowsSince(list, pages(all, 3), 3, 4), [r(12), r(11)]);
    });

    it('reads on past a page of nothing but new rows, so that none is skipped', async () => {
        const list = [r(10), r(9)];
        const fresh = [r(17), r(16), r(15), r(14), r(13), r(12), r(11)];
        const log = [];
        assert.deepEqual(await api.rowsSince(list, pages([...fresh, ...list], 3, log), 3, 4), fresh);
        assert.equal(log.length, 3);
        assert.deepEqual(log[1], { block: 15, nonce: 1, name: 'a.pivx' });
    });

    it('gives nothing when nothing came, and null when too many came to merge', async () => {
        const list = [r(10), r(9)];
        assert.deepEqual(await api.rowsSince(list, pages(list, 3), 3, 4), []);
        const many = Array.from({ length: 20 }, (_, i) => r(100 - i));
        assert.equal(await api.rowsSince(list, pages([...many, ...list], 3), 3, 4), null);
    });

    it('stops at the end of the activity', async () => {
        assert.deepEqual(await api.rowsSince([r(1)], pages([r(3), r(2)], 3), 3, 4), [r(3), r(2)]);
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
