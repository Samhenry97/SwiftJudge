---
name: dev-check
description: Look at a page on the local dev server with the Chrome DevTools MCP. Use to screenshot a change, compare two CSS variants, check light and dark mode, check for console errors, or confirm a page renders before telling Sam it works.
---

# Checking a change in the dev server

The browser is the `chrome-devtools` MCP server from the `chrome-devtools-mcp` plugin. Its tools are `new_page`, `navigate_page`, `take_snapshot`, `take_screenshot`, `evaluate_script`, `emulate`, `list_console_messages` and so on. If they aren't in your tool list, the plugin loaded after the session started. Ask Sam to restart the session rather than working around it.

## 1. Make sure the dev server is up

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5174/
```

A 200 means it's up. Otherwise start `pnpm dev` in the background and poll until 5174 answers. Vite hot-reloads, so edits show up on the next page load.

## 2. Open the page

`new_page` with `url: "http://localhost:5174/..."`. It returns the page list. Pass that `pageId` to every later call.

Chrome runs headless, set in `~/.config/cd4a/config.json`, so no window opens. It uses its own profile at `~/.cache/chrome-devtools-mcp/chrome-profile`, which persists between sessions. If a page bounces to sign-in, ask Sam to set `headless` to `false`, restart, sign in once and switch it back.

## 3. Look at it

Screenshots are the expensive part, because image tokens grow with pixel count. In order of preference:

1. **Text questions need no image.** To check that something renders, use `evaluate_script` to return what you need, e.g. `() => document.querySelector('h1').innerText`.
2. **Screenshot one element.** `take_snapshot` gives every element a `uid`. Then call `take_screenshot` with that `uid`, `format: "jpeg"` and `quality: 70`. For big pages pass `filePath` to save the snapshot and grep for the uid instead of reading the whole tree.
3. **Viewport only when layout is the question.** Use `take_screenshot` with no `uid`, still as jpeg. Avoid `fullPage` unless you really need the whole page.

When you've looked at it, tell Sam what you saw. Don't just say it rendered.

## Light and dark mode

Check both modes for any visual change. Switch with `emulate` and `colorScheme: "dark"` or `"light"`, unless the page has a saved theme cookie, in which case set the cookie or click the toggle.

## Comparing two styles without editing files

Inject the other variant, then screenshot again:

```js
() => {
	const s = document.createElement('style');
	s.textContent = `.board td { padding: 0.25rem !important; }`;
	document.head.append(s);
}
```

This only changes the page in that tab, and a reload clears it. If Sam wants to compare variants in their own browser, edit the source instead.

## Other useful checks

- **Console errors:** `list_console_messages` with `types: ["error", "warn"]`.
- **Mobile:** `emulate` with `viewport: "390x844x3,mobile,touch"`.
- **Projector:** `emulate` with `viewport: "1920x1080x1"` for the scoreboard.
- **Reduced motion:** `emulate` with `prefersReducedMotion: "reduce"`. Each `emulate` call replaces the previous settings, so pass everything you need at once.
