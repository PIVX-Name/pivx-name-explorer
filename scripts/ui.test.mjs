// The pieces of the pages (js/ui.js) built from the indexer's values: whatever an indexer sends, it
// reaches the page as text, never as markup. A visitor may read any indexer, so its answers are
// not trusted to be well-formed. And what an activity row shows of a change.
//
//   node --test scripts/

import { before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LANG_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'lang');
globalThis.document = { documentElement: {} };
const i18n = await import('../js/i18n.js');
const ui = await import('../js/ui.js');

const EVIL = '"><img src=x onerror=alert(1)><a x="';

/** None of EVIL's markup made it through: the value stayed text. */
function assertInert(html) {
    for (const markup of ['<img', 'alert(1)>', '<a x="']) {
        assert.ok(!html.includes(markup), `${markup} in ${html}`);
    }
}

const row = (changes = {}) => ({
    domain_name: 'a.pivx', domain_block_id: 5, domain_block_hash: 'ab'.repeat(32), domain_ts: 1_800_000_000,
    domain_tx: 'cd'.repeat(32), op: 'CHG', owner_pubkey: 'ef'.repeat(32), target_address: 'ps1x', price: 0, nonce: 1,
    prev_owner_pubkey: '12'.repeat(32), prev_target_address: 'ps1x', prev_price: 0, ...changes,
});

// The English texts, for every test of the file.
before(async () => {
    mock.method(globalThis, 'fetch', async (url) => {
        const code = /\/lang\/([a-z]{2})\.json/.exec(url)[1];
        return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(join(LANG_DIR, `${code}.json`), 'utf8')) };
    });
    await i18n.setLanguage('en');
});

describe('values from the indexer stay text', () => {
    it('in a block link', () => {
        const html = ui.blockLink(EVIL);
        assertInert(html);
        assert.match(ui.blockLink(5679998), /^<a href="\/block\/5679998" /);
    });

    it('in a name link', () => {
        assertInert(ui.nameLink(EVIL));
    });

    it('in a chip, its link and its copy button', () => {
        assertInert(ui.chip(EVIL));
        assertInert(ui.chip(EVIL, { href: '/owner/' + EVIL, full: true }));
    });

    it('in an operation badge', () => {
        assertInert(ui.opBadge(EVIL));
    });

    it('in every field of an activity row, as a table and as a card', () => {
        for (const field of ['domain_name', 'domain_block_id', 'domain_block_hash', 'domain_ts', 'domain_tx', 'op', 'owner_pubkey',
            'target_address', 'prev_owner_pubkey', 'prev_target_address', 'price', 'prev_price']) {
            for (const op of ['CHG', 'UPD', 'BUY', 'LST']) {
                const { table, cards } = ui.activityRows([row({ op, [field]: EVIL })]);
                assertInert(table);
                assertInert(cards);
            }
        }
    });

    it('in an external link', () => {
        assert.equal(ui.externalUrl('https://example.org/tx/{id}', EVIL),
            'https://example.org/tx/' + encodeURIComponent(EVIL));
    });
});

describe('activity rows', () => {
    const A = 'ps1' + 'a'.repeat(20);
    const B = 'ps1' + 'b'.repeat(20);
    /** How many links to `path` `html` holds. */
    const links = (html, path) => html.split(`href="${path}"`).length - 1;

    it('show where a BUY took the name: its owner and its destination, as the buyer sets both', () => {
        const { table, cards } = ui.activityRows([row({ op: 'BUY', prev_target_address: A, target_address: B })]);
        for (const html of [table, cards]) {
            assert.equal(links(html, '/address/' + A), 1, 'the destination before');
            assert.equal(links(html, '/address/' + B), 1, 'the destination after');
            assert.equal(links(html, '/owner/' + '12'.repeat(32)), 1, 'the owner before');
            assert.equal(links(html, '/owner/' + 'ef'.repeat(32)), 1, 'the owner after');
        }
    });

    it('show a value that did not change once', () => {
        for (const op of ['REG', 'UPD', 'CHG', 'LST', 'ULT', 'BUY']) {
            const { table, cards } = ui.activityRows([row({ op, prev_owner_pubkey: op === 'REG' ? null : 'ef'.repeat(32),
                prev_target_address: op === 'REG' ? null : A, target_address: A })]);
            for (const html of [table, cards]) {
                assert.equal(links(html, '/address/' + A), 1, op);
                assert.equal(links(html, '/owner/' + 'ef'.repeat(32)), 1, op);
            }
        }
    });
});
