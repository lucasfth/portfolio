import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkGrammar } from '../lib/game/sentence.ts';
import { findMisspellings } from '../lib/game/spelling.ts';

function readKeys() {
  const keys = readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/);
  if (keys.length > 2 || !keys.every((key) => /^[a-f0-9]{64}$/.test(key))) throw new Error('Invalid validator keys');
  return keys.map((key) => Buffer.from(`Bearer ${key}`));
}
readKeys();
const port = Number(process.env.PORT ?? 8798);
const warmup = 'The teacher marked the date on the classroom calendar.';
await findMisspellings(warmup);
await checkGrammar(warmup);
let active = 0;
const server = createServer(async (req, res) => {
  const reply = (status, data) => {
    if (!res.destroyed) res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
  };
  if (req.method !== 'POST' || (req.url !== '/' && req.url !== '/validate')) return reply(404, {});
  const auth = Buffer.from(req.headers.authorization ?? '');
  let expected;
  try { expected = readKeys(); } catch { return reply(503, {}); }
  let matched = false;
  for (const key of expected) {
    if (auth.length === key.length && timingSafeEqual(auth, key)) matched = true;
  }
  if (!matched) return reply(401, {});
  if (active >= 4) return reply(503, {});
  active++;
  try {
    let size = 0;
    const chunks = [];
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > 4096) { res.setHeader('Connection', 'close'); return reply(413, {}); }
      chunks.push(chunk);
    }
    let input;
    try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, {}); }
    const { kind, sentence } = input ?? {};
    if (typeof sentence !== 'string' || !sentence.length || sentence.length > 500) return reply(400, {});
    if (kind === 'spelling') return reply(200, await findMisspellings(sentence));
    if (kind === 'grammar') return reply(200, await checkGrammar(sentence));
    return reply(400, {});
  } catch (error) {
    console.error('Validator request failed:', error.name);
    reply(503, {});
  } finally { active--; }
});
server.requestTimeout = 5000;
server.headersTimeout = 3000;
server.listen(port, '127.0.0.1');
