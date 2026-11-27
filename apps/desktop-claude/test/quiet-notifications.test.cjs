const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const sourceRoot = path.resolve(__dirname, '../src');
const source = fs.readFileSync(path.join(sourceRoot, 'hook.js'), 'utf8');
const resources = path.join('copies', '6.28899.6.0', 'resources');
const icon = path.join(resources, 'icon.png');

function load({ windowsStore = true, withIcon = true } = {}) {
  const app = new EventEmitter(), autoUpdater = new EventEmitter();
  app.getName = () => 'Claude'; app.getVersion = () => '6.28899.6'; app.getPath = () => 'profile';
  app.whenReady = () => Promise.resolve();
  const shown = [];
  class Notification {
    constructor(options) { Object.assign(this, { toastXml: '', actions: [] }, options); }
    show() { shown.push(this.toastXml); }
  }
  const fakeFs = {
    readFileSync: () => 'window.payload=1;',
    existsSync: (p) => withIcon && p === icon,
    mkdirSync() {}, writeFileSync() {},
  };
  vm.runInNewContext(source, {
    __dirname: sourceRoot, URL, setTimeout, setInterval, clearInterval,
    process: { env: { SMARTRTL_STATUS_DIRECTORY: 'status' }, platform: 'win32', windowsStore,
      resourcesPath: resources, execPath: path.join('copies', '6.28899.6.0', 'claude.exe') },
    require: (name) => name === 'electron' ? { app, autoUpdater, Notification }
      : name === 'fs' ? fakeFs : require(name),
  });
  return { Notification, shown };
}

const claude = { title: 'Claude', body: 'Your task is done & ready <now>', silent: false, urgency: 'normal',
  id: 'n-1', groupId: 'g-1', groupTitle: 'Claude' };

test("a click on the copy's notification starts the installed Claude only to print its version", () => {
  const { Notification, shown } = load();
  new Notification(claude).show();
  assert.equal(shown.length, 1);
  assert.equal(shown[0],
    '<toast launch="--version">' +
    '<header id="g-1" title="Claude" arguments="--version"/>' +
    '<visual><binding template="ToastGeneric">' +
    '<text>Claude</text><text>Your task is done &amp; ready &lt;now&gt;</text>' +
    `<image id="1" placement="appLogoOverride" hint-crop="none" src="${icon}"/>` +
    '</binding></visual></toast>');
});

test('buttons keep what Electron reads from them, and the version switch', () => {
  const { Notification, shown } = load();
  new Notification({ ...claude, silent: true, actions: [{ type: 'button', text: 'Open "it"' }] }).show();
  assert.match(shown[0],
    /<actions><action activationType="foreground" arguments="type=action&amp;action=0&amp;tag=n-1&amp; --version" content="Open &quot;it&quot;"\/><\/actions><audio silent="true"\/><\/toast>$/);
});

test('one line when there is no body, and no image without the icon file', () => {
  const { Notification, shown } = load({ withIcon: false });
  new Notification({ title: 'Claude', body: '' }).show();
  assert.equal(shown[0], '<toast launch="--version"><visual><binding template="ToastGeneric"><text>Claude</text></binding></visual></toast>');
});

test('a notification this cannot make the same, or its own XML, is left to Electron', () => {
  const { Notification, shown } = load();
  new Notification({ ...claude, hasReply: true }).show();
  new Notification({ ...claude, timeoutType: 'never' }).show();
  new Notification({ ...claude, actions: [{ type: 'selection', text: 'Pick', items: ['a'] }] }).show();
  new Notification({ ...claude, toastXml: '<toast>own</toast>' }).show();
  assert.deepEqual(shown, ['', '', '', '<toast>own</toast>']);
});

test('outside the package nothing changes', () => {
  const { Notification, shown } = load({ windowsStore: false });
  new Notification(claude).show();
  assert.deepEqual(shown, ['']);
});
