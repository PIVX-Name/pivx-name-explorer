// The languages: every lang/<code>.json has the keys and {placeholders} of English, the brand stays
// as it is, and js/i18n.js fills the placeholders in safely.
//
//   node --test scripts/

import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LANG_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'lang');
const load = (code) => JSON.parse(readFileSync(join(LANG_DIR, `${code}.json`), 'utf8'));

// js/i18n.js sets <html lang>, and reads the browser's languages for the first pick.
globalThis.document = { documentElement: {} };
const i18n = await import('../js/i18n.js');

/** key -> text, for every text of a language. */
function flat(table, prefix = '') {
    const out = {};
    for (const [key, value] of Object.entries(table)) {
        if (value !== null && typeof value === 'object') {
            Object.assign(out, flat(value, prefix + key + '.'));
        } else {
            out[prefix + key] = value;
        }
    }
    return out;
}

const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort();
const english = flat(load('en'));
const codes = i18n.LANGUAGES.map(([code]) => code);

describe('the language files', () => {
    it('are exactly the languages offered', () => {
        const files = readdirSync(LANG_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
        assert.deepEqual(files, [...codes].sort());
        assert.equal(codes[0], 'en');
    });

    for (const code of codes.filter((c) => c !== 'en')) {
        it(`${code}: the keys and placeholders of English, nothing empty, the brand kept`, () => {
            const texts = flat(load(code));
            assert.deepEqual(Object.keys(texts).sort(), Object.keys(english).sort());
            for (const [key, text] of Object.entries(texts)) {
                assert.equal(typeof text, 'string', key);
                assert.notEqual(text.trim(), '', key);
                assert.deepEqual(placeholders(text), placeholders(english[key]), key);
                if (i18n.RTL_LANGUAGES.includes(code)) {
                    // A zone's dot after a space reads on the wrong side of it there: U+200E holds it.
                    assert.ok(!/(^|\s)\.[a-z]/.test(text), `${key}: a zone without U+200E before its dot`);
                }
                if (english[key].includes('PIVX Name')) {
                    assert.ok(text.includes('PIVX Name'), `${key} lost "PIVX Name"`);
                }
                assert.ok(!text.includes('PIVX Names'), `${key} says "PIVX Names"`);
            }
        });
    }
});

describe('t and tHtml', () => {
    afterEach(() => mock.restoreAll());

    async function use(code) {
        mock.method(globalThis, 'fetch', async (url) => {
            const wanted = /^\/lang\/([a-z]{2})\.json\?v=\d+\.\d+\.\d+$/.exec(url);
            assert.ok(wanted, url);
            return { ok: true, status: 200, json: async () => load(wanted[1]) };
        });
        await i18n.setLanguage(code);
    }

    it('fills placeholders in, a `$&` in a value as it stands', async () => {
        await use('en');
        assert.equal(i18n.t('search.nothing', { text: 'a$&b' }), 'Nothing found for “a$&b”.');
        assert.equal(document.documentElement.lang, 'en');
    });

    it('answers in the language set', async () => {
        await use('de');
        assert.equal(i18n.currentLanguage(), 'de');
        assert.equal(i18n.t('common.copy'), 'Kopieren');
        assert.equal(i18n.t('tx.summary.BUY', { name: 'a.pivx' }), 'a.pivx wurde seinem Besitzer abgekauft.');
    });

    it('takes English for a language it does not have', async () => {
        await use('xx');
        assert.equal(i18n.currentLanguage(), 'en');
    });

    it('answers the key itself for a key no language has', async () => {
        await use('en');
        mock.method(console, 'warn', () => {});
        assert.equal(i18n.t('no.such.key'), 'no.such.key');
    });

    it('escapes the text and the values for innerHTML, unless a value is given as {html}', async () => {
        await use('en');
        assert.equal(i18n.tHtml('search.nothing', { text: '<img src=x onerror=alert(1)>' }),
            'Nothing found for “&lt;img src=x onerror=alert(1)&gt;”.');
        assert.equal(i18n.tHtml('name.free', { name: { html: '<b>a.pivx</b>' } }),
            '<b>a.pivx</b> is not registered. It can be yours.');
    });

    it('turns the page round for Arabic and Persian, and isolates each value in them', async () => {
        assert.deepEqual(i18n.RTL_LANGUAGES, ['ar', 'fa']);
        for (const code of i18n.RTL_LANGUAGES) {
            await use(code);
            assert.equal(document.documentElement.dir, 'rtl');
            assert.equal(document.documentElement.lang, code);
            assert.equal(i18n.isRtl(), true);
            // Left alone, "12345.pivx" would read "pivx.12345" in a right-to-left sentence.
            assert.ok(i18n.t('tx.summary.REG', { name: '12345.pivx' }).includes('\u206812345.pivx\u2069'), code);
            assert.ok(i18n.tHtml('search.nothing', { text: '<b>' }).includes('«\u2068&lt;b&gt;\u2069»'), code);
            assert.ok(i18n.tHtml('name.free', { name: { html: '<b>a.pivx</b>' } }).startsWith('\u2068<b>a.pivx</b>\u2069'), code);
            assert.equal(i18n.quoted('a'), '«a»');
        }
        await use('de');
        assert.equal(document.documentElement.dir, 'ltr');
        assert.equal(i18n.isRtl(), false);
        assert.equal(i18n.t('tx.summary.BUY', { name: 'a.pivx' }), 'a.pivx wurde seinem Besitzer abgekauft.');
        assert.equal(i18n.quoted('a'), '“a”');
    });
});
