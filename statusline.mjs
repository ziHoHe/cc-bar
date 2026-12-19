#!/usr/bin/env node

/**
 * Config-driven status line for Claude Code.
 *
 * Claude Code sends session JSON on stdin and displays whatever this script writes to stdout.
 * The default layout mirrors a compact Codex-style bar:
 *   Model high · project · main · Context ▓▓▓▓▓▓▓▓░░ 82% left ·
 *   5h 74% left · weekly 61% left · 500K window
 *
 * An optional session title is shown only when Claude Code supplies a non-empty session_name.
 * The numeric session_id is not displayed by default.
 * Fast is appended only when fast mode is enabled; inactive sessions show no mode label.
 *
 * The script is provider-agnostic:
 *   - Model, effort, session, workspace, context and native rate limits come from Claude Code stdin.
 *   - Any field that is unavailable is omitted instead of showing a fake placeholder.
 *   - Layout, labels, colors, thresholds and timeouts are configurable in statusline.config.json.
 *   - No external provider or quota API is called.
 *
 * Config lookup order:
 *   --config=<path> > $CLAUDE_STATUSLINE_CONFIG > statusline.config.json beside this script
 *
 * Flags:
 *   --no-model --no-session --no-project --no-git --no-context --no-window --no-fast
 *   --no-5h --no-week --no-quota --config=<path>
 *
 * Old flags --no-mcp, --no-reset-countdown and --bar-width=N are accepted for compatibility
 * with the previous script but have no effect on this compact layout.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOME = os.homedir();
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG_FILE = path.join(SCRIPT_DIR, 'statusline.config.json');

const DEFAULT_CONFIG = {
  separator: ' · ',
  segments: [
    { type: 'model', showEffort: true, maxLength: 48 },
    { type: 'session', fallback: 'none', maxLength: 32 },
    { type: 'project', maxLength: 30 },
    { type: 'gitBranch', maxLength: 48 },
    { type: 'contextRemaining', label: 'Context', suffix: '% left', bar: true, barWidth: 10, fill: 'remaining' },
    { type: 'quota', key: 'five_hour', label: '5h', suffix: '% left' },
    { type: 'quota', key: 'seven_day', label: 'weekly', suffix: '% left' },
    { type: 'contextWindow', suffix: ' window' },
    { type: 'fastMode', trueLabel: 'Fast', showWhenFalse: false },
  ],
  // Catppuccin Mocha palette used by Codex's default dark theme, softened like Codex status-line accents.
  colors: {
    separator: '#7f849c',
    model: '#f6e3b7',
    session: 'thread',
    project: '#ace0a8',
    gitBranch: '#8fb4ef',
    contextRemaining: 'auto',
    fiveHour: '#e991a9',
    weekly: '#e991a9',
    contextWindow: '#f2b691',
    fastOn: '#c9aaee',
    fastOff: '#7f849c',
    literal: '#cdd6f4',
    env: '#cdd6f4',
  },
  thresholds: {
    warnBelow: 50,
    dangerBelow: 20,
    okColor: '#ace0a8',
    warnColor: '#f6e3b7',
    dangerColor: '#e991a9',
  },
  git: {
    enabled: true,
    timeoutMs: 350,
    detachedPrefix: '@',
  },
  session: {
    idLength: 8,
  },
  model: {
    fallbackEnv: ['ANTHROPIC_MODEL', 'CLAUDE_MODEL'],
    fallback: 'Claude',
  },
  context: {
    // effective: auto-compact window capped by the reported model window.
    // max: reported context_window_size. autoCompact: auto-compact window only.
    windowMode: 'effective',
    fallbackSize: 200000,
  },
  timeouts: {
    stdinMs: 500,
  },
};

let config = clone(DEFAULT_CONFIG);

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  if (Array.isArray(value)) return value.map(clone);
  if (isPlainObject(value)) {
    const result = {};
    for (const [key, item] of Object.entries(value)) result[key] = clone(item);
    return result;
  }
  return value;
}

function mergeConfig(base, override) {
  if (!isPlainObject(override)) return clone(base);
  const result = isPlainObject(base) ? clone(base) : {};
  for (const [key, value] of Object.entries(override)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') continue;
    result[key] = isPlainObject(value) && isPlainObject(result[key])
      ? mergeConfig(result[key], value)
      : clone(value);
  }
  return result;
}

function expandHome(input) {
  const value = String(input || '');
  if (value === '~') return HOME;
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(HOME, value.slice(2));
  return value;
}

function normalizeConfig(loaded) {
  const merged = mergeConfig(DEFAULT_CONFIG, loaded);
  if (!Array.isArray(merged.segments)) merged.segments = clone(DEFAULT_CONFIG.segments);
  merged.segments = merged.segments.filter(segment => isPlainObject(segment) && typeof segment.type === 'string');
  if (!isPlainObject(merged.colors)) merged.colors = clone(DEFAULT_CONFIG.colors);
  if (!isPlainObject(merged.thresholds)) merged.thresholds = clone(DEFAULT_CONFIG.thresholds);
  if (!isPlainObject(merged.git)) merged.git = clone(DEFAULT_CONFIG.git);
  if (!isPlainObject(merged.session)) merged.session = clone(DEFAULT_CONFIG.session);
  if (!isPlainObject(merged.model)) merged.model = clone(DEFAULT_CONFIG.model);
  if (!isPlainObject(merged.context)) merged.context = clone(DEFAULT_CONFIG.context);
  if (!isPlainObject(merged.timeouts)) merged.timeouts = clone(DEFAULT_CONFIG.timeouts);
  return merged;
}

function loadConfig(configPath) {
  const resolved = path.resolve(expandHome(configPath));
  if (!fs.existsSync(resolved)) return normalizeConfig({});
  try {
    const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8').replace(/^\uFEFF/, ''));
    return normalizeConfig(parsed);
  } catch (error) {
    process.stderr.write(`statusline config ignored (${resolved}): ${error.message}\n`);
    return normalizeConfig({});
  }
}

function parseArgs(argv) {
  const options = {
    configPath: process.env.CLAUDE_STATUSLINE_CONFIG || DEFAULT_CONFIG_FILE,
    disabledTypes: new Set(),
    disabledQuotaKeys: new Set(),
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--config' && argv[index + 1]) {
      options.configPath = argv[index + 1];
      index += 1;
    } else if (arg.startsWith('--config=')) {
      options.configPath = arg.slice('--config='.length);
    } else if (arg === '--no-model') {
      options.disabledTypes.add('model');
    } else if (arg === '--no-session') {
      options.disabledTypes.add('session');
    } else if (arg === '--no-project') {
      options.disabledTypes.add('project');
    } else if (arg === '--no-git') {
      options.disabledTypes.add('gitBranch');
    } else if (arg === '--no-context') {
      options.disabledTypes.add('contextRemaining');
      options.disabledTypes.add('contextWindow');
    } else if (arg === '--no-window') {
      options.disabledTypes.add('contextWindow');
    } else if (arg === '--no-5h') {
      options.disabledQuotaKeys.add('five_hour');
    } else if (arg === '--no-week') {
      options.disabledQuotaKeys.add('seven_day');
    } else if (arg === '--no-quota') {
      options.disabledTypes.add('quota');
    } else if (arg === '--no-fast') {
      options.disabledTypes.add('fastMode');
    }
    // --no-mcp, --no-reset-countdown and --bar-width=N are intentionally ignored.
  }

  return options;
}

// Codex falls back to standard 16-color ANSI accents when a terminal lacks truecolor.
const COLOR_CODES = Object.freeze({
  boldWhite: '1;37',
  dim: '2',
  gray: '90',
  red: '31',
  green: '32',
  yellow: '33',
  blue: '34',
  magenta: '35',
  cyan: '36',
  white: '37',
});

// Catppuccin Mocha accent order, matching Codex's deterministic thread_color palette.
const THREAD_PALETTE = Object.freeze([
  '#a6e3a1', '#f5c2e7', '#fab387', '#cba6f7', '#94e2d5', '#89b4fa', '#f9e2af', '#eba0ac',
  '#f38ba8', '#89dceb', '#f2cdcd', '#74c7ec', '#b4befe', '#a6adc8', '#f5e0dc', '#cba6f7',
]);

function colorCode(color) {
  if (color == null || color === '' || color === 'auto') return null;
  if (Number.isInteger(color) && color >= 0 && color <= 255) return `38;5;${color}`;
  const text = String(color).trim();
  if (/^[0-9;]+$/.test(text)) return text;
  const hex = text.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const value = parseInt(hex[1], 16);
    return `38;2;${(value >> 16) & 255};${(value >> 8) & 255};${value & 255}`;
  }
  return COLOR_CODES[text] || COLOR_CODES[text.toLowerCase()] || null;
}

// Reproduces Codex's FNV-1a thread-color assignment from the full session id.
function threadColor(id) {
  const source = String(id || '');
  if (!source) return '#89b4fa';
  let hash = 0xcbf29ce484222325n;
  for (const byte of Buffer.from(source, 'utf8')) {
    hash ^= BigInt(byte);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return THREAD_PALETTE[Number(hash % BigInt(THREAD_PALETTE.length))] || '#89b4fa';
}

function renderBlocks(percent, width, filledChar, emptyChar) {
  const safeWidth = Math.max(1, Math.min(40, Math.floor(finiteNumber(width) || 10)));
  const filled = Math.round(clampPercent(percent) / 100 * safeWidth);
  return filledChar.repeat(filled) + emptyChar.repeat(safeWidth - filled);
}

function paint(color, value) {
  const text = String(value);
  const code = colorCode(color);
  return code == null ? text : `\x1b[${code}m${text}\x1b[0m`;
}

function finiteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function clampPercent(value) {
  return Math.max(0, Math.min(100, value));
}

function sanitizeText(value, maxLength = 120) {
  if (value == null) return '';
  const clean = String(value)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const limit = finiteNumber(maxLength);
  if (limit == null || limit <= 0) return clean;
  const chars = Array.from(clean);
  if (chars.length <= limit) return clean;
  return limit === 1 ? '…' : `${chars.slice(0, Math.floor(limit) - 1).join('')}…`;
}
function parseTokenCount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
  if (typeof value !== 'string') return 0;
  const match = value.trim().replace(/[, _]/g, '').match(/^(\d+(?:\.\d+)?)([kKmM])?$/);
  if (!match) return 0;
  const number = parseFloat(match[1]);
  const unit = match[2]?.toUpperCase();
  const multiplier = unit === 'M' ? 1_000_000 : unit === 'K' ? 1_000 : 1;
  return Number.isFinite(number) && number > 0 ? Math.round(number * multiplier) : 0;
}

function firstTokenCount(...values) {
  for (const value of values) {
    const count = parseTokenCount(value);
    if (count > 0) return count;
  }
  return 0;
}

function currentUsageTokens(contextWindow) {
  const usage = contextWindow?.current_usage;
  if (!usage) return 0;
  return (
    parseTokenCount(usage.input_tokens) +
    parseTokenCount(usage.cache_creation_input_tokens) +
    parseTokenCount(usage.cache_read_input_tokens)
  );
}

function contextRemainingPercent(contextWindow) {
  const remaining = finiteNumber(contextWindow?.remaining_percentage);
  if (remaining != null) return clampPercent(remaining);

  const used = finiteNumber(contextWindow?.used_percentage);
  if (used != null) return clampPercent(100 - used);

  return null;
}

function fmtCtx(tokens) {
  if (tokens >= 1_000_000) {
    const millions = Math.round((tokens / 1_000_000) * 10) / 10;
    return `${Number.isInteger(millions) ? millions.toFixed(0) : millions.toFixed(1)}M`;
  }
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return String(Math.round(tokens));
}

function baseName(directory) {
  const clean = String(directory || '').replace(/[\\/]+$/, '');
  return clean.split(/[\\/]/).pop() || clean;
}

function firstEnv(names) {
  const list = Array.isArray(names) ? names : [names];
  for (const name of list) {
    if (!name) continue;
    const value = process.env[String(name)];
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  return '';
}

function normalizeModel(cc) {
  const fallback = sanitizeText(config.model.fallback, 64) || 'Claude';
  const raw = typeof cc.model === 'string'
    ? cc.model
    : cc.model?.display_name || cc.model?.name || cc.model?.id
      || firstEnv(config.model.fallbackEnv)
      || fallback;

  let model = sanitizeText(raw, 160) || fallback;
  let ctxFromName = 0;

  function extractContext(text) {
    return text.replace(/\[(\d+(?:\.\d+)?)\s*([kKmM])\]$/, (_, number, unit) => {
      if (!ctxFromName) {
        ctxFromName = Math.round(parseFloat(number) * (unit.toUpperCase() === 'M' ? 1_000_000 : 1_000));
      }
      return '';
    });
  }

  model = extractContext(model);
  if (typeof cc.model?.id === 'string') extractContext(sanitizeText(cc.model.id, 160));
  model = model.replace(/-\d{8,}$/, '');
  model = sanitizeText(model, 160) || fallback;

  return {
    name: model,
    effort: sanitizeText(cc.effort?.level, 16),
    ctxFromName,
  };
}

function normalizeContext(cc, ctxFromName) {
  const cw = cc.context_window || {};
  const reportedMax = firstTokenCount(cw.context_window_size, ctxFromName);
  const autoCompact = firstTokenCount(
    process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW,
    process.env.AUTO_COMPACT_WINDOW,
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
  const fallback = firstTokenCount(config.context.fallbackSize) || 200000;
  const mode = String(config.context.windowMode || 'effective').toLowerCase();

  let windowSize;
  if (mode === 'max') {
    windowSize = reportedMax || autoCompact || fallback;
  } else if (mode === 'autocompact' || mode === 'auto-compact') {
    windowSize = autoCompact || reportedMax || fallback;
  } else {
    windowSize = reportedMax > 0
      ? (autoCompact > 0 ? Math.min(autoCompact, reportedMax) : reportedMax)
      : (autoCompact || reportedMax || fallback);
  }

  return {
    windowSize,
    remaining: contextRemainingPercent(cw),
  };
}

function runGit(cwd, args) {
  if (!cwd) return null;
  const timeout = Math.max(50, finiteNumber(config.git.timeoutMs) || 350);
  try {
    return spawnSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      timeout,
      windowsHide: true,
      env: {
        ...process.env,
        GIT_OPTIONAL_LOCKS: '0',
        GIT_TERMINAL_PROMPT: '0',
        LC_ALL: 'C',
      },
    });
  } catch {
    return null;
  }
}

function detectGitBranch(cwd) {
  if (config.git.enabled === false) return '';
  const branchResult = runGit(cwd, ['branch', '--show-current']);
  if (!branchResult || branchResult.status !== 0) return '';

  const branch = sanitizeText(branchResult.stdout, 200);
  if (branch && branch !== 'HEAD') return branch;

  const shaResult = runGit(cwd, ['rev-parse', '--short', 'HEAD']);
  const sha = shaResult && shaResult.status === 0 ? sanitizeText(shaResult.stdout, 24) : '';
  return sha ? `${sanitizeText(config.git.detachedPrefix || '@', 4)}${sha}` : '';
}

function remainingFromRateLimit(limit) {
  if (!isPlainObject(limit)) return null;
  const remaining = finiteNumber(limit.remaining_percentage);
  if (remaining != null) return Math.round(clampPercent(remaining));
  const used = finiteNumber(limit.used_percentage);
  if (used != null) return Math.round(clampPercent(100 - used));
  return null;
}

function nativeQuota(rateLimits) {
  const source = isPlainObject(rateLimits) ? rateLimits : {};
  return {
    five_hour: remainingFromRateLimit(source.five_hour ?? source['5h']),
    seven_day: remainingFromRateLimit(source.seven_day ?? source.weekly ?? source.week),
  };
}

function readStdin(timeoutMs) {
  return new Promise(resolve => {
    let data = '';
    let settled = false;
    let timer = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try { resolve(JSON.parse(data)); } catch { resolve({}); }
    };

    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { data += chunk; });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    timer = setTimeout(finish, Math.max(50, finiteNumber(timeoutMs) || 500));
    timer.unref?.();
  });
}

const DEFAULT_MAX_LENGTH = {
  model: 48,
  session: 32,
  project: 30,
  gitBranch: 48,
};

function normalizeQuotaKey(key) {
  const value = String(key || '').trim().toLowerCase();
  if (['five_hour', 'five-hour', '5h', '5-hour'].includes(value)) return 'five_hour';
  if (['seven_day', 'seven-day', 'weekly', 'week', '7d'].includes(value)) return 'seven_day';
  return value;
}

function defaultQuotaLabel(key) {
  return key === 'seven_day' ? 'weekly' : '5h';
}

function maxLengthFor(segment, fallback = 120) {
  const value = finiteNumber(segment.maxLength);
  if (value != null && value > 0) return Math.floor(value);
  return fallback;
}

function severityColor(remaining, normalColor = 'auto') {
  const thresholds = config.thresholds || {};
  const dangerBelow = finiteNumber(thresholds.dangerBelow) ?? 20;
  const warnBelow = finiteNumber(thresholds.warnBelow) ?? 50;
  if (remaining <= dangerBelow) return thresholds.dangerColor || 'red';
  if (remaining <= warnBelow) return thresholds.warnColor || 'yellow';
  return normalColor === 'auto' || normalColor == null
    ? (thresholds.okColor || 'green')
    : normalColor;
}

function segmentColor(segment, fallbackColor) {
  return segment.color || fallbackColor || config.colors.literal || 'white';
}

function renderSegment(segment, state) {
  const prefix = segment.prefix == null ? '' : String(segment.prefix);
  const suffix = segment.suffix == null ? '' : String(segment.suffix);

  switch (segment.type) {
    case 'model': {
      let text = state.model.name;
      if (segment.showEffort !== false && state.model.effort) {
        const words = text.toLowerCase().split(/[\s/]+/).filter(Boolean);
        if (!words.includes(state.model.effort.toLowerCase())) text += ` ${state.model.effort}`;
      }
      text = sanitizeText(text, maxLengthFor(segment, DEFAULT_MAX_LENGTH.model));
      if (!text) return null;
      return paint(segmentColor(segment, config.colors.model), `${prefix}${text}${suffix}`);
    }

    case 'session': {
      let text = state.sessionName;
      if (!text) {
        const fallback = String(segment.fallback ?? 'sessionId').trim();
        if (/^none$/i.test(fallback)) return null;
        if (/^sessionid$/i.test(fallback)) {
          if (!state.sessionId) return null;
          const idLength = finiteNumber(config.session.idLength);
          text = idLength != null && idLength > 0
            ? state.sessionId.slice(0, Math.floor(idLength))
            : state.sessionId;
        } else {
          text = sanitizeText(fallback, 64);
        }
      }
      text = sanitizeText(text, maxLengthFor(segment, DEFAULT_MAX_LENGTH.session));
      if (!text) return null;
      const sessionColor = segmentColor(segment, config.colors.session);
      return paint(sessionColor === 'thread' ? threadColor(state.sessionId) : sessionColor, `${prefix}${text}${suffix}`);
    }

    case 'project': {
      const text = sanitizeText(state.project, maxLengthFor(segment, DEFAULT_MAX_LENGTH.project));
      if (!text) return null;
      return paint(segmentColor(segment, config.colors.project), `${prefix}${text}${suffix}`);
    }

    case 'gitBranch': {
      const text = sanitizeText(state.gitBranch, maxLengthFor(segment, DEFAULT_MAX_LENGTH.gitBranch));
      if (!text) return null;
      return paint(segmentColor(segment, config.colors.gitBranch), `${prefix}${text}${suffix}`);
    }

    case 'contextRemaining': {
      const remaining = state.context.remaining;
      if (remaining == null) return null;
      const label = sanitizeText(segment.label ?? 'Context', 40);
      const value = Math.round(remaining);
      const valueSuffix = segment.suffix == null ? '% left' : suffix;
      const showBar = segment.bar === true;
      const barPercent = String(segment.fill ?? 'remaining').toLowerCase() === 'used'
        ? 100 - remaining
        : remaining;
      const bar = showBar
        ? renderBlocks(
          barPercent,
          segment.barWidth ?? 10,
          sanitizeText(segment.filledChar ?? '▓', 2),
          sanitizeText(segment.emptyChar ?? '░', 2),
        )
        : '';
      const body = [label, bar, `${value}${valueSuffix}`].filter(Boolean).join(' ');
      const text = sanitizeText(`${prefix}${body}`, maxLengthFor(segment));
      const baseColor = segmentColor(segment, config.colors.contextRemaining || 'auto');
      const color = String(baseColor).toLowerCase() === 'auto'
        ? severityColor(remaining, 'auto')
        : baseColor;
      return paint(color, text);
    }

    case 'quota': {
      const key = normalizeQuotaKey(segment.key);
      const remaining = state.quota?.[key];
      if (remaining == null) return null;
      const label = sanitizeText(segment.label ?? defaultQuotaLabel(key), 40);
      const value = Math.round(remaining);
      const valueSuffix = segment.suffix == null ? '% left' : suffix;
      const core = label ? `${label} ${value}${valueSuffix}` : `${value}${valueSuffix}`;
      const text = sanitizeText(`${prefix}${core}`, maxLengthFor(segment));
      const defaultColor = key === 'seven_day' ? config.colors.weekly : config.colors.fiveHour;
      const baseColor = segmentColor(segment, defaultColor);
      const color = segment.alerts === false
        ? baseColor
        : severityColor(remaining, String(baseColor).toLowerCase() === 'auto' ? 'auto' : baseColor);
      return paint(color, text);
    }

    case 'contextWindow': {
      if (!state.context.windowSize) return null;
      const label = segment.label == null ? '' : `${sanitizeText(segment.label, 30)} `;
      const valueSuffix = segment.suffix == null ? ' window' : suffix;
      const core = `${label}${fmtCtx(state.context.windowSize)}${valueSuffix}`;
      const text = sanitizeText(`${prefix}${core}`, maxLengthFor(segment));
      return paint(segmentColor(segment, config.colors.contextWindow), text);
    }

    case 'fastMode': {
      if (typeof state.fastMode !== 'boolean') return null;
      if (!state.fastMode && segment.showWhenFalse !== true) return null;
      const label = state.fastMode
        ? (segment.trueLabel ?? 'Fast')
        : (segment.falseLabel ?? '');
      const text = sanitizeText(`${prefix}${label ?? ''}${suffix}`, maxLengthFor(segment, 40));
      if (!text) return null;
      const defaultColor = state.fastMode ? config.colors.fastOn : config.colors.fastOff;
      return paint(segmentColor(segment, defaultColor), text);
    }

    case 'literal': {
      const text = sanitizeText(`${prefix}${segment.text ?? ''}${suffix}`, maxLengthFor(segment));
      if (!text) return null;
      return paint(segmentColor(segment, config.colors.literal), text);
    }

    case 'env': {
      const raw = firstEnv(segment.name) || segment.fallback || '';
      if (!raw) return null;
      const label = segment.label == null ? '' : `${sanitizeText(segment.label, 30)} `;
      const text = sanitizeText(`${prefix}${label}${raw}${suffix}`, maxLengthFor(segment));
      if (!text) return null;
      return paint(segmentColor(segment, config.colors.env), text);
    }

    default:
      return null;
  }
}

function renderState(state, segments, options) {
  const parts = [];

  for (const segment of segments) {
    if (!isPlainObject(segment) || segment.enabled === false) continue;
    if (options.disabledTypes.has(segment.type)) continue;

    if (segment.type === 'quota') {
      const key = normalizeQuotaKey(segment.key);
      if (options.disabledQuotaKeys.has(key)) continue;
    }

    const rendered = renderSegment(segment, state);
    if (rendered != null && rendered !== '') parts.push(rendered);
  }

  if (parts.length === 0) return '';
  const separator = String(config.separator ?? ' · ').replace(/[\r\n]/g, ' ');
  return parts.join(paint(config.colors.separator || 'dim', separator));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  config = loadConfig(options.configPath);

  const cc = await readStdin(config.timeouts.stdinMs);
  const workspace = isPlainObject(cc.workspace) ? cc.workspace : {};
  const cwd = String(workspace.current_dir || cc.cwd || process.cwd());
  const projectDir = String(workspace.project_dir || cwd);
  const model = normalizeModel(cc);
  const context = normalizeContext(cc, model.ctxFromName);
  const quota = nativeQuota(cc.rate_limits);

  let gitBranch = '';
  const needsGit = config.segments.some(segment => segment?.type === 'gitBranch')
    && !options.disabledTypes.has('gitBranch');
  if (needsGit && config.git.enabled !== false) {
    gitBranch = detectGitBranch(cwd)
      || sanitizeText(cc.worktree?.branch, 96)
      || sanitizeText(workspace.git_worktree, 96);
  }

  const state = {
    model,
    context,
    sessionName: sanitizeText(cc.session_name, 96),
    sessionId: sanitizeText(cc.session_id, 96),
    project: sanitizeText(baseName(projectDir), 96),
    gitBranch,
    quota,
    fastMode: typeof cc.fast_mode === 'boolean' ? cc.fast_mode : null,
  };

  const line = renderState(state, config.segments, options);
  if (line) {
    console.log(line);
    return;
  }

  const fallback = sanitizeText(config.model.fallback, 64) || 'Claude';
  console.log(paint(config.colors.model || 'boldWhite', fallback));
}

main().catch(() => {
  const fallback = sanitizeText(config.model?.fallback, 64) || 'Claude';
  console.log(paint(config.colors?.model || 'boldWhite', fallback));
});