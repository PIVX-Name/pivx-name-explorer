// The vendored library: js/vendor/ holds exactly the files THIRD_PARTY_NOTICES.md lists, with the
// checksums it gives, and bech32 decodes the BIP-173 test vectors as it should.
//
//   node --test scripts/

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { bech32, bech32m } from '../js/vendor/bech32.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('js/vendor/', () => {
    it('holds the files THIRD_PARTY_NOTICES.md lists, with their checksums', () => {
        const notices = readFileSync(join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
        const listed = new Map([...notices.matchAll(/^([0-9a-f]{64}) {2}(js\/vendor\/\S+)$/gm)].map((m) => [m[2], m[1]]));
        const present = readdirSync(join(ROOT, 'js', 'vendor')).map((f) => 'js/vendor/' + f).sort();
        assert.deepEqual([...listed.keys()].sort(), present);
        for (const [file, sum] of listed) {
            assert.equal(createHash('sha256').update(readFileSync(join(ROOT, file))).digest('hex'), sum, file);
        }
    });
});

describe('bech32 (BIP-173 and BIP-350 test vectors)', () => {
    it('decodes valid strings', () => {
        assert.deepEqual(bech32.decode('A12UEL5L'), { prefix: 'a', words: [] });
        const all = bech32.decode('abcdef1qpzry9x8gf2tvdw0s3jn54khce6mua7lmqqqxw');
        assert.equal(all.prefix, 'abcdef');
        assert.deepEqual(all.words, Array.from({ length: 32 }, (_, i) => i));
        assert.deepEqual(bech32m.decode('A1LQFN3A'), { prefix: 'a', words: [] });
    });

    it('refuses a broken checksum, mixed case and bech32m in place of bech32', () => {
        for (const bad of ['A12UEL5M', 'a12UEL5L', 'A1LQFN3A']) {
            assert.throws(() => bech32.decode(bad), bad);
        }
    });

    it('round-trips 43 bytes, the payload of a Sapling address', () => {
        const bytes = Array.from({ length: 43 }, (_, i) => (i * 37) & 0xff);
        const address = bech32.encode('ps', bech32.toWords(bytes), 90);
        assert.equal(address.length, 78);
        assert.deepEqual(bech32.fromWords(bech32.decode(address, 90).words), bytes);
    });
});
