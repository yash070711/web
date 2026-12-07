---
name: verify
description: Run VeriDex Product Studio on a scratch copy and drive it in headless Edge to confirm a change works.
---

# Verifying Product Studio

## Launch (never against the real `database/`)

The app writes to `database/*.json` as you use it, and publishing or deleting can't be undone. Copy it first:

```bash
D=$(mktemp -d); cp -r server.js package.json public database "$D"/
cd "$D" && PORT=4101 npm start        # no install or build step
```

Port 3000 is usually the developer's own server. Static files are read per request, so no restart after editing `public/`.

## Drive

No browser tooling is installed. Start headless Edge with `--headless=new --remote-debugging-port=<port> --user-data-dir=<temp dir>` and drive it over the DevTools protocol with Node's built-in `WebSocket`. Accept or refuse `confirm()` through `Page.handleJavaScriptDialog`. Stop servers by listening port afterwards: killing the `npm` shell can leave `node` running.

Pages: `/index.html` (catalogue), `/create-product.html`, `/product-version.html?id=`, `/coverage-config.html?id=&step=2..8` (`?dv=` for distributed versions), `/coverage-form.html`, `/distribution.html`, `/acord.html`, `/audit-log.html`.

## Flows worth driving

- Premiums: step 5 "Try it out" (base rate), step 7 "Final factor preview", step 8 "Try it out" (final premium). The step 8 tester asks the account factor as a typed number.
- Publish (`#publish`), then "+ New version", publish again, flip the Active switch, check `/distribution.html`.
- Binding MGA and Program Business products (stored as `Non-fronting` / `Fronting`; Program Business setup is optional), MGU role from the top-bar dropdown.

## Gotchas

- Wait for `#subtitle` to contain `PRD-` on version pages; large rating tables take over 10 s to render on step 6.
- Inside nested tables, select rows with `:scope > tbody > tr`.
- Role is kept in `localStorage`; a fresh browser profile starts as Carrier.
