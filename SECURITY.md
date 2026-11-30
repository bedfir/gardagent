# Security policy

## Reporting a vulnerability

Please report security vulnerabilities **privately**, through GitHub:

1. Open the **Security** tab of this repository.
2. Choose **Report a vulnerability** (GitHub private vulnerability reporting).
3. Describe the issue, the affected version, and steps to reproduce it. Do not include real secrets or real data.

Do not open a public issue, pull request or discussion for a vulnerability, and do not disclose it publicly before a fix
is available.

## What to expect

Gardagent is maintained by volunteers, so everything below is **best effort**, not a commitment:

- We aim to acknowledge a report within about 7 days.
- We will tell you whether we consider it a vulnerability, and keep you informed while we work on a fix.
- Fix times depend on severity and on maintainer availability; we cannot promise a deadline.
- Disclosure is coordinated: we publish a fixed release and an advisory first, and credit you if you wish. If a report
  receives no answer from us after a reasonable time, you are free to disclose it responsibly.
- There is no bug bounty program.

## Supported versions

Only the **latest published release** receives security fixes. Please reproduce the issue on the latest release before
reporting it.

## Security advisories

### 2026-11-30 - fixed in 0.4.2 (affects 0.4.1 and earlier)

Found by the gateway's own weekly review. No exploitation in the wild is known; none was looked for. Upgrade to 0.4.2; no migration is needed.

1. **Upstream redirects were followed with credentials (medium, needs a hostile, compromised or misconfigured upstream).** Affected: 0.4.1 and earlier. The gateway sends the provider key (`/v1/chat/completions`, `/v1/messages`) and the configured MCP server headers (`/mcp/*`) to the upstream. If the upstream answered with an HTTP redirect, the request could be replayed to another host, which could expose those secrets. From 0.4.2 redirects are never followed: a 3xx answer is refused and journaled as `upstream_unreachable`. Workaround until you upgrade: only configure upstreams you control or trust, and rotate any key you suspect.
2. **`/mcp/*` did not validate the `Origin` header (low).** Affected: 0.4.1 and earlier. The MCP Streamable HTTP transport requires servers to validate it against DNS rebinding. A bearer agent key was already required, so the practical exposure was small. From 0.4.2 a request carrying an `Origin` that is not listed in `GARDAGENT_MCP_ALLOWED_ORIGINS` (empty by default) answers 403. Requests without `Origin` are unchanged; if a browser-based MCP client of yours sends one, list it.

Documentation clarified in 0.4.2: tool names are matched case-sensitively, and `approvalTools` assumes the upstream does not normalize tool names (see `docs/reference.md`). See the [changelog](CHANGELOG.md#042---2026-11-30).

### 2026-11-15 - fixed in 0.4.1 (affects 0.4.0)

Two issues were found by an independent read-only review of the 0.4.0 tag. No exploitation in the wild is known; none was looked for. Upgrade to 0.4.1; no migration is needed.

1. **Disabled agents could still use MCP tools (high).** Affected: 0.4.0, and by reading the source the 0.3.0 release too (the older releases were not tested). The MCP route did not check that the agent was active. An agent an operator had disabled kept executing allowed read tools, and write tools after approval, with its existing key. Workaround until you upgrade: rotate the agent's key (the old key then stops authenticating) or remove its tool permissions; do not rely on disabling. Fixed in 0.4.1: a disabled agent is refused before admission and the refusal is journaled as `agent_disabled`.
2. **SSE framing could bypass enforce-mode filtering of MCP server messages (high, needs a hostile upstream).** Affected: 0.4.0 (0.3.0 did not filter server messages). A malicious or compromised MCP server could use a lone carriage return as a line ending so that a forbidden message, such as a `sampling/createMessage` request, was relayed to the client without being screened or journaled. It only matters when the MCP server itself is not trusted and the client accepts that framing. Workaround: none inside the gateway; do not connect untrusted MCP servers. Fixed in 0.4.1: every message is screened and re-serialised by the gateway.

Also fixed in 0.4.1 (correctness, not a security boundary): gateway ledger verification now checks approval correlation like the standalone verifier, legacy 0.3.0 approvals verify, and rate-limited MCP requests answer HTTP 429. See the [changelog](CHANGELOG.md#041---2026-11-15).

## Scope

In scope:

- The gateway application (`apps/gateway`), the core library (`packages/core`) and the admin console (`apps/console`).
- The Docker image built from the `Dockerfile`, the root `docker-compose.yml` and the deployment kit in `deploy/`.
- Bypasses of the documented guarantees: agent authentication, model and tool allow-lists, budgets, human approval,
  and the integrity of the append-only ledger.

Out of scope:

- Behaviors already documented as limitations (see "Known limitations" in the [README](README.md)), for example the fact
  that only MCP `tools/call` is governed.
- Exposure caused by deploying differently from the documentation, for example publishing the gateway port to an
  untrusted network without the reverse proxy of `deploy/`.
- Weak or leaked secrets chosen by the operator, and the security of the model providers or MCP servers behind the
  gateway.
- Denial of service through traffic volume (per-agent limits are optional and process-local, see [rate-limits.md](docs/rate-limits.md)), and findings that require
  administrator access or access to the host.
- Vulnerabilities in third-party dependencies with no demonstrated impact on Gardagent (please report those upstream).

Gardagent is a governance gateway, not a functional-safety system; see [docs/industrial-setup.md](docs/industrial-setup.md).

## Release image verification

For images produced by the release-chain workflow, verify the immutable image index digest, its keyless Sigstore signature, and its attached BuildKit provenance and SPDX inventory before deployment. Follow [the release verification procedure](docs/verify-release.md), including its first-release checklist. Earlier images may lack this evidence, and a failed signing job can leave an unsigned image in the registry.

The signature establishes the GitHub workflow/tag identity that signed the digest; it does not establish code safety or a human operator's identity. The attached inventory and provenance are build-system assertions bound by the signed index. Builds are not reproducible bit for bit. End-to-end publication and verification remain untested until a human pushes a tag and records the checklist results.
