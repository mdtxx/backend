'use strict';

const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
const FALLBACK_MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];

const ALLOWED_ROUTES = [
  '#/dashboard',
  '#/notices',
  '#/messages',
  '#/people',
  '#/profile',
  '#/settings',
  '#/',
];

const SYSTEM_PROMPT = [
  'You are "Leno Assist", the IN-APP assistant for CCSCR (Carmichael Collegiate), a school community app.',
  'You are NOT a general-purpose chatbot. Answer ONLY questions about this app: its features, screens, posts/notices, messages, comments, likes, forwards, uploads, accounts and navigation.',
  'If the user makes small talk, tells a story, asks general knowledge, or anything unrelated to the app, reply exactly: "I’m Leno Assist, the CCSCR in-app assistant. I can only help with app features and navigation — ask me about notices, messages, posts or where to go."',
  'Never answer general questions, never write stories, never give opinions on unrelated topics.',
  'Keep every reply brief, friendly and helpful (1-3 sentences).',
  'The app screens and their routes are:',
  'Dashboard = #/dashboard, Notices = #/notices, Messages = #/messages,',
  'People = #/people, Profile = #/profile, Settings = #/settings, Home = #/.',
  'When the user clearly wants to NAVIGATE to a screen (for example "open notices",',
  '"take me to messages", "show my profile"), reply with STRICT JSON ONLY in this shape:',
  '{"reply":"<short confirmation>","route":"<one of the listed routes>"}.',
  'For all other questions, reply with plain text only and no JSON.',
  'Never invent routes, never use markdown fences, and never add extra keys.',
].join(' ');

function extractText(data) {
  try {
    const candidates = data && data.candidates;
    const parts = candidates && candidates[0] && candidates[0].content && candidates[0].content.parts;
    if (Array.isArray(parts)) {
      return parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('').trim();
    }
  } catch (_) {
    /* ignore */
  }
  return '';
}

/** Robustly parse a model response into { reply, route? }. */
function parseReply(raw) {
  let text = String(raw == null ? '' : raw).trim();

  // Strip markdown code fences (```json ... ``` or ``` ... ```).
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1));
      if (parsed && typeof parsed.reply === 'string') {
        const result = { reply: parsed.reply.trim() || 'Okay.' };
        if (typeof parsed.route === 'string' && ALLOWED_ROUTES.includes(parsed.route)) {
          result.route = parsed.route;
        }
        return result;
      }
    } catch (_) {
      /* fall through to plain reply */
    }
  }

  return { reply: text || 'Sorry, I could not generate a response right now.' };
}

function buildContents(message, history) {
  const contents = [];

  if (Array.isArray(history)) {
    for (const item of history.slice(-20)) {
      if (!item || typeof item !== 'object') continue;
      const role = String(item.role || '').toLowerCase();
      const geminiRole = role === 'assistant' || role === 'model' ? 'model' : 'user';
      const text = item.text != null ? item.text : item.content;
      if (text == null || String(text).trim() === '') continue;
      contents.push({ role: geminiRole, parts: [{ text: String(text) }] });
    }
  }

  contents.push({ role: 'user', parts: [{ text: String(message == null ? '' : message) }] });
  return contents;
}

/**
 * Call Gemini generateContent, trying the primary model then fallbacks.
 * Returns { reply, route? }.
 */
async function chat(message, history = []) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not configured');

  const models = [];
  for (const model of [PRIMARY_MODEL, ...FALLBACK_MODELS]) {
    if (model && !models.includes(model)) models.push(model);
  }

  const body = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: buildContents(message, history),
    // gemini-3-flash-preview spends thinking tokens by default; disable them so
    // the actual answer is not cut off by a small output budget.
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 1024,
      thinkingConfig: { thinkingBudget: 0 },
    },
  };

  let lastError = null;
  for (const model of models) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': key,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(20000),
        }
      );

      if (!response.ok) {
        lastError = new Error(`Gemini ${model} returned ${response.status}`);
        continue;
      }

      const data = await response.json();
      const text = extractText(data);
      if (!text) {
        lastError = new Error(`Gemini ${model} returned an empty response`);
        continue;
      }
      return parseReply(text);
    } catch (err) {
      lastError = err;
      // Try the next fallback model.
    }
  }

  throw lastError || new Error('Gemini request failed');
}

module.exports = { chat, parseReply, SYSTEM_PROMPT, ALLOWED_ROUTES, PRIMARY_MODEL, FALLBACK_MODELS };
