# glm-cc-bar

Real-time GLM/ZHIPU quota statusline for [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI.

Displays token usage progress bars and reset countdowns for your GLM Coding Plan — directly in the Claude Code status bar.

## Screenshot

```
glm-5.1[200K]  Context ▓▓▓▓▓░░░░░ 51%  5h ▓▓░░░░░░░░ 20% (resets in 2h 30m)  week ▓▓▓░░░░░░░ 27% (resets in 4d 19h)  MCP ▓░░░░░░░░░ 72/1000 (resets in 27d 19h)
```

Progress bar color changes based on usage:
- **Green** — under 50%
- **Yellow** — 50% to 80%
- **Red** — over 80%

## What it shows

| Component | Source | Description |
|---|---|---|
| `glm-5.1[200K]` | Claude Code stdin | Current model name and context window size |
| `Context` | Claude Code stdin | Context window usage percentage |
| `5h` | ZHIPU API | 5-hour rolling token quota (unit=3) |
| `week` | ZHIPU API | Weekly rolling token quota (unit=6) |
| `MCP` | ZHIPU API | Monthly MCP/tool usage quota with count |

## Requirements

- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) installed
- A GLM Coding Plan on [ZHIPU (open.bigmodel.cn)](https://open.bigmodel.cn) or [Z.ai](https://api.z.ai)
- Node.js 18+

## Install

### 1. Save the script

```bash
mkdir -p ~/.claude/scripts
curl -o ~/.claude/scripts/glm-statusline.mjs https://raw.githubusercontent.com/YOUR_USERNAME/glm-cc-bar/main/glm-statusline.mjs
chmod +x ~/.claude/scripts/glm-statusline.mjs
```

Or clone this repo and copy manually:

```bash
git clone https://github.com/YOUR_USERNAME/glm-cc-bar.git
cp glm-cc-bar/glm-statusline.mjs ~/.claude/scripts/
chmod +x ~/.claude/scripts/glm-statusline.mjs
```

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
    "command": "node ~/.claude/scripts/glm-statusline.mjs",
    "padding": 0
  }
}
```

The script reads `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` from environment variables — Claude Code automatically injects these from the `env` block in `settings.json`.

### 3. Restart Claude Code

Restart Claude Code to see the status bar at the bottom of your terminal.

## How it works

1. **Claude Code** runs the script periodically and passes session data (model name, context window) via stdin JSON
2. The script fetches quota data from the ZHIPU API (`/api/monitor/usage/quota/limit`)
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
| ZHIPU (open.bigmodel.cn) | `https://open.bigmodel.cn/api/anthropic` | Supported |
| Z.ai | `https://api.z.ai/api/anthropic` | Supported (same API) |

## Zero dependencies

This script uses only Node.js built-in modules (`https`, `fs`, `path`, `os`) — no npm install needed.

## License

[MIT](LICENSE)
