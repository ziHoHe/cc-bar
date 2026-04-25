#!/usr/bin/env node

/**
 * GLM/ZHIPU Quota Statusline for Claude Code
 *
 * Format:
 *   glm-5.1[200K]  Context ▓▓▓░░░ 51%  5h ▓▓▓▓░░░░░░ 72% (resets in 2h 39m)  week ▓▓▓░░░░░░░ 54% (resets in 4d 23h)  MCP ▓░░░░░░░░░ 7% 72/1000
 *
 * CLI args (override defaults):
 *   --no-context          Hide context bar
 *   --no-5h               Hide 5h quota bar
 *   --no-week             Hide weekly quota bar
 *   --no-mcp              Hide MCP quota bar
 *   --no-reset-countdown  Hide reset countdown timers
 *   --bar-width=N         Set progress bar width (default: 10)
 */

import https from 'https';
import fs from 'fs';
import path from 'path';
import os from 'os';

const HOME = os.homedir();
const CACHE_FILE = path.join(HOME, '.claude', 'glm', 'quota-cache.json');
const CACHE_TTL = 60_000;

const baseUrl = process.env.ANTHROPIC_BASE_URL || '';
const authToken = process.env.ANTHROPIC_AUTH_TOKEN || '';
const modelEnv = process.env.ANTHROPIC_MODEL || 'GLM';

let baseDomain;
if (baseUrl) {
  try { baseDomain = new URL(baseUrl).origin; } catch {}
}

// ---- Config from CLI args ----
const defaults = {
  context: true,
  '5h': true,
  week: true,
  mcp: true,
  resetCountdown: true,
  barWidth: 10,
};

const config = { ...defaults };
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith('--no-')) {
    const key = arg.slice(5);
    if (key === 'bar-width') continue;
    if (key in config) config[key] = false;
  } else if (arg.startsWith('--bar-width=')) {
    const w = parseInt(arg.split('=')[1], 10);
    if (w > 0) config.barWidth = w;
  }
}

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

function renderBar(pct, w) {
  w = w || config.barWidth || 10;
  pct = Math.max(0, Math.min(100, pct));
  const filled = Math.round((pct / 100) * w);
  return c[barColor(pct)]('\u2593'.repeat(filled) + '\u2591'.repeat(w - filled));
}

function fmtCtx(n) {
  if (n >= 1_000_000) {
    const m = Math.round((n / 1_000_000) * 10) / 10;
    return `${Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(Math.round(n));
}

function parseTokenCount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
  if (typeof value !== 'string') return 0;

  const m = value.trim().replace(/[, _]/g, '').match(/^(\d+(?:\.\d+)?)([kKmM])?$/);
  if (!m) return 0;

  const n = parseFloat(m[1]);
  const unit = m[2]?.toUpperCase();
  const multiplier = unit === 'M' ? 1_000_000 : unit === 'K' ? 1_000 : 1;
  return Number.isFinite(n) && n > 0 ? Math.round(n * multiplier) : 0;
}

function firstTokenCount(...values) {
  for (const value of values) {
    const n = parseTokenCount(value);
    if (n > 0) return n;
  }
  return 0;
}

function currentUsageTokens(cw) {
  const usage = cw?.current_usage;
  if (!usage) return 0;

  return (
    parseTokenCount(usage.input_tokens) +
    parseTokenCount(usage.cache_creation_input_tokens) +
    parseTokenCount(usage.cache_read_input_tokens)
  );
}

function normalizedWindowSize(n) {
  if (!Number.isFinite(n) || n <= 0) return 0;
  const step = n >= 1_000_000 ? 100_000 : 10_000;
  return Math.round(n / step) * step;
}

function inferAutoCompactWindow(cw, usedTokens, contextWindowSize) {
  const pct = parseFloat(cw?.used_percentage);
  if (!Number.isFinite(pct) || pct <= 0 || usedTokens <= 0) return 0;

  const inferred = normalizedWindowSize(usedTokens / (pct / 100));
  if (!inferred) return 0;

  return contextWindowSize > 0 ? Math.min(inferred, contextWindowSize) : inferred;
}

function contextUsageTokens(cw, contextWindowSize) {
  const used = currentUsageTokens(cw);
  if (used > 0) return used;

  const pct = parseFloat(cw?.used_percentage);
  if (Number.isFinite(pct) && pct > 0 && contextWindowSize > 0) {
    return contextWindowSize * pct / 100;
  }

  return 0;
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
  if (!nextResetMs || !config.resetCountdown) return '';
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
    setTimeout(finish, 500);
  });
}

// ---- Main ----
async function main() {
  const cc = await readStdin();

  let model = typeof cc.model === 'string' ? cc.model
    : cc.model?.name || cc.model?.id || modelEnv;

  // Strip date suffix: claude-sonnet-4-20250514 → claude-sonnet-4
  model = model.replace(/-\d{8,}$/, '');

  // Extract context size from model name (e.g. model[1m] → 1_000_000)
  let ctxFromName = 0;
  model = model.replace(/\[(\d+(?:\.\d+)?)\s*([kKmM])\]$/, (_, num, unit) => {
    ctxFromName = parseFloat(num) * (unit.toUpperCase() === 'M' ? 1_000_000 : 1_000);
    return '';
  });

  const cw = cc.context_window || {};
  const detectedCtxWindowSize = firstTokenCount(cw.context_window_size, cw.total, ctxFromName);
  const ctxWindowSize = detectedCtxWindowSize || 200000;
  const autoCompactWindow = firstTokenCount(
    process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW,
    process.env.AUTO_COMPACT_WINDOW,
    process.env.AUTO_COMPACT_CONTEXT_WINDOW,
    cw.auto_compact_window,
    cw.autoCompactWindow,
    cw.auto_compact?.window,
    cw.auto_compact?.context_window,
    cw.auto_compact?.context_window_size,
    cw.autoCompact?.window,
    cw.autoCompact?.contextWindow,
    cw.autoCompact?.contextWindowSize,
    cw.compact_threshold,
    cw.compactThreshold,
    cc.auto_compact_window,
    cc.autoCompactWindow,
    cc.auto_compact?.window,
    cc.auto_compact?.context_window,
    cc.auto_compact?.context_window_size,
    cc.autoCompact?.window,
    cc.autoCompact?.contextWindow,
    cc.autoCompact?.contextWindowSize,
    cc.compact_threshold,
    cc.compactThreshold,
  );
  const ctxUsed = contextUsageTokens(cw, ctxWindowSize);
  const inferredAutoCompactWindow = inferAutoCompactWindow(cw, ctxUsed, ctxWindowSize);
  const effectiveAutoCompactWindow = autoCompactWindow || inferredAutoCompactWindow;
  const ctxTotal = effectiveAutoCompactWindow > 0
    ? (detectedCtxWindowSize > 0 ? Math.min(effectiveAutoCompactWindow, detectedCtxWindowSize) : effectiveAutoCompactWindow)
    : ctxWindowSize;
  const ctxPct = ctxTotal > 0 ? Math.min(100, Math.max(0, ctxUsed / ctxTotal * 100)) : 0;

  const parts = [];

  // model[200K]
  parts.push(c.b(c.c(`${model}[${fmtCtx(ctxTotal)}]`)));

  // Context
  if (config.context) {
    parts.push(`${c.d('Context')} ${renderBar(ctxPct)} ${ctxPct.toFixed(0)}%`);
  }

  // Quota bars — only if ZHIPU API is available
  if (!baseDomain || !authToken) {
    console.log(parts.join('  '));
    return;
  }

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

  if (limits) {
    for (const l of limits) {
      const pct = l.percentage;
      const reset = l.nextResetTime ? resetTag(l.nextResetTime) : '';

      if (l.type === 'TOKENS_LIMIT') {
        const label = l.unit === 6 ? 'week' : '5h';
        if (config[label]) {
          parts.push(`${c.d(label)} ${renderBar(pct)} ${pct}%${reset}`);
        }
      } else if (l.type === 'TIME_LIMIT') {
        if (config.mcp) {
          const cur = l.currentValue ?? '?';
          const tot = l.usage ?? '?';
          parts.push(`${c.d('MCP')} ${renderBar(pct)} ${cur}/${tot}${reset}`);
        }
      }
    }
  }

  console.log(parts.join('  '));
}

main().catch(() => console.log(c.d('GLM quota: error')));
