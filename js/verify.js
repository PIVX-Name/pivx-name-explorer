// Checks what the indexer says about a name against the chain, in the visitor's browser: the
// name's Merkle proof must fold to the root it came with, and that root must be the one the anchor
// contract holds now. The proof's rules are those of MyPIVXWallet (scripts/utils.pins.js) and of
// pins-core, the circuit's library; the hashing must match pins_core::hash_leaf and hash_node byte
// for byte.
//
// Nothing here trusts the indexer: a proof that folds is only worth something because the root it
// folds to is one the contract vouches for, and the contract is read from several public endpoints
// that must agree (ANCHOR.minAgree), pinned to one block. The contract vouches for every root it
// still holds, the earlier ones too, so a name is only "verified" by the one it holds now: a proof
// for an earlier root shows the name as it was then, which an indexer could pass off as now.

import { ANCHOR, COIN, FETCH_TIMEOUT_MS, ZONES } from './config.js';
import { bech32 } from './vendor/bech32.js';

// Domain separation of the compact sparse Merkle tree. In it a leaf can sit at an inner position,
// so these tags are all that tells a leaf from a subtree: both are needed.
const LEAF_TAG = 0x00;
const NODE_TAG = 0x01;
/** A key is 128 bits, so no path is longer. */
const MAX_PROOF_DEPTH = 128;
/** Decoded payload of a Sapling address: an 11-byte diversifier and a 32-byte pk_d. */
const SAPLING_PAYLOAD_LEN = 43;

const HEX64 = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();

async function sha256(bytes) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

function concat(...parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
}

function hexToBytes(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) {
        out[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return out;
}

export function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** u64, little-endian. From a BigInt, so a price near 2^64 keeps every digit. */
function u64le(value) {
    let v = BigInt(value);
    if (v < 0n || v > 0xffffffffffffffffn) {
        throw new Error('value out of u64 range');
    }
    const out = new Uint8Array(8);
    for (let i = 0; i < 8; i++) {
        out[i] = Number(v & 0xffn);
        v >>= 8n;
    }
    return out;
}

/** A u64 as the indexer sends it: a JSON number within the exact range, or a decimal string. */
function isU64(value) {
    if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value >= 0;
    }
    return typeof value === 'string' && /^[0-9]{1,20}$/.test(value) && BigInt(value) <= 0xffffffffffffffffn;
}

/** A name the registry could hold: one label, one dot, a zone. Lowercase. */
export function isName(name) {
    if (typeof name !== 'string' || name.length > 64) {
        return false;
    }
    const parts = name.split('.');
    return parts.length === 2 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(parts[0]) && !parts[0].includes('--') &&
        ZONES.includes(parts[1]);
}

/**
 * A Sapling address as pins_core::is_address_valid takes it: lowercase, the network's prefix and
 * length, and a payload of exactly 43 bytes. The address is a field of the leaf, and its fixed
 * length is part of what keeps the fields' boundaries in place (see verifyProof()).
 */
export function isAddress(address) {
    if (typeof address !== 'string' || address !== address.toLowerCase() ||
        address.length !== COIN.addressPrefix.length + 76) {
        return false;
    }
    try {
        const { prefix, words } = bech32.decode(address);
        return prefix === COIN.addressPrefix && bech32.fromWords(words).length === SAPLING_PAYLOAD_LEN;
    } catch (e) {
        return false;
    }
}

function keyBit(key, i) {
    return (key[i >> 3] >> (7 - (i & 7))) & 1;
}

async function hashLeaf(name, pubkeyHex, address, price, nonce) {
    return sha256(concat(Uint8Array.of(LEAF_TAG), encoder.encode(name), hexToBytes(pubkeyHex),
        encoder.encode(address), u64le(price), u64le(nonce)));
}

async function hashNode(left, right) {
    return sha256(concat(Uint8Array.of(NODE_TAG), left, right));
}

/**
 * Whether a resolve answer's proof folds to `root`: the leaf built from the answer's fields, folded
 * up through its siblings (deepest first) along the name's 128-bit key.
 *
 * Every field of the leaf is checked to an exact shape first. The leaf is a plain concatenation, as
 * pins_core lays it out, so fixed lengths are what keep a byte from moving from one field into the
 * next: the key is 32 bytes, the address one length, price and nonce 8 bytes each, and so the name's
 * length is fixed too. A resolve answers for a name that exists, so its terminal is "Occupied".
 *
 * @param {object} answer the response of /v1.0/resolve/{name}
 * @param {string} name the name asked for, lowercase
 * @param {string} root 64 hex digits
 * @returns {Promise<boolean>}
 */
export async function verifyProof(answer, name, root) {
    if (!answer || !isName(name) || typeof root !== 'string' || !/^[0-9a-f]{64}$/.test(root)) {
        return false;
    }
    const {
        target_address: address, owner_pubkey: pubkey, price, nonce,
        merkle_proof: siblings, proof_depth: depth, proof_terminal: terminal, domain_name: answered,
    } = answer;
    if (answered !== undefined && answered !== name) {
        return false;
    }
    if (typeof pubkey !== 'string' || !/^[0-9a-f]{64}$/.test(pubkey) || !isAddress(address) ||
        !isU64(price) || !isU64(nonce) || terminal !== 'Occupied' || !Array.isArray(siblings) ||
        !Number.isInteger(depth) || depth !== siblings.length || depth > MAX_PROOF_DEPTH ||
        !siblings.every((s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s))) {
        return false;
    }
    const key = (await sha256(encoder.encode(name))).slice(0, 16);
    let h = await hashLeaf(name, pubkey, address, price, nonce);
    for (let i = 0; i < siblings.length; i++) {
        const sibling = hexToBytes(siblings[i]);
        h = keyBit(key, siblings.length - 1 - i) ? await hashNode(sibling, h) : await hashNode(h, sibling);
    }
    return bytesToHex(h) === root;
}

/** A contract read the endpoints could not settle: too few answered (`transient`), or they disagreed. */
export class QuorumError extends Error {
    constructor(message, transient) {
        super(message);
        this.transient = transient;
    }
}

async function rpc(url, method, params) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }),
            signal: controller.signal,
            cache: 'no-store',
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const data = await response.json();
        if (data.error) {
            throw new Error(String(data.error.message));
        }
        if (typeof data.result !== 'string' || data.result === '0x') {
            throw new Error('empty result');
        }
        return data.result;
    } finally {
        clearTimeout(timer);
    }
}

function endpoints() {
    const list = ANCHOR.rpcs.filter((url, i, all) => url && all.indexOf(url) === i);
    if (list.length < ANCHOR.minAgree) {
        throw new QuorumError(`${ANCHOR.minAgree} endpoints must agree, ${list.length} configured`, false);
    }
    return list;
}

/**
 * The block every read of one check is pinned to: the ANCHOR.minAgree-th highest height the
 * endpoints report. At least that many have reached it, a lagging one cannot hold it back, and one
 * reporting a height from the future cannot push it past every honest one. At 'latest' endpoints
 * that lag together would agree on an old root.
 */
export async function pinnedBlock() {
    const list = endpoints();
    const heights = [];
    let lastError = null;
    await Promise.all(list.map(async (url) => {
        try {
            const hex = await rpc(url, 'eth_blockNumber', []);
            if (!/^0x[0-9a-f]{1,13}$/i.test(hex)) {
                throw new Error('malformed block number');
            }
            heights.push(parseInt(hex.slice(2), 16));
        } catch (e) {
            lastError = e;
        }
    }));
    if (heights.length < ANCHOR.minAgree) {
        throw new QuorumError(`${heights.length} of ${list.length} endpoints answered: ${lastError?.message}`, true);
    }
    heights.sort((a, b) => b - a);
    return heights[ANCHOR.minAgree - 1];
}

/**
 * One eth_call of the anchor contract at `block`, answered once ANCHOR.minAgree endpoints gave the
 * same answer. Endpoints are asked in rounds, those of a round at once: first as many as must agree,
 * then as many more as could still make up the quorum with the answer most of them gave. So when
 * they agree, no more are asked than must be, and a failing or disagreeing one costs one more call;
 * a successful answer is never a reason to ask on by itself (a zero word is a real `false`).
 */
async function contractCall(data, block) {
    const list = endpoints();
    const params = [{ to: ANCHOR.contract, data }, '0x' + block.toString(16)];
    const seen = new Map();
    let lastError = null;
    let next = 0;
    while (next < list.length) {
        const best = Math.max(0, ...seen.values());
        const round = list.slice(next, next + ANCHOR.minAgree - best);
        next += round.length;
        await Promise.all(round.map(async (url) => {
            try {
                const word = (await rpc(url, 'eth_call', params)).toLowerCase();
                seen.set(word, (seen.get(word) || 0) + 1);
            } catch (e) {
                lastError = e;
            }
        }));
        for (const [word, count] of seen) {
            if (count >= ANCHOR.minAgree) {
                return word;
            }
        }
    }
    if (seen.size > 1) {
        throw new QuorumError('the endpoints disagree', false);
    }
    throw new QuorumError(`too few endpoints answered: ${lastError?.message}`, true);
}

/** The root the contract holds now (currentRoot()), at a pinned block. */
export async function anchoredRoot(block) {
    const word = await contractCall('0xfdab463d', block);
    if (!/^0x[0-9a-f]{64}$/.test(word)) {
        throw new QuorumError('currentRoot() answered no bytes32', false);
    }
    return word.slice(2);
}

/**
 * Whether the contract accepted `root` and still stands by it (isRootValid(bytes32)), at a pinned
 * block. Its answer is an ABI bool; anything else means the configured address is not the anchor
 * contract, which is refused rather than read as "valid".
 *
 * @param {string} root 64 hex digits; anything else is a TypeError, never sent
 */
export async function isRootValid(root, block) {
    if (typeof root !== 'string' || !HEX64.test(root)) {
        throw new TypeError('a root is 64 hex digits');
    }
    const word = await contractCall('0x30ef41b4' + root, block);
    if (!/^0x[0-9a-f]{64}$/.test(word) || BigInt(word) > 1n) {
        throw new QuorumError('isRootValid() answered no bool', false);
    }
    return BigInt(word) === 1n;
}

/**
 * Whether the contract stands by `root`, as isRootValid(), and the height of the PIVX block its
 * checkpoint covers, as the contract recorded it (verifyRootValidity(bytes32) -> (bool, uint32)),
 * at a pinned block. An invalid root has no height (0). Its answer is two ABI words, a bool and a
 * uint32; anything else is refused, as for isRootValid().
 *
 * @param {string} root 64 hex digits; anything else is a TypeError, never sent
 * @returns {Promise<{valid: boolean, height: number}>}
 */
export async function rootValidity(root, block) {
    if (typeof root !== 'string' || !HEX64.test(root)) {
        throw new TypeError('a root is 64 hex digits');
    }
    const answer = await contractCall('0xc7179944' + root, block);
    const flag = /^0x[0-9a-f]{128}$/.test(answer) ? BigInt('0x' + answer.slice(2, 66)) : null;
    const height = flag === null ? null : BigInt('0x' + answer.slice(66));
    if (flag === null || flag > 1n || height > 0xffffffffn || (flag === 0n && height !== 0n)) {
        throw new QuorumError('verifyRootValidity() answered no (bool, uint32)', false);
    }
    return { valid: flag === 1n, height: Number(height) };
}

/**
 * The whole check of a resolve answer:
 * - 'verified': the proof folds to its root, and that root is the one the contract holds now
 *   (currentRoot()): the name as of the last checkpoint;
 * - 'earlier': the proof folds to a root the contract still stands by, but it has anchored a newer
 *   one since: the name as it was at an earlier checkpoint, which may have changed after it (an
 *   indexer that has not caught up yet, for a while after each anchoring; or one that holds a newer
 *   state back);
 * - 'mismatch': the proof does not fold to its root;
 * - 'unanchored': the contract does not stand by the root, asked twice a few seconds apart, as an
 *   indexer can be a block ahead of the endpoints right after an anchoring;
 * - 'unchecked': the endpoints could not be read.
 * `height` is the PIVX block the root's checkpoint covers, as the contract recorded it, and `block`
 * the EVM block every read was pinned to.
 *
 * @returns {Promise<{state: string, root: string, block?: number, height?: number, reason?: string}>}
 */
export async function verifyName(answer, name) {
    const root = typeof answer?.smt_root === 'string' ? answer.smt_root : '';
    if (!(await verifyProof(answer, name, root))) {
        return { state: 'mismatch', root };
    }
    try {
        for (let attempt = 1; ; attempt++) {
            const block = await pinnedBlock();
            const [{ valid, height }, current] = await Promise.all([rootValidity(root, block), anchoredRoot(block)]);
            if (valid) {
                return { state: root === current ? 'verified' : 'earlier', root, block, height };
            }
            if (attempt === 2) {
                return { state: 'unanchored', root, block };
            }
            await new Promise((resolve) => setTimeout(resolve, 5000));
        }
    } catch (e) {
        return { state: 'unchecked', root, reason: e.message };
    }
}
