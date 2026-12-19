# PIVX Name Explorer

[![Verify live site](https://github.com/PIVX-Name/pivx-name-explorer/actions/workflows/verify-live.yml/badge.svg)](https://github.com/PIVX-Name/pivx-name-explorer/actions/workflows/verify-live.yml)

The explorer of the [PIVX Name](https://pivx.name) registry, as a block explorer is for a chain:
every name, the owner key that holds it, the shielded address it points at, and every change of
it, block by block. An owner key holds names the way a wallet holds coins, so it has a page of its
own, and so has every address names point at.

- Live: https://explorer.pivx.name
- The registry and its API: [pivx-name-indexer](https://github.com/PIVX-Name/pivx-name-indexer)
- Documentation: https://docs.pivx.name

## What it shows

| Page | Address | What |
|:---|:---|:---|
| Home | `/` | Search, the registry in numbers, and the latest changes of names, filtered by operation, live |
| Name | `/name/satoshi.pivx` | The name now (owner, destination, price when for sale), its proof checked on-chain, and its history |
| Owner key | `/owner/<64 hex digits>` | The names it holds now, and every change of them |
| Address | `/address/ps1…` | The names that point at it now, and every change of them |
| Block | `/block/<height or hash>` | The changes of names in that block |
| Transaction | `/tx/<txid>` | The change it made: before and after |
| Search | `/search/<text>` | Everything a text can be: a name (and names starting with it), a block, a transaction, an owner key, an address |
| Status | `/status` | The indexer it reads (and a choice of another), its sync and checkpoints, and the root anchored on-chain now |

Long values (hashes, keys, addresses) are shown as `begin…end`, with the whole value in the
tooltip and a button that copies it. The operations are those of the protocol: REG (registered),
UPD (destination changed), CHG (owner changed), LST (listed for sale), ULT (removed from sale) and BUY.

## How it works

The explorer is a static site with no backend: plain HTML, CSS and JavaScript modules, run in the
visitor's browser. It reads one PIVX Name indexer, over the indexer's public API only (v1.6.0 or
newer, for `/v1.0/activity` and `/v1.0/search`), and holds no keys and no database. Anyone can run
an indexer, and the status page lets a visitor read another one.

It does not take the indexer's word for a name. On a name's page it checks the indexer's answer in
the browser:

1. the name's Merkle proof must fold to the root the indexer gave (the leaf and node hashing of
   `pins_core`, the library of the registry's proof circuit), and
2. that root must be the one the anchor contract on BNB Smart Chain holds now (`currentRoot`,
   with `verifyRootValidity` for the PIVX block of its checkpoint), read from eight public
   endpoints, three of which must give the same answer, at a block at least three of them have
   reached.

Only then does the page say **Verified on-chain**: the name as of the last checkpoint. The
contract also stands by its earlier roots, and a proof for one of them shows the name as it was
then: the page says **Verified at an earlier checkpoint**, a warning, as the name may have changed
since (an indexer that has not caught up yet, or one that holds a newer state back). A proof that
does not fold, or a root the contract does not accept, is shown as such. The rules are in
[js/verify.js](js/verify.js); the proof's are those MyPIVXWallet applies (`scripts/utils.pins.js`).

The browser talks to the indexer (`https://indexer.pivx.name` by default) and the eight BNB Smart
Chain endpoints in [js/config.js](js/config.js), and to nothing else: the fonts are served with
the site, and there are no cookies, analytics or third-party scripts. It keeps three choices in
`localStorage`: the language (`explorer.lang`), the indexer picked on the status page
(`explorer.indexer`) and the operations shown on the home page (`explorer.ops`).

## Check that the site runs this code

Each release is tagged with its version (`v1.0.0`, …), and the site serves the files of that tag
byte for byte. The version the site runs is in https://explorer.pivx.name/version.json.

```bash
git clone https://github.com/PIVX-Name/pivx-name-explorer.git
cd pivx-name-explorer
git checkout vX.Y.Z              # the version from version.json
python3 tools/verify.py
```

`tools/verify.py` downloads every file of the site and compares SHA-256 hashes with the checkout.
It needs only Python 3.8+.
The [Verify live site](https://github.com/PIVX-Name/pivx-name-explorer/actions/workflows/verify-live.yml) workflow
runs the same check every day, and fails when the site does not run the newest release.

## Run your own copy

```bash
python3 tools/serve.py           # then open http://localhost:8090/
```

A copy on `localhost` reads the first indexer in `js/config.js` (the production one), so it shows
the same registry. Opening `index.html` straight from disk doesn't work: browsers block module
scripts and `fetch` on `file://` pages, and the explorer's page addresses need a server that
answers them with `index.html`.

## Configuration

Everything a deployment may change is in [js/config.js](js/config.js): the indexers offered, the
anchor contract and its endpoints, the coin (ticker, address prefix, the block explorer linked
to), the links of the footer and the zones. The Content-Security-Policy is in `index.html`; it
allows any `https:` address to be read, as a visitor may pick any indexer.

The explorer served from `explorer.<domain>` reads `https://indexer.<domain>` by itself, so a
copy at `explorer.example.org` reads `indexer.example.org` with no change.

## Deploying

The site is the repository's files as they are, served by any web server that:

- answers every address that is not a file with `index.html` (the explorer routes them itself),
  and a missing file under `/js/`, `/css/`, `/lang/` and `/images/` with a 404;
- has the browser check `index.html`, `js/`, `css/` and `lang/` on every load (`Cache-Control:
  no-cache`): they carry no `?v=`, so this is what makes a new release show at once and whole;
- answers 404 for the repository's files that are not part of the site (`js/dev-mock.js`,
  `scripts/`, `tools/`, `node_modules/` and the rest `tools/verify.py` leaves out).

[resources/nginx/explorer.conf](resources/nginx/explorer.conf) does all of it for nginx, with the
security headers, and answers Let's Encrypt's HTTP-01 challenges on plain http (from a webroot of
their own, so that renewing the certificate keeps working). The indexer must answer cross-origin
requests (`Access-Control-Allow-Origin`), as the indexer's own nginx configuration does.

## Layout

| Path | What |
|:---|:---|
| `index.html` | The page: header, footer, and the place the views draw into; the home page's meta and social tags, and the JSON-LD |
| `js/app.js` | Routing, shared handlers (copy, links, language) |
| `js/views.js`, `js/ui.js` | The pages, and the pieces they are built of |
| `js/seo.js` | Each page's title, description, canonical address and robots, in the visitor's language |
| `js/api.js` | The indexer's API |
| `js/verify.js` | The proof and the on-chain check |
| `js/i18n.js`, `lang/` | Translations, 15 languages (Arabic and Persian right to left) |
| `js/config.js` | What a deployment may change |
| `js/util.js`, `js/version.js` | Small helpers; the version |
| `js/dev-mock.js` | Test data for development, loaded only with `?mock=1` on a local copy; the site does not serve it |
| `js/vendor/` | Third-party code, see `THIRD_PARTY_NOTICES.md` |
| `css/style.css` | The explorer's own styles |
| `css/tailwind.css` | Built from `css/tailwind.input.css` (see Development) |
| `images/`, `favicon.ico` | The icons and the social card (`og-image.png`); the SVGs among them are sources |
| `robots.txt`, `sitemap.xml`, `llms.txt`, `site.webmanifest` | For crawlers, language models and an installed web app |
| `tools/` | `verify.py` and `serve.py` |
| `scripts/` | Tests and the version script |
| `resources/nginx/` | The web server configuration |
| `resources/images/` | The sources of the social card and of the icons that are not in `images/`, and `build.sh`, which renders every PNG and `favicon.ico` |

## Development

There is no build step except Tailwind CSS:

```bash
npm ci
npm run build:css                # or watch:css; rebuild when classes change
```

- **Test data without an indexer:** run `tools/serve.py` and open http://localhost:8090/?mock=1
  (`?mock=0` switches it off). It answers the lists and searches from made-up names, and a name's
  proof from a tree of its own (so the on-chain check says the root is not anchored); everything
  else still goes to the indexer.
- **Tests:** `npm test` (Node.js 22 or newer) runs the tests in `scripts/`: the proof and the
  on-chain check against a real answer of the production indexer and stand-in endpoints, the
  indexer calls, the helpers, the languages (same keys and placeholders as English), the pages'
  meta and what `index.html`, `sitemap.xml` and the manifest point at, and the vendored library.
  Nothing goes to the network.
- **Images:** the PNGs and `favicon.ico` are rendered from their SVG sources by
  `bash resources/images/build.sh` (Chromium or Google Chrome for the social card, whose text is
  set in the site's own Inter; Inkscape and ImageMagick for the icons). Run it after changing a
  source, and commit what it renders.
- **Release:** `npm run set-version X.Y.Z` (version.json, package.json, package-lock.json and
  `js/version.js`; it stops with nothing written if one is not found), rebuild the CSS if classes
  changed, commit, tag `vX.Y.Z`, push, deploy the tagged files, then run `python3 tools/verify.py`.

## Other registries

The explorer is written for PIVX Name, and works for a registry built the same way (the same
indexer API, a proof checked against an anchor contract) with a copy that changes
`js/config.js`, the texts in `lang/` that name the registry and its coin, `index.html`'s title,
description, canonical address, social tags, JSON-LD and indexer `preconnect`, `sitemap.xml`,
`robots.txt`, `llms.txt` and `site.webmanifest`, and the logo and the social card (`images/` and
`resources/images/`, then `resources/images/build.sh`).

## License

GPLv3, see [LICENSE](LICENSE). Third-party code and fonts keep their own licenses, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
