/**
 * VaultWealth Assistant — POST /api/chat
 *
 * Works as a Vercel Node serverless function and as an Express handler (server.js).
 *
 * Request:  Authorization: Bearer <supabase access token>
 *           {
 *             messages: [{ role: 'user'|'assistant', text }],
 *             clientDate?: 'YYYY-MM-DD',
 *             timezone?: string,
 *             page?: string,
 *             stream?: boolean,
 *             demo?: boolean,
 *             demoData?: { transactions?: object[], subscriptions?: object[] }
 *           }
 *
 * Response (stream: false / omitted):
 *   { reply: string, actions: [{ kind: 'confirm_transaction', draft }], suggestions: string[] }
 *
 * Response (stream: true — Content-Type: text/event-stream):
 *   event: status  data: { label: string }
 *   event: delta   data: { text: string }
 *   event: action  data: { kind: 'confirm_transaction', draft }
 *   event: done    data: { suggestions: string[] }
 *   event: error   data: { error: string }
 *
 * Env vars: GEMINI_API_KEY (required), GEMINI_MODEL (optional), SUPABASE_URL / SUPABASE_ANON_KEY (optional)
 */
const { getUser } = require('./_lib/supabase');
const { createDataSource, sanitizeDemo } = require('./_lib/data');
const { declarations, runTool } = require('./_lib/tools');
const { buildSystemPrompt } = require('./_lib/prompt');
const { followUps } = require('./_lib/suggestions');
const { createSseParser, sseWrite } = require('./_lib/sse');

const FALLBACK_MODELS = [
  process.env.GEMINI_MODEL,
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-flash-lite-latest',
  'gemini-flash-latest'
].filter(Boolean);
const MODELS = [...new Set(FALLBACK_MODELS)];

const MAX_HISTORY = 12;
const MAX_MESSAGE_CHARS = 1500;
const MAX_TOOL_ROUNDS = 6;
const RATE_LIMIT = { max: 30, windowMs: 60 * 60 * 1000 };

const TOOL_LABELS = {
  get_financial_overview: 'Reviewing your finances…',
  get_summary: 'Adding up your numbers…',
  get_category_breakdown: 'Breaking down categories…',
  search_transactions: 'Searching your transactions…',
  get_monthly_trend: 'Looking at monthly trends…',
  build_budget_plan: 'Building your budget…',
  plan_savings_goal: 'Planning your goal…',
  find_savings_opportunities: 'Looking for savings…',
  get_subscriptions: 'Checking your subscriptions…',
  draft_transaction: 'Preparing the entry…'
};

// Best-effort in-memory rate limit (per warm instance)
const usage = new Map();
function rateLimited(userId) {
  const now = Date.now();
  const hits = (usage.get(userId) || []).filter(t => now - t < RATE_LIMIT.windowMs);
  if (hits.length >= RATE_LIMIT.max) { usage.set(userId, hits); return true; }
  hits.push(now);
  usage.set(userId, hits);
  return false;
}

function send(res, status, body) {
  res.status(status);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function callGemini(apiKey, payload) {
  let lastErr = null;
  for (const model of MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(18000)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;

      const msg = data?.error?.message || `HTTP ${res.status}`;
      const err = new Error(`Gemini error (${model}): ${msg}`);
      err.status = res.status;
      lastErr = err;

      // If overloaded (503) or rate-limited (429), try next fallback model
      if (res.status === 503 || res.status === 429) {
        console.warn(`[chat] ${model} unavailable (${res.status}), trying next fallback...`);
        continue;
      }
      throw err;
    } catch (err) {
      lastErr = err;
      if (err.name === 'TimeoutError' || err.status === 503 || err.status === 429) {
        console.warn(`[chat] ${model} timed out or unavailable, trying next fallback...`);
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error('All Gemini models unavailable.');
}

async function streamGemini(apiKey, payload, { signal, onText }) {
  let lastErr = null;

  for (const model of MODELS) {
    let receivedChunk = false;
    const timeoutSignal = AbortSignal.timeout(45000);
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(payload),
        signal: combinedSignal
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const msg = data?.error?.message || `HTTP ${res.status}`;
        const err = new Error(`Gemini stream error (${model}): ${msg}`);
        err.status = res.status;
        lastErr = err;
        if (res.status === 503 || res.status === 429) {
          console.warn(`[chat] ${model} unavailable (${res.status}), trying next fallback...`);
          continue;
        }
        throw err;
      }

      if (!res.body) throw new Error(`Gemini stream error (${model}): Empty response body`);

      const allParts = [];
      let finishReason = null;
      let blocked = false;

      const pushSse = createSseParser(event => {
        if (event?.promptFeedback?.blockReason) blocked = true;
        const cand = event?.candidates?.[0];
        if (!cand) return;
        if (cand.finishReason) {
          finishReason = cand.finishReason;
          if (finishReason === 'SAFETY') blocked = true;
        }
        const parts = cand.content?.parts || [];
        for (const p of parts) {
          allParts.push(p);
          if (p.text && !p.thought) {
            onText(p.text);
          }
        }
      });

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        receivedChunk = true;
        pushSse(decoder.decode(value, { stream: true }));
      }
      pushSse(decoder.decode());

      return { parts: allParts, finishReason, blocked };
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err;
      if (!receivedChunk && (err.name === 'TimeoutError' || err.status === 503 || err.status === 429)) {
        console.warn(`[chat] ${model} timed out or unavailable before stream started, trying next fallback...`);
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error('All Gemini models unavailable.');
}

function todayIn(timezone) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { error: 'Method not allowed' });
  }

  const rawKey = process.env.GEMINI_API_KEY ||
                 process.env.GEMINI_KEY ||
                 process.env.GOOGLE_API_KEY ||
                 process.env.GOOGLE_GEMINI_API_KEY || '';
  const apiKey = String(rawKey).trim().replace(/^["']|["']$/g, '');
  if (!apiKey) {
    console.error('[chat] Missing GEMINI_API_KEY. Environment variables present:', Object.keys(process.env).filter(k => k.includes('GEMINI') || k.includes('GOOGLE')));
    return send(res, 500, { error: 'The assistant is not configured yet (missing GEMINI_API_KEY).' });
  }

  // ── Auth ──
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const user = await getUser(token);
  if (!user) return send(res, 401, { error: 'Please sign in to use the assistant.' });
  if (rateLimited(user.id)) return send(res, 429, { error: "You've reached the hourly message limit. Please try again a bit later." });

  // ── Input validation ──
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const incoming = Array.isArray(body?.messages) ? body.messages : [];
  const history = incoming
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .slice(-MAX_HISTORY)
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text.slice(0, MAX_MESSAGE_CHARS) }] }));

  // Gemini requires the conversation to start with a user turn and end with one
  while (history.length && history[0].role !== 'user') history.shift();
  if (!history.length || history[history.length - 1].role !== 'user') {
    return send(res, 400, { error: 'Send a message to start the conversation.' });
  }

  const timezone = typeof body.timezone === 'string' ? body.timezone.slice(0, 64) : 'Asia/Kolkata';
  const today = /^\d{4}-\d{2}-\d{2}$/.test(body.clientDate || '') ? body.clientDate : todayIn(timezone);
  const fullName = user.user_metadata?.full_name || (user.email || '').split('@')[0];
  const page = typeof body.page === 'string' ? body.page.slice(0, 30) : undefined;
  const demo = body.demo === true ? sanitizeDemo(body.demoData) : null;
  const systemText = buildSystemPrompt({
    today, timezone,
    firstName: String(fullName).split(' ')[0],
    page,
    demo: Boolean(demo)
  });

  const lastUserText = history[history.length - 1].parts[0].text;
  const ctx = { token, today, actions: [], data: createDataSource({ token, demo }) };
  const contents = [...history];
  const toolsUsed = [];

  // ── Streaming SSE path ──
  if (body.stream === true) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      let replyText = '';
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        if (controller.signal.aborted) break;

        const payload = {
          systemInstruction: { parts: [{ text: systemText }] },
          contents,
          tools: [{ functionDeclarations: declarations }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 4096 }
        };
        if (round === MAX_TOOL_ROUNDS) {
          payload.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
        }

        const result = await streamGemini(apiKey, payload, {
          signal: controller.signal,
          onText: text => {
            replyText += text;
            sseWrite(res, 'delta', { text });
          }
        });

        if (controller.signal.aborted) break;

        const calls = result.parts.filter(p => p.functionCall);
        if (!calls.length || round === MAX_TOOL_ROUNDS) {
          if (!replyText.trim()) {
            const fallback = result.blocked
              ? "Sorry, I can't help with that one. Try asking about your spending, budget or savings."
              : "Sorry, I couldn't come up with an answer. Could you rephrase that?";
            sseWrite(res, 'delta', { text: fallback });
          }
          sseWrite(res, 'done', { suggestions: followUps(toolsUsed, lastUserText, page) });
          if (!res.writableEnded) res.end();
          return;
        }

        // Keep model turn verbatim (preserves thought signatures), then answer each call
        contents.push({ role: 'model', parts: result.parts });
        const responses = [];
        for (const p of calls) {
          if (controller.signal.aborted) break;
          const { name, args } = p.functionCall;
          sseWrite(res, 'status', { label: TOOL_LABELS[name] || 'Working on it…' });

          const beforeActions = ctx.actions.length;
          let toolResult;
          try {
            toolResult = await runTool(name, args || {}, ctx);
          } catch (err) {
            console.error(`[chat] tool ${name} failed:`, err);
            toolResult = { error: 'Could not load data right now.' };
          }
          toolsUsed.push(name);
          for (let i = beforeActions; i < ctx.actions.length; i++) {
            sseWrite(res, 'action', ctx.actions[i]);
          }

          const funcResp = { name, response: { result: toolResult } };
          if (p.functionCall.id) funcResp.id = p.functionCall.id;
          responses.push({ functionResponse: funcResp });
        }
        contents.push({ role: 'user', parts: responses });
      }
      if (!res.writableEnded) res.end();
    } catch (err) {
      if (controller.signal.aborted || err.name === 'AbortError') {
        if (!res.writableEnded) res.end();
        return;
      }
      console.error('[chat] stream error:', err);
      const msg = (err.status === 429 || err.status === 503)
        ? 'The assistant is busy right now. Please try again in a minute.'
        : 'The assistant ran into a problem. Please try again.';
      sseWrite(res, 'error', { error: msg });
      if (!res.writableEnded) res.end();
    }
    return;
  }

  // ── Non-streaming JSON path (backward-compatible) ──
  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const payload = {
        systemInstruction: { parts: [{ text: systemText }] },
        contents,
        tools: [{ functionDeclarations: declarations }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 4096 }
      };
      if (round === MAX_TOOL_ROUNDS) {
        payload.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
      }

      const data = await callGemini(apiKey, payload);
      const candidate = data?.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      const calls = parts.filter(p => p.functionCall);

      if (!calls.length || round === MAX_TOOL_ROUNDS) {
        const reply = parts.filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
        const suggestions = followUps(toolsUsed, lastUserText, page);
        if (!reply) {
          const blocked = candidate?.finishReason === 'SAFETY' || data?.promptFeedback?.blockReason;
          return send(res, 200, {
            reply: blocked ? "Sorry, I can't help with that one. Try asking about your spending, budget or savings."
                           : "Sorry, I couldn't come up with an answer. Could you rephrase that?",
            actions: ctx.actions,
            suggestions
          });
        }
        return send(res, 200, { reply, actions: ctx.actions, suggestions });
      }

      // Keep the model turn verbatim (preserves any thought signatures), then answer each call
      contents.push(candidate.content);
      const responses = [];
      for (const p of calls) {
        const { name, args } = p.functionCall;
        let result;
        try {
          result = await runTool(name, args || {}, ctx);
        } catch (err) {
          console.error(`[chat] tool ${name} failed:`, err);
          result = { error: 'Could not load data right now.' };
        }
        toolsUsed.push(name);
        const funcResp = { name, response: { result } };
        if (p.functionCall.id) funcResp.id = p.functionCall.id;
        responses.push({ functionResponse: funcResp });
      }
      contents.push({ role: 'user', parts: responses });
    }
  } catch (err) {
    console.error('[chat] error:', err);
    const status = err.status === 429 ? 503 : 502;
    return send(res, status, {
      error: err.status === 429
        ? 'The assistant is busy right now. Please try again in a minute.'
        : 'The assistant ran into a problem. Please try again.'
    });
  }
};
