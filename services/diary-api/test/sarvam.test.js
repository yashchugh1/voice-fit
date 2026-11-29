import test from 'node:test';
import assert from 'node:assert/strict';

// A Sarvam key is set but the account has no credits: the app must notice, stop calling Sarvam for a while, and
// tell the web app so it switches to the browser's voice.
process.env.DATA_FILE = '';
process.env.SARVAM_API_KEY = 'test-key';
delete process.env.LLM_API_KEY;
let calls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (String(url).includes('api.sarvam.ai')) {
    calls++;
    return new Response(JSON.stringify({ error: { message: 'No credits available.', code: 'insufficient_quota_error' } }), { status: 429 });
  }
  return realFetch(url, opts);
};
const { app } = await import('../src/server.js');
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
test.after(() => server.close());
const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('no credits: reported in status, and Sarvam is not called again', async () => {
  assert.deepEqual(await (await fetch(`${base}/status`)).json(), { sarvam: true, llm: false });
  assert.equal((await post('/tts', { text: 'hi' })).status, 502);
  assert.equal(calls > 0, true);
  const before = calls;
  assert.deepEqual(await (await fetch(`${base}/status`)).json(), { sarvam: false, llm: false, sarvamIssue: 'no_credits' });
  const again = await post('/tts', { text: 'hi again' });
  assert.equal(again.status, 503);
  assert.equal((await again.json()).issue, 'no_credits');
  assert.equal(calls, before); // no wasted round trip
});
