// Small helpers every view uses: escaping, the shortened form of long values, amounts, times, and
// localStorage that may not be there.

const HTML_ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Text made safe for innerHTML and for an attribute value in double quotes. */
export function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (c) => HTML_ESCAPE_MAP[c]);
}

/**
 * The "begin…end" form of a long value (a hash, a key, an address): its first and last `keep`
 * characters. A value that is not much longer than that is kept whole.
 */
export function shorten(value, keep = 8) {
    const s = String(value);
    return s.length <= keep * 2 + 3 ? s : s.slice(0, keep) + '…' + s.slice(-keep);
}

/** An amount in satoshis as PIV, exactly: no float on the way (prices go up to 2^64 - 1). */
export function formatPiv(sats) {
    let n;
    if (typeof sats === 'bigint') {
        n = sats;
    } else if (typeof sats === 'number' && Number.isSafeInteger(sats)) {
        n = BigInt(sats);
    } else if (typeof sats === 'string' && /^\d+$/.test(sats)) {
        n = BigInt(sats);
    } else {
        return '?';
    }
    if (n < 0n) {
        return '?';
    }
    const digits = n.toString().padStart(9, '0');
    const whole = digits.slice(0, -8).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const frac = digits.slice(-8).replace(/0+$/, '');
    return whole + (frac ? '.' + frac : '');
}

/** A whole number with thin spaces between the thousands. */
export function formatInt(n) {
    return Number.isSafeInteger(n) ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : String(n);
}

/** A Unix time as a date and time of the visitor's language and time zone; "?" for no time. */
export function formatDate(ts, lang) {
    const date = new Date(Number(ts) * 1000);
    if (Number.isNaN(date.getTime())) {
        return '?';
    }
    try {
        return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
    } catch (e) {
        return date.toISOString();
    }
}

/**
 * How long ago a Unix time was ("5 minutes ago", or "5 min. ago" when `short`), in the visitor's
 * language.
 */
export function timeAgo(ts, lang, short = false) {
    if (!Number.isFinite(Number(ts))) {
        return '?';
    }
    const seconds = Math.round(Number(ts) - Date.now() / 1000);
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    const options = { numeric: 'auto', style: short ? 'short' : 'long' };
    let rtf;
    try {
        rtf = new Intl.RelativeTimeFormat(lang, options);
    } catch (e) {
        rtf = new Intl.RelativeTimeFormat('en', options);
    }
    for (const [unit, size] of units) {
        if (Math.abs(seconds) >= size) {
            return rtf.format(Math.round(seconds / size), unit);
        }
    }
    return rtf.format(0, 'second');
}

// localStorage throws everywhere when a browser blocks site data: the explorer then keeps the
// visitor's choices for the visit only.
const memoryStore = new Map();

export const store = {
    get(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (e) {
            return memoryStore.get(key) ?? null;
        }
    },
    set(key, value) {
        try {
            if (value === null) {
                window.localStorage.removeItem(key);
            } else {
                window.localStorage.setItem(key, value);
            }
        } catch (e) {
            if (value === null) {
                memoryStore.delete(key);
            } else {
                memoryStore.set(key, value);
            }
        }
    },
};

/** Puts text on the clipboard; false when the browser would not. */
export async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (e) {
            // Refused (no permission, the page not focused): try the old way below.
        }
    }
    // Plain http and older browsers have no navigator.clipboard.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
        ok = document.execCommand('copy');
    } catch (e) {
        ok = false;
    }
    area.remove();
    return ok;
}
