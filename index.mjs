// Sends test and coverage reports to testcaseAI. No dependencies: only what Node 24 already has.
import { globSync, readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const AUDIENCE = 'testcaseai';
const TIMEOUT_MS = 60_000;
const RETRY_WAITS_MS = [2_000, 5_000];
const SKIPPED_FOLDERS = new Set(['node_modules', '.git']);

class ReportError extends Error {}

const input = (name) => (process.env[`INPUT_${name.toUpperCase()}`] ?? '').trim();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Text from outside cannot start a workflow command nor break the log line. */
const escape = (text) => String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

function findFiles(patterns, root) {
  const found = new Set();
  for (const pattern of patterns.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)) {
    const matches = globSync(pattern, { cwd: root, exclude: (path) => SKIPPED_FOLDERS.has(basename(path)) });
    for (const match of matches) {
      const path = resolve(root, match);
      if (statSync(path).isFile()) found.add(path);
    }
  }
  return [...found].sort();
}

/** Network failures and 5xx are retried; any other answer is final. */
async function request(url, options, what) {
  for (let attempt = 0; ; attempt += 1) {
    let problem;
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status < 500) return response;
      problem = `HTTP ${response.status}`;
    } catch (error) {
      problem = error.cause?.code ?? error.name;
    }
    if (attempt >= RETRY_WAITS_MS.length) throw new ReportError(`${what} did not answer (${problem}).`);
    await sleep(RETRY_WAITS_MS[attempt]);
  }
}

async function identityToken() {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const secret = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !secret) {
    throw new ReportError('This job cannot identify itself. Add "id-token: write" to its permissions. Pull requests from forks never have it.');
  }
  const response = await request(`${url}&audience=${AUDIENCE}`, { headers: { Authorization: `Bearer ${secret}` } }, 'GitHub identity service');
  const token = response.ok ? (await response.json()).value : null;
  if (!token) throw new ReportError(`GitHub refused to identify this job (HTTP ${response.status}).`);
  console.log(`::add-mask::${token}`);
  return token;
}

async function send() {
  const root = process.env.GITHUB_WORKSPACE || process.cwd();
  const form = new FormData();
  const counts = {};
  for (const kind of ['tests', 'coverage']) {
    const patterns = input(kind);
    const files = findFiles(patterns, root);
    counts[kind] = files.length;
    if (patterns && !files.length) console.log(`::warning::${escape(`No ${kind} files found for: ${patterns.replace(/\s+/g, ' ')}`)}`);
    for (const file of files) form.append(kind, new Blob([readFileSync(file)], { type: 'application/xml' }), basename(file));
  }
  if (!counts.tests && !counts.coverage) throw new ReportError('There is no report to send. Check the "tests" and "coverage" inputs.');
  console.log(`Sending ${counts.tests} test file(s) and ${counts.coverage} coverage file(s).`);

  const token = await identityToken();
  const url = `${input('api-url').replace(/\/+$/, '')}/pipeline/reports`;
  const response = await request(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form }, 'testcaseAI');
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ReportError(`testcaseAI refused the report (HTTP ${response.status}): ${typeof body.detail === 'string' ? body.detail : 'no details'}`);
  }
  const coverage = body.lines_total ? `, coverage ${Math.floor((body.lines_covered / body.lines_total) * 100)}%` : '';
  console.log(`Received by testcaseAI: ${Number(body.passed)} passed, ${Number(body.failed)} failed, ${Number(body.skipped)} skipped${coverage}.`);
}

try {
  await send();
} catch (error) {
  const strict = input('fail-on-error').toLowerCase() === 'true';
  console.log(`::${strict ? 'error' : 'warning'} title=testcaseAI::${escape(error instanceof ReportError ? error.message : `Unexpected error: ${error.message}`)}`);
  if (strict) process.exitCode = 1;
}
