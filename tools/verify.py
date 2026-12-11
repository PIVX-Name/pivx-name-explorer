#!/usr/bin/env python3
"""Check that the live explorer serves exactly the files of this checkout.

    python3 tools/verify.py [site]

The site defaults to the address in index.html's <link rel="canonical">. Run it from a
checkout of the release tag the site runs (the site's /version.json names it); it tells you
when the two differ.

For every file of the site in this checkout, it downloads the same file from the site and
compares the SHA-256 hashes: the language files also at the address the explorer fetches them
from (?v=<version>), and index.html also at a few of the explorer's page addresses (/status,
/name/..., which the server answers with index.html). Every file of the checkout that is not part
of the site (and git's own) must answer 404. It sends only GET requests, only to that one site, and
uploads nothing. Needs Python 3.8 or newer and nothing else.

Exit code 0 when every file matches, 1 otherwise.
"""
import concurrent.futures
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# In the repository but not part of the site, so never fetched: the site answers 404 for them
# (resources/nginx/explorer.conf). js/dev-mock.js is the test stand-in for the indexer (js/app.js
# loads it only on a local copy opened with ?mock=1), js/package.json tells node the scripts are ES
# modules (for the tests), and css/tailwind.input.css is the build input of css/tailwind.css.
NOT_SERVED_FILES = {
    '.gitignore', 'README.md', 'LICENSE', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md',
    'package.json', 'package-lock.json', 'tailwind.config.js',
    'js/dev-mock.js', 'js/package.json', 'css/tailwind.input.css',
}
NOT_SERVED_DIRS = ('.github/', 'tools/', 'scripts/', 'node_modules/', 'resources/')

# Not in the checkout's file list, but there on a server whose root is a git checkout, or where
# `npm ci` was run: they must answer 404 as well.
NOT_SERVED_EXTRA = ('.git/HEAD', '.git/config', 'node_modules/.package-lock.json')

# Page addresses the server answers with index.html (the explorer routes them in the page).
PAGE_ROUTES = ('', 'status', 'name/satoshi.pivx', 'block/1', 'no/such/page')

# A browser's User-Agent: the point is to receive what a browser receives.
HEADERS = {
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) '
                  'Chrome/130.0 Safari/537.36',
    'Accept-Encoding': 'identity',
    'Cache-Control': 'no-cache',
}


def not_served(rel):
    return (rel in NOT_SERVED_FILES or rel.startswith(NOT_SERVED_DIRS)
            or os.path.basename(rel).startswith('.'))


def checkout_files():
    # In a git checkout: the files git knows of or would add, so nothing .gitignore excludes.
    # Elsewhere (an unpacked archive, say): every file that isn't hidden.
    try:
        out = subprocess.run(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
                             cwd=ROOT, capture_output=True, check=True)
        files = [f for f in out.stdout.decode().split('\0') if f]
    except (OSError, subprocess.CalledProcessError):
        files = []
        for dp, dn, fn in os.walk(ROOT):
            dn[:] = [d for d in dn if not d.startswith('.') and d != 'node_modules']
            files += [os.path.relpath(os.path.join(dp, f), ROOT).replace(os.sep, '/') for f in fn]
    return sorted(files)


def site_files():
    return [f for f in checkout_files() if not not_served(f)]


def hidden_files():
    """The files the site must answer 404 for: the checkout's that are not part of it, and more."""
    return sorted(set(f for f in checkout_files() if not_served(f)) | set(NOT_SERVED_EXTRA))


def sha256_file(rel):
    with open(os.path.join(ROOT, rel), 'rb') as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def fetch(url):
    """(status, body); status is an HTTP code, or an error name when there was no answer."""
    last = None
    for _ in range(2):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=30) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, b''
        except Exception as e:      # network trouble: one retry
            last = type(e).__name__
    return last, b''


def main():
    if len(sys.argv) > 1:
        site = sys.argv[1]
    else:
        index = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
        site = re.search(r'<link rel="canonical" href="([^"]+)"', index).group(1)
    site = site.rstrip('/')

    local_version = json.load(open(os.path.join(ROOT, 'version.json')))['version']
    status, body = fetch(site + '/version.json')
    if status != 200:
        print(f'Could not read {site}/version.json ({status}).')
        return 1
    live_version = json.loads(body)['version']
    print(f'Site:     {site}  (version {live_version})')
    print(f'Checkout: {ROOT}  (version {local_version})')
    if live_version != local_version:
        print(f'\nThe site runs {live_version}, but this checkout is {local_version}. '
              f'Run "git checkout v{live_version}" and check again.')
        return 1

    checks = []   # (address on the site, file in this checkout)
    for rel in site_files():
        checks.append(('/' + rel, rel))
        if rel.startswith('lang/'):
            checks.append((f'/{rel}?v={live_version}', rel))
    checks += [('/' + route, 'index.html') for route in PAGE_ROUTES]

    expected = {rel: sha256_file(rel) for _, rel in checks}
    hidden = hidden_files()
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        answers = list(pool.map(lambda c: fetch(site + c[0]), checks))
        hidden_answers = list(pool.map(lambda rel: fetch(site + '/' + rel), hidden))

    problems = []
    for (address, rel), (status, body) in zip(checks, answers):
        if status != 200:
            problems.append(f'  NOT SERVED  {address}  ({status})')
        elif hashlib.sha256(body).hexdigest() != expected[rel]:
            problems.append(f'  DIFFERENT   {address}  (not the same as {rel})')

    # Not part of the site (the test stand-in js/dev-mock.js among them, which is for a local copy
    # only): the server answers 404 for them (resources/nginx/explorer.conf). An answer that is no
    # answer at all is reported too, as it says nothing either way.
    for rel, (status, _) in zip(hidden, hidden_answers):
        if status == 200:
            problems.append(f'  SERVED      /{rel}  (the server should answer 404 for it)')
        elif status != 404:
            problems.append(f'  NOT 404     /{rel}  ({status})')

    files = len(set(rel for _, rel in checks))
    print(f'\nChecked {len(checks)} addresses for {files} files, and {len(hidden)} that must not be served.')
    if problems:
        print(f'{len(problems)} problem(s):')
        print('\n'.join(problems))
        return 1
    print('All files match.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
