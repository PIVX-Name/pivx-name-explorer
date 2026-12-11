// The explorer's start: the language, the router (one page per address, drawn here without
// reloading; the web server answers every address with index.html), and what every page shares:
// links, copy buttons, the header search and the toasts.

import { applyTranslations, currentLanguage, LANGUAGES, preferredLanguage, setLanguage, t } from './i18n.js';
import { setIndexed } from './seo.js';
import { copyText, escapeHtml } from './util.js';
import { APP_VERSION } from './version.js';
import {
    addressView, blockView, homeView, nameView, notFoundView, ownerView, searchView, statusView, txView, wireSearch,
} from './views.js';

const ROUTES = [
    [/^\/$/, homeView],
    [/^\/name\/([^/]+)$/, nameView],
    [/^\/owner\/([^/]+)$/, ownerView],
    [/^\/address\/([^/]+)$/, addressView],
    [/^\/block\/([^/]+)$/, blockView],
    [/^\/tx\/([^/]+)$/, txView],
    [/^\/search\/([^/]+)$/, searchView],
    [/^\/status$/, statusView],
];

const view = document.getElementById('view');
let renderCount = 0;
let cleanups = [];

function toast(message, isError = false) {
    const box = document.getElementById('toasts');
    const el = document.createElement('div');
    el.className = `toast ${isError ? 'toast-error' : ''}`;
    el.setAttribute('role', isError ? 'alert' : 'status');
    el.textContent = message;
    box.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-shown'));
    setTimeout(() => {
        el.classList.remove('is-shown');
        setTimeout(() => el.remove(), 300);
    }, isError ? 5000 : 1800);
}

function navigate(path, force = false) {
    if (!force && path === window.location.pathname) {
        return;
    }
    if (path !== window.location.pathname) {
        window.history.pushState({}, '', path);
    }
    render(true);
}

const ctxFor = (mine) => ({
    alive: () => mine === renderCount,
    onCleanup: (fn) => cleanups.push(fn),
    navigate,
    toast,
});

async function render(scrollTop) {
    for (const fn of cleanups) {
        fn();
    }
    cleanups = [];
    const mine = ++renderCount;
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    let handler = notFoundView;
    let value = null;
    for (const [pattern, fn] of ROUTES) {
        const match = pattern.exec(path);
        if (match) {
            handler = fn;
            try {
                value = match[1] !== undefined ? decodeURIComponent(match[1]) : null;
            } catch (e) {
                handler = notFoundView;
            }
            break;
        }
    }
    // The header carries a search box on every page but the home and search pages, which have
    // their own.
    document.getElementById('headerSearchWrap').classList.toggle('hidden', handler === homeView || handler === searchView);
    document.querySelectorAll('[data-nav]').forEach((a) => {
        a.classList.toggle('is-active', a.getAttribute('href') === path);
    });
    if (scrollTop) {
        window.scrollTo(0, 0);
    }
    view.classList.remove('view-enter');
    void view.offsetWidth;
    view.classList.add('view-enter');
    try {
        await handler(view, { value }, ctxFor(mine));
    } catch (e) {
        console.error(e);
        if (mine === renderCount) {
            setIndexed(false);
            view.innerHTML = `<div class="glass rounded-2xl p-8 text-center text-rose-200">${escapeHtml(t('error.page'))}</div>`;
        }
    }
}

function wireShared() {
    document.addEventListener('click', async (event) => {
        const copy = event.target.closest('[data-copy]');
        if (copy) {
            event.preventDefault();
            event.stopPropagation();
            if (await copyText(copy.dataset.copy)) {
                copy.classList.add('is-copied');
                setTimeout(() => copy.classList.remove('is-copied'), 1200);
                toast(t('common.copied'));
            } else {
                toast(t('common.copy_failed'), true);
            }
            return;
        }
        const link = event.target.closest('a[data-link]');
        if (link && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey &&
            !event.shiftKey && !event.altKey) {
            event.preventDefault();
            navigate(new URL(link.href).pathname);
        }
    });
    window.addEventListener('popstate', () => render(false));
    wireSearch(document.getElementById('headerSearch'), {
        alive: () => true, onCleanup: () => {}, navigate, toast,
    });

    const select = document.getElementById('langSelect');
    select.innerHTML = LANGUAGES.map(([code, name]) => `<option value="${code}" class="bg-[#2d1b4e] text-white">${escapeHtml(name)}</option>`).join('');
    select.value = currentLanguage();
    select.addEventListener('change', async () => {
        await setLanguage(select.value, true);
        applyTranslations();
        render(false);
    });
    document.getElementById('year').textContent = String(new Date().getFullYear());
    document.getElementById('appVersion').textContent = 'v' + APP_VERSION;
}

/**
 * Whether to answer from js/dev-mock.js: only on a local copy (tools/serve.py), opened once with
 * ?mock=1 (?mock=0 turns it off again). The site never serves that file.
 */
function wantsMock() {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
        return false;
    }
    const flag = new URLSearchParams(window.location.search).get('mock');
    try {
        if (flag !== null) {
            window.sessionStorage.setItem('explorer.mock', flag === '1' ? '1' : '');
        }
        return window.sessionStorage.getItem('explorer.mock') === '1';
    } catch (e) {
        return flag === '1';
    }
}

async function start() {
    if (wantsMock()) {
        await import('./dev-mock.js');
    }
    await setLanguage(preferredLanguage());
    applyTranslations();
    wireShared();
    await render(false);
    document.body.classList.add('is-ready');
}

start();
