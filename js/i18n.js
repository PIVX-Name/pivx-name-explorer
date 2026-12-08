// The explorer's languages: lang/<code>.json each, English the fallback for any key a language
// lacks. Text goes in through data-i18n (textContent), data-i18n-placeholder, data-i18n-title and
// data-i18n-aria (aria-label); a view that builds its HTML calls t() itself.

import { escapeHtml, store } from './util.js';
import { APP_VERSION } from './version.js';

export const LANGUAGES = [
    ['en', 'English'], ['de', 'Deutsch'], ['es', 'Español'], ['pt', 'Português'], ['tr', 'Türkçe'],
    ['az', 'Azərbaycan'], ['ru', 'Русский'], ['be', 'Беларуская'], ['uk', 'Українська'],
    ['vi', 'Tiếng Việt'], ['zh', '中文'], ['ko', '한국어'], ['ja', '日本語'],
];
const CODES = LANGUAGES.map(([code]) => code);
const STORE_KEY = 'explorer.lang';

let fallback = {};
let strings = {};
let lang = 'en';

async function fetchStrings(code) {
    try {
        const response = await fetch(`/lang/${code}.json?v=${APP_VERSION}`);
        if (!response.ok) {
            throw new Error(String(response.status));
        }
        return await response.json();
    } catch (e) {
        console.warn(`lang/${code}.json could not be loaded, English is used instead:`, e);
        return {};
    }
}

/** The language picked before, else the first of the browser's we have, else English. */
export function preferredLanguage() {
    const saved = store.get(STORE_KEY);
    if (saved && CODES.includes(saved)) {
        return saved;
    }
    for (const wanted of navigator.languages || [navigator.language || 'en']) {
        const code = String(wanted).toLowerCase().split('-')[0];
        if (CODES.includes(code)) {
            return code;
        }
    }
    return 'en';
}

/** Loads a language (English too, the first time) and makes it the one t() answers in. */
export async function setLanguage(code, remember = false) {
    if (!CODES.includes(code)) {
        code = 'en';
    }
    if (Object.keys(fallback).length === 0) {
        fallback = await fetchStrings('en');
    }
    strings = code === 'en' ? fallback : await fetchStrings(code);
    lang = code;
    document.documentElement.lang = code;
    if (remember) {
        store.set(STORE_KEY, code);
    }
}

export function currentLanguage() {
    return lang;
}

function lookup(table, key) {
    let value = table;
    for (const part of key.split('.')) {
        value = value != null ? value[part] : undefined;
    }
    return typeof value === 'string' ? value : undefined;
}

/**
 * The text of a key, {placeholders} filled in with the values given as they are: for textContent.
 * See tHtml() for innerHTML.
 */
export function t(key, values = {}) {
    let text = lookup(strings, key) ?? lookup(fallback, key);
    if (text === undefined) {
        console.warn('Missing translation key: ' + key);
        return key;
    }
    for (const [name, value] of Object.entries(values)) {
        // A function, so that a `$&` in the value is put in as it stands.
        text = text.replace(new RegExp(`\\{${name}\\}`, 'g'), () => String(value));
    }
    return text;
}

/** t() with the text and the values escaped, for innerHTML. Values given as {html: ...} go in as they are. */
export function tHtml(key, values = {}) {
    const escaped = {};
    for (const [name, value] of Object.entries(values)) {
        escaped[name] = value !== null && typeof value === 'object' && 'html' in value ? value.html : escapeHtml(value);
    }
    let text = escapeHtml(t(key));
    for (const [name, value] of Object.entries(escaped)) {
        text = text.replace(new RegExp(`\\{${name}\\}`, 'g'), () => value);
    }
    return text;
}

/** Writes the current language into every annotated element under `root`. */
export function applyTranslations(root = document) {
    root.querySelectorAll('[data-i18n]').forEach((el) => {
        el.textContent = t(el.getAttribute('data-i18n'));
    });
    root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
        el.placeholder = t(el.getAttribute('data-i18n-placeholder'));
    });
    root.querySelectorAll('[data-i18n-title]').forEach((el) => {
        el.title = t(el.getAttribute('data-i18n-title'));
    });
    root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
        el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria')));
    });
    const title = document.querySelector('title[data-i18n]');
    if (title) {
        document.title = t(title.getAttribute('data-i18n'));
    }
}
