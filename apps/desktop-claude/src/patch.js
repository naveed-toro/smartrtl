/**
 * Makes a copy of the installed Claude desktop app that sets the direction of its text.
 *
 * The installed app is never touched: it stays signed, and Windows keeps updating it. This
 * copies it into %LOCALAPPDATA%\SmartRTL\claude\<version>.r<revision>, and in the copy only:
 *
 *   1. puts hook.js and the payload beside the app's own entry, and loads the hook first;
 *   2. turns off the one switch (the asar integrity check) that would refuse a changed app;
 *   3. writes beside claude.exe the copy's own icon - Claude's, marked in its corner
 *      (packages/mark).
 *
 * Nothing else is changed - no certificate, no admin rights, no other file. A Start menu
 * shortcut "Claude (SmartRTL)" runs launch.ps1. The update worker prepares a new copy beside
 * the running version and retires old copies after the prepared version is launched.
 * uninstall.js takes all of it away.
 *
 *   node src/patch.js [--force]
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const asar = require("@electron/asar");
const { flipFuses, FuseVersion, FuseV1Options } = require("@electron/fuses");
const { writeMarkedIcon } = require("../../../packages/mark/src/icon.js");

const SMART_HOME = process.env.SMARTRTL_HOME || path.join(process.env.LOCALAPPDATA, "SmartRTL");
const COPIES = path.join(SMART_HOME, "claude");
const MARKER = "smartrtl-patched.json";
// A revision gets its own directory so preparing it cannot replace a running executable.
// 7 restores Claude's native Quick Entry tray click. 8 leaves this computer's tools to the installed Claude.
// 9 gives a new pin of the copy's button the headless start.
const PATCH_REVISION = 9;
const ICON = "smartrtl-icon";   // .png for the windows, .ico for the shortcut and a pin
const HOOK_LINE = 'require("./smartrtl-hook.js");';
const APP_ROOT = path.resolve(__dirname, "..");
const LAUNCH_ARGS = `-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${path.join(APP_ROOT, "src", "launch.ps1")}"`;
// With Windows Terminal as the default terminal, "-WindowStyle Hidden" still puts a console on the
// taskbar while the launcher runs. Under conhost --headless PowerShell gets no window at all.
const LAUNCH = `--headless powershell.exe ${LAUNCH_ARGS}`;

function requireWithin(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
    throw new Error("Refusing a filesystem operation outside its SmartRTL directory");
  }
}

function installed() {
  const suppliedIndex = process.argv.indexOf("--package-info");
  if (suppliedIndex >= 0) {
    const supplied = JSON.parse(fs.readFileSync(process.argv[suppliedIndex + 1], "utf8"));
    const version = supplied.Version;
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(version)) throw new Error("Invalid Claude package version");
    const expectedParent = path.join(process.env.ProgramFiles, "WindowsApps");
    const location = path.resolve(supplied.InstallLocation);
    if (path.dirname(location).toLowerCase() !== expectedParent.toLowerCase() ||
        !new RegExp("^Claude_" + version.replace(/\./g,"\\.") + "_(x64|arm64)__pzs8sxrjxfjjc$", "i").test(path.basename(location))) {
      throw new Error("The supplied source is not the installed Claude package directory");
    }
    return {Version: version, InstallLocation: location};
  }
  const out = execFileSync("powershell.exe", ["-NoProfile", "-Command",
    "Get-AppxPackage -Name Claude -ErrorAction Stop | Sort-Object Version -Descending | Select-Object -First 1 Version, InstallLocation | ConvertTo-Json -Compress"],
    { encoding: "utf8" }).trim();
  if (!out) throw new Error("The Claude desktop app is not installed.");
  return JSON.parse(out);
}

function isReady(target, version) {
  try {
    const marker = JSON.parse(fs.readFileSync(path.join(target, MARKER), "utf8"));
    return marker.version === version && marker.patchRevision === PATCH_REVISION &&
      fs.existsSync(path.join(target, "claude.exe")) && fs.existsSync(path.join(target, "resources", "app.asar"));
  } catch { return false; }
}

function selectCopy(target) {
  const pointer = path.join(COPIES, "ready-copy.txt");
  const name = path.basename(target);
  if (fs.existsSync(pointer) && fs.readFileSync(pointer, "utf8").trim() === name) return;
  fs.writeFileSync(pointer + ".tmp", name);
  fs.renameSync(pointer + ".tmp", pointer);
}

async function main() {
  const force = process.argv.includes("--force");
  const prepare = process.argv.includes("--prepare");
  const { Version: version, InstallLocation: location } = installed();
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(version)) throw new Error("Invalid installed Claude package version");
  const source = path.join(location, "app");
  const target = path.join(COPIES, version + ".r" + PATCH_REVISION);

  if (!force && isReady(target, version)) {
    selectCopy(target);
    console.log(`Claude ${version} is already copied and patched: ${target}`);
    if (!prepare) shortcut(target);
    const launched = process.argv.indexOf("--launched-copy");
    if (launched >= 0 && process.argv[launched + 1] === path.basename(target)) removeOtherCopies(COPIES, target);
    return;
  }

  const building = target + ".building";
  // A completed stage can survive a stopped worker or a temporarily locked directory.
  if (force || !isReady(building, version)) await buildCopy(building, source, version);

  let previous;
  if (fs.existsSync(target)) {
    requireWithin(COPIES, target);
    previous = target + ".old-" + Date.now();
    try { fs.renameSync(target, previous); }
    catch (e) {
      throw new Error("Claude (SmartRTL) could not replace its copy.\n" +
        `The new copy is ready in ${building} (${e.code || e.message}).`);
    }
  }
  try { fs.renameSync(building, target); }
  catch (e) { if (previous) fs.renameSync(previous, target); throw e; }
  selectCopy(target);
  if (prepare) {
    keepIcon(target);
  } else {
    shortcut(target);
    removeOtherCopies(COPIES, target);
  }
  console.log(`done: ${target}`);
}

async function buildCopy(building, source, version) {
  execFileSync(process.execPath, [path.join(APP_ROOT, "build/bundle-payload.js")], { stdio: "inherit" });
  requireWithin(COPIES, building);
  fs.rmSync(building, { recursive: true, force: true });
  console.log(`copying Claude ${version} ...`);
  fs.cpSync(source, building, { recursive: true });

  // 2. the hook, inside the copy's archive
  const archive = path.join(building, "resources", "app.asar");
  const scratchRoot = process.env.SMARTRTL_BUILD_TMP || os.tmpdir();
  fs.mkdirSync(scratchRoot, { recursive: true });
  const work = fs.mkdtempSync(path.join(scratchRoot, "smartrtl-asar-"));
  try {
    asar.extractAll(archive, work);
    const main = JSON.parse(fs.readFileSync(path.join(work, "package.json"), "utf8")).main;
    const entry = path.join(work, main);
    const code = fs.readFileSync(entry, "utf8");
    if (code.includes(HOOK_LINE)) throw new Error("the entry already loads the hook - is this an already patched app?");
    fs.copyFileSync(path.join(APP_ROOT, "src/hook.js"), path.join(path.dirname(entry), "smartrtl-hook.js"));
    fs.copyFileSync(path.join(APP_ROOT, "dist/payload.js"), path.join(path.dirname(entry), "smartrtl-payload.js"));
    // first thing the entry does, after its own "use strict"
    const strict = code.match(/^\s*"use strict";/);
    fs.writeFileSync(entry, strict ? strict[0] + HOOK_LINE + code.slice(strict[0].length) : HOOK_LINE + code);

    // the same six native files stay outside the archive, as they were
    requireWithin(building, archive);
    fs.rmSync(archive, { force: true });
    fs.rmSync(archive + ".unpacked", { recursive: true, force: true });
    await asar.createPackageWithOptions(work, archive, { unpack: "*.{node,dll,exe}" });
  } finally {
    requireWithin(scratchRoot, work);
    fs.rmSync(work, { recursive: true, force: true });
  }

  // 3. the one switch
  await flipFuses(path.join(building, "claude.exe"), {
    version: FuseVersion.V1,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
  });

  // 4. the copy's own icon. Without it the copy works the same, only unmarked on the taskbar.
  try {
    writeMarkedIcon(path.join(building, "claude.exe"), path.join(building, ICON));
  } catch (e) {
    console.warn(`no marked icon (${e.message}); the copy keeps Claude's`);
  }

  fs.writeFileSync(path.join(building, MARKER), JSON.stringify({
    version, from: source, patchedAt: new Date().toISOString(), patchRevision: PATCH_REVISION,
    relaunch: `conhost.exe ${LAUNCH}`,
    maintenance: path.join(APP_ROOT, "src", "update-copy.ps1"),
  }, null, 1));
}

// Automatic maintenance prunes after the new copy has actually been launched. Windows
// can rename a running program's directory, but cannot delete the executable.
function removeOtherCopies(copies, keep) {
  for (const entry of fs.readdirSync(copies, { withFileTypes: true })) {
    const dir = path.join(copies, entry.name);
    if (!entry.isDirectory() || dir === keep ||
        !/^\d+\.\d+\.\d+\.\d+(?:\.r\d+)?(?:\.old-\d+)?(?:\.removing)?$/.test(entry.name)) continue;
    const doomed = entry.name.endsWith(".removing") ? dir : dir + ".removing";
    requireWithin(copies, doomed);
    try {
      fs.rmSync(path.join(dir, "claude.exe"), { force: true });
      if (doomed !== dir) fs.renameSync(dir, doomed);
      fs.rmSync(doomed, { recursive: true, force: true });
      console.log(`removed the old copy ${entry.name}`);
    } catch (e) {
      console.warn(`kept the old copy ${entry.name} for the next rebuild (${e.code || e.message})`);
    }
  }
}

// The icon of the shortcut and of a pin is kept beside the copies, not inside one: the copy it
// came from is removed after the next Claude update, and a pin still pointing into it shows a
// blank button.
function keepIcon(target) {
  const marked = path.join(target, ICON + ".ico");
  if (!fs.existsSync(marked)) return path.join(target, "claude.exe");
  const kept = path.join(path.dirname(target), ICON + ".ico");
  try {
    fs.copyFileSync(marked, kept);
    return kept;
  } catch (e) {
    return marked;
  }
}

// Start menu: "Claude (SmartRTL)" runs launch.ps1 to activate the ready copy. Windows keeps shortcuts of its own for the
// copy's taskbar button - a pin, and the one it saves when the copy is opened - and does not
// follow this one when it changes: those are pointed at the kept icon and the headless start too.
function shortcut(target) {
  const q = (s) => s.replace(/'/g, "''");
  const link = path.join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Claude (SmartRTL).lnk");
  const pinned = path.join(process.env.APPDATA, "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned");
  const icon = `'${q(keepIcon(target))},0'`;
  execFileSync("powershell.exe", ["-NoProfile", "-Command",
    `$shell=New-Object -ComObject WScript.Shell;$s=$shell.CreateShortcut('${q(link)}');` +
    `$s.TargetPath='conhost.exe';$s.Arguments='${q(LAUNCH)}';$s.WindowStyle=7;` +
    `$s.WorkingDirectory='${q(APP_ROOT)}';$s.IconLocation=${icon};$s.Save();` +
    `$app=New-Object -ComObject Shell.Application;` +
    `Get-ChildItem -LiteralPath '${q(pinned)}' -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {` +
    `if ($app.Namespace($_.DirectoryName).ParseName($_.Name).ExtendedProperty('System.AppUserModel.ID') -eq 'SmartRTL.Claude') {` +
    `$p=$shell.CreateShortcut($_.FullName);$c=$p.IconLocation -ne ${icon};$p.IconLocation=${icon};` +
    `if ($p.TargetPath -notlike '*\\conhost.exe') {$p.TargetPath='conhost.exe';$p.Arguments='${q(LAUNCH)}';$c=$true};` +
    `if ($c) {$p.Save()}}}`]);
  console.log(`shortcut: ${link}`);
}

// Direct installs, background checks and the first launch share the worker's OS mutex.
function install() {
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "update-copy.ps1"),
    "-Install", "-NodePath", process.execPath];
  if (process.argv.includes("--force")) args.push("-ForceBuild");
  const index = process.argv.indexOf("--package-info");
  if (index >= 0) args.push("-PackageInfo", process.argv[index + 1]);
  execFileSync("powershell.exe", args, { stdio: "inherit", windowsHide: true });
}

if (require.main === module) {
  const run = process.argv.includes("--locked") ? main : install;
  Promise.resolve().then(run).catch((e) => { console.error(e.message || e); process.exitCode = 1; });
}
module.exports = { removeOtherCopies, keepIcon };
