/**
 * Coinsight — Supabase Client Wrapper & API Service Layer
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
let cachedUserPromise = null;

/**
 * Per-user sessionStorage cache (stale-while-revalidate) so page switches
 * render immediately without waiting on fresh Supabase round-trips.
 */
const CoinCache = {
  PREFIX: 'vw_cache_v1_',
  DEFAULT_TTL_MS: 10 * 60 * 1000, // 10 minutes

  _key(userId, name) {
    return `${this.PREFIX}${userId}_${name}`;
  },

  get(userId, name, ttlMs = this.DEFAULT_TTL_MS) {
    if (!userId || !name) return null;
    try {
      const raw = sessionStorage.getItem(this._key(userId, name));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number' || Date.now() - parsed.ts > ttlMs) {
        return null;
      }
      return parsed.data;
    } catch {
      return null;
    }
  },

  set(userId, name, data) {
    if (!userId || !name) return;
    try {
      sessionStorage.setItem(this._key(userId, name), JSON.stringify({ ts: Date.now(), data }));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  },

  invalidate(userId, names) {
    if (!userId) {
      this.clearAll();
      return;
    }
    try {
      const list = Array.isArray(names) ? names : ['transactions', 'subscriptions'];
      list.forEach((name) => sessionStorage.removeItem(this._key(userId, name)));
    } catch {}
  },

  clearAll() {
    try {
      const toRemove = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && (k.startsWith(this.PREFIX) || k === 'vw_sub_maintenance_done')) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => sessionStorage.removeItem(k));
    } catch {}
  }
};

window.CoinCache = CoinCache;
window.VaultCache = CoinCache;
window.addEventListener('coinsight:refresh', () => CoinCache.clearAll());
window.addEventListener('vaultwealth:refresh', () => CoinCache.clearAll());

/**
 * Initializes and returns the Supabase client instance.
 * Checks for window.supabase from the official CDN script:
 * <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
 */
function getSupabaseClient() {
  if (supabaseClient) return supabaseClient;

  // Check if Supabase library is loaded
  if (typeof window.supabase === 'undefined') {
    console.warn('[Coinsight] Supabase SDK script is not loaded in this document.');
    return null;
  }

  // Check if configuration exists
  if (typeof SUPABASE_CONFIG === 'undefined' || 
      SUPABASE_CONFIG.url === 'YOUR_SUPABASE_PROJECT_URL' || 
      !SUPABASE_CONFIG.url) {
    console.warn('[Coinsight] Supabase configuration is missing or using placeholder values.');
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
    supabaseClient.auth.onAuthStateChange((event) => {
      cachedUserPromise = null;
      if (event === 'SIGNED_OUT') {
        CoinCache.clearAll();
      }
    });
    return supabaseClient;
  } catch (err) {
    console.error('[Coinsight] Error initializing Supabase client:', err);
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
  if (!user) return 'Coinsight User';
  return (
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    (user.email ? user.email.split('@')[0] : 'Coinsight User')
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
 * Fetches all transactions for a user in 1,000-row PostgREST pages so accounts
 * with >1,000 transactions are never silently truncated by Supabase's default cap.
 * Accounts with <1,000 rows complete in a single request.
 */
async function fetchAllUserTransactions(client, userId) {
  const PAGE_SIZE = 1000;
  const MAX_ROWS = 10000;
  const allRows = [];

  for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) return { data: null, error };
    if (!data || data.length === 0) break;

    allRows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }

  return { data: allRows, error: null };
}

/**
 * Helper to check if a valid user session is active (deduplicated per page load)
 */
async function getCurrentUser() {
  const client = getSupabaseClient();
  if (!client) return null;

  if (!cachedUserPromise) {
    cachedUserPromise = (async () => {
      try {
        const { data: { session }, error } = await client.auth.getSession();
        if (error || !session) return null;
        cleanOAuthCallbackUrl();
        return session.user;
      } catch (err) {
        console.error('[Coinsight] Error fetching current user session:', err);
        cachedUserPromise = null;
        return null;
      }
    })();
  }

  return cachedUserPromise;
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
