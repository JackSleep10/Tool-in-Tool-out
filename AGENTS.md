# GSE STORE TOOL-IN & OUT — Workspace Rules

## Mandatory Google Apps Script (GAS) Deployment Sequence
Every change to the frontend (`src/`, `index.html`) or backend (`gas/`) that is meant to go live MUST execute ALL four steps in order:
1. Build single-file frontend bundle: `node "node_modules/vite/bin/vite.js" build`
2. Sync bundle into GAS project: `Copy-Item -Force "dist\index.html" "gas\index.html"`
3. Upload source to GAS (`@HEAD`): `node "node_modules/@google/clasp/build/src/index.js" push`
4. Update the production Web App deployment (`@<version>`):
   `node "node_modules/@google/clasp/build/src/index.js" deploy -i AKfycbwFrI5N6LtVDguJgxs4hNjj7SZE4eg0_yikz11v2TGJqSJtG-ISQy1anJEOLMAYs8rM -d "<short summary>"`

Never stop at `clasp push` alone — the live `/exec` URL stays pinned to the deployed version until `clasp deploy -i ...` completes.

## Windows Tooling & CLI Execution
- The workspace path (`D:\Project Tool in & Tool out`) contains `&` and PowerShell ExecutionPolicy blocks `npm.ps1`.
- Always invoke Node tools directly:
  - Tests: `node "node_modules/vitest/vitest.mjs" run`
  - Lint: `node "node_modules/eslint/bin/eslint.js" . --ext js,jsx --report-unused-disable-directives --max-warnings 0`
  - Build: `node "node_modules/vite/bin/vite.js" build`
  - Clasp: `node "node_modules/@google/clasp/build/src/index.js" <cmd>`
- For git commits in this repo, include author metadata explicitly if local config is unset:
  `git -c user.name="JackSleep10" -c user.email="222407568+JackSleep10@users.noreply.github.com" commit -m "..."`

## Architecture & Security Invariants
- `doGet` in `gas/Code.js` only accepts `READ_ONLY_GET_ACTIONS` (`GET_ALL_DATA`, `GET_FULL_HISTORY`, `AUTH_STATUS`). All mutations require `POST` or `google.script.run.apiRequest` under `ScriptLock`.
- Authentication is Store-ID based (`ALLOWED_STORE_IDS` in `gas/Code.js`) with sliding `CacheService` tokens; server-side handlers always enforce `session.store_id` for `staff_issuer`, `staff_receiver`, and `marked_by`.
- GAS `HtmlService.setFaviconUrl()` requires a publicly accessible `.png` or `.ico` HTTPS URL (currently `https://raw.githubusercontent.com/JackSleep10/Tool-in-Tool-out/main/public/favicon.png`); `<link rel="icon">` inside `index.html` does not override the outer `script.google.com` tab icon.
- Never run write mutations (`BORROW`, `RETURN`, `BATCH_TRANSACTIONS`, `MARK_UNSERVICEABLE`, `MARK_SERVICEABLE`) against the live production Google Sheet during automated smoke checks — use read-only probes (`AUTH_STATUS`, `GET_ALL_DATA` + `AUTH_LOGOUT`) and Vitest VM mocks for write tests.
