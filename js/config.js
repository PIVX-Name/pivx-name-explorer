// What this explorer reads and where it links to. A copy for another deployment changes this file
// (and the Content-Security-Policy in index.html, if its endpoints are not https).

// The PIVX Name indexers a visitor can pick on the status page. The explorer reads one of them,
// over its public API only: it has no backend and holds no keys. The default is the indexer of the
// domain the explorer is served from (explorer.pivx.name reads indexer.pivx.name, a local
// explorer.pivxname.loc reads indexer.pivxname.loc), or the first one here when that does not apply
// (a copy opened from tools/serve.py on localhost).
export const INDEXERS = [
    { name: 'PIVX Name', url: 'https://indexer.pivx.name' },
];

// The anchor contract every checkpoint root is posted to. A name's proof is checked against a root
// the contract accepted, read from several public endpoints at once: `minAgree` of them must give
// the same answer, so no single endpoint decides what the chain says (see js/verify.js). Three of
// the eight: two endpoints giving the same wrong answer still cannot decide it, and a check still
// goes through with five of them down.
export const ANCHOR = {
    chainName: 'BNB Smart Chain',
    chainId: 56,
    contract: '0xe21df741aab28c1916edb1718f18e62c08fab4bc',
    contractUrl: 'https://bscscan.com/address/0xe21df741aab28c1916edb1718f18e62c08fab4bc',
    rpcs: [
        'https://bsc-dataseed.bnbchain.org',
        'https://bsc-dataseed.defibit.io',
        'https://bsc-dataseed.ninicoin.io',
        'https://bsc-rpc.publicnode.com',
        'https://bsc-mainnet.public.blastapi.io',
        'https://bsc.api.pocket.network',
        'https://public-bsc.nownodes.io',
        'https://rpc-bsc.48.club',
    ],
    minAgree: 3,
};

// The PIVX network: the prefix of its Sapling addresses, and a block explorer for its blocks and
// transactions ({id}: a height, a block hash or a txid).
export const COIN = {
    ticker: 'PIV',
    addressPrefix: 'ps',
    explorerName: 'PIVX Labs',
    blockUrl: 'https://explorer.pivxla.bz/block/{id}',
    txUrl: 'https://explorer.pivxla.bz/tx/{id}',
};

// Where a name is registered, and the documentation.
export const LINKS = {
    app: 'https://pivx.name/app',
    docs: 'https://docs.pivx.name',
    source: 'https://github.com/PIVX-Name/pivx-name-explorer',
};

// The zones a name can be registered in, until the indexer's /v1.0/info has said which: only used
// to tell a name from other search text before asking.
export const ZONES = ['pivx', 'private', 'secure', 'safe'];

// How long a request to an indexer or an EVM endpoint may take.
export const FETCH_TIMEOUT_MS = 15000;

// Rows per page of a list, and names per page of an owner's or an address's names (both at most
// what the indexer serves: 100 and 500).
export const PAGE_SIZE = 25;
export const NAMES_PAGE_SIZE = 50;

// How often the home page looks for new changes while it is open.
export const LIVE_REFRESH_MS = 30000;
