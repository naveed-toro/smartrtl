// SmartRTL, inside the Claude desktop app's main process.
//
// patch.js puts this file beside the app's own entry and loads it first. Its main job:
// when a page from claude.ai (or claude.com) is ready, it hands that page the payload - the
// shared rule and engine, and the claude.ai adapter. Nothing else in the app is touched,
// and any failure here leaves the app exactly as it would have been without us.
//
// A few seconds after, it asks the page how the engine is doing and writes the answer to
// %LOCALAPPDATA%\SmartRTL\status-<page>.json - how anyone can see what happened without
// opening the app's developer tools, which it does not allow.
//
// It also says which Claude this is. The copy runs with the installed app's own package
// identity, so Windows would put both on one taskbar button with one icon, and both windows
// are titled "Claude". The copy's windows get a taskbar button of their own with Claude's icon
// marked in its corner (packages/mark), and "(SmartRTL)" after their titles and the tray
// tooltip. And a click on one of the copy's notifications no longer opens the installed app.
//
// And it leaves this computer's tools to the installed Claude, which alone gets the workspace.
"use strict";
try {
  const { app, autoUpdater } = require("electron");
  const fs = require("fs");
  const path = require("path");
  const copy = path.dirname(process.execPath);
  let marker = {};
  try { marker = JSON.parse(fs.readFileSync(path.join(copy, "smartrtl-patched.json"), "utf8")); } catch {}

  // Claude's links (claude://) belong to the installed app. Left alone, the copy registers
  // them to itself on every start, and from then on Windows hands every Claude link - and
  // the installed app's own hand-offs - to the copy. The copy never claims them.
  app.setAsDefaultProtocolClient = () => true;

  const payload = fs.readFileSync(path.join(__dirname, "smartrtl-payload.js"), "utf8");
  const logDir = process.env.SMARTRTL_STATUS_DIRECTORY || path.join(process.env.LOCALAPPDATA || app.getPath("temp"), "SmartRTL");
  const runtime = { at: new Date().toISOString(), version: app.getVersion(),
    exe: process.execPath, windowsStore: !!process.windowsStore,
    userData: app.getPath("userData"), updateEvents: [], originalFilesChanged: false };
  const saveRuntime = () => { try { fs.mkdirSync(logDir, {recursive:true});fs.writeFileSync(path.join(logDir,"claude-native-updates.json"),JSON.stringify(runtime,null,2)); } catch {} };
  for (const event of ["checking-for-update","update-available","update-not-available","update-downloaded","before-quit-for-update","error"]) {
    autoUpdater.on(event, (...args) => {
      runtime.at = new Date().toISOString();
      // No update URL, account data, or chat contents are recorded.
      runtime.updateEvents.push({event,at:runtime.at,...event==="error"?{message:String(args[0]?.message||args[0]||"unknown").slice(0,300)}:{}});
      runtime.updateEvents=runtime.updateEvents.slice(-30);saveRuntime();
    });
  }
  app.whenReady().then(() => {runtime.userData=app.getPath("userData");runtime.ready=true;saveRuntime()});
  saveRuntime();

  // The launcher checks after a cold start. Pick up updates installed during a long
  // session too. The worker exits immediately if a build is already in progress.
  if (process.platform === "win32" && marker.maintenance) {
    app.whenReady().then(() => {
      const poll = setInterval(() => {
        const child = require("node:child_process").spawn("powershell.exe", [
          "-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File",
          marker.maintenance, "-LaunchedCopy", path.basename(copy),
        ], { windowsHide: true, stdio: "ignore" });
        child.on("error", () => {});
        child.unref();
      }, 30 * 60 * 1000);
      poll.unref();
    });
  }

  const ours = (url) => {
    try {
      const h = new URL(url).hostname;
      return h === "claude.ai" || h.endsWith(".claude.ai") || h === "claude.com" || h.endsWith(".claude.com");
    } catch (e) { return false; }
  };

  const report = (wc, after) => setTimeout(() => {
    if (wc.isDestroyed()) return;
    wc.executeJavaScript("window.__bidiStatus ? window.__bidiStatus() : null", true).then((status) => {
      fs.mkdirSync(logDir, { recursive: true });
      fs.writeFileSync(path.join(logDir, `status-${wc.id}.json`),
        JSON.stringify({ at: new Date().toISOString(), status }, null, 1));
    }).catch(() => {});
  }, after);

  const reporting = new WeakSet();
  app.on("web-contents-created", (_e, wc) => {
    wc.on("dom-ready", () => {
      if (!ours(wc.getURL())) return;
      wc.executeJavaScript(payload, true).then(() => {
        // claude.ai changes chats without reloading, so one report at load would only ever
        // describe the first chat. Every 20 seconds, for as long as the page lives.
        report(wc, 15000);
        if (reporting.has(wc)) return;   // a reload of the same page: its timer is running
        reporting.add(wc);
        const every = setInterval(() => (wc.isDestroyed() ? clearInterval(every) : report(wc, 0)), 20000);
      }).catch(() => {});
    });
  });

  // Which Claude this is. Its own try: a copy that cannot mark itself still sets direction.
  try {
    const { Tray, nativeImage } = require("electron");
    const MARK = " (SmartRTL)";
    const marked = (text) => {
      const title = String(text || app.getName());
      return title.endsWith(MARK) ? title : title + MARK;
    };
    let button = null;   // set below, before any window exists

    // Claude announces its first window a second time, so a window can arrive here twice.
    const seen = new WeakSet();
    app.on("browser-window-created", (_e, win) => {
      if (seen.has(win)) return;
      seen.add(win);
      const setTitle = win.setTitle.bind(win);
      win.setTitle = (title) => setTitle(marked(title));
      win.setTitle(win.getTitle());
      if (button) {
        win.setAppDetails(button.details);
        win.setIcon(button.icon);
      }
    });

    // Only Claude's own tray icon, whose tooltip is the app's name.
    const setToolTip = Tray.prototype.setToolTip;
    Tray.prototype.setToolTip = function (text) {
      return setToolTip.call(this, text === app.getName() ? marked(text) : text);
    };

    // A taskbar button of their own needs the marked icon patch.js built beside claude.exe.
    // Without it the windows stay on Claude's button: a button of their own with Claude's
    // plain icon would be harder to tell apart, not easier.
    const icon = nativeImage.createFromPath(path.join(copy, "smartrtl-icon.png"));
    if (!icon.isEmpty()) {
      const { relaunch } = marker;
      // A pin takes this icon: the one patch.js keeps beside the copies outlives this copy.
      const kept = path.join(path.dirname(copy), "smartrtl-icon.ico");
      button = {
        icon,
        details: {
          appId: "SmartRTL.Claude",
          appIconPath: fs.existsSync(kept) ? kept : path.join(copy, "smartrtl-icon.ico"),
          relaunchCommand: relaunch,   // a pinned button opens the copy through launch.ps1
          relaunchDisplayName: marked(app.getName()),
        },
      };
    }
  } catch (e) { /* the copy works the same, only unmarked */ }

  // This computer's tools - the workspace shell, files, computer use - are served by the installed
  // Claude. Both apps present one device to claude.ai and the newest connection takes it over, and
  // only the installed Claude gets the Linux workspace: Claude's VM service refuses the copy. So the
  // copy never connects as the device, and a chat typed in the copy is still served by the
  // installed app. Claude dials that socket two ways, through Electron or through Node; both stop.
  try {
    const BRIDGE = /^bridge(-staging)?\.claudeusercontent\.com$/;
    const NOWHERE = "wss://localhost:1/";   // refused at once; nothing leaves the machine
    const device = (url) => {
      try { const u = new URL(String(url)); return BRIDGE.test(u.hostname) && u.pathname.startsWith("/devices/"); }
      catch (e) { return false; }
    };
    const { net } = require("electron");
    if (net && typeof net.WebSocket === "function") {
      net.WebSocket = new Proxy(net.WebSocket, {
        construct: (target, [url, ...rest], newTarget) =>
          Reflect.construct(target, [device(url) ? NOWHERE : url, ...rest], newTarget),
      });
    }
    const https = require("https");
    const request = https.request;
    https.request = function (options, ...rest) {
      if (options && typeof options === "object" && !(options instanceof URL) &&
          BRIDGE.test(String(options.hostname || options.host || "")) && String(options.path || "").startsWith("/devices/")) {
        options = { ...options, host: "localhost", hostname: "localhost", port: 1, servername: "localhost" };
      }
      return request.call(this, options, ...rest);
    };
  } catch (e) { /* the copy connects as the device, as before */ }

  // Its notifications. The copy shows them under the installed app's package identity, so a
  // click on one also makes Windows start the installed app's claude.exe, with the
  // notification's launch text as its command line: the other Claude opened by itself. That
  // text is now "--version", on which the installed Claude exits before it opens anything.
  // The copy still gets the click, as before. The notification is otherwise the one Electron
  // would have made; one this cannot make the same is left to Electron.
  try {
    const { Notification } = require("electron");
    if (process.platform === "win32" && process.windowsStore && Notification) {
      const LAUNCH = "--version";
      const icon = path.join(process.resourcesPath, "icon.png");
      const text = (value) => String(value)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const toast = (n) => {
        const actions = n.actions || [];
        if (n.hasReply || n.timeoutType === "never" || actions.some((a) => a.type && a.type !== "button")) return null;
        const lines = n.title && n.body ? [n.title, n.body] : [n.title || n.body || "[no message]"];
        return `<toast launch="${LAUNCH}">` +
          (n.groupId && n.groupTitle ? `<header id="${text(n.groupId)}" title="${text(n.groupTitle)}" arguments="${LAUNCH}"/>` : "") +
          '<visual><binding template="ToastGeneric">' + lines.map((line) => `<text>${text(line)}</text>`).join("") +
          (fs.existsSync(icon) ? `<image id="1" placement="appLogoOverride" hint-crop="none" src="${text(icon)}"/>` : "") +
          "</binding></visual>" +
          (actions.length ? "<actions>" + actions.map((a, i) => `<action activationType="foreground" ` +
            `arguments="type=action&amp;action=${i}&amp;tag=${text(n.id)}&amp; ${LAUNCH}" content="${text(a.text)}"/>`).join("") + "</actions>" : "") +
          (n.silent ? '<audio silent="true"/>' : "") +
          "</toast>";
      };
      const show = Notification.prototype.show;
      Notification.prototype.show = function () {
        if (!this.toastXml) {
          const xml = toast(this);
          if (xml) this.toastXml = xml;
        }
        return show.call(this);
      };
    }
  } catch (e) { /* notifications are shown as Electron makes them */ }
} catch (e) { /* never stand between Claude and its own start */ }
