// The checks of js/verify.js: a name's Merkle proof, the shapes of names and addresses, and the
// reads of the anchor contract through several endpoints that must agree.
//
//   node --test scripts/
//
// The endpoints are a stand-in for fetch: nothing here goes to the network.

import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { ANCHOR } from '../js/config.js';
import { bech32 } from '../js/vendor/bech32.js';
import {
    anchoredRoot, isAddress, isName, isRootValid, pinnedBlock, QuorumError, rootValidity, verifyName, verifyProof,
} from '../js/verify.js';

/**
 * A real answer of the production indexer for alexxiy.pivx (the vector of MyPIVXWallet's
 * tests/unit/pins.spec.js). Its proof folds to smt_root, and that root was the anchor contract's
 * currentRoot() when it was taken: it holds the explorer to the protocol as deployed, not to what
 * the explorer happens to compute. Taken with:
 *   curl -s -X POST -H 'Content-Type: application/json' -d '{}' \
 *        https://indexer.pivx.name/v1.0/resolve/alexxiy.pivx
 */
const LIVE = Object.freeze({
    domain_name: 'alexxiy.pivx',
    target_address: 'ps19wd4eft4mw2mlwad6tjrny5hlvtdxymatu2e3dge7jr6scqask0llvdsa3xhx06499vmzymatxr',
    owner_pubkey: '3757ee1a8b3f10353ca6edd47b66920392b02e323dca3f3edddb5de142079a53',
    price: 0,
    nonce: 1786604913,
    smt_root: '314f70fe112e800cd3a13a00776960eb74715702136a75f310b60d992d7d130b',
    merkle_proof: [
        'ce7b953670410e6a28bb669dbf36c92b3a1d3be8ad1053b9dfcf730049fe57ff',
        '8de7514f0d3a019a6cb017618c3c8f2774aaf063b47a0ed1fcc52e4a7080fa71',
        '48830e34174714ac8990c825d5f9b8751713207bf370b100c3e956cd16efc4cc',
    ],
    proof_depth: 3,
    proof_terminal: 'Occupied',
});
const NAME = 'alexxiy.pivx';
const ROOT = LIVE.smt_root;
const tamper = (changes) => ({ ...LIVE, ...changes });
const flip = (hex) => (hex[0] === '0' ? '1' : '0') + hex.slice(1);

describe('verifyProof', () => {
    it('folds the real proof to its root', async () => {
        assert.equal(await verifyProof(LIVE, NAME, ROOT), true);
    });

    it('takes a price or nonce as a decimal string as well', async () => {
        assert.equal(await verifyProof(tamper({ price: '0', nonce: '1786604913' }), NAME, ROOT), true);
    });

    it('refuses the proof for another name', async () => {
        assert.equal(await verifyProof(tamper({ domain_name: undefined }), 'alexxiy.safe', ROOT), false);
        assert.equal(await verifyProof(tamper({ domain_name: undefined }), 'alexxi.pivx', ROOT), false);
    });

    it('refuses an answer about another name than the one asked for', async () => {
        assert.equal(await verifyProof(LIVE, 'alexxiy.safe', ROOT), false);
    });

    it('refuses a name in capitals (the explorer asks in lowercase)', async () => {
        assert.equal(await verifyProof(tamper({ domain_name: 'ALEXXIY.pivx' }), 'ALEXXIY.pivx', ROOT), false);
    });

    it('refuses any changed field of the leaf', async () => {
        // A well-formed address, so that it is the hash that refuses it, not the shape check.
        const otherAddress = bech32.encode('ps', bech32.toWords(new Uint8Array(43).fill(7)), 90);
        assert.equal(isAddress(otherAddress), true);
        for (const changes of [
            { owner_pubkey: flip(LIVE.owner_pubkey) },
            { target_address: otherAddress },
            { price: 1 },
            { nonce: LIVE.nonce + 1 },
        ]) {
            assert.equal(await verifyProof(tamper(changes), NAME, ROOT), false, JSON.stringify(changes));
        }
    });

    it('refuses a changed sibling or root', async () => {
        const siblings = [...LIVE.merkle_proof];
        siblings[1] = flip(siblings[1]);
        assert.equal(await verifyProof(tamper({ merkle_proof: siblings }), NAME, ROOT), false);
        assert.equal(await verifyProof(LIVE, NAME, flip(ROOT)), false);
    });

    it('refuses siblings in another order', async () => {
        const siblings = [...LIVE.merkle_proof].reverse();
        assert.equal(await verifyProof(tamper({ merkle_proof: siblings }), NAME, ROOT), false);
    });

    it('refuses a depth that is not the number of siblings, or beyond 128', async () => {
        assert.equal(await verifyProof(tamper({ proof_depth: 2 }), NAME, ROOT), false);
        assert.equal(await verifyProof(tamper({ proof_depth: 4 }), NAME, ROOT), false);
        const deep = Array(129).fill(LIVE.merkle_proof[0]);
        assert.equal(await verifyProof(tamper({ proof_depth: 129, merkle_proof: deep }), NAME, ROOT), false);
    });

    it('refuses a terminal other than Occupied', async () => {
        for (const terminal of ['Empty', 'occupied', undefined]) {
            assert.equal(await verifyProof(tamper({ proof_terminal: terminal }), NAME, ROOT), false);
        }
    });

    it('refuses fields of the wrong shape before hashing them', async () => {
        const bad = [
            { owner_pubkey: LIVE.owner_pubkey + 'zz' },
            { owner_pubkey: LIVE.owner_pubkey.toUpperCase() },
            { owner_pubkey: LIVE.owner_pubkey.slice(2) },
            { target_address: LIVE.target_address.toUpperCase() },
            { target_address: LIVE.target_address.slice(0, -1) },
            { price: -1 },
            { price: 1.5 },
            { price: '18446744073709551616' },
            { nonce: Number.MAX_SAFE_INTEGER + 1 },
            { merkle_proof: 'not-a-list' },
            { merkle_proof: ['abcd', LIVE.merkle_proof[1], LIVE.merkle_proof[2]] },
        ];
        for (const changes of bad) {
            assert.equal(await verifyProof(tamper(changes), NAME, ROOT), false, JSON.stringify(changes));
        }
    });

    it('refuses a pubkey that has swallowed the head of the address', async () => {
        // The same bytes with the boundary moved would hash alike: the fixed lengths stop it.
        const hex = (s) => Buffer.from(s, 'utf8').toString('hex');
        for (const k of [1, 5, 20]) {
            const slid = tamper({
                owner_pubkey: LIVE.owner_pubkey + hex(LIVE.target_address.slice(0, k)),
                target_address: LIVE.target_address.slice(k),
            });
            assert.equal(await verifyProof(slid, NAME, ROOT), false);
        }
    });

    it('refuses a missing answer or a malformed root', async () => {
        assert.equal(await verifyProof(null, NAME, ROOT), false);
        assert.equal(await verifyProof(LIVE, NAME, ''), false);
        assert.equal(await verifyProof(LIVE, NAME, ROOT.toUpperCase()), false);
    });

    it('takes a price up to 2^64 - 1 without losing a digit (and without throwing)', async () => {
        // Both above 2^53 and one apart: as floats they would be the same number.
        assert.equal(await verifyProof(tamper({ price: '18446744073709551615' }), NAME, ROOT), false);
        assert.equal(await verifyProof(tamper({ price: '18446744073709551614' }), NAME, ROOT), false);
    });
});

describe('isName', () => {
    it('takes one label, a dot and a zone', () => {
        for (const name of ['alexxiy.pivx', 'a.safe', 'pivx-labs.secure', '0.private', 'a1-b2.pivx']) {
            assert.equal(isName(name), true, name);
        }
    });

    it('refuses everything else', () => {
        for (const name of ['', 'pivx', '.pivx', 'a.', 'a.com', 'a.b.pivx', '-a.pivx', 'a-.pivx', 'a--b.pivx',
            'A.pivx', 'a.PIVX', 'a_b.pivx', 'a b.pivx', 'a'.repeat(60) + '.pivx', null, 42]) {
            assert.equal(isName(name), false, String(name));
        }
    });
});

describe('isAddress', () => {
    it('takes a mainnet Sapling address', () => {
        assert.equal(isAddress(LIVE.target_address), true);
    });

    it('refuses capitals, other lengths, other prefixes and a broken checksum', () => {
        const a = LIVE.target_address;
        const broken = a.slice(0, -1) + (a.endsWith('r') ? 'q' : 'r');
        for (const bad of [a.toUpperCase(), a.slice(0, -1), a + 'q', 'ptestsapling1' + a.slice(3), broken, '', null]) {
            assert.equal(isAddress(bad), false, String(bad));
        }
    });
});

/** A word as eth_call answers: 32 bytes, hex. */
const word = (n) => '0x' + BigInt(n).toString(16).padStart(64, '0');

/**
 * Stands in for fetch: `answer(url, method, params)` gives the result of one JSON-RPC call, or
 * throws for an endpoint that fails. Returns the calls made.
 */
function fakeEndpoints(answer) {
    const calls = [];
    mock.method(globalThis, 'fetch', async (url, init) => {
        const { method, params } = JSON.parse(init.body);
        calls.push({ url, method, params });
        const result = await answer(url, method, params);
        return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
    });
    return calls;
}

describe('the anchor contract through the endpoints', () => {
    afterEach(() => mock.restoreAll());

    it('has a sane configuration: distinct endpoints, three of which must agree', () => {
        assert.equal(new Set(ANCHOR.rpcs).size, ANCHOR.rpcs.length);
        assert.equal(ANCHOR.minAgree, 3);
        assert.ok(ANCHOR.minAgree <= ANCHOR.rpcs.length);
        assert.match(ANCHOR.contract, /^0x[0-9a-f]{40}$/);
    });

    it('pins the block at the third highest height reported', async () => {
        const heights = [100, 109, 103, null, 99, 107, 101];
        fakeEndpoints((url) => {
            const h = heights[ANCHOR.rpcs.indexOf(url)];
            if (typeof h !== 'number') {
                throw new Error('down');
            }
            return '0x' + h.toString(16);
        });
        // 109 and 107 may be two endpoints from the future: the third highest is the one at least
        // three reached.
        assert.equal(await pinnedBlock(), 103);
    });

    it('cannot pin a block when fewer endpoints answer than must agree', async () => {
        // One short of the quorum: the first minAgree - 1 answer, every other one is down.
        fakeEndpoints((url) => {
            if (ANCHOR.rpcs.indexOf(url) >= ANCHOR.minAgree - 1) {
                throw new Error('down');
            }
            return '0x10';
        });
        await assert.rejects(pinnedBlock(), (e) => e instanceof QuorumError && e.transient === true);
    });

    it('counts a malformed block number as no answer', async () => {
        fakeEndpoints((url) => (url === ANCHOR.rpcs[0] ? '0x10' : 'banana'));
        await assert.rejects(pinnedBlock(), QuorumError);
    });

    it('reads isRootValid() at the pinned block and stops once enough agree', async () => {
        const calls = fakeEndpoints(() => word(1));
        assert.equal(await isRootValid(ROOT, 0x1234), true);
        assert.equal(calls.length, ANCHOR.minAgree);
        assert.deepEqual(calls[0].params, [{ to: ANCHOR.contract, data: '0x30ef41b4' + ROOT }, '0x1234']);
    });

    it('reads a zero word as a real false, not as a reason to ask on', async () => {
        const calls = fakeEndpoints(() => word(0));
        assert.equal(await isRootValid(ROOT, 7), false);
        assert.equal(calls.length, ANCHOR.minAgree);
    });

    it('passes over an endpoint that disagrees when enough others agree', async () => {
        const answers = [word(1), word(0), word(0)];
        fakeEndpoints((url) => answers[ANCHOR.rpcs.indexOf(url)] ?? word(0));
        assert.equal(await isRootValid(ROOT, 7), false);
    });

    it('does not settle on fewer agreeing answers than must agree', async () => {
        const calls = fakeEndpoints((url) => {
            if (ANCHOR.rpcs.indexOf(url) >= ANCHOR.minAgree - 1) {
                throw new Error('down');
            }
            return word(1);
        });
        await assert.rejects(isRootValid(ROOT, 7), (e) => e instanceof QuorumError && e.transient === true);
        assert.equal(calls.length, ANCHOR.rpcs.length);
    });

    it('refuses endpoints that never agree', async () => {
        const answers = [word(1), word(0)];
        fakeEndpoints((url) => {
            const a = answers[ANCHOR.rpcs.indexOf(url)];
            if (a === undefined) {
                throw new Error('down');
            }
            return a;
        });
        await assert.rejects(isRootValid(ROOT, 7), (e) => e instanceof QuorumError && e.transient === false);
    });

    it('refuses an answer that is not an ABI bool (the address is not the anchor contract)', async () => {
        for (const w of [word(2), '0x' + 'f'.repeat(64), '0x01', word(1) + '00']) {
            fakeEndpoints(() => w);
            await assert.rejects(isRootValid(ROOT, 7), (e) => e instanceof QuorumError && e.transient === false, w);
            mock.restoreAll();
        }
    });

    it('asks as many endpoints at once as must agree, and one more for each that fails', async () => {
        let inFlight = 0;
        let most = 0;
        const calls = fakeEndpoints(async (url) => {
            inFlight++;
            most = Math.max(most, inFlight);
            await new Promise((resolve) => setTimeout(resolve, 5));
            inFlight--;
            if (url === ANCHOR.rpcs[0]) {
                throw new Error('down');
            }
            return word(1);
        });
        assert.equal(await isRootValid(ROOT, 7), true);
        assert.equal(most, ANCHOR.minAgree);
        assert.equal(calls.length, ANCHOR.minAgree + 1);
    });

    it('refuses a malformed root without asking', async () => {
        const calls = fakeEndpoints(() => word(1));
        for (const bad of [ROOT.toUpperCase(), ROOT.slice(1), ROOT + '00', 'zz'.repeat(32), null]) {
            await assert.rejects(isRootValid(bad, 7), TypeError);
            await assert.rejects(rootValidity(bad, 7), TypeError);
        }
        assert.equal(calls.length, 0);
    });

    it('reads verifyRootValidity() as a bool and the height of the root\'s checkpoint', async () => {
        const calls = fakeEndpoints(() => word(1) + word(5679998).slice(2));
        assert.deepEqual(await rootValidity(ROOT, 9), { valid: true, height: 5679998 });
        assert.equal(calls[0].params[0].data, '0xc7179944' + ROOT);
        mock.restoreAll();
        fakeEndpoints(() => word(0) + word(0).slice(2));
        assert.deepEqual(await rootValidity(ROOT, 9), { valid: false, height: 0 });
    });

    it('refuses a verifyRootValidity() answer that is not (bool, uint32)', async () => {
        for (const w of [word(2) + word(1).slice(2), word(0) + word(5).slice(2), word(1) + word(2n ** 32n).slice(2), word(1),
            word(1) + word(1).slice(2) + '00']) {
            fakeEndpoints(() => w);
            await assert.rejects(rootValidity(ROOT, 9), (e) => e instanceof QuorumError && e.transient === false, w);
            mock.restoreAll();
        }
    });

    it('calls it transient when too few endpoints answer', async () => {
        fakeEndpoints(() => {
            throw new Error('down');
        });
        await assert.rejects(isRootValid(ROOT, 7), (e) => e instanceof QuorumError && e.transient === true);
    });

    it('reads currentRoot() as 64 hex digits', async () => {
        const calls = fakeEndpoints(() => '0x' + ROOT);
        assert.equal(await anchoredRoot(9), ROOT);
        assert.equal(calls[0].params[0].data, '0xfdab463d');
        mock.restoreAll();
        fakeEndpoints(() => '0x1234');
        await assert.rejects(anchoredRoot(9), QuorumError);
    });
});

describe('verifyName', () => {
    afterEach(() => {
        mock.restoreAll();
        mock.timers.reset();
    });

    /**
     * The result of `pending` with the clock run forward (setTimeout is mocked) until it comes, or
     * undefined after two real seconds. The hashing is WebCrypto, which answers from a thread of its
     * own, so a fixed number of turns of the event loop may not be enough to see it through.
     */
    async function settle(pending) {
        let result;
        pending.then((r) => {
            result = r;
        });
        const deadline = performance.now() + 2000;
        while (result === undefined && performance.now() < deadline) {
            await new Promise((resolve) => setImmediate(resolve));
            mock.timers.tick(1000);
        }
        return result;
    }

    /**
     * The chain at EVM block `block`: currentRoot() answers `current`, and verifyRootValidity() of
     * ROOT says valid (with the PIVX block 5679998) as long as `valid()` says so.
     */
    const answerWith = (block, valid, current = ROOT) => fakeEndpoints((url, method, params) => {
        if (method === 'eth_blockNumber') {
            return '0x' + block.toString(16);
        }
        if (params[0].data === '0xfdab463d') {
            return '0x' + current;
        }
        return valid() ? word(1) + word(5679998).slice(2) : word(0) + word(0).slice(2);
    });

    it('says verified when the proof folds to the root the contract holds now', async () => {
        answerWith(500, () => true);
        assert.deepEqual(await verifyName(LIVE, NAME), { state: 'verified', root: ROOT, block: 500, height: 5679998 });
    });

    it('says earlier, not verified, when the contract stands by the root but holds a newer one', async () => {
        // The name as it was at that checkpoint: an indexer could serve it after the name changed.
        answerWith(500, () => true, flip(ROOT));
        assert.deepEqual(await verifyName(LIVE, NAME), { state: 'earlier', root: ROOT, block: 500, height: 5679998 });
    });

    it('says mismatch without asking the chain when the proof does not fold', async () => {
        const calls = answerWith(500, () => true);
        assert.equal((await verifyName(tamper({ smt_root: flip(ROOT) }), NAME)).state, 'mismatch');
        assert.equal((await verifyName(tamper({ smt_root: undefined }), NAME)).state, 'mismatch');
        assert.equal(calls.length, 0);
    });

    it('asks again a few seconds later before saying unanchored', async () => {
        mock.timers.enable({ apis: ['setTimeout'] });
        let asked = 0;
        answerWith(500, () => ++asked > ANCHOR.minAgree);   // false the first time, true the second
        const result = await settle(verifyName(LIVE, NAME));
        assert.equal(result?.state, 'verified');
    });

    it('says unanchored when the contract refuses the root both times', async () => {
        mock.timers.enable({ apis: ['setTimeout'] });
        answerWith(500, () => false);
        const result = await settle(verifyName(LIVE, NAME));
        assert.deepEqual(result, { state: 'unanchored', root: ROOT, block: 500 });
    });

    it('says unchecked when the endpoints cannot be read', async () => {
        fakeEndpoints(() => {
            throw new Error('down');
        });
        const result = await verifyName(LIVE, NAME);
        assert.equal(result.state, 'unchecked');
        assert.equal(result.root, ROOT);
    });
});
