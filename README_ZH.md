# cc-bar

为 [Claude Code](https://code.claude.com/docs/en/statusline) 提供更紧凑、与模型提供商无关的状态栏，视觉风格参考 Codex CLI。

[English](README.md) | 中文

```text
Claude Opus xhigh · cc-bar · main · Context ▓▓▓▓▓▓▓▓░░ 82% left · 5h 74% left · weekly 61% left · 500K window
```

旧版 GLM/ZHIPU 实现保存在 [`glm-cc-bar`](../../tree/glm-cc-bar) 分支。

## 特性

- 只使用 Claude Code 通过 stdin 传入的 JSON。
- 不请求任何模型提供商接口，不读取 Token，无遥测，无第三方依赖。
- 显示模型与推理强度、项目名、Git 分支、上下文、Claude Code 原生额度、窗口大小以及 Fast 模式；仅当 Claude Code 提供 `session_name` 时才额外显示可读的会话标题。
- 某个字段没有数据时直接省略，不显示占位符或过期的额度。
- 使用参考 Codex CLI 默认深色主题设计的柔和 Catppuccin Mocha 配色；支持真彩色的终端使用 RGB 颜色，16 色终端可回退到标准 ANSI 颜色。
- 当存在会话标题时，根据完整 session id 生成稳定颜色，对应 Codex 的 thread color。
- 上下文显示为 10 格 `▓░` 长度条，填充表示剩余上下文，并随剩余量从绿色变为奶油黄、再变为玫瑰红。
- 默认不显示 `Standard`，只有启用 Fast 模式时才在末尾显示 `Fast`。
- 字段顺序、标签、颜色、阈值、截断长度和超时都可以通过 JSON 配置。

## 环境要求

- 支持自定义 `statusLine` 的 Claude Code
- Node.js 18 或更高版本
- Git（可选，仅用于显示分支）

## 安装

克隆仓库：

```bash
git clone https://github.com/ziHoHe/cc-bar.git ~/.claude/scripts/cc-bar
```

在 `~/.claude/settings.json` 中添加以下配置，并保留原有配置：

```json
{
  "statusLine": {
    "type": "command",
    "command": "node ~/.claude/scripts/cc-bar/statusline.mjs",
    "padding": 0
  }
}
```

重新启动 Claude Code，或开始一个新会话。

## 配置

默认配置位于 [`statusline.config.json`](statusline.config.json)。脚本按以下顺序读取配置：

1. `--config=<path>`
2. `CLAUDE_STATUSLINE_CONFIG`
3. 脚本同目录下的 `statusline.config.json`

### 字段类型

`segments` 数组决定字段顺序和是否显示。每个字段可以设置 `enabled`、`color`、`prefix`、`suffix` 和 `maxLength`。

| 类型 | 用途 |
|---|---|
| `model` | 模型名称与推理强度 |
| `session` | 可选的 `session_name`；没有可读标题时整段省略，默认不回退显示数字 `session_id` |
| `project` | 项目目录名 |
| `gitBranch` | 当前分支，分离 HEAD 时显示短提交号 |
| `contextRemaining` | 剩余上下文百分比和可选长度条 |
| `quota` | Claude Code 原生额度窗口（`five_hour` 或 `seven_day`） |
| `contextWindow` | 上下文窗口大小 |
| `fastMode` | Fast 模式标识，默认在关闭时隐藏 |
| `literal` | 固定文本 |
| `env` | 读取环境变量 |

上下文长度条通过 `bar: true` 开启，可设置 `barWidth` 以及 `fill: "remaining"` 或 `fill: "used"`。颜色阈值位于 `thresholds`。

### 命令行参数

```text
--no-model --no-session --no-project --no-git --no-context --no-window --no-fast
--no-5h --no-week --no-quota --config=<path>
```

## 隐私

脚本只读取 Claude Code 的 stdin 数据，并执行只读的本地 `git` 查询。它不会读取 API Token，不会访问外部服务，不会发送遥测信息，也不会写入文件。个人覆盖配置应放在仓库之外，例如通过 `CLAUDE_STATUSLINE_CONFIG` 指定。

## 设计说明

状态栏的布局和配色参考了 Codex CLI 原生状态栏：使用 ` · ` 分隔符、按字段类别选用主题强调色、不使用粗体，并根据 session id 生成稳定的会话颜色。色值来自 Catppuccin Mocha，并按 Codex 深色主题的处理方式做了柔化。

## 许可

MIT，详见 [LICENSE](LICENSE)。