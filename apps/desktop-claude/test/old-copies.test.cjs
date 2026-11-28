const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { removeOtherCopies, keepIcon } = require('../src/patch.js');

function copies(names) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smartrtl-copies-'));
  for (const name of names) {
    fs.mkdirSync(path.join(root, name, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(root, name, 'resources', 'app.asar'), 'app');
  }
  return root;
}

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
  fs.copyFileSync(path.join(process.env.WINDIR, 'System32', 'ping.exe'), exe);
  const running = spawn(exe, ['-n', '30', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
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
