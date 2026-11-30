# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.4.2] - 2026-11-30

Security hardening, a documentation pass and CI pinning. No schema change and no change to the ledger format: upgrading from 0.4.1 needs no migration. Read the advisory in SECURITY.md.

### Security

- Upstream redirects are no longer followed on `/v1/chat/completions`, `/v1/messages` and `/mcp/*` (`redirect: "manual"`); a 3xx answer is refused and journaled as `upstream_unreachable`. Before this change a malicious or misconfigured upstream could redirect a request, with its provider key or MCP server headers, to another host.
- `/mcp/*` validates the `Origin` header on every method (MCP Streamable HTTP requirement, DNS rebinding protection). Requests without `Origin` are unchanged; any other `Origin` answers 403 unless listed in the new `GARDAGENT_MCP_ALLOWED_ORIGINS`. Refusals are logged by the server and not written to the ledger.
- Gate large declared and chunked POST bodies on /v1/* and /mcp/* by resolving agent keys before parsing; handlers authenticate afresh after parsing to enforce revocation, key rotation and current policy. Small declared bodies and non-POST methods perform no pre-parse lookup. Only active agents retain the 10 MiB limit, including agents verified through the bounded fail-open outage cache. Other bodies over 64 KiB receive the existing 413 body-limit error for both Content-Length and chunked transfers; small bodies keep their existing authentication and outage responses. Authentication failure accounting runs once per request.
- Approval argument summaries now redact sensitive key values and recognized credential strings recursively before truncation. `GARDAGENT_REDACT_KEYS` adds operator-defined key substrings to the defaults. Ledger fingerprints and approval binding to the full arguments are unchanged. Existing approval rows keep their original summary and may contain credentials. Operators who need to purge them can stop the gateway, back up the database under their retention policy, and have a database administrator remove the affected rows from the `approvals` table before restarting. Removing pending rows prevents their decisions; clients must submit new calls. Ledger entries are retained unchanged. Rotate credentials exposed in historical summaries or exports as appropriate.

### Documentation

- Document tool name matching (case-sensitive, byte-exact, annotations ignored), the `approvalTools` limit when an upstream normalizes names, the meaning of observe mode, redirect handling and Origin validation; CI actions are now pinned to commit SHAs.

### Added

- Content-Security-Policy and basic hardening headers for the admin console and its assets, scoped to console paths without applying the console CSP to API responses.

## [0.4.1] - 2026-11-15

Correctness and security fixes only, found by an independent read-only review of the 0.4.0 tag. No schema change and no change to the ledger format or to any stored hash: upgrading from 0.4.0 needs no migration. Read the first two entries and the [security advisory](SECURITY.md#security-advisories) if you run 0.4.0 or earlier with MCP servers in enforce mode.

### Security

- **A disabled agent could still use MCP.** The MCP route never checked that the agent was active, so an agent disabled by an operator kept running allowed read tools, and write tools after approval, with its existing key. A disabled agent is now refused before rate limiting, method admission and approval (HTTP 403 with JSON-RPC `-32000` for requests, HTTP 202 for notifications), with one `denied` ledger row, reason `agent_disabled`, and no upstream call. In observe mode the call continues and the row records `observed:agent_disabled`. Affects 0.4.0; the check is also absent from the 0.3.0 source.
- **SSE framing could hide a forbidden server request from enforce-mode filtering.** The event splitter recognised only LF and CRLF line endings while the SSE format also allows a lone CR, and the gateway forwarded the original upstream bytes after screening only the message it had parsed. A malicious or compromised MCP server could send a message the gateway never screened (for example `sampling/createMessage`) in the same stream. The splitter and the data parser now treat LF, CRLF and CR consistently, and the gateway re-serialises only the messages it has screened (`event: message` plus `data:`), dropping comments and the `id:`, `retry:` and unknown fields. Affects 0.4.0.

### Fixed

- Ledger verification in the gateway (`GET` and `POST /admin/ledger/verify`) now applies the same approval correlation as the standalone verifier: a call that references an approval needs an earlier allowed decision for the same approval, agent and arguments hash. Until now the gateway could report `valid: true` for a correctly hashed chain that the standalone verifier rejects. The hash chain itself was always checked. Re-run verification on exports you rely on.
- Approvals that were pending when a 0.3.0 database was migrated carry no policy revision. Deciding one after the upgrade produced a valid ledger that the standalone verifier rejected with `invalid_approval_decision`. A decision may now omit `policyRev` only when no format-2 approval request with the same reference exists in the export (a migrated approval has none). Nothing is backfilled and no stored hash changes; the rule is written in the [ledger format](docs/ledger-format.md) and tested in the standalone verifier, in core verification and in a migration-to-export test.
- Rate-limited MCP requests now answer HTTP 429 with the `Retry-After` header and the unchanged JSON-RPC `-32004` body; they used to answer HTTP 200, so HTTP-level monitoring and retry logic counted the refusal as a success. Notifications already answered 429. **Behaviour change:** a client that matched on HTTP 200 plus `-32004` must now also handle HTTP 429.

## [0.4.0] - 2026-11-12

### Breaking changes

- MCP non-tool pass-through is replaced by explicit governance. In enforce mode unsupported methods and server requests are refused without forwarding; initialization, listings and declared notifications are governed and journaled, ping is handled locally, and listings/capabilities are filtered. GET/DELETE and batches are refused. Observe mode records policy violations while relaying them; malformed framing remains refused. See [the matrix](docs/mcp-matrix.md).
- PostgreSQL startup now requires a complete 0.3.0 baseline or a recognized versioned schema. Incomplete unversioned schemas and newer schema versions are refused. Numbered migrations commit transactionally under an advisory lock; rollback requires a matched backup and executable, not down migrations. See [the upgrade guide](docs/upgrade-0.3-to-1.0.md).
- New ledger entries use format 2 with hashed optional policy, operator and approval references. Historical format 1 entries and hashes remain unchanged; verifiers must understand version ordering and reject unknown versions. See [the ledger contract](docs/ledger-format.md).

### Added

- Named, revocable operator tokens, immutable policy revisions captured at admission, operator-attributed administration and approval decisions, correlated approval rows, and bilingual console mandate metadata. Tokens establish credential possession, not human identity; bootstrap remains available. Migration preserves historical ledger hashes and spend.
- Optional per-agent rolling-minute and concurrency limits shared by both model endpoints and MCP, with journaled zero-cost refusals before budget reservation and Retry-After (HTTP 429 for model calls and MCP notifications; MCP requests currently use HTTP 200 with JSON-RPC `-32004`, a readiness gap). Counters are process-local and reset on restart; default limits remain unlimited.
- Sequence-paginated NDJSON export with a captured head, externally retained checkpoints and checkpoint-aware verification. Tail truncation or consistent replacement is detectable only relative to a checkpoint kept outside the database.
- Dependency-free standalone offline verifier with independent hashing, complete export validation, external checkpoint comparisons and text/JSON output.
- Written API, ledger, schema and mandate contracts, historical golden fixtures and regression tests preserving version 1 verification.
- Human-only, opt-in real-Anthropic harness and synthetic usage/cost tests for plain and streaming responses; cache counts use the configured input rate. The endpoint passed one recorded real-provider run (one model, plain and streaming, usage and cost check) and remains format-compatible beyond that scope.
- Chromium tests against the built console and a real gateway with MemoryStore cover login, agent creation, approval decisions, ledger filters, integrity results and language switching. `pnpm test:e2e` is configured in CI; final execution evidence remains required.
- Local Compose profile with Ollama, authenticated first-run instructions, three runnable SDK/MCP examples and documentation drift checks. Under ten minutes remains an unmeasured target.
- Release workflow configuration for keyless image-index signing, SPDX SBOM and SLSA provenance, with [verification instructions](docs/verify-release.md). Publication and the first signed release remain human-only and unverified.
- [0.3.0 upgrade/restore guide](docs/upgrade-0.3-to-1.0.md) and [v1 readiness evidence and gaps](docs/v1-readiness.md); READMEs and operational documentation reconciled with implemented governance, operators, limits, migrations and checkpoint guarantees. No version bump or release tag.

### Fixed

- Login validation errors follow the French/English language switch immediately.
- Restart validation classifies failures and checks ledger coverage, orphan reservations and spend consistency. Historical 0.3.0 unclassified errors cannot be reconstructed; requests now time out after 120 seconds rather than hanging indefinitely.
- Gateway tests synchronize on observable state instead of short fixed delays; MCP migration fixtures use isolated schemas. Browser fixtures close idle connections during teardown.

## [0.3.0] - 2026-11-11

### Upgrade notes (behavior changes)

Read these before upgrading from 0.2.x.

- `GARDAGENT_ADMIN_TOKEN` must be at least 32 characters; the gateway refuses to start with a shorter value.
- Creating an agent requires an explicit budget: `POST /admin/agents` answers 400 unless `dailyBudgetUsd` is positive, or is 0 together with `"unlimited": true`. Scripts that omitted the budget must be updated. Existing agents and `PATCH` are unchanged.
- The root `docker-compose.yml` publishes the gateway on `127.0.0.1:8080` only. Put a reverse proxy in front of it, or use the `deploy/` stack, to reach it from other hosts.
- New environment variables: `GARDAGENT_AUTH_FAIL_LIMIT` (default 10; 0 disables the limit), `GARDAGENT_AUTH_FAIL_WINDOW_MS` (default 60000) and `GARDAGENT_TRUST_PROXY` (default off; `true` in the `deploy/` production stack). Failed authentications from one address now get 429 with `Retry-After`.
- `pnpm report` now writes an English usage report titled "Gardagent usage report" (it used to write a French note); the numbers and command options are unchanged.

### Added

- `GARDAGENT_AUTH_FAIL_LIMIT`, `GARDAGENT_AUTH_FAIL_WINDOW_MS` and `GARDAGENT_TRUST_PROXY` (see Security).
- Console: a "No cap (unlimited)" checkbox on the agent creation form.
- `docs/reference.md` (behavior reference moved out of the README), `docs/self-hosting.md` and a documentation index (`docs/README.md`).
- GitHub project files: YAML issue forms and issue chooser, a pull request template, the Contributor Covenant 2.1 Code of Conduct, and a rewritten `SECURITY.md` built around GitHub private vulnerability reporting.
- A release workflow that publishes the container image to `ghcr.io` on version tags, and a CI build step and high-severity dependency audit.
- Usage report section in the README and `README.fr.md`.

### Changed

- `pnpm report` generates a neutral English "Gardagent usage report" (Summary, Agents, Denied requests by reason, Would have been blocked, Notes, About this report) instead of a French diagnostic note; `describeReason` replaces the exported `translateReason`. Computed figures and command options are unchanged.
- The README was rewritten for developers (quick start, configuration, security model, limitations) and `CONTRIBUTING.md` updated (prerequisites, test setup, definition of done); `README.fr.md` brought in line.
- Package versions are now 0.3.0 in the root and the four workspaces; the gateway `User-Agent` (`Gardagent/<version>`) follows `apps/gateway/package.json`.
- Documentation wording: the "pilot zero" end-to-end validation is now described as an end-to-end validation harness. Only
  text changed: the `tools/pilot-zero` directory, the `docs/pilot-zero*.md` file names, the `PZ_*` environment variables
  and the harness agent names are unchanged. The harness summary banner now reads `=== VALIDATION ROUND SUMMARY ===`.
- Validation reports under `docs/` no longer contain local paths or test-server host names (replaced by placeholders).
- Deployment kit, environment templates and contributing notes use neutral self-hosting wording.
- Package metadata: the root and every workspace `package.json` now declare `"license": "Apache-2.0"` and the repository URL;
  the root description is in English.

### Fixed

- A positive daily budget below 1 micro-USD (for example `dailyBudgetUsd: 0.0000001`) was rounded to 0, which means "no cap", so `POST /admin/agents` created and `PATCH /admin/agents/:id` turned an agent into an unlimited one. Both now refuse any positive budget that rounds to 0 with a 400 (minimum 0.000001 USD; `0` with `unlimited: true` on creation and `PATCH` `0` are unchanged), through one shared validation, and the console forms show the same message in English and French.
- Model names that are properties of `Object.prototype` (`constructor`, `__proto__`, `toString`, ...) gave a NaN cost, so a budget-limited agent allowed on such a name was never stopped. The price lookup now only reads the table's own, well-formed entries; unknown models still use the fallback price, and a cost is never NaN or infinite (non-finite token counts count as zero; an invalid fallback price throws).

### Security

- Upgraded `@fastify/static` from 8.3.0 to 10.1.10, which clears the advisories reported by `pnpm audit --prod` (path traversal through non-normalized `..` segments, non-canonical path authorization bypass, and the `glob`/`minimatch` advisories reached through it).
- The root `docker-compose.yml` publishes the gateway on `127.0.0.1:8080` only, and the gateway logs a startup warning when it listens beyond loopback without `GARDAGENT_ADMIN_ALLOWED_CIDRS` set. The allow-list itself is enforced by the Caddy proxy of `deploy/`, not by the application.
- `GARDAGENT_ADMIN_TOKEN` must be at least 32 characters; shorter values are refused at startup (the installer's `openssl rand -hex 32` produces 64).
- Failed authentications (admin token and agent keys) are limited per source address: after `GARDAGENT_AUTH_FAIL_LIMIT` failures (default 10; 0 disables the limit) in `GARDAGENT_AUTH_FAIL_WINDOW_MS` (default 60 s) the address gets 429 with `Retry-After`, before the body is read. `GARDAGENT_TRUST_PROXY` selects how the client address is derived (default off; `true` in the production compose stack, where Caddy is the only entry point).
- The ledger gets one `invalid_key` row per source address and window instead of one per rejected request; the other failures are aggregated in an `invalid_key_repeated:<count>` row. Chain format and hashing are unchanged.
- Requests on `/v1/*` and `/mcp/*` without a well-formed agent key may send at most 64 KiB of body (413 above).
- Agent creation requires an explicit budget: a missing `dailyBudgetUsd` used to create an agent with no cap. `POST /admin/agents` now answers 400 unless `dailyBudgetUsd` is positive, or is 0 together with `"unlimited": true`. The console form has an empty budget field and a "No cap (unlimited)" box. Existing agents are not modified; `PATCH` is unchanged.
- CSV export: spreadsheet-formula neutralisation (`=`, `+`, `-`, `@`, tab, carriage return) now also applies to the `action` column, not only to agent, model and reason.
- The ledger spool file is created with mode 0600 (and its directory with 0700 when the application creates it). Existing files and directories keep their mode.
- `.dockerignore` now excludes every `.env` file (including `deploy/.env`), `deploy/backups`, `.git`, `.github`, `node_modules`, logs and spool files from the Docker build context, so none can end up in an image layer.
- Documented a known limitation: MCP governance and the ledger cover `tools/call` only; `resources/read`, `prompts/get` and the other MCP methods pass through without rules or ledger rows (README known limitations, `docs/industrial-setup.md`). Behavior unchanged.
- The admin authentication-failure limiter no longer accumulates a count per ended window and per eviction (it is never drained); its memory stays bounded. Blocking behavior is unchanged.

### Removed

- `docs/guide-installation-pilote.md` (a French installation guide written for a single-site pilot), replaced by
  `docs/self-hosting.md` (English, for operators). The technical content (install, TLS, admin allow-list, agents, backups,
  removal) was kept.

## [0.2.2] - 2026-10-31

Sections for 0.2.0 (2026-10-22), 0.2.1 (2026-10-22) and 0.2.2 were never written separately; the entries below cover all three.

### Added

- Observe mode can fail open when PostgreSQL is down (`GARDAGENT_DB_OUTAGE=fail-open`, observe mode only): traffic is forwarded and ledger rows are fsynced to the spool first; spool size cap `GARDAGENT_SPOOL_MAX_BYTES`; MCP writes and approvals refused during the outage; `/health` reports `ledger` status.
- `POST /admin/agents/:id/rotate-key`: replaces an agent's key (same id, policy and history), new key returned once, old key refused at once, cache dropped synchronously, audited; "Renouveler la clé" in the console.
- `GET /admin/spend-check` and a console banner: agents whose `agent_spend` differs from their ledger cost for the current UTC day.

### Fixed

- Validation harness: agents it creates are deactivated at the end of every run (failures included), and criterion (c) pairs only with ledger rows whose upstream status is 200.
- A stream in flight when PostgreSQL went away was held back for about 17 s before its end (settlement and ledger write waited for the driver's TCP/pool timeouts, 3 attempts), and the first request after the drop for about 3 s. Request-path database calls are now bounded in both outage policies (`GARDAGENT_DB_CALL_TIMEOUT_MS`, default 600 ms; `GARDAGENT_DB_PROBE_TIMEOUT_MS`; `GARDAGENT_DB_CONNECT_TIMEOUT_MS`), a timeout flags the database down at once, and a ledger write abandoned on timeout is never committed later (no duplicate with the spooled copy).
- A PostgreSQL connection lost while checked out between two queries no longer crashes the gateway process.

## [0.1.0] - 2026-10-21

### Added

- OpenAI-compatible proxy endpoint (`POST /v1/chat/completions`) with streaming support.
- Anthropic-format proxy endpoint (format-compatible, not yet verified against the provider) (`POST /v1/messages`) with streaming support.
- Per-agent `ga_…` keys; the real provider key stays inside the gateway.
- Per-agent model allow-lists.
- Atomic daily budget reservation and settlement.
- Hash-chained append-only ledger for requests, responses and admin actions.
- MCP proxy with tool allow-lists for `tools/call`.
- Human approval flow for sensitive MCP tools.
- Observe-only mode for non-blocking oversight.
- Admin console with dashboard, agent management and ledger viewer.
- CSV export of the ledger.
- Markdown report generator (`pnpm report`): agents, spend and ledger integrity from the admin API.
- Installation kit for self-hosting.
- Hardened deployment kit (TLS via Caddy, admin network allow-list, token rotation).
- Tailscale access option.
- End-to-end validation harness (`tools/pilot-zero`), including a deterministic ledger spool fault test.

### Changed

- Hardening found by the end-to-end validation: fail-closed ledger (requests are refused with 503 while the ledger or database is
  unavailable, including the first request after the database drops, without calling the provider); ledger write
  retries, then append-only spool replayed in order, never losing an entry; `/health` reports `mode`, database state
  and `spoolBacklog`.
- Real-server installation fixes found on an Ubuntu 26.04 VPS (Caddy TLS with IP addresses, health check in the
  self-hosting guide, deployment scripts).
