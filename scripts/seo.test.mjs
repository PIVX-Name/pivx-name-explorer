// What search engines and link previews read: js/seo.js sets each page's title, description,
// canonical address and robots; index.html carries the home page's (the same text the home page
// sets), the JSON-LD block, and the icons; sitemap.xml, robots.txt and the web app manifest point at
// what exists.
//
//   node --test scripts/

import { before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const INDEX = read('index.html');
const ORIGIN = 'https://explorer.pivx.name';

/** The <head> of index.html as js/seo.js sees it: its meta and canonical elements, by selector. */
function fakeHead() {
    const elements = new Map();
    for (const [, tag, attrs] of INDEX.matchAll(/<(meta|link)\s([^>]*)>/g)) {
        const attr = (name) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];
        const selector = tag === 'meta'
            ? (attr('name') !== undefined ? `meta[name="${attr('name')}"]` : `meta[property="${attr('property')}"]`)
            : `link[rel="${attr('rel')}"]`;
        const valueAttr = tag === 'meta' ? 'content' : 'href';
        const values = { [valueAttr]: attr(valueAttr) };
        elements.set(selector, { values, setAttribute: (name, value) => { values[name] = value; } });
    }
    return { querySelector: (selector) => elements.get(selector) ?? null, elements };
}

const content = (head, selector) => {
    const el = head.elements.get(selector);
    assert.ok(el, `index.html has no ${selector}`);
    return el.values.content ?? el.values.href;
};

globalThis.window = { location: { hostname: 'explorer.pivx.name', origin: ORIGIN, pathname: '/' } };
globalThis.document = { documentElement: {}, title: '', head: fakeHead() };
const i18n = await import('../js/i18n.js');
const seo = await import('../js/seo.js');

before(async () => {
    mock.method(globalThis, 'fetch', async (url) => {
        const code = /\/lang\/([a-z]{2})\.json/.exec(url)[1];
        return { ok: true, status: 200, json: async () => JSON.parse(read(`lang/${code}.json`)) };
    });
    await i18n.setLanguage('en');
});

/** The (width, height) of a PNG, from its IHDR chunk. */
function pngSize(file) {
    const bytes = readFileSync(join(ROOT, file));
    assert.equal(bytes.toString('latin1', 1, 4), 'PNG', `${file} is not a PNG`);
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

describe('setPageMeta and setIndexed', () => {
    it('give a page its title, description, canonical address and social tags', () => {
        document.head = fakeHead();
        seo.setPageMeta({ subject: 'a.pivx', description: 'About a.pivx', path: '/name/a.pivx' });
        const head = document.head;
        assert.equal(document.title, 'a.pivx · PIVX Name Explorer');
        assert.equal(content(head, 'meta[name="description"]'), 'About a.pivx');
        assert.equal(content(head, 'link[rel="canonical"]'), `${ORIGIN}/name/a.pivx`);
        assert.equal(content(head, 'meta[property="og:url"]'), `${ORIGIN}/name/a.pivx`);
        assert.equal(content(head, 'meta[property="og:title"]'), 'a.pivx · PIVX Name Explorer');
        assert.equal(content(head, 'meta[property="og:description"]'), 'About a.pivx');
        assert.equal(content(head, 'meta[name="twitter:title"]'), 'a.pivx · PIVX Name Explorer');
        assert.equal(content(head, 'meta[name="twitter:description"]'), 'About a.pivx');
        assert.match(content(head, 'meta[name="robots"]'), /^index, follow/);
    });

    it('keep a page out of search results when asked, the next page in again, and let a page change it', () => {
        document.head = fakeHead();
        seo.setPageMeta({ subject: 'Search', description: 'x', path: '/search/a', index: false });
        assert.equal(content(document.head, 'meta[name="robots"]'), 'noindex, follow');
        seo.setPageMeta({ description: 'y', path: '/' });
        assert.match(content(document.head, 'meta[name="robots"]'), /^index, follow/);
        seo.setIndexed(false);
        assert.equal(content(document.head, 'meta[name="robots"]'), 'noindex, follow');
        seo.setIndexed(true);
        assert.match(content(document.head, 'meta[name="robots"]'), /^index, follow/);
    });

    it('set on the home page, in English, what index.html already says', () => {
        const before = fakeHead();
        document.head = fakeHead();
        seo.setPageMeta({ description: i18n.t('seo.home'), path: '/' });
        for (const [selector, el] of document.head.elements) {
            assert.deepEqual(el.values, before.elements.get(selector).values, selector);
        }
        assert.equal(document.title, /<title[^>]*>([^<]*)<\/title>/.exec(INDEX)[1]);
    });

    it('cut a long value for a description, and leave a short one as it is', () => {
        assert.equal(seo.shortValue('ab'.repeat(32), 16), 'abababababababab…');
        assert.equal(seo.shortValue('12345', 16), '12345');
        assert.equal(seo.shortValue('a'.repeat(17), 16), 'a'.repeat(17));
    });
});

describe('index.html', () => {
    it('holds JSON-LD that parses, with the home page description', () => {
        const blocks = [...INDEX.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
        assert.equal(blocks.length, 1);
        const graph = JSON.parse(blocks[0][1])['@graph'];
        const site = graph.find((node) => node['@type'] === 'WebSite');
        assert.equal(site.url, `${ORIGIN}/`);
        assert.equal(site.description, i18n.t('seo.home'));
        assert.deepEqual([...site.inLanguage].sort(), i18n.LANGUAGES.map(([code]) => code).sort());
        assert.ok(graph.some((node) => node['@type'] === 'Organization' && node['@id'] === site.publisher['@id']));
    });

    it('points at a 1200x630 social card, and at icons that exist in their sizes', () => {
        const head = fakeHead();
        const card = content(head, 'meta[property="og:image"]');
        assert.equal(content(head, 'meta[name="twitter:image"]'), card);
        assert.ok(card.startsWith(`${ORIGIN}/`));
        assert.deepEqual(pngSize(card.slice(ORIGIN.length + 1)), [1200, 630]);
        for (const [, attrs] of INDEX.matchAll(/<link\s([^>]*rel="(?:icon|apple-touch-icon)"[^>]*)>/g)) {
            const href = /href="\/([^"]+)"/.exec(attrs)[1];
            assert.ok(existsSync(join(ROOT, href)), href);
            const sizes = /sizes="(\d+)x(\d+)"/.exec(attrs);
            if (sizes && href.endsWith('.png')) {
                assert.deepEqual(pngSize(href), [Number(sizes[1]), Number(sizes[2])], href);
            }
        }
    });
});

describe('sitemap.xml, robots.txt and site.webmanifest', () => {
    it('list pages of this site only, and robots.txt names the sitemap', () => {
        const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
        assert.deepEqual(locs, [`${ORIGIN}/`, `${ORIGIN}/status`]);
        assert.match(read('robots.txt'), new RegExp(`^Sitemap: ${ORIGIN}/sitemap\\.xml$`, 'm'));
    });

    it('point at icons that exist, in the sizes given, a maskable one among them', () => {
        const manifest = JSON.parse(read('site.webmanifest'));
        assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));
        for (const icon of manifest.icons) {
            const [w, h] = icon.sizes.split('x').map(Number);
            assert.deepEqual(pngSize(icon.src.slice(1)), [w, h], icon.src);
        }
    });
});
