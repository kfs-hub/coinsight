/**
 * VaultWealth Assistant — Context-aware follow-up & page starter suggestions.
 */

const PAGE_DEFAULTS = {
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

const SUGGESTIONS_BY_TOOL = {
  get_financial_overview: ['Where can I cut back?', 'Build me a monthly budget', 'Show my 6-month trend'],
  get_summary: ['Show my biggest expenses this month', 'Compare this month with last month', 'Where can I cut back?'],
  get_category_breakdown: ['Show my biggest expenses this month', 'Compare this month with last month', 'Where can I cut back?'],
  search_transactions: ['Which category do I spend most on?', 'Compare this month with last month'],
  get_monthly_trend: ['How am I doing this month?', 'Where can I cut back?'],
  build_budget_plan: ['Help me save ₹10,000 in 4 months', 'Where can I cut back?'],
  plan_savings_goal: ['Build me a monthly budget', 'What do my subscriptions cost per year?'],
  find_savings_opportunities: ['Build me a monthly budget', 'What do my subscriptions cost per year?'],
  get_subscriptions: ['Which subscriptions renew soon?', 'Where can I cut back?'],
  draft_transaction: []
};

/**
 * Picks up to 3 follow-up prompts from the tools used in the turn.
 * Falls back to page defaults when no tools were invoked.
 */
function followUps(toolsUsed = [], lastUserText = '', page = 'dashboard') {
  const used = Array.isArray(toolsUsed) ? toolsUsed : [];
  const pool = used.length
    ? used.flatMap(name => SUGGESTIONS_BY_TOOL[name] || [])
    : (PAGE_DEFAULTS[page] || PAGE_DEFAULTS.dashboard);

  const lastNorm = String(lastUserText || '').trim().toLowerCase();
  const seen = new Set();
  const out = [];
  for (const item of pool) {
    const norm = item.trim().toLowerCase();
    if (!norm || norm === lastNorm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(item);
    if (out.length >= 3) break;
  }
  return out;
}

module.exports = { PAGE_DEFAULTS, SUGGESTIONS_BY_TOOL, followUps };
