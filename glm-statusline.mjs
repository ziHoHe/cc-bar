#!/usr/bin/env node

/**
 * GLM/ZHIPU Quota Statusline for Claude Code
 *
 * Format:
 *   glm-5.1[200K]  Context ▓▓▓░░░ 51%  5h ▓▓▓▓░░░░░░ 72% (resets in 2h 39m)  week ▓▓▓░░░░░░░ 54% (resets in 4d 23h)  MCP ▓░░░░░░░░░ 7% 72/1000
 *
 * API unit mapping:
 *   unit=3, number=5 → 5-hour token window
 *   unit=6, number=1 → weekly token window
 *   unit=5, number=1 → monthly MCP window
 */

import https from 'https';
import fs from 'fs';
import path from 'path';
import os from 'os';

const CACHE_FILE = path.join(os.homedir(), '.claude', '.glm-quota-cache.json');
const CACHE_TTL = 60_000;

const baseUrl = process.env.ANTHROPIC_BASE_URL || '';
const authToken = process.env.ANTHROPIC_AUTH_TOKEN || '';
const modelEnv = process.env.ANTHROPIC_MODEL || 'GLM';

if (!baseUrl || !authToken) process.exit(0);

let baseDomain;
try {
  const u = new URL(baseUrl);
  baseDomain = `${u.protocol}//${u.host}`;
} catch { process.exit(0); }

// ANSI colors
const c = {
  g: s => `\x1b[32m${s}\x1b[0m`,
  y: s => `\x1b[33m${s}\x1b[0m`,
  r: s => `\x1b[31m${s}\x1b[0m`,
  c: s => `\x1b[36m${s}\x1b[0m`,
  d: s => `\x1b[2m${s}\x1b[0m`,
  b: s => `\x1b[1m${s}\x1b[0m`,
};

function barColor(pct) { return pct < 50 ? 'g' : pct < 80 ? 'y' : 'r'; }

function renderBar(pct, w = 10) {
  pct = Math.max(0, Math.min(100, pct));
  const filled = Math.round((pct / 100) * w);
  return c[barColor(pct)]('\u2593'.repeat(filled) + '\u2591'.repeat(w - filled));
}

function fmtCtx(n) {
  if (n >= 1_000_000) return `${Math.round(n / 1_000_000)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

function fmtCountdown(ms) {
  if (!ms || ms <= 0) return '';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h >= 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function resetTag(nextResetMs) {
  if (!nextResetMs) return '';
  const remaining = nextResetMs - Date.now();
  const cd = fmtCountdown(remaining);
  return cd ? c.d(` (resets in ${cd})`) : '';
}

// ---- Cache ----
function readCache() {
  try {
    const d = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (Date.now() - d.ts < CACHE_TTL) return d;
    d._stale = true;
    return d;
  } catch { return null; }
}

function writeCache(data) {
  try { fs.writeFileSync(CACHE_FILE, JSON.stringify(data)); } catch {}
}

// ---- Fetch ZHIPU quota API ----
function fetchQuota() {
  return new Promise((resolve, reject) => {
    const url = new URL(`${baseDomain}/api/monitor/usage/quota/limit`);
    const req = https.request({
      hostname: url.hostname,
      port: 443,
      path: url.pathname,
      method: 'GET',
      headers: {
        'Authorization': authToken,
        'Accept-Language': 'en-US,en',
        'Content-Type': 'application/json',
      },
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => { req.destroy(); reject(new Error('timeout')); });
    req.end();
  });
}

// ---- Read Claude Code session JSON from stdin ----
function readStdin() {
  return new Promise(resolve => {
    let data = '';
    let resolved = false;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      try { resolve(JSON.parse(data)); } catch { resolve({}); }
    };
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { data += chunk; });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    setTimeout(finish, 300);
  });
}

// ---- Main ----
async function main() {
  const cc = await readStdin();

  const model = typeof cc.model === 'string' ? cc.model
    : cc.model?.name || cc.model?.id || modelEnv;
  const ctxTotal = cc.context_window?.total || 200000;
  const ctxPct = parseFloat(cc.context_window?.used_percentage || 0);

  const cached = readCache();
  let limits;

  if (cached && !cached._stale) {
    limits = cached.limits;
  } else {
    try {
      const resp = await fetchQuota();
      limits = (resp.data || resp)?.limits;
      if (limits) writeCache({ ts: Date.now(), limits });
    } catch {
      if (cached) limits = cached.limits;
    }
  }

  const parts = [];

  // glm-5.1[200K]
  parts.push(c.b(c.c(`${model}[${fmtCtx(ctxTotal)}]`)));

  // Context ▓▓▓░░░ 51%
  parts.push(`${c.d('Context')} ${renderBar(ctxPct)} ${ctxPct.toFixed(0)}%`);

  if (limits) {
    for (const l of limits) {
      const pct = l.percentage;
      const reset = l.nextResetTime ? resetTag(l.nextResetTime) : '';

      if (l.type === 'TOKENS_LIMIT') {
        // unit=3 → 5h, unit=6 → week
        const label = l.unit === 6 ? 'week' : '5h';
        parts.push(`${c.d(label)} ${renderBar(pct)} ${pct}%${reset}`);
      } else if (l.type === 'TIME_LIMIT') {
        const cur = l.currentValue ?? '?';
        const tot = l.usage ?? '?';
        parts.push(`${c.d('MCP')} ${renderBar(pct)} ${cur}/${tot}${reset}`);
      }
    }
  }

  console.log(parts.join('  '));
}

main().catch(() => console.log(c.d('GLM quota: error')));
