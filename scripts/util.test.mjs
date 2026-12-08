// The helpers of js/util.js: escaping, the "begin…end" form, amounts, numbers and times.
//
//   node --test scripts/

import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml, formatDate, formatInt, formatPiv, shorten, store, timeAgo } from '../js/util.js';

// The thousands are split by a narrow no-break space (a number never breaks across lines); plain
// spaces here keep the expectations readable.
const plain = (s) => s.replace(/\u202f/g, ' ');

describe('escapeHtml', () => {
    it('escapes what HTML and a double-quoted attribute need', () => {
        assert.equal(escapeHtml(`<a href="x" onclick='y'>&</a>`), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    });

    it('turns anything into text', () => {
        assert.equal(escapeHtml(42), '42');
        assert.equal(escapeHtml(null), 'null');
    });
});

describe('shorten', () => {
    const hash = 'a9792ac8b170fbfafcf1a86372fc1d249c9a3dc0b0224cc2b81c2f1998ea78be';

    it('keeps the first and last characters around an ellipsis', () => {
        assert.equal(shorten(hash), 'a9792ac8…98ea78be');
        assert.equal(shorten(hash, 6), 'a9792a…ea78be');
    });

    it('keeps a value whole when shortening would hardly save anything', () => {
        assert.equal(shorten('abcdefghijklmnopqrs', 8), 'abcdefghijklmnopqrs');   // 19 = 8 + 8 + 3
        assert.equal(shorten('abcdefghijklmnopqrst', 8), 'abcdefgh…mnopqrst');
        assert.equal(shorten(''), '');
    });
});

describe('formatPiv', () => {
    it('shows satoshis as PIV, exactly', () => {
        assert.equal(plain(formatPiv(0)), '0');
        assert.equal(plain(formatPiv(1)), '0.00000001');
        assert.equal(plain(formatPiv(100000000)), '1');
        assert.equal(plain(formatPiv(150000000)), '1.5');
        assert.equal(plain(formatPiv(123456789000000)), '1 234 567.89');
    });

    it('takes a decimal string or a BigInt, up to 2^64 - 1 without rounding', () => {
        assert.equal(plain(formatPiv('18446744073709551615')), '184 467 440 737.09551615');
        assert.equal(plain(formatPiv(18446744073709551614n)), '184 467 440 737.09551614');
    });

    it('shows a question mark for anything that is not an amount', () => {
        for (const bad of [-1, 1.5, '1.5', '', '-1', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
            assert.equal(formatPiv(bad), '?', String(bad));
        }
    });
});

describe('formatInt', () => {
    it('splits the thousands with a space that does not break', () => {
        assert.equal(formatInt(5679998), '5\u202f679\u202f998');
        assert.equal(plain(formatInt(5679998)), '5 679 998');
        assert.equal(plain(formatInt(999)), '999');
        assert.equal(plain(formatInt(0)), '0');
    });
});

describe('formatDate', () => {
    it('shows a Unix time in the language asked for', () => {
        assert.match(formatDate(1_800_000_000, 'en'), /2027/);
    });

    it('shows a question mark for no time, without throwing', () => {
        for (const bad of ['x', undefined, NaN, {}]) {
            assert.equal(formatDate(bad, 'en'), '?', String(bad));
        }
    });
});

describe('timeAgo', () => {
    const NOW = 1_800_000_000;
    beforeEach(() => mock.timers.enable({ apis: ['Date'], now: NOW * 1000 }));
    afterEach(() => mock.timers.reset());

    const at = (secondsAgo, lang = 'en', short = false) => timeAgo(NOW - secondsAgo, lang, short);

    it('says how long ago in the largest whole unit', () => {
        assert.equal(at(5), 'now');
        assert.equal(at(7 * 60), '7 minutes ago');
        assert.equal(at(3 * 3600), '3 hours ago');
        assert.equal(at(86400), 'yesterday');
        assert.equal(at(3 * 7 * 86400), '3 weeks ago');
        assert.equal(at(400 * 86400), 'last year');
    });

    it('has a short form, and speaks the language asked for', () => {
        assert.equal(at(7 * 60, 'en', true), '7 min. ago');
        assert.equal(at(7 * 60, 'de'), 'vor 7 Minuten');
    });

    it('shows a question mark for no time', () => {
        assert.equal(timeAgo('x', 'en'), '?');
        assert.equal(timeAgo(undefined, 'en'), '?');
    });

    it('falls back to English for a language Intl does not know', () => {
        assert.equal(at(7 * 60, 'not a language'), '7 minutes ago');
    });
});

describe('store', () => {
    it('keeps values for the visit when there is no localStorage', () => {
        assert.equal(typeof globalThis.window, 'undefined');
        assert.equal(store.get('explorer.test'), null);
        store.set('explorer.test', 'x');
        assert.equal(store.get('explorer.test'), 'x');
        store.set('explorer.test', null);
        assert.equal(store.get('explorer.test'), null);
    });
});
