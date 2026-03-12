/**
 * Desquehacerados - Application logic (orchestrator)
 */
import { callGemini as callGeminiApi } from './gemini.js';
import { state, setState } from './state.js';
import { supabase, getSupabaseUrl, hasValidSupabaseConfig } from './supabase.js';
import { initAuth } from './auth.js';
import { initMap, updateMarkers } from './map.js';
import { initPosts, POINTS_PER_CHECK_IN, XP_TO_LEVEL } from './posts.js';
import { initChat } from './chat.js';
import { initProfile, PROFILE_PHOTO_KEY } from './profile.js';
import {
    showToast,
    debounce,
    distanceInMeters,
    focusTrap,
    fireConfetti,
    getSaludoMexicano,
    initTheme,
    applyTheme,
    getStoredTheme,
    setStoredTheme,
    refreshSettingsUI,
    getNotificationsEnabled,
    setNotificationsEnabled,
    getShowLocation,
    setShowLocation,
    ONBOARDING_KEY
} from './utils.js';

const supabaseUrl = getSupabaseUrl();
const geminiApiKey = (typeof window !== 'undefined' && window.__gemini_api_key) || '';

// Config banner at start
if (!hasValidSupabaseConfig()) {
    const banner = document.createElement('div');
    banner.id = 'config-banner';
    banner.className = 'fixed top-0 left-0 right-0 z-[900] p-3 bg-amber-100 dark:bg-amber-900/50 border-b border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 text-xs font-bold text-center';
    banner.textContent = 'Configura supabase-config.js con tu proyecto Supabase. Sin configuración, la app funciona en modo demo.';
    document.body.prepend(banner);
}

// Constants (app-specific)
const STORIES_24H_MS = 24 * 60 * 60 * 1000;
const CHECK_IN_RADIUS_M = 150;
const XP_CHECK_IN = 10;
const XP_REFERRAL = 25;

// --- Helpers ---
function xpToLevel(xp) { return Math.min(99, 1 + Math.floor((xp || 0) / XP_TO_LEVEL)); }

async function fetchStories() {
    const since = new Date(Date.now() - STORIES_24H_MS).toISOString();
    const { data: rows } = await supabase.from('stories').select('id, user_id, media_url, media_type, created_at').gte('created_at', since).order('created_at', { ascending: false });
    const byUser = new Map();
    (rows || []).forEach((s) => {
        if (!byUser.has(s.user_id)) byUser.set(s.user_id, []);
        byUser.get(s.user_id).push(s);
    });
    setState({ stories: Array.from(byUser.entries()).map(([uid, list]) => ({ user_id: uid, stories: list })) });
    renderStories();
}

function renderStories() {
    const container = document.getElementById('stories-list');
    if (!container) return;
    container.innerHTML = '';
    (state.stories || []).forEach(({ user_id, stories }) => {
        const s = stories[0];
        const circle = document.createElement('button');
        circle.type = 'button';
        circle.className = 'shrink-0 w-14 h-14 rounded-full bg-gradient-to-br from-brand to-vibe border-2 border-white shadow flex items-center justify-center text-white font-black text-lg';
        circle.textContent = (s.user_id === state.user?.id ? 'Tú' : (s.user_id.slice(0, 1).toUpperCase()));
        circle.addEventListener('click', () => openStoryViewer(stories));
        container.appendChild(circle);
    });
}

function openStoryViewer(stories) {
    const modal = document.getElementById('story-viewer-modal');
    const content = document.getElementById('story-viewer-content');
    if (!modal || !content) return;
    content.innerHTML = '';
    const s = stories[0];
    if (s.media_type === 'video') {
        const vid = document.createElement('video');
        vid.src = s.media_url;
        vid.controls = true;
        vid.autoplay = true;
        vid.className = 'max-w-full max-h-[85vh] rounded-lg';
        content.appendChild(vid);
    } else {
        const img = document.createElement('img');
        img.src = s.media_url;
        img.alt = 'Story';
        img.className = 'max-w-full max-h-[85vh] object-contain rounded-lg';
        content.appendChild(img);
    }
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.setAttribute('aria-hidden', 'false');
    if (window._storyViewerRelease) window._storyViewerRelease();
    window._storyViewerRelease = focusTrap(modal);
}

function closeStoryViewer() {
    const modal = document.getElementById('story-viewer-modal');
    if (modal) {
        if (window._storyViewerRelease) { window._storyViewerRelease(); window._storyViewerRelease = null; }
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        modal.setAttribute('aria-hidden', 'true');
    }
}

async function updateReferralUI() {
    const countEl = document.getElementById('profile-referral-count');
    if (!countEl || !state.user?.id) return;
    try {
        const { count } = await supabase.from('referrals').select('*', { count: 'exact', head: true }).eq('referrer_id', state.user.id);
        countEl.textContent = (count ?? 0) + ' referidos';
    } catch (_) { countEl.textContent = '0 referidos'; }
}

async function handleReferralParam() {
    const params = new URLSearchParams(window.location.search);
    const refId = params.get('ref');
    if (!refId || !state.user || refId === state.user.id) return;
    try {
        const { error } = await supabase.from('referrals').insert({ referrer_id: refId, referred_id: state.user.id });
        if (error) return;
        const { data: refProfile } = await supabase.from('profiles').select('xp').eq('id', refId).single();
        const newXp = (refProfile?.xp ?? 0) + XP_REFERRAL;
        await supabase.from('profiles').update({ xp: newXp, level: xpToLevel(newXp), updated_at: new Date().toISOString() }).eq('id', refId);
        window.history.replaceState({}, '', window.location.pathname || '/');
    } catch (_) {}
}

window.confirmCheckIn = async (postId, planLat, planLng) => {
    if (!state.user?.id || state.checkIns.has(postId)) return;
    return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                const lat = pos.coords.latitude;
                const lng = pos.coords.longitude;
                const dist = distanceInMeters(lat, lng, planLat, planLng);
                if (dist > CHECK_IN_RADIUS_M) {
                    const msg = dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m';
                    showToast('Acércate más al lugar. Estás a ' + msg, { duration: 5000 });
                    resolve();
                    return;
                }
                try {
                    const { error: insertErr } = await supabase.from('check_ins').insert({ user_id: state.user.id, post_id: postId });
                    if (insertErr) throw insertErr;
                    const { data: profile } = await supabase.from('profiles').select('vibe_points, xp').eq('id', state.user.id).single();
                    const newPoints = (profile?.vibe_points ?? 0) + POINTS_PER_CHECK_IN;
                    const newXp = (profile?.xp ?? state.xp) + XP_CHECK_IN;
                    const newLevel = xpToLevel(newXp);
                    await supabase.from('profiles').update({ vibe_points: newPoints, xp: newXp, level: newLevel, updated_at: new Date().toISOString() }).eq('id', state.user.id);
                    state.checkIns.add(postId);
                    setState({ vibePoints: newPoints, xp: newXp, level: newLevel });
                    updateProfileUI();
                    renderPosts();
                } catch (e) {
                    console.error('confirmCheckIn', e);
                    showToast('No se pudo confirmar. Revisa que existan las tablas profiles y check_ins en Supabase.', { duration: 5000 });
                }
                resolve();
            },
            () => { showToast('No se pudo obtener tu ubicación.', { duration: 5000 }); resolve(); },
            { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
        );
    });
};

async function callGemini(prompt, systemInstruction) {
    return callGeminiApi(supabase, supabaseUrl, geminiApiKey, prompt, systemInstruction);
}

window.generatePlanMagic = async () => {
    const userInput = document.getElementById('ai-plan-input')?.value?.trim();
    const canCallGemini = geminiApiKey || (supabaseUrl && !supabaseUrl.includes('placeholder'));
    if (!userInput || !canCallGemini) return;
    const btn = document.getElementById('ai-magic-btn');
    if (btn) { btn.textContent = '✨ PENSANDO...'; btn.classList.add('ai-loading'); }
    try {
        const res = await callGemini(
            `Deseo: "${userInput}". Genera JSON: {"titulo": "fun title", "categoria": "Comida|Deporte|Fiesta|Café / Chill|Lo que sea"}. Solo JSON.`,
            'Eres un asistente de eventos.'
        );
        const raw = (res || '').replace(/```json|```/g, '').trim();
        const data = JSON.parse(raw);
        const titleEl = document.getElementById('post-title');
        const prefEl = document.getElementById('input-preference');
        const fieldTitle = document.getElementById('field-title');
        if (data.titulo && titleEl) titleEl.value = data.titulo;
        if (data.categoria && prefEl) prefEl.value = data.categoria;
        if (fieldTitle) fieldTitle.classList.remove('hidden');
    } catch (e) { console.error(e); }
    finally { if (btn) { btn.textContent = '✨ Magia IA'; btn.classList.remove('ai-loading'); } }
};

window.generateChatSummary = async () => {
    if (!state.chatPostId || !state.chatMessages?.length) return;
    const canCallGemini = geminiApiKey || (supabaseUrl && !supabaseUrl.includes('placeholder'));
    if (!canCallGemini) return;
    const box = document.getElementById('ai-summary-box');
    if (!box) return;
    box.classList.remove('hidden');
    box.textContent = 'IA analizando...';
    try {
        const text = state.chatMessages.slice(-10).map(m => `${m.author_name || 'Anónimo'}: ${m.text || ''}`).join('\n');
        const summary = await callGemini(`Resume este chat en 1 frase de máximo 15 palabras: ${text}`, 'Eres un resumidor cool.');
        box.textContent = summary ? `✨ IA dice: ${summary}` : 'No pude resumir 🥱';
    } catch (e) { box.textContent = 'No pude resumir 🥱'; }
};

window.generateIcebreakers = async (type) => {
    const cont = document.getElementById('ai-icebreaker-container');
    if (!cont) return;
    cont.innerHTML = '';
    const loading = document.createElement('span');
    loading.className = 'text-[9px] font-bold text-gray-400';
    loading.textContent = '✨ IA buscando...';
    cont.appendChild(loading);
    const canCallGemini = geminiApiKey || (supabaseUrl && !supabaseUrl.includes('placeholder'));
    if (!canCallGemini) { loading.textContent = ''; return; }
    try {
        const res = await callGemini(`3 frases cortas de rompehielos para un plan de ${type || 'quedar'}, separadas por comas.`, 'Asistente social.');
        const ideas = (res || '').split(',').map(i => i.trim()).filter(Boolean);
        cont.innerHTML = '';
        const input = document.getElementById('chat-input');
        ideas.forEach(idea => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'shrink-0 bg-white border px-3 py-1.5 rounded-full text-[10px] font-black text-gray-600 hover:bg-brand hover:text-white transition-all';
            b.textContent = idea;
            b.addEventListener('click', () => { if (input) { input.value = idea; input.focus(); } });
            cont.appendChild(b);
        });
    } catch (e) { cont.innerHTML = ''; }
};

window.toggleFormFields = () => {
    const isProposal = document.querySelector('input[name="postType"]:checked')?.value === 'proposal';
    const fieldTitle = document.getElementById('field-title');
    if (fieldTitle) fieldTitle.classList.toggle('hidden', !isProposal);
};

// --- MODULE INIT ---
const profile = initProfile({ xpToLevel });
const { updateProfileUI, loadProfileAndCheckIns } = profile;
const posts = initPosts({
    getCurrentDisplayName: profile.getCurrentDisplayName,
    addXp: profile.addXp,
    updateProfileUI: profile.updateProfileUI,
    fetchStories
});
const { renderPosts, subscribeToData, getFilteredPosts: getFilteredPostsFromPosts } = posts;
initChat({
    getFilteredPosts: posts.getFilteredPosts,
    showToast,
    getCurrentDisplayName: profile.getCurrentDisplayName
});
initAuth(supabase, {
    hasValidConfig: hasValidSupabaseConfig,
    updateProfileUI: profile.updateProfileUI,
    initMap,
    subscribeToData,
    loadProfileAndCheckIns: profile.loadProfileAndCheckIns,
    handleReferralParam
});

window.switchMobileTab = (tab) => {
    ['list', 'map', 'chat', 'profile'].forEach(t => {
        const btn = document.getElementById('tab-' + t);
        if (btn) {
            btn.classList.toggle('active', t === tab);
            btn.setAttribute('aria-current', t === tab ? 'page' : null);
        }
    });
    if (window.innerWidth < 768) {
        const listView = document.getElementById('list-view');
        const mapView = document.getElementById('map-view');
        const profileView = document.getElementById('profile-view');
        const handle = document.getElementById('mobile-drawer-handle');
        if (tab === 'list') {
            if (mapView) mapView.style.display = 'block';
            if (listView) { listView.style.display = 'flex'; listView.classList.add('drawer-mobile', 'drawer-collapsed'); }
            if (handle) handle.classList.remove('hidden');
        } else {
            if (listView) { listView.style.display = 'none'; listView.classList.remove('drawer-mobile', 'drawer-collapsed', 'drawer-expanded'); }
            if (handle) handle.classList.add('hidden');
            if (mapView) mapView.style.display = tab === 'map' ? 'block' : 'none';
        }
        if (profileView) {
            if (tab === 'profile') { profileView.classList.add('profile-visible'); profileView.style.display = 'flex'; if (mapView) mapView.style.display = 'none'; }
            else { profileView.classList.remove('profile-visible'); profileView.style.display = 'none'; if (tab === 'map' && mapView) mapView.style.display = 'block'; }
        }
    } else {
        const listView = document.getElementById('list-view');
        const mapView = document.getElementById('map-view');
        const profileView = document.getElementById('profile-view');
        if (listView) listView.style.display = tab === 'list' ? 'flex' : 'none';
        if (mapView) mapView.style.display = tab === 'map' ? 'block' : 'none';
        if (profileView) {
            if (tab === 'profile') { profileView.classList.add('profile-visible'); profileView.style.display = 'flex'; }
            else { profileView.classList.remove('profile-visible'); profileView.style.display = 'none'; }
        }
    }
    if (tab === 'map' && state.map) setTimeout(() => state.map.invalidateSize(), 100);
    if (tab === 'chat') window.toggleChat(true);
    if (tab === 'profile') window.showMyProfile();
};

window.panToMap = (lat, lng) => {
    if (window.innerWidth < 768) window.switchMobileTab('map');
    if (state.map) state.map.setView([lat, lng], 16, { animate: true });
};

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const out = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) out[i] = rawData.charCodeAt(i);
    return out;
}

function setupEventListeners() {
    const byId = (id) => document.getElementById(id);
    byId('tab-login')?.addEventListener('click', () => window.switchAuthMode('login'));
    byId('tab-signup')?.addEventListener('click', () => window.switchAuthMode('signup'));
    byId('auth-submit-btn')?.addEventListener('click', (e) => { e.preventDefault(); window.handleAuthSubmit(e); });
    byId('auth-form')?.addEventListener('submit', (e) => { e.preventDefault(); window.handleAuthSubmit(e); });
    byId('google-signin-btn')?.addEventListener('click', () => window.signInWithGoogle());
    byId('auth-anon-btn')?.addEventListener('click', () => window.signInAnonymously());
    byId('header-login-btn')?.addEventListener('click', () => { const ls = document.getElementById('login-screen'); const app = document.getElementById('app-interface'); if (ls) { ls.style.display = 'flex'; ls.style.opacity = '1'; } if (app) app.style.display = 'none'; });
    byId('header-logout-btn')?.addEventListener('click', () => window.handleLogout());
    byId('user-avatar-initial')?.addEventListener('click', () => window.showMyProfile());
    byId('user-vibe-score')?.addEventListener('click', () => window.showMyProfile());
    byId('user-display-name')?.addEventListener('click', () => window.showMyProfile());
    byId('header-logo')?.addEventListener('click', () => window.location.reload());
    byId('mobile-header-logo')?.addEventListener('click', () => window.location.reload());
    byId('mobile-vibe-score')?.addEventListener('click', () => window.showMyProfile());
    byId('open-post-btn')?.addEventListener('click', () => window.openPostModal());
    byId('open-post-btn-sidebar')?.addEventListener('click', () => window.openPostModal());
    byId('open-post-btn-fab')?.addEventListener('click', () => window.openPostModal());
    byId('locate-me-btn')?.addEventListener('click', () => { if (state.map) state.map.setView([state.location.lat, state.location.lng], 15, { animate: true }); });
    byId('btn-filter-all')?.addEventListener('click', () => window.filterPosts('all'));
    byId('btn-filter-mine')?.addEventListener('click', () => window.filterPosts('mine'));
    byId('btn-filter-proposal')?.addEventListener('click', () => window.filterPosts('proposal'));
    byId('btn-filter-free')?.addEventListener('click', () => window.filterPosts('free'));
    byId('btn-filter-urgent')?.addEventListener('click', () => window.toggleUrgencyFilter());
    byId('btn-destiny')?.addEventListener('click', () => window.pickRandomPlan());
    byId('tab-list')?.addEventListener('click', () => window.switchMobileTab('list'));
    byId('tab-map')?.addEventListener('click', () => window.switchMobileTab('map'));
    byId('tab-chat')?.addEventListener('click', () => window.switchMobileTab('chat'));
    byId('tab-profile')?.addEventListener('click', () => window.switchMobileTab('profile'));
    byId('search-plans')?.addEventListener('input', debounce((e) => { setState({ searchQuery: e.target?.value || '' }); renderPosts(); updateMarkers(getFilteredPostsFromPosts()); }, 280));
    (function initDrawerMobile() {
        const handle = document.getElementById('mobile-drawer-handle');
        const listView = document.getElementById('list-view');
        if (!handle || !listView) return;
        let startY = 0, startExpanded = false;
        const toggleDrawer = () => {
            if (!listView.classList.contains('drawer-mobile')) return;
            const expanded = listView.classList.contains('drawer-expanded');
            listView.classList.toggle('drawer-collapsed', expanded);
            listView.classList.toggle('drawer-expanded', !expanded);
        };
        handle.addEventListener('click', (e) => { e.preventDefault(); toggleDrawer(); });
        handle.addEventListener('touchstart', (e) => { startY = e.touches[0].clientY; startExpanded = listView.classList.contains('drawer-expanded'); }, { passive: true });
        handle.addEventListener('touchmove', (e) => { e.preventDefault(); }, { passive: false });
        handle.addEventListener('touchend', (e) => {
            const endY = e.changedTouches[0].clientY;
            const dy = startY - endY;
            if (Math.abs(dy) > 40) {
                if (dy > 0) { listView.classList.add('drawer-expanded'); listView.classList.remove('drawer-collapsed'); }
                else { listView.classList.add('drawer-collapsed'); listView.classList.remove('drawer-expanded'); }
            }
        }, { passive: true });
    })();
    byId('profile-header-settings')?.addEventListener('click', () => window.openSettings());
    byId('profile-header-share')?.addEventListener('click', () => {
        const url = window.location.origin + (window.location.pathname || '');
        if (navigator.share) navigator.share({ title: 'Desquehacerados', url }).catch(() => { navigator.clipboard?.writeText(url).then(() => showToast('Enlace copiado.')); });
        else navigator.clipboard?.writeText(url).then(() => showToast('Enlace copiado.')).catch(() => showToast('Enlace: ' + url, { duration: 5000 }));
    });
    byId('profile-settings-btn')?.addEventListener('click', () => window.openSettings());
    byId('profile-logout-btn')?.addEventListener('click', () => window.handleLogout());
    byId('profile-edit-btn')?.addEventListener('click', () => window.openProfileEditModal());
    byId('profile-avatar-edit')?.addEventListener('click', (e) => { e.stopPropagation(); document.getElementById('profile-photo-input')?.click(); });
    byId('profile-copy-ref-link')?.addEventListener('click', () => {
        if (!state.user?.id) return;
        const url = window.location.origin + (window.location.pathname || '/') + '?ref=' + encodeURIComponent(state.user.id);
        navigator.clipboard?.writeText(url).then(() => showToast('Link copiado. Compártelo con tus amigos.')).catch(() => showToast('Link: ' + url, { duration: 5000 }));
    });
    byId('stories-add-btn')?.addEventListener('click', () => document.getElementById('stories-file-input')?.click());
    (function initOnboarding() {
        if (typeof localStorage !== 'undefined' && localStorage.getItem(ONBOARDING_KEY)) return;
        const overlay = document.getElementById('onboarding-overlay');
        const steps = [1, 2, 3];
        let current = 0;
        const show = () => {
            steps.forEach((i) => document.getElementById('onboarding-step-' + i)?.classList.toggle('hidden', i !== steps[current]));
            const nextBtn = document.getElementById('onboarding-next');
            if (nextBtn) nextBtn.textContent = current === steps.length - 1 ? 'Entendido' : 'Siguiente';
        };
        const close = () => {
            overlay?.classList.add('hidden');
            overlay?.classList.remove('flex');
            try { localStorage.setItem(ONBOARDING_KEY, '1'); } catch (_) {}
        };
        byId('onboarding-skip')?.addEventListener('click', close);
        byId('onboarding-next')?.addEventListener('click', () => {
            if (current < steps.length - 1) { current++; show(); } else close();
        });
        setTimeout(() => {
            if (overlay && !localStorage.getItem(ONBOARDING_KEY)) {
                overlay.classList.remove('hidden');
                overlay.classList.add('flex');
                show();
            }
        }, 800);
    })();
    byId('story-viewer-close')?.addEventListener('click', () => closeStoryViewer());
    document.getElementById('story-viewer-modal')?.addEventListener('click', (e) => { if (e.target.id === 'story-viewer-modal') closeStoryViewer(); });
    byId('stories-file-input')?.addEventListener('change', async function() {
        const file = this.files?.[0];
        this.value = '';
        if (!file || !state.user?.id) return;
        const isVideo = file.type.startsWith('video/');
        const ext = file.name.split('.').pop() || (isVideo ? 'mp4' : 'jpg');
        const path = state.user.id + '/' + Date.now() + '.' + ext;
        try {
            const { error: upErr } = await supabase.storage.from('stories').upload(path, file, { upsert: false });
            if (upErr) throw upErr;
            const { data: urlData } = supabase.storage.from('stories').getPublicUrl(path);
            const mediaUrl = urlData?.publicUrl || '';
            await supabase.from('stories').insert({ user_id: state.user.id, media_url: mediaUrl, media_type: isVideo ? 'video' : 'image' });
            await fetchStories();
        } catch (e) {
            console.warn('Story upload failed', e);
            showToast('No se pudo subir la story. Crea el bucket "stories" en Supabase Storage.', { duration: 5000 });
        }
    });
    byId('profile-panel-header-settings')?.addEventListener('click', () => window.openSettings());
    byId('profile-panel-header-share')?.addEventListener('click', () => {
        const url = window.location.origin + (window.location.pathname || '');
        if (navigator.share) navigator.share({ title: 'Desquehacerados', url }).catch(() => { navigator.clipboard?.writeText(url).then(() => showToast('Enlace copiado.')); });
        else navigator.clipboard?.writeText(url).then(() => showToast('Enlace copiado.')).catch(() => showToast('Enlace: ' + url, { duration: 5000 }));
    });
    byId('profile-panel-settings-btn')?.addEventListener('click', () => window.openSettings());
    byId('profile-panel-logout-btn')?.addEventListener('click', () => window.handleLogout());
    byId('profile-panel-edit-btn')?.addEventListener('click', () => window.openProfileEditModal());
    byId('profile-panel-avatar-edit')?.addEventListener('click', (e) => { e.stopPropagation(); document.getElementById('profile-photo-input')?.click(); });
    byId('profile-panel-close')?.addEventListener('click', () => window.closeProfilePanel());
    document.getElementById('profile-panel-desktop')?.addEventListener('click', (e) => { if (e.target.id === 'profile-panel-desktop') window.closeProfilePanel(); });
    byId('profile-photo-input')?.addEventListener('change', async function() {
        const file = this.files && this.files[0];
        if (!file || !file.type.startsWith('image/')) return;
        const ext = (file.name.split('.').pop()?.toLowerCase() || (file.type === 'image/png' ? 'png' : 'jpg')).replace(/[^a-z0-9]/gi, '') || 'jpg';
        const path = state.user?.id ? `${state.user.id}/avatar.${ext}` : null;
        if (path && supabase) {
            try {
                const { error: upErr } = await supabase.storage.from('avatars').upload(path, file, { upsert: true });
                if (upErr) throw upErr;
                const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
                const publicUrl = urlData?.publicUrl || '';
                const { error: upProfileErr } = await supabase.from('profiles').upsert({ id: state.user.id, avatar_url: publicUrl, vibe_points: state.vibePoints, updated_at: new Date().toISOString() }, { onConflict: 'id' });
                if (upProfileErr) throw upProfileErr;
                setState({ profileAvatarUrl: publicUrl });
                try { localStorage.removeItem(PROFILE_PHOTO_KEY); } catch (_) {}
                updateProfileUI();
            } catch (err) {
                console.warn('Avatar upload failed', err);
                if (!state.user?.id) {
                    const reader = new FileReader();
                    reader.onload = () => { try { localStorage.setItem(PROFILE_PHOTO_KEY, reader.result); } catch (e) {} updateProfileUI(); };
                    reader.readAsDataURL(file);
                } else {
                    showToast('No se pudo guardar la foto. Revisa la conexión e inténtalo de nuevo.', { duration: 5000 });
                }
            }
        } else {
            const reader = new FileReader();
            reader.onload = () => {
                try { localStorage.setItem(PROFILE_PHOTO_KEY, reader.result); } catch (err) { return; }
                setState({ profileAvatarUrl: reader.result });
                updateProfileUI();
            };
            reader.readAsDataURL(file);
        }
        this.value = '';
    });
    byId('profile-edit-cancel')?.addEventListener('click', () => window.closeProfileEditModal());
    byId('profile-edit-save')?.addEventListener('click', () => window.saveProfileEdit());
    const profileEditModal = byId('profile-edit-modal');
    if (profileEditModal) profileEditModal.addEventListener('click', (e) => { if (e.target === profileEditModal) window.closeProfileEditModal(); });
    byId('settings-back-btn')?.addEventListener('click', () => window.closeSettings());
    byId('settings-share-btn')?.addEventListener('click', () => {
        const url = window.location.origin + (window.location.pathname || '');
        const title = 'Desquehacerados';
        if (navigator.share) navigator.share({ title, url }).catch(() => { navigator.clipboard?.writeText(url).then(() => showToast('Enlace copiado.')); });
        else navigator.clipboard?.writeText(url).then(() => showToast('Enlace copiado.')).catch(() => showToast('Enlace: ' + url, { duration: 5000 }));
    });
    byId('settings-logout-btn')?.addEventListener('click', () => window.handleLogout());
    byId('settings-help-center')?.addEventListener('click', (e) => { e.preventDefault(); showToast('Centro de ayuda próximamente.'); });
    byId('settings-terms')?.addEventListener('click', (e) => { e.preventDefault(); showToast('Términos de uso próximamente.'); });
    byId('settings-privacy')?.addEventListener('click', (e) => { e.preventDefault(); showToast('Política de privacidad próximamente.'); });
    byId('settings-change-password')?.addEventListener('click', async () => {
        if (!state.user?.email) { showToast('No hay email asociado a tu cuenta.', { duration: 5000 }); return; }
        try {
            await supabase.auth.resetPasswordForEmail(state.user.email, { redirectTo: window.location.origin + window.location.pathname });
            showToast('Revisa tu correo para el enlace de restablecer contraseña.');
        } catch (e) { showToast(e?.message || 'Error al enviar el correo.', { duration: 5000 }); }
    });
    document.querySelectorAll('input[name="theme"]').forEach((radio) => {
        radio.addEventListener('change', () => { setStoredTheme(radio.value); applyTheme(); });
    });
    byId('settings-notifications')?.addEventListener('change', async (e) => {
        const enabled = e.target.checked;
        setNotificationsEnabled(enabled);
        if (enabled) await window.requestPushPermission?.();
    });
    byId('settings-show-location')?.addEventListener('change', (e) => setShowLocation(e.target.checked));
    byId('edit-plan-cancel')?.addEventListener('click', () => {
        const modal = document.getElementById('edit-plan-modal');
        if (modal) {
            if (window._editPlanRelease) { window._editPlanRelease(); window._editPlanRelease = null; }
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
    });
    byId('edit-plan-save')?.addEventListener('click', async () => {
        const id = document.getElementById('edit-plan-id')?.value;
        if (!id || !state.user) return;
        const title = document.getElementById('edit-plan-title')?.value?.trim() || '';
        const location_name = document.getElementById('edit-plan-location')?.value?.trim() || '';
        const preference = document.getElementById('edit-plan-preference')?.value || 'Lo que sea';
        const time = document.getElementById('edit-plan-time')?.value || '';
        try {
            const { error } = await supabase.from('posts').update({ title, location_name, preference, time }).eq('id', id).eq('author_id', state.user.id);
            if (error) throw error;
            const idx = state.posts.findIndex(p => p.id === id);
            if (idx >= 0) state.posts[idx] = { ...state.posts[idx], title, location_name, preference, time };
            renderPosts();
            updateMarkers(getFilteredPostsFromPosts());
            const editModal = document.getElementById('edit-plan-modal');
            if (editModal) {
                if (window._editPlanRelease) { window._editPlanRelease(); window._editPlanRelease = null; }
                editModal.classList.add('hidden');
                editModal.classList.remove('flex');
            }
        } catch (err) { console.error(err); showToast('No se pudo guardar.', { duration: 5000 }); }
    });
    byId('post-form')?.addEventListener('submit', (ev) => window.submitPost(ev));
    byId('close-post-btn')?.addEventListener('click', () => window.closePostModal());
    byId('close-post-btn-top')?.addEventListener('click', () => window.closePostModal());
    byId('post-use-my-location')?.addEventListener('click', () => {
        const locInput = document.getElementById('post-location');
        if (!locInput) return;
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (pos) => { setState({ location: { lat: pos.coords.latitude, lng: pos.coords.longitude } }); locInput.value = 'Aquí'; locInput.focus(); },
                () => { if (locInput) locInput.placeholder = 'Activa la ubicación o escribe un lugar'; },
                { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
            );
        } else { locInput.value = 'Aquí'; locInput.placeholder = 'Escribe un lugar'; }
    });
    byId('chat-close-btn')?.addEventListener('click', () => window.toggleChat(false));
    byId('chat-form')?.addEventListener('submit', (ev) => { ev.preventDefault(); window.sendMessage(ev); });
    byId('ai-magic-btn')?.addEventListener('click', () => window.generatePlanMagic());
    byId('ai-summary-btn')?.addEventListener('click', () => window.generateChatSummary());
    document.querySelectorAll('input[name="postType"]').forEach((radio) => {
        radio.addEventListener('change', () => window.toggleFormFields());
    });
    const postModal = byId('post-modal');
    if (postModal) postModal.addEventListener('click', (ev) => { if (ev.target === postModal) window.closePostModal(); });
}

// --- INIT ---
setupEventListeners();
initTheme();
if (window.innerWidth < 768) window.switchMobileTab('list');

const loginScreen = document.getElementById('login-screen');
const appInterface = document.getElementById('app-interface');
if (loginScreen) loginScreen.style.display = 'none';
if (appInterface) { appInterface.style.display = 'flex'; appInterface.style.opacity = '1'; }

requestAnimationFrame(() => { initMap(); });

(async () => {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
            setState({ user: session.user });
            document.getElementById('logged-out-ui')?.classList.add('hidden');
            document.getElementById('logged-in-ui')?.classList.remove('hidden');
            document.getElementById('mobile-vibe-score')?.classList.remove('hidden');
            await loadProfileAndCheckIns();
            await handleReferralParam();
            updateProfileUI();
            await subscribeToData();
        } else {
            await subscribeToData();
        }
    } catch (err) {
        console.error('Session/init error:', err);
        await subscribeToData().catch(() => {});
    }
})();

function updateOfflineIndicator() {
    const container = document.getElementById('toast-container');
    const banner = document.getElementById('offline-banner');
    const offline = !navigator.onLine;
    if (container) {
        let el = document.getElementById('offline-toast');
        if (offline && !el) {
            el = document.createElement('div');
            el.id = 'offline-toast';
            el.className = 'toast offline';
            el.textContent = 'Sin conexión. Se muestran planes demo.';
            container.appendChild(el);
        } else if (!offline && el) el.remove();
    }
    if (banner) banner.classList.toggle('hidden', !offline);
    if (banner) banner.classList.toggle('flex', offline);
}
window.addEventListener('online', updateOfflineIndicator);
window.addEventListener('offline', updateOfflineIndicator);
updateOfflineIndicator();

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
}

let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    document.getElementById('pwa-install-banner')?.classList.remove('hidden');
});
window.installPWA = () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(() => { deferredPrompt = null; });
    document.getElementById('pwa-install-banner')?.classList.add('hidden');
};

window.requestPushPermission = async () => {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return false;
    const vapidKey = (typeof window !== 'undefined' && window.__vapid_public_key) || null;
    if (!vapidKey) { console.warn('Push: añade __vapid_public_key en supabase-config.js'); return false; }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready;
    try {
        const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidKey)
        });
        const endpoint = sub.endpoint;
        const p256dh = btoa(String.fromCharCode.apply(null, new Uint8Array(sub.getKey('p256dh') || [])));
        const auth = btoa(String.fromCharCode.apply(null, new Uint8Array(sub.getKey('auth') || [])));
        if (state.user?.id && endpoint) {
            const { error } = await supabase.from('push_subscriptions').upsert(
                { user_id: state.user.id, endpoint, p256dh, auth },
                { onConflict: 'user_id,endpoint' }
            );
            if (error) throw error;
        }
    } catch (err) {
        console.error('Push subscription failed', err);
        return false;
    }
    return true;
};
