# SmartRTL for the Claude desktop app

> **Retired on 2026-12-12.** The installed Claude now serves every tool and claude.ai is read in
> an Edge app window with [apps/chrome](../chrome). Why, and what was removed from the owner's
> machine: [docs/decisions.md](../../docs/decisions.md), section 60. Kept as the record, and
> `npm run patch` can still rebuild the copy.

A copy of the Claude desktop app that shows mixed Urdu/English text in the direction the
formula gives it - the same rule and engine as the VS Code extension. The installed Claude is
never touched and keeps updating.

This exists because every way that would not touch Claude was tried first and failed in use;
the whole story, and what the copy costs, is [docs/decisions.md](../../docs/decisions.md),
section 54. It is made for one person's own reading on his own machine. The proof handed to
Anthropic is still the page set right in the browser.

## Use

```
npm install
npm run patch
```

Open **Claude (SmartRTL)** from Start for the RTL copy and **Claude** for the original. The
copy gets no Linux workspace (below), so the installed Claude runs beside it: when it is not
open, the SmartRTL shortcut starts it first, in its tray with no window or taskbar button
(Claude's own `--startup`, as at sign-in), and then the copy. **Show App** in that tray icon's
menu opens its window. If you open the installed Claude yourself, open it first - one started
after the copy hands its launch to the copy and closes. Clicking the SmartRTL shortcut again
reopens the running RTL copy, including when the original is also open. The shortcut and a pin
run the launcher under `conhost.exe --headless`, so no console shows on the taskbar, even with
Windows Terminal as the default terminal.

### The Linux workspace (2026-12-04)

Claude's VM service (`C:\ProgramData\Claude\Logs\cowork-service.log`) gives the workspace only
to the signed `claude.exe` started from Claude's folder under `WindowsApps`. The copy is refused
("was not started from the package directory"), so the workspace shell works only through the
installed Claude. Both apps also present one device to claude.ai, and the newest connection takes
it over. So the copy never connects as the device: the workspace shell, files and computer use of
a chat typed in the copy are served by the installed Claude. Keep it open while working in the copy.

The copy has a taskbar button of its own, with Claude's icon marked in its lower right corner,
and "Claude (SmartRTL)" as its window title (Alt+Tab, the taskbar preview) and tray tooltip. A
plain Claude icon means the installed Claude. To pin the copy, pin its own taskbar button while
it is open: the pin opens it through `launch.ps1`, like the shortcut. A pin is yours - unpin it
before removing the copy.

With the tray enabled, **X** hides the main window. A click on the tray icon uses Claude's
own Quick Entry. Open **Claude (SmartRTL)** from Start, use its taskbar pin, or choose
**Show App** from the tray menu to bring back the full window. **Exit** quits Claude.

After a full exit the shortcut opens a completed copy immediately and checks the installed
Claude version in the background. During a long session it checks again every 30 minutes.
A new version is prepared beside the running copy and takes effect on the next full start.
Only a first launch with no usable copy waits for preparation. The icon stays beside the copies,
in `%LOCALAPPDATA%\SmartRTL\claude`, so the shortcut and a pin keep theirs. This folder has
to stay where it is for that to work.

## Package-context updater preview (2026-11-15)

The launcher now starts the RTL executable with the installed Claude package's Windows
identity using `Invoke-CommandInDesktopPackage`. This tests whether Claude's own updater
can run inside the RTL copy, instead of requiring the original app to be opened separately.
The original signed package and updater code are not modified. Existing profiles are retained.

The hook records `windowsStore` and native updater events in `claude-native-updates.json`
beside its status reports. `launch.ps1 -StatusDirectory <folder>` puts diagnostic reports
in an explicit folder. Source tests run with `npm run test:native-updates`.

This remains a preview until a live package-identity launch, updater check and actual update
restart have been observed. Windows may relaunch the original executable after an update;
automatic return to the RTL copy has not been established. The background worker prepares
the version Windows has installed. Microsoft's package-context command is
a debugging facility, not a promise of production-equivalent activation behavior.

## Remove

```
npm run uninstall-copy
```

Removes the copy, its shortcut, the copy's own login (`%APPDATA%\Claude`) and, if it points at
the copy, the `claude://` registration. The installed Claude was never changed.

## Files

| | |
|---|---|
| `src/patch.js` | makes the copy, loads the hook first, turns off the asar integrity check, marks its icon (`packages/mark`) |
| `src/hook.js` | runs inside the copy: hands claude.ai pages the payload, refuses `claude://`, marks the copy, keeps a click on its notifications from opening the installed Claude, leaves this computer's tools to the installed Claude |
| `src/injected/payload.js` | the claude.ai adapter - where the answers, the box and sent messages are |
| `build/bundle-payload.js` | builds `dist/payload.js` from the rule, the engine and the adapter |
| `src/launch.ps1` | starts the installed Claude first when it is not open, then opens the running or last prepared copy under the installed package identity |
| `src/update-copy.ps1` | coordinates copy preparation from the shortcut, running app and manual install |
| `src/uninstall.js` | takes all of it away |

Every page the payload reaches writes a report to `%LOCALAPPDATA%\SmartRTL\status-<page>.json`
every 20 seconds: how many blocks it tagged, and where the page puts its own `dir`.
