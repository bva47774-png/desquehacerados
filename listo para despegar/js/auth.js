/**
 * Auth: login, signup, Google, anonymous, onAuthStateChange
 */
import { state, setState } from './state.js';

const PROFILE_NAME_KEY = 'desquehacerados-profile-name';

export function initAuth(supabase, deps) {
    const { hasValidConfig, updateProfileUI, initMap, subscribeToData, loadProfileAndCheckIns, handleReferralParam } = deps;

    const showAuthError = (msg = '') => {
        const errorEl = document.getElementById('auth-error');
        if (errorEl) errorEl.textContent = msg;
    };

    const setAuthLoading = (loading) => {
        const btnLoader = document.getElementById('btn-loader');
        const btnText = document.getElementById('btn-text');
        const submitBtn = document.getElementById('auth-submit-btn');
        const googleBtn = document.getElementById('google-signin-btn');
        const anonBtn = document.getElementById('auth-anon-btn');
        btnLoader?.classList.toggle('hidden', !loading);
        btnText?.classList.toggle('opacity-0', loading);
        if (submitBtn) submitBtn.disabled = loading;
        if (googleBtn) googleBtn.disabled = loading;
        if (anonBtn) anonBtn.disabled = loading;
    };

    window.switchAuthMode = (mode) => {
        setState({ mode });
        document.getElementById('tab-login')?.classList.toggle('active', mode === 'login');
        document.getElementById('tab-signup')?.classList.toggle('active', mode === 'signup');
        document.getElementById('name-field')?.classList.toggle('hidden', mode === 'login');
        const btnTextEl = document.getElementById('btn-text');
        if (btnTextEl) btnTextEl.innerText = mode === 'login' ? 'Entrar' : 'Registrarme';
        showAuthError('');
    };

    window.handleAuthSubmit = async (ev) => {
        ev?.preventDefault();
        const email = (document.getElementById('auth-email')?.value || '').trim();
        const pass = (document.getElementById('auth-pass')?.value || '').trim();
        const name = (document.getElementById('auth-name')?.value || '').trim();
        showAuthError('');
        if (!email || !pass) {
            showAuthError('Escribe email y contraseña');
            return;
        }
        if (state.mode === 'signup' && !name) {
            showAuthError('Escribe tu nombre o apodo');
            return;
        }
        if (!hasValidConfig()) {
            showAuthError('Configura supabase-config.js con tu proyecto Supabase.');
            return;
        }
        setAuthLoading(true);
        try {
            if (state.mode === 'signup') {
                const { data, error } = await supabase.auth.signUp({
                    email,
                    password: pass,
                    options: { data: { display_name: name || email } }
                });
                if (error) throw error;
                if (data?.user && !data?.session) {
                    showAuthError('Revisa tu correo y confirma la cuenta para poder entrar.');
                    return;
                }
            } else {
                const { error } = await supabase.auth.signInWithPassword({ email, password: pass });
                if (error) throw error;
            }
        } catch (e) {
            const msg = e?.message || String(e);
            showAuthError(msg.toLowerCase().includes('invalid login') ? 'Email o contraseña incorrectos.' : msg);
        } finally {
            setAuthLoading(false);
        }
    };

    window.signOutUser = () => supabase.auth.signOut();
    window.handleLogout = () => supabase.auth.signOut();

    window.signInWithGoogle = async () => {
        const errorEl = document.getElementById('auth-error');
        if (errorEl) errorEl.textContent = '';
        if (!hasValidConfig()) {
            if (errorEl) errorEl.textContent = 'Configura supabase-config.js con tu proyecto Supabase.';
            return;
        }
        try {
            const redirectTo = window.location.origin + (window.location.pathname || '/');
            const { error } = await supabase.auth.signInWithOAuth({
                provider: 'google',
                options: { redirectTo }
            });
            if (error) throw error;
        } catch (e) {
            const msg = e?.message && String(e.message).includes('closed') ? 'Cerraste la ventana' : (e?.message || String(e));
            if (errorEl) errorEl.textContent = msg;
        }
    };

    window.signInAnonymously = async () => {
        const name = (document.getElementById('auth-anon-name')?.value || '').trim();
        const errorEl = document.getElementById('auth-error');
        const btn = document.getElementById('auth-anon-btn');
        if (errorEl) errorEl.textContent = '';
        if (!name) {
            if (errorEl) errorEl.textContent = 'Escribe tu nombre o apodo para continuar.';
            return;
        }
        if (!hasValidConfig()) {
            if (errorEl) errorEl.textContent = 'Configura supabase-config.js con tu proyecto Supabase.';
            return;
        }
        const originalText = btn?.textContent;
        if (btn) { btn.disabled = true; btn.textContent = 'Entrando...'; }
        try {
            const { data, error } = await supabase.auth.signInAnonymously({
                options: { data: { display_name: name } }
            });
            if (error) throw error;
            if (data?.user && typeof localStorage !== 'undefined') localStorage.setItem(PROFILE_NAME_KEY, name);
        } catch (e) {
            const msg = e?.message || String(e);
            if (errorEl) errorEl.textContent = msg.includes('Anonymous sign-ins') ? 'Entrada anónima no está habilitada en este proyecto. Actívala en Supabase > Authentication > Providers > Anonymous.' : msg;
        } finally {
            if (btn) { btn.disabled = false; if (originalText) btn.textContent = originalText; }
        }
    };

    supabase.auth.onAuthStateChange((event, session) => {
        const loginScreen = document.getElementById('login-screen');
        const appInterface = document.getElementById('app-interface');
        const user = session?.user ?? null;

        if (user) {
            setState({ user });
            document.getElementById('logged-out-ui')?.classList.add('hidden');
            document.getElementById('logged-in-ui')?.classList.remove('hidden');
            document.getElementById('mobile-vibe-score')?.classList.remove('hidden');
            updateProfileUI();

            if (loginScreen) loginScreen.style.opacity = '0';
            setTimeout(() => {
                if (loginScreen) loginScreen.style.display = 'none';
                if (appInterface) {
                    appInterface.style.display = 'flex';
                    setTimeout(() => { appInterface.style.opacity = '1'; }, 50);
                }
                if (!state.map) initMap();
                else if (state.map?.invalidateSize) state.map.invalidateSize();
                subscribeToData();
                loadProfileAndCheckIns().then(() => { updateProfileUI(); handleReferralParam(); });
            }, 500);
        } else {
            setState({ user: null, profileAvatarUrl: '' });
            document.getElementById('logged-out-ui')?.classList.remove('hidden');
            document.getElementById('logged-in-ui')?.classList.add('hidden');
            document.getElementById('mobile-vibe-score')?.classList.add('hidden');
            if (state.postsChannel) {
                supabase.removeChannel(state.postsChannel);
                setState({ postsChannel: null });
            }
            if (appInterface) appInterface.style.opacity = '0';
            setTimeout(() => {
                if (appInterface) appInterface.style.display = 'none';
                if (loginScreen) {
                    loginScreen.style.display = 'flex';
                    setTimeout(() => { loginScreen.style.opacity = '1'; }, 50);
                }
            }, 500);
        }
    });
}
