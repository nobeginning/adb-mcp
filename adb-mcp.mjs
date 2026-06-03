#!/usr/bin/env node
/**
 * ADB MCP Server
 *
 * MCP server for Android Debug Bridge. Provides tools to:
 * - Read device logcat (with level, tag, buffer, and line filters)
 * - Dump UI hierarchy via uiautomator
 * - List connected devices
 * - Execute arbitrary adb shell commands
 *
 * MCP Protocol: 2024-11-05 (stdio transport, JSON-RPC 2.0)
 *
 * Prerequisites: adb must be installed and available on PATH.
 *   macOS:  brew install android-platform-tools
 *   Linux:  sudo apt install adb
 *   Win:    https://developer.android.com/tools/releases/platform-tools
 */

import { execSync } from "node:child_process";
import { createInterface } from "node:readline";

// ─── MCP Protocol Helpers ───────────────────────────────────────────────────

const PROTOCOL_VERSION = "2024-11-05";
const SERVER_INFO = { name: "adb-mcp", version: "1.0.0" };

function startServer() {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    const t = line.trim();
    if (!t) return;
    try { handleMessage(JSON.parse(t)); } catch { /* skip partial */ }
  });
  rl.on("close", () => process.exit(0));
}

function respond(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}
function respondError(id, message, code = -32603) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}
function respondContent(id, content) {
  respond(id, { content });
}

// ─── ADB Helpers ────────────────────────────────────────────────────────────

const ADB_TIMEOUT = 30_000;
const ADB_MAX_BUF = 10 * 1024 * 1024;

function adb(args, serial) {
  const pfx = serial ? ["-s", serial] : [];
  return execSync(["adb", ...pfx, ...args].join(" "), {
    encoding: "utf-8",
    timeout: ADB_TIMEOUT,
    maxBuffer: ADB_MAX_BUF,
  });
}

function checkAdb() {
  try { execSync("adb --version", { encoding: "utf-8", timeout: 5000 }); }
  catch {
    throw new Error(
      "adb not found. Install Android SDK Platform Tools:\n" +
      "  macOS: brew install android-platform-tools\n" +
      "  Linux: sudo apt install adb\n" +
      "  Or download from https://developer.android.com/tools/releases/platform-tools"
    );
  }
}

function listDevices() {
  const out = adb(["devices", "-l"]);
  const devices = [];
  for (const line of out.split("\n").slice(1)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const d = { serial: parts[0], state: parts[1] };
    for (let j = 2; j < parts.length; j++) {
      const [k, v] = parts[j].split(":");
      if (k && v) d[k] = v;
    }
    devices.push(d);
  }
  return devices;
}

function resolveSerial(serial) {
  const all = listDevices();
  const ready = all.filter((d) => d.state === "device");

  if (serial) {
    if (!ready.find((d) => d.serial === serial)) {
      const list = all.map((d) => `${d.serial} (${d.state})`).join(", ");
      throw new Error(`Device ${serial} not found. Available: ${list || "none"}`);
    }
    return serial;
  }
  if (ready.length === 0) throw new Error("No connected Android devices detected.");
  if (ready.length > 1) {
    throw new Error(
      "Multiple devices detected. Specify serial:\n" +
      ready.map((d) => `  ${d.serial}${d.model ? ` (${d.model})` : ""}`).join("\n")
    );
  }
  return ready[0].serial;
}

// ─── Tool Handlers ──────────────────────────────────────────────────────────

const DUMP = "/data/local/tmp/uidump_adb_mcp.xml";

// ── adb_dump_ui ─────────────────────────────────────────────────────────────

function simplifyXml(xml) {
  return xml.replace(
    /\s+(bounds|clickable|long-clickable|checkable|checked|focusable|focused|selected|enabled|scrollable|password|visibility)="[^"]*"/g,
    ""
  );
}

function handleDumpUi(id, args) {
  const { serial: s, simplify = true } = args || {};
  checkAdb();
  const serial = resolveSerial(s);
  adb(["shell", "uiautomator", "dump", DUMP], serial);
  let xml;
  try { xml = adb(["shell", "cat", DUMP], serial); }
  catch { throw new Error("uiautomator dump failed. Ensure device is unlocked, adb is authorized, API >= 18."); }
  finally { try { adb(["shell", "rm", "-f", DUMP], serial); } catch {} }
  if (!xml?.trim()) throw new Error("UI dump returned empty. Screen may be locked or off.");
  respondContent(id, [{ type: "text", text: simplify ? simplifyXml(xml) : xml }]);
}

// ── adb_devices ─────────────────────────────────────────────────────────────

function handleDevices(id) {
  checkAdb();
  const devices = listDevices();
  if (!devices.length) {
    respondContent(id, [{ type: "text", text: "No connected Android devices detected." }]);
    return;
  }
  const lines = devices.map((d) => {
    const p = [`serial: ${d.serial}`, `state: ${d.state}`];
    if (d.model) p.push(`model: ${d.model}`);
    if (d.product) p.push(`product: ${d.product}`);
    return p.join(", ");
  });
  respondContent(id, [{ type: "text", text: `Connected devices (${devices.length}):\n${lines.join("\n")}` }]);
}

// ── adb_shell ───────────────────────────────────────────────────────────────

function handleShell(id, args) {
  const { serial: s, command } = args || {};
  if (!command) throw new Error("A shell command is required");
  checkAdb();
  const serial = resolveSerial(s);
  const out = adb(["shell", command], serial);
  respondContent(id, [{ type: "text", text: out || "(no output)" }]);
}

// ── adb_logcat ──────────────────────────────────────────────────────────────

function handleLogcat(id, args) {
  const {
    serial: s,
    level,
    tag,
    lines = 200,
    buffer = "all",
    clear = false,
  } = args || {};
  checkAdb();
  const serial = resolveSerial(s);

  const cmdParts = ["logcat", "-d"];

  // Clear buffer before reading
  if (clear) {
    try { adb(["logcat", "-c"], serial); } catch {}
  }

  // Output format: brief = <priority>/<tag>(<pid>): <msg>
  cmdParts.push("-v", "brief");

  // Line limit (capped at 10,000)
  cmdParts.push("-t", String(Math.min(lines, 10000)));

  // Buffer selection: main, system, crash, events, or all
  if (buffer && buffer !== "all") {
    cmdParts.push("-b", buffer);
  }

  // Log level + tag filtering, e.g. "ActivityManager:I *:E"
  const filters = [];
  if (tag) {
    const lv = level || "*";
    filters.push(`${tag}:${lv}`);
  }
  if (level && !tag) {
    filters.push(`*:${level}`);
  }
  if (filters.length === 0) {
    filters.push("*:V"); // show all by default
  }
  cmdParts.push(...filters);

  const out = adb(cmdParts, serial);
  respondContent(id, [{ type: "text", text: out || "(logcat: no output)" }]);
}

// ─── Message Router ─────────────────────────────────────────────────────────

function handleMessage(msg) {
  const { id, method, params } = msg;
  try {
    switch (method) {
      case "initialize":
        respond(id, {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        });
        break;

      case "notifications/initialized":
      case "notifications/cancelled":
        break;

      case "tools/list":
        respond(id, {
          tools: [
            {
              name: "adb_devices",
              description:
                "List all Android devices connected via adb (serial, model, state). " +
                "Use this first when multiple devices are connected.",
              inputSchema: {
                type: "object",
                properties: {},
              },
            },
            {
              name: "adb_dump_ui",
              description:
                "Dump the current Android device screen UI hierarchy via adb uiautomator dump. " +
                "Returns the full node tree (class, text, content-desc, resource-id, bounds). " +
                "Useful for layout analysis, UI element discovery, and automation testing.",
              inputSchema: {
                type: "object",
                properties: {
                  serial: {
                    type: "string",
                    description: "Device serial number. Optional for single-device, required for multi-device.",
                  },
                  simplify: {
                    type: "boolean",
                    description: "Simplify output (strip bounds, clickable, etc.). Default: true",
                    default: true,
                  },
                },
              },
            },
            {
              name: "adb_shell",
              description:
                "Execute an arbitrary adb shell command on the connected Android device. " +
                "Use for advanced debugging scenarios.",
              inputSchema: {
                type: "object",
                properties: {
                  command: {
                    type: "string",
                    description: "Shell command to execute",
                  },
                  serial: {
                    type: "string",
                    description: "Device serial number. Optional for single-device, required for multi-device.",
                  },
                },
                required: ["command"],
              },
            },
            {
              name: "adb_logcat",
              description:
                "Read logcat logs from the connected Android device. Uses -d mode (dump and exit). " +
                "Supports filtering by log level, tag, buffer, and configurable line count. " +
                "Returns the last 200 lines by default.",
              inputSchema: {
                type: "object",
                properties: {
                  serial: {
                    type: "string",
                    description: "Device serial number. Optional for single-device, required for multi-device.",
                  },
                  level: {
                    type: "string",
                    enum: ["V", "D", "I", "W", "E", "F"],
                    description:
                      "Minimum log level filter. V=Verbose, D=Debug, I=Info, W=Warn, E=Error, F=Fatal. " +
                      "Omit to show all levels.",
                  },
                  tag: {
                    type: "string",
                    description: "Filter by log tag (e.g. ActivityManager). Omit for no tag filter.",
                  },
                  lines: {
                    type: "number",
                    description: "Maximum number of lines to return. Default: 200, max: 10000.",
                  },
                  buffer: {
                    type: "string",
                    enum: ["main", "system", "crash", "events", "all"],
                    description: "Log buffer to read. Default: all.",
                  },
                  clear: {
                    type: "boolean",
                    description: "Clear logcat buffer before reading (adb logcat -c). Default: false.",
                  },
                },
              },
            },
          ],
        });
        break;

      case "tools/call": {
        const { name, arguments: args } = params || {};
        if (name === "adb_devices") handleDevices(id);
        else if (name === "adb_dump_ui") handleDumpUi(id, args);
        else if (name === "adb_shell") handleShell(id, args);
        else if (name === "adb_logcat") handleLogcat(id, args);
        else respondError(id, `Unknown tool: ${name}`, -32602);
        break;
      }

      default:
        respondError(id, `Unknown method: ${method}`, -32601);
    }
  } catch (err) {
    respondError(id, err.message || String(err));
  }
}

startServer();
