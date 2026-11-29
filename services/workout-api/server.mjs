// Bolo Fit API. Optional: the web app works without it. With keys it adds
// an AI coach (Claude) and Hinglish speech (Sarvam). Without keys every
// route answers 501 "key not set" and the web app uses its offline coach.

import http from 'node:http';
import Anthropic from '@anthropic-ai/sdk';
import { askAzure, AZURE_DEFAULT_DEPLOYMENT, AZURE_DEFAULT_ENDPOINT } from './llm.mjs';
import { COACH_SYSTEM, CUE_SYSTEM, PLAN_SCHEMA, PLAN_SYSTEM, cleanLang, compactSummary, firstText, sanitizePlan, tidySay } from './lib.mjs';

const PORT = Number(process.env.PORT || 8787);
const MODEL = process.env.COACH_MODEL || 'claude-opus-5-5';
const SARVAM_KEY = process.env.SARVAM_API_KEY || '';
const SARVAM_SPEAKER = process.env.SARVAM_SPEAKER || ''; // empty = Sarvam's default voice
const HAS_ANTHROPIC = !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const AZURE_KEY = process.env.AZURE_OPENAI_API_KEY || '';
const AZURE_ENDPOINT = process.env.AZURE_OPENAI_ENDPOINT || AZURE_DEFAULT_ENDPOINT;
const AZURE_DEPLOYMENT = process.env.AZURE_OPENAI_DEPLOYMENT || AZURE_DEFAULT_DEPLOYMENT;
// Which AI writes workout plans and set reviews. LLM_PROVIDER = anthropic | azure picks one;
// otherwise Azure OpenAI is used if its key is set, else Claude.
const WANT = (process.env.LLM_PROVIDER || '').toLowerCase();
const PROVIDER = WANT === 'anthropic' && HAS_ANTHROPIC ? 'anthropic'
  : WANT === 'azure' && AZURE_KEY ? 'azure'
  : AZURE_KEY ? 'azure'
  : HAS_ANTHROPIC ? 'anthropic'
  : null;
let llmRejected = false; // the chosen provider answered 401/403
const HAS_LLM = () => PROVIDER !== null && !llmRejected;
const LLM_LABEL = PROVIDER === 'azure' ? `Azure OpenAI (${AZURE_DEPLOYMENT})` : PROVIDER === 'anthropic' ? MODEL : null;
// Set when Sarvam answers 401/403: the key is wrong or revoked, so /api/health stops advertising it
// and the web app falls back to the browser's own speech.
let sarvamRejected = false;
// "No credits available" (or HTTP 402): paused for a few minutes, then tried again, so topping up the account works
// without a restart.
let sarvamPausedUntil = 0;
const sarvamUsable = () => !!SARVAM_KEY && !sarvamRejected && Date.now() >= sarvamPausedUntil;
function noteSarvamStatus(status, body = '') {
  if (status === 401 || status === 403) {
    if (!sarvamRejected) console.warn('Sarvam rejected the API key; turning Sarvam off until restart');
    sarvamRejected = true;
  } else if (status === 402 || /insufficient_quota/.test(body)) {
    if (Date.now() >= sarvamPausedUntil) console.warn('Sarvam has no credits; using browser speech for 5 minutes');
    sarvamPausedUntil = Date.now() + 5 * 60_000;
  } else if (status === 200) {
    sarvamPausedUntil = 0;
  }
}

const anthropic = PROVIDER === 'anthropic' ? new Anthropic({ timeout: 20_000, maxRetries: 1 }) : null;

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  res.writeHead(status, {
    'content-type': isBuf ? headers['content-type'] || 'application/octet-stream' : 'application/json',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(isBuf ? body : JSON.stringify(body));
}

function readBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, 64 * 1024);
  try {
    return JSON.parse(buf.toString('utf8') || '{}');
  } catch {
    throw Object.assign(new Error('bad json'), { status: 400 });
  }
}

/** One Claude call. Refusals and API errors become `null` so the app falls back. */
/** One AI call with whichever provider is configured. Failures become `null` so the app falls back. */
async function askLlm({ system, content, schema }) {
  if (PROVIDER === 'azure') {
    const r = await askAzure({ endpoint: AZURE_ENDPOINT, key: AZURE_KEY, deployment: AZURE_DEPLOYMENT, system, content, schema });
    if (r.rejected && !llmRejected) {
      llmRejected = true;
      console.warn('Azure OpenAI rejected the API key; turning the AI coach off until restart');
    }
    if (!r.text) console.warn(`Azure OpenAI gave no usable reply (HTTP ${r.status}${r.detail ? `, ${r.detail}` : ''})`);
    return r.text;
  }
  return askClaude({ system, content, schema });
}

async function askClaude({ system, content, schema }) {
  try {
    const message = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // re-run a declined request on Anthropic's recommended fallback model
      output_config: { effort: 'low', ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
      system,
      messages: [{ role: 'user', content }],
    });
    if (message.stop_reason === 'refusal') {
      console.warn('Claude declined', message.stop_details?.category);
      return null;
    }
    return firstText(message);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) console.warn('Claude rate limited');
    else if (err instanceof Anthropic.AuthenticationError) console.warn('Claude key rejected');
    else if (err instanceof Anthropic.APIError) console.warn(`Claude API error ${err.status}: ${err.message}`);
    else console.warn('Claude call failed', err);
    return null;
  }
}

async function handlePlan(req, res) {
  if (!HAS_LLM()) return send(res, 501, { error: 'key not set' });
  const body = await readJson(req);
  const text = String(body.text ?? '').slice(0, 500);
  const request = body.request ?? {};
  const out = await askLlm({
    system: PLAN_SYSTEM,
    schema: PLAN_SCHEMA,
    content: `User said: "${text}"\nParsed request: ${JSON.stringify({
      minutes: Number(request.minutes) || 10,
      focus: String(request.focus || 'full'),
      easier: !!request.easier,
      lang: cleanLang(body.lang),
    })}`,
  });
  if (!out) return send(res, 502, { error: 'coach unavailable' });
  let parsed;
  try {
    parsed = sanitizePlan(JSON.parse(out));
  } catch {
    parsed = null;
  }
  if (!parsed) return send(res, 502, { error: 'bad plan' });
  return send(res, 200, parsed);
}

async function handleCoach(req, res) {
  if (!HAS_LLM()) return send(res, 501, { error: 'key not set' });
  const body = await readJson(req);
  const summary = compactSummary(body.summary);
  if (!summary) return send(res, 400, { error: 'bad summary' });
  const previous = compactSummary(body.previous);
  const out = await askLlm({
    system: COACH_SYSTEM,
    content: JSON.stringify({ summary, previous, lang: cleanLang(body.lang) }),
  });
  if (!out) return send(res, 502, { error: 'coach unavailable' });
  return send(res, 200, { say: tidySay(out) });
}

const FAULTS = new Set(['shallow', 'torso_lean', 'hips_sag', 'hips_pike', 'no_lockout', 'one_leg', 'arms_low', 'legs_narrow']);
const EXERCISES = new Set(['squat', 'pushup', 'lunge', 'jumping_jack', 'plank']);

/** A tailored, spoken explanation of one live correction (the app speaks its own short cue first). */
async function handleCue(req, res) {
  if (!HAS_LLM()) return send(res, 501, { error: 'key not set' });
  const b = await readJson(req);
  if (!EXERCISES.has(b.exercise) || !FAULTS.has(b.fault)) return send(res, 400, { error: 'bad cue request' });
  const deg = Number.isFinite(b.bottomDeg) ? Math.round(b.bottomDeg) : null;
  const out = await askLlm({
    system: CUE_SYSTEM,
    content: JSON.stringify({ exercise: b.exercise, fault: b.fault, bottomDegrees: deg, lang: cleanLang(b.lang) }),
  });
  if (!out) return send(res, 502, { error: 'coach unavailable' });
  return send(res, 200, { say: tidySay(out) });
}

async function handleStt(req, res) {
  if (!SARVAM_KEY) return send(res, 501, { error: 'key not set' });
  const audio = await readBody(req, 2 * 1024 * 1024); // a few seconds of speech
  const type = String(req.headers['content-type'] || 'audio/webm').split(';')[0];
  const ext = type.includes('wav') ? 'wav' : type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([audio], { type }), `speech.${ext}`);
  form.append('model', 'saaras:v4');
  form.append('mode', 'codemix');
  form.append('language_code', 'hi-IN');
  const r = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: { 'api-subscription-key': SARVAM_KEY },
    body: form,
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) {
    const detail = (await r.text()).slice(0, 200);
    noteSarvamStatus(r.status, detail);
    console.warn('Sarvam STT error', r.status, detail);
    return send(res, 502, { error: 'speech service failed' });
  }
  const data = await r.json();
  return send(res, 200, { text: String(data.transcript ?? '') });
}

/** The voice asked for (a Sarvam speaker id like kabir_hi_conversational), else the server default. */
function speakerFor(asked) {
  return typeof asked === 'string' && /^[a-z]+(?:_[a-z]+){0,3}$/.test(asked) && asked.length <= 40 ? asked : SARVAM_SPEAKER;
}

async function handleTts(req, res) {
  if (!SARVAM_KEY) return send(res, 501, { error: 'key not set' });
  const body = await readJson(req);
  const text = String(body.text ?? '').trim().slice(0, 2500);
  if (!text) return send(res, 400, { error: 'no text' });
  const r = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': SARVAM_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      language_code: cleanLang(body.lang) === 'hi' ? 'hi-IN' : 'en-IN',
      model: 'bulbul:v4-flash',
      ...(speakerFor(body.speaker) ? { speaker: speakerFor(body.speaker) } : {}),
      speech_sample_rate: 24000,
      output_audio_codec: 'mp3',
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) {
    const detail = (await r.text()).slice(0, 200);
    noteSarvamStatus(r.status, detail);
    console.warn('Sarvam TTS error', r.status, detail);
    return send(res, 502, { error: 'speech service failed' });
  }
  const data = await r.json();
  const b64 = Array.isArray(data.audios) ? data.audios[0] : null;
  if (!b64) return send(res, 502, { error: 'no audio' });
  return send(res, 200, Buffer.from(b64, 'base64'), { 'content-type': 'audio/mpeg' });
}

const routes = {
  'GET /api/health': (_req, res) => send(res, 200, { llm: HAS_LLM(), llmRejected, provider: PROVIDER, sarvam: sarvamUsable(), sarvamRejected, model: HAS_LLM() ? LLM_LABEL : null }),
  'POST /api/plan': handlePlan,
  'POST /api/coach': handleCoach,
  'POST /api/cue': handleCue,
  'POST /api/stt': handleStt,
  'POST /api/tts': handleTts,
};

const server = http.createServer(async (req, res) => {
  const path = (req.url || '/').split('?')[0];
  const handler = routes[`${req.method} ${path}`];
  if (!handler) return send(res, 404, { error: 'not found' });
  try {
    await handler(req, res);
  } catch (err) {
    const status = err?.status ?? 500;
    if (status >= 500) console.error(err);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'server error' : err.message });
  }
});

/** One tiny request at startup: is the Sarvam key accepted? Only a 401/403 counts as "rejected"
 *  (a network hiccup must not switch Sarvam off). Costs a fraction of a paisa. */
async function probeSarvam() {
  if (!SARVAM_KEY) return;
  try {
    const r = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: { 'api-subscription-key': SARVAM_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'ok', language_code: 'en-IN', model: 'bulbul:v4-flash', speech_sample_rate: 8000, output_audio_codec: 'mp3' }),
      signal: AbortSignal.timeout(10_000),
    });
    noteSarvamStatus(r.status);
    console.log(`Sarvam key check: ${r.status === 200 ? 'accepted' : r.status === 401 || r.status === 403 ? 'REJECTED' : `HTTP ${r.status}`}`);
  } catch (err) {
    console.warn('Sarvam key check could not reach Sarvam:', err?.cause?.code ?? err?.message ?? err);
  }
}

/** One tiny request at startup so /api/health reflects whether the AI key really works. */
async function probeLlm() {
  if (PROVIDER === 'azure') {
    const r = await askAzure({ endpoint: AZURE_ENDPOINT, key: AZURE_KEY, deployment: AZURE_DEPLOYMENT, system: 'Reply with the single word ok.', content: 'ping', timeoutMs: 15_000 });
    if (r.rejected) llmRejected = true;
    console.log(`AI key check (Azure OpenAI): ${r.text ? 'accepted' : r.rejected ? 'REJECTED' : `no reply (HTTP ${r.status}${r.detail ? `, ${r.detail}` : ''})`}`);
  }
}

server.listen(PORT, () => {
  console.log(`Bolo Fit API on :${PORT} · AI coach: ${LLM_LABEL ?? 'key not set'} · Sarvam: ${SARVAM_KEY ? 'on' : 'key not set'}`);

  void probeSarvam();
  void probeLlm();
});
