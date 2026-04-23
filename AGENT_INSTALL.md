# Agent Installation Guide

Instructions for AI agents (Claude Code, Copilot, Cursor, etc.) to install glm-cc-bar on behalf of a user.

## Prerequisites

- Node.js 18+
- The user has a GLM Coding Plan on ZHIPU (open.bigmodel.cn) or Z.ai (api.z.ai)
- The user has their API token ready

## Steps

### 1. Download the script

Use curl to download the script:

```bash
mkdir -p ~/.claude/scripts/glm-cc-bar && curl -fsSL https://raw.githubusercontent.com/ziHoHe/glm-cc-bar/main/glm-statusline.mjs -o ~/.claude/scripts/glm-cc-bar/glm-statusline.mjs && chmod +x ~/.claude/scripts/glm-cc-bar/glm-statusline.mjs
```

### 2. Read existing settings

Read `~/.claude/settings.json`. If it does not exist, create it with content `{}`.

### 3. Preserve existing env

If the user already has `env` settings (especially `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN`), **keep them unchanged**. Do not overwrite existing values.

If `ANTHROPIC_BASE_URL` or `ANTHROPIC_AUTH_TOKEN` is missing, ask the user:

- "What is your ZHIPU API token?" (for `ANTHROPIC_AUTH_TOKEN`)
- "Which platform are you using?" (default `ANTHROPIC_BASE_URL` to `https://open.bigmodel.cn/api/anthropic` for ZHIPU, or `https://api.z.ai/api/anthropic` for Z.ai)

### 4. Update settings.json

Merge the following into `~/.claude/settings.json` — keep all existing keys intact:

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://open.bigmodel.cn/api/anthropic",
    "ANTHROPIC_AUTH_TOKEN": "<user's-token>",
    "ANTHROPIC_MODEL": "glm-5.1"
  },
  "statusLine": {
    "type": "command",
    "command": "node ~/.claude/scripts/glm-cc-bar/glm-statusline.mjs",
    "padding": 0
  }
}
```

### 5. Tell the user to restart

Inform the user:

> Installation complete. Please restart Claude Code to see the quota status bar at the bottom of your terminal.

## Troubleshooting

- If the status bar does not appear, check that Node.js 18+ is installed (`node -v`).
- If the quota bars are missing but the model name shows, verify `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` are correct in `~/.claude/settings.json`.
- For customization options (hiding bars, changing width), refer to the README.md Configuration section.
