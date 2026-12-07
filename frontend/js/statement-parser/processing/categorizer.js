/**
 * CoinSight — Deterministic Transaction Categorizer & Subscription Detector
 *
 * Maps transactions strictly to CoinSight's CATEGORIES taxonomy, supports
 * user-saved merchant category preferences (localStorage), and preserves
 * full detectSubscriptions compatibility.
 */

const MERCHANT_PREFS_KEY = 'coinsight_merchant_cat_rules_v1';

export const CATEGORY_RULES = {
  expense: [
    {
      category: 'Subscriptions',
      keywords: [
        'netflix', 'spotify', 'prime video', 'hotstar', 'disney', 'sonyliv', 'zee5',
        'youtube premium', 'apple.com/bill', 'itunes', 'icloud', 'github', 'chatgpt',
        'openai', 'midjourney', 'linkedin', 'canva', 'notion', 'adobe', 'subscription',
        'membership', 'renewal', 'annual fee', 'google one', 'google play'
      ]
    },
    {
      category: 'Entertainment',
      keywords: [
        'youtube', 'bookmyshow', 'pvr', 'inox', 'cinepolis', 'movie', 'cinema',
        'theatre', 'gaming', 'steam', 'playstation', 'xbox'
      ]
    },
    {
      category: 'Food & Dining',
      keywords: [
        'swiggy', 'zomato', 'restaurant', 'cafe', 'food', 'dominos', 'pizza', 'mcdonalds',
        'kfc', 'burger', 'dining', 'canteen', 'lunch', 'dinner', 'breakfast', 'bakery',
        'chai', 'tea', 'coffee', 'starbucks', 'dosa', 'biryani', 'kitchen', 'eatclub',
        'freshmenu', 'haldiram', 'barbeque nation', 'chaayos', 'chai point'
      ]
    },
    {
      category: 'Shopping',
      keywords: [
        'amazon', 'flipkart', 'myntra', 'ajio', 'shopping', 'mall', 'store', 'retail',
        'meesho', 'nykaa', 'fashion', 'blinkit', 'zepto', 'bigbasket', 'instamart',
        'dmart', 'reliance', 'croma', 'zara', 'h&m', 'decathlon', 'tata cliq', 'lifestyle',
        'grocery', 'supermarket'
      ]
    },
    {
      category: 'Transport',
      keywords: [
        'bmtc', 'ksrtc', 'uber', 'ola', 'rapido', 'fuel', 'petrol', 'diesel', 'metro', 'toll', 'railway',
        'irctc', 'train', 'namma', 'bmrcl', 'hpcl', 'bpcl', 'iocl', 'shell', 'fastag', 'chalo', 'yulu',
        'transit', 'bus pass', 'parking',
        /\bauto\b(?!-debit)/i, /\bcab\b/i, /\bbus\b/i
      ]
    },
    {
      category: 'Bills & Utilities',
      keywords: [
        'electricity', 'electric', 'water', 'gas', 'bill', 'utility', 'broadband', 'wifi',
        'internet', 'recharge', 'airtel', 'jio', 'vodafone', 'vi', 'bsnl', 'mobile',
        'phone', 'bescom', 'mseb', 'tata power', 'adani electricity', 'igl', 'mahanagar',
        'cable', 'bill desk', 'bbps', 'cred', 'bank charges', 'sms alert'
      ]
    },
    {
      category: 'Healthcare',
      keywords: [
        'hospital', 'doctor', 'medical', 'pharmacy', 'medicine', 'health', 'clinic',
        'apollo', 'pharmeasy', '1mg', 'practo', 'netmeds', 'medplus', 'lab', 'test',
        'dental', 'eye', 'dr lal', 'pathology'
      ]
    },
    {
      category: 'Travel',
      keywords: [
        'hotel', 'flight', 'booking', 'goibibo', 'makemytrip', 'airbnb', 'oyo', 'travel',
        'trip', 'vacation', 'holiday', 'indigo', 'air india', 'vistara', 'spicejet',
        'easemytrip', 'cleartrip', 'yatra', 'resort'
      ]
    },
    {
      category: 'Education',
      keywords: [
        'book', 'course', 'udemy', 'coursera', 'tuition', 'school', 'college',
        'university', 'fee', 'exam', 'library', 'coaching', 'unacademy'
      ]
    }
  ],
  income: [
    {
      category: 'Salary / Stipend',
      keywords: [
        'salary', 'stipend', 'payroll', 'wages', 'compensation', 'tech mahindra',
        'infosys', 'wipro', 'tcs', 'cognizant', 'accenture', 'microsoft', 'google',
        'hcl', 'capgemini', 'deloitte'
      ]
    },
    {
      category: 'Freelance / Projects',
      keywords: [
        'freelance', 'project', 'invoice', 'consulting', 'contract', 'commission',
        'client payment', 'upwork', 'fiverr', 'stripe'
      ]
    },
    {
      category: 'Investments / Returns',
      keywords: [
        'dividend', 'interest', 'return', 'mutual fund', 'investment', 'maturity',
        'fd', 'rd', 'zerodha', 'groww', 'int.pd', 'int pd', 'uti', 'nippon'
      ]
    },
    {
      category: 'Allowance / Pocket Money',
      keywords: [
        'allowance', 'pocket', 'upi received'
      ]
    }
  ]
};

function loadUserMerchantRules() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(MERCHANT_PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveUserMerchantRule(merchantOrKey, type, category) {
  if (!merchantOrKey || !category) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const rules = loadUserMerchantRules();
    const key = `${type}:${String(merchantOrKey).trim().toLowerCase()}`;
    rules[key] = category;
    localStorage.setItem(MERCHANT_PREFS_KEY, JSON.stringify(rules));
  } catch {
    // Ignore storage quota errors
  }
}

export function inferCategory(description, type, merchant = null) {
  const desc = String(description || '').toLowerCase();
  const normalizedType = type === 'income' ? 'income' : 'expense';

  // 1. Check user-learned merchant rules first
  const userRules = loadUserMerchantRules();
  if (merchant) {
    const mKey = `${normalizedType}:${merchant.trim().toLowerCase()}`;
    if (userRules[mKey]) return userRules[mKey];
  }

  // 2. Guard: never classify refunds, reversals, or self-transfers as salary
  if (normalizedType === 'income' && /\b(?:refund|reversal|rev|cashback|self\s*transfer)\b/i.test(desc)) {
    return 'Other Income';
  }

  // 3. Deterministic keyword rules
  const rules = CATEGORY_RULES[normalizedType] || [];
  for (const rule of rules) {
    for (const kw of rule.keywords) {
      if (kw instanceof RegExp) {
        if (kw.test(desc)) return rule.category;
      } else if (kw.length <= 4) {
        if (new RegExp(`(^|[^a-z])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i').test(desc)) {
          return rule.category;
        }
      } else if (desc.includes(kw)) {
        return rule.category;
      }
    }
  }

  return normalizedType === 'income' ? 'Other Income' : 'Other';
}

// ─── Subscription Detection Engine (Preserved & Integrated) ───

const KNOWN_SUBSCRIPTION_BRANDS = [
  { key: 'netflix', name: 'Netflix', color: '#E50914', cycle: 'monthly' },
  { key: 'spotify', name: 'Spotify', color: '#1DB954', cycle: 'monthly' },
  { key: 'youtube', name: 'YouTube Premium', color: '#FF0000', cycle: 'monthly' },
  { key: 'aws', name: 'AWS Cloud', color: '#FF9900', cycle: 'monthly' },
  { key: 'amazon web', name: 'AWS Cloud', color: '#FF9900', cycle: 'monthly' },
  { key: 'github', name: 'GitHub Copilot', color: '#333333', cycle: 'monthly' },
  { key: 'apple.com/bill', name: 'Apple Services', color: '#888888', cycle: 'monthly' },
  { key: 'itunes', name: 'Apple Services', color: '#888888', cycle: 'monthly' },
  { key: 'icloud', name: 'iCloud+', color: '#0070C9', cycle: 'monthly' },
  { key: 'openai', name: 'ChatGPT Plus', color: '#10A37F', cycle: 'monthly' },
  { key: 'chatgpt', name: 'ChatGPT Plus', color: '#10A37F', cycle: 'monthly' },
  { key: 'prime video', name: 'Amazon Prime', color: '#00A8E1', cycle: 'monthly' },
  { key: 'hotstar', name: 'Disney+ Hotstar', color: '#113CCF', cycle: 'monthly' },
  { key: 'disney', name: 'Disney+ Hotstar', color: '#113CCF', cycle: 'monthly' },
  { key: 'sonyliv', name: 'SonyLIV', color: '#000000', cycle: 'monthly' },
  { key: 'zee5', name: 'Zee5 Premium', color: '#8230C6', cycle: 'monthly' },
  { key: 'cult.fit', name: 'Cult.fit Pass', color: '#FF3278', cycle: 'monthly' },
  { key: 'curefit', name: 'Cult.fit Pass', color: '#FF3278', cycle: 'monthly' },
  { key: 'gym', name: 'Fitness Gym', color: '#10B981', cycle: 'monthly' },
  { key: 'notion', name: 'Notion Plus', color: '#191919', cycle: 'monthly' },
  { key: 'google *', name: 'Google One', color: '#4285F4', cycle: 'monthly' },
  { key: 'google one', name: 'Google One', color: '#4285F4', cycle: 'monthly' },
  { key: 'google storage', name: 'Google One', color: '#4285F4', cycle: 'monthly' },
  { key: 'figma', name: 'Figma Professional', color: '#F24E1E', cycle: 'monthly' },
  { key: 'linkedin', name: 'LinkedIn Premium', color: '#0A66C2', cycle: 'monthly' },
  { key: 'coursera', name: 'Coursera Plus', color: '#0056D2', cycle: 'monthly' },
  { key: 'adobe', name: 'Adobe Creative Cloud', color: '#FF0000', cycle: 'monthly' },
  { key: 'microsoft', name: 'Microsoft 365', color: '#00A4EF', cycle: 'monthly' },
  { key: 'canva', name: 'Canva Pro', color: '#00C4CC', cycle: 'monthly' },
  { key: 'dropbox', name: 'Dropbox', color: '#0061FF', cycle: 'monthly' },
  { key: 'zoom', name: 'Zoom Video', color: '#2D8CFF', cycle: 'monthly' },
  { key: 'medium', name: 'Medium Membership', color: '#000000', cycle: 'monthly' },
  { key: 'audible', name: 'Audible Membership', color: '#F8991D', cycle: 'monthly' }
];

function sanitizeMerchantForCadence(str) {
  if (!str) return '';
  return str
    .replace(/\b(?:UPI|POS|NEFT|IMPS|ACH|NACH|DR|CR|ATM|TFR|BILL|PAY|PAYMENT|PAID|MUMBAI|DELHI|BANGALORE|CHENNAI|PUNE|HYDERABAD|IN|INDIA)\b/gi, '')
    .replace(/[0-9*#/@_\-:()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTitleCase(str) {
  if (!str) return '';
  return str.toLowerCase().replace(/(?:^|\s)\w/g, match => match.toUpperCase()).trim();
}

function computeNextRenewalDate(dateStr, cycle) {
  try {
    const parts = (dateStr || new Date().toISOString().split('T')[0]).split('-');
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    const d = new Date(year, month, day);

    switch (cycle) {
      case 'weekly':
        d.setDate(d.getDate() + 7);
        break;
      case 'quarterly': {
        const expectedMonth = (d.getMonth() + 3) % 12;
        d.setMonth(d.getMonth() + 3);
        if (d.getMonth() !== expectedMonth) d.setDate(0);
        break;
      }
      case 'yearly':
        d.setFullYear(d.getFullYear() + 1);
        break;
      case 'monthly':
      default: {
        const expectedMonth = (d.getMonth() + 1) % 12;
        d.setMonth(d.getMonth() + 1);
        if (d.getMonth() !== expectedMonth) d.setDate(0);
        break;
      }
    }

    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dayStr = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dayStr}`;
  } catch {
    return new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
  }
}

export function detectSubscriptions(transactions, existingTransactions = []) {
  if (!Array.isArray(transactions) || transactions.length === 0) return [];
  const newExpenses = transactions.filter(t => (t.type || '').toLowerCase() === 'expense');
  if (newExpenses.length === 0) return [];

  const existingExpenses = Array.isArray(existingTransactions)
    ? existingTransactions.filter(t => (t.type || '').toLowerCase() === 'expense')
    : [];

  const allExpenses = [...existingExpenses, ...newExpenses].sort((a, b) => {
    const da = new Date(a.date || a.transaction_date);
    const db = new Date(b.date || b.transaction_date);
    return da - db;
  });

  const detected = [];
  const seenSignatures = new Set();

  newExpenses.forEach(tx => {
    const desc = (tx.description || '').toLowerCase();
    const rawAmt = parseFloat(tx.amount) || 0;
    if (rawAmt <= 0) return;

    for (const brand of KNOWN_SUBSCRIPTION_BRANDS) {
      if (desc.includes(brand.key)) {
        const sigKey = `${brand.name.toLowerCase()}_${rawAmt.toFixed(2)}`;
        if (!seenSignatures.has(sigKey)) {
          seenSignatures.add(sigKey);
          const txDateStr = tx.date || tx.transaction_date || new Date().toISOString().split('T')[0];
          detected.push({
            name: brand.name,
            amount: rawAmt,
            currency: 'INR',
            billing_cycle: brand.cycle,
            category: 'Subscriptions',
            next_billing_date: computeNextRenewalDate(txDateStr, brand.cycle),
            last_transaction_date: txDateStr,
            brand_color: brand.color,
            reason: `Recognized subscription (${brand.name})`,
            source: 'brand_match',
            raw_description: tx.description
          });
        }
        break;
      }
    }
  });

  const NON_SUBSCRIPTION_KEYWORDS = [
    'bmtc', 'ksrtc', 'uber', 'ola', 'rapido', 'metro', 'swiggy', 'zomato',
    'blinkit', 'zepto', 'instamart', 'petrol', 'fuel', 'diesel', 'canteen'
  ];

  const groups = {};
  allExpenses.forEach(tx => {
    const amt = parseFloat(tx.amount) || 0;
    if (amt < 50) return;
    if ((tx.category || '').toLowerCase() === 'transport') return;

    const cleanDesc = sanitizeMerchantForCadence(tx.description || '');
    if (cleanDesc.length < 3) return;
    const lowerDesc = cleanDesc.toLowerCase();
    if (NON_SUBSCRIPTION_KEYWORDS.some(kw => lowerDesc.includes(kw))) return;

    const groupKey = `${lowerDesc}_${amt.toFixed(0)}`;
    if (!groups[groupKey]) groups[groupKey] = [];
    groups[groupKey].push(tx);
  });

  for (const txs of Object.values(groups)) {
    if (txs.length < 2) continue;
    txs.sort((a, b) => new Date(a.date || a.transaction_date) - new Date(b.date || b.transaction_date));

    for (let i = 1; i < txs.length; i++) {
      const d1 = new Date(txs[i - 1].date || txs[i - 1].transaction_date);
      const d2 = new Date(txs[i].date || txs[i].transaction_date);
      const diffDays = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
      const latestTx = txs[txs.length - 1];
      const latestAmt = parseFloat(latestTx.amount) || 0;

      let cycle = null;
      if (diffDays >= 26 && diffDays <= 34) cycle = 'monthly';
      else if (diffDays >= 6 && diffDays <= 8 && latestAmt >= 100) cycle = 'weekly';
      else if (diffDays >= 85 && diffDays <= 95) cycle = 'quarterly';
      else if (diffDays >= 355 && diffDays <= 375) cycle = 'yearly';

      if (cycle) {
        const cleanName = toTitleCase(sanitizeMerchantForCadence(latestTx.description || ''));
        const sigKey = `${cleanName.toLowerCase()}_${latestAmt.toFixed(2)}`;
        if (!seenSignatures.has(sigKey)) {
          seenSignatures.add(sigKey);
          const latestDateStr = latestTx.date || latestTx.transaction_date || new Date().toISOString().split('T')[0];
          const brandInfo = typeof globalThis.detectBrandInfo === 'function' ? globalThis.detectBrandInfo(cleanName) : { color: '#6366f1' };
          detected.push({
            name: cleanName,
            amount: latestAmt,
            currency: 'INR',
            billing_cycle: cycle,
            category: 'Subscriptions',
            next_billing_date: computeNextRenewalDate(latestDateStr, cycle),
            last_transaction_date: latestDateStr,
            brand_color: brandInfo.color,
            reason: `Repeating charge (~${diffDays} days interval)`,
            source: 'cadence_detection',
            raw_description: latestTx.description
          });
        }
        break;
      }
    }
  }

  return detected;
}
