// What search engines and link previews read of a page: its title, description, canonical address
// and whether it may be in search results. index.html carries the home page's, for a link preview
// and a crawler that run no script; each page puts its own in here when it is drawn, in the
// visitor's language.

import { t } from './i18n.js';

function setMeta(attribute, key, value) {
    document.head.querySelector(`meta[${attribute}="${key}"]`)?.setAttribute('content', value);
}

/**
 * The page's title (`subject` before the site's own title; none for the home page), description
 * and address (`path`, which becomes the canonical one, on this site's origin). `index` is false for
 * a page that must not be in search results: search results, an invalid address, and one that names
 * nothing. A page that learns this only once it has read the indexer calls setIndexed() then.
 */
export function setPageMeta({ subject = null, description, path, index = true }) {
    const title = subject ? `${subject} · ${t('site.title')}` : t('site.title');
    const url = window.location.origin + path;
    document.title = title;
    setMeta('name', 'description', description);
    setIndexed(index);
    setMeta('property', 'og:url', url);
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', description);
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', description);
    document.head.querySelector('link[rel="canonical"]')?.setAttribute('href', url);
}

/**
 * Whether the page shown may be in search results, once it has read the indexer: not a name that
 * is not registered, a transaction or block with no change of a name, or a page whose content
 * could not be read (until a retry reads it).
 */
export function setIndexed(index) {
    setMeta('name', 'robots', index ? 'index, follow, max-image-preview:large' : 'noindex, follow');
}

/** A long value cut for a description: its first `keep` characters and an ellipsis. */
export function shortValue(value, keep) {
    return value.length > keep + 1 ? value.slice(0, keep) + '…' : value;
}
