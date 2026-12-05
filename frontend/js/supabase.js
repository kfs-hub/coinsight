/**
 * VaultWealth — Supabase Client Wrapper & API Service Layer
 * Phase 4: Database & Auth Infrastructure
 * 
 * Provides centralized helper functions for Supabase interactions:
 * - Client initialization
 * - Session & Auth status checks
 * - CRUD transaction queries
 * - Profile queries
 */

// Global client reference
let supabaseClient = null;

/**
 * Initializes and returns the Supabase client instance.
 * Checks for window.supabase from the official CDN script:
 * <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
 */
function getSupabaseClient() {
  if (supabaseClient) return supabaseClient;

  // Check if Supabase library is loaded
  if (typeof window.supabase === 'undefined') {
    console.warn('[VaultWealth] Supabase SDK script is not loaded in this document.');
    return null;
  }

  // Check if configuration exists
  if (typeof SUPABASE_CONFIG === 'undefined' || 
      SUPABASE_CONFIG.url === 'YOUR_SUPABASE_PROJECT_URL' || 
      !SUPABASE_CONFIG.url) {
    console.warn('[VaultWealth] Supabase configuration is missing or using placeholder values.');
    return null;
  }

  try {
    supabaseClient = window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey, {
      auth: {
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true
      }
    });
    return supabaseClient;
  } catch (err) {
    console.error('[VaultWealth] Error initializing Supabase client:', err);
    return null;
  }
}

/**
 * Extracts OAuth error details from URL query string or hash fragment (if any).
 */
function getOAuthErrorFromUrl() {
  const hashStr = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
  const searchStr = window.location.search ? window.location.search.replace(/^\?/, '') : '';
  const hashParams = new URLSearchParams(hashStr);
  const searchParams = new URLSearchParams(searchStr);

  const error = searchParams.get('error') || hashParams.get('error');
  const description = searchParams.get('error_description') || hashParams.get('error_description');
  const code = searchParams.get('error_code') || hashParams.get('error_code');

  if (!error && !description && !code) return null;
  return { error, description, code };
}

/**
 * Strips sensitive OAuth callback parameters from the address bar after session establishment.
 */
function cleanOAuthCallbackUrl() {
  const hasAuthHash = /access_token=|refresh_token=|provider_token=/.test(window.location.hash);
  const searchParams = new URLSearchParams(window.location.search);
  const hasAuthCode = searchParams.has('code');

  if (hasAuthHash || hasAuthCode) {
    searchParams.delete('code');
    const nextSearch = searchParams.toString();
    const cleanUrl = window.location.pathname + (nextSearch ? `?${nextSearch}` : '');
    window.history.replaceState({}, document.title, cleanUrl);
  }
}

/**
 * Resolves the user's display name across email/password and OAuth (Google) metadata.
 */
function getUserDisplayName(user) {
  if (!user) return 'Vault User';
  return (
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    (user.email ? user.email.split('@')[0] : 'Vault User')
  );
}

/**
 * Resolves the user's avatar URL from OAuth metadata (e.g. Google picture), if present.
 */
function getUserAvatarUrl(user) {
  if (!user) return null;
  const raw = user.user_metadata?.avatar_url || user.user_metadata?.picture || null;
  if (typeof raw === 'string' && /^https?:\/\//i.test(raw)) {
    return raw;
  }
  return null;
}

/**
 * Helper to check if a valid user session is active
 */
async function getCurrentUser() {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data: { session }, error } = await client.auth.getSession();
    if (error || !session) return null;
    cleanOAuthCallbackUrl();
    return session.user;
  } catch (err) {
    console.error('[VaultWealth] Error fetching current user session:', err);
    return null;
  }
}

/**
 * Helper to protect private pages (redirects unauthenticated users to login)
 */
async function requireAuth() {
  const user = await getCurrentUser();
  if (!user) {
    // If Supabase is configured and user is not logged in, redirect
    const client = getSupabaseClient();
    if (client) {
      const oauthErr = getOAuthErrorFromUrl();
      if (oauthErr) {
        const params = new URLSearchParams();
        if (oauthErr.error) params.set('error', oauthErr.error);
        if (oauthErr.description) params.set('error_description', oauthErr.description);
        window.location.href = `/login?${params.toString()}`;
      } else {
        window.location.href = '/login';
      }
    }
  }
  return user;
}
