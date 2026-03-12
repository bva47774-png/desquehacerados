/**
 * Posts module - plans, filtering, CRUD, subscriptions
 */
import { state, setState } from './state.js';
import { supabase } from './supabase.js';
import { showToast, distanceInMeters, fireConfetti, focusTrap } from './utils.js';
import { updateMarkers } from './map.js';

// Constants
export const SEED_POSTS = [
    { id: 'seed-1', title: 'Tacos al pastor', location_name: 'Centro', lat: 29.092, lng: -110.958, author_name: 'La Jefa', type: 'proposal', preference: 'Comida', time: '20:00', created_at: new Date(Date.now() - 30 * 60 * 1000).toISOString() },
    { id: 'seed-2', title: 'Café y charla', location_name: 'Plaza Zaragoza', lat: 29.087, lng: -110.965, author_name: 'Carlos', type: 'proposal', preference: 'Café / Chill', time: '18:30', created_at: new Date(Date.now() - 45 * 60 * 1000).toISOString() },
    { id: 'seed-3', title: '🥱 Libre', location_name: 'Colonia Pitic', lat: 29.095, lng: -110.955, author_name: 'Ana', type: 'free', preference: 'Lo que sea', time: '19:00', created_at: new Date(Date.now() - 15 * 60 * 1000).toISOString() }
];
export const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
/** Default expiry in minutes when not set (4h). */
export const DEFAULT_EXPIRES_MINUTES = 240;
export const POINTS_PER_CHECK_IN = 10;
export const XP_CREATE_PLAN = 15;
export const XP_JOIN_PLAN = 5;
export const XP_TO_LEVEL = 100;

// Helpers
const isSoon = (timeStr) => {
    if (!timeStr) return false;
    const now = new Date();
    const [h, m] = String(timeStr).split(':');
    const target = new Date(); target.setHours(parseInt(h, 10) || 0, parseInt(m, 10) || 0, 0);
    const diff = (target - now) / 60000;
    return diff > 0 && diff <= 120;
};

export const getFilteredPosts = () => {
    const q = (state.searchQuery || '').trim().toLowerCase();
    return (state.posts || []).filter(p => {
        if (state.filter === 'mine') { if (!state.user || !state.participation.has(p.id)) return false; }
        else if (state.filter !== 'all' && p.type !== state.filter) return false;
        if (state.urgentOnly && !isSoon(p.time)) return false;
        if (q) {
            const text = [(p.title || ''), (p.location_name || ''), (p.preference || ''), (p.author_name || '')].join(' ').toLowerCase();
            if (!text.includes(q)) return false;
        }
        return true;
    });
};

// XSS: User content (title, author_name, etc.) must use textContent; innerHTML only for static SVG/emoji.
/** Expiry duration in ms for a post (from expires_in_minutes or default 4h). */
const getExpiryMs = (p) => {
    const mins = p.expires_in_minutes != null ? Number(p.expires_in_minutes) : DEFAULT_EXPIRES_MINUTES;
    return Math.max(60, mins) * 60 * 1000;
};
const isPostExpired = (p) => {
    const t = p.created_at;
    if (!t) return false;
    const ts = typeof t === 'string' ? new Date(t).getTime() : (t.getTime ? t.getTime() : 0);
    return (Date.now() - ts) > getExpiryMs(p);
};

export const formatCountdownHHMM = (mins) => {
    if (mins == null || mins < 0) return '';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h + ':' + String(m).padStart(2, '0');
};

export const getMinutesLeftUntilExpiry = (p) => {
    const t = p.created_at;
    if (!t) return null;
    const ts = typeof t === 'string' ? new Date(t).getTime() : (t.getTime ? t.getTime() : 0);
    const expiryMs = getExpiryMs(p);
    const elapsed = Date.now() - ts;
    if (elapsed >= expiryMs) return 0;
    return Math.max(0, Math.floor((expiryMs - elapsed) / 60000));
};

const getExpiryProgressPercent = (p) => {
    const t = p.created_at;
    if (!t) return 100;
    const ts = typeof t === 'string' ? new Date(t).getTime() : (t.getTime ? t.getTime() : 0);
    const expiryMs = getExpiryMs(p);
    const elapsed = Date.now() - ts;
    if (elapsed >= expiryMs) return 0;
    return Math.max(0, 100 - (elapsed / expiryMs) * 100);
};

/**
 * Initialize posts module with dependencies.
 * @param {Object} deps - { getCurrentDisplayName, addXp, updateProfileUI, fetchStories? }
 * @returns {{ getFilteredPosts, renderPosts, fetchParticipants, subscribeToData, applyPosts }}
 */
export function initPosts(deps) {
    const { getCurrentDisplayName, addXp, updateProfileUI, fetchStories } = deps || {};

    const applyPosts = (rows) => {
        setState({ posts: (rows || []).filter(p => !isPostExpired(p)) });
        renderPosts();
        updateMarkers(getFilteredPosts());
    };

    async function fetchParticipants() {
        const { data: rows, error } = await supabase.from('post_participants').select('post_id, user_id, display_name');
        if (error) {
            renderPosts();
            updateMarkers(getFilteredPosts());
            return;
        }
        const participantsByPost = {};
        const participation = new Set();
        (rows || []).forEach((r) => {
            if (!participantsByPost[r.post_id]) participantsByPost[r.post_id] = [];
            participantsByPost[r.post_id].push({ user_id: r.user_id, display_name: r.display_name || 'Anónimo' });
            if (state.user && r.user_id === state.user.id) participation.add(r.post_id);
        });
        setState({ participantsByPost, participation });
        renderPosts();
        updateMarkers(getFilteredPosts());
    }

    const subscribeToData = async () => {
        if (state.postsChannel) {
            supabase.removeChannel(state.postsChannel);
            setState({ postsChannel: null });
        }
        if (state.participantsChannel) {
            supabase.removeChannel(state.participantsChannel);
            setState({ participantsChannel: null });
        }

        let useSeed = false;
        try {
            const { data: initial, error } = await supabase.from('posts').select('*');
            if (!error && initial?.length) applyPosts(initial);
            else useSeed = true;
        } catch (_) { useSeed = true; }
        if (useSeed) applyPosts(SEED_POSTS);

        await fetchParticipants().catch(() => {});

        const channel = supabase
            .channel('posts-changes')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, async () => {
                const { data } = await supabase.from('posts').select('*');
                applyPosts(data);
            })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'post_participants' }, (payload) => {
                if ((payload?.eventType || payload?.event) === 'INSERT' && payload?.new && state.user) {
                    const post = state.posts.find(p => p.id === payload.new.post_id);
                    if (post && post.author_id === state.user.id && payload.new.user_id !== state.user.id) {
                        const name = payload.new.display_name || 'Alguien';
                        const title = post.title || post.preference || 'tu plan';
                        showToast('¡' + name + ' se apuntó a ' + title + '! 🔥');
                    }
                }
                fetchParticipants();
            })
            .subscribe();
        setState({ postsChannel: channel, participantsChannel: channel });
        if (fetchStories) await fetchStories().catch(() => {});
    };

    const renderPosts = () => {
        const container = document.getElementById('posts-container');
        if (!container) return;
        container.innerHTML = '';
        const filtered = getFilteredPosts();
        const currentIds = new Set(filtered.map(p => p.id));
        const newPostIds = new Set([...currentIds].filter(id => !state.knownPostIds.has(id)));
        if (!filtered.length) {
            setState({ knownPostIds: currentIds });
            const empty = document.createElement('div');
            empty.className = 'p-20 text-center opacity-30 font-black uppercase text-[10px] tracking-widest flex flex-col items-center gap-4';
            const icon = document.createElement('span');
            icon.className = 'text-4xl';
            icon.textContent = '🌵';
            empty.appendChild(icon);
            empty.appendChild(document.createTextNode('No hay señal social todavía'));
            container.appendChild(empty);
            return;
        }
        filtered.forEach((p) => {
            const urgent = isSoon(p.time);
            const isJoined = state.participation.has(p.id);
            const isNew = newPostIds.has(p.id);
            const participants = state.participantsByPost[p.id] || [];
            const count = participants.length;
            const distM = (p.lat != null && p.lng != null) ? distanceInMeters(state.location.lat, state.location.lng, p.lat, p.lng) : null;
            const distText = distM != null ? (distM >= 1000 ? (distM / 1000).toFixed(1) + ' km' : '< 1 km') : '';

            const card = document.createElement('div');
            card.className = 'post-card card-signal glass-surface p-6 rounded-3xl shadow-sm flex flex-col relative overflow-hidden cursor-pointer' + (urgent ? ' urgent-glow' : '') + (isNew ? ' plan-detected' : '');
            const top = document.createElement('div');
            top.className = 'flex justify-between items-start mb-4';
            const typeLabel = document.createElement('span');
            typeLabel.className = 'text-[9px] font-black uppercase tracking-widest ' + (p.type === 'proposal' ? 'text-brand' : 'text-blue-500');
            typeLabel.textContent = (p.type === 'free' ? '🥱 Libre' : '🎯 Plan');
            const timeLabel = document.createElement('span');
            timeLabel.className = 'bg-gray-50 px-2 py-1 rounded-lg text-[9px] font-black text-gray-500';
            timeLabel.textContent = p.time || '';
            top.appendChild(typeLabel);
            top.appendChild(timeLabel);
            card.appendChild(top);
            const titleEl = document.createElement('h4');
            titleEl.className = 'text-lg font-black text-gray-900 leading-tight mb-5';
            titleEl.textContent = (p.type === 'proposal' ? (p.title || 'Sin título') : 'Vibe: ' + (p.preference || ''));
            card.appendChild(titleEl);
            const meta = document.createElement('div');
            meta.className = 'flex items-center gap-2 text-[10px] font-black uppercase text-gray-400 flex-wrap';
            meta.appendChild(document.createTextNode('En ' + (p.location_name || 'Sin ubicación')));
            if (distText) {
                const distSpan = document.createElement('span');
                distSpan.textContent = ' · ' + distText;
                meta.appendChild(distSpan);
            }
            const minsLeft = getMinutesLeftUntilExpiry(p);
            if (urgent && minsLeft !== null && minsLeft <= 60) {
                const hotBadge = document.createElement('span');
                hotBadge.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 text-[9px] font-black uppercase mt-1';
                hotBadge.textContent = '🔥 En caliente';
                meta.appendChild(document.createElement('br'));
                meta.appendChild(hotBadge);
                const timerText = (minsLeft < 60 ? 'Empieza en ' + minsLeft + ' min' : 'Empieza en ' + Math.floor(minsLeft / 60) + 'h ' + (minsLeft % 60) + 'm') + (distText ? ' · ' + distText : '');
                const timerSpan = document.createElement('span');
                timerSpan.className = 'block text-brand font-black text-[10px] mt-0.5';
                timerSpan.textContent = timerText;
                meta.appendChild(timerSpan);
            } else if (minsLeft !== null && minsLeft <= 120) {
                const countdownTag = document.createElement('span');
                countdownTag.className = 'text-brand font-black countdown-display';
                countdownTag.textContent = ' · Se acaba en ' + formatCountdownHHMM(minsLeft);
                meta.appendChild(countdownTag);
            }
            card.appendChild(meta);
            if (count > 0) {
                const partLine = document.createElement('div');
                partLine.className = 'text-[10px] text-gray-500 font-bold mt-1 flex items-center gap-1 flex-wrap';
                partLine.textContent = count === 1 ? '1 se apuntó' : count + ' se apuntaron';
                const names = participants.map(x => x.display_name || 'Anónimo').slice(0, 5);
                if (names.length) {
                    const tip = document.createElement('span');
                    tip.className = 'text-gray-400 font-normal';
                    tip.textContent = ' · ' + names.join(', ') + (participants.length > 5 ? '...' : '');
                    partLine.appendChild(tip);
                }
                card.appendChild(partLine);
            }
            const progressPercent = getExpiryProgressPercent(p);
            const footer = document.createElement('div');
            footer.className = 'flex items-center justify-between mt-auto pt-4 border-t border-gray-100';
            const authorBlock = document.createElement('div');
            authorBlock.className = 'flex items-center gap-3';
            const authorName = (p.author_name || '?').trim();
            const avatar = document.createElement('div');
            avatar.className = 'w-8 h-8 rounded-xl bg-gray-900 text-white flex items-center justify-center text-[10px] font-black';
            avatar.textContent = authorName[0].toUpperCase();
            const authorSpan = document.createElement('span');
            authorSpan.className = 'text-[10px] font-black';
            authorSpan.textContent = authorName;
            authorBlock.appendChild(avatar);
            authorBlock.appendChild(authorSpan);
            const isAuthor = state.user && p.author_id === state.user.id;
            const shareBtn = document.createElement('button');
            shareBtn.type = 'button';
            shareBtn.className = 'p-2 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white transition-all flex items-center justify-center';
            shareBtn.setAttribute('aria-label', 'Compartir en WhatsApp');
            shareBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="w-5 h-5"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.865 9.865 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>';
            shareBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const title = (p.type === 'proposal' ? (p.title || 'Plan') : 'Vibe: ' + (p.preference || '')) + '';
                const loc = p.location_name || '';
                const url = window.location.origin + (window.location.pathname || '') + '?plan=' + encodeURIComponent(p.id);
                const text = 'Órale wey, súbete a este plan 🔥 ' + title + ' en ' + loc + '. ' + url;
                window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
            });
            if (isAuthor && !String(p.id).startsWith('seed-')) {
                const editBtn = document.createElement('button');
                editBtn.type = 'button';
                editBtn.className = 'p-2 rounded-xl text-gray-500 hover:bg-gray-100 transition-all';
                editBtn.setAttribute('aria-label', 'Editar plan');
                editBtn.innerHTML = '<span class="text-base">✏️</span>';
                editBtn.addEventListener('click', (e) => { e.stopPropagation(); window.openEditPlanModal(p); });
                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.className = 'p-2 rounded-xl text-gray-500 hover:bg-red-50 hover:text-red-500 transition-all';
                delBtn.setAttribute('aria-label', 'Eliminar plan');
                delBtn.innerHTML = '<span class="text-base">🗑️</span>';
                delBtn.addEventListener('click', (e) => { e.stopPropagation(); window.deletePlan(p.id); });
                footer.appendChild(editBtn);
                footer.appendChild(delBtn);
            } else if (state.user && !String(p.id).startsWith('seed-')) {
                const reportBtn = document.createElement('button');
                reportBtn.type = 'button';
                reportBtn.className = 'p-2 rounded-xl text-gray-500 hover:bg-gray-100 transition-all';
                reportBtn.setAttribute('aria-label', 'Reportar plan');
                reportBtn.innerHTML = '<span class="text-base">⚠️</span>';
                reportBtn.addEventListener('click', (e) => { e.stopPropagation(); window.reportPlan(p.id); });
                footer.appendChild(reportBtn);
            }
            const irBtn = document.createElement('button');
            irBtn.type = 'button';
            irBtn.className = 'px-5 py-2 rounded-xl text-[9px] font-black uppercase transition-all ' + (isJoined ? 'bg-green-500 text-white' : 'bg-black text-white');
            irBtn.textContent = isJoined ? 'Dentro' : 'Me apunto';
            irBtn.addEventListener('click', (e) => {
                window.joinPlan(e, p.id);
                window.filterPosts('mine');
                if (window.innerWidth < 768) window.switchMobileTab('list');
                else window.panToMap(p.lat || state.location.lat, p.lng || state.location.lng);
            });
            footer.appendChild(authorBlock);
            footer.appendChild(shareBtn);
            footer.appendChild(irBtn);
            card.appendChild(footer);
            if (isJoined) {
                const confirmRow = document.createElement('div');
                confirmRow.className = 'mt-3 pt-3 border-t border-gray-100';
                const hasCheckedIn = state.checkIns.has(p.id);
                if (hasCheckedIn) {
                    const confirmedLabel = document.createElement('span');
                    confirmedLabel.className = 'text-[10px] font-black uppercase text-green-600 flex items-center gap-1';
                    confirmedLabel.textContent = '✓ Llegada confirmada';
                    confirmRow.appendChild(confirmedLabel);
                } else {
                    const confirmBtn = document.createElement('button');
                    confirmBtn.type = 'button';
                    confirmBtn.className = 'w-full py-2 rounded-xl text-[9px] font-black uppercase btn-confirm-checkin transition-all';
                    confirmBtn.textContent = '📍 Confirmar llegada (+' + POINTS_PER_CHECK_IN + ' pts)';
                    confirmBtn.addEventListener('click', (e) => { e.stopPropagation(); window.confirmCheckIn(p.id, p.lat, p.lng); });
                    confirmRow.appendChild(confirmBtn);
                }
                card.appendChild(confirmRow);
            }
            const barWrap = document.createElement('div');
            barWrap.className = 'absolute bottom-0 left-0 right-0 h-1 bg-gray-100 rounded-b-3xl overflow-hidden';
            const bar = document.createElement('div');
            bar.className = 'h-full bg-brand transition-all duration-500';
            bar.style.width = progressPercent + '%';
            barWrap.appendChild(bar);
            card.appendChild(barWrap);
            if (isNew) setTimeout(() => card.classList.remove('plan-detected'), 1300);
            card.addEventListener('click', (ev) => { if (!ev.target.closest('button')) window.openChat(p.id, p.title || 'Canal abierto'); });
            container.appendChild(card);
        });
        setState({ knownPostIds: currentIds });
    };

    const filterPosts = (t) => {
        setState({ filter: t });
        document.getElementById('btn-filter-all')?.classList.toggle('active', t === 'all');
        document.getElementById('btn-filter-mine')?.classList.toggle('active', t === 'mine');
        document.getElementById('btn-filter-proposal')?.classList.toggle('active', t === 'proposal');
        document.getElementById('btn-filter-free')?.classList.toggle('active', t === 'free');
        renderPosts();
        updateMarkers(getFilteredPosts());
    };

    const toggleUrgencyFilter = () => {
        setState({ urgentOnly: !state.urgentOnly });
        document.getElementById('btn-filter-urgent')?.classList.toggle('active', state.urgentOnly);
        renderPosts();
        updateMarkers(getFilteredPosts());
    };

    const joinPlan = async (e, id) => {
        if (e) e.stopPropagation();
        if (String(id).startsWith('seed-')) { showToast('¡Es un plan demo! Crea uno real o usa la app con conexión.', { duration: 5000 }); return; }
        if (!state.user) return;
        const isJoined = state.participation.has(id);
        try {
            if (isJoined) {
                await supabase.from('post_participants').delete().eq('post_id', id).eq('user_id', state.user.id);
                state.participation.delete(id);
            } else {
                const displayName = (getCurrentDisplayName && getCurrentDisplayName()) || 'Anónimo';
                state.participation.add(id);
                const prev = state.participantsByPost[id] || [];
                setState({ participantsByPost: { ...state.participantsByPost, [id]: [...prev, { user_id: state.user.id, display_name: displayName }] } });
                renderPosts();
                updateMarkers(getFilteredPosts());
                const { error: insertErr } = await supabase.from('post_participants').insert({
                    post_id: id,
                    user_id: state.user.id,
                    display_name: displayName
                });
                if (insertErr) throw insertErr;
                supabase.functions.invoke('plan-signup-hook', {
                    body: { type: 'INSERT', table: 'post_participants', record: { post_id: id, user_id: state.user.id, display_name: displayName } }
                }).catch((err) => console.warn('plan-signup-hook:', err));
                if (addXp) await addXp(XP_JOIN_PLAN, 'join_plan');
                fireConfetti();
            }
            await fetchParticipants();
        } catch (err) {
            console.error('joinPlan error:', err);
            if (!isJoined) {
                state.participation.delete(id);
                const prev = state.participantsByPost[id] || [];
                setState({ participantsByPost: { ...state.participantsByPost, [id]: prev.filter(x => x.user_id !== state.user.id) } });
                renderPosts();
                updateMarkers(getFilteredPosts());
                showToast('No se pudo unir. Intenta de nuevo.', { duration: 5000 });
            }
        }
    };

    const openEditPlanModal = (p) => {
        if (!p || !state.user || p.author_id !== state.user.id || String(p.id).startsWith('seed-')) return;
        document.getElementById('edit-plan-id').value = p.id;
        document.getElementById('edit-plan-title').value = p.title || '';
        document.getElementById('edit-plan-location').value = p.location_name || '';
        document.getElementById('edit-plan-preference').value = p.preference || 'Lo que sea';
        document.getElementById('edit-plan-time').value = p.time || '';
        const modal = document.getElementById('edit-plan-modal');
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
            if (window._editPlanRelease) window._editPlanRelease();
            window._editPlanRelease = focusTrap(modal);
        }
    };

    const deletePlan = async (id) => {
        if (!id || String(id).startsWith('seed-') || !state.user) return;
        if (!confirm('¿Eliminar este plan? No se puede deshacer.')) return;
        try {
            const { error } = await supabase.from('posts').delete().eq('id', id).eq('author_id', state.user.id);
            if (error) throw error;
            setState({ posts: state.posts.filter(p => p.id !== id) });
            renderPosts();
            updateMarkers(getFilteredPosts());
        } catch (err) {
            console.error('deletePlan', err);
            showToast('No se pudo eliminar.', { duration: 5000 });
        }
    };

    const reportPlan = async (id) => {
        if (!id || String(id).startsWith('seed-') || !state.user) return;
        try {
            await supabase.from('reports').insert({ post_id: id, reporter_id: state.user.id }).catch(() => {});
            showToast('Gracias. Revisaremos el reporte.');
        } catch (_) {
            showToast('No se pudo enviar el reporte.', { duration: 5000 });
        }
    };

    const closePostModal = () => {
        const modal = document.getElementById('post-modal');
        if (modal) {
            if (window._postModalRelease) { window._postModalRelease(); window._postModalRelease = null; }
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
    };

    const openPostModal = () => {
        const modal = document.getElementById('post-modal');
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        if (window._postModalRelease) window._postModalRelease();
        window._postModalRelease = focusTrap(modal);
        window.toggleFormFields?.();
    };

    const pickRandomPlan = () => {
        const plans = getFilteredPosts();
        if (!plans.length) {
            showToast('No hay planes ahora. El destino espera.');
            return;
        }
        const p = plans[Math.floor(Math.random() * plans.length)];
        const title = (p.type === 'proposal' ? (p.title || 'Plan') : 'Vibe: ' + (p.preference || ''));
        showToast('Destino eligió: ' + title);
        window.openChat(p.id, p.title || 'Canal abierto');
        if (window.innerWidth < 768) window.switchMobileTab('chat');
    };

    const submitPost = async (ev) => {
        if (ev && ev.preventDefault) ev.preventDefault();
        const errorEl = document.getElementById('post-error');
        const submitBtn = document.getElementById('submit-post-btn');
        const hideError = () => { if (errorEl) { errorEl.textContent = ''; errorEl.classList.add('hidden'); } };
        const showError = (msg) => { if (errorEl) { errorEl.textContent = msg; errorEl.classList.remove('hidden'); } };

        if (!state.user) {
            showError('Inicia sesión para publicar.');
            const ls = document.getElementById('login-screen');
            const app = document.getElementById('app-interface');
            if (ls) { ls.style.display = 'flex'; ls.style.opacity = '1'; }
            if (app) app.style.display = 'none';
            closePostModal();
            return;
        }

        const postType = document.querySelector('input[name="postType"]:checked')?.value || 'free';
        const titleInput = document.getElementById('post-title');
        const title = (titleInput?.value?.trim()) || (postType === 'free' ? '🥱 Libre' : '');
        const location = document.getElementById('post-location')?.value?.trim();
        const preference = document.getElementById('input-preference')?.value || 'Lo que sea';
        const time = document.getElementById('input-time')?.value || '';
        const expiresInMinutes = parseInt(document.getElementById('input-expires')?.value, 10) || DEFAULT_EXPIRES_MINUTES;

        if (!location) {
            showError('Escribe un lugar o zona.');
            document.getElementById('post-location')?.focus();
            return;
        }
        hideError();

        const useCurrentLocation = location.trim().toLowerCase() === 'aquí';
        const lat = useCurrentLocation ? state.location.lat : (29.089 + (Math.random() - 0.5) * 0.02);
        const lng = useCurrentLocation ? state.location.lng : (-110.961 + (Math.random() - 0.5) * 0.02);

        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Publicando...'; }
        try {
            const row = {
                title: title || '🥱 Libre',
                location_name: location,
                lat,
                lng,
                author_id: state.user.id,
                author_name: (getCurrentDisplayName && getCurrentDisplayName()) || 'Anónimo',
                preference,
                time,
                type: postType,
                expires_in_minutes: Math.max(1, Math.min(10080, expiresInMinutes)) // 1 min–7 días
            };
            const { error } = await supabase.from('posts').insert(row);
            if (error) throw error;
            if (addXp) await addXp(XP_CREATE_PLAN, 'create_plan');
            fireConfetti();
            hideError();
            closePostModal();
            const form = document.getElementById('post-form');
            if (form) form.reset();
            if (titleInput) titleInput.value = '';
            document.getElementById('field-title')?.classList.add('hidden');
        } catch (err) {
            console.error('Error publishing post:', err);
            const msg = err?.message || String(err);
            showError(msg.includes('column') ? 'Error de base de datos. Revisa SUPABASE_SETUP.md y ejecuta la migración de columnas.' : msg);
        } finally {
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Publicar Ahora'; }
        }
    };

    // Refresh countdown every 60s for posts with minsLeft <= 120
    setInterval(() => {
        const filtered = getFilteredPosts();
        const hasActive = filtered.some(p => {
            const m = getMinutesLeftUntilExpiry(p);
            return m != null && m <= 120 && m > 0;
        });
        if (hasActive) renderPosts();
    }, 60000);

    // Assign to window
    window.filterPosts = filterPosts;
    window.toggleUrgencyFilter = toggleUrgencyFilter;
    window.joinPlan = joinPlan;
    window.deletePlan = deletePlan;
    window.reportPlan = reportPlan;
    window.openEditPlanModal = openEditPlanModal;
    window.submitPost = submitPost;
    window.closePostModal = closePostModal;
    window.openPostModal = openPostModal;
    window.pickRandomPlan = pickRandomPlan;

    return { getFilteredPosts, renderPosts, fetchParticipants, subscribeToData, applyPosts };
}
