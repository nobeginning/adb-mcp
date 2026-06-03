# adb-mcp

> MCP server for Android Debug Bridge — read logcat, dump UI hierarchy, list devices, and execute shell commands from your AI coding assistant.

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-green.svg)](https://nodejs.org/)

English | [简体中文](README.zh-cn.md)

## Features

- **`adb_devices`** — List all connected Android devices with serial, model, and state
- **`adb_dump_ui`** — Dump the current screen's UI hierarchy as XML (via uiautomator)
- **`adb_shell`** — Execute arbitrary shell commands on the device
- **`adb_logcat`** — Read logcat logs with level, tag, buffer, and line count filtering

All tools auto-detect single devices and support multi-device selection via serial parameter.

## Prerequisites

- **Node.js** >= 18
- **adb** (Android Debug Bridge) installed and on `PATH`

```bash
# macOS
brew install android-platform-tools

# Linux (Debian/Ubuntu)
sudo apt install adb

# Windows / other
# Download from https://developer.android.com/tools/releases/platform-tools
```

- USB debugging enabled on your Android device, and authorized via `adb devices`

## Installation

```bash
# Clone the repo
git clone https://github.com/nobeginning/adb-mcp.git
cd adb-mcp

# No dependencies required — runs directly with Node.js
```

## MCP Configuration

Add to your MCP client config:

### OpenCode / Claude Desktop (`opencode.json` or `claude_desktop_config.json`)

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

### Generic MCP Client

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

## Tools Reference

### `adb_devices`

List all connected Android devices.

```json
{}
```

**Response:**
```
Connected devices (2):
serial: emulator-5554, state: device, model: sdk_gphone64_arm64
serial: R5CT1234ABCD, state: device, model: SM-G990B
```

### `adb_dump_ui`

Dump the current screen UI hierarchy as XML.

```json
{
  "serial": "R5CT1234ABCD",
  "simplify": true
}
```

Returns the full UI node tree, useful for:
- Layout analysis and debugging
- UI automation testing
- Finding element resource-ids and bounds
- Accessibility validation

### `adb_shell`

Execute any shell command on the device.

```json
{
  "command": "dumpsys battery | grep level"
}
```

### `adb_logcat`

Read device logcat logs with flexible filtering.

```json
{
  "level": "E",
  "tag": "AndroidRuntime",
  "lines": 500,
  "buffer": "crash"
}
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `serial` | string | auto | Device serial number |
| `level` | enum | (all) | `V`, `D`, `I`, `W`, `E`, `F` |
| `tag` | string | (none) | Filter by log tag |
| `lines` | number | 200 | Max lines (capped at 10,000) |
| `buffer` | enum | `all` | `main`, `system`, `crash`, `events`, `all` |
| `clear` | boolean | false | Clear buffer before reading |

**Common patterns:**

```json
// Show only errors
{ "level": "E" }

// Crash buffer only
{ "buffer": "crash", "level": "W" }

// Specific app tag
{ "tag": "MyApp", "level": "D" }

// Clear first, then read last 1000
{ "clear": true, "lines": 1000 }
```

## Example: Debugging a crash with your AI assistant

```
User: My app just crashed. What happened?

Assistant: Let me check the logcat.

→ adb_logcat({ level: "E", buffer: "crash", lines: 100 })

11-15 14:32:01.123  1234  5678 E AndroidRuntime: FATAL EXCEPTION: main
11-15 14:32:01.123  1234  5678 E AndroidRuntime: java.lang.NullPointerException
    at com.example.MainActivity.onCreate(MainActivity.kt:42)

→ The crash is a NullPointerException in MainActivity.onCreate at line 42.
```

## How It Works

```
┌─────────────┐     stdio (JSON-RPC)     ┌──────────────┐     adb     ┌──────────┐
│  AI Client   │ ◄──────────────────────► │  adb-mcp.mjs  │ ◄─────────► │  Device   │
│ (OpenCode,   │                          │  (Node.js)    │            │ (Android) │
│  Claude, etc)│                          └──────────────┘            └──────────┘
└─────────────┘
```

- **Single file, zero dependencies** — just Node.js + adb
- **MCP protocol 2024-11-05** over stdio transport
- **Auto device detection** — no config needed for single-device setups
- **Dump mode only** for logcat — safe for request/response protocol (no streaming leaks)

## Contributing

PRs and issues welcome! Please:

1. Keep the zero-dependency philosophy
2. Match the existing code style
3. Add tool descriptions in the `tools/list` schema
4. Test with a real Android device or emulator

## License

[Apache 2.0](LICENSE) © 2026 nobeginning
