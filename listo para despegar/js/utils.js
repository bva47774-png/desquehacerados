/**
 * Shared utilities
 */
export const SALUDOS_MEXICANOS = ['¡Órale!', '¡Qué onda!', '¡Ándale!', '¡Chido!', '¡Sale!', '¡Va!', '¡Échale!', '¡Simón!', '¡Órale wey!', '¡Qué tal!'];

export function getSaludoMexicano() {
    return SALUDOS_MEXICANOS[Math.floor(Math.random() * SALUDOS_MEXICANOS.length)];
}

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusTrap(container) {
    if (!container) return () => {};
    const previouslyFocused = document.activeElement;
    const focusables = [...container.querySelectorAll(FOCUSABLE_SELECTOR)].filter(el => el.offsetParent !== null);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (first) first.focus();
    const onKeyDown = (e) => {
        if (e.key !== 'Tab') return;
        if (e.shiftKey) {
            if (document.activeElement === first) { e.preventDefault(); last?.focus(); }
        } else {
            if (document.activeElement === last) { e.preventDefault(); first?.focus(); }
        }
    };
    container.addEventListener('keydown', onKeyDown);
    return () => {
        container.removeEventListener('keydown', onKeyDown);
        if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
    };
}

export function debounce(fn, ms) {
    let timeout;
    return (...args) => {
        clearTimeout(timeout);
        timeout = setTimeout(() => fn(...args), ms);
    };
}

export function showToast(message, options = {}) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast' + (options.offline ? ' offline' : '');
    el.textContent = message;
    container.appendChild(el);
    const duration = options.duration ?? 4000;
    setTimeout(() => { el.remove(); }, duration);
}

export function distanceInMeters(lat1, lon1, lat2, lon2) {
    const R = 6371e3;
    const phi1 = lat1 * Math.PI / 180;
    const phi2 = lat2 * Math.PI / 180;
    const deltaPhi = (lat2 - lat1) * Math.PI / 180;
    const deltaLambda = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(deltaPhi/2) * Math.sin(deltaPhi/2) + Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda/2) * Math.sin(deltaLambda/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

export function fireConfetti() {
    if (typeof confetti === 'function') {
        confetti({ particleCount: 120, spread: 80, origin: { y: 0.7 } });
        setTimeout(() => confetti({ particleCount: 60, angle: 60, spread: 55, origin: { x: 0 } }), 150);
        setTimeout(() => confetti({ particleCount: 60, angle: 120, spread: 55, origin: { x: 1 } }), 300);
    }
}

export const THEME_KEY = 'desquehacerados-theme';
export const NOTIFICATIONS_KEY = 'desquehacerados-notifications-enabled';
export const ONBOARDING_KEY = 'desquehacerados-onboarding-seen';
export const SHOW_LOCATION_KEY = 'desquehacerados-show-location';

export function getStoredTheme() { return localStorage.getItem(THEME_KEY) || 'system'; }
export function setStoredTheme(theme) { localStorage.setItem(THEME_KEY, theme); }
export function getEffectiveDark() {
    const t = getStoredTheme();
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}
export function applyTheme() {
    const dark = getEffectiveDark();
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#111827' : '#ffffff');
}
export function initTheme() {
    applyTheme();
    const theme = getStoredTheme();
    document.querySelectorAll('input[name="theme"]').forEach((radio) => {
        radio.checked = radio.value === theme;
    });
    if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (getStoredTheme() === 'system') applyTheme(); });
}
export function getNotificationsEnabled() { return localStorage.getItem(NOTIFICATIONS_KEY) !== 'false'; }
export function setNotificationsEnabled(v) { localStorage.setItem(NOTIFICATIONS_KEY, v ? 'true' : 'false'); }
export function getShowLocation() { return localStorage.getItem(SHOW_LOCATION_KEY) !== 'false'; }
export function setShowLocation(v) { localStorage.setItem(SHOW_LOCATION_KEY, v ? 'true' : 'false'); }
export function refreshSettingsUI() {
    const notif = document.getElementById('settings-notifications');
    const loc = document.getElementById('settings-show-location');
    if (notif) notif.checked = getNotificationsEnabled();
    if (loc) loc.checked = getShowLocation();
}
