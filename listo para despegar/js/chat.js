/**
 * Chat module - toggle, render messages, open chat, send message
 */
import { state, setState } from './state.js';
import { supabase } from './supabase.js';
import { getSaludoMexicano } from './utils.js';

/**
 * Initialize chat module with dependencies.
 * @param {Object} deps - { getFilteredPosts, showToast, getCurrentDisplayName }
 */
export function initChat(deps) {
    const { getFilteredPosts, showToast, getCurrentDisplayName } = deps || {};

    const toggleChat = (show) => {
        if (!show && state.unsubscribeChat) {
            if (state.unsubscribeChat.unsubscribe) state.unsubscribeChat.unsubscribe();
            setState({ unsubscribeChat: null });
        }
        if (!show) {
            setState({ chatPostId: null });
            const container = document.getElementById('messages-container');
            if (container) container.innerHTML = '';
        }
        const panel = document.getElementById('chat-panel');
        if (panel) panel.classList.toggle('active', show);
    };

    // XSS: User content (m.text, m.author_name) must use textContent, never innerHTML.
    const renderChatMessages = (messages) => {
        const container = document.getElementById('messages-container');
        if (!container) return;
        container.innerHTML = '';
        (messages || []).forEach((m) => {
            const wrap = document.createElement('div');
            wrap.className = 'bg-white p-3 rounded-xl border border-gray-100 shadow-sm';
            const author = document.createElement('div');
            author.className = 'text-[10px] font-bold text-gray-500 uppercase mb-1';
            author.textContent = m.author_name || m.author_id || 'Anónimo';
            const text = document.createElement('div');
            text.className = 'text-sm';
            text.textContent = m.text || '';
            wrap.appendChild(author);
            wrap.appendChild(text);
            container.appendChild(wrap);
        });
        container.scrollTop = container.scrollHeight;
    };

    const openChat = async (id, title) => {
        if (state.unsubscribeChat) {
            if (state.unsubscribeChat.unsubscribe) state.unsubscribeChat.unsubscribe();
            setState({ unsubscribeChat: null });
        }
        setState({ chatPostId: id, chatMessages: [] });
        const titleEl = document.getElementById('chat-title');
        if (titleEl) titleEl.textContent = title || 'Canal abierto';
        const saludoEl = document.getElementById('chat-saludo');
        if (saludoEl) saludoEl.textContent = getSaludoMexicano();
        const container = document.getElementById('messages-container');
        if (container) container.innerHTML = '';
        document.getElementById('ai-summary-box')?.classList.add('hidden');
        document.getElementById('chat-login-hint')?.classList.add('hidden');
        const panel = document.getElementById('chat-panel');
        if (panel) { panel.classList.add('channel-open'); setTimeout(() => panel.classList.remove('channel-open'), 400); }
        toggleChat(true);

        if (!id) return;
        if (String(id).startsWith('seed-')) {
            const msg = document.createElement('p');
            msg.className = 'text-sm text-gray-500 italic text-center py-8';
            msg.textContent = 'Plan demo. Crea uno real para chatear.';
            container?.appendChild(msg);
            return;
        }

        const { data: initial } = await supabase.from('messages').select('*').eq('post_id', id).order('created_at', { ascending: true });
        setState({ chatMessages: initial || [] });
        renderChatMessages(initial);
        window.generateIcebreakers?.(title || 'quedar');

        const channel = supabase
            .channel('messages-' + id)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: 'post_id=eq.' + id }, async () => {
                const { data } = await supabase.from('messages').select('*').eq('post_id', id).order('created_at', { ascending: true });
                setState({ chatMessages: data || [] });
                renderChatMessages(data);
            })
            .subscribe();
        setState({ unsubscribeChat: { unsubscribe: () => supabase.removeChannel(channel) } });
    };

    const sendMessage = async (ev) => {
        if (ev && ev.preventDefault) ev.preventDefault();
        const input = document.getElementById('chat-input');
        const hint = document.getElementById('chat-login-hint');
        if (!state.user) {
            if (hint) { hint.classList.remove('hidden'); hint.textContent = 'Inicia sesión para enviar mensajes.'; }
            return;
        }
        if (hint) hint.classList.add('hidden');
        const text = (input && input.value && input.value.trim()) || '';
        if (!text || !state.chatPostId) return;
        try {
            const { error } = await supabase.from('messages').insert({
                post_id: state.chatPostId,
                text,
                author_id: state.user.id,
                author_name: (getCurrentDisplayName && getCurrentDisplayName()) || 'Anónimo'
            });
            if (error) throw error;
            if (input) input.value = '';
        } catch (err) {
            console.error('Error sending message:', err);
            if (hint) { hint.classList.remove('hidden'); hint.textContent = 'No se pudo enviar. Intenta de nuevo.'; }
        }
    };

    // Assign to window
    window.toggleChat = toggleChat;
    window.openChat = openChat;
    window.sendMessage = sendMessage;
}
