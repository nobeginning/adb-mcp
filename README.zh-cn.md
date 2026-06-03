# adb-mcp

> Android Debug Bridge 的 MCP 服务器 — 在 AI 编程助手中直接读取 logcat、导出 UI 层级、列出设备、执行 shell 命令。

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-green.svg)](https://nodejs.org/)

[English](README.md) | 简体中文

## 功能

- **`adb_devices`** — 列出所有连接的 Android 设备（序列号、型号、状态）
- **`adb_dump_ui`** — 导出当前屏幕的 UI 层级为 XML（基于 uiautomator）
- **`adb_shell`** — 在设备上执行任意 shell 命令
- **`adb_logcat`** — 读取 logcat 日志，支持按级别、tag、缓冲区、行数过滤

所有工具自动检测单设备场景，多设备时可通过 serial 参数指定目标。

## 前置要求

- **Node.js** >= 18
- **adb**（Android Debug Bridge）已安装并在 PATH 中

```bash
# macOS
brew install android-platform-tools

# Linux (Debian/Ubuntu)
sudo apt install adb

# Windows / 其他
# 从 https://developer.android.com/tools/releases/platform-tools 下载
```

- Android 设备已开启 USB 调试，并已通过 `adb devices` 授权

## 安装

```bash
# 克隆仓库
git clone https://github.com/nobeginning/adb-mcp.git
cd adb-mcp

# 零依赖，直接用 Node.js 运行
```

## MCP 配置

添加到你的 MCP 客户端配置中：

### OpenCode / Claude Desktop（`opencode.json` 或 `claude_desktop_config.json`）

```json
{
  "mcp": {
    "adb-mcp": {
      "type": "local",
      "command": ["node", "/path/to/adb-mcp/adb-mcp.mjs"],
      "enabled": true
    }
  }
}
```

### 通用 MCP 客户端

```json
{
  "mcpServers": {
    "adb-mcp": {
      "command": "node",
      "args": ["/path/to/adb-mcp/adb-mcp.mjs"]
    }
  }
}
```

## 工具参考

### `adb_devices`

列出所有连接的 Android 设备。

```json
{}
```

**响应示例：**
```
Connected devices (2):
serial: emulator-5554, state: device, model: sdk_gphone64_arm64
serial: R5CT1234ABCD, state: device, model: SM-G990B
```

### `adb_dump_ui`

导出当前屏幕 UI 层级为 XML。

```json
{
  "serial": "R5CT1234ABCD",
  "simplify": true
}
```

返回完整 UI 节点树，适用于：
- 布局分析和调试
- UI 自动化测试
- 查找元素 resource-id 和边界
- 无障碍验证

### `adb_shell`

在设备上执行任意 shell 命令。

```json
{
  "command": "dumpsys battery | grep level"
}
```

### `adb_logcat`

读取设备 logcat 日志，支持灵活过滤。

```json
{
  "level": "E",
  "tag": "AndroidRuntime",
  "lines": 500,
  "buffer": "crash"
}
```

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `serial` | string | 自动 | 设备序列号 |
| `level` | enum | 全部 | `V`、`D`、`I`、`W`、`E`、`F` |
| `tag` | string | 无 | 按日志 tag 过滤 |
| `lines` | number | 200 | 最大返回行数（上限 10,000） |
| `buffer` | enum | `all` | `main`、`system`、`crash`、`events`、`all` |
| `clear` | boolean | false | 读取前清空缓冲区 |

**常用模式：**

```json
// 只看 Error 级别
{ "level": "E" }

// 只看 crash 缓冲区
{ "buffer": "crash", "level": "W" }

// 按应用 tag 过滤
{ "tag": "MyApp", "level": "D" }

// 先清空，再读最近 1000 行
{ "clear": true, "lines": 1000 }
```

## 示例：用 AI 助手调试崩溃

```
用户：我的应用刚才崩了，怎么回事？

助手：让我看看 logcat。

→ adb_logcat({ level: "E", buffer: "crash", lines: 100 })

11-15 14:32:01.123  1234  5678 E AndroidRuntime: FATAL EXCEPTION: main
11-15 14:32:01.123  1234  5678 E AndroidRuntime: java.lang.NullPointerException
    at com.example.MainActivity.onCreate(MainActivity.kt:42)

→ 崩溃是 MainActivity.onCreate 第 42 行的 NullPointerException 导致的。
```

## 工作原理

```
┌─────────────┐   stdio (JSON-RPC)   ┌──────────────┐    adb     ┌──────────┐
│  AI 客户端   │ ◄──────────────────► │  adb-mcp.mjs  │ ◄────────► │  设备     │
│ (OpenCode,   │                      │  (Node.js)    │           │ (Android)│
│  Claude 等)  │                      └──────────────┘           └──────────┘
└─────────────┘
```

- **单文件，零依赖** — 只需 Node.js + adb
- **MCP 协议 2024-11-05**，通过 stdio 传输
- **自动设备检测** — 单设备场景无需配置
- **logcat 仅用 dump 模式** — 适配 request/response 协议，无流泄漏

## 参与贡献

欢迎提交 PR 和 Issue！请注意：

1. 保持零依赖理念
2. 匹配现有代码风格
3. 在 `tools/list` schema 中添加工具描述
4. 使用真机或模拟器进行测试

## 许可证

[Apache 2.0](LICENSE) © 2026 nobeginning
