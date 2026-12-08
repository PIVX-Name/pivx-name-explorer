// A stand-in for the indexer's /v1.0/activity, /v1.0/search and /v1.0/resolve, for working on the
// pages before an indexer serves them. Loaded only on a local copy opened with ?mock=1 (see
// js/app.js); never served by the site. Every other request goes to the real indexer.
//
// The registry here is made up, the same on every load: names changing hands block after block.
// A resolve answers with a real proof of a tree holding that one name (its root is the leaf), so
// the proof folds, and the anchor contract, asked for real, does not know the root.

import { bech32 } from './vendor/bech32.js';

const realFetch = window.fetch.bind(window);

// A small deterministic generator (mulberry32), so the made-up registry is the same each time.
let seed = 0x5eed1234;
function random() {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(random() * list.length)];
const hex = (bytes) => Array.from({ length: bytes }, () => Math.floor(random() * 256).toString(16).padStart(2, '0')).join('');
const address = () => bech32.encode('ps', bech32.toWords(Array.from({ length: 43 }, () => Math.floor(random() * 256))), 90);

const LABELS = ['alice', 'bob', 'carol', 'satoshi', 'pivx-labs', 'moon', 'privacy', 'shield', 'zk', 'node', 'staking', 'coffee',
    'artist', 'wallet', 'cold', 'dev', 'hodl', 'market', 'vault', 'gm'];
const ZONES = ['pivx', 'pivx', 'pivx', 'safe', 'secure', 'private'];
const keys = Array.from({ length: 9 }, () => hex(32));
const addresses = Array.from({ length: 9 }, address);

// The newest mock block a few minutes old, one block a minute before it, so the times read as
// on a live chain.
const MOCK_TIP = 5680000;
const MOCK_NOW = Math.floor(Date.now() / 1000) - 300;
const rows = [];
const state = new Map();
const blockHashes = new Map();
let block = 5679400;
let nonce = 1700000;
for (let i = 0; i < 140; i++) {
    block += Math.floor(random() * 9);
    nonce += 1 + Math.floor(random() * 50);
    if (!blockHashes.has(block)) {
        // The oldest blocks' hashes not filled in yet, as on an indexer updated from before 1.6.0.
        blockHashes.set(block, block < 5679480 ? null : hex(32));
    }
    let name = pick(LABELS) + '.' + pick(ZONES);
    const now = state.get(name);
    let op;
    if (!now) {
        op = 'REG';
    } else if (now.price > 0) {
        op = pick(['ULT', 'BUY', 'BUY', 'UPD']);
    } else {
        op = pick(['UPD', 'CHG', 'LST', 'LST']);
    }
    const prev = now ?? null;
    const next = { owner: prev?.owner ?? pick(keys), address: prev?.address ?? pick(addresses), price: prev?.price ?? 0 };
    if (op === 'UPD') {
        next.address = pick(addresses.filter((a) => a !== prev.address));
    } else if (op === 'CHG') {
        next.owner = pick(keys.filter((k) => k !== prev.owner));
    } else if (op === 'LST') {
        next.price = (1 + Math.floor(random() * 500)) * 100000000;
    } else if (op === 'ULT') {
        next.price = 0;
    } else if (op === 'BUY') {
        next.owner = pick(keys.filter((k) => k !== prev.owner));
        next.price = 0;
    }
    state.set(name, { ...next, created: prev?.created ?? block, updated: block, nonce, tx: hex(32) });
    rows.push({
        domain_name: name, domain_block_id: block, domain_block_hash: blockHashes.get(block), domain_ts: MOCK_NOW - (MOCK_TIP - block) * 60,
        domain_tx: state.get(name).tx, op, owner_pubkey: next.owner, target_address: next.address, price: next.price, nonce,
        prev_owner_pubkey: prev ? prev.owner : null, prev_target_address: prev ? prev.address : null, prev_price: prev ? prev.price : null,
    });
}
const newestFirst = (a, b) => b.domain_block_id - a.domain_block_id || b.nonce - a.nonce ||
    (a.domain_name < b.domain_name ? 1 : a.domain_name > b.domain_name ? -1 : 0);
rows.sort(newestFirst);

function after(row, c) {
    return row.domain_block_id < c.from_block_id || (row.domain_block_id === c.from_block_id &&
        (c.from_nonce === undefined || row.nonce < c.from_nonce || (row.nonce === c.from_nonce && row.domain_name < c.from_name)));
}

function activity(mode, value, body) {
    let list = rows;
    if (mode === 'name') list = list.filter((r) => r.domain_name === value);
    if (mode === 'owner') list = list.filter((r) => r.owner_pubkey === value || r.prev_owner_pubkey === value);
    if (mode === 'address') list = list.filter((r) => r.target_address === value || r.prev_target_address === value);
    if (mode === 'block') list = list.filter((r) => /^\d+$/.test(value) ? r.domain_block_id === Number(value) : r.domain_block_hash === value);
    if (mode === 'tx') list = list.filter((r) => r.domain_tx === value);
    if (body.op) list = list.filter((r) => body.op.includes(r.op));
    if (body.from_block_id) list = list.filter((r) => after(r, body));
    return list.slice(0, Math.min(body.count || 50, 100));
}

function search(text) {
    if (/^\d+$/.test(text)) {
        return [{ type: 'block', value: text, block_id: Number(text), operations: rows.filter((r) => r.domain_block_id === Number(text)).length }];
    }
    if (/^[0-9a-f]{64}$/.test(text)) {
        const out = [];
        const inBlock = rows.filter((r) => r.domain_block_hash === text);
        if (inBlock.length) out.push({ type: 'block', value: text, block_id: inBlock[0].domain_block_id, operations: inBlock.length });
        const tx = rows.find((r) => r.domain_tx === text);
        if (tx) out.push({ type: 'tx', value: text, domain_name: tx.domain_name });
        if (rows.some((r) => r.owner_pubkey === text)) out.push({ type: 'owner', value: text });
        return out;
    }
    if (text.startsWith('ps1')) {
        return [{ type: 'address', value: text, exists: rows.some((r) => r.target_address === text) }];
    }
    const out = [];
    if (/^[a-z0-9-]+\.(pivx|private|secure|safe)$/.test(text)) out.push({ type: 'name', value: text, exists: state.has(text) });
    for (const name of [...state.keys()].sort()) {
        if (name.startsWith(text) && name !== text && out.length < 10) out.push({ type: 'name', value: name, exists: true });
    }
    return out;
}

async function sha256(bytes) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

function u64le(value) {
    let v = BigInt(value);
    const out = new Uint8Array(8);
    for (let i = 0; i < 8; i++) {
        out[i] = Number(v & 0xffn);
        v >>= 8n;
    }
    return out;
}

/** A name's state with the proof of a tree that holds it alone: the root is its leaf. */
async function resolve(name) {
    const s = state.get(name);
    const enc = new TextEncoder();
    const pk = Uint8Array.from(s.owner.match(/../g).map((b) => parseInt(b, 16)));
    const parts = [Uint8Array.of(0), enc.encode(name), pk, enc.encode(s.address), u64le(s.price), u64le(s.nonce)];
    const leaf = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
        leaf.set(p, at);
        at += p.length;
    }
    const root = Array.from(await sha256(leaf), (b) => b.toString(16).padStart(2, '0')).join('');
    return {
        domain_name: name, target_address: s.address, owner_pubkey: s.owner, price: s.price, nonce: s.nonce,
        created_block_id: s.created, domain_tx: s.tx, updated_block_id: s.updated,
        smt_root: root, merkle_proof: [], proof_depth: 0, proof_terminal: 'Occupied',
        checkpoint: { idx: 32, block_id: 5680236, smt_root: root },
    };
}

function list(kind, value, body) {
    const names = [...state.entries()]
        .filter(([, s]) => (kind === 'owner' ? s.owner : s.address) === value)
        .map(([n]) => n).sort().filter((n) => !body.after || n > body.after);
    return names.slice(0, body.count || 500).map((n) => ({ domain_name: n, price: state.get(n).price }));
}

const answer = (response) => new Response(JSON.stringify(response), { headers: { 'Content-Type': 'application/json' } });

window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
    const m = /\/v1\.0\/(activity|search|resolve)(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(url.pathname);
    if (!m) {
        return realFetch(input, init);
    }
    const body = init.body ? JSON.parse(init.body) : {};
    await new Promise((r) => setTimeout(r, 150 + random() * 250));
    if (m[1] === 'activity') {
        return answer({ response: activity(m[2] ?? null, m[3] ?? null, body) });
    }
    if (m[1] === 'search') {
        return answer({ response: search(decodeURIComponent(m[2])) });
    }
    if (m[2] === 'owner' || m[2] === 'reverse') {
        const out = list(m[2], m[3], body);
        return answer(out.length || body.after ? { response: out } : { error: { error_message: 'Domain not found' } });
    }
    if (state.has(m[2])) {
        return answer({ response: await resolve(m[2]) });
    }
    return realFetch(input, init);
};

console.info('dev-mock: /v1.0/activity, /v1.0/search and /v1.0/resolve answered from a made-up registry');
