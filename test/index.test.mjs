import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';

const ACTION = join(import.meta.dirname, '..', 'index.mjs');
const OK = { passed: 3, failed: 1, skipped: 0, lines_covered: 999, lines_total: 1000 };
let server, base, root, calls, answers;

before(async () => {
  root = mkdtempSync(join(tmpdir(), 'testcaseai-'));
  for (const file of ['a/build/TEST-1.xml', 'b/build/TEST-2.xml', 'node_modules/x/build/TEST-3.xml', 'cov.xml']) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), '<testsuite/>');
  }
  server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({ url: req.url, auth: req.headers.authorization, length: req.headers['content-length'], body: Buffer.concat(chunks).toString() });
    const [status, body] = req.url.startsWith('/oidc') ? [200, { value: 'signed-token' }] : answers.length > 1 ? answers.shift() : answers[0];
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); rmSync(root, { recursive: true }); });
beforeEach(() => { calls = []; answers = [[201, OK]]; });

const run = (inputs, env = {}) => new Promise((done) => {
  const identity = { ACTIONS_ID_TOKEN_REQUEST_URL: `${base}/oidc?v=1`, ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runner-secret' };
  const named = Object.fromEntries(Object.entries({ 'api-url': `${base}/`, 'fail-on-error': 'false', ...inputs }).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v]));
  const child = spawn(process.execPath, [ACTION], { env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, GITHUB_WORKSPACE: root, ...identity, ...named, ...env } });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => done({ code, out }));
});

test('sends every matching file, identified by GitHub', async () => {
  const { code, out } = await run({ tests: '**/build/TEST-*.xml\n', coverage: 'cov.xml' });
  assert.equal(code, 0);
  assert.match(calls[0].url, /&audience=testcaseai$/);
  assert.equal(calls[0].auth, 'Bearer runner-secret');
  const sent = calls[1];
  assert.deepEqual([sent.url, sent.auth, sent.length > 0], ['/pipeline/reports', 'Bearer signed-token', true]);
  assert.equal(sent.body.match(/name="tests"/g).length, 2); // node_modules is left out
  assert.equal(sent.body.match(/name="coverage"/g).length, 1);
  assert.match(out, /::add-mask::signed-token/);
  assert.match(out, /3 passed, 1 failed, 0 skipped, coverage 99%/);
});

test('coverage alone is accepted and a pattern without files only warns', async () => {
  const { code, out } = await run({ tests: 'nothing/*.xml', coverage: 'cov.xml' });
  assert.equal(code, 0);
  assert.equal(calls.length, 2);
  assert.match(out, /::warning::No tests files found for: nothing/);
});

test('a refusal warns with the reason, and fails only when asked', async () => {
  answers = [[404, { detail: 'Not chosen\n::error::fake' }]];
  const soft = await run({ tests: 'a/build/*.xml' });
  assert.equal(soft.code, 0);
  assert.match(soft.out, /::warning title=testcaseAI::.*HTTP 404\): Not chosen%0A::error::fake/);
  const strict = await run({ tests: 'a/build/*.xml', 'fail-on-error': 'true' });
  assert.equal(strict.code, 1);
  assert.match(strict.out, /::error title=testcaseAI::/);
});

test('without identity or without files nothing is sent', async () => {
  const identity = await run({ tests: 'a/build/*.xml' }, { ACTIONS_ID_TOKEN_REQUEST_URL: '' });
  assert.match(identity.out, /id-token: write/);
  const empty = await run({});
  assert.match(empty.out, /no report to send/);
  assert.equal(calls.length, 0);
});

test('a temporary server error is retried', async () => {
  answers = [[503, {}], [201, OK]];
  const { code, out } = await run({ tests: 'a/build/*.xml' });
  assert.equal(code, 0);
  assert.equal(calls.filter((c) => c.url === '/pipeline/reports').length, 2);
  assert.match(out, /Received by testcaseAI/);
});
