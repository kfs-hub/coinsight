const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { filterRows, sanitizeDemo, createDataSource } = require('../api/_lib/data');
const { runTool } = require('../api/_lib/tools');
const { followUps, PAGE_DEFAULTS } = require('../api/_lib/suggestions');
const { createSseParser } = require('../api/_lib/sse');

describe('filterRows', () => {
  const sample = [
    { id: '1', type: 'expense', amount: 200, category: 'Food & Dining', transaction_date: '2026-11-01' },
    { id: '2', type: 'income', amount: 5000, category: 'Salary / Stipend', transaction_date: '2026-11-15' },
    { id: '3', type: 'expense', amount: 450, category: 'Food & Dining', transaction_date: '2026-11-30' },
    { id: '4', type: 'expense', amount: 900, category: 'Transport', transaction_date: '2026-12-02' }
  ];

  it('filters inclusive date range, type, category and sorts descending', () => {
    const res = filterRows(sample, {
      start: '2026-11-01',
      end: '2026-11-30',
      type: 'expense',
      category: 'Food & Dining'
    });
    assert.deepEqual(res.map(r => r.id), ['3', '1']);
  });
});

describe('sanitizeDemo', () => {
  it('drops invalid rows, clamps long strings, and caps list sizes', () => {
    const longCat = 'C'.repeat(80);
    const longDesc = 'D'.repeat(200);
    const tooManyTx = Array.from({ length: 2050 }, (_, i) => ({
      type: 'expense',
      amount: 10,
      category: 'Other',
      transaction_date: '2026-12-01',
      description: `tx-${i}`
    }));

    const out = sanitizeDemo({
      transactions: [
        { type: 'invalid', amount: 100, category: 'Other', transaction_date: '2026-12-01' },
        { type: 'expense', amount: -5, category: 'Other', transaction_date: '2026-12-01' },
        { type: 'expense', amount: 150, category: longCat, description: longDesc, transaction_date: '2026-12-01' },
        ...tooManyTx
      ],
      subscriptions: [
        { name: '', amount: 100 },
        { name: 'N'.repeat(90), amount: 199, billing_cycle: 'weird', status: 'bogus', next_billing_date: 'bad' }
      ]
    });

    assert.equal(out.transactions.length, 1998); // 2000 input slice minus 2 invalid rows
    assert.equal(out.transactions[0].category.length, 40);
    assert.equal(out.transactions[0].description.length, 120);
    assert.equal(out.subscriptions.length, 1);
    assert.equal(out.subscriptions[0].name.length, 60);
    assert.equal(out.subscriptions[0].billing_cycle, 'monthly');
    assert.equal(out.subscriptions[0].status, 'active');
    assert.equal(out.subscriptions[0].next_billing_date, null);
  });
});

describe('runTool with fake data source', () => {
  it('computes get_subscriptions monthly_total and upcoming_14_days', async () => {
    const subs = [
      { name: 'Weekly Pass', amount: 100, billing_cycle: 'weekly', custom_cycle_days: null, category: 'Transport', payment_method: 'UPI', next_billing_date: '2026-12-10', status: 'active' },
      { name: 'Spotify', amount: 199, billing_cycle: 'monthly', custom_cycle_days: null, category: 'Subscriptions', payment_method: 'Card', next_billing_date: '2026-12-20', status: 'active' },
      { name: 'Prime', amount: 1200, billing_cycle: 'yearly', custom_cycle_days: null, category: 'Subscriptions', payment_method: 'Card', next_billing_date: '2026-12-25', status: 'active' },
      { name: 'Custom Pack', amount: 50, billing_cycle: 'custom', custom_cycle_days: 15, category: 'Other', payment_method: 'UPI', next_billing_date: '2026-12-06', status: 'active' },
      { name: 'Paused Sub', amount: 999, billing_cycle: 'monthly', custom_cycle_days: null, category: 'Subscriptions', payment_method: 'Card', next_billing_date: '2026-12-07', status: 'paused' }
    ];
    const data = createDataSource({ demo: { transactions: [], subscriptions: subs } });
    const res = await runTool('get_subscriptions', {}, { today: '2026-12-06', actions: [], data });

    assert.equal(res.active_count, 4);
    assert.equal(res.paused_or_cancelled_count, 1);
    // 100*52/12 = 433.33 + 199 + 100 + 100 = 832.33 -> 832
    assert.equal(res.monthly_total, 832);
    assert.equal(res.active.find(s => s.name === 'Weekly Pass').monthly_equivalent, 433);
    assert.equal(res.active.find(s => s.name === 'Prime').monthly_equivalent, 100);
    assert.equal(res.active.find(s => s.name === 'Custom Pack').monthly_equivalent, 100);
    assert.deepEqual(
      res.upcoming_14_days.map(u => ({ name: u.name, days_left: u.days_left })),
      [
        { name: 'Custom Pack', days_left: 0 },
        { name: 'Weekly Pass', days_left: 4 },
        { name: 'Spotify', days_left: 14 }
      ]
    );
  });

  it('computes get_summary against fake data source', async () => {
    const txs = [
      { id: 'a', type: 'income', amount: 10000, category: 'Salary / Stipend', description: 'Pay', transaction_date: '2026-12-01' },
      { id: 'b', type: 'expense', amount: 1250, category: 'Food & Dining', description: 'Dinner', transaction_date: '2026-12-05' },
      { id: 'c', type: 'expense', amount: 500, category: 'Other', description: 'Old', transaction_date: '2026-10-01' }
    ];
    const data = createDataSource({ demo: { transactions: txs, subscriptions: [] } });
    const res = await runTool('get_summary', { start_date: '2026-12-01', end_date: '2026-12-31' }, { today: '2026-12-06', actions: [], data });
    assert.equal(res.income, 10000);
    assert.equal(res.expense, 1250);
    assert.equal(res.net, 8750);
    assert.equal(res.count, 2);
  });
});

describe('followUps', () => {
  it('dedupes, caps at 3, excludes last user text, and falls back by page', () => {
    const out = followUps(['get_financial_overview', 'get_summary'], 'Where can I cut back?', 'dashboard');
    assert.ok(out.length <= 3);
    assert.equal(out.some(s => s.toLowerCase() === 'where can i cut back?'), false);
    assert.equal(new Set(out).size, out.length);

    const pageFallback = followUps([], '', 'subscriptions');
    assert.deepEqual(pageFallback, PAGE_DEFAULTS.subscriptions.slice(0, 3));
  });
});

describe('createSseParser', () => {
  it('parses events split across chunks, multiple per chunk, and CRLF', () => {
    const events = [];
    const push = createSseParser(ev => events.push(ev));

    push('data: {"a":1}\r\n\r\ndata: {"b"');
    push(':2}\n\ndata: [DONE]\n\ndata: {"c":3}\r\n\r\n');

    assert.deepEqual(events, [{ a: 1 }, { b: 2 }, { c: 3 }]);
  });
});

describe('CoinBot procedural eye-tracking engine', () => {
  require('../frontend/js/coin-bot.js');
  const CoinBot = globalThis.CoinBot;

  it('exposes CoinBot and backward-compatible VaultBot alias', () => {
    assert.equal(globalThis.CoinBot, globalThis.VaultBot);
  });

  it('samples valid SVG geometry across every animation state', () => {
    const engine = new CoinBot.BotEngine(CoinBot.RAYON, 'idle');
    for (const def of CoinBot.STATES) {
      engine.setState(def.id, 1);
      const frame = engine.sample(1.6);
      assert.ok(frame.bodyPath.startsWith('M') && frame.bodyPath.endsWith('Z'), `bodyPath valid for ${def.id}`);
      assert.ok(Number.isFinite(frame.bodyAlpha));
      if (def.id === 'idle' || def.id === 'wink' || def.id === 'notify') {
        assert.equal(frame.eyes.length, 2, `two eyes visible in ${def.id}`);
      }
      if (def.id === 'notify') {
        assert.ok(frame.notif && frame.notch, 'notify state produces dot and notch');
      }
      if (def.id === 'orbit' || def.id === 'comet') {
        assert.ok(frame.arcs.length > 0, `${def.id} produces 3D orbital arcs`);
      }
    }
  });

  it('tracks pointer gaze smoothly and ignores NaN targets', () => {
    const engine = new CoinBot.BotEngine(CoinBot.RAYON, 'idle');
    const lookRight = CoinBot.lookTarget({ nx: 1, ny: -0.5 });
    const lookLeft = CoinBot.lookTarget({ nx: -1, ny: 0.5 });
    assert.ok(lookRight.yaw > 0 && lookLeft.yaw < 0);
    assert.ok(lookRight.pitch > lookLeft.pitch);

    engine.setLook(lookRight, 0, 0.2);
    const fRight = engine.sample(0.5);
    engine.setLook({ yaw: NaN, pitch: 0, mix: 1, spin: 0, wander: 0 }, 0.6, 0.2);
    const fAfterNaN = engine.sample(0.9);
    assert.ok(!fAfterNaN.eyes[0].matrix.includes('NaN'), 'NaN look target must be rejected');
    assert.ok(fRight.eyes.length === 2);
  });

  it('morphs custom shapes and expressions cleanly', () => {
    const engine = new CoinBot.BotEngine(CoinBot.RAYON, 'idle');
    const cloud = CoinBot.SHAPES.find(s => s.id === 'nuage');
    const happy = CoinBot.EXPRESSIONS.find(e => e.id === 'heureux');
    engine.setShape(cloud.radii, 0);
    engine.setExpression(happy, 0);
    const mid = engine.sample(0.2);
    const end = engine.sample(1.0);
    assert.ok(mid.bodyPath.length > 20 && end.bodyPath.length > 20);
    assert.equal(end.eyes.length, 2);
  });
});

