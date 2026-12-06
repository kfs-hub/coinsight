/**
 * Coinsight — New-User Onboarding, Safe Demo Mode & Interactive Spotlight Tour
 *
 * Features:
 *  1. Safe Demo Mode (sessionStorage-only, never writes to Supabase):
 *     Generates 6 months of realistic Indian transactions + active subscriptions
 *     relative to today so Dashboard, Transactions, Subscriptions, and Analytics ML Forecast
 *     are immediately rich and explorable.
 *  2. Dashboard Welcome Hero & 4-Step Getting Started Checklist:
 *     Guides new users with 0 transactions straight to Statement Upload, Add Transaction,
 *     Demo Preview, or the Quick Tour, and auto-checks milestones as they explore.
 *  3. Skippable 4-Step Interactive Spotlight Tour:
 *     Auto-starts once for brand-new users (0 transactions), and can be replayed anytime.
 */

(function () {
  'use strict';

  const DEMO_KEY = 'vw_demo_mode_v1';
  const CHECKLIST_DISMISS_PREFIX = 'vw_checklist_dismissed_';
  const TOUR_DONE_PREFIX = 'vw_tour_done_';
  const VISITED_ANALYTICS_KEY = 'vw_step_visited_analytics';
  const OPENED_CHAT_KEY = 'vw_step_opened_chat';

  // ─── 1. Safe Demo Mode Data Generator (Relative to Today) ─────────────────

  function formatIsoDate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function daysFromToday(offsetDays) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    return formatIsoDate(d);
  }

  function monthDate(monthsAgo, dayOfMonth) {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
    const maxDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(dayOfMonth, maxDay));
    // Never generate a transaction in the future
    if (target > now) {
      target.setTime(now.getTime());
    }
    return formatIsoDate(target);
  }

  let cachedDemoTx = null;
  let cachedDemoSubs = null;

  function buildDemoTransactions() {
    if (cachedDemoTx) return cachedDemoTx;

    const txs = [];
    let idCounter = 1;
    const push = (monthsAgo, day, type, amount, category, description) => {
      const dateStr = monthDate(monthsAgo, day);
      txs.push({
        id: `demo-tx-${idCounter++}`,
        type,
        amount: Number(amount.toFixed(2)),
        category,
        description,
        transaction_date: dateStr,
        created_at: `${dateStr}T10:00:00.000Z`,
        _demo: true
      });
    };

    // 6 full historical months + current month (ensures Analytics ML Forecast renders!)
    const monthlyProfile = [
      { salary: 82000, rent: 18500, groceries: [3400, 2950], dining: [640, 890, 520], transport: [420, 680], shopping: 2800, bills: 2150, health: 900 },
      { salary: 82000, rent: 18500, groceries: [3150, 2600], dining: [780, 1120, 490], transport: [390, 740], shopping: 3650, bills: 2300, health: 0 },
      { salary: 85000, rent: 18500, groceries: [3600, 3100], dining: [920, 650, 1240], transport: [510, 820], shopping: 4200, bills: 2420, health: 1450 },
      { salary: 85000, rent: 18500, groceries: [3800, 2850], dining: [710, 980, 860], transport: [460, 690], shopping: 3100, bills: 2280, health: 0 },
      { salary: 88000, rent: 18500, groceries: [3500, 3250], dining: [1150, 820, 640], transport: [580, 710], shopping: 5400, bills: 2650, health: 1200 },
      { salary: 88000, rent: 18500, groceries: [3900, 3150], dining: [840, 1080, 790], transport: [490, 860], shopping: 3950, bills: 2490, health: 650 },
      { salary: 90000, rent: 18500, groceries: [3450, 2100], dining: [760, 940, 480], transport: [440, 620], shopping: 2750, bills: 2380, health: 0 }
    ];

    const nowDay = new Date().getDate();

    monthlyProfile.forEach((m, idx) => {
      const monthsAgo = 6 - idx; // 6, 5, 4, 3, 2, 1, 0 (current)
      const capDay = (d) => (monthsAgo === 0 ? Math.min(d, nowDay) : d);

      push(monthsAgo, capDay(1), 'income', m.salary, 'Salary', 'Monthly Salary Credit — Acme Tech Pvt Ltd');
      if (monthsAgo === 2) push(monthsAgo, 14, 'income', 14500, 'Freelance', 'UI Consultation Invoice #104');
      if (monthsAgo === 0 && nowDay >= 3) push(monthsAgo, capDay(3), 'income', 6500, 'Freelance', 'Design Review Payout');

      push(monthsAgo, capDay(2), 'expense', m.rent, 'Housing', 'Monthly Apartment Rent — UPI Transfer');
      push(monthsAgo, capDay(4), 'expense', m.bills, 'Bills & Utilities', 'BESCOM Electricity & JioFiber Broadband');
      push(monthsAgo, capDay(6), 'expense', m.groceries[0], 'Groceries', 'Blinkit & Zepto Weekly Groceries');
      push(monthsAgo, capDay(9), 'expense', m.dining[0], 'Food & Dining', 'Swiggy — Dinner Order');
      push(monthsAgo, capDay(11), 'expense', m.transport[0], 'Transport', 'Uber Airport & Metro Pass');
      push(monthsAgo, capDay(12), 'expense', 649, 'Subscriptions', 'Netflix Standard Plan');
      push(monthsAgo, capDay(15), 'expense', 119, 'Subscriptions', 'Spotify Premium Individual');
      push(monthsAgo, capDay(16), 'expense', m.dining[1], 'Food & Dining', 'Zomato — Weekend Lunch');
      push(monthsAgo, capDay(18), 'expense', m.shopping, 'Shopping', 'Amazon India — Electronics & Essentials');
      push(monthsAgo, capDay(19), 'expense', 149, 'Subscriptions', 'YouTube Premium Monthly');
      if (m.groceries[1]) push(monthsAgo, capDay(21), 'expense', m.groceries[1], 'Groceries', 'BigBasket Fresh Produce');
      push(monthsAgo, capDay(23), 'expense', m.transport[1], 'Transport', 'HPCL Fuel Station');
      push(monthsAgo, capDay(25), 'expense', m.dining[2], 'Food & Dining', 'Third Wave Coffee & Snacks');
      if (m.health > 0) push(monthsAgo, capDay(26), 'expense', m.health, 'Healthcare', 'Apollo Pharmacy & Lab Checkup');
      push(monthsAgo, capDay(27), 'expense', 299, 'Subscriptions', 'Amazon Prime Monthly');
    });

    txs.sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
    cachedDemoTx = txs;
    return cachedDemoTx;
  }

  function buildDemoSubscriptions() {
    if (cachedDemoSubs) return cachedDemoSubs;
    cachedDemoSubs = [
      {
        id: 'demo-sub-1',
        name: 'Netflix Standard',
        amount: 649,
        currency: 'INR',
        billing_cycle: 'monthly',
        category: 'Entertainment',
        payment_method: 'Credit Card',
        next_billing_date: daysFromToday(2),
        start_date: monthDate(6, 12),
        status: 'active',
        description: '4K / HD Streaming Plan',
        auto_create_transaction: true,
        reminder_days_before: 3,
        brand_color: '#e50914',
        _demo: true
      },
      {
        id: 'demo-sub-2',
        name: 'Spotify Premium',
        amount: 119,
        currency: 'INR',
        billing_cycle: 'monthly',
        category: 'Entertainment',
        payment_method: 'UPI AutoPay',
        next_billing_date: daysFromToday(6),
        start_date: monthDate(6, 15),
        status: 'active',
        description: 'Individual Music Plan',
        auto_create_transaction: true,
        reminder_days_before: 3,
        brand_color: '#1db954',
        _demo: true
      },
      {
        id: 'demo-sub-3',
        name: 'YouTube Premium',
        amount: 149,
        currency: 'INR',
        billing_cycle: 'monthly',
        category: 'Entertainment',
        payment_method: 'Credit Card',
        next_billing_date: daysFromToday(11),
        start_date: monthDate(5, 19),
        status: 'active',
        description: 'Ad-free YouTube & Music',
        auto_create_transaction: true,
        reminder_days_before: 3,
        brand_color: '#ff0000',
        _demo: true
      },
      {
        id: 'demo-sub-4',
        name: 'Amazon Prime',
        amount: 299,
        currency: 'INR',
        billing_cycle: 'monthly',
        category: 'Shopping',
        payment_method: 'UPI AutoPay',
        next_billing_date: daysFromToday(18),
        start_date: monthDate(4, 27),
        status: 'active',
        description: 'Prime Delivery & Prime Video',
        auto_create_transaction: true,
        reminder_days_before: 3,
        brand_color: '#00a8e1',
        _demo: true
      },
      {
        id: 'demo-sub-5',
        name: 'Google Gemini Advanced',
        amount: 1950,
        currency: 'INR',
        billing_cycle: 'monthly',
        category: 'Subscriptions',
        payment_method: 'Credit Card',
        next_billing_date: daysFromToday(24),
        start_date: monthDate(3, 8),
        status: 'active',
        description: 'AI Pro & 2TB Google One Storage',
        auto_create_transaction: true,
        reminder_days_before: 3,
        brand_color: '#4285f4',
        _demo: true
      },
      {
        id: 'demo-sub-6',
        name: 'Apple iCloud+',
        amount: 75,
        currency: 'INR',
        billing_cycle: 'monthly',
        category: 'Subscriptions',
        payment_method: 'Credit Card',
        next_billing_date: daysFromToday(29),
        start_date: monthDate(5, 4),
        status: 'paused',
        description: '50GB Cloud Backup',
        auto_create_transaction: false,
        reminder_days_before: 3,
        brand_color: '#94a3b8',
        _demo: true
      }
    ];
    return cachedDemoSubs;
  }

  function isDemoMode() {
    try {
      return sessionStorage.getItem(DEMO_KEY) === '1';
    } catch {
      return false;
    }
  }

  function enterDemoMode() {
    try {
      sessionStorage.setItem(DEMO_KEY, '1');
    } catch {}
    showToast('Demo Mode enabled — explore with 6 months of sample data.');
    window.location.reload();
  }

  function exitDemoMode(openUploadAfter = false) {
    try {
      sessionStorage.removeItem(DEMO_KEY);
      if (openUploadAfter) {
        sessionStorage.setItem('vw_open_upload_on_load', '1');
      }
    } catch {}
    window.location.reload();
  }

  function showToast(message) {
    let toast = document.getElementById('vwOnboardingToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'vwOnboardingToast';
      toast.className = 'vw-onb-toast';
      toast.setAttribute('role', 'status');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(toast._hideTimer);
    toast._hideTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 3200);
  }

  function renderDemoBanner() {
    const existing = document.getElementById('vwDemoBanner');
    if (!isDemoMode()) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;

    const navbar = document.querySelector('.navbar-top, .nav');
    if (!navbar || !navbar.parentNode) return;

    const banner = document.createElement('div');
    banner.id = 'vwDemoBanner';
    banner.className = 'vw-demo-banner';
    banner.innerHTML = `
      <div class="vw-demo-banner__inner">
        <div class="vw-demo-banner__info">
          <span class="vw-demo-banner__dot" aria-hidden="true"></span>
          <div class="vw-demo-banner__text">
            <strong>Demo Mode</strong>
            <span>— Exploring sample data. Your real Coinsight data is untouched.</span>
          </div>
        </div>
        <div class="vw-demo-banner__actions">
          <button type="button" class="btn btn-primary btn-sm" id="vwDemoUploadBtn">Upload My Statement</button>
          <button type="button" class="btn btn-secondary btn-sm" id="vwDemoExitBtn">Exit Demo</button>
        </div>
      </div>
    `;

    navbar.insertAdjacentElement('afterend', banner);
    banner.querySelector('#vwDemoUploadBtn')?.addEventListener('click', () => exitDemoMode(true));
    banner.querySelector('#vwDemoExitBtn')?.addEventListener('click', () => exitDemoMode(false));
  }

  // ─── 2. Milestone Tracking & Dashboard Welcome Hero + Checklist ───────────

  function trackPageMilestones() {
    const path = window.location.pathname.replace(/\.html$/, '');
    if (path.endsWith('/analytics')) {
      try { localStorage.setItem(VISITED_ANALYTICS_KEY, '1'); } catch {}
    }

    // Track AI Assistant open
    document.addEventListener('click', (e) => {
      if (e.target.closest('.vw-chat-launcher')) {
        try { localStorage.setItem(OPENED_CHAT_KEY, '1'); } catch {}
      }
    }, true);
  }

  function getChecklistDismissKey(userId) {
    return `${CHECKLIST_DISMISS_PREFIX}${userId || 'anon'}`;
  }

  const TOUR_PAGES = ['dashboard', 'transactions', 'subscriptions', 'analytics', 'profile'];

  function getCurrentPageKey() {
    const path = window.location.pathname.replace(/\.html$/, '').replace(/\/+$/, '');
    const segment = path.split('/').pop() || '';
    return TOUR_PAGES.includes(segment) ? segment : null;
  }

  function getTourDoneKey(userId, pageKey) {
    const page = pageKey || getCurrentPageKey() || 'dashboard';
    return `${TOUR_DONE_PREFIX}${userId || 'anon'}_${page}`;
  }

  function markAllToursDone(userId) {
    TOUR_PAGES.forEach((p) => {
      try { localStorage.setItem(getTourDoneKey(userId, p), '1'); } catch {}
    });
  }

  function resetAllToursAndReplay() {
    try {
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(TOUR_DONE_PREFIX)) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {}
    window.location.href = '/dashboard';
  }

  function openAddTransactionModal() {
    const btn = document.querySelector('[data-open-modal="transactionModal"]');
    if (btn) btn.click();
  }

  function openChatAssistant() {
    const btn = document.querySelector('.vw-chat-launcher');
    if (btn) {
      btn.click();
    } else {
      showToast('Click the assistant button in the bottom-right corner to open Coinsight AI.');
    }
  }

  function renderDashboardOnboarding(txList = [], subList = [], user = null) {
    const mount = document.getElementById('onboardingMount');
    if (!mount) return;

    const demo = isDemoMode();
    const userId = user?.id || 'anon';
    const hasTx = Array.isArray(txList) && txList.length > 0;
    const hasSub = Array.isArray(subList) && subList.length > 0;
    const visitedAnalytics = localStorage.getItem(VISITED_ANALYTICS_KEY) === '1';
    const openedChat = localStorage.getItem(OPENED_CHAT_KEY) === '1';
    const dismissedChecklist = localStorage.getItem(getChecklistDismissKey(userId)) === '1';

    const showWelcomeHero = !demo && !hasTx;
    const steps = [
      {
        id: 'tx',
        label: 'Import statement or add a transaction',
        done: hasTx,
        onClick: () => (typeof window.openStatementUploadModal === 'function' ? window.openStatementUploadModal() : openAddTransactionModal())
      },
      {
        id: 'sub',
        label: 'Track a recurring subscription',
        done: hasSub,
        onClick: () => { window.location.href = '/subscriptions'; }
      },
      {
        id: 'analytics',
        label: 'Explore Analytics & AI Forecast',
        done: visitedAnalytics,
        onClick: () => { window.location.href = '/analytics'; }
      },
      {
        id: 'ai',
        label: 'Try the Coinsight AI Assistant',
        done: openedChat,
        onClick: () => openChatAssistant()
      }
    ];

    const completedCount = steps.filter(s => s.done).length;
    const allDone = completedCount === steps.length;
    const showChecklist = !demo && !dismissedChecklist && !allDone;

    if (!showWelcomeHero && !showChecklist) {
      mount.innerHTML = '';
      mount.style.display = 'none';
      return;
    }

    mount.style.display = '';
    const firstName = user
      ? (typeof getUserDisplayName === 'function' ? getUserDisplayName(user) : (user.email || '').split('@')[0]).split(' ')[0]
      : '';

    const heroHtml = showWelcomeHero ? `
      <section class="vw-welcome-hero" aria-label="Welcome to Coinsight">
        <div class="vw-welcome-hero__top">
          <div>
            <span class="vw-welcome-hero__eyebrow">
              <svg width="13" height="13" viewBox="0 0 512 512" fill="none" aria-hidden="true"><path d="M 433.7 208.4 A 184 184 0 1 1 303.6 78.3" stroke="currentColor" stroke-width="52" stroke-linecap="round"/><path d="M 156 304 L 224 236 L 268 276 L 336 192" stroke="#38bdf8" stroke-width="50" stroke-linecap="round" stroke-linejoin="round"/><circle cx="394" cy="122" r="34" fill="#10b981"/></svg>
              Quick Start
            </span>
            <h2 class="vw-welcome-hero__title">Welcome${firstName ? `, <em>${escapeSimple(firstName)}</em>` : ' to <em>Coinsight</em>'}. Let’s set up your account.</h2>
            <p class="vw-welcome-hero__subtitle">
              Your dashboard updates automatically with spending charts, recurring bill tracking, and AI expense forecasts. Pick the fastest way to get started:
            </p>
          </div>
          <button type="button" class="vw-welcome-hero__tour-link" id="vwStartTourBtn">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>
            Take 30-sec Tour
          </button>
        </div>

        <div class="vw-welcome-paths">
          <button type="button" class="vw-path-card vw-path-card--primary" id="vwHeroUploadBtn">
            <div class="vw-path-card__head">
              <span class="vw-path-card__icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              </span>
              <span class="vw-path-card__badge">Fastest · 10 sec</span>
            </div>
            <div class="vw-path-card__title">Upload Bank Statement</div>
            <div class="vw-path-card__desc">Drop HDFC, SBI, ICICI, Axis, or Kotak PDF, Excel, or CSV. Parsed 100% locally on your device &amp; auto-detects subscriptions.</div>
            <span class="vw-path-card__cta">Import statement &rarr;</span>
          </button>

          <button type="button" class="vw-path-card" id="vwHeroAddBtn">
            <div class="vw-path-card__head">
              <span class="vw-path-card__icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </span>
            </div>
            <div class="vw-path-card__title">Add First Transaction</div>
            <div class="vw-path-card__desc">Log a salary credit, daily expense, or monthly bill manually to see your live balance and category breakdown.</div>
            <span class="vw-path-card__cta">Record transaction &rarr;</span>
          </button>

          <button type="button" class="vw-path-card" id="vwHeroDemoBtn">
            <div class="vw-path-card__head">
              <span class="vw-path-card__icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
              </span>
            </div>
            <div class="vw-path-card__title">Preview with Demo Data</div>
            <div class="vw-path-card__desc">Explore all charts, subscriptions, and 6-month AI forecasts with safe sample data — zero changes to your account.</div>
            <span class="vw-path-card__cta">Launch Demo Mode &rarr;</span>
          </button>
        </div>
      </section>
    ` : '';

    const pct = Math.round((completedCount / steps.length) * 100);
    const checklistHtml = showChecklist ? `
      <section class="vw-checklist-card" aria-label="Getting Started Checklist">
        <div class="vw-checklist-header">
          <div class="vw-checklist-title-wrap">
            <h3 class="vw-checklist-title">Getting Started</h3>
            <span class="vw-checklist-progress-pill">${completedCount} of ${steps.length} complete</span>
          </div>
          <button type="button" class="vw-checklist-dismiss" id="vwDismissChecklistBtn">Dismiss</button>
        </div>
        <div class="vw-checklist-bar" aria-hidden="true">
          <div class="vw-checklist-bar__fill" style="width: ${pct}%;"></div>
        </div>
        <div class="vw-checklist-grid">
          ${steps.map(s => `
            <button type="button" class="vw-check-item ${s.done ? 'is-done' : ''}" data-check-step="${s.id}">
              <span class="vw-check-circle" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              </span>
              <span class="vw-check-label">${s.label}</span>
            </button>
          `).join('')}
        </div>
      </section>
    ` : '';

    mount.innerHTML = `<div class="vw-onboarding-stack">${heroHtml}${checklistHtml}</div>`;

    mount.querySelector('#vwHeroUploadBtn')?.addEventListener('click', () => {
      if (typeof window.openStatementUploadModal === 'function') window.openStatementUploadModal();
    });
    mount.querySelector('#vwHeroAddBtn')?.addEventListener('click', openAddTransactionModal);
    mount.querySelector('#vwHeroDemoBtn')?.addEventListener('click', enterDemoMode);
    mount.querySelector('#vwStartTourBtn')?.addEventListener('click', () => startTour(true, userId));

    mount.querySelector('#vwDismissChecklistBtn')?.addEventListener('click', () => {
      try { localStorage.setItem(getChecklistDismissKey(userId), '1'); } catch {}
      mount.querySelector('.vw-checklist-card')?.remove();
      if (!mount.querySelector('.vw-welcome-hero')) mount.style.display = 'none';
    });

    steps.forEach(s => {
      const btn = mount.querySelector(`[data-check-step="${s.id}"]`);
      if (btn) btn.addEventListener('click', s.onClick);
    });
  }

  // ─── 3. Per-Page Skippable Interactive Spotlight Tours ────────────────────

  let activeTourCleanup = null;

  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getStepsForPage(pageKey) {
    const navStep = {
      selector: () => {
        const desktopNav = document.querySelector('.nav-links');
        if (isElementVisible(desktopNav)) return desktopNav;
        const mobileNav = document.querySelector('.mobile-nav');
        return isElementVisible(mobileNav) ? mobileNav : null;
      },
      title: 'Navigate Your 5 Core Views',
      body: 'Switch seamlessly between Overview, your searchable Transactions ledger, Subscriptions tracker, AI Analytics & Forecasting, and Profile settings.'
    };

    const toursByPage = {
      dashboard: [
        {
          selector: '#uploadStatementBtn',
          title: 'Import Bank Statements in Seconds',
          body: 'Upload PDF, Excel, or CSV statements from HDFC, SBI, ICICI, Axis, Kotak, and more. Everything is parsed 100% locally on your device — even password-protected PDFs.'
        },
        {
          selector: '.nav-btn-add',
          title: 'Quick-Add Any Transaction',
          body: 'Log income, daily expenses, or recurring bills from any page. Subscriptions automatically sync to your renewal tracker.'
        },
        navStep,
        {
          selector: '.vw-chat-launcher',
          title: 'Meet Your Coinsight AI Assistant',
          body: 'Ask questions like “How much did I spend on dining this month?” or type “Spent ₹250 on Swiggy” to draft and save a transaction.'
        }
      ],
      transactions: [
        {
          selector: '.toolbar',
          title: 'Instant Search & Multi-Filters',
          body: 'Search by merchant, description, or amount, and filter by Income/Expense, Category, or Month with zero network wait.'
        },
        {
          selector: '.table-container',
          title: 'Audit, Edit & Delete Entries',
          body: 'Every transaction in your ledger appears here. Use the edit and delete buttons on any row to fix categories, amounts, or notes anytime.'
        },
        {
          selector: () => document.getElementById('txPaginationControls')?.parentElement || document.getElementById('txPaginationControls'),
          title: 'Fast Paginated Browsing',
          body: 'Switch between 25, 50, or 100 rows per page and jump cleanly across thousands of imported transactions without lag.'
        },
        {
          selector: '#uploadStatementBtn',
          title: 'Bulk Import Bank Statements',
          body: 'Drop a full statement here to parse, review, edit, and import hundreds of transactions in one shot.'
        }
      ],
      subscriptions: [
        {
          selector: '.sub-header-actions',
          title: '3-Day Renewal Alerts & Quick Add',
          body: 'Turn on desktop/mobile push notifications 3 days before a charge hits, or add a new recurring service anytime.'
        },
        {
          selector: '.stats-grid',
          title: 'Monthly Burn & Annual Run Rate',
          body: 'All weekly, quarterly, and yearly plans are automatically normalized into your true monthly burn and projected 12-month cost.'
        },
        {
          selector: () => document.getElementById('upcomingTimelineStrip')?.closest('section') || document.getElementById('upcomingTimelineStrip'),
          title: '30-Day Renewal Timeline',
          body: 'See every upcoming renewal due over the next 30 days in chronological order so no surprise charge slips past you.'
        },
        {
          selector: '.sub-controls-bar',
          title: 'Filter, Sort & Switch Views',
          body: 'Filter by active/paused status or billing cycle, sort by renewal date or cost, and switch between Card Grid and Table views.'
        }
      ],
      analytics: [
        {
          selector: '.stats-grid',
          title: 'Spending Velocity & Key Signals',
          body: 'Track your Month-over-Month spend trend, top spending category, average daily outflow, and next-month AI projection at a glance.'
        },
        {
          selector: '.charts-grid',
          title: 'Category & Cash-Flow Breakdown',
          body: 'Compare spending volume across categories side-by-side with your overall income vs. expense cash-flow ratio.'
        },
        {
          selector: () => document.getElementById('forecastSourceBadge')?.closest('.card') || document.getElementById('mlForecastChart')?.closest('.card'),
          title: 'AI Expense Forecasting',
          body: 'With 3+ complete months of data, Coinsight runs walk-forward regression models to predict next month’s spend with a 95% confidence band.'
        },
        {
          selector: () => document.getElementById('analyticsInsightsContainer')?.closest('.card') || document.getElementById('analyticsInsightsContainer'),
          title: 'Automated Smart Insights',
          body: 'Highlights spending spikes, savings pacing, and subscription commitment ratios automatically as new data comes in.'
        }
      ],
      profile: [
        {
          selector: '#profileForm',
          title: 'Manage Your Coinsight Profile',
          body: 'Update your display name and view your connected Supabase / Google account details.'
        },
        {
          selector: () => document.getElementById('prefDeviceNotifications')?.closest('div[style*="border-top"]') || document.getElementById('btnTestNotification'),
          title: 'Device Push Notifications',
          body: 'Enable or test native 3-day renewal alerts directly on this browser or phone.'
        },
        {
          selector: () => document.getElementById('btnReplayTour')?.closest('div[style*="border-top"]') || document.getElementById('btnReplayTour'),
          title: 'Replay Tours & Demo Sandbox',
          body: 'Come back here anytime to replay every page’s walkthrough, explore safe Demo Mode, or export a full CSV backup of your data.'
        }
      ]
    };

    return toursByPage[pageKey] || toursByPage.dashboard;
  }

  function startTour(force = false, userId = null, pageKey = null) {
    const activePage = pageKey || getCurrentPageKey() || 'dashboard';
    const key = getTourDoneKey(userId, activePage);
    if (!force && localStorage.getItem(key) === '1') return;

    if (activeTourCleanup) activeTourCleanup();

    const rawSteps = getStepsForPage(activePage);

    const resolveTarget = (step) => {
      if (typeof step.selector === 'function') {
        const el = step.selector();
        return isElementVisible(el) ? el : null;
      }
      const el = document.querySelector(step.selector);
      return isElementVisible(el) ? el : null;
    };

    const steps = rawSteps.filter(s => resolveTarget(s) !== null);
    if (!steps.length) return;

    let stepIndex = 0;

    const ring = document.createElement('div');
    ring.className = 'vw-tour-ring';
    ring.id = 'vwTourRing';

    const tooltip = document.createElement('div');
    tooltip.className = 'vw-tour-tooltip';
    tooltip.id = 'vwTourTooltip';
    tooltip.setAttribute('role', 'dialog');
    tooltip.setAttribute('aria-modal', 'true');

    document.body.appendChild(ring);
    document.body.appendChild(tooltip);

    function finishTour() {
      try { localStorage.setItem(key, '1'); } catch {}
      cleanup();
    }

    function skipAllTours() {
      markAllToursDone(userId);
      cleanup();
    }

    function cleanup() {
      window.removeEventListener('resize', positionCurrent);
      window.removeEventListener('scroll', positionCurrent, true);
      document.removeEventListener('keydown', onKeyDown);
      ring.remove();
      tooltip.remove();
      activeTourCleanup = null;
    }

    function positionCurrent() {
      const step = steps[stepIndex];
      const target = resolveTarget(step);
      if (!target) return;

      const rect = target.getBoundingClientRect();
      const pad = 7;
      const top = Math.max(8, rect.top - pad);
      const left = Math.max(8, rect.left - pad);
      const width = Math.min(rect.width + pad * 2, window.innerWidth - 16);
      const rawHeight = rect.height + pad * 2;
      const height = Math.min(rawHeight, window.innerHeight - top - 16);

      ring.style.top = `${top}px`;
      ring.style.left = `${left}px`;
      ring.style.width = `${width}px`;
      ring.style.height = `${Math.max(32, height)}px`;
      ring.style.borderRadius = height <= 56 ? '9999px' : '16px';

      // Position tooltip smartly below, above, or inside bottom-right if target fills viewport
      const ttRect = tooltip.getBoundingClientRect();
      const ttW = ttRect.width || 320;
      const ttH = ttRect.height || 185;
      const margin = 14;

      let ttTop = top + height + margin;
      if (ttTop + ttH > window.innerHeight - 12) {
        if (top - ttH - margin >= 12) {
          ttTop = top - ttH - margin;
        } else {
          ttTop = Math.max(12, window.innerHeight - ttH - 16);
        }
      }

      let ttLeft = left + width / 2 - ttW / 2;
      ttLeft = Math.min(Math.max(12, ttLeft), window.innerWidth - ttW - 12);

      tooltip.style.top = `${ttTop}px`;
      tooltip.style.left = `${ttLeft}px`;
    }

    function renderStep() {
      const step = steps[stepIndex];
      const isLast = stepIndex === steps.length - 1;
      const pageLabel = activePage.charAt(0).toUpperCase() + activePage.slice(1);

      tooltip.innerHTML = `
        <div class="vw-tour-tooltip__meta">
          <span class="vw-tour-step-badge">${pageLabel} · Step ${stepIndex + 1} of ${steps.length}</span>
          <div style="display: inline-flex; align-items: center; gap: 0.35rem;">
            <button type="button" class="vw-tour-skip" id="vwTourSkipBtn" title="Skip this page's tour">Skip</button>
            <button type="button" class="vw-tour-skip" id="vwTourSkipAllBtn" title="Disable tours on all pages">Skip all</button>
          </div>
        </div>
        <h3 class="vw-tour-tooltip__title">${step.title}</h3>
        <p class="vw-tour-tooltip__body">${step.body}</p>
        <div class="vw-tour-tooltip__footer">
          <div class="vw-tour-dots" aria-hidden="true">
            ${steps.map((_, i) => `<span class="vw-tour-dot ${i === stepIndex ? 'is-active' : ''}"></span>`).join('')}
          </div>
          <div class="vw-tour-btns">
            ${stepIndex > 0 ? '<button type="button" class="btn btn-secondary btn-sm" id="vwTourPrevBtn">Back</button>' : ''}
            <button type="button" class="btn btn-primary btn-sm" id="vwTourNextBtn">${isLast ? 'Got it' : 'Next'}</button>
          </div>
        </div>
      `;

      tooltip.querySelector('#vwTourSkipBtn')?.addEventListener('click', finishTour);
      tooltip.querySelector('#vwTourSkipAllBtn')?.addEventListener('click', skipAllTours);
      tooltip.querySelector('#vwTourPrevBtn')?.addEventListener('click', () => {
        if (stepIndex > 0) {
          stepIndex--;
          renderStep();
        }
      });
      tooltip.querySelector('#vwTourNextBtn')?.addEventListener('click', () => {
        if (isLast) {
          finishTour();
        } else {
          stepIndex++;
          renderStep();
        }
      });

      const target = resolveTarget(step);
      if (target) {
        const r = target.getBoundingClientRect();
        if (r.top < 76 || r.bottom > window.innerHeight - 24) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(positionCurrent, 320);
        }
      }

      requestAnimationFrame(positionCurrent);
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') {
        finishTour();
      } else if (e.key === 'ArrowRight') {
        if (stepIndex < steps.length - 1) {
          stepIndex++;
          renderStep();
        } else {
          finishTour();
        }
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        stepIndex--;
        renderStep();
      }
    }

    window.addEventListener('resize', positionCurrent);
    window.addEventListener('scroll', positionCurrent, true);
    document.addEventListener('keydown', onKeyDown);

    activeTourCleanup = cleanup;
    renderStep();
  }

  async function autoStartPageTour() {
    const pageKey = getCurrentPageKey();
    if (!pageKey) return;

    let userId = 'anon';
    try {
      const user = typeof getCurrentUser === 'function' ? await getCurrentUser() : null;
      if (user?.id) userId = user.id;
    } catch {}

    const key = getTourDoneKey(userId, pageKey);
    if (localStorage.getItem(key) === '1') return;

    // Wait briefly so initial page render & cached data paint cleanly before spotlighting
    setTimeout(() => {
      if (!document.getElementById('vwTourTooltip')) {
        startTour(false, userId, pageKey);
      }
    }, 750);
  }

  function escapeSimple(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Popular Indian Subscription Presets for actionable Subscriptions empty state
  const POPULAR_SUB_PRESETS = [
    { name: 'Netflix', amount: 199, category: 'Entertainment', logo: '/assets/subscriptions/netflix.svg' },
    { name: 'Spotify', amount: 119, category: 'Entertainment', logo: '/assets/subscriptions/spotify.svg' },
    { name: 'YouTube Premium', amount: 149, category: 'Entertainment', logo: '/assets/subscriptions/youtube.svg' },
    { name: 'Amazon Prime', amount: 299, category: 'Shopping', logo: '/assets/subscriptions/amazon-prime.svg' },
    { name: 'Apple iCloud+', amount: 75, category: 'Subscriptions', logo: '/assets/subscriptions/apple.svg' },
    { name: 'Google Gemini', amount: 1950, category: 'Subscriptions', logo: '/assets/subscriptions/google-gemini.svg' }
  ];

  // Auto-init across all pages
  document.addEventListener('DOMContentLoaded', () => {
    renderDemoBanner();
    trackPageMilestones();

    // If user clicked "Upload My Statement" from Demo Banner, open upload modal after reload
    try {
      if (sessionStorage.getItem('vw_open_upload_on_load') === '1') {
        sessionStorage.removeItem('vw_open_upload_on_load');
        setTimeout(() => {
          if (typeof window.openStatementUploadModal === 'function') {
            window.openStatementUploadModal();
          }
        }, 350);
        return;
      }
      if (sessionStorage.getItem('vw_replay_tour_on_dashboard') === '1' && window.location.pathname.includes('dashboard')) {
        sessionStorage.removeItem('vw_replay_tour_on_dashboard');
        setTimeout(() => startTour(true, null, 'dashboard'), 450);
        return;
      }
    } catch {}

    // Auto-start this page's spotlight tour ONCE on the user's first visit to it
    autoStartPageTour();
  });

  window.CoinOnboarding = {
    isDemoMode,
    enterDemoMode,
    exitDemoMode,
    getDemoTransactions: buildDemoTransactions,
    getDemoSubscriptions: buildDemoSubscriptions,
    renderDashboardOnboarding,
    startTour,
    resetAllToursAndReplay,
    showToast,
    POPULAR_SUB_PRESETS
  };
  window.VaultOnboarding = window.CoinOnboarding;
})();
