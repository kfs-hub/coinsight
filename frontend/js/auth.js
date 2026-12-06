/**
 * VaultWealth — Authentication & Session Management Module
 * Phase 5: Supabase Auth Implementation
 * 
 * Handles:
 * - User Registration (signUp)
 * - User Login (signInWithPassword)
 * - User Logout (signOut)
 * - Session State Listener & Profile Synchronization
 */

// Initialize event listeners when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
  initAuthForms();
  initGoogleIdentitySignIn();
  initOAuthButtons();
  handleAuthPageState();
  initLogoutButtons();
  syncUserProfileHeader();
});

/**
 * 1. Initializes Login and Registration form submissions
 */
function initAuthForms() {
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');

  // --- LOGIN HANDLER ---
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const email = document.getElementById('loginEmail').value.trim();
      const password = document.getElementById('loginPassword').value;
      const alertBox = document.getElementById('authAlert');
      const submitBtn = loginForm.querySelector('button[type="submit"]');

      if (!email || !password) {
        showAuthAlert(alertBox, 'Please enter both email and password.', 'error');
        return;
      }

      setButtonLoading(submitBtn, true, 'Signing in...');

      const client = getSupabaseClient();
      if (!client) {
        showAuthAlert(alertBox, 'Supabase is not configured properly. Check config.js.', 'error');
        setButtonLoading(submitBtn, false, 'Sign in');
        return;
      }

      try {
        const { data, error } = await client.auth.signInWithPassword({
          email: email,
          password: password
        });

        if (error) {
          showAuthAlert(alertBox, error.message, 'error');
          setButtonLoading(submitBtn, false, 'Sign in');
          return;
        }

        showAuthAlert(alertBox, 'Login successful! Redirecting...', 'success');
        setTimeout(() => {
          window.location.href = '/dashboard';
        }, 800);

      } catch (err) {
        showAuthAlert(alertBox, 'An unexpected error occurred during login.', 'error');
        setButtonLoading(submitBtn, false, 'Sign in');
      }
    });
  }

  // --- REGISTRATION HANDLER ---
  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const fullName = document.getElementById('regFullName').value.trim();
      const email = document.getElementById('regEmail').value.trim();
      const password = document.getElementById('regPassword').value;
      const confirmPassword = document.getElementById('regConfirmPassword').value;
      const alertBox = document.getElementById('registerAlert');
      const submitBtn = registerForm.querySelector('button[type="submit"]');

      // Client-side validations
      if (!fullName || !email || !password) {
        showAuthAlert(alertBox, 'All fields are required.', 'error');
        return;
      }

      if (password.length < 6) {
        showAuthAlert(alertBox, 'Password must be at least 6 characters long.', 'error');
        return;
      }

      if (password !== confirmPassword) {
        showAuthAlert(alertBox, 'Passwords do not match.', 'error');
        return;
      }

      setButtonLoading(submitBtn, true, 'Creating account...');

      const client = getSupabaseClient();
      if (!client) {
        showAuthAlert(alertBox, 'Supabase is not configured properly. Check config.js.', 'error');
        setButtonLoading(submitBtn, false, 'Create account');
        return;
      }

      try {
        const { data, error } = await client.auth.signUp({
          email: email,
          password: password,
          options: {
            // Confirmation link returns to whichever site the user signed up on
            // (localhost in dev, the Vercel domain in production).
            emailRedirectTo: `${window.location.origin}/dashboard`,
            data: {
              full_name: fullName
            }
          }
        });

        if (error) {
          showAuthAlert(alertBox, error.message, 'error');
          setButtonLoading(submitBtn, false, 'Create account');
          return;
        }

        // Check if email confirmation is required by Supabase
        if (data.user && data.session === null) {
          showAuthAlert(alertBox, 'Account created! Please check your email to confirm registration, or sign in if confirmation is disabled in Supabase.', 'info');
          setButtonLoading(submitBtn, false, 'Create account');
        } else {
          showAuthAlert(alertBox, 'Account created successfully! Redirecting to dashboard...', 'success');
          setTimeout(() => {
            window.location.href = '/dashboard';
          }, 1000);
        }

      } catch (err) {
        showAuthAlert(alertBox, 'An unexpected error occurred during registration.', 'error');
        setButtonLoading(submitBtn, false, 'Create account');
      }
    });
  }
}

/**
 * 1a. Generates a cryptographically secure nonce pair for Google Identity Services.
 *     Google receives the SHA-256 hex digest; Supabase signInWithIdToken receives the raw nonce.
 */
async function generateGoogleNonce() {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const rawNonce = btoa(binary);
  const encoded = new TextEncoder().encode(rawNonce);
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', encoded);
  const hashedNonce = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { rawNonce, hashedNonce };
}

/**
 * 1b. Initializes Google Identity Services (signInWithIdToken) so Google shows
 *     "VaultWealth" / your own site instead of <project-ref>.supabase.co.
 *     Falls back seamlessly to the standard OAuth button if GIS cannot load.
 */
function initGoogleIdentitySignIn() {
  const slot = document.querySelector('[data-google-signin]');
  if (!slot) return;

  const clientId = typeof GOOGLE_AUTH_CONFIG !== 'undefined' ? GOOGLE_AUTH_CONFIG.clientId : '';
  if (!clientId || clientId.startsWith('YOUR_GOOGLE')) return;

  // Web Crypto subtle.digest requires a secure context (HTTPS or localhost)
  if (!window.crypto || !window.crypto.subtle) return;

  const buttonContainer = slot.querySelector('.google-gsi-btn');
  const alertId = slot.getAttribute('data-alert-target') || 'authAlert';
  const alertBox = document.getElementById(alertId);
  if (!buttonContainer) return;

  let currentRawNonce = null;
  let isAuthenticating = false;

  const setupGsi = async () => {
    try {
      const { rawNonce, hashedNonce } = await generateGoogleNonce();
      currentRawNonce = rawNonce;

      window.google.accounts.id.initialize({
        client_id: clientId,
        nonce: hashedNonce,
        ux_mode: 'popup',
        context: document.getElementById('registerForm') ? 'signup' : 'signin',
        itp_support: true,
        use_fedcm_for_prompt: true,
        callback: async (response) => {
          if (isAuthenticating) return;
          if (!response || !response.credential) {
            showAuthAlert(alertBox, 'Google did not return a sign-in credential. Please try again.', 'error');
            return;
          }

          const client = getSupabaseClient();
          if (!client) {
            showAuthAlert(alertBox, 'Supabase is not configured properly. Check config.js.', 'error');
            return;
          }

          isAuthenticating = true;
          showAuthAlert(alertBox, 'Signing in with Google...', 'info');

          try {
            const { error } = await client.auth.signInWithIdToken({
              provider: 'google',
              token: response.credential,
              nonce: currentRawNonce
            });

            if (error) {
              showAuthAlert(alertBox, formatOAuthError(error.message), 'error');
              isAuthenticating = false;
              await setupGsi();
              return;
            }

            showAuthAlert(alertBox, 'Signed in with Google! Redirecting...', 'success');
            setTimeout(() => {
              window.location.href = '/dashboard';
            }, 600);
          } catch (err) {
            showAuthAlert(alertBox, 'Could not complete Google sign-in. Please try again.', 'error');
            isAuthenticating = false;
            await setupGsi();
          }
        }
      });

      const measuredWidth = Math.floor(slot.getBoundingClientRect().width || 340);
      const buttonWidth = Math.min(400, Math.max(240, measuredWidth));

      buttonContainer.innerHTML = '';
      window.google.accounts.id.renderButton(buttonContainer, {
        type: 'standard',
        theme: 'filled_black',
        size: 'large',
        text: 'continue_with',
        shape: 'pill',
        logo_alignment: 'center',
        width: buttonWidth
      });

      slot.classList.add('gsi-ready');
    } catch (err) {
      console.warn('[VaultWealth] Could not initialize Google Identity Services, keeping OAuth fallback:', err);
    }
  };

  // GIS script loads async/defer — wait briefly until google.accounts.id is ready
  const startedAt = Date.now();
  const waitForGsi = () => {
    if (window.google && window.google.accounts && window.google.accounts.id) {
      setupGsi();
      return;
    }
    if (Date.now() - startedAt < 6000) {
      setTimeout(waitForGsi, 100);
    }
  };
  waitForGsi();
}

/**
 * 1c. Initializes fallback OAuth sign-in buttons (used if GIS script is blocked)
 */
function initOAuthButtons() {
  const oauthButtons = document.querySelectorAll('[data-oauth-provider]');
  if (!oauthButtons.length) return;

  oauthButtons.forEach((btn) => {
    const labelEl = btn.querySelector('.btn-oauth-label');
    const defaultLabel = labelEl ? labelEl.textContent : 'Continue with Google';
    btn.dataset.defaultLabel = defaultLabel;

    btn.addEventListener('click', async () => {
      const provider = btn.getAttribute('data-oauth-provider');
      const alertId = btn.getAttribute('data-alert-target') || 'authAlert';
      const alertBox = document.getElementById(alertId);

      const client = getSupabaseClient();
      if (!client) {
        showAuthAlert(alertBox, 'Supabase is not configured properly. Check config.js.', 'error');
        return;
      }

      btn.disabled = true;
      if (labelEl) labelEl.textContent = 'Redirecting to Google...';

      try {
        const { error } = await client.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo: `${window.location.origin}/dashboard`,
            queryParams: {
              prompt: 'select_account'
            }
          }
        });

        if (error) {
          showAuthAlert(alertBox, formatOAuthError(error.message), 'error');
          btn.disabled = false;
          if (labelEl) labelEl.textContent = defaultLabel;
        }
      } catch (err) {
        showAuthAlert(alertBox, 'Could not start Google sign-in. Please try again.', 'error');
        btn.disabled = false;
        if (labelEl) labelEl.textContent = defaultLabel;
      }
    });
  });

  // Reset OAuth buttons if user navigates back via browser bfcache
  window.addEventListener('pageshow', () => {
    oauthButtons.forEach((btn) => {
      btn.disabled = false;
      const labelEl = btn.querySelector('.btn-oauth-label');
      if (labelEl && btn.dataset.defaultLabel) {
        labelEl.textContent = btn.dataset.defaultLabel;
      }
    });
  });
}

/**
 * 1c. Handles OAuth callback errors and already-authenticated redirects on login/register pages
 */
async function handleAuthPageState() {
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  if (!loginForm && !registerForm) return;

  const alertBox = document.getElementById(loginForm ? 'authAlert' : 'registerAlert');

  // Show any OAuth error passed back in query string or hash
  if (typeof getOAuthErrorFromUrl === 'function') {
    const oauthErr = getOAuthErrorFromUrl();
    if (oauthErr) {
      const msg = oauthErr.error === 'access_denied'
        ? 'Google sign-in was cancelled. Please try again.'
        : formatOAuthError(oauthErr.description || oauthErr.error || 'Google sign-in failed.');
      showAuthAlert(alertBox, msg, 'error');
      window.history.replaceState({}, document.title, window.location.pathname);
      return;
    }
  }

  // If user is already signed in (or returned from OAuth to /login), go straight to dashboard
  const client = getSupabaseClient();
  if (!client) return;

  try {
    const { data: { session } } = await client.auth.getSession();
    if (session) {
      if (typeof cleanOAuthCallbackUrl === 'function') cleanOAuthCallbackUrl();
      window.location.href = '/dashboard';
    }
  } catch (err) {
    console.warn('[VaultWealth] Could not check existing session on auth page:', err);
  }
}

/**
 * Helper: Maps raw Supabase OAuth errors to user-friendly copy
 */
function formatOAuthError(message) {
  if (!message) return 'Sign-in with Google failed. Please try again.';
  if (/provider is not enabled|unsupported provider/i.test(message)) {
    return 'Google sign-in is not enabled in Supabase yet. Enable the Google provider in your Supabase Auth settings.';
  }
  return message;
}

/**
 * 2. Initializes Logout Button Listeners across all pages
 */
function initLogoutButtons() {
  const logoutButtons = document.querySelectorAll('[data-action="logout"], a[href="/login"].nav-item');

  logoutButtons.forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      localStorage.removeItem('vaultwealth_demo_session');
      try { sessionStorage.removeItem('vw_demo_mode_v1'); } catch {}
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && k.startsWith('vw_chat_')) localStorage.removeItem(k);
        }
      } catch {}
      window.VaultCache?.clearAll();
      const client = getSupabaseClient();
      if (client) {
        try {
          await client.auth.signOut();
        } catch (err) {
          console.error('[VaultWealth] Error signing out:', err);
        }
      }
      window.location.href = '/login';
    });
  });
}

/**
 * 3. Synchronizes user full name, email, and avatar in the sidebar & header
 */
async function syncUserProfileHeader() {
  const client = getSupabaseClient();
  if (!client) return;

  const user = await getCurrentUser();
  if (!user) return;

  const userNameEls = document.querySelectorAll('.user-name, #profileNameHeader');
  const userEmailEls = document.querySelectorAll('.user-email, #profileEmailHeader');
  const userAvatarEls = document.querySelectorAll('.user-avatar');

  const fullName = typeof getUserDisplayName === 'function'
    ? getUserDisplayName(user)
    : (user.user_metadata?.full_name || user.user_metadata?.name || user.email.split('@')[0]);
  const email = user.email;
  const initial = fullName.charAt(0).toUpperCase();

  userNameEls.forEach(el => el.textContent = fullName);
  userEmailEls.forEach(el => el.textContent = email);
  userAvatarEls.forEach(el => el.textContent = initial);

  // Update profile page input fields if present
  const profNameInput = document.getElementById('profName');
  const profEmailInput = document.getElementById('profEmail');
  if (profNameInput) profNameInput.value = fullName;
  if (profEmailInput) profEmailInput.value = email;
}

/**
 * Helper: Displays alert messages inside auth cards
 */
function showAuthAlert(el, message, type = 'error') {
  if (!el) return;
  el.className = `alert alert-${type}`;
  el.textContent = message;
  el.style.display = 'block';
}

/**
 * Helper: Toggles loading state on submit buttons
 */
function setButtonLoading(btn, isLoading, text) {
  if (!btn) return;
  btn.disabled = isLoading;
  btn.style.opacity = isLoading ? '0.7' : '1';
  btn.style.cursor = isLoading ? 'not-allowed' : 'pointer';
  btn.textContent = text;
}
