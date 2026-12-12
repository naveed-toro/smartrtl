const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

test("the build produces a script that parses", () => {
  execFileSync(process.execPath, [path.join(root, "build/bundle.js")], { stdio: "pipe" });
  const built = fs.readFileSync(path.join(root, "dist/claude-ai.js"), "utf8");
  assert.doesNotThrow(() => new Function(built));
  assert.ok(built.includes("SmartRTLDom.start(SmartRTL"), "the adapter goes through the shared engine");
});

test("the manifest reaches claude.ai and nothing else, and asks for no permission", () => {
  assert.strictEqual(manifest.manifest_version, 3);
  assert.strictEqual(manifest.permissions, undefined);
  assert.strictEqual(manifest.host_permissions, undefined);
  assert.strictEqual(manifest.content_scripts.length, 1);
  const cs = manifest.content_scripts[0];
  assert.deepStrictEqual(cs.matches, ["https://claude.ai/*"]);
  assert.strictEqual(cs.world, "MAIN", "window.__bidiStatus() must answer in the page's console");
  for (const file of cs.js) assert.ok(fs.existsSync(path.join(root, file)), file + " exists");
});

test("the adapter is the desktop copy's claude.ai adapter, apart from its header", () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//, "");
  const desktop = fs.readFileSync(path.resolve(root, "../desktop-claude/src/injected/payload.js"), "utf8");
  const ours = fs.readFileSync(path.join(root, "src/claude-ai.js"), "utf8");
  assert.strictEqual(strip(ours.replace(/^\/\* ==== [^\n]*\n/, "")), strip(desktop.replace(/^\/\* ==== [^\n]*\n/, "")));
});
