/**
 * Profile module - avatar, display name, settings, check-ins, referrals
 */
import { state, setState } from './state.js';
import { supabase } from './supabase.js';
import { refreshSettingsUI, focusTrap } from './utils.js';

// Constants
export const PROFILE_PHOTO_KEY = 'desquehacerados-profile-photo';
export const PROFILE_NAME_KEY = 'desquehacerados-profile-name';
export const PROFILE_BIO_KEY = 'desquehacerados-profile-bio';
export const XP_TO_LEVEL = 100;

/**
 * Initialize profile module with dependencies.
 * @param {Object} deps - { xpToLevel }
 * @returns {{ updateProfileUI, loadProfileAndCheckIns, getDisplayName, getCurrentDisplayName, addXp }}
 */
export function initProfile(deps) {
    const { xpToLevel } = deps || {};

    const getDisplayName = (user) => {
        return user?.user_metadata?.full_name || user?.user_metadata?.display_name || user?.user_metadata?.name || user?.email || '?';
    };

    const getCurrentDisplayName = () => {
        const stored = typeof localStorage !== 'undefined' && localStorage.getItem(PROFILE_NAME_KEY);
        if (stored) return stored;
        return state.user ? getDisplayName(state.user) : '';
    };

    async function updateReferralUI() {
        const countEl = document.getElementById('profile-referral-count');
        if (!countEl || !state.user?.id) return;
        try {
            const { count } = await supabase.from('referrals').select('*', { count: 'exact', head: true }).eq('referrer_id', state.user.id);
            countEl.textContent = (count ?? 0) + ' referidos';
        } catch (_) { countEl.textContent = '0 referidos'; }
    }

    async function addXp(amount, reason) {
        if (!state.user?.id || !amount) return;
        const xpToLevelFn = xpToLevel || ((xp) => Math.min(99, 1 + Math.floor((xp || 0) / XP_TO_LEVEL)));
        const newXp = state.xp + amount;
        const newLevel = xpToLevelFn(newXp);
        setState({ xp: newXp, level: newLevel });
        await supabase.from('profiles').update({ xp: newXp, level: newLevel, updated_at: new Date().toISOString() }).eq('id', state.user.id);
        updateProfileUI();
    }

    function applyStoredPhotoToAvatar(el, initial) {
        if (!el) return;
        const photo = state.user?.id
            ? state.profileAvatarUrl
            : (state.profileAvatarUrl || (typeof localStorage !== 'undefined' ? localStorage.getItem(PROFILE_PHOTO_KEY) : null));
        if (photo) {
            el.style.backgroundImage = 'url(' + (photo.startsWith('http') ? photo : JSON.stringify(photo)) + ')';
            el.textContent = '';
        } else {
            el.style.backgroundImage = 'none';
            el.textContent = initial;
        }
    }

    /**
     * Single render function for all profile UI (mobile view, desktop panel, header).
     * Targets elements via shared CSS classes so all three stay in sync.
     */
    function renderProfile(data) {
        const { name, bio, vibeText, initial } = data;
        document.querySelectorAll('.profile-avatar').forEach(el => applyStoredPhotoToAvatar(el, initial));
        document.querySelectorAll('.profile-display-name').forEach(el => { el.textContent = name; });
        document.querySelectorAll('.profile-bio').forEach(el => { el.textContent = bio; });
        document.querySelectorAll('.profile-vibe').forEach(el => { el.textContent = vibeText; });
    }

    function updateProfileUI() {
        const authName = state.user ? getDisplayName(state.user) : '';
        const name = (typeof localStorage !== 'undefined' && localStorage.getItem(PROFILE_NAME_KEY)) || authName;
        const initial = name ? name[0].toUpperCase() : '?';
        const vibeText = 'Lv.' + state.level + ' · ✨ ' + state.vibePoints;
        const bio = typeof localStorage !== 'undefined' ? (localStorage.getItem(PROFILE_BIO_KEY) || '') : '';
        renderProfile({ name, bio, vibeText, initial });
        const levelText = document.getElementById('profile-level-text');
        const xpText = document.getElementById('profile-xp-text');
        const xpFill = document.getElementById('profile-xp-fill');
        if (levelText) levelText.textContent = 'Nivel ' + state.level;
        if (xpText) xpText.textContent = state.xp + ' XP';
        if (xpFill) xpFill.style.width = ((state.xp % XP_TO_LEVEL) / XP_TO_LEVEL * 100) + '%';
        updateReferralUI();
    }

    async function loadProfileAndCheckIns() {
        if (!state.user?.id) return;
        const xpToLevelFn = xpToLevel || ((xp) => Math.min(99, 1 + Math.floor((xp || 0) / XP_TO_LEVEL)));
        try {
            const { data: profileRow } = await supabase.from('profiles').select('vibe_points, avatar_url, xp, level, badges').eq('id', state.user.id).maybeSingle();
            if (profileRow) {
                setState({
                    vibePoints: profileRow.vibe_points ?? 0,
                    profileAvatarUrl: profileRow.avatar_url || '',
                    xp: profileRow.xp ?? 0,
                    level: profileRow.level ?? xpToLevelFn(profileRow.xp),
                    badges: (() => {
                        const raw = profileRow.badges;
                        return Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? raw : (typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch (_) { return []; } })() : []));
                    })()
                });
            } else {
                setState({ profileAvatarUrl: '', xp: 0, level: 1, badges: [] });
                await supabase.from('profiles').insert({ id: state.user.id, vibe_points: 0, xp: 0, level: 1 });
            }
            const { data: checkInRows } = await supabase.from('check_ins').select('post_id').eq('user_id', state.user.id);
            setState({ checkIns: new Set((checkInRows || []).map(r => r.post_id)) });
            updateProfileUI();
        } catch (e) { console.error('loadProfileAndCheckIns', e); }
    }

    const openSettings = () => {
        refreshSettingsUI();
        const screen = document.getElementById('settings-screen');
        if (screen) {
            screen.classList.add('settings-visible');
            screen.style.display = 'flex';
            screen.setAttribute('aria-hidden', 'false');
            if (window._settingsRelease) window._settingsRelease();
            window._settingsRelease = focusTrap(screen);
        }
    };

    const closeSettings = () => {
        const screen = document.getElementById('settings-screen');
        if (screen) {
            if (window._settingsRelease) { window._settingsRelease(); window._settingsRelease = null; }
            screen.classList.remove('settings-visible');
            screen.style.display = 'none';
            screen.setAttribute('aria-hidden', 'true');
        }
    };

    const showMyProfile = () => {
        if (!state.user) {
            const ls = document.getElementById('login-screen');
            const app = document.getElementById('app-interface');
            if (ls) { ls.style.display = 'flex'; ls.style.opacity = '1'; }
            if (app) app.style.display = 'none';
            return;
        }
        updateProfileUI();
        if (window.innerWidth < 768) {
            window.switchMobileTab?.('profile');
        } else {
            const panel = document.getElementById('profile-panel-desktop');
            if (panel) {
                panel.classList.remove('hidden');
                panel.classList.add('flex', 'items-center', 'justify-center', 'active');
                panel.setAttribute('aria-hidden', 'false');
                if (window._profilePanelRelease) window._profilePanelRelease();
                window._profilePanelRelease = focusTrap(panel);
            }
        }
    };

    const closeProfilePanel = () => {
        const panel = document.getElementById('profile-panel-desktop');
        if (panel) {
            if (window._profilePanelRelease) { window._profilePanelRelease(); window._profilePanelRelease = null; }
            panel.classList.add('hidden');
            panel.classList.remove('active', 'flex', 'items-center', 'justify-center');
            panel.setAttribute('aria-hidden', 'true');
        }
    };

    const openProfileEditModal = () => {
        const name = (typeof localStorage !== 'undefined' && localStorage.getItem(PROFILE_NAME_KEY)) || (state.user ? getDisplayName(state.user) : '');
        const bio = (typeof localStorage !== 'undefined' && localStorage.getItem(PROFILE_BIO_KEY)) || '';
        const nameInput = document.getElementById('profile-edit-name');
        const bioInput = document.getElementById('profile-edit-bio');
        if (nameInput) nameInput.value = name;
        if (bioInput) bioInput.value = bio;
        const modal = document.getElementById('profile-edit-modal');
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex', 'items-center', 'justify-center');
            modal.setAttribute('aria-hidden', 'false');
            if (window._profileEditRelease) window._profileEditRelease();
            window._profileEditRelease = focusTrap(modal);
        }
    };

    const closeProfileEditModal = () => {
        const modal = document.getElementById('profile-edit-modal');
        if (modal) {
            if (window._profileEditRelease) { window._profileEditRelease(); window._profileEditRelease = null; }
            modal.classList.add('hidden');
            modal.classList.remove('flex', 'items-center', 'justify-center');
            modal.setAttribute('aria-hidden', 'true');
        }
    };

    const saveProfileEdit = () => {
        const nameInput = document.getElementById('profile-edit-name');
        const bioInput = document.getElementById('profile-edit-bio');
        const name = (nameInput && nameInput.value.trim()) || '';
        const bio = (bioInput && bioInput.value.trim()) || '';
        if (typeof localStorage !== 'undefined') {
            if (name) localStorage.setItem(PROFILE_NAME_KEY, name);
            else localStorage.removeItem(PROFILE_NAME_KEY);
            if (bio) localStorage.setItem(PROFILE_BIO_KEY, bio);
            else localStorage.removeItem(PROFILE_BIO_KEY);
        }
        updateProfileUI();
        closeProfileEditModal();
    };

    // Assign to window
    window.openSettings = openSettings;
    window.closeSettings = closeSettings;
    window.showMyProfile = showMyProfile;
    window.closeProfilePanel = closeProfilePanel;
    window.openProfileEditModal = openProfileEditModal;
    window.closeProfileEditModal = closeProfileEditModal;
    window.saveProfileEdit = saveProfileEdit;

    return { updateProfileUI, loadProfileAndCheckIns, getDisplayName, getCurrentDisplayName, addXp, updateReferralUI };
}
