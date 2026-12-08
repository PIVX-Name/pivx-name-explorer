#!/usr/bin/env node
/**
 * Sets the explorer's version everywhere it is written, in one step.
 *
 * The version is in version.json (what tools/verify.py compares a live site against), in
 * package.json and package-lock.json, and in js/version.js (the footer, and the ?v= the language
 * files are fetched with, so a new release does not get last release's texts from a cache). The
 * scripts and styles carry no ?v=: the server has the browser check them on every load (see
 * README.md, "Deploying").
 *
 * Every file is read and its change worked out before any is written: a pin not found stops the
 * run with nothing changed.
 *
 * Usage: npm run set-version 1.0.1
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
    console.error('Usage: npm run set-version <major.minor.patch>   e.g. npm run set-version 1.0.1');
    process.exit(1);
}

const edits = [];
// path -> new content, written only once every file is worked out.
const writes = new Map();

function refuse(message) {
    console.error(`Refusing to continue, nothing written: ${message}`);
    process.exit(1);
}

const versionPath = join(root, 'version.json');
const versionJson = JSON.parse(readFileSync(versionPath, 'utf8'));
const previous = versionJson.version;
versionJson.version = version;
writes.set(versionPath, JSON.stringify(versionJson, null, 2) + '\n');
edits.push(`version.json: ${previous} -> ${version}`);

const pkgPath = join(root, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
pkg.version = version;
writes.set(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
edits.push(`package.json: ${version}`);

// package-lock.json repeats the version: kept equal, so the lock matches package.json.
const lockPath = join(root, 'package-lock.json');
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
lock.version = version;
if (lock.packages && lock.packages['']) {
    lock.packages[''].version = version;
}
writes.set(lockPath, JSON.stringify(lock, null, 2) + '\n');
edits.push(`package-lock.json: ${version}`);

const modulePath = join(root, 'js', 'version.js');
const source = readFileSync(modulePath, 'utf8');
let count = 0;
const updated = source.replace(/(export const APP_VERSION = ')(\d+\.\d+\.\d+)(';)/g, (_, before, _old, after) => {
    count++;
    return before + version + after;
});
if (count !== 1) {
    refuse(`APP_VERSION found ${count} times in js/version.js, where it must be once.`);
}
writes.set(modulePath, updated);
edits.push('js/version.js: APP_VERSION updated');

for (const [path, content] of writes) {
    writeFileSync(path, content);
}

console.log(edits.map((e) => '  ' + e).join('\n'));
console.log('\nNow rebuild the styles if any classes changed:  npm run build:css');
