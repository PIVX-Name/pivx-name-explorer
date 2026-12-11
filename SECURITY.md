# Security

## Reporting a problem

Please report security problems privately to **info@pivx.name** rather than in a public issue.
Include what you found and how to reproduce it.

## What this repository covers

The PIVX Name Explorer at https://explorer.pivx.name: a static site that reads a PIVX Name indexer
and checks names against the anchor contract in the visitor's browser. The indexer, the registrar
and the website at https://pivx.name are separate projects with their own code.

Of particular interest:

- a page that says **Verified on-chain** for a name whose proof does not fold to the root the
  anchor contract holds now (see `js/verify.js`);
- anything an indexer's answer can make the page run, or show as something it is not (every value
  is escaped before it reaches the page, and the Content-Security-Policy allows no inline script).

## Checking the site yourself

- `tools/verify.py` compares the live site with a release tag, file by file (see README.md);
- `tools/serve.py` runs your own copy;
- the status page shows which indexer is read and the root anchored on-chain now, and lets you
  read another indexer.
