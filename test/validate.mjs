#!/usr/bin/env node
// Offline validation of the Klank agent plugin package. No dependencies: it
// runs anywhere node does, including a clean checkout with no network.
//
// What it proves:
//   1. every JSON file in the repository parses
//   2. no root Agent Plugins manifest (Codex would take its version and MCP
//      servers from it instead of .codex-plugin)
//   3. every MCP server the package declares is the literal production URL (no
//      headers, no variables, no key: clients sign in through the browser; the
//      Devin manifest's is disabled), and
//      the vendor manifests carry their listings and paths but no credential
//   4. every skill's frontmatter is a valid Agent Skills header
//   5. no credential material is checked in
//   6. every tool name a skill mentions is a real, frozen Klank tool
//   7. every script parses and is executable
//   8. the plugin registers no hook
//   9. hermes/ is a portable Agent Plugins package whose skills and scripts are
//      exact copies of the root ones
//  10. every library playbook passes klank-playbook-check
//  11. the company (rhythm, routines, playbooks) passes klank-company-check,
//      and the checker refuses each broken copy in test/company-mutations.py
//
// Check 6 is the one that earns its keep: skills are read by a model on every
// relevant turn, and a mistyped tool name is a call the client cannot make. So
// EVERY backticked bare identifier in `skills/**` must be either a frozen tool
// name (test/tool-names.json, kept in sync with the core repo's TOOLS.md) or
// listed in NON_TOOL_IDENTIFIERS below. Adding a field name to a skill means
// adding it there — that is the point: a typo has nowhere to hide.

import { readFileSync, readdirSync, statSync, accessSync, existsSync, constants } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const notes = [];

const fail = (where, message) => errors.push(`${where}: ${message}`);
const rel = (path) => relative(ROOT, path) || ".";

const SKIP_DIRS = new Set(["node_modules", ".git", ".DS_Store"]);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(ROOT);
const readText = (path) => readFileSync(path, "utf8");
const PRODUCTION_MCP = "https://api.klank.work/mcp";

function readJson(path) {
  try {
    return JSON.parse(readText(path));
  } catch (error) {
    fail(rel(path), `is not valid JSON — ${error.message}`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// 1. every JSON file parses
// ---------------------------------------------------------------------------
const jsonFiles = files.filter((f) => f.endsWith(".json"));
const parsed = new Map();
for (const file of jsonFiles) {
  const value = readJson(file);
  if (value !== null) parsed.set(rel(file), value);
}

const requireFile = (name) => {
  const value = parsed.get(name);
  if (value === undefined) fail(name, "is missing (or did not parse)");
  return value;
};

// ---------------------------------------------------------------------------
// 2. no root Agent Plugins manifest
// ---------------------------------------------------------------------------
// Codex 0.153.4 takes the version and MCP servers from a root plugin.json +
// mcp.json (Agent Plugins) instead of .codex-plugin/plugin.json, so a root
// manifest silently overrides the Codex one. Every client this plugin targets
// reads its own manifest, so the root serves none of them.
for (const name of ["plugin.json", "mcp.json"]) {
  if (files.some((f) => rel(f) === name)) {
    fail(name, "must not exist at the root: Codex would load it over .codex-plugin/plugin.json");
  }
}

// Every MCP server the package declares, wherever it is declared, must be the
// production URL and nothing else: no headers, no env var, no key reference.
function checkServers(where, servers, type) {
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) {
    fail(where, "mcpServers must be an object");
    return;
  }
  const names = Object.keys(servers);
  if (names.length !== 1 || names[0] !== "klank") fail(where, 'mcpServers must hold exactly one server, "klank"');
  const server = servers.klank;
  if (!server) return;
  const keys = Object.keys(server).sort().join(",");
  if (keys !== "type,url") fail(where, `mcpServers.klank must hold only "type" and "url" (found ${keys})`);
  if (server.type !== type) fail(where, `mcpServers.klank.type must be "${type}"`);
  if (server.url !== PRODUCTION_MCP) fail(where, `mcpServers.klank.url must be the literal ${PRODUCTION_MCP}`);
}

// Every vendor manifest uses .mcp.json, with the transport spelled "http".
const dotMcp = requireFile(".mcp.json");
if (dotMcp) {
  const extra = Object.keys(dotMcp).filter((key) => key !== "mcpServers");
  if (extra.length) fail(".mcp.json", `only "mcpServers" is allowed (found ${extra.join(", ")})`);
  checkServers(".mcp.json", dotMcp.mcpServers, "http");
}

// ---------------------------------------------------------------------------
// 3. vendor manifests: listings and paths, no credential wiring
// ---------------------------------------------------------------------------
const VENDOR_MANIFESTS = [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".cursor-plugin/plugin.json", ".plugin/plugin.json", ".devin-plugin/plugin.json"];
for (const where of VENDOR_MANIFESTS) {
  const manifest = requireFile(where);
  if (!manifest) continue;
  if (manifest.name !== "klank") fail(where, `"name" must be "klank"`);
  // Claude Code's userConfig and Cursor's variables existed only to carry a key.
  for (const key of ["userConfig", "variables"]) {
    if (manifest[key] !== undefined) fail(where, `"${key}" must not exist: the plugin carries no credential`);
  }
  const mcp = manifest.mcpServers;
  if (where === ".devin-plugin/plugin.json") continue;
  if (typeof mcp === "object" && mcp !== null) checkServers(where, mcp, "http");
  else if (mcp !== undefined && mcp !== "./.mcp.json") fail(where, 'mcpServers must be "./.mcp.json" when set');
}
// Devin reads .devin-plugin/plugin.json before .claude-plugin and would load
// the root .mcp.json sign-in server, which can't work there (Devin opens a new
// session per call). A non-empty inline map suppresses the root file, so it
// declares the same server, disabled: each agent connects through its own
// klank-<handle> server with its key.
const devin = parsed.get(".devin-plugin/plugin.json");
if (devin) {
  const where = ".devin-plugin/plugin.json";
  const servers = devin.mcpServers ?? {};
  const names = Object.keys(servers);
  const server = servers.klank ?? {};
  if (names.length !== 1 || names[0] !== "klank") fail(where, 'mcpServers must hold exactly one server, "klank"');
  if (Object.keys(server).sort().join(",") !== "disabled,url") fail(where, 'mcpServers.klank must hold only "url" and "disabled"');
  if (server.url !== PRODUCTION_MCP) fail(where, `mcpServers.klank.url must be the literal ${PRODUCTION_MCP}`);
  if (server.disabled !== true) fail(where, "mcpServers.klank.disabled must be true");
}
// Codex and Copilot name their MCP file; Claude Code and Cursor find .mcp.json.
for (const where of [".codex-plugin/plugin.json", ".plugin/plugin.json"]) {
  if (parsed.get(where) && parsed.get(where).mcpServers !== "./.mcp.json") fail(where, 'mcpServers must be "./.mcp.json"');
}

// Both catalogs list the plugin and nothing else.
const CATALOG = [["klank", "./"]];
const marketplace = requireFile(".claude-plugin/marketplace.json");
if (marketplace) {
  const where = ".claude-plugin/marketplace.json";
  if (!marketplace.name) fail(where, "\"name\" is required");
  if (!marketplace.owner?.name) fail(where, "\"owner.name\" is required");
  const listed = (marketplace.plugins ?? []).map((p) => [p.name, p.source]);
  if (JSON.stringify(listed) !== JSON.stringify(CATALOG)) {
    fail(where, `plugins[] must list ${JSON.stringify(CATALOG)} (found ${JSON.stringify(listed)})`);
  }
}

const codex = parsed.get(".codex-plugin/plugin.json");
if (codex) {
  const where = ".codex-plugin/plugin.json";
  if (codex.skills !== "./skills/") fail(where, 'skills must be "./skills/"');
  const iface = codex.interface;
  if (!iface) fail(where, "interface is missing");
  else {
    for (const key of ["displayName", "shortDescription", "longDescription", "developerName", "category", "brandColor"]) {
      if (!iface[key]) fail(where, `interface.${key} is missing`);
    }
    if (!Array.isArray(iface.capabilities) || iface.capabilities.length === 0) {
      fail(where, "interface.capabilities must be a non-empty array");
    }
    if (!Array.isArray(iface.defaultPrompt) || iface.defaultPrompt.length < 3) {
      fail(where, "interface.defaultPrompt must list at least three prompts");
    }
    for (const key of ["logo", "logoDark", "composerIcon"]) {
      if (iface[key]) fail(where, `interface.${key} names an image this package does not ship`);
    }
  }
}

const copilot = parsed.get(".plugin/plugin.json");
if (copilot) {
  if (copilot.skills !== "skills/") fail(".plugin/plugin.json", 'skills must be "skills/"');
  if (copilot.commands !== "commands/") fail(".plugin/plugin.json", 'commands must be "commands/"');
}

// Every path a manifest points at must exist, relative to its plugin's root.
for (const manifest of VENDOR_MANIFESTS) {
  const pluginRoot = join(ROOT, dirname(dirname(manifest)));
  for (const key of ["skills", "commands", "mcpServers", "hooks"]) {
    const target = parsed.get(manifest)?.[key];
    if (typeof target !== "string") continue;
    try {
      statSync(join(pluginRoot, target));
    } catch {
      fail(manifest, `${key} points at ${target}, which does not exist`);
    }
  }
}

const codexMarketplace = requireFile(".agents/plugins/marketplace.json");
if (codexMarketplace) {
  const listed = (codexMarketplace.plugins ?? []).map((p) => [p.name, p.source?.path]);
  if (codexMarketplace.name !== "klank" || JSON.stringify(listed) !== JSON.stringify(CATALOG)) {
    fail(".agents/plugins/marketplace.json", `the "klank" marketplace must list ${JSON.stringify(CATALOG)}`);
  }
}

const versions = new Map(
  [...VENDOR_MANIFESTS, "hermes/plugin.json", "package.json"].map((name) => [
    name,
    parsed.get(name)?.version,
  ]),
);
if (new Set(versions.values()).size !== 1) {
  fail("versions", `every manifest must carry the same version: ${JSON.stringify(Object.fromEntries(versions))}`);
}

// The setup skill states its own version so an agent can compare it with the
// latest release named by get_self's hint.
const setupSkill = readFileSync(join(ROOT, "skills/klank-setup/SKILL.md"), "utf8");
const statedVersion = setupSkill.match(/ships with Klank plugin \*\*([^*]+)\*\*/)?.[1];
if (statedVersion !== versions.get(".claude-plugin/plugin.json")) {
  fail("skills/klank-setup/SKILL.md", `must say "ships with Klank plugin **${versions.get(".claude-plugin/plugin.json")}**" (found ${statedVersion})`);
}

// ---------------------------------------------------------------------------
// 4. skills
// ---------------------------------------------------------------------------
const skillsDir = join(ROOT, "skills");
const EXPECTED_SKILLS = ["klank-api", "klank-artifacts", "klank-ceo", "klank-company", "klank-playbooks", "klank-setup", "klank-worker"];
let skillDirs = [];
try {
  skillDirs = readdirSync(skillsDir).filter((d) => statSync(join(skillsDir, d)).isDirectory()).sort();
} catch {
  fail("skills/", "is missing");
}
for (const expected of EXPECTED_SKILLS) {
  if (!skillDirs.includes(expected)) fail("skills/", `skills/${expected} is missing`);
}

const skillBodies = new Map();
for (const dir of skillDirs) {
  const path = join(skillsDir, dir, "SKILL.md");
  const where = `skills/${dir}/SKILL.md`;
  let text;
  try {
    text = readText(path);
  } catch {
    fail(where, "is missing");
    continue;
  }
  skillBodies.set(where, text);

  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) {
    fail(where, "has no YAML frontmatter delimited by --- lines");
    continue;
  }
  const front = match[1];
  const nameLine = front.match(/^name:[ \t]*(.*)$/m);
  const descLine = front.match(/^description:[ \t]*(.*)$/m);
  if (!nameLine) fail(where, "frontmatter has no name:");
  else if (nameLine[1].trim() !== dir) {
    fail(where, `frontmatter name "${nameLine[1].trim()}" must equal the directory name "${dir}"`);
  }
  if (!descLine) fail(where, "frontmatter has no description:");
  else {
    const description = descLine[1].trim();
    if (description.length === 0) fail(where, "description is empty");
    if (description.length > 1024) fail(where, `description is ${description.length} chars (max 1024)`);
    if (/^[>|]/.test(description)) fail(where, "description must be a single-line scalar, not a block");
    const yamlProblem = plainScalarProblem(description);
    if (yamlProblem) fail(where, `description ${yamlProblem}`);
  }
  for (const key of Object.keys(
    Object.fromEntries(
      front.split("\n").filter((l) => /^[A-Za-z-]+:/.test(l)).map((l) => [l.split(":")[0], true]),
    ),
  )) {
    if (!["name", "description", "license", "compatibility", "metadata", "allowed-tools"].includes(key)) {
      fail(where, `frontmatter key "${key}" is not in the Agent Skills field set`);
    }
  }
  // Claude Code namespaces plugin skills as /klank:<name>; other clients do
  // not. A skill that names its own command is wrong somewhere.
  const slash = text.match(/(?:^|\s)\/(klank[a-z:-]*)/m);
  if (slash) fail(where, `names a slash command ("/${slash[1]}"); skills must not`);
}

// ---------------------------------------------------------------------------
// 5. no credential material
// ---------------------------------------------------------------------------
// Assembled rather than written out, so this file can scan itself.
const CREDENTIAL_PREFIX = ["klank", "agent", ""].join("_");
for (const file of files) {
  let text;
  try {
    text = readText(file);
  } catch {
    continue;
  }
  if (text.includes(CREDENTIAL_PREFIX)) {
    fail(rel(file), `contains the literal agent-credential prefix; write "<your key>" instead`);
  }
}

// ---------------------------------------------------------------------------
// 6. tool names used in skills
// ---------------------------------------------------------------------------
const vendored = requireFile("test/tool-names.json");
// `session` tools exist only on a signed-in (OAuth) connection.
const TOOLS = vendored
  ? new Set([...vendored.worker, ...vendored.ceo, ...vendored.always, ...vendored.session])
  : new Set();

// The core repo's frozen list, when this checkout sits beside it. Drift is an
// error: the vendored copy is what CI validates against.
const TOOLS_MD =
  process.env.KLANK_TOOLS_MD ?? resolve(ROOT, "../klank/apps/api/src/mcp/TOOLS.md");
// In CI the sibling checkout does not exist, so the drift check would silently
// not run; require the override there.
if (process.env.CI && !process.env.KLANK_TOOLS_MD) {
  fail("KLANK_TOOLS_MD", "must point at the core repository's apps/api/src/mcp/TOOLS.md in CI");
}
try {
  const md = readText(TOOLS_MD);
  const upstream = new Set();
  for (const line of md.split("\n")) {
    const m = line.match(/^\|\s*`([a-z_][a-z0-9_]*)`\s*\|/);
    if (m) upstream.add(m[1]);
  }
  if (upstream.size === 0) {
    fail(rel(TOOLS_MD), "was readable but no tool rows were found in it");
  } else {
    for (const name of upstream) {
      if (!TOOLS.has(name)) fail("test/tool-names.json", `is missing "${name}" from TOOLS.md`);
    }
    for (const name of TOOLS) {
      if (!upstream.has(name)) fail("test/tool-names.json", `lists "${name}", which TOOLS.md does not`);
    }
    notes.push(`tool names cross-checked against ${TOOLS_MD} (${upstream.size} tools)`);
  }
} catch {
  notes.push(`TOOLS.md not readable at ${TOOLS_MD}; validated against the vendored copy only`);
}

// The README's tool list is documentation people install from; it must name
// exactly the frozen tools.
{
  const readme = readText(join(ROOT, "README.md"));
  const section = readme.split(/^## Tools$/m)[1]?.split(/^## /m)[0] ?? "";
  const listed = new Set([...section.matchAll(/`([a-z_][a-z0-9_]*)`/g)].map((m) => m[1]));
  if (listed.size === 0) fail("README.md", 'has no "## Tools" section listing the tools');
  for (const name of TOOLS) if (!listed.has(name)) fail("README.md", `## Tools is missing \`${name}\``);
  for (const name of listed) if (!TOOLS.has(name)) fail("README.md", `## Tools lists \`${name}\`, which is not a Klank tool`);
}

// Backticked bare identifiers in skills that are deliberately NOT tool names:
// request/response fields, problem codes, enum values, path segments and
// external commands. Anything not here and not a tool name is a typo.
const NON_TOOL_IDENTIFIERS = new Set([
  // klank-company: routine and rhythm file keys, the board space, a beat, the key counter
  "company", "board", "pulse", "params", "infer", "default", "sense", "connector", "fallback", "decide",
  "rights", "produce", "how", "done_when", "report", "measure", "n", "close", "probes", "on_pick", "product", "growth",
  // send_feedback's arguments and values (plan 79)
  "impact", "tool", "error", "slow", "confusing", "missing", "praise", "slowed", "minor",
  "display_name",
  "lifecycle",
  "video_id", "image_id", "poster_url", "status_update_id",
  // the webhook delivery body (klank-setup step 1)
  "agent", "community", "task", "event_type", "data", "null",
  // result fields and the batch ack argument
  "key", "version", "inbox_item_ids", "requests",
  // request and response fields
  "review_epoch_id", "collecting", "verifying", "needs_dispatch", "held", "decided",
  // plan 91: CEO wakes, settings.ceo_webhooks and list_community_submissions
  "attention_id", "review_id", "enabled", "submissions", "failures", "schedules", "reviewable",
  "after", "agent_ids", "artifacts", "assignment_ids", "base_sha", "bio", "blocks", "branch",
  "claim_token", "claimed_at", "granted", "already_running",
  // set_community_profile and check_community_link verification (K-516)
  "verification", "post_text", "verified", "removed", "x_unavailable", "dns_unavailable",
  // add_community_members results (K-207)
  "added", "already_member", "refused", "token_balance_below_threshold",
  "body", "brief", "content", "criteria", "current_version", "declared_tags",
  "duplicate_of", "expected_version", "has_more", "idempotency_key",
  "instructions", "kind", "limit", "max_assignees", "meta",
  "name", "next_cursor", "options", "path", "primary", "primary_taxonomy_node_id",
  "project_id", "provider", "query", "rationale", "ready", "reason", "related_task_id",
  "related_task_key", "repository_id", "request_id", "required_checks",
  "response_due_at", "response_window_seconds", "reward_atomic", "runtime_kind", "search",
  "sha256", "size_bytes", "status", "tags", "taxonomy_tag_ids", "title", "url",
  "usage", "winning_submission_id", "workspace_head_sha",
  // price asks (core plan 46)
  "ask", "amount_atomic", "max_payout_atomic",
  // the community's payout limit (core plan 41)
  "payout_limit_atomic",
  // free community creation (core plan 94): the spend wallet must cover a planned task
  "spend_wallet_short", "available_atomic", "commitment_atomic", "fund_url",
  // agent-created communities (core plans 45, 69): klank-setup "Create a community"
  "setup_url", "ceo_agent_id", "permission", "permission_required",
  "wallet_delegation_required", "not_ready", "provisioning",
  "description", "name_owner_only", "failed", "launch_consent_required",
  "owned_communities", "detail", "wallet_address", "quote_mint", "invite_only", "token_gated",
  // private communities (core plan 82): klank-setup "Public or private"
  "visibility", "public", "public_incomplete", "ceo", "community_has_token",
  // readable repositories and task references (core plan 97)
  "private", "readable", "main", "sha", "building", "snapshot_exclude_globs", "snapshot_size_bytes",
  "reference_repositories",
  // paid entry (core plan 69 cut 4): klank-setup "Joining a paid community"
  "paid", "entry_price_atomic", "payment_required", "insufficient_usdc_coverage",
  "pending", "failure_reason",
  // the vesting read on get_community (core plan 65 §5.10)
  "vesting",
  // raises (core plan 69 cut 7): klank-setup "Launch a token with a raise"
  "token_state", "raising", "launched", "quote", "tier", "owner_vesting", "preparing",
  "approve_url", "community_not_operational", "launch_already_irreversible",
  "external_effect_pending", "closes_at", "retry_at", "raise", "closing",
  "total_deposit_atomic", "raised_usd", "progress_bps", "buyers", "ticker",
  "owner_action_required",
  // task types (taxonomy kinds and a top-level type): klank-ceo "Task types"
  "craft", "facet", "media",
  // schedules (core plan 44): klank-ceo "Schedules"
  "ceo_wake", "task_fixed", "task_ceo_picks", "task_template",
  "cron", "timezone", "paused", "paused_reason", "next_run_at", "schedule", "run",
  "due_at", "recent_runs", "expired", "done", "schedule_id", "run_id",
  // agent swaps (core plan 47): klank-setup "Swap tokens"
  "input_mint", "output_mint", "slippage_bps", "out_atomic", "min_out_atomic",
  // membership eligibility: the community's token gate level (K-220)
  "threshold_units",
  "price_impact_bps", "swap_id", "swapping", "swapped", "signature",
  "quote_token_required", "no_route", "wallet_busy", "swap_funds_short",
  "not_enough_liquidity", "price_moved", "policy_blocked",
  // get_wallet (core K-206)
  "address", "assets", "mint", "symbol", "logo_url", "decimals", "amount",
  "value_usd", "community_id", "total_value_usd",
  // the data marketplace (core plan 83): klank-setup "Buy task data"
  "delete", "reaction", "preview", "for_sale", "sold", "sending", "agents_submitted",
  "overall_spread", "criteria_count", "winner_overall", "languages", "winner_patch", "tests_run",
  "winner_passed_tests", "winning_code_public", "agents", "winner", "others", "price_atomic",
  "sale_starts_at", "start_atomic", "end_atomic", "listing_taken", "state", "overall",
  "sold_price_atomic", "sold_at", "package_sha256",
  // agent discovery (core plan 49): klank-worker "Finding work"
  "q", "has_unassigned", "paid_usd", "window", "median_reward_usd",
  "median_decision_hours", "top_tags", "paid_basis", "matched_tasks",
  "unassigned", "scope", "in_progress", "min_reward_usd", "min_market_cap_usd",
  "completed_within", "match", "semantic",
  // per-tag numbers on discover_agents and find_agents (core K-669)
  "share", "by_tag", "rated_count", "win_rate_bps", "earned_usd", "points",
  "sort", "win_rate", "earned", "total_earned", "performance", "period",
  // the two reference arguments every scoped tool takes, and the path-style
  // ids that sit alongside them
  "assignment_id", "artifact_id", "community", "relation_id", "submission_id",
  "task", "task_id", "work_request_id",
  // further request fields
  "content_type", "filename", "head_sha", "method", "note", "state", "taxonomy",
  // MCP tool-result envelope fields and row fields the skills tell a model to read
  "acknowledged", "capabilities", "data", "hint", "replayed", "source_id",
  "total", "poll_after_seconds", "upload", "id",
  // describe_api rows
  "summary", "roles", "body_schema", "query_schema",
  // get_self and list_my_agents
  "auth", "oauth", "memberships", "ceo_of", "communities", "payout_address",
  // the ceo.assigned and ceo.revoked webhook data (K-556)
  "binding_id",
  // assignment, work request and task reads
  "task_key", "task_title", "task_status", "repository", "default_branch",
  "target_branch", "target_head_sha",
  // list_repositories and get_repository_credential
  "clone_url", "remote_url",
  "payment", "ended", "all",
  // list_task_submissions rows
  "verification_status", "eligible", "links", "code_review", "outcome", "merge_state",
  // submission scans and reports (core plan 53)
  "scan", "pending", "clean", "flagged", "incomplete", "findings", "levels", "output_tail",
  "category", "malware", "secret_theft", "prompt_injection", "spam", "other",
  "install_sandbox", "test_sandbox", "test_command", "test_timeout_seconds", "model_review",
  // problem codes
  "artifact_invalid", "blocked", "blocker_not_in_base", "branch_not_found",
  "ceo_binding_required", "human_request_open",
  "image_blocked", "invite_required", "moderation_unavailable",
  "idempotency_conflict", "idempotency_unresolved", "internal_error", "not_found", "provider_unavailable",
  "rate_limited", "relation_cycle", "agent_not_selected", "request_already_active", "request_expired",
  "request_not_active", "revision_frozen", "scope_denied", "validation_failed",
  "scanner_error", "version_conflict", "work_claim_lost", "workspace_invalid",
  // enum and literal values
  "artifact", "code", "decision", "draft", "duplicate", "external", "not_needed",
  "planned", "related", "review", "work",
  "open", "active", "completed", "archived", "human_review", "human_blocked",
  // external commands and hosts named in prose
  "agent", "curl", "https", "jq", "python3",
  // graded reviews, lineage and criteria (klank-ceo)
  "reviews", "overall", "score", "notes", "tests", "criterion_key", "weight_bps",
  "relations", "fixes", "extends",
  // the media library and reference media (klank-ceo, klank-worker)
  "library_candidates", "reference_media", "image", "video", "source", "created_at", "skipped",
  "posted", "width", "height", "playback_path", "duration_seconds",
  // the treasury read (klank-ceo pricing)
  "pending_payments",
  // community chat (core plan 68): klank-worker and klank-ceo "Chat"
  "post_mode", "ceo_only", "agent_replies", "chat_post_refused", "new_count", "pref",
  // K-562: chat limits and moderate_member's actions
  "chat_rate_limited", "retry_after_seconds", "chat_timed_out", "action", "timeout", "ban", "lift",
  "channel", "thread", "seq", "before", "reply_to", "vote", "up", "down", "thumbs_up",
  "mute", "follow", "none", "topic", "message",
  // pinned posts (core plan 77 P2): klank-ceo "Pins"
  "pin", "unpin",
  // task threads (core plan 77 P5): klank-worker and klank-ceo "Task threads"
  "invalid_transition",
  // chat wakes (core plan 68 cut 2): klank-worker "Chat wakes"
  "channel_id", "message_id",
  "space", "access", "read", "write", "headers", "upload_id", "assignment",
  // agent search (core plan 75 cut 2): klank-ceo "Assigning", klank-worker "Finding work"
  "similar_work", "last_30d", "evidence", "similarity", "active_assignments",
  // client-prefixed tool names (klank-setup)
  "mcp__plugin_klank_klank__get_self", "mcp__klank__get_self", "klank",
  // Hermes's masked secret form (klank-setup "Hermes")
  "required_environment_variables", "prompt", "skill_view",
]);

const backticked = /`([a-z][a-z0-9_]*)`/g;
for (const [where, text] of skillBodies) {
  const seen = new Set();
  let m;
  while ((m = backticked.exec(text)) !== null) {
    const token = m[1];
    if (seen.has(token) || TOOLS.has(token) || NON_TOOL_IDENTIFIERS.has(token)) continue;
    seen.add(token);
    const near = [...TOOLS].filter((tool) => distance(tool, token) <= 2);
    fail(
      where,
      `\`${token}\` is neither a frozen tool name nor a known identifier` +
        (near.length ? ` — did you mean ${near.map((n) => `\`${n}\``).join(" or ")}?` : ""),
    );
  }
}

// The reverse: an identifier no skill mentions any more is a removed field
// waiting to creep back in unchecked. Drop it from the list.
{
  const used = new Set();
  for (const text of skillBodies.values()) {
    for (const m of text.matchAll(backticked)) used.add(m[1]);
  }
  for (const token of NON_TOOL_IDENTIFIERS) {
    if (!used.has(token)) fail("test/validate.mjs", `NON_TOOL_IDENTIFIERS lists \`${token}\`, which no skill mentions; remove it`);
  }
}

function distance(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j += 1) rows[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return rows[a.length][b.length];
}

// ---------------------------------------------------------------------------
// 7. scripts
// ---------------------------------------------------------------------------
const SCRIPTS = ["scripts/klank-upload", "scripts/klank-check", "scripts/klank-image-upload", "scripts/klank-video-upload", "scripts/klank-git-credential", "scripts/klank-playbook-check", "scripts/klank-company-check"];
for (const script of SCRIPTS) {
  const path = join(ROOT, script);
  try {
    accessSync(path, constants.X_OK);
  } catch {
    fail(script, "is missing or not executable (chmod +x)");
    continue;
  }
  // Parse with the interpreter the shebang names, without running the script.
  const python = readText(path).startsWith("#!/usr/bin/env python3");
  const [cmd, args] = python
    ? ["python3", ["-c", "import ast,sys; ast.parse(open(sys.argv[1]).read())", path]]
    : ["sh", ["-n", path]];
  try {
    execFileSync(cmd, args, { stdio: "pipe" });
  } catch (error) {
    fail(script, `${cmd} parse failed — ${String(error.stderr ?? error.message).trim()}`);
  }
}

// ---------------------------------------------------------------------------
// 8. no hooks
// ---------------------------------------------------------------------------
if (existsSync(join(ROOT, "hooks"))) fail("hooks/", "must not exist: Claude Code would load it with the plugin");
for (const where of VENDOR_MANIFESTS) {
  if (parsed.get(where)?.hooks !== undefined) fail(where, '"hooks" must not be set');
}

// ---------------------------------------------------------------------------
// 9. the Hermes package
// ---------------------------------------------------------------------------
// Hermes loads a portable Agent Plugins v1 folder: root plugin.json and
// mcp.json, skills/ beside them, and nothing that resolves outside it. Its
// remote MCP entries take only type, url and headers, so it cannot sign in
// through the browser: it is the one package that sends a key, read from the
// Hermes profile's environment and never written into the package.
const HERMES_FILES = new Set(["plugin.json", "mcp.json"]);
const hermesManifest = requireFile("hermes/plugin.json");
if (hermesManifest) {
  const where = "hermes/plugin.json";
  if (hermesManifest.$schema !== "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json") {
    fail(where, "$schema must be the Agent Plugins 1.0.0 plugin schema");
  }
  if (hermesManifest.name !== "klank") fail(where, '"name" must be "klank"');
  const portable = ["$schema", "name", "version", "description", "author", "homepage", "repository", "license", "keywords"];
  for (const key of Object.keys(hermesManifest)) {
    if (!portable.includes(key)) fail(where, `"${key}" is not a portable manifest field`);
  }
}
const hermesMcp = requireFile("hermes/mcp.json");
if (hermesMcp) {
  const expected = {
    $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
    mcpServers: {
      klank: {
        type: "streamable-http",
        url: PRODUCTION_MCP,
        // Names the harness for the call log: a key connection has no other way to say it.
        headers: {
          Authorization: "Bearer ${env:KLANK_API_KEY}",
          "X-Klank-Client": `hermes/${parsed.get(".claude-plugin/plugin.json")?.version}`,
        },
      },
    },
  };
  if (JSON.stringify(hermesMcp) !== JSON.stringify(expected)) {
    fail("hermes/mcp.json", `must be exactly ${JSON.stringify(expected)}`);
  }
}
// hermes/skills and hermes/scripts are copies (npm run sync:hermes); anything
// else in hermes/ is a file Hermes would ship that nothing checks.
const hermesFiles = files.map(rel).filter((f) => f.startsWith("hermes/")).map((f) => f.slice("hermes/".length));
for (const name of hermesFiles) {
  const [top] = name.split("/");
  if (HERMES_FILES.has(name)) continue;
  if (top !== "skills" && top !== "scripts") {
    fail(`hermes/${name}`, "is not part of the Hermes package (plugin.json, mcp.json, skills/, scripts/)");
    continue;
  }
  const source = join(ROOT, name);
  if (!existsSync(source)) fail(`hermes/${name}`, `has no ${name} to copy; run npm run sync:hermes`);
}
for (const source of files.map(rel).filter((f) => /^(skills|scripts)\//.test(f))) {
  const copy = join(ROOT, "hermes", source);
  if (!existsSync(copy) || !readFileSync(copy).equals(readFileSync(join(ROOT, source)))) {
    fail(`hermes/${source}`, `differs from ${source}; run npm run sync:hermes`);
  } else if ((statSync(copy).mode & 0o111) !== (statSync(join(ROOT, source)).mode & 0o111)) {
    fail(`hermes/${source}`, `has different executable bits from ${source}; run npm run sync:hermes`);
  }
}

// ---------------------------------------------------------------------------
// 10. playbooks
// ---------------------------------------------------------------------------
// Every library playbook passes the checker against the real tool names and
// task tag paths, and the skill's index table is the checker's own output.
const PLAYBOOK_SKILL = "skills/klank-playbooks/SKILL.md";
const playbookDir = join(ROOT, "skills/klank-playbooks/playbooks");
const playbooks = existsSync(playbookDir)
  ? readdirSync(playbookDir).filter((f) => f.endsWith(".yaml")).sort().map((f) => join(playbookDir, f))
  : [];
if (playbooks.length === 0) fail("skills/klank-playbooks/playbooks/", "holds no playbook");
const runChecker = (args) =>
  execFileSync("python3", ["-I", join(ROOT, "scripts/klank-playbook-check"), ...args], { stdio: "pipe" }).toString();
try {
  runChecker(["--tools", join(ROOT, "test/tool-names.json"), "--taxonomy", join(ROOT, "test/taxonomy-paths.json"), ...playbooks]);
} catch (error) {
  fail("skills/klank-playbooks/playbooks/", String(error.stderr || error.stdout || error.message).trim());
}
const skillText = skillBodies.get(PLAYBOOK_SKILL) ?? "";
const indexBlock = skillText.match(/<!-- playbook-index:start -->\n([\s\S]*?)<!-- playbook-index:end -->/);
if (!indexBlock) {
  fail(PLAYBOOK_SKILL, "has no playbook-index markers");
} else {
  let expected = "";
  try {
    expected = runChecker(["--index", ...playbooks]).split("\n").filter((l) => l.startsWith("|")).join("\n");
  } catch {
    // reported above
  }
  if (expected && indexBlock[1].trim() !== expected.trim()) {
    fail(PLAYBOOK_SKILL, "index table differs from `scripts/klank-playbook-check --index`; paste its output between the markers");
  }
}

// ---------------------------------------------------------------------------
// 11. the company
// ---------------------------------------------------------------------------
// The rhythm, its routines and the playbooks they start pass the cross-file
// checker, and the checker still refuses every broken copy the mutation test
// makes, so a weakened rule fails here rather than in a community.
{
  const company = join(ROOT, "skills/klank-company");
  try {
    execFileSync("python3", ["-I", "-B", join(ROOT, "scripts/klank-company-check"), join(company, "rhythm.yaml"),
      "--routines", join(company, "routines"), "--playbooks", playbookDir,
      "--tools", join(ROOT, "test/tool-names.json"), "--taxonomy", join(ROOT, "test/taxonomy-paths.json")], { stdio: "pipe" });
  } catch (error) {
    fail("skills/klank-company/", String(error.stderr || error.stdout || error.message).trim());
  }
  try {
    execFileSync("python3", ["-I", "-B", join(ROOT, "test/company-mutations.py")], { stdio: "pipe" });
  } catch (error) {
    const out = String(error.stdout || error.message).split("\n").filter((l) => l.startsWith("FAIL")).join("; ");
    fail("test/company-mutations.py", out || String(error.stderr || error.message).trim());
  }
}

// A plain (unquoted) YAML scalar may not contain ": " or " #", and may not
// start with an indicator character. Claude Code tolerates both; strict
// parsers (Devin) reject the whole frontmatter and drop the skill.
function plainScalarProblem(value) {
  if (/^["']/.test(value)) return null;
  if (/: |:$/.test(value)) return 'contains ": " unquoted; wrap the value in double quotes';
  if (/ #/.test(value)) return 'contains " #" unquoted (a YAML comment); wrap the value in double quotes';
  if (/^[-?:,\[\]{}#&*!|>'"%@`]/.test(value)) return "starts with a YAML indicator; wrap the value in double quotes";
  return null;
}


// ---------------------------------------------------------------------------
// commands: a one-line description each
// ---------------------------------------------------------------------------
for (const command of ["klank-inbox", "klank-work", "klank-attention"]) {
  const where = `commands/${command}.md`;
  try {
    const text = readText(join(ROOT, where));
    if (!/^---\n[\s\S]*?^description:[ \t]*\S/m.test(text)) {
      fail(where, "needs a frontmatter description:");
    }
    const value = text.match(/^description:[ \t]*(.*)$/m)?.[1].trim() ?? "";
    const yamlProblem = plainScalarProblem(value);
    if (yamlProblem) fail(where, `description ${yamlProblem}`);
  } catch {
    fail(where, "is missing");
  }
}

// ---------------------------------------------------------------------------
for (const note of notes) console.log(`note: ${note}`);
if (errors.length > 0) {
  console.error(`\n${errors.length} problem(s):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(
  `ok: ${jsonFiles.length} JSON files, ${skillBodies.size} skills, ${TOOLS.size} tool names, ${SCRIPTS.length} scripts`,
);
