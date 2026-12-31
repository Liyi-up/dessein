import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const args = process.argv.slice(2);
const name = basename(process.argv[1]);
const reply = value => console.log(JSON.stringify(value));
const span = "每条结论附原话。";
const rewrite = draft => JSON.stringify({ prompt: `${draft}\n${span}`, applied: [{ id: "sharpen.check", span }] });

async function codex() {
  if (args[0] === "login" && args[1] === "status") { console.error("Logged in"); return; }
  assert.equal(args[0], "app-server");
  const threadId = "fixture-thread", turnId = "fixture-turn";
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    if (method === "initialize") {
      assert.equal(params.clientInfo.name, "dessein");
      assert.equal(params.clientInfo.title, "Dessein");
      reply({ id, result: {} });
    }
    else if (method === "initialized") continue;
    else if (method === "thread/start") {
      assert.equal(params.ephemeral, true);
      assert.deepEqual(params.dynamicTools, []);
      assert.equal(params.approvalPolicy, "never");
      assert.equal(params.sandbox, "read-only");
      reply({ id, result: { thread: { id: threadId, ephemeral: true }, model: "fixture",
        isolatedDynamicTools: true, instructionSources: [], approvalPolicy: "never", sandbox: { type: "readOnly", networkAccess: false } } });
    } else {
      assert.equal(method, "turn/start");
      assert.equal(params.threadId, threadId);
      reply({ id, result: { turn: { id: turnId } } });
      await delay(2000);
      reply({ method: "item/completed", params: { threadId, turnId, item: { type: "agentMessage", phase: "final_answer", text: rewrite(params.input[0].text) } } });
      reply({ method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
    }
  }
}

async function claude() {
  const flags = ["--safe-mode", "--tools", "--no-session-persistence", "--strict-mcp-config", "--permission-prompts"];
  if (args[0] === "--help") { console.log(flags.join(" ")); return; }
  if (args[0] === "auth" && args[1] === "status") { reply({ loggedIn: true }); return; }
  assert.ok(args.includes("-p") && flags.every(flag => args.includes(flag)));
  assert.equal(args[args.indexOf("--tools") + 1], "");
  let draft = "";
  process.stdin.setEncoding("utf8");
  for await (const part of process.stdin) draft += part;
  reply({ subtype: "success", is_error: false, result: rewrite(draft), modelUsage: { fixture: {} } });
}

function verify(binary) {
  assert.ok(binary, "请传入启用 verify 特性的 Dessein 验收二进制路径");
  const folder = mkdtempSync(join(tmpdir(), "dessein-test-hosts-"));
  try {
    for (const host of ["codex", "claude", "dsh", "gemini"]) {
      writeFileSync(join(folder, host), `#!${process.execPath}\nimport(${JSON.stringify(import.meta.url)});\n`, { mode: 0o700 });
    }
    const env = { ...process.env, PATH: [folder, dirname(process.execPath), "/usr/bin", "/bin"].join(":") };
    delete env.DESSEIN_VERIFY_ENDPOINT;
    delete env.DESSEIN_VERIFY_MODEL;
    const result = spawnSync(resolve(binary), ["--verify-webview"], { stdio: "inherit", env, timeout: 120_000 });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

if (name === "verify-hosts.mjs") verify(args[0]);
else if (args[0] === "--version") console.log(`${name} test fixture`);
else if (name === "codex") await codex();
else if (name === "claude") await claude();
else throw Error("此模拟宿主仅支持版本探测");
