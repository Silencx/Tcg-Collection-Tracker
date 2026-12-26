// =============================================================================
// tools/lib/headless.mjs — run one page in a Chrome or Edge that is already installed, for
// what Node cannot do itself (decode and encode images). The page talks only to a server on
// 127.0.0.1 that lives as long as the run, under an address only that page knows.
// =============================================================================

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

/** The browser to use: CHROME_PATH, else the first usual place that has one, else null. */
const findBrowser = () => BROWSERS.find(p => p && existsSync(p)) || null;

/** A process's end, then its profile folder, which it holds on to until then. */
async function cleanUp(child, profile) {
  if (child?.pid && child.exitCode === null) {
    const gone = new Promise(r => child.once('exit', r));
    child.kill();
    await gone;
  }
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    /* the system clears its temp folder */
  }
}

/**
 * @param {string} html the page; it asks for relative addresses ('next', 'done?n=1')
 * @param {(path:string, query:URLSearchParams, body:Buffer, res:import('node:http').ServerResponse,
 *   finish:() => void) => void} answer replies to the page; `finish` ends the run
 * @param {{stallMs?:number}} [opts] give up when the page asks for nothing for so long
 */
export async function runPage(html, answer, { stallMs = 60_000 } = {}) {
  const exe = findBrowser();
  if (!exe) throw new Error('no Chrome or Edge found: set CHROME_PATH');
  const token = randomBytes(16).toString('hex');
  const profile = mkdtempSync(join(tmpdir(), 'page-'));
  let child, timer, end;
  const ended = new Promise((ok, fail) => (end = { ok, fail }));
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => end.fail(new Error('the browser stopped answering')), stallMs);
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!url.pathname.startsWith(`/${token}/`)) return void res.writeHead(404).end();
    alive();
    const path = url.pathname.slice(token.length + 2);
    if (!path) return void res.writeHead(200, { 'content-type': 'text/html' }).end(html);
    const parts = [];
    req.on('data', d => parts.push(d)).on('end', () => answer(path, url.searchParams, Buffer.concat(parts), res, end.ok));
  });
  try {
    await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
    alive();
    const flags = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`];
    child = spawn(exe, [...flags, `http://127.0.0.1:${server.address().port}/${token}/`], { stdio: 'ignore' });
    child.once('error', end.fail);
    await ended;
  } finally {
    clearTimeout(timer);
    server.closeAllConnections();
    server.close();
    await cleanUp(child, profile);
  }
}
