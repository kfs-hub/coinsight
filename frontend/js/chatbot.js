/**
 * Coinsight — Coin Assistant chat widget
 *
 * Floating eye-tracking CoinBot launcher + obsidian-glass chat panel that
 * streams responses via SSE from POST /api/chat with the user's Supabase access
 * token (and optional Demo Mode sample data). Renders safe Markdown, supports
 * Stop / Copy / Regenerate / Retry, editable confirm cards with Undo, smart
 * auto-scroll, bot appearance customization, and per-user localStorage history.
 *
 * Depends on globals from supabase.js (getSupabaseClient, getCurrentUser)
 * and coin-bot.js (window.CoinBot).
 */
(function () {
  'use strict';
  if (window.__vwChatLoaded) return;
  window.__vwChatLoaded = true;

  const STORAGE_PREFIX = 'vw_chat_v2_';
  const LEGACY_STORAGE_KEY = 'vw_chat_history_v1';
  const BOT_STYLE_KEY = 'vw_bot_style_v1';
  const MAX_STORED = 60;
  const MAX_SENT = 12;
  const MAX_CHARS = 1500;
  const COUNTER_THRESHOLD = 1200;

  const FALLBACK_CATEGORIES = {
    expense: [
      'Food & Dining', 'Transport', 'Shopping', 'Bills & Utilities', 'Entertainment',
      'Education', 'Healthcare', 'Travel', 'Subscriptions', 'Other'
    ],
    income: [
      'Salary / Stipend', 'Freelance / Projects', 'Allowance / Pocket Money',
      'Investments / Returns', 'Other Income'
    ]
  };

  const STARTERS = {
    dashboard: [
      'How am I doing this month?',
      'Where can I cut back?',
      'Build me a monthly budget',
      'Add ₹250 for lunch today'
    ],
    transactions: [
      'Show my biggest expenses this month',
      'What did I spend on food last month?',
      'Add ₹250 for lunch today',
      'How do I upload a bank statement?'
    ],
    subscriptions: [
      'What do my subscriptions cost per year?',
      'Which subscriptions renew soon?',
      'Find subscriptions I could cancel',
      'Where can I cut back?'
    ],
    analytics: [
      'Show my 6-month trend',
      'Compare this month with last month',
      'Which category grew the most?',
      'Build me a monthly budget'
    ],
    profile: [
      'How do I export my data?',
      'What is demo mode?',
      'Help me save ₹10,000 in 4 months',
      'What can you help me with?'
    ]
  };

  const ICONS = {
    spark: '<svg width="16" height="16" viewBox="0 0 512 512" fill="none" aria-hidden="true"><path d="M 433.7 208.4 A 184 184 0 1 1 303.6 78.3" stroke="currentColor" stroke-width="50" stroke-linecap="round"/><path d="M 156 304 L 224 236 L 268 276 L 336 192" stroke="#38bdf8" stroke-width="48" stroke-linecap="round" stroke-linejoin="round"/><circle cx="394" cy="122" r="34" fill="#10b981"/></svg>',
    palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="9.5" cy="9.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="14.5" cy="9.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="8.5" cy="14" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.2" fill="currentColor" stroke="none"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
  };

  const POKE_CYCLE = ['wink', 'swirl', 'orbit', 'burst', 'comet'];

  // ── State ────────────────────────────────────────────────────────────────
  /** @type {{role:'user'|'assistant'|'card', text?:string, error?:boolean, stopped?:boolean, draft?:object, status?:string, savedId?:string|null, errorText?:string, editing?:boolean, ts?:number}[]} */
  let messages = [];
  let lastSuggestions = [];
  let busy = false;
  let unread = false;
  let userId = null;
  let firstName = '';
  let abortCtrl = null;
  let styleDrawerOpen = false;
  let pokeIdx = 0;
  let els = {};

  // Live CoinBot instances
  let launcherBot = null;
  let headerBot = null;
  let welcomeBot = null;
  let typingBot = null;
  let botStyle = loadBotStyle();

  const getBotEngine = () => window.CoinBot || window.VaultBot;
  const getOnboarding = () => window.CoinOnboarding || window.VaultOnboarding;
  const isDemo = () => Boolean(getOnboarding()?.isDemoMode?.());
  const currentPage = () => location.pathname.replace(/^\/|\.html$/g, '') || 'dashboard';
  const isPhone = () => window.matchMedia('(max-width: 600px)').matches;
  const hasBotEngine = () => typeof getBotEngine()?.create === 'function';

  function loadBotStyle() {
    try {
      const raw = JSON.parse(localStorage.getItem(BOT_STYLE_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        return {
          theme: typeof raw.theme === 'string' ? raw.theme : 'pearl',
          shape: typeof raw.shape === 'string' ? raw.shape : 'cercle'
        };
      }
    } catch { /* ignore */ }
    return { theme: 'pearl', shape: 'cercle' };
  }

  function saveBotStyle() {
    try { localStorage.setItem(BOT_STYLE_KEY, JSON.stringify(botStyle)); } catch { /* quota */ }
  }

  function activeThemeMeta() {
    const list = getBotEngine()?.THEMES || [];
    return list.find(t => t.id === botStyle.theme) || list[0] || { glow: 'rgba(165, 180, 252, 0.35)' };
  }

  function applyBotStyle() {
    const meta = activeThemeMeta();
    if (els.launcher) els.launcher.style.setProperty('--vw-bot-glow', meta.glow);
    if (els.panel) els.panel.style.setProperty('--vw-bot-glow', meta.glow);
    [launcherBot, headerBot, welcomeBot, typingBot].forEach(bot => {
      if (!bot) return;
      bot.setTheme(botStyle.theme);
      bot.setShape(botStyle.shape);
    });
    if (els.styleDrawer) {
      els.styleDrawer.querySelectorAll('[data-bot-theme]').forEach(btn => {
        const active = btn.dataset.botTheme === botStyle.theme;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      els.styleDrawer.querySelectorAll('[data-bot-shape]').forEach(btn => {
        const active = btn.dataset.botShape === botStyle.shape;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }
  }

  function setStatusText(label) {
    if (!els.subtitleText) return;
    els.subtitleText.textContent = label || 'Ready to help';
  }

  function setBotState(stateId) {
    headerBot?.setState(stateId);
    if (!els.panel?.classList.contains('is-open')) {
      launcherBot?.setState(stateId === 'idle' && unread ? 'notify' : stateId);
    }
  }

  function pokeBot(bot) {
    if (!bot || busy) return;
    const nextState = POKE_CYCLE[pokeIdx % POKE_CYCLE.length];
    pokeIdx += 1;
    const dur = nextState === 'wink' ? 1100 : nextState === 'swirl' ? 1400 : 1850;
    bot.pulse(nextState, dur, 'idle');
    bot.flashExpression('heureux', dur + 400, 'neutre');
  }

  function getCategories(type) {
    const source = typeof CATEGORIES !== 'undefined' ? CATEGORIES : FALLBACK_CATEGORIES;
    return source[type] || FALLBACK_CATEGORIES[type] || FALLBACK_CATEGORIES.expense;
  }

  function storageKey() {
    if (!userId) return null;
    return `${STORAGE_PREFIX}${userId}${isDemo() ? '_demo' : ''}`;
  }

  function loadHistory() {
    const key = storageKey();
    if (!key) return [];
    try {
      const raw = JSON.parse(localStorage.getItem(key) || 'null');
      if (Array.isArray(raw)) return raw.slice(-MAX_STORED);

      // One-time migration from legacy sessionStorage key
      const legacyRaw = sessionStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        sessionStorage.removeItem(LEGACY_STORAGE_KEY);
        if (Array.isArray(parsed) && parsed.length) {
          const migrated = parsed.slice(-MAX_STORED).map(m => ({ ...m, ts: m.ts || Date.now() }));
          localStorage.setItem(key, JSON.stringify(migrated));
          return migrated;
        }
      }
    } catch { /* ignore storage errors */ }
    return [];
  }

  function saveHistory() {
    const key = storageKey();
    if (!key) return;
    try {
      const compact = messages.slice(-MAX_STORED).map(m => {
        if (m.role === 'card') {
          const { editing, ...rest } = m;
          return rest;
        }
        return m;
      });
      localStorage.setItem(key, JSON.stringify(compact));
    } catch { /* quota */ }
  }

  // ── Helpers ──────────────────────────────────────────────────────────────
  const pad = n => String(n).padStart(2, '0');
  function localDate() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function addDaysLocal(iso, days) {
    try {
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(y, m - 1, d + days);
      return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    } catch { return iso; }
  }
  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function inr(n) {
    const v = Number(n) || 0;
    return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function prettyDate(iso) {
    try {
      const [y, m, d] = iso.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch { return iso; }
  }
  function getGreeting() {
    const hr = new Date().getHours();
    const base = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    return firstName ? `${base}, ${firstName}` : base;
  }

  /** Minimal, XSS-safe Markdown: escapes first, then adds a whitelisted subset. */
  function inline(s) {
    return s
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, '$1<em>$2</em>');
  }
  function renderMarkdown(src) {
    const lines = esc(src).split(/\r?\n/);
    const isRow = l => /^\s*\|.*\|\s*$/.test(l);
    const isSep = l => /^\s*\|?[\s:|-]+\|?\s*$/.test(l) && l.includes('-');
    const isBullet = l => /^\s*[-*•]\s+/.test(l);
    const isNum = l => /^\s*\d+[.)]\s+/.test(l);
    const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => inline(c.trim()));
    let html = '';
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(line)) { i++; continue; }
      if (isRow(line) && i + 1 < lines.length && isSep(lines[i + 1])) {
        const head = cells(line);
        i += 2;
        let body = '';
        while (i < lines.length && isRow(lines[i])) { body += `<tr>${cells(lines[i]).map(c => `<td>${c}</td>`).join('')}</tr>`; i++; }
        html += `<div class="vw-table-wrap"><table><thead><tr>${head.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
        continue;
      }
      const h = line.match(/^\s*#{1,6}\s+(.*)$/);
      if (h) { html += `<h4>${inline(h[1])}</h4>`; i++; continue; }
      if (isBullet(line) || isNum(line)) {
        const ordered = isNum(line);
        const test = ordered ? isNum : isBullet;
        const strip = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*•]\s+/;
        let items = '';
        while (i < lines.length && test(lines[i])) { items += `<li>${inline(lines[i].replace(strip, ''))}</li>`; i++; }
        html += ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
        continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !isBullet(lines[i]) && !isNum(lines[i]) && !/^\s*#{1,6}\s/.test(lines[i]) && !isRow(lines[i])) {
        para.push(inline(lines[i])); i++;
      }
      if (!para.length) { para.push(inline(line)); i++; }
      html += `<p>${para.join('<br>')}</p>`;
    }
    return html;
  }

  /** Client SSE parser supporting named `event:` and multi-line `data:`. */
  function createSseParser(onEvent) {
    let buffer = '';
    return function push(chunk) {
      if (!chunk) return;
      buffer += String(chunk);
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        if (!block.trim()) continue;
        let eventName = 'message';
        const dataLines = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
        }
        if (!dataLines.length) continue;
        const raw = dataLines.join('\n').trim();
        if (!raw || raw === '[DONE]') continue;
        try {
          onEvent(eventName, JSON.parse(raw));
        } catch { /* ignore malformed frame */ }
      }
    };
  }

  // ── DOM ──────────────────────────────────────────────────────────────────
  function buildStyleDrawerHtml() {
    if (!hasBotEngine()) return '';
    const botApi = getBotEngine();
    const themes = botApi.THEMES || [];
    const shapes = botApi.SHAPES || [];
    return `
      <div class="vw-style-drawer" id="vwChatStyleDrawer" hidden>
        <div class="vw-style-row">
          <span class="vw-style-label">Color</span>
          <div class="vw-swatches" role="group" aria-label="Bot color">
            ${themes.map(t => `
              <button type="button" class="vw-swatch ${t.id === botStyle.theme ? 'is-active' : ''}"
                data-bot-theme="${esc(t.id)}" title="${esc(t.label)}" aria-label="${esc(t.label)} theme"
                aria-pressed="${t.id === botStyle.theme}"
                style="--sw-body:${esc(t.body)};--sw-eye:${esc(t.eye)}"></button>`).join('')}
          </div>
        </div>
        <div class="vw-style-row">
          <span class="vw-style-label">Shape</span>
          <div class="vw-shape-pills" role="group" aria-label="Bot shape">
            ${shapes.map(s => `
              <button type="button" class="vw-shape-pill ${s.id === botStyle.shape ? 'is-active' : ''}"
                data-bot-shape="${esc(s.id)}" aria-pressed="${s.id === botStyle.shape}">${esc(s.label)}</button>`).join('')}
          </div>
        </div>
      </div>`;
  }

  function build() {
    const launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'vw-chat-launcher';
    launcher.id = 'vwChatLauncher';
    launcher.setAttribute('aria-label', 'Open Coinsight AI assistant');
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-controls', 'vwChatPanel');
    launcher.innerHTML = `<span class="vw-launcher-bot" id="vwLauncherBot"></span><span class="vw-launcher-badge" id="vwChatBadge" hidden></span>`;

    const panel = document.createElement('section');
    panel.className = 'vw-chat-panel';
    panel.id = 'vwChatPanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Coinsight AI assistant');
    panel.innerHTML = `
      <header class="vw-chat-header">
        <button type="button" class="vw-chat-avatar" id="vwHeaderBotBtn" title="Say hi to Coinsight AI" aria-label="Interact with Coinsight AI avatar"></button>
        <div class="vw-chat-title">
          <div class="vw-chat-title-row">
            <strong>Coinsight AI</strong>
            <span class="vw-chat-brand-mark" aria-hidden="true">${ICONS.spark}</span>
          </div>
          <span class="vw-chat-sub"><span class="vw-chat-sub-text" id="vwChatSubtitle">Ready to help</span>${isDemo() ? '<em class="vw-demo-pill">Demo data</em>' : ''}</span>
        </div>
        ${hasBotEngine() ? `<button type="button" class="vw-chat-icon-btn" id="vwChatStyleToggle" title="Customize assistant" aria-label="Customize assistant appearance" aria-expanded="false">${ICONS.palette}</button>` : ''}
        <button type="button" class="vw-chat-icon-btn" id="vwChatReset" title="New chat" aria-label="Start a new chat">${ICONS.reset}</button>
        <button type="button" class="vw-chat-icon-btn" id="vwChatClose" title="Close" aria-label="Close assistant">${ICONS.close}</button>
      </header>
      ${buildStyleDrawerHtml()}
      <div class="vw-chat-messages" id="vwChatMessages" aria-live="polite"></div>
      <div class="vw-jump-wrap">
        <button type="button" class="vw-jump" id="vwChatJump" aria-label="Scroll to latest message" hidden>↓ New message</button>
      </div>
      <div class="vw-chat-suggestions" id="vwChatSuggestions"></div>
      <form class="vw-chat-form" id="vwChatForm" autocomplete="off">
        <textarea class="vw-chat-input" id="vwChatInput" rows="1" maxlength="${MAX_CHARS}"
          placeholder="Ask about your spending, budget, savings…" aria-label="Message Coinsight AI"></textarea>
        <span class="vw-counter" id="vwChatCounter" hidden></span>
        <button type="submit" class="vw-chat-send" id="vwChatSend" aria-label="Send message" disabled>${ICONS.send}</button>
      </form>
      <div class="vw-chat-foot">AI can make mistakes · General guidance · <kbd>Ctrl</kbd>+<kbd>/</kbd></div>`;

    document.body.append(launcher, panel);
    els = {
      launcher,
      launcherSlot: launcher.querySelector('#vwLauncherBot'),
      badge: launcher.querySelector('#vwChatBadge'),
      panel,
      headerBotBtn: panel.querySelector('#vwHeaderBotBtn'),
      subtitleText: panel.querySelector('#vwChatSubtitle'),
      styleToggle: panel.querySelector('#vwChatStyleToggle'),
      styleDrawer: panel.querySelector('#vwChatStyleDrawer'),
      list: panel.querySelector('#vwChatMessages'),
      jump: panel.querySelector('#vwChatJump'),
      suggestions: panel.querySelector('#vwChatSuggestions'),
      form: panel.querySelector('#vwChatForm'),
      input: panel.querySelector('#vwChatInput'),
      counter: panel.querySelector('#vwChatCounter'),
      send: panel.querySelector('#vwChatSend')
    };

    // Mount live eye-tracking CoinBots (or fallback icon)
    if (hasBotEngine()) {
      const botApi = getBotEngine();
      launcherBot = botApi.create({
        size: 54,
        viewBoxHalf: 146,
        theme: botStyle.theme,
        shape: botStyle.shape,
        follow: true,
        yawMax: 24,
        pitchMax: 18,
        ariaLabel: 'Coinsight AI assistant'
      });
      els.launcherSlot.appendChild(launcherBot.el);

      headerBot = botApi.create({
        size: 38,
        viewBoxHalf: 148,
        theme: botStyle.theme,
        shape: botStyle.shape,
        follow: true,
        paused: true,
        yawMax: 24,
        pitchMax: 18,
        ariaLabel: 'Coinsight AI avatar'
      });
      els.headerBotBtn.appendChild(headerBot.el);
    } else {
      els.launcherSlot.innerHTML = ICONS.spark;
      els.headerBotBtn.innerHTML = ICONS.spark;
    }

    applyBotStyle();

    launcher.addEventListener('click', () => {
      const opening = !els.panel.classList.contains('is-open');
      toggle(opening);
    });
    launcher.addEventListener('pointerenter', () => {
      if (!busy && !unread) launcherBot?.setExpression('curieux');
    });
    launcher.addEventListener('pointerleave', () => {
      if (!busy && !unread) launcherBot?.setExpression('neutre');
    });

    els.headerBotBtn.addEventListener('click', () => pokeBot(headerBot));

    els.styleToggle?.addEventListener('click', () => {
      styleDrawerOpen = !styleDrawerOpen;
      els.styleDrawer.hidden = !styleDrawerOpen;
      els.styleToggle.classList.toggle('is-active', styleDrawerOpen);
      els.styleToggle.setAttribute('aria-expanded', String(styleDrawerOpen));
      if (styleDrawerOpen) {
        headerBot?.flashExpression('curieux', 1200);
        welcomeBot?.flashExpression('curieux', 1200);
      }
    });

    els.styleDrawer?.addEventListener('click', e => {
      const themeBtn = e.target.closest('[data-bot-theme]');
      if (themeBtn) {
        botStyle.theme = themeBtn.dataset.botTheme;
        saveBotStyle();
        applyBotStyle();
        headerBot?.flashExpression('heureux', 900);
        welcomeBot?.flashExpression('heureux', 900);
        return;
      }
      const shapeBtn = e.target.closest('[data-bot-shape]');
      if (shapeBtn) {
        botStyle.shape = shapeBtn.dataset.botShape;
        saveBotStyle();
        applyBotStyle();
        headerBot?.flashExpression('excite', 900);
        welcomeBot?.flashExpression('excite', 900);
      }
    });

    panel.querySelector('#vwChatClose').addEventListener('click', () => toggle(false));
    panel.querySelector('#vwChatReset').addEventListener('click', resetChat);
    els.jump.addEventListener('click', () => {
      els.jump.hidden = true;
      scrollToEnd(true);
    });
    els.list.addEventListener('scroll', () => {
      if (nearBottom()) els.jump.hidden = true;
    }, { passive: true });
    els.form.addEventListener('submit', e => {
      e.preventDefault();
      if (busy) { abortCtrl?.abort(); return; }
      submit(els.input.value);
    });
    els.send.addEventListener('click', e => {
      if (busy) {
        e.preventDefault();
        abortCtrl?.abort();
      }
    });
    els.input.addEventListener('input', onInput);
    els.input.addEventListener('focus', () => {
      if (busy) return;
      headerBot?.setExpression('attentif');
      welcomeBot?.setExpression('attentif');
    });
    els.input.addEventListener('blur', () => {
      if (busy) return;
      headerBot?.setExpression('neutre');
      welcomeBot?.setExpression('neutre');
    });
    els.input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isPhone()) {
        e.preventDefault();
        if (!busy) submit(els.input.value);
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && panel.classList.contains('is-open')) {
        toggle(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '/' && !e.defaultPrevented && !e.altKey) {
        e.preventDefault();
        toggle(!panel.classList.contains('is-open'));
      }
    });

    render();
  }

  function setUnread(v) {
    unread = v;
    if (els.badge) els.badge.hidden = !v || hasBotEngine();
    if (launcherBot) {
      if (v) launcherBot.setState('notify');
      else if (!busy) launcherBot.setState('idle');
    }
  }

  function toggle(open) {
    els.panel.classList.toggle('is-open', open);
    els.launcher.classList.toggle('is-active', open);
    els.launcher.classList.toggle('is-hidden', open && isPhone());
    els.launcher.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('vw-chat-lock', open && isPhone());

    headerBot?.setPaused(!open);
    welcomeBot?.setPaused(!open);
    launcherBot?.setPaused(open && isPhone());

    if (open) {
      setUnread(false);
      els.jump.hidden = true;
      scrollToEnd(false);
      if (!busy) {
        if (!messages.length && welcomeBot) {
          welcomeBot.spin(1.1);
          welcomeBot.pulse('swirl', 1200, 'idle');
        } else {
          headerBot?.pulse('wink', 950, 'idle');
        }
        launcherBot?.pulse('wink', 850, 'idle');
      }
      if (!isPhone()) setTimeout(() => els.input.focus(), 140);
    } else {
      styleDrawerOpen = false;
      if (els.styleDrawer) els.styleDrawer.hidden = true;
      if (els.styleToggle) {
        els.styleToggle.classList.remove('is-active');
        els.styleToggle.setAttribute('aria-expanded', 'false');
      }
      els.launcher.classList.remove('is-hidden');
      if (busy) launcherBot?.setState('orbit');
      els.launcher.focus({ preventScroll: true });
    }
  }

  function onInput() {
    const el = els.input;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
    const len = el.value.length;
    if (len > COUNTER_THRESHOLD) {
      els.counter.textContent = `${len}/${MAX_CHARS}`;
      els.counter.hidden = false;
    } else {
      els.counter.hidden = true;
    }
    if (!busy) {
      els.send.disabled = !el.value.trim();
      const expr = len > 0 ? 'attentif' : 'neutre';
      headerBot?.setExpression(expr);
      welcomeBot?.setExpression(len > 12 ? 'excite' : expr);
    }
  }

  function resetChat() {
    if (busy) abortCtrl?.abort();
    messages = [];
    lastSuggestions = [];
    saveHistory();
    els.jump.hidden = true;
    render();
    if (els.panel.classList.contains('is-open')) {
      welcomeBot?.spin(1.05);
      headerBot?.pulse('swirl', 1050, 'idle');
    }
    if (!isPhone()) els.input.focus();
  }

  function nearBottom() {
    return els.list.scrollHeight - els.list.scrollTop - els.list.clientHeight <= 80;
  }

  function scrollToEnd(smooth = true) {
    requestAnimationFrame(() => {
      els.list.scrollTo({ top: els.list.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
      els.jump.hidden = true;
    });
  }

  function notifyScroll(wasNear) {
    if (wasNear) scrollToEnd();
    else if (els.panel.classList.contains('is-open')) els.jump.hidden = false;
  }

  // ── Rendering ────────────────────────────────────────────────────────────
  function lastAssistantIdx() {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant' && !messages[i].error) return i;
    }
    return -1;
  }

  function destroyWelcomeBot() {
    if (welcomeBot) {
      welcomeBot.destroy();
      welcomeBot = null;
    }
  }

  function mountWelcome() {
    destroyWelcomeBot();
    const wrap = document.createElement('div');
    wrap.className = 'vw-welcome';
    wrap.innerHTML = `
      <button type="button" class="vw-welcome-stage" id="vwWelcomeBotBtn" title="Click to say hi" aria-label="Interactive Coinsight AI character">
        <span class="vw-welcome-aura" aria-hidden="true"></span>
        <span class="vw-welcome-bot-slot" id="vwWelcomeBotSlot"></span>
      </button>
      <h3>${esc(getGreeting())}</h3>
      <p>Your AI money companion — analyse spending, track subscriptions, budget &amp; log entries.</p>`;

    els.list.appendChild(wrap);
    const slot = wrap.querySelector('#vwWelcomeBotSlot');
    const btn = wrap.querySelector('#vwWelcomeBotBtn');

    if (hasBotEngine()) {
      welcomeBot = getBotEngine().create({
        size: 94,
        viewBoxHalf: 150,
        theme: botStyle.theme,
        shape: botStyle.shape,
        follow: true,
        paused: !els.panel.classList.contains('is-open'),
        yawMax: 28,
        pitchMax: 21,
        ariaLabel: 'Coinsight AI companion'
      });
      slot.appendChild(welcomeBot.el);
      btn.addEventListener('click', () => {
        btn.classList.remove('is-boop');
        void btn.offsetWidth;
        btn.classList.add('is-boop');
        pokeBot(welcomeBot);
      });
    } else {
      slot.innerHTML = `<div class="vw-welcome-fallback">${ICONS.spark}</div>`;
    }
  }

  function render() {
    destroyWelcomeBot();
    hideTyping();
    els.list.innerHTML = '';
    if (!messages.length) {
      mountWelcome();
    }
    const lastAssist = lastAssistantIdx();
    messages.forEach((m, idx) => els.list.appendChild(renderMessage(m, idx, idx === lastAssist)));
    renderSuggestions();
    scrollToEnd(false);
  }

  function refreshActionsVisibility() {
    const lastAssist = lastAssistantIdx();
    els.list.querySelectorAll('.vw-msg--bot').forEach(node => {
      const idx = Number(node.dataset.idx);
      const m = messages[idx];
      if (!m || m.error) return;
      const acts = node.querySelector('.vw-msg-actions');
      if (!acts) return;
      let regen = acts.querySelector('[data-act="regen"]');
      const shouldShowRegen = idx === lastAssist && !busy;
      if (shouldShowRegen && !regen) {
        regen = document.createElement('button');
        regen.type = 'button';
        regen.className = 'vw-msg-act';
        regen.dataset.act = 'regen';
        regen.setAttribute('aria-label', 'Regenerate response');
        regen.title = 'Regenerate';
        regen.innerHTML = ICONS.reset;
        regen.addEventListener('click', regenerateLast);
        acts.appendChild(regen);
      } else if (!shouldShowRegen && regen) {
        regen.remove();
      }
    });
  }

  function renderSuggestions() {
    if (busy) {
      els.suggestions.hidden = true;
      els.suggestions.innerHTML = '';
      return;
    }
    const isStarter = !messages.length;
    const list = isStarter
      ? (STARTERS[currentPage()] || STARTERS.dashboard)
      : lastSuggestions;

    const show = Array.isArray(list) && list.length > 0;
    els.suggestions.hidden = !show;
    els.suggestions.classList.toggle('is-grid', show && isStarter);
    els.suggestions.innerHTML = show
      ? list.map(s => `<button type="button" class="vw-chip"><span>${esc(s)}</span>${isStarter ? ICONS.arrow : ''}</button>`).join('')
      : '';
    els.suggestions.querySelectorAll('.vw-chip').forEach(btn => {
      const prompt = btn.querySelector('span')?.textContent || btn.textContent;
      btn.addEventListener('click', () => submit(prompt));
      btn.addEventListener('pointerenter', () => {
        if (!busy) welcomeBot?.setExpression('curieux');
      });
      btn.addEventListener('pointerleave', () => {
        if (!busy) welcomeBot?.setExpression('neutre');
      });
    });
  }

  function renderMessage(m, idx, isLastAssist = idx === lastAssistantIdx()) {
    const el = m.role === 'card' ? renderConfirmCard(m, idx) : renderBubble(m, idx, isLastAssist);
    el.dataset.idx = String(idx);
    return el;
  }

  function renderBubble(m, idx, isLastAssist) {
    const div = document.createElement('div');
    if (m.role === 'user') {
      div.className = 'vw-msg vw-msg--user';
      div.textContent = m.text;
      return div;
    }
    div.className = 'vw-msg vw-msg--bot' + (m.error ? ' vw-msg--error' : '');
    if (m.error) {
      div.innerHTML = `<div class="vw-msg-body">${esc(m.text)}</div>
        <button type="button" class="vw-retry" data-act="retry" aria-label="Try again">Try again</button>`;
      div.querySelector('[data-act="retry"]')?.addEventListener('click', retryLast);
      return div;
    }

    const stoppedHtml = m.stopped ? '<div class="vw-msg-note">Stopped</div>' : '';
    const regenBtn = (isLastAssist && !busy)
      ? `<button type="button" class="vw-msg-act" data-act="regen" aria-label="Regenerate response" title="Regenerate">${ICONS.reset}</button>`
      : '';
    div.innerHTML = `<div class="vw-msg-body">${renderMarkdown(m.text)}</div>${stoppedHtml}
      <div class="vw-msg-actions">
        <button type="button" class="vw-msg-act" data-act="copy" aria-label="Copy message" title="Copy">${ICONS.copy}</button>
        ${regenBtn}
      </div>`;

    const copyBtn = div.querySelector('[data-act="copy"]');
    copyBtn?.addEventListener('click', () => copyText(m.text, copyBtn));
    div.querySelector('[data-act="regen"]')?.addEventListener('click', regenerateLast);
    return div;
  }

  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text || '');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text || '';
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove();
    }
    btn.innerHTML = ICONS.check;
    btn.classList.add('is-copied');
    setTimeout(() => {
      if (!btn.isConnected) return;
      btn.innerHTML = ICONS.copy;
      btn.classList.remove('is-copied');
    }, 1500);
  }

  function renderConfirmCard(m, idx) {
    const d = m.draft;
    const card = document.createElement('div');
    card.className = 'vw-confirm';
    const demoMode = isDemo();

    if (m.editing) {
      const editType = d.type === 'income' ? 'income' : 'expense';
      const cats = getCategories(editType);
      const selectedCat = cats.includes(d.category) ? d.category : cats[0];
      const maxDate = addDaysLocal(localDate(), 1);
      card.innerHTML = `
        <div class="vw-confirm-head">
          <span class="vw-confirm-label">Edit transaction</span>
        </div>
        <div class="vw-edit-form">
          <div class="vw-seg" role="group" aria-label="Transaction type">
            <button type="button" class="vw-seg-btn ${editType === 'expense' ? 'is-active' : ''}" data-type="expense" aria-pressed="${editType === 'expense'}">Expense</button>
            <button type="button" class="vw-seg-btn ${editType === 'income' ? 'is-active' : ''}" data-type="income" aria-pressed="${editType === 'income'}">Income</button>
          </div>
          <label class="vw-field"><span>Amount (₹)</span>
            <input type="number" class="vw-input" data-field="amount" min="0.01" step="0.01" value="${esc(d.amount)}" required>
          </label>
          <label class="vw-field"><span>Category</span>
            <select class="vw-input" data-field="category">
              ${cats.map(c => `<option value="${esc(c)}" ${c === selectedCat ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </label>
          <label class="vw-field"><span>Date</span>
            <input type="date" class="vw-input" data-field="date" max="${esc(maxDate)}" value="${esc(d.date || localDate())}" required>
          </label>
          <label class="vw-field"><span>Note</span>
            <input type="text" class="vw-input" data-field="description" maxlength="120" value="${esc(d.description || '')}" placeholder="Optional note">
          </label>
          <div class="vw-confirm-status is-err" data-field="err" hidden></div>
          <div class="vw-confirm-actions">
            <button type="button" class="vw-btn" data-act="cancel-edit" aria-label="Cancel editing">Cancel</button>
            <button type="button" class="vw-btn vw-btn--primary" data-act="save-edit" aria-label="Save changes">Save</button>
          </div>
        </div>`;

      let draftType = editType;
      const catSelect = card.querySelector('[data-field="category"]');
      card.querySelectorAll('.vw-seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const nextType = btn.dataset.type;
          if (nextType === draftType) return;
          draftType = nextType;
          card.querySelectorAll('.vw-seg-btn').forEach(b => {
            const active = b.dataset.type === draftType;
            b.classList.toggle('is-active', active);
            b.setAttribute('aria-pressed', String(active));
          });
          const nextCats = getCategories(draftType);
          const prevVal = catSelect.value;
          catSelect.innerHTML = nextCats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
          catSelect.value = nextCats.includes(prevVal) ? prevVal : nextCats[0];
        });
      });

      card.querySelector('[data-act="cancel-edit"]').addEventListener('click', () => {
        m.editing = false;
        card.replaceWith(renderMessage(m, idx));
      });
      card.querySelector('[data-act="save-edit"]').addEventListener('click', () => {
        const amt = Number(card.querySelector('[data-field="amount"]').value);
        const dateVal = card.querySelector('[data-field="date"]').value;
        const errEl = card.querySelector('[data-field="err"]');
        if (!(amt > 0) || !Number.isFinite(amt)) {
          errEl.textContent = 'Enter an amount greater than 0.';
          errEl.hidden = false;
          return;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
          errEl.textContent = 'Choose a valid date.';
          errEl.hidden = false;
          return;
        }
        m.draft = {
          ...d,
          type: draftType,
          amount: Math.round(amt * 100) / 100,
          category: catSelect.value,
          date: dateVal,
          description: card.querySelector('[data-field="description"]').value.trim().slice(0, 120)
        };
        m.editing = false;
        saveHistory();
        card.replaceWith(renderMessage(m, idx));
      });
      return card;
    }

    const status = {
      saved: `<div class="vw-confirm-status is-ok">${ICONS.check} Saved to your transactions</div>
        <div class="vw-confirm-links">
          <a class="vw-confirm-link" href="/transactions">View</a>
          ${m.savedId ? '<button type="button" class="vw-confirm-link" data-act="undo" aria-label="Undo saved transaction">Undo</button>' : ''}
        </div>`,
      cancelled: '<div class="vw-confirm-status is-cancel">Cancelled, nothing was saved</div>',
      undone: '<div class="vw-confirm-status is-cancel">Removed, nothing saved</div>',
      error: `<div class="vw-confirm-status is-err">${esc(m.errorText || 'Could not save. Please try again.')}</div>`
    }[m.status] || '';

    const pending = !m.status || m.status === 'error';
    const demoNotice = pending && demoMode
      ? '<div class="vw-confirm-status is-demo">Demo mode: exit demo to save real transactions.</div>'
      : '';

    card.innerHTML = `
      <div class="vw-confirm-head">
        <span class="vw-confirm-label">${d.type === 'income' ? 'New income' : 'New expense'}</span>
        <span class="vw-confirm-amount ${d.type === 'income' ? 'is-income' : 'is-expense'}">${d.type === 'income' ? '+' : '−'}${esc(inr(d.amount))}</span>
      </div>
      <dl class="vw-confirm-grid">
        <dt>Category</dt><dd>${esc(d.category)}</dd>
        <dt>Date</dt><dd>${esc(prettyDate(d.date))}</dd>
        ${d.description ? `<dt>Note</dt><dd>${esc(d.description)}</dd>` : ''}
      </dl>
      ${demoNotice}
      ${status}
      ${pending ? `<div class="vw-confirm-actions" style="${m.status || demoNotice ? 'margin-top:10px' : ''}">
        <button type="button" class="vw-btn" data-act="cancel" aria-label="Cancel transaction">Cancel</button>
        <button type="button" class="vw-btn" data-act="edit" aria-label="Edit transaction">Edit</button>
        <button type="button" class="vw-btn vw-btn--primary" data-act="confirm" aria-label="Confirm and save transaction" ${demoMode ? 'disabled' : ''}>Confirm</button>
      </div>` : ''}`;

    card.querySelector('[data-act="confirm"]')?.addEventListener('click', e => confirmDraft(idx, e.currentTarget));
    card.querySelector('[data-act="edit"]')?.addEventListener('click', () => {
      m.editing = true;
      card.replaceWith(renderMessage(m, idx));
    });
    card.querySelector('[data-act="cancel"]')?.addEventListener('click', () => {
      messages[idx].status = 'cancelled';
      saveHistory();
      card.replaceWith(renderMessage(messages[idx], idx));
    });
    card.querySelector('[data-act="undo"]')?.addEventListener('click', e => undoDraft(idx, e.currentTarget));
    return card;
  }

  function showTyping(label = 'Thinking…', botState = 'thinking') {
    setStatusText(label);
    let t = document.getElementById('vwTyping');
    if (t) {
      const span = t.querySelector('.vw-typing-label');
      if (span) span.textContent = label;
      typingBot?.setState(botState);
      return;
    }
    const wasNear = nearBottom();
    t = document.createElement('div');
    t.className = 'vw-msg vw-msg--bot vw-typing';
    t.id = 'vwTyping';
    t.setAttribute('aria-label', label);

    if (hasBotEngine()) {
      const slot = document.createElement('span');
      slot.className = 'vw-typing-bot';
      typingBot = getBotEngine().create({
        size: 32,
        viewBoxHalf: 148,
        theme: botStyle.theme,
        shape: botStyle.shape,
        state: botState,
        follow: false,
        ariaLabel: label
      });
      slot.appendChild(typingBot.el);
      const lbl = document.createElement('span');
      lbl.className = 'vw-typing-label';
      lbl.textContent = label;
      t.append(slot, lbl);
    } else {
      t.innerHTML = `<span class="vw-typing-dots"><i></i><i></i><i></i></span><span class="vw-typing-label">${esc(label)}</span>`;
    }

    els.list.appendChild(t);
    notifyScroll(wasNear);
  }

  function hideTyping() {
    if (typingBot) {
      typingBot.destroy();
      typingBot = null;
    }
    document.getElementById('vwTyping')?.remove();
  }

  // ── Networking ───────────────────────────────────────────────────────────
  async function getToken() {
    const client = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!client) return null;
    const { data } = await client.auth.getSession();
    return data?.session?.access_token || null;
  }

  function setBusy(v) {
    busy = v;
    if (v) {
      els.send.type = 'button';
      els.send.disabled = false;
      els.send.classList.add('is-stop');
      els.send.setAttribute('aria-label', 'Stop generating');
      els.send.title = 'Stop generating';
      els.send.innerHTML = ICONS.stop;
      els.panel.classList.add('is-busy');
    } else {
      els.send.type = 'submit';
      els.send.classList.remove('is-stop');
      els.send.setAttribute('aria-label', 'Send message');
      els.send.title = 'Send message';
      els.send.innerHTML = ICONS.send;
      els.send.disabled = !els.input.value.trim();
      els.panel.classList.remove('is-busy');
      setStatusText('Ready to help');
    }
    renderSuggestions();
    refreshActionsVisibility();
  }

  function push(msg) {
    const wasNear = nearBottom();
    messages.push({ ...msg, ts: msg.ts || Date.now() });
    saveHistory();
    if (els.list.querySelector('.vw-welcome')) {
      destroyWelcomeBot();
      els.list.querySelector('.vw-welcome')?.remove();
    }
    els.list.appendChild(renderMessage(messages[messages.length - 1], messages.length - 1));
    refreshActionsVisibility();
    notifyScroll(wasNear);
    return messages.length - 1;
  }

  function collectDemoData() {
    const onboarding = getOnboarding();
    const txs = (onboarding?.getDemoTransactions?.() || []).map(t => ({
      id: t.id,
      type: t.type,
      amount: t.amount,
      category: t.category,
      description: t.description,
      transaction_date: t.transaction_date
    }));
    const subs = (onboarding?.getDemoSubscriptions?.() || []).map(s => ({
      name: s.name,
      amount: s.amount,
      billing_cycle: s.billing_cycle,
      custom_cycle_days: s.custom_cycle_days ?? null,
      category: s.category,
      payment_method: s.payment_method,
      next_billing_date: s.next_billing_date,
      status: s.status
    }));
    return { transactions: txs, subscriptions: subs };
  }

  async function submit(raw) {
    const text = String(raw || '').trim().slice(0, MAX_CHARS);
    if (!text || busy) return;
    els.input.value = '';
    onInput();
    lastSuggestions = [];
    push({ role: 'user', text });
    await requestReply();
  }

  async function retryLast() {
    if (busy) return;
    while (messages.length && messages[messages.length - 1].error) messages.pop();
    saveHistory();
    render();
    await requestReply();
  }

  async function regenerateLast() {
    if (busy) return;
    let lastUserIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') { lastUserIdx = i; break; }
    }
    if (lastUserIdx === -1) return;
    messages.length = lastUserIdx + 1;
    lastSuggestions = [];
    saveHistory();
    render();
    await requestReply();
  }

  async function requestReply() {
    if (busy) return;
    abortCtrl = new AbortController();
    setBusy(true);
    els.list.setAttribute('aria-busy', 'true');
    setBotState('thinking');
    showTyping('Thinking…', 'thinking');

    let streamIdx = -1;
    let streamBubble = null;
    let rafPending = false;
    let streamErrorRaised = false;
    let replySucceeded = false;

    const finalizeStreamBubble = () => {
      rafPending = false;
      if (streamIdx === -1 || !streamBubble) return;
      const msg = messages[streamIdx];
      const replacement = renderMessage(msg, streamIdx);
      streamBubble.replaceWith(replacement);
      streamBubble = null;
      streamIdx = -1;
    };

    const scheduleStreamRender = () => {
      if (rafPending || streamIdx === -1 || !streamBubble) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        if (streamIdx === -1 || !streamBubble) return;
        const wasNear = nearBottom();
        const bodyEl = streamBubble.querySelector('.vw-msg-body');
        if (bodyEl) bodyEl.innerHTML = renderMarkdown(messages[streamIdx].text);
        notifyScroll(wasNear);
      });
    };

    try {
      const token = await getToken();
      if (!token) throw Object.assign(new Error('Please sign in to chat with Coinsight AI.'), { friendly: true });

      const history = messages
        .filter(m => (m.role === 'user' || m.role === 'assistant') && !m.error && m.text && m.text.trim())
        .slice(-MAX_SENT)
        .map(m => ({ role: m.role, text: m.text }));

      if (!history.length || history[history.length - 1].role !== 'user') {
        hideTyping();
        return;
      }

      const payload = {
        messages: history,
        clientDate: localDate(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        page: currentPage(),
        stream: true
      };
      if (isDemo()) {
        payload.demo = true;
        payload.demoData = collectDemoData();
      }

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
        signal: abortCtrl.signal
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('text/event-stream')) {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { friendly: !!data.error });

        hideTyping();
        if (data.reply) push({ role: 'assistant', text: data.reply });
        (data.actions || []).forEach(a => {
          if (a.kind === 'confirm_transaction' && a.draft) push({ role: 'card', draft: a.draft });
        });
        lastSuggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
        replySucceeded = true;
        return;
      }

      if (!res.body) throw new Error('Empty stream response');

      const parseSse = createSseParser((eventName, data) => {
        if (eventName === 'status') {
          const label = data?.label || 'Analyzing…';
          setBotState('orbit');
          showTyping(label, 'orbit');
        } else if (eventName === 'delta') {
          hideTyping();
          setStatusText('Replying…');
          const wasNear = nearBottom();
          if (streamIdx === -1) {
            headerBot?.setState('idle');
            headerBot?.setExpression('excite');
            streamIdx = push({ role: 'assistant', text: '' });
            streamBubble = els.list.querySelector(`[data-idx="${streamIdx}"]`);
            streamBubble?.classList.add('is-streaming');
          }
          messages[streamIdx].text += data?.text || '';
          scheduleStreamRender();
          notifyScroll(wasNear);
        } else if (eventName === 'action') {
          if (data?.kind === 'confirm_transaction' && data.draft) {
            push({ role: 'card', draft: data.draft });
            headerBot?.flashExpression('surpris', 1400);
          }
        } else if (eventName === 'done') {
          lastSuggestions = Array.isArray(data?.suggestions) ? data.suggestions : [];
          replySucceeded = true;
        } else if (eventName === 'error') {
          streamErrorRaised = true;
          hideTyping();
          finalizeStreamBubble();
          headerBot?.pulse('alert', 1700, 'idle');
          push({ role: 'assistant', error: true, text: data?.error || 'The assistant ran into a problem. Please try again.' });
        }
      });

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        parseSse(decoder.decode(value, { stream: true }));
      }
      parseSse(decoder.decode());

      hideTyping();
      finalizeStreamBubble();
      saveHistory();
    } catch (err) {
      hideTyping();
      if (err.name === 'AbortError') {
        if (streamIdx !== -1 && messages[streamIdx]) {
          messages[streamIdx].stopped = true;
          finalizeStreamBubble();
          saveHistory();
        }
        headerBot?.setState('idle');
        headerBot?.flashExpression('timide', 1400, 'neutre');
      } else {
        console.error('[Coinsight AI] chat error:', err);
        finalizeStreamBubble();
        headerBot?.pulse('alert', 1700, 'idle');
        if (!streamErrorRaised) {
          push({
            role: 'assistant',
            error: true,
            text: err.friendly ? err.message : "I couldn't reach the server. Check your connection and try again."
          });
        }
      }
    } finally {
      abortCtrl = null;
      els.list.removeAttribute('aria-busy');
      if (replySucceeded) {
        headerBot?.pulse('wink', 1100, 'idle');
        headerBot?.flashExpression('heureux', 1500, 'neutre');
      } else if (!streamErrorRaised) {
        headerBot?.setState('idle');
      }
      const last = messages[messages.length - 1];
      if (!els.panel.classList.contains('is-open') && last && last.role !== 'user') {
        setUnread(true);
      } else if (!unread) {
        launcherBot?.setState('idle');
      }
      setBusy(false);
      if (!isPhone() && els.panel.classList.contains('is-open')) els.input.focus();
    }
  }

  async function confirmDraft(idx, btn) {
    if (isDemo()) return;
    const m = messages[idx];
    if (!m || m.status === 'saved') return;
    const buttons = btn.parentElement.querySelectorAll('button');
    buttons.forEach(b => (b.disabled = true));
    btn.textContent = 'Saving…';

    try {
      const client = getSupabaseClient();
      const user = client && (await getCurrentUser());
      if (!user) throw new Error('Please sign in again to save.');
      const d = m.draft;
      const { data, error } = await client
        .from('transactions')
        .insert([{
          user_id: user.id,
          type: d.type,
          amount: d.amount,
          category: d.category,
          transaction_date: d.date,
          description: d.description || ''
        }])
        .select('id')
        .single();
      if (error) throw error;
      m.savedId = data?.id || null;
      m.status = 'saved';
      headerBot?.pulse('burst', 1700, 'idle');
      headerBot?.flashExpression('heureux', 2000, 'neutre');
      window.dispatchEvent(new CustomEvent('coinsight:refresh'));
    } catch (err) {
      console.error('[Coinsight AI] save failed:', err);
      m.status = 'error';
      m.errorText = err.message || 'Could not save. Please try again.';
      headerBot?.pulse('alert', 1600, 'idle');
    }
    saveHistory();
    const card = els.list.querySelector(`[data-idx="${idx}"]`);
    if (card) card.replaceWith(renderMessage(m, idx));
    else render();
  }

  async function undoDraft(idx, btn) {
    if (isDemo()) return;
    const m = messages[idx];
    if (!m || !m.savedId) return;
    btn.disabled = true;
    btn.textContent = 'Removing…';

    try {
      const client = getSupabaseClient();
      if (!client) throw new Error('Unavailable');
      const { error } = await client.from('transactions').delete().eq('id', m.savedId);
      if (error) throw error;
      m.status = 'undone';
      m.savedId = null;
      headerBot?.flashExpression('confus', 1100, 'neutre');
      window.dispatchEvent(new CustomEvent('coinsight:refresh'));
    } catch (err) {
      console.error('[Coinsight AI] undo failed:', err);
      btn.disabled = false;
      btn.textContent = 'Undo';
      return;
    }
    saveHistory();
    const card = els.list.querySelector(`[data-idx="${idx}"]`);
    if (card) card.replaceWith(renderMessage(m, idx));
    else render();
  }

  window.openCoinAssistant = function (promptText) {
    if (els.panel) {
      toggle(true);
      if (promptText && typeof submit === 'function') {
        setTimeout(() => submit(promptText), 120);
      }
    }
  };
  window.openVaultAssistant = window.openCoinAssistant;

  // ── Boot ─────────────────────────────────────────────────────────────────
  async function resolveIdentity() {
    if (typeof getCurrentUser !== 'function') return;
    try {
      const user = await getCurrentUser();
      if (!user) return;
      userId = user.id || null;
      const rawName = user.user_metadata?.full_name || (user.email || '').split('@')[0] || '';
      firstName = String(rawName).trim().split(/\s+/)[0] || '';

      const stored = loadHistory();
      if (!messages.length && stored.length) {
        messages = stored;
        render();
      } else {
        const welcomeTitle = els.list?.querySelector('.vw-welcome h3');
        if (welcomeTitle) welcomeTitle.textContent = getGreeting();
      }
    } catch { /* keep defaults */ }
  }

  function init() {
    if (typeof getSupabaseClient !== 'function') return; // only on app pages
    build();
    resolveIdentity();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
