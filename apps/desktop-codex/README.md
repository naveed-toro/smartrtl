# Codex / ChatGPT desktop — SmartRTL preview

Runs the original installed Windows app with the shared SmartRTL engine injected in
memory through a private debugging pipe. It creates no app copy, patches no installed
files and opens no TCP debugging port. The original Windows shortcut is unchanged.

## Use

Fully Quit the app, including its tray icon, then run `./launch.ps1`. After a successful
start, use **ChatGPT (SmartRTL)** in Windows Start. A per-user, limited, on-demand Windows task
and a GUI helper keep the app independent of the invoking PowerShell window. The task runs
its PowerShell through that helper, with no window at all, so no terminal stays open while the
app runs - also when Windows Terminal is the default terminal. There is no logon trigger or
stored password. A cold start from the original shortcut has no RTL
helper; opening either shortcut while an instance already runs may surface that instance.

The launcher resolves the installed app and bundled Node runtime each time. Native app
updates remain available, but a complete update/relaunch cycle with RTL has not yet
been verified. After an update, fully Quit and reopen ChatGPT (SmartRTL).

## Which ChatGPT is running

While the helper runs, ChatGPT's windows get a taskbar button of their own, with ChatGPT's own
taskbar logo - the light or the dark one, as the taskbar is - marked in its lower right corner
in the logo's own colour (`packages/mark`). The GUI host sets it on the windows from outside;
the installed app is not changed. A ChatGPT opened from its own shortcut has no helper and keeps
its plain icon, so the icon says whether RTL is on. The Start menu entry shows the same marked
icon, and a pin of the marked button opens ChatGPT (SmartRTL). Both icons are written to
`.runtime/chatgpt-smartrtl-light.ico` and `-dark.ico` on each start.

## Layout

- `src/`: adapter, pipe client, task launcher and GUI host source.
- `build/build-host.ps1`: builds the GUI host into ignored `dist/` using Windows .NET.
- `.runtime/`: ignored local requests, task ownership records and diagnostic reports.
- `.runtime/start-history.jsonl`: one line per start - when, how long, how it ended, and what the
  latest reports said - kept across starts, so a start that failed can still be read after the next one.
- `../../packages/core` and `../../packages/dom`: shared engine sources, read directly.

No runtime reports, binaries or copies of the shared engine belong in Git. Moving this
folder requires updating the shortcut. A recorded task from the prototype can be
migrated on the next full start only if its owner and exact previous action match.
Keep the old prototype files until its currently running helper has exited.

## Checks and removal

Run `npm test`, `npm run test:windows`, and `npm run build` on Windows. Tests cover pipe
framing/session routing, task ownership checks and the shared frozen formula. Real
message rendering and updates also need an app check; passing unit tests is not proof
of the entire Windows update cycle.

Fully Quit, then run `./uninstall.ps1` to remove this launcher's owned task and shortcut.
Delete this app's generated `.runtime/` and `dist/` folders after the helper exits if
you also want to remove local diagnostics and the compiled host. The installed app
and its profile are untouched.
