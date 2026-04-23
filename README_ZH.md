# glm-cc-bar

[English](README.md) | 中文

适用于 [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI 的 GLM/ZHIPU 配额状态栏。

在 Claude Code 底部状态栏实时显示 Token 用量进度条和重置倒计时。

## 效果

```
glm-5.1[200K]  Context ▓▓▓▓▓░░░░░ 51%  5h ▓▓░░░░░░░░ 20% (resets in 2h 30m)  week ▓▓▓░░░░░░░ 27% (resets in 4d 19h)  MCP ▓░░░░░░░░░ 72/1000 (resets in 27d 19h)
```

进度条颜色根据用量自动变化：

- <span style="color:green">**▓▓▓▓▓░░░░░ 绿色**</span> — 低于 50%（如 `5h ▓▓░░░░░░░░ 20%`）
- <span style="color:orange">**▓▓▓▓▓▓▓▓░░ 黄色**</span> — 50% ~ 80%（如 `Context ▓▓▓▓▓▓▓░░░ 72%`）
- <span style="color:red">**▓▓▓▓▓▓▓▓▓▓ 红色**</span> — 超过 80%（如 `week ▓▓▓▓▓▓▓▓▓░ 92%`）

## 显示内容

| 组件 | 数据来源 | 说明 |
|---|---|---|
| `模型名[N]` | Claude Code stdin | 当前模型名称和上下文窗口大小 |
| `Context` | Claude Code stdin | 上下文窗口用量百分比 |
| `5h` | ZHIPU API | 5 小时滚动 Token 配额 (unit=3) |
| `week` | ZHIPU API | 周滚动 Token 配额 (unit=6) |
| `MCP` | ZHIPU API | 月度 MCP/工具调用配额及用量 |

## 环境要求

- 已安装 [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code)
- [智谱开放平台](https://open.bigmodel.cn) 或 [Z.ai](https://api.z.ai) 的 GLM Coding Plan
- Node.js 18+

## 安装

### 1. 获取脚本

**方式 A：git clone**

```bash
git clone https://github.com/ziHoHe/glm-cc-bar.git ~/.claude/scripts/glm-cc-bar
```

**方式 B：curl（单文件下载）**

```bash
mkdir -p ~/.claude/scripts/glm-cc-bar && curl -fsSL https://raw.githubusercontent.com/ziHoHe/glm-cc-bar/main/glm-statusline.mjs -o ~/.claude/scripts/glm-cc-bar/glm-statusline.mjs && chmod +x ~/.claude/scripts/glm-cc-bar/glm-statusline.mjs
```

**方式 C：Claude Code**

如果你已经在使用 Claude Code，直接把这句话粘贴到对话中：

> Install the glm-cc-bar statusline from https://github.com/ziHoHe/glm-cc-bar — read AGENT_INSTALL.md in the repo for instructions.

### 2. 配置 Claude Code

在 `~/.claude/settings.json` 中添加 `statusLine` 配置：

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://open.bigmodel.cn/api/anthropic",
    "ANTHROPIC_AUTH_TOKEN": "你的 API Token",
    "ANTHROPIC_MODEL": "glm-5.1"
  },
  "statusLine": {
    "type": "command",
    "command": "node ~/.claude/scripts/glm-cc-bar/glm-statusline.mjs",
    "padding": 0
  }
}
```

脚本通过 `ANTHROPIC_BASE_URL` 和 `ANTHROPIC_AUTH_TOKEN` 环境变量识别平台，Claude Code 会自动从 `settings.json` 的 `env` 配置注入这些变量。

### 3. 重启 Claude Code

重启 Claude Code 即可在终端底部看到状态栏。

## Agent 安装指南

如果你是 AI Agent（如 Claude Code、Copilot、Cursor），需要为用户安装 glm-cc-bar，请阅读 [AGENT_INSTALL.md](AGENT_INSTALL.md) 获取详细步骤。

## 配置项

通过在 `settings.json` 的 `command` 中传入 CLI 参数自定义显示：

```json
"command": "node ~/.claude/scripts/glm-statusline.mjs --no-week --bar-width=6"
```

| 参数 | 说明 |
|---|---|
| `--no-context` | 隐藏上下文窗口用量条 |
| `--no-5h` | 隐藏 5 小时 Token 配额条 |
| `--no-week` | 隐藏周 Token 配额条 |
| `--no-mcp` | 隐藏 MCP 月用量条 |
| `--no-reset-countdown` | 隐藏重置倒计时 |
| `--bar-width=N` | 进度条宽度（字符数，默认 10） |

所有组件默认显示，使用 `--no-*` 参数隐藏指定组件。

**示例：** 仅显示上下文和 MCP 用量，进度条宽度 6：

```json
"command": "node ~/.claude/scripts/glm-statusline.mjs --no-5h --no-week --bar-width=6"
```

效果：`glm-5.1[200K]  Context ▓▓░░░░ 51%  MCP ▓░░░░░ 72/1000`

## 工作原理

1. **Claude Code** 周期性执行脚本，通过 stdin JSON 传入会话数据（模型名称、上下文窗口）
2. 脚本调用 `/api/monitor/usage/quota/limit` 获取配额数据
3. API 响应缓存 60 秒，避免频繁请求
4. 输出为单行 ANSI 彩色文本

### API 响应结构

ZHIPU 配额 API 返回：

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

| 字段 | 含义 |
|---|---|
| `unit=3, number=5` | 5 小时滚动 Token 窗口 |
| `unit=6, number=1` | 周滚动 Token 窗口 |
| `unit=5, number=1` | 月度 MCP/工具调用窗口 |
| `nextResetTime` | 窗口重置时间（Unix 毫秒时间戳） |
| `percentage` | 窗口内用量百分比 |

## 支持平台

| 平台 | `ANTHROPIC_BASE_URL` | 状态 |
|---|---|---|
| 智谱开放平台 (open.bigmodel.cn) | `https://open.bigmodel.cn/api/anthropic` | 完整支持 |
| Z.ai | `https://api.z.ai/api/anthropic` | 完整支持（相同 API） |

## 多实例

多个 Claude Code 会话共享同一个 ZHIPU 配额缓存文件，这是安全的：

- 每个实例从各自的 stdin 读取上下文窗口数据（会话级别，互不干扰）
- 配额数据是账号级别的，多实例共享显示相同值是正确行为
- 缓存写入是原子操作（`writeFileSync`），不会损坏

## 零依赖

脚本仅使用 Node.js 内置模块（`https`、`fs`、`path`、`os`），无需 npm install。

## 许可证

[MIT](LICENSE)
