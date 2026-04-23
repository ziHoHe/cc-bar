# glm-cc-bar

English | [中文](README_ZH.md)

Real-time GLM/ZHIPU quota statusline for [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI.

Displays token usage progress bars and reset countdowns for your GLM Coding Plan — directly in the Claude Code status bar.

## Screenshot

```
glm-5.1[200K]  Context ▓▓▓▓▓░░░░░ 51%  5h ▓▓░░░░░░░░ 20% (resets in 2h 30m)  week ▓▓▓░░░░░░░ 27% (resets in 4d 19h)  MCP ▓░░░░░░░░░ 72/1000 (resets in 27d 19h)
```

Progress bar color changes based on usage:

- <span style="color:green">**▓▓▓▓▓░░░░░ Green**</span> — under 50% (e.g. `5h ▓▓░░░░░░░░ 20%`)
- <span style="color:orange">**▓▓▓▓▓▓▓▓░░ Yellow**</span> — 50% to 80% (e.g. `Context ▓▓▓▓▓▓▓░░░ 72%`)
- <span style="color:red">**▓▓▓▓▓▓▓▓▓▓ Red**</span> — over 80% (e.g. `week ▓▓▓▓▓▓▓▓▓░ 92%`)

## What it shows

| Component | Source | Description |
|---|---|---|
| `model[N]` | Claude Code stdin | Current model name and context window size |
| `Context` | Claude Code stdin | Context window usage percentage |
| `5h` | ZHIPU API | 5-hour rolling token quota (unit=3) |
| `week` | ZHIPU API | Weekly rolling token quota (unit=6) |
| `MCP` | ZHIPU API | Monthly MCP/tool usage quota with count |

## Requirements

- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) installed
- A GLM Coding Plan on [ZHIPU](https://open.bigmodel.cn) or [Z.ai](https://api.z.ai)
- Node.js 18+

## Install

### 1. Get the script

**Option A: git clone**

```bash
git clone https://github.com/ziHoHe/glm-cc-bar.git ~/.claude/scripts/glm-cc-bar
```

**Option B: curl (single file)**

```bash
mkdir -p ~/.claude/scripts/glm-cc-bar && curl -fsSL https://raw.githubusercontent.com/ziHoHe/glm-cc-bar/main/glm-statusline.mjs -o ~/.claude/scripts/glm-cc-bar/glm-statusline.mjs && chmod +x ~/.claude/scripts/glm-cc-bar/glm-statusline.mjs
```

**Option C: Claude Code**

If you already have Claude Code running, paste this sentence into the chat:

> Install the glm-cc-bar statusline from https://github.com/ziHoHe/glm-cc-bar — read AGENT_INSTALL.md in the repo for instructions.

### 2. Configure Claude Code

Add the `statusLine` entry to `~/.claude/settings.json`:

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://open.bigmodel.cn/api/anthropic",
    "ANTHROPIC_AUTH_TOKEN": "your-api-token",
    "ANTHROPIC_MODEL": "glm-5.1"
  },
  "statusLine": {
    "type": "command",
    "command": "node ~/.claude/scripts/glm-cc-bar/glm-statusline.mjs",
    "padding": 0
  }
}
```

The script reads `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` from environment variables — Claude Code automatically injects these from the `env` block in `settings.json`.

### 3. Restart Claude Code

Restart Claude Code to see the status bar at the bottom of your terminal.

## Agent Installation

If you are an AI agent (e.g. Claude Code, Copilot, Cursor) asked by the user to install glm-cc-bar, read [AGENT_INSTALL.md](AGENT_INSTALL.md) for step-by-step instructions.

## Configuration

Pass CLI arguments via the `command` field in `settings.json`:

```json
"command": "node ~/.claude/scripts/glm-statusline.mjs --no-week --bar-width=6"
```

| Argument | Description |
|---|---|
| `--no-context` | Hide context window usage bar |
| `--no-5h` | Hide 5-hour token quota bar |
| `--no-week` | Hide weekly token quota bar |
| `--no-mcp` | Hide MCP monthly usage bar |
| `--no-reset-countdown` | Hide reset countdown timers |
| `--bar-width=N` | Set progress bar width in characters (default: 10) |

All components are shown by default. Use `--no-*` flags to hide specific ones.

**Example:** Only show context and MCP usage with narrower bars:

```json
"command": "node ~/.claude/scripts/glm-statusline.mjs --no-5h --no-week --bar-width=6"
```

Result: `glm-5.1[200K]  Context ▓▓░░░░ 51%  MCP ▓░░░░░ 72/1000`

## How it works

1. **Claude Code** runs the script periodically and passes session data (model name, context window) via stdin JSON
2. The script calls `/api/monitor/usage/quota/limit` to fetch quota data
3. API responses are cached for 60 seconds to avoid rate limiting
4. Output is rendered as a single ANSI-colored line to stdout

### API response structure

The ZHIPU quota API returns:

```json
{
  "limits": [
    { "type": "TOKENS_LIMIT", "unit": 3, "number": 5, "percentage": 20, "nextResetTime": 1776936329664 },
    { "type": "TOKENS_LIMIT", "unit": 6, "number": 1, "percentage": 27, "nextResetTime": 1777341679997 },
    { "type": "TIME_LIMIT",   "unit": 5, "number": 1, "percentage": 7,  "currentValue": 72, "usage": 1000, "nextResetTime": 1779328879972 }
  ],
  "level": "pro"
}
```

| Field | Meaning |
|---|---|
| `unit=3, number=5` | 5-hour rolling token window |
| `unit=6, number=1` | Weekly rolling token window |
| `unit=5, number=1` | Monthly MCP/tool usage window |
| `nextResetTime` | Unix timestamp (ms) when the window resets |
| `percentage` | Usage percentage within the window |

## Supported platforms

| Platform | `ANTHROPIC_BASE_URL` | Status |
|---|---|---|
| ZHIPU (open.bigmodel.cn) | `https://open.bigmodel.cn/api/anthropic` | Full support |
| Z.ai | `https://api.z.ai/api/anthropic` | Full support (same API) |

## Multi-instance

Multiple Claude Code sessions share the same ZHIPU quota cache file. This is safe:

- Each instance reads its own context window from stdin (per-session data, never mixed)
- Quota data is account-level — shared across instances is the correct behavior
- Cache writes are atomic (`writeFileSync`), no corruption risk

## Zero dependencies

This script uses only Node.js built-in modules (`https`, `fs`, `path`, `os`) — no npm install needed.

## License

[MIT](LICENSE)
