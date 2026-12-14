# What is left, and in what order

This repository will end up carrying several products. They exist to fix one bug, so the
danger is not that any of them is hard - it is that they drift, and the same edge case has
to be found and fixed five times.

This file is the answer to that: what a new surface must provide, which order they get
built in, and why. The reasoning behind the rule and the design is in
[decisions.md](decisions.md); this is only the plan.

---

## The shape

```
@smartrtl/core    the rule     which direction does this text belong to?
@smartrtl/dom     the engine   when to ask, and what to do with the answer
adapter           the product  what this particular page looks like
```

Desktop apps share one more part, `@smartrtl/mark`: the app's own icon with the SmartRTL mark
drawn into its corner, so the copy with SmartRTL can be told from the plain app at a glance.

On disk that is two folders, and the names carry a rule:

```
packages/   the shared halves. A library, with no product anywhere in it.
apps/       one folder per surface that ships to somebody.
```

An `app` may depend on a `package`. A `package` may never depend on an `app` - the day it
does, something product-shaped has been built into the shared half, and every other surface
inherits it. The folder names are there so that a violation is visible without reading any
code.

Two more rules keep it that way:

- **No adapter contains rule logic.** If an adapter needs to know what counts as RTL, it
  asks core. Nothing else may decide.
- **Anything true of a second surface moves down.** The first time two adapters need the
  same thing, it belongs in `dom`, not copied. That is the whole reason for the split.

## What an adapter is

An adapter describes a page and nothing more. Everything below is optional except the
first line - `SmartRTLDom.start(SmartRTL, {...})`.

| key | what it is |
|---|---|
| `answers` | `{ within, blocks?, skip? }` - where the page's markdown is (`within`), which elements are its blocks (default `p,li,h1..h6,td,th`), and what is never decided (`skip`, such as a heading only a screen reader hears). Every block takes its own direction from the formula |
| `composer` | `{ input[], mirror[] }` - the box the user types into, and the layer drawn over it; each a list of roads, by name first, then by what the element is. Both take the draft's direction |
| `sent` | `{ runs, not? }` - the runs a sent message's text is handed to (`dir="auto"` in Claude Code), never inside `not`. Each takes its own text's direction |

From 0.7.0 that is all: the formula is applied and nothing else acts on text (decisions.md 51).

`start()` returns `{ stop, status }`. `status()` is not decoration: a fix that has
quietly stopped working looks exactly like one that is working, and an adapter is expected
to surface it - the VS Code one puts it on `window.__bidiStatus()`.

An adapter should also carry, in its own package: how the code gets onto the page, and a
test that renders the built result against that product's own CSS. The tests are not
optional - they are what makes it possible to change the engine later without opening
five products by hand.

### Four rules, and each one was paid for

Not style. Each of these is a fault that shipped, and the next adapter inherits the bill
if it is written down as advice instead of as a rule.

**1. An attribute is ours to set. Somebody else's child node is not ours to move.**
Setting `data-bidi` on a host's element is safe - a framework does not enumerate
attributes it never set. Re-parenting, replacing or dropping one of its children is not,
however carefully it is done, because the host is entitled to remove that node from the
parent *it* put it in. Doing it inside React's own layer crashed the whole panel, and
before it crashed, the box typed blank spaces for a while.

**2. Nothing of ours runs between a key going down and the frame being painted.**
An editor is a live thing somebody else owns, and that gap has no margin in it. Two
different correct-looking designs died there: one put every keystroke on the screen a
keystroke late, and the other cost 18ms per character on a long draft - more than a whole
frame. A box that types a letter behind is worse than a box that reads the wrong way round.

**3. Every dependency fails to "nothing happens", never to "something breaks".**
One renamed class switches off one thing. A block that throws does not take the batch with
it. A selector the browser refuses is asked once, not on every pass for ever. And all of
it is reportable, because silence is indistinguishable from success.

**4. If the host fixes it, stand down - and MEASURE whether it has.**
Two fixes for one fault fight each other, and the fight is invisible to whoever shipped
either of them. "Has it been fixed" is answered by laying out the exact text the fault is
about and looking at where the browser put it - never by reading the host's stylesheet,
which can be renamed, moved or overridden. And the instrument checks itself first: a
control line that must come out right, or the measurement is thrown away rather than
believed.

### And one rule for the harness

**A model that is easier than the thing cannot see the thing's faults.** Three separate
bugs shipped past a green suite for the same reason, and each time the model was the
simpler of the two:

| the model said | the page actually | cost |
|---|---|---|
| the mirror is a `textContent` assignment | it is React, and it owns those nodes | the panel crashed |
| the composer is in the page at start-up | it is rendered later, so anything attaching to it is dead | every keystroke arrived one late |
| there is always something to measure | at boot there is not, and asking again mutates the page | the panel hung |

So: build the surface the way the product builds it, including *when*. And boot the real
thing occasionally - the third of those was found by loading the actual 5MB bundle and
nothing else would have found it.

## The surfaces

| surface | how the fix is delivered | state |
|---|---|---|
| Claude Code in VS Code | companion extension, patches the webview bundle | done at 0.4.1; tested live; not published yet |
| AI chat sites in the browser | Chrome extension, one adapter per site | claude.ai at 0.0.1, apps/chrome; tested live in Edge, in tabs and in an app window (decisions.md 60) |
| a markdown editor | three surfaces of its own - VS Code, desktop, web | shape not decided |
| Claude desktop app | retired 2026-12-12: the installed Claude serves the tools, claude.ai is read in an Edge app window with the Chrome extension; since 2026-12-14 the installed Claude starts with Windows, in its tray | apps/desktop-claude kept as the record (decisions.md 54, 60, 61) |
| Codex / ChatGPT Windows app | original installed app with private-pipe adapter | personal preview; independent GUI host, full update/relaunch cycle unverified |

## Known defects

**Fixed in 0.9.3: uninstalling the VS Code extension undoes it**, when VS Code next starts.
Measured on 2026-10-23: VS Code runs `vscode:uninstall` again, and the script had been
looking for Claude Code in the wrong folder (decisions.md 57). What follows is the history.

~~**Uninstalling the VS Code extension does not undo it.**~~ The patch stayed in Claude Code's
bundle until something removed it: the Turn off command,
the one-liner in the app README, or Claude Code's next update.

This is not for want of trying. `vscode:uninstall` is the only hook the editor offers for
it, and it has been broken since VS Code 1.69 -
[microsoft/vscode#155561](https://github.com/microsoft/vscode/issues/155561), open, in the
Backlog. It was built, shipped in 0.0.7, and measured: uninstalled, nothing was cleaned.
`deactivate()` was tried before it and broke the extension outright.

Both steps in [decisions.md section 14](decisions.md) have since been taken. The hook was
built, shipped in 0.0.7 and measured: uninstalled, nothing was cleaned. So the block was
given an expiry instead - 24 hours, re-stamped by the extension while it is installed, so
an orphan lapses on its own without needing anybody. That shipped in 0.0.8, and 0.0.9
fixed the build that broke doing it.

From 0.10.0 the expiry, and the switch that stood beside it, are gone too (decisions.md 58):
installed, it works; uninstalled, it is gone. What remains is disabling, which still fires
no hook at all - the block then stays until Claude Code's next update, and the app README
says so in its first lines.

## Order, and why

**0. The VS Code extension is done, at 0.4.1.** What finished it, in order, and none of it
was on this list when the list was written:

- a sent message takes one direction, from what it says - found both by Claude Code's
  class names and by the `dir="auto"` its text is handed to. It was decided line by line
  until 0.5.0, and in the real panel that never once ran - see decisions.md section 34
- the composer takes one direction and nothing else, after three attempts at per-line that
  were built, shipped, typed into and withdrawn. See rule 2 above; the limit that leaves is
  written down as a passing test
- closing a long message gives the reader back the line they were reading, which was the
  half of the long-message fix nobody had noticed was missing
- every part now fails on its own, reports itself, and stands down if Claude Code fixes it

What is deliberately NOT on it: any further attempt at per-line direction in a live
editor. That is not "not yet" - it is measured, written up in
[decisions.md sections 25-28](decisions.md), and the next person to want it should read
the numbers before spending a week on it.

**1. The Chrome extension, in full, starting with one site.**

Not because it reaches the most people, though it does - because it is the first thing to
test whether the engine's shape is right. Every option in the table above was chosen while
looking at exactly one product. A second real adapter either confirms that design or breaks
it, and it is much cheaper to learn that now than after three more surfaces have been built
on top of it.

Adding the second and third site after that should be small. If it is not, the engine is
wrong, and that is worth knowing too.

**2. The markdown editor.** It is three deliverables wearing one name, and unlike everything
else here it is a product we own end to end - there is no host page to be a guest on. Worth
starting only once the engine has been proven somewhere it does not control the page.

**3. Desktop update lifecycles.** Claude's patched copy can check for native updates in
the installed package context. Codex uses the original installed app with an in-memory
adapter. Both still need a real future update/relaunch cycle checked with RTL enabled;
the source and current limits are documented in each app's README.

Deliberately not in this list yet: publishing to npm and the two marketplaces, and the
website. Those are one phase, at the end, once there is something worth pointing people at.

### Four things to settle on the day that phase starts, and not before

Written down now only so they are not rediscovered from scratch later. None of them is work
today, and none of them is a finding about the fix.

1. **Tell Anthropic first.** The bug is one `unicode-bidi: plaintext` declaration in their
   own `webview/index.css`. This repository is already the evidence for it - the root
   cause, every rejected attempt with its measurement, and a passing suite. And the most
   useful thing to hand them: their own bundle with the fix THEY would write, built as a page,
   and every element and every streamed frame of this fix compared with it
   (`the-mirror suite`, decisions.md sections 46 to 48). And every part
   of this fix already stands down by itself on the day they ship one. The best outcome of
   publishing is that publishing turns out not to be needed.

2. **Ask for consent before the first write.** The patch currently goes in silently on
   activation. One dialog, once, before the first time anything is written - what it
   changes, and that uninstalling takes it back out - turns "an
   extension that modifies another extension" into "an extension somebody asked for". It is
   the right behaviour on its own terms, and it is the answer to the question a marketplace
   asks.

3. **Have the second road ready before it is needed.** Open VSX, and a `.vsix` on the site
   and on GitHub. Not for discovery: the Marketplace is also the UPDATE channel, and this
   project's whole survival argument is that a new build reaches people the day Claude Code
   changes something. Losing the listing would cost that, not the downloads.

4. **Say what it does in the listing, plainly.** The description already carries the
   warning. Leave it there.

What was actually found when this was looked into, so it is not looked into twice: there is
no clause in the Marketplace Terms of Use or in the extension runtime security documentation
that forbids one extension from modifying another's files, and `be5invis.vscode-custom-css`
- which patches VS Code's OWN core files, a larger act than this one - has been listed for
years with over a million installs. The "installation appears corrupt" warning comes from a
checksum over VS Code's own files and does not apply to an extension's. What does get
extensions removed is a different category entirely: malware, credential theft, name
squatting.

## Questions the browser will answer

Written down because they are the reasons step 1 comes first, and because they are easy to
forget once they stop hurting.

Two of these were answered the hard way by the VS Code extension, and are worth carrying
across rather than rediscovering: a host that owns its own DOM will take it back whenever
it likes (rule 1), and a page that is built after your code runs cannot be modelled as
though it were already there (the harness rule).

- **Recycled nodes.** Chat sites virtualise their message lists: the same DOM element is
  reused for a different message as you scroll. `data-bidi="ltr"` would ride along on it,
  and `settledBlocks` would never look at it again. The webview does not do this, so the
  engine has no answer for it yet.
- **The isolated world.** A content script's `window` is not the page's, so `__bidiFixOff()`
  typed into the console will not find it. The escape hatch needs another way in.
- **Navigation without a reload.** Switching conversations in a single-page app replaces the
  content while the engine keeps running. Nothing obviously breaks, but nothing has tested it.
- **More than one site at a time.** Today an engine instance describes one page. Whether a
  browser extension wants one configured instance per site, or one instance that switches, is
  not decided.
