/**
 * VaultWealth — Password reset flow
 *   /forgot-password : sends the reset email (resetPasswordForEmail)
 *   /reset-password  : the email link lands here; sets the new password (updateUser)
 * Relies on helpers from supabase.js (getSupabaseClient) and auth.js (showAuthAlert, setButtonLoading).
 */
document.addEventListener('DOMContentLoaded', () => {
  initForgotForm();
  initResetForm();
});

function initForgotForm() {
  const form = document.getElementById('forgotForm');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertBox = document.getElementById('authAlert');
    const btn = form.querySelector('button[type="submit"]');
    const email = document.getElementById('forgotEmail').value.trim();

    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      showAuthAlert(alertBox, 'Please enter a valid email address.', 'error');
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      showAuthAlert(alertBox, 'Supabase is not configured properly. Check config.js.', 'error');
      return;
    }

    setButtonLoading(btn, true, 'Sending...');
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`
      });

      // Rate-limit errors are worth showing; anything else gets the same neutral
      // message so the form can't be used to discover which emails have accounts.
      if (error && (error.status === 429 || /rate limit|security purposes/i.test(error.message))) {
        showAuthAlert(alertBox, 'Too many requests. Please wait a minute and try again.', 'error');
        setButtonLoading(btn, false, 'Send reset link');
        return;
      }
      if (error) console.warn('[VaultWealth] resetPasswordForEmail:', error.message);

      showAuthAlert(alertBox, 'If an account exists for that email, a reset link is on its way. Check your inbox (and spam).', 'success');
      // Short cooldown so the button can't be hammered
      setTimeout(() => setButtonLoading(btn, false, 'Send reset link'), 30000);
    } catch (err) {
      showAuthAlert(alertBox, 'Something went wrong. Please try again.', 'error');
      setButtonLoading(btn, false, 'Send reset link');
    }
  });
}

function initResetForm() {
  const form = document.getElementById('resetForm');
  if (!form) return;

  const alertBox = document.getElementById('authAlert');
  const backLink = document.getElementById('resetBackLink');
  const client = getSupabaseClient();

  const showForm = () => {
    form.style.display = '';
    if (backLink) backLink.style.display = 'none';
    if (alertBox) alertBox.style.display = 'none';
  };
  const showInvalid = (msg) => {
    form.style.display = 'none';
    if (backLink) backLink.style.display = '';
    showAuthAlert(alertBox, msg || 'This reset link is invalid or has expired. Please request a new one.', 'error');
  };

  if (!client) {
    showInvalid('Supabase is not configured properly. Check config.js.');
    return;
  }

  // Supabase puts errors for bad/expired links in the URL hash or query string
  const params = new URLSearchParams(window.location.hash.replace(/^#/, '') + '&' + window.location.search.replace(/^\?/, ''));
  if (params.get('error') || params.get('error_code')) {
    showInvalid(params.get('error_code') === 'otp_expired'
      ? 'This reset link has expired. Please request a new one.'
      : null);
    return;
  }

  showAuthAlert(alertBox, 'Verifying your reset link...', 'info');

  // supabase-js reads the recovery token from the URL and fires PASSWORD_RECOVERY
  let ready = false;
  client.auth.onAuthStateChange((event, session) => {
    if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') && session && !ready) {
      ready = true;
      showForm();
    }
  });

  // Fallback: session may already be established by the time we subscribe
  setTimeout(async () => {
    if (ready) return;
    const { data } = await client.auth.getSession();
    if (data && data.session) {
      ready = true;
      showForm();
    } else {
      showInvalid();
    }
  }, 2500);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    const pw = document.getElementById('newPassword').value;
    const confirm = document.getElementById('confirmNewPassword').value;

    if (pw.length < 6) {
      showAuthAlert(alertBox, 'Password must be at least 6 characters long.', 'error');
      return;
    }
    if (pw !== confirm) {
      showAuthAlert(alertBox, 'Passwords do not match.', 'error');
      return;
    }

    setButtonLoading(btn, true, 'Updating...');
    try {
      const { error } = await client.auth.updateUser({ password: pw });
      if (error) {
        showAuthAlert(alertBox, error.message, 'error');
        setButtonLoading(btn, false, 'Update password');
        return;
      }

      showAuthAlert(alertBox, 'Password updated! Redirecting to sign in...', 'success');
      form.style.display = 'none';
      await client.auth.signOut(); // force a fresh login with the new password
      setTimeout(() => { window.location.href = '/login'; }, 1500);
    } catch (err) {
      showAuthAlert(alertBox, 'Something went wrong. Please try again.', 'error');
      setButtonLoading(btn, false, 'Update password');
    }
  });
}
