import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { isResetPasswordPath } from './passwordRecovery';

// Access client-side Supabase environment variables with live default project credentials
const supabaseUrl = 
  import.meta.env.VITE_SUPABASE_URL || 
  (import.meta.env as any).NEXT_PUBLIC_SUPABASE_URL || 
  'https://qczsdnmwtagwbofpvwle.supabase.co';

const supabaseAnonKey = 
  import.meta.env.VITE_SUPABASE_ANON_KEY || 
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  (import.meta.env as any).NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 
  'sb_publishable_VwOh-u9h81jDepmpYj2EHQ_yprgrT7D';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey && supabaseUrl.startsWith('http'));

let supabaseInstance: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  const isRecoveryPage = typeof window !== 'undefined' && isResetPasswordPath(window.location.pathname);
  supabaseInstance = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { "x-rating-version": "2" } },
    // The reset page accepts only the recovery session from this link and keeps it in memory.
    auth: {
      persistSession: !isRecoveryPage,
      autoRefreshToken: !isRecoveryPage,
      detectSessionInUrl: !isRecoveryPage,
    },
  });
}

// Export single shared client instance
export const supabase: SupabaseClient | null = supabaseInstance;

export const getSupabase = (): SupabaseClient | null => supabaseInstance;
