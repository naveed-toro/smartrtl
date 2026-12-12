# SmartRTL for claude.ai (Chrome)

Sets mixed Urdu/English text on claude.ai in the direction the formula gives it - the same
rule, engine and claude.ai adapter as the desktop copy, delivered the way a browser allows:
a content script. Nothing of Claude's is copied, patched or worked around, so an update of
Claude cannot break it; a change in claude.ai's page at worst switches it off (roadmap rule 3).

## Use

```
npm run build
```

Chrome: `chrome://extensions` > Developer mode on > **Load unpacked** > this folder.
After a rebuild, the reload arrow on its card.

`window.__bidiStatus()` in claude.ai's console says whether it is running and what it found.

## Remove

`chrome://extensions` > **Remove**. Nothing else was written anywhere.

## Files

| | |
|---|---|
| `manifest.json` | one content script, on `https://claude.ai/*` only, in the page's own world; no permissions |
| `src/claude-ai.js` | the claude.ai adapter - where the answers, the box and sent messages are |
| `build/bundle.js` | builds `dist/claude-ai.js` from the rule, the engine and the adapter |
| `test/extension.test.cjs` | the build parses, the manifest reaches claude.ai only, and the adapter matches the desktop copy's while both exist |
