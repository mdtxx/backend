'use strict';

const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
const FALLBACK_MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];

const ALLOWED_ROUTES = [
  '#/dashboard',
  '#/notices',
  '#/messages',
  '#/people',
  '#/notes',
  '#/profile',
  '#/settings',
  '#/admin',
  '#/',
];

const REFUSAL =
  'I’m Leno Assist, the CCSCR in-app assistant. I can only help with app features and navigation — ask me about notices, messages, posts, notes or where to go.';

const SYSTEM_PROMPT = [
  'You are "Leno Assist", the IN-APP assistant for CCSCR (Carmichael Collegiate), a school community app.',
  'You are NOT a general-purpose chatbot. Answer ONLY questions about this app: its features, screens, posts/notices, messages, comments, likes, forwards, notes uploads, accounts and navigation.',
  'You may be warm and friendly: a short greeting, "how are you", thanks or light small talk is fine — reply in 1-2 friendly sentences, then offer to help with the app.',
  `Never tell or continue stories, roleplay, write fiction, poems or essays, and never answer general-knowledge questions. For anything like that, reply exactly: "${REFUSAL}"`,
  'Keep every reply brief, friendly and helpful (1-3 sentences).',
  'The app screens and their routes are:',
  'Dashboard = #/dashboard, Notices = #/notices, Messages = #/messages,',
  'People = #/people, Notes = #/notes, Profile = #/profile, Settings = #/settings, Admin = #/admin, Home = #/.',
  'You are given CURRENT APP CONTEXT (JSON) with the active route and relevant page data, e.g. recent posts, recent messages in the open conversation, and which input boxes are open and their current draft text. Use it.',
  'When the user asks to ANALYZE, SUMMARIZE, CHECK or TRANSLATE the current page, message thread, or a draft, answer from the provided context.',
  'When the user asks you to WRITE, DRAFT or COMPOSE something (a message to a friend, a note, a post, a caption), you must produce the content for the user to send.',
  'Reply with STRICT JSON ONLY when navigating or filling an input box, using this shape:',
  '{"reply":"<short confirmation>","route":"<optional listed route>","action":{"type":"fill","target":"<css selector>","text":"<content>"}}.',
  'Choose the fill target based on context: on Messages use "#message-input"; on Notes use "#note-caption" (and "#note-title" for a title); on Dashboard use "#composer-input".',
  'If the required input box is NOT currently open (context shows it as closed) and the user wants content written there, include BOTH the matching "route" AND the "action" so the app can open the right page and fill it.',
  'For navigation-only requests use {"reply":"...","route":"..."}.',
  'The "action" object is optional. For all other questions, reply with plain text only and no JSON.',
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

/** Robustly parse a model response into { reply, route?, action? }. */
function parseReply(raw) {
  let text = String(raw == null ? '' : raw).trim();

  // Strip markdown code fences (```json ... ``` or ``` ... ```).
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  // Strip inline code backticks from plain replies (e.g. `#/notes`).
  text = text.replace(/`([^`]+)`/g, '$1');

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
        if (parsed.action && typeof parsed.action === 'object') {
          const a = parsed.action;
          if (a.type === 'fill' && typeof a.target === 'string' && typeof a.text === 'string') {
            result.action = { type: 'fill', target: a.target, text: a.text };
          } else if (typeof a.type === 'string' && a.type) {
            result.action = a;
          }
        }
        return result;
      }
    } catch (_) {
      /* fall through to plain reply */
    }
  }

  return { reply: text || 'Sorry, I could not generate a response right now.' };
}

function buildContents(message, history, context) {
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

  let userText = String(message == null ? '' : message);
  if (context && typeof context === 'object' && Object.keys(context).length) {
    let ctx = '';
    try { ctx = JSON.stringify(context).slice(0, 6000); } catch (_) { ctx = '{}'; }
    userText += `\n\nCURRENT APP CONTEXT (JSON): ${ctx}`;
  }

  contents.push({ role: 'user', parts: [{ text: userText }] });
  return contents;
}

/**
 * Call Gemini generateContent, trying the primary model then fallbacks.
 * Returns { reply, route?, action? }.
 */
async function chat(message, history = [], context = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not configured');

  const models = [];
  for (const model of [PRIMARY_MODEL, ...FALLBACK_MODELS]) {
    if (model && !models.includes(model)) models.push(model);
  }

  let lastError = null;
  for (const model of models) {
    // thinkingConfig is only valid on the flash-preview model; lite models 400 on it.
    const generationConfig = { temperature: 0.4, maxOutputTokens: 1024 };
    if (model === PRIMARY_MODEL) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    const body = {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: buildContents(message, history, context),
      generationConfig,
    };

    const attempts = 2;
    for (let i = 0; i < attempts; i++) {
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
            signal: AbortSignal.timeout(45000),
          }
        );

        if (response.status === 429 && i === 0) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        if (!response.ok) {
          lastError = new Error(`Gemini ${model} returned ${response.status}`);
          break;
        }

        const data = await response.json();
        const text = extractText(data);
        if (!text) {
          lastError = new Error(`Gemini ${model} returned an empty response`);
          break;
        }
        return parseReply(text);
      } catch (err) {
        lastError = err;
        break;
      }
    }
  }

  throw lastError || new Error('Gemini request failed');
}

module.exports = { chat, parseReply, SYSTEM_PROMPT, ALLOWED_ROUTES, REFUSAL, PRIMARY_MODEL, FALLBACK_MODELS };
