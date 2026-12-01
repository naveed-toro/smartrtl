const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { removeOtherCopies, keepIcon } = require('../src/patch.js');

function copies(names) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smartrtl-copies-'));
  for (const name of names) {
    fs.mkdirSync(path.join(root, name, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(root, name, 'resources', 'app.asar'), 'app');
  }
  return root;
}

test('background preparation publishes a completed stage and keeps the last copy until the new one opens',
  { skip: process.platform !== 'win32' }, (t) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'smartrtl-prepare-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const root = path.join(home, 'claude'), version = '2.0.0.0', name = version + '.r7';
    const older = path.join(root, '1.0.0.0'), stage = path.join(root, name + '.building');
    fs.mkdirSync(older, {recursive: true});
    fs.mkdirSync(path.join(stage, 'resources'), {recursive: true});
    fs.writeFileSync(path.join(root, 'ready-copy.txt'), path.basename(older));
    fs.writeFileSync(path.join(stage, 'claude.exe'), 'prepared');
    fs.writeFileSync(path.join(stage, 'resources', 'app.asar'), 'archive');
    fs.writeFileSync(path.join(stage, 'smartrtl-patched.json'), JSON.stringify({ version, patchRevision: 7 }));
    const info = path.join(home, 'package.json');
    fs.writeFileSync(info, JSON.stringify({ Version: version,
      InstallLocation: path.join(process.env.ProgramFiles, 'WindowsApps', 'Claude_' + version + '_x64__pzs8sxrjxfjjc') }));
    const run = (launched) => execFileSync(process.execPath, [
      path.join(__dirname, '../src/patch.js'), '--locked', '--prepare', '--package-info', info, '--launched-copy', launched,
    ], { env: { ...process.env, SMARTRTL_HOME: home }, windowsHide: true, stdio: 'pipe' });
    run(path.basename(older));
    assert.equal(fs.readFileSync(path.join(root, 'ready-copy.txt'), 'utf8'), name);
    assert.equal(fs.existsSync(stage), false);
    assert.equal(fs.readFileSync(path.join(root, name, 'claude.exe'), 'utf8'), 'prepared');
    run(path.basename(older));
    assert.equal(fs.existsSync(older), true);
    run(name);
    assert.equal(fs.existsSync(older), false);
    fs.writeFileSync(info, '{}');
    assert.throws(() => run(name));
    assert.equal(fs.readFileSync(path.join(root, 'ready-copy.txt'), 'utf8'), name);
    assert.equal(fs.readFileSync(path.join(root, name, 'claude.exe'), 'utf8'), 'prepared');
  });

test('only the copy of the installed version stays, with a build in progress', () => {
  const root = copies(['6.28899.6.0', '6.28899.6.0.old-1795818871253', '6.28899.2.0', '3.6556.2.0',
    '5.11492.5.0.old-1794680055207', '6.6395.0.0.removing', '7.0.0.0.building']);
  fs.writeFileSync(path.join(root, 'notes.txt'), 'not a copy');
  removeOtherCopies(root, path.join(root, '6.28899.6.0'));
  assert.deepEqual(fs.readdirSync(root).sort(), ['6.28899.6.0', '7.0.0.0.building', 'notes.txt']);
  assert.equal(fs.readFileSync(path.join(root, '6.28899.6.0', 'resources', 'app.asar'), 'utf8'), 'app');
  fs.rmSync(root, { recursive: true, force: true });
});

test('a copy whose program is running is left whole', { skip: process.platform !== 'win32' }, async () => {
  const root = copies(['6.28899.6.0', '6.28899.2.0']);
  const exe = path.join(root, '6.28899.2.0', 'claude.exe');
  fs.copyFileSync(process.execPath, exe);
  const running = spawn(exe, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore', windowsHide: true });
  const exited = new Promise((resolve) => running.once('exit', resolve));
  await new Promise((resolve) => setTimeout(resolve, 700));
  try {
    assert.equal(running.exitCode, null, 'the stand-in program is running');
    removeOtherCopies(root, path.join(root, '6.28899.6.0'));
    assert.deepEqual(fs.readdirSync(root).sort(), ['6.28899.2.0', '6.28899.6.0']);
    assert.ok(fs.existsSync(exe));
    assert.ok(fs.existsSync(path.join(root, '6.28899.2.0', 'resources', 'app.asar')));
  } finally {
    running.kill();
    await exited;
  }
  await new Promise((resolve) => setTimeout(resolve, 500));   // Windows lets go of the program
  removeOtherCopies(root, path.join(root, '6.28899.6.0'));
  assert.deepEqual(fs.readdirSync(root), ['6.28899.6.0']);
  fs.rmSync(root, { recursive: true, force: true });
});

test('the icon of the shortcut and a pin outlives the copy it came from', () => {
  const root = copies(['6.28899.6.0', '7.0.0.0']);
  fs.writeFileSync(path.join(root, '6.28899.6.0', 'smartrtl-icon.ico'), 'old');
  const kept = path.join(root, 'smartrtl-icon.ico');
  assert.equal(keepIcon(path.join(root, '6.28899.6.0')), kept);
  fs.writeFileSync(path.join(root, '7.0.0.0', 'smartrtl-icon.ico'), 'new');
  assert.equal(keepIcon(path.join(root, '7.0.0.0')), kept);
  removeOtherCopies(root, path.join(root, '7.0.0.0'));
  assert.deepEqual(fs.readdirSync(root).sort(), ['7.0.0.0', 'smartrtl-icon.ico']);
  assert.equal(fs.readFileSync(kept, 'utf8'), 'new');
  fs.rmSync(root, { recursive: true, force: true });
});

test("without a marked icon the shortcut keeps claude.exe's", () => {
  const root = copies(['6.28899.6.0']);
  assert.equal(keepIcon(path.join(root, '6.28899.6.0')), path.join(root, '6.28899.6.0', 'claude.exe'));
  assert.deepEqual(fs.readdirSync(root), ['6.28899.6.0']);
  fs.rmSync(root, { recursive: true, force: true });
});
