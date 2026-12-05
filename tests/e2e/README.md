# MDFriday Digital Garden — E2E (`tests/e2e`)

Owned by **obsidian-digital-garden**. Does **not** modify `obsidian-publish`.

## What this suite covers

| Test | Type | Asserts |
|------|------|---------|
| `00-packaging` | Local | `mdfriday-garden` manifest, smoke-vault plugin install, `@mdfriday/core` not `file:` |
| `01-guest-garden-folder` | Staging network (headless) | Guest mint → folder bind/build/publish → `share.fsky.top` 200 → `expiresAt` ≈ **7d** → client `obsidian-garden/<ver>` |
| `07-guest-garden-brew` | Staging network (headless) | Same path with catalog **`brew`**: publish → wiki chrome (explorer/search/Beer) → no caps-css template errors |
| `03-access-headless` | Staging network (headless) | **G2 access MVP**: guest protect folder → publish ciphertext → no plaintext canary → public `session`/`keys` + AES-GCM unlock; wrong key fails. Spec: `arch/encryption-system/garden-access-e2e.md` |
| `04-access-multiscope-dashboard` | Staging network + Dashboard UI | **G4**: public homepage + independent `docs`/`members` scopes → Dashboard multi-grant key unlocks both; single-scope key cannot cross; revoke re-locks |
| `05-commerce-publish` | Staging network | Commerce stub pages on publish; purchase zone hidden without offers; store shell empty without catalog |
| `06-commerce-author-reader-journey` | Staging + Creem test (**opt-in**) | **G6** authoritative happy path: Personal → register + catalog scopes → plugin-equivalent Sales setup → publish → stamp store catalog → reader purchase (lock page + store.html) → Key unlocks docs. Spec: `arch/commerce/12-e2e-author-reader-journey.md` |
| `08-commerce-setup-before-publish` | Staging + Creem test (**opt-in**) | **G6b** setup-first closed loop: register → POST scopes → Creem/Offer (`offer_not_ready`) → publish → sellable → store stamp → unlock (no Dashboard required) |
| `09-commerce-store-themes` | Staging (**opt-in**) | Store page shell across canopy/folio/quartz with synthetic `params.mdf.store` (no Creem) |
| `ui/02-ui-guest-garden-folder` | **Headed Obsidian UI** (macOS) | Launch real Obsidian → click `Garden` → Publish panel → public URL 200 |
| `ui/04-ui-commerce-journey` | **Headed Obsidian** + Chromium (**opt-in**) | Share: Publish → Sales → Creem → unlock |
| `ui/05-ui-commerce-domain-journey` | **Headed Obsidian** + Chromium + DNS (**opt-in**) | Domain: Publish → Automatic Aliyun → DomainPicker → Publish → Sales → unlock on hostname |

Headless tests use the same path as the plugin (`@mdfriday/core` + Garden `theme-config`), not Obsidian UI.

## Headless (CI required)

```bash
cd /Users/sunwei/github/sunwei/workspace/obsidian-digital-garden
npm run test:e2e:staging

# Brew theme only (Beer-source wiki publish path):
npm run test:e2e:brew:staging
```

Theme-side brew↔quartz functional parity (staging demos):

```bash
cd /Users/sunwei/github/sunwei/workspace/theme
pnpm verify:brew
```

Linux CI runs packaging only (`E2E_SKIP=1` for the network suite) via `.github/workflows/ci.yml`. The UI suite is **not** part of that job.

## Headed UI E2E (local Obsidian — you can watch)

Requires `/Applications/Obsidian.app`. Uses a dedicated `--user-data-dir` so your normal vaults/session stay untouched, launches Obsidian **headed** with `--remote-debugging-port`, and drives clicks with Playwright CDP.

```bash
# Keep the published site for manual inspection:
E2E_KEEP_DATA=1 npm run test:e2e:ui:staging

# Default: publish then DELETE the staging project
npm run test:e2e:ui:staging
```

Env:

| Var | Default | Meaning |
|-----|---------|---------|
| `MDF_E2E_ENV` | `staging` | Only staging supported today |
| `E2E_SKIP=1` | — | Skip network headless suite (`01-…`, `03-access-headless`) |
| `E2E_SKIP_UI=1` | — | Skip UI suite |
| `E2E_KEEP_DATA=1` | — | Do not DELETE the staging project after run |
| `MDFRIDAY_CORE_DIR` | sibling `../core` | Override core package (headless only) |

### UI path notes

Obsidian’s file **context menu does not open** under Electron CDP mouse events (known limitation). The UI test therefore:

1. Clicks the `Garden` folder in the file explorer (visible).
2. Opens the publish panel the same way **Open in MDFriday Digital Garden** does.
3. Clicks the real **Publish** / **Publish again** button in the panel.
4. Waits for the **Published** result URL (building progress is visible).

If Obsidian.app is missing, `test:e2e:ui` skips cleanly so Linux CI stays green.

### Trust / first open / Restricted Mode

The harness writes a fresh Obsidian profile that already lists `tests/smoke-vault` as an open vault (avoids `obsidian://open?path=` “Vault not found” on first URI open).

**Restricted Mode** is turned off by pre-seeding `localStorage[enable-plugin-<vaultId>]=true` and reloading — **not** by clicking “Trust author and enable plugins” (that Obsidian button opens Settings → Community plugins, which this suite must never visit). The plugin is already installed at `tests/smoke-vault/.obsidian/plugins/mdfriday-garden` from `npm run build:smoke`. If Community plugins UI appears, the harness closes it and does not click Download/Install/Browse.


## Access control (G2 headless MVP)

`03-access-headless` proves protect → publish encrypted folder on staging → unlock via public API (no Obsidian.app, no Dashboard UI yet).

```bash
# Full headless suite (00 + 01 + 03), after smoke build:
npm run test:e2e:staging

# Only the access closed loop:
MDF_E2E_ENV=staging node --test --test-timeout=360000 tests/e2e/03-access-headless.test.ts

# Keep the staging project for inspection:
E2E_KEEP_DATA=1 MDF_E2E_ENV=staging node --test --test-timeout=360000 tests/e2e/03-access-headless.test.ts
```

Account path today: **guest mint** (same as `01`). First root/folder protected publish returns I3 `sharedKeys`. G3 (headed multi-scope publish) and G4 (Dashboard multi-grant) are separate files — see `arch/encryption-system/garden-access-e2e.md`. Protection is set on page frontmatter, not a sidebar Access panel.

## Access control (G3 headed UI)

`ui/03-ui-access-journey` drives real Obsidian with a **multi-scope page-frontmatter** fixture (public home + `docs` / `members` protected notes). There is **no** sidebar Access settings editor — Advanced only keeps a Dashboard “manage keys” link. Publish via the panel, then assert home readable and both details locked. Dashboard multi-grant unlock/revoke is covered by G4. Does **not** open Community plugins.


## Access control (G4 multi-scope + Dashboard)

`04-access-multiscope-dashboard` publishes a folder whose **homepage stays public** and two notes use independent scopes (`docs`, `members`). Auto `sharedKeys` are **not** issued. The staging creator opens `https://fsky.top/dashboard/access/?id=` in Playwright, issues a key granted to **both** scopes (unlocks both pages), a docs-only key (fails on members), then revokes the multi-grant key.

Requires sibling `cloudflare/.staging.vars` (`JWT_SECRET`, `CLOUDFLARE_ACCOUNT_ID`) and wrangler auth — same as Cloudflare `npm run e2e:access`.

```bash
npm run build:smoke
MDF_E2E_ENV=staging node --test --test-timeout=480000 tests/e2e/04-access-multiscope-dashboard.test.ts

# Or:
npm run test:e2e:access:staging
```

Also honors `E2E_SKIP=1`, `E2E_SKIP_ACCESS=1`, `E2E_KEEP_DATA=1`.


## Commerce author→reader journey (G6, opt-in)

Authoritative end-to-end path for selling access (see `arch/commerce/12-e2e-author-reader-journey.md`).
Not part of default `test:e2e:staging` (needs Creem test key + Personal bootstrap).

```bash
# Store shells across canopy/folio/quartz first (synthetic catalog, no Creem)
E2E_COMMERCE=1 MDF_E2E_ENV=staging npm run test:e2e:commerce:store-themes:staging

# Share-host full journey (G6 + G6b setup-before-publish)
E2E_COMMERCE=1 MDF_E2E_ENV=staging npm run test:e2e:commerce:staging

# Only setup-before-publish closed loop (G6b)
E2E_COMMERCE=1 MDF_E2E_ENV=staging npm run test:e2e:commerce:setup:staging

# Watch the browsers (Dashboard / Creem checkout / unlock)
E2E_HEADED=1 E2E_COMMERCE=1 MDF_E2E_ENV=staging npm run test:e2e:commerce:staging

# Keep the site for manual inspection
E2E_KEEP_DATA=1 E2E_COMMERCE=1 MDF_E2E_ENV=staging npm run test:e2e:commerce:staging

# Custom domain (Aliyun + CF SaaS; SSL wait ~5–15 min)
E2E_COMMERCE=1 E2E_COMMERCE_DOMAIN=1 MDF_E2E_ENV=staging npm run test:e2e:commerce:staging
```

Requires sibling `cloudflare/.staging.vars` (`JWT_SECRET`, `CLOUDFLARE_ACCOUNT_ID`, `E2E_CREEM_TEST_API_KEY` — never platform `CREEM_API_KEY`). Domain path also needs `ALIYUN_*`, `E2E_EXTERNAL_DOMAIN`, `SAAS_ZONE_ID`, `CLOUDFLARE_API_TOKEN` / `CF_API_TOKEN`, `CNAME_TARGET`.

Cloudflare `11` / `12` / `13` remain step-level suites (subscription, domain regression, after-sales, Dashboard order copy).

## Headed full commerce journeys (opt-in)

Chromium is **headed by default**; `E2E_HEADLESS=1` hides it. Obsidian is always headed.

| Suite | Path |
| --- | --- |
| `ui/04` | Obsidian Publish → Sales → Creem → unlock on **share** |
| `ui/05` | Obsidian Publish → **Automatic Aliyun** domain (plugin service) → DomainPicker select → Publish (custom) → Sales → unlock on **custom domain** |

```bash
# Share (ui/04)
E2E_COMMERCE=1 MDF_E2E_ENV=staging npm run test:e2e:ui:commerce:staging

# Custom domain (ui/05) — needs Aliyun + CF SaaS; ~5–15 min for SSL
E2E_COMMERCE=1 E2E_COMMERCE_DOMAIN=1 MDF_E2E_ENV=staging npm run test:e2e:ui:commerce:domain:staging
```

API-only / no Obsidian: G6 `test:e2e:commerce:staging` (+ `E2E_COMMERCE_DOMAIN=1` for domain).

## Not covered (yet)

- Claim / Free upgrade OAuth
- Subscribe form end-to-end (non-commerce audience)
- Native OS right-click context menu (CDP limitation; panel path covers the same publish handler)
