/**
 * VaultWealth — Supabase Client Configuration Template
 * Phase 4: Supabase Integration Configuration
 * 
 * Instructions:
 * 1. Create a free project on https://supabase.com
 * 2. Copy your Project URL and Anon Public Key from Project Settings -> API
 * 3. Replace the placeholder strings below.
 * 
 * SECURITY NOTE:
 * - Only put your 'anon' (public) key here.
 * - NEVER put your 'service_role' (secret) key in frontend JavaScript!
 */

const SUPABASE_CONFIG = {
  // Example: https://xyzcompany.supabase.co
  url: 'YOUR_SUPABASE_PROJECT_URL',
  // Example: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
  anonKey: 'YOUR_SUPABASE_ANON_KEY'
};

// Public Google OAuth Web Client ID (used with Google Identity Services + signInWithIdToken)
const GOOGLE_AUTH_CONFIG = {
  clientId: 'YOUR_GOOGLE_WEB_CLIENT_ID.apps.googleusercontent.com'
};
