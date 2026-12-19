# cc-bar

A compact, provider-agnostic status line for [Claude Code](https://code.claude.com/docs/en/statusline), styled after the Codex CLI status bar.

English | [中文](README_ZH.md)

```text
Claude Opus xhigh · cc-bar · main · Context ▓▓▓▓▓▓▓▓░░ 82% left · 5h 74% left · weekly 61% left · 500K window
```

The legacy GLM/ZHIPU implementation is preserved on the [`glm-cc-bar`](../../tree/glm-cc-bar) branch.

## Features

- Uses only the JSON that Claude Code sends to status line commands on stdin.
- No provider API calls, tokens, telemetry, or external dependencies.
- Shows model and reasoning effort, project, Git branch, context, native rate limits, context window size, and Fast mode when Claude Code provides them. An optional session title is shown only when `session_name` is present.
- Hides unavailable values instead of displaying placeholders or stale quota data.
- Uses a restrained Catppuccin Mocha palette modeled after Codex CLI's default dark theme. Truecolor terminals receive the softened RGB accents; 16-color terminals can fall back to standard ANSI colors.
- When present, session names receive a stable color derived from the full session id, matching Codex's thread-color approach.
- Context uses a 10-cell `▓░` bar that represents remaining context and shifts from green to cream to rose as context gets low.
- `Standard` is intentionally omitted. `Fast` is appended only while fast mode is enabled.
- Layout, labels, colors, thresholds, truncation, and timeouts are configurable in JSON.

## Requirements

- Claude Code with custom `statusLine` support
- Node.js 18 or newer
- Git (optional; needed only for the repository branch field)

## Install

Clone the repository:

```bash
git clone https://github.com/ziHoHe/cc-bar.git ~/.claude/scripts/cc-bar
```

Add this to `~/.claude/settings.json`, preserving any existing settings:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node ~/.claude/scripts/cc-bar/statusline.mjs",
    "padding": 0
  }
}
```

Restart Claude Code or start a new session.

## Configuration

The default configuration lives in [`statusline.config.json`](statusline.config.json). The script reads configuration in this order:

1. `--config=<path>`
2. `CLAUDE_STATUSLINE_CONFIG`
3. `statusline.config.json` beside the script

### Segments

The `segments` array controls order and visibility. Each entry can include `enabled`, `color`, `prefix`, `suffix`, and `maxLength`.

| Type | Purpose |
|---|---|
| `model` | Model display name and reasoning effort |
| `session` | Optional `session_name`; omitted when no name is available, so numeric `session_id` values are not displayed by default |
| `project` | Project directory name |
| `gitBranch` | Current branch, or a short detached HEAD hash |
| `contextRemaining` | Remaining context percentage and optional progress bar |
| `quota` | Native Claude Code rate-limit window (`five_hour` or `seven_day`) |
| `contextWindow` | Context window size |
| `fastMode` | Fast-mode indicator; hidden when false by default |
| `literal` | Fixed text |
| `env` | Value from an environment variable |

For the context segment, set `bar` to `true`, choose `barWidth`, and select `fill: "remaining"` or `fill: "used"`. The thresholds live in `thresholds`.

### CLI flags

```text
--no-model --no-session --no-project --no-git --no-context --no-window --no-fast
--no-5h --no-week --no-quota --config=<path>
```

## Privacy

The script reads Claude Code's stdin payload and runs a read-only local `git` command. It does not read API tokens, contact external services, send analytics, or write files. Keep personal overrides outside the repository, for example with `CLAUDE_STATUSLINE_CONFIG`.

## Design notes

The visual treatment was informed by Codex CLI's native status line: ` · ` separators, category-based theme accents, no bold mode, and deterministic session colors. The palette is derived from Catppuccin Mocha and softened to match Codex's dark-theme accents.

## License

MIT. See [LICENSE](LICENSE).