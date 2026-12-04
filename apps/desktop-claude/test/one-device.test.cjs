const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const sourceRoot = path.resolve(__dirname, '../src');
const source = fs.readFileSync(path.join(sourceRoot, 'hook.js'), 'utf8');

function load() {
  const app = new EventEmitter(), autoUpdater = new EventEmitter();
  app.getName = () => 'Claude'; app.getVersion = () => '18.35363.0'; app.getPath = () => 'profile';
  app.whenReady = () => Promise.resolve();
  class WebSocket { constructor(url, options) { this.url = url; this.options = options; } }
  WebSocket.OPEN = 1;
  const asked = [];
  const https = { request(options, callback) { asked.push(options); return { options, callback }; } };
  const fakeFs = { readFileSync: () => 'window.payload=1;', existsSync: () => false, mkdirSync() {}, writeFileSync() {} };
  const electron = { app, autoUpdater, net: { WebSocket } };
  vm.runInNewContext(source, {
    __dirname: sourceRoot, URL, setTimeout, setInterval, clearInterval,
    process: { env: { SMARTRTL_STATUS_DIRECTORY: 'status' }, platform: 'win32', windowsStore: true,
      resourcesPath: 'resources', execPath: path.join('copies', '18.35363.0.0', 'claude.exe') },
    require: (name) => name === 'electron' ? electron : name === 'fs' ? fakeFs : name === 'https' ? https : require(name),
  });
  return { net: electron.net, https, asked, WebSocket };
}

const device = 'wss://bridge.claudeusercontent.com/devices/org_account/nfocus/bridge';

test("the copy's device socket goes nowhere, through Electron", () => {
  const { net, WebSocket } = load();
  const socket = new net.WebSocket(device, { headers: { a: 1 } });
  assert.ok(socket instanceof WebSocket);
  assert.equal(socket.url, 'wss://localhost:1/');
  assert.deepEqual(socket.options, { headers: { a: 1 } });
  assert.equal(net.WebSocket.OPEN, 1);
  assert.equal(new net.WebSocket('wss://bridge-staging.claudeusercontent.com/devices/x_y/bridge').url, 'wss://localhost:1/');
});

test('and through Node', () => {
  const { https, asked } = load();
  const done = () => {};
  const req = https.request({ host: 'bridge.claudeusercontent.com', port: 443, path: '/devices/org_account/bridge', headers: { b: 2 } }, done);
  assert.equal(req.callback, done);
  assert.deepEqual({ ...asked[0] }, {   // made inside the hook's own context
    host: 'localhost', hostname: 'localhost', port: 1, servername: 'localhost',
    path: '/devices/org_account/bridge', headers: { b: 2 } });
});

test('every other socket and request is left as it is', () => {
  const { net, https, asked } = load();
  const chrome = 'wss://bridge.claudeusercontent.com/chrome/9aa00d8c';
  assert.equal(new net.WebSocket(chrome).url, chrome);
  assert.equal(new net.WebSocket('wss://claude.ai/devices/x').url, 'wss://claude.ai/devices/x');
  const api = { host: 'api.anthropic.com', path: '/devices/x' };
  const chromeRequest = { hostname: 'bridge.claudeusercontent.com', path: '/chrome/9aa00d8c' };
  https.request(api); https.request(chromeRequest); https.request('https://bridge.claudeusercontent.com/devices/x');
  assert.deepEqual(asked, [api, chromeRequest, 'https://bridge.claudeusercontent.com/devices/x']);
});
