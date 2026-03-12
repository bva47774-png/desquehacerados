/**
 * Supabase client and config
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabaseUrl = (typeof window !== 'undefined' && window.__supabase_url) || '';
const supabaseAnonKey = (typeof window !== 'undefined' && window.__supabase_anon_key) || '';

export const supabase = createClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseAnonKey || 'placeholder');

export const getSupabaseUrl = () => supabaseUrl;
export const getSupabaseAnonKey = () => supabaseAnonKey;

export const hasValidSupabaseConfig = () =>
    !!supabaseUrl &&
    !!supabaseAnonKey &&
    !supabaseUrl.includes('YOUR_PROJECT') &&
    !supabaseAnonKey.includes('YOUR_ANON') &&
    !supabaseUrl.includes('placeholder');
