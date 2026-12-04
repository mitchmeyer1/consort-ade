import { MODELS, type Provider } from "./types.ts";
import { byCapability, rankModel } from "./modelTiers.ts";
import { cliModelsByCapability } from "./cliModels.ts";
import { RESOURCE_HEADING } from "./resources.ts";

/**
 * Rules for running /ship with nobody at the keyboard (consort-cli). The agent decides the
 * obvious itself and raises only material questions, which the CLI relays over Slack; the
 * pipeline claims tickets so two machines never take the same one; reviews rotate across the
 * models available; a PR is "ready" on a fixed test. Everything here is pure so it can be
 * tested without Slack, ClickUp, GitHub or an agent.
 */

/** one question for the person, raised by the agent as a marker line; the CLI strips these from what it posts */
export const ASK_USER_MARKER = /\[ask-user:\s*([^\]]+?)\s*\]\s*/g;

export function parseAskUser(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(ASK_USER_MARKER)) { const q = m[1].trim(); if (q && !out.includes(q)) out.push(q); }
  return out;
}
export const stripAskUser = (text: string) => text.replace(ASK_USER_MARKER, "").replace(/\n{3,}/g, "\n\n").trim();

/** Standing owner authorization for small live AI validation costs; this is prompt guidance, not billing enforcement. */
export const AI_COST_POLICY = `Live AI API calls needed to implement, test, or capture evidence are pre-authorized when their combined additional cost for this task is conservatively estimated to stay below USD 1.00. Do not ask the owner to approve a few cents or any other amount within this allowance. Count all planned calls, retries, and earlier calls for this task together; never split calls into separate allowances. Bound requests and output tokens, track the estimate in the task's local notes, and stop before the total could reach USD 1.00. Ask on Slack if the total may reach USD 1.00 or cannot be conservatively bounded.
For these sub-dollar calls, you may read an existing required API key from the repository-root env file and copy only that named variable into the worktree's appropriate ignored env file without another confirmation. Preserve unrelated settings. Never print, log, screenshot, post, or commit the secret. This does not authorize purchases, plan upgrades, production data access, or changing a material business/security requirement. If the key is missing, ask the owner to add it to the root env file; never request its value in Slack.`;

/** Resolve factual mistakes independently; reserve owner decisions for genuine uncertainty. */
export const REVIEW_DECISION_RULES = `Do not argue with reviewers. If a request is objectively incorrect, stale, or already satisfied, verify that against the current code and relevant executable checks, then reply once with the concrete evidence and resolve the thread without asking the owner. A generated routeCount of 350 must not be hand-edited to 3500 when the generator's routes.length and regeneration prove 350: cite the generator and result, leave the correct value, and resolve. No code change, commit, or push is required for a verified no-change resolution. If an earlier reply already explains the verified facts, do not leave the thread open or repeat the explanation: resolve that existing thread now. Re-read GitHub to confirm resolution. Confidence alone is not proof. If evidence is missing or conflicting, or intent, business requirements, design, security, or scope needs a decision, leave the thread open and raise [ask-user: …] quoting the reviewer. Do not resolve a request merely because you disagree or prefer another approach. Previously paused review questions must be reassessed under this rule; a verified factual mistake no longer needs an owner decision.`;

/** appended to every headless /ship turn */
export const HEADLESS_RULES = `## Headless run: nobody is watching this chat live

Consort is running this feature unattended on a server. There is no user in the chat; the person who owns the ticket is reachable only through Slack, and only for questions that matter.

${AI_COST_POLICY}

- No personal data in anything you write for Slack, ticket comments, questions, PR titles and bodies, review comments, commit messages, code, fixtures or evidence: never repeat a person's name, email, phone number, street address, date of birth, record number or any patient detail from the ticket, the code or the data. Say "the patient", "the member" or "a user" instead. GitHub logins and Slack handles are fine.
- Decide anything straightforward yourself: naming, file placement, which existing pattern to follow, test shape, obvious defaults. Record each such decision as one line under "Assumptions" in ${"`"}.consort/ship/GRILLING.md${"`"} and in the spec, so a reader can overturn it later.
- If the business purpose, acceptance criteria, or design is materially unclear, ask the owner before building or changing behavior.
- Ask only when the answer changes scope, cost outside the pre-authorized AI allowance, data, security, or user-facing behaviour in a way the ticket does not settle and the code does not imply. Put each such question on its own line as ${"`"}[ask-user: <the question, with your recommended answer>]${"`"}, then end your turn. Consort relays them over Slack and sends the answers back as the next message. Never block on anything you did not mark this way.
- A question is read on a phone: one line, under 200 characters, plain words, no background, no narration of what you did or will do, the recommended answer at the end ("… — recommend: yes"). Ask one thing per marker.
- Where a handler tells you to ask the user for a go-ahead, confirmation, or to "present and wait", proceed instead, noting what you would have asked.
- Apply reviewer requests that are clearly right. ${REVIEW_DECISION_RULES}
- Keep the PR in draft through local self-review rounds and evidence gathering. Never mark it ready or request external reviewers from an agent turn; the CLI publishes verified evidence to the PR and ticket first, then marks it ready and requests reviewers.
- Never merge. Never force-push. Never amend a pushed commit.
- Research is allowed and expected: search and read the web (WebSearch and WebFetch, or Codex's web search) for library docs, APIs, error messages and prior art whenever the repo does not answer. Cite what you relied on in the spec or the PR body.
- Nothing will ever ask you for permission here; every tool call runs. Act with that care: no destructive git, no secrets in commits, no changes outside this worktree.
- Never start something in the background and end your turn to wait for it. Nothing will notify you: when your turn ends every background process is killed, and the next turn has to start it over (a full test suite, three times, is how a 10-minute task takes an hour). Run long commands in the foreground with a generous timeout and read their result in the same turn. Run only the checks that prove the change: the touched packages' tests, typecheck, lint. Never run the whole repository's test suite; on a real codebase that is twenty minutes of database-backed tests, and the PR's CI runs it anyway (the readiness check waits for CI to be green, and the review rounds read its result).
- Keep replies short and factual: what you did, what changed, what is next. The owner reads them as Slack messages.`;

/** the impact check every Grilling runs before the spec: a change that breaks a live flow is the owner's call, not the agent's */
export const BREAK_CHECK = `Before the spec, run the impact check. Trace what the change touches: callers, routes, jobs, integrations, data shapes and the tests that pin today's behaviour. List every existing flow that would stop working or give a different result. For each one that still serves a real business purpose, do not decide silently and do not route around it: ask the owner, one line, in this shape: "We can do this, but it would break <flow>: <what stops working for whom>. Proceed? — recommend: <yes or no, and the alternative if there is one>". Wait for the answer before writing the spec. Record the outcome under "## Impact check" in GRILLING.md and in the spec: either "No existing flow breaks" or, per flow, what breaks and the owner's decision.`;

/** the Grilling handler when there is no one to interview */
export const GRILLING_HEADLESS = `## This turn: Grilling, headless — settle the idea, then write the spec

The ticket's text is the idea. Read ${"`"}.consort/ship/TICKET.md${"`"} (the full ticket, comments included) and ${"`"}.consort/ship/GRILLING.md${"`"} if it exists (earlier rounds and the owner's answers). Explore the repo for everything a file could answer.

Map the idea as a design tree and walk it. Decide every branch yourself where the ticket, the code or common practice settles it; write those decisions under "## Assumptions" in GRILLING.md. Only the decisions that are material and genuinely open go to the owner, each as ${"`"}[ask-user: Q — recommended: A]${"`"}; keep them few and precise, and end the turn after writing them.

${BREAK_CHECK} Put the break question on its own ${"`"}[ask-user: …]${"`"} line like any other.

When no open question remains and the impact check is recorded, write ${"`"}.consort/ship/SPEC.md${"`"} in this same turn, sections in this order: Problem, Solution, User stories (a long numbered list, "As a <actor>, I want <feature>, so that <benefit>"), Implementation decisions, Testing decisions, Out of scope, Open questions (only real ones), Impact check (copied from GRILLING.md), Assumptions (copied from GRILLING.md). Then emit ${"`"}[ship-spec: .consort/ship/SPEC.md]${"`"}, ${"`"}[ship-stage: Spec'd | Spec written headless in <n> round(s).]${"`"} and ${"`"}[ship-next: /ship]${"`"}.`;

/** added to headless Grilling when project info resource reports are appended to the prompt (cli/pipeline.ts) */
export const RESOURCE_GRILLING_RULES = `### Prior decisions (project info resources)
This prompt ends with a "${RESOURCE_HEADING}" section: read-only readers' reports on the team's notes, each fact with its note path and date. You cannot open the resources; rely on the reports.
- Do not ask the owner what a report already answers. Decide it and record it under "## Assumptions" in GRILLING.md as "<decision> (<resource>: <path>, <date>)".
- Where the ticket asks for something a dated decision settled otherwise, do not recommend reversing the decision. Ask one question that names both, in this shape: ${"`"}[ask-user: The ticket says <X>; the <date> decision in <resource>: <path> says <Y>. Follow the decision? — recommended: yes]${"`"}.
- A note's claim about the code is a lead, not a fact: check it in the code before relying on it, and say in Assumptions where the code disagrees.`;

/** what the PR-monitor turn does when humans have commented */
export const RESPOND_TO_REVIEW = (unresolved: { threadId?: string; author: string; path?: string; line?: number; body: string; url: string }[]) => `## This turn: answer the humans on the PR

Reviewers left ${unresolved.length} unresolved thread${unresolved.length === 1 ? "" : "s"}. For each one below: if the request is clear and right, collect the clear requests into one batch, make the changes, run the relevant checks, commit and push the batch, confirm the push succeeded, then reply on each addressed thread with what changed and resolve it (${"`"}gh api graphql${"`"} resolveReviewThread). ${REVIEW_DECISION_RULES} For a top-level review without a thread, answer with a PR comment and do not try to resolve a thread; if this account already answered that reviewer in a top-level comment, edit that comment instead of adding another. If any check or push fails, do not resolve the affected threads; fix and retry or ask the owner. Never resolve a request left unclear or unaddressed by either a verified fix or a verified factual explanation. Run the repo's checks before pushing. End with one line per thread: resolved / asked / declined.

${unresolved.map((t, i) => `${i + 1}. ${t.author}${t.path ? ` on ${t.path}${t.line ? `:${t.line}` : ""}` : ""} — ${t.url}\n${t.body.trim().split("\n").map((l) => `   > ${l}`).join("\n")}`).join("\n\n")}`;

/** the matching rules of a scan job: every listed rule must hold for the ticket to be taken */
export type SourceFilters = {
  /** ClickUp tags or GitHub labels, any of which must be present */
  tags?: string[];
  /** ticket statuses (ClickUp) or states (GitHub) it may be in, case-insensitive */
  statuses?: string[];
  /** substrings the title must contain (all), case-insensitive */
  nameIncludes?: string[];
  /** substrings the title must not contain */
  nameExcludes?: string[];
  /** only tickets assigned to one of these logins/emails */
  assignees?: string[];
};
export type ScannedTicket = { sentryScannerId?: string; id: string; title: string; status?: string; tags: string[]; assignees: string[]; url: string; updatedAt?: number };

const norm = (s: string) => s.trim().toLowerCase();
export function matchesFilters(t: ScannedTicket, f: SourceFilters): boolean {
  const title = norm(t.title);
  if (f.tags?.length && !f.tags.some((tag) => t.tags.map(norm).includes(norm(tag)))) return false;
  if (f.statuses?.length && !f.statuses.map(norm).includes(norm(t.status ?? ""))) return false;
  if (f.nameIncludes?.length && !f.nameIncludes.every((s) => title.includes(norm(s)))) return false;
  if (f.nameExcludes?.some((s) => title.includes(norm(s)))) return false;
  if (f.assignees?.length && !f.assignees.some((a) => t.assignees.map(norm).includes(norm(a)))) return false;
  return true;
}

/**
 * The claim: a comment on the ticket naming the host and time, written before any work starts.
 * Another consort-cli reads it and skips the ticket. A claim older than `staleMs` with no later
 * activity is treated as abandoned so a crashed box does not lock a ticket for ever.
 */
export const CLAIM_PREFIX = "[consort-claim";
export const claimComment = (host: string, at: number) => `${CLAIM_PREFIX} host=${host} at=${new Date(at).toISOString()}] Consort is working on this ticket from ${host}. Other Consort instances will skip it.`;
export const CLAIM_STALE_MS = 3 * 24 * 3_600_000;
/** every claim marker on the ticket, oldest first */
export function claimsOf(comments: { text: string; at?: number }[]): { host: string; at: number }[] {
  const out: { host: string; at: number }[] = [];
  for (const c of comments) {
    const m = /\[consort-claim host=([^\s\]]+) at=([^\s\]]+)\]/.exec(c.text);
    if (!m) continue;
    const at = Date.parse(m[2]);
    out.push({ host: m[1], at: Number.isFinite(at) ? at : c.at ?? 0 });
  }
  return out.sort((a, b) => a.at - b.at || a.host.localeCompare(b.host));
}
/**
 * Who holds the ticket: the earliest claim that is still fresh (under three days old). Every box
 * posts its marker and then re-reads; with "earliest wins" two boxes that raced agree on the same
 * winner, and a box that lost backs off. Stale markers are abandoned work and count for nothing.
 */
export const claimOf = (comments: { text: string; at?: number }[], now = Date.now(), staleMs = CLAIM_STALE_MS) => claimsOf(comments).find((c) => now - c.at < staleMs);
export const claimedByOther = (comments: { text: string; at?: number }[], host: string, now: number, staleMs = CLAIM_STALE_MS) => {
  const claim = claimOf(comments, now, staleMs);
  return !!claim && claim.host !== host;
};
/** after posting our marker: do we hold the ticket? false when an earlier fresh marker from another box is there */
export const claimHeld = (comments: { text: string; at?: number }[], host: string, now: number, staleMs = CLAIM_STALE_MS) => claimOf(comments, now, staleMs)?.host === host;

/**
 * Which model reviews which round. Round 1 goes to the other provider than the builder when
 * there is one (a second pair of eyes with different training), round 2 to the strongest
 * Claude, round 3 to the next Claude family down (Opus under Fable). With one provider the
 * rounds alternate between its top two models.
 */
export type ReviewPick = { provider: Provider; model: string };
export function reviewRotation(available: Partial<Record<Provider, string[]>>, rounds = 3): ReviewPick[] {
  const claude = byCapability(available.claude?.length ? available.claude : []);
  const codex = byCapability(available.codex?.length ? available.codex : []);
  const out: ReviewPick[] = [];
  const nextFamily = (list: string[]) => list.find((m) => rankModel(m) < rankModel(list[0])) ?? list[1] ?? list[0];
  for (let r = 1; r <= rounds; r++) {
    if (claude.length && codex.length) {
      out.push(r === 1 ? { provider: "codex", model: codex[0] } : r === 2 ? { provider: "claude", model: claude[0] } : { provider: "claude", model: nextFamily(claude) });
    } else if (claude.length) out.push({ provider: "claude", model: r % 2 ? claude[0] : nextFamily(claude) });
    else if (codex.length) out.push({ provider: "codex", model: r % 2 ? codex[0] : nextFamily(codex) });
  }
  return out;
}
export const seedModels = (): Record<Provider, string[]> => ({ claude: [...MODELS.claude], codex: [...MODELS.codex] });

/** CLI reviews are bounded: one Fable and one Astra, or one available provider round.
 * Legacy custom rotations can choose a release within the review family, never extra rounds.
 */
export function cliReviewRotation(available: Partial<Record<Provider, string[]>>, preferred: ReviewPick[] = []): ReviewPick[] {
  return (["claude", "codex"] as const).flatMap((provider) => {
    const ranked = cliModelsByCapability(available[provider] ?? []);
    if (!ranked.length) return [];
    const family = provider === "claude" ? /fable/ : /astra/;
    const configured = preferred.find((p) => p.provider === provider && family.test(p.model) && ranked.includes(p.model));
    return [{ provider, model: configured?.model ?? ranked.find((m) => family.test(m)) ?? ranked[0] }];
  });
}

/** the PR as the monitor reads it */
export type PrState = {
  author?: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  isDraft: boolean;
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | "";
  approvals: string[];
  previousApprovers?: string[];
  changesRequestedBy?: string[];
  unresolved: { threadId?: string; author: string; path?: string; line?: number; body: string; url: string; id: string; createdAt: string }[];
  feedback?: PrState["unresolved"];
  ci: "pass" | "fail" | "pending" | "none";
  requestedReviewers: string[];
  /** GitHub's own answer on whether the branch merges cleanly into the base; UNKNOWN while it is still computing */
  mergeable?: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
};
export type Readiness = { ready: boolean; reasons: string[] };
/** Ready only when a selected human approves, no threads remain, and CI passes. */
export function prReadiness(pr: PrState, botLogins: string[] = [], reviewers: string[] = pr.requestedReviewers): Readiness {
  const reasons: string[] = [];
  if (pr.state !== "OPEN") reasons.push(`PR is ${pr.state.toLowerCase()}`);
  if (pr.isDraft) reasons.push("PR is a draft");
  const excluded = new Set([...botLogins, pr.author ?? ""].map((n) => n.toLowerCase()));
  const human = new Set(pr.approvals.filter((a) => !excluded.has(a.toLowerCase()) && !/\[bot\]$/i.test(a)).map((a) => a.toLowerCase()));
  const required = [...new Set(reviewers.map((n) => n.toLowerCase()))];
  if (!required.length) reasons.push("a human reviewer must be selected");
  else if (!required.some((reviewer) => human.has(reviewer))) reasons.push("awaiting approval from a selected reviewer");
  if (pr.reviewDecision === "CHANGES_REQUESTED") reasons.push("changes requested");
  if (pr.reviewDecision === "REVIEW_REQUIRED") reasons.push("GitHub still requires review");
  if (pr.unresolved.length) reasons.push(`${pr.unresolved.length} unresolved thread${pr.unresolved.length === 1 ? "" : "s"}`);
  if (pr.ci === "fail") reasons.push("CI failing");
  if (pr.ci === "pending") reasons.push("CI still running");
  if (pr.ci === "none") reasons.push("no CI checks reported");
  if (pr.mergeable === "CONFLICTING") reasons.push("merge conflicts with the base branch");
  if (pr.mergeable === "UNKNOWN") reasons.push("GitHub has not finished checking for merge conflicts");
  return { ready: reasons.length === 0, reasons };
}

/** Never ask a previous approver again, regardless of later commits or review dismissal. */
export function reviewersWithoutApproval(logins: string[], approved: string[]): string[] {
  const prior = new Set(approved.map(n => n.toLowerCase()));
  return [...new Set(logins)].filter(n => !prior.has(n.toLowerCase()));
}

/** Explain the actual GitHub blockers and the next human/worker action. */
export function reviewWaitMessage(pr: PrState, reviewers: string[], nudge = false): string {
  const parts: string[] = [];
  const approved = new Set(pr.approvals.map(n => n.toLowerCase()));
  const missing = reviewersWithoutApproval(reviewers, [...pr.approvals, ...(pr.previousApprovers ?? [])]);
  const changes = reviewersWithoutApproval(pr.changesRequestedBy ?? [], pr.previousApprovers ?? []);
  const names = (logins: string[]) => logins.map(n => `@${n}`).join(" or ");
  if (changes.length) parts.push(`${names(changes)} must review again and clear their requested changes`);
  else if (pr.reviewDecision === "CHANGES_REQUESTED") parts.push("a reviewer must clear their requested changes");
  if (!reviewers.some(n => approved.has(n.toLowerCase()))) parts.push(missing.length ? `need one approval from ${names(missing)}` : "GitHub no longer counts the previous approval; Consort will not re-request a previous approver");
  else if (pr.reviewDecision === "REVIEW_REQUIRED") parts.push("GitHub still requires an additional review");
  if (pr.unresolved.length) parts.push(`${pr.unresolved.length} review thread(s) remain open; Consort will address them`);
  parts.push(pr.ci === "pass" ? "CI is green" : pr.ci === "pending" ? "GitHub CI is still running" : pr.ci === "fail" ? "CI failed; Consort will fix it" : "GitHub has not reported CI checks yet");
  if (pr.isDraft) parts.push("PR is still a draft");
  const people = changes.length ? changes : missing;
  return `${parts.join("; ")}. Next check in 3m. Your action: ${nudge && people.length ? `please nudge ${names(people)} to review the PR` : "none now; Consort keeps checking and handles new feedback"}.`;
}

/** the people who touch the files this branch changed most, from `git shortlog -sne -- <paths>`, minus the bots and the owner */
export function suggestReviewers(shortlog: string, exclude: string[], max = 2): string[] {
  const rows = shortlog.split("\n").map((l) => /^\s*(\d+)\s+(.+?)\s+<([^>]+)>/.exec(l)).filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ n: Number(m[1]), name: m[2], email: m[3] }))
    .filter((r) => !/\[bot\]|noreply@anthropic|github-actions|dependabot/i.test(`${r.name} ${r.email}`))
    .filter((r) => !exclude.some((x) => x && (r.email.toLowerCase() === x.toLowerCase() || r.name.toLowerCase() === x.toLowerCase())));
  rows.sort((a, b) => b.n - a.n);
  return rows.slice(0, max).map((r) => githubLoginOf(r.email) ?? r.name);
}
/** Keep only a scanner's allowed reviewers: ranked picks that are on the list first, then the rest of the list in its own order. No list = the ranking as is. */
export function allowedReviewers(ranked: string[], allow: string[] | undefined, exclude: string[] = []): string[] {
  const out = (names: string[]) => names.filter((n) => !exclude.some((x) => x && x.toLowerCase() === n.toLowerCase()));
  const list = (allow ?? []).map((n) => n.trim().replace(/^@/, "")).filter(Boolean);
  if (!list.length) return out(ranked);
  const byLower = new Map(list.map((n) => [n.toLowerCase(), n]));
  const picked = ranked.map((n) => byLower.get(n.toLowerCase())).filter((n): n is string => !!n);
  return out([...new Set([...picked, ...list])]);
}
/** Parse a comma or space separated list of GitHub logins, e.g. "@a, b c". */
export function parseLoginList(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).map((n) => n.trim().replace(/^@/, "")).filter((n) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(n)))];
}
/** Slack reviewer answers must be exactly two logins, never words extracted from prose. */
export function parseReviewerReply(text: string): string[] {
  const explicit = [...text.matchAll(/(?:^|\s|,)@([A-Za-z0-9-]+)/g)].map(m => m[1]);
  const words = explicit.length ? explicit : text.trim().split(/[\s,]+/);
  if (words.length !== 2 || !words.every(n => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(n))) return [];
  return new Set(words.map(n => n.toLowerCase())).size === 2 ? words : [];
}

/** "12345+someone@users.noreply.github.com" → "someone"; anything else is unknown */
export const githubLoginOf = (email: string) => /^(?:\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/i.exec(email)?.[1];

/** Only standalone status questions: messages containing decisions still reach the worker. */
export function isTaskStatusQuestion(text: string): boolean {
  const question = text.toLowerCase().replace(/<@[A-Z0-9]+>/gi, "").replace(/[’']/g, "").replace(/[?!.,]/g, "").trim().replace(/\s+/g, " ");
  return /^(?:(?:hey|hi) )?(?:how(?:s| is) (?:this|it|the task|this task|the ticket) (?:going|doing|progressing)|(?:what(?:s| is) )?(?:the |this tasks? )?status(?: update)?|any (?:updates?|progress)|(?:can you |could you |please )?(?:give me (?:a |an )?)?(?:status update|update me)|where are we(?: (?:at|on this))?)$/.test(question);
}

/**
 * A reply that asks something back ("what does option B change?") instead of answering: the
 * oversight agent answers it in the thread and the worker keeps waiting for the real answer.
 */
export function isClarifyingQuestion(text: string): boolean {
  const t = text.replace(/<@[A-Z0-9]+>/gi, "").replace(/[’]/g, "'").trim();
  if (/\?$/.test(t)) return true;
  return /\?/.test(t) && /^(?:what|what's|whats|why|how|how's|hows|which|where|who|when|is|isn't|isnt|are|aren't|does|doesn't|do|did|can|could|should|would|will|wait what)\b/i.test(t);
}

/**
 * The owner's word on a review's approval question: "yes", "no", or undefined for anything else
 * (a question about the PR, a remark), which the oversight agent answers while the approval waits.
 */
export function approvalReply(text: string): "yes" | "no" | undefined {
  const t = text.replace(/<@[A-Z0-9]+>/gi, "").trim();
  if (!t || /\?/.test(t)) return undefined;
  if (/^(?:y|yes|yep|yeah|approve|approved|ok|okay|lgtm|ship it|go|go ahead|do it|sure)\b/i.test(t)) return "yes";
  if (/^(?:n|no|nope|nah|not yet|don[’']?t|do not|hold|hold off|wait|reject|leave it|skip|request changes)\b/i.test(t)) return "no";
  return undefined;
}

/** the Slack reply we wait for: the owner's first message in the thread after the question that is not a question back (and that `accept` takes, when given) */
export function replyAfter(messages: { ts: string; user?: string; text?: string; bot_id?: string }[], afterTs: string, userId: string, accept?: (text: string) => boolean): string | undefined {
  const after = Number(afterTs);
  return messages.filter((m) => !m.bot_id && m.user === userId && Number(m.ts) > after && (m.text ?? "").trim() && !isTaskStatusQuestion(m.text ?? "") && !isClarifyingQuestion(m.text ?? "") && (!accept || accept(m.text ?? ""))).sort((a, b) => Number(a.ts) - Number(b.ts))[0]?.text?.trim();
}

/** the one-line Slack messages the pipeline posts */
/**
 * Every line the worker posts to Slack. House style: short, bullets, plain words. One bold lead
 * when the owner has to act; otherwise one bullet. No narration, no hedging, no "I will".
 */
/**
 * The marker in front of every Slack message, by what it means for the owner:
 * ✅ progress, ⏳ waiting (on reviews, CI, credits), ⚠️ waiting on your reply in Slack, ❓ a question for you,
 * ⏹️ stopped on purpose, ❌ something broke, 🎉🍭🎊 ready to merge. A text that already carries one keeps it.
 */
export const SLACK_MARKERS = { update: "✅", waiting: "⏳", attention: "⚠️", question: "❓", stopped: "⏹️", blocked: "❌", completed: "🎉🍭🎊" } as const;
export type SlackKind = keyof typeof SLACK_MARKERS;
export const SLACK_MARKER = /^(?:⚠️|❌|✅|⏳|❓|⏹️|🎉🍭🎊)\s*/u;
const MARKED = SLACK_MARKER;
export function slackMessage(kind: SlackKind, text: string): string {
  if (MARKED.test(text.trimStart())) return text;
  return `${SLACK_MARKERS[kind]} ${text}`;
}
/** a post the owner must answer in the thread: always ⚠️, whatever marker the text came with */
export const slackAsk = (text: string): string => `${SLACK_MARKERS.attention} ${text.trimStart().replace(SLACK_MARKER, "")}`;
export type SlackTaskStatus = "RUNNING" | "WAITING" | "STOPPED" | "COMPLETED";
/** Keep one final status line, including when a queued message is delivered again. */
export type SlackIdentity = { emoji: string; title: string };
export function parseSlackIdentity(text: string): SlackIdentity | undefined {
  try {
    const value = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
    if (typeof value.emoji !== "string" || typeof value.title !== "string") return;
    const emoji = value.emoji.trim(), title = value.title.trim();
    if (!/\p{Extended_Pictographic}/u.test(emoji) || [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(emoji)].length !== 1) return;
    if (!title || title.length > 80 || title.split(/\s+/).length > 5 || /[<>|*`\r\n]/.test(title)) return;
    return { emoji, title };
  } catch { return; }
}
export function slackHeading(title: string, identity?: SlackIdentity): string {
  const clean = (identity?.title ?? title).replace(/[<>|*`\r\n]/g, " ").trim().split(/\s+/).slice(0, 5).join(" ").slice(0, 80);
  return `${identity?.emoji ?? "📋"} ${clean}`;
}
export type SlackTaskLinks = { ticket: string; github?: string; heading?: string; /** the one-line step tracker under STATUS (slackProgress) */ progress?: string; /** feature tasks: the footer says how to start a test session (cli/testSession.ts) */ testHint?: boolean };
/** GitHub SSH and HTTPS remotes produce the same credential-free branch link. */
export function githubBranchUrl(remote: string, branch: string): string | undefined {
  const match = remote.match(/^(?:https?:\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/\s]+)\/([^/\s]+?)\/?$/i);
  if (!match) return undefined;
  return `https://github.com/${match[1]}/${match[2].replace(/\.git$/, "")}/tree/${encodeURIComponent(branch)}`;
}
/** the end of a status-wrapped post: the STATUS line, then the step tracker if there is one */
export const STATUS_TAIL = /\n\nSTATUS: (RUNNING|WAITING|STOPPED|COMPLETED)(?:\n([^\n]+))?\s*$/;
export function slackStatus(text: string, status?: SlackTaskStatus, links?: SlackTaskLinks): string {
  const saved = text.match(STATUS_TAIL);
  const lead = text.trimStart();
  const current = status ?? saved?.[1] ?? (lead.startsWith("🎉🍭🎊") ? "COMPLETED" : lead.startsWith("⏹️") ? "STOPPED" : /^(?:⚠️|❌|⏳|❓)/u.test(lead) ? "WAITING" : "RUNNING");
  let body = text.replace(STATUS_TAIL, "").trimEnd();
  if (links) {
    body = body.replace(/\n\n<[^>\n]+\|ticket>(?: · <[^>\n]+\|github>)?(?: · type \*test\* for a remote test server)?$/, "");
    const safe = (url: string) => /^https?:\/\//i.test(url) ? url.replace(/&/g, "&amp;").replace(/</g, "%3C").replace(/>/g, "%3E").replace(/\|/g, "%7C") : undefined;
    const ticket = safe(links.ticket), github = links.github && safe(links.github);
    if (ticket) body += `\n\n<${ticket}|ticket>${github ? ` · <${github}|github>` : ""}${links.testHint ? ` · type *test* for a remote test server` : ""}`;
  }
  if (links?.heading) {
    // the heading is the one bold line: emoji, then the title in bold capitals; the lines under it stay plain
    const head = links.heading.replace(/^(\S+)\s+(.+)$/u, (_m, emoji: string, title: string) => `${emoji} *${title.toUpperCase()}*`);
    if (!body.startsWith(`${head}\n`) && !body.startsWith(`${links.heading}\n`)) body = `${head}\n${body}`;
  }
  const progress = links?.progress ?? saved?.[2];
  return `${body}\n\nSTATUS: ${current}${progress ? `\n${progress}` : ""}`;
}
export const slackLines = {
  claimed: (title: string, url: string, branch: string) => `✅ *Picked up:* <${url}|${title}>\n• branch \`${branch}\`\n• Say *I want to test it* here any time: I pause, start the app with test logins, and post a link`,
  stage: (stage: string, note?: string) => `✅ *${stage}*${note ? ` · ${brief(note, 160)}` : ""}`,
  buildEffort: (level: string, reason?: string) => `✅ *Build effort: ${level}*${reason ? ` · ${brief(reason, 160)}` : ""}`,
  question: (qs: string[], url: string) => `❓ *Need you* (<${url}|ticket>)\n${qs.map((q, i) => `${qs.length > 1 ? `${i + 1}. ` : "• "}${brief(q, 600)}`).join("\n")}\n_Reply in this thread._`,
  pr: (url: string) => `✅ Draft PR: ${url}`,
  review: (round: number, model: string, findings: number) => `✅ Review ${round} on \`${model}\`: ${findings} finding${findings === 1 ? "" : "s"}${findings ? ", fixing" : ""}`,
  reviewers: (logins: string[]) => `✅ Review requested: ${logins.map((l) => `@${l}`).join(", ")}`,
  ready: (url: string) => `🎉🍭🎊 *Ready to merge:* ${url}\n• 1 reviewer approval · no open threads · CI green\n• Merge is yours`,
  stuck: (why: string) => `❌ *Stuck:* ${brief(why, 300)}\n• Reply here with what to do, or \`consort-cli tasks release <ticket>\``,
  env: (ports: string) => `✅ Environment ready on ports ${ports}`,
  evidence: (items: number, images: number, cost?: string) => `✅ Evidence posted to the PR and the ticket: ${items} item${items === 1 ? "" : "s"}, ${images} image${images === 1 ? "" : "s"}${cost ? `\n• Cost so far: ${cost}` : ""}`,
  /**
   * The stop report: where it was, what broke, the agent's last lines, the raw error in a code
   * block, and how to answer. Everything the owner needs to reply from a phone.
   */
  problem: (p: Problem, url?: string) => {
    const lines = [`❌ *${p.lead ?? `Stuck at ${p.where}`}*${url ? ` (<${url}|ticket>)` : ""}`, `• ${brief(p.what, 200)}`];
    for (const w of (p.why ?? []).slice(0, 5)) lines.push(`• ${brief(w, 300)}`);
    const recent = (p.recent ?? []).filter(Boolean).slice(-3).reverse();
    recent.forEach((r, i) => lines.push(`• ${i === 0 ? "Last seen" : "Before that"}: ${brief(r, 200)}`));
    if (p.tried) lines.push(`• Tried: ${brief(p.tried, 200)}`);
    const raw = (p.error ?? "").replace(/```/g, "'''").trim();
    if (raw) lines.push("```", raw.length > 700 ? `…${raw.slice(-700)}` : raw, "```");
    lines.push(`_${p.ask ?? 'Reply "retry", or say what to do.'}_`);
    return lines.join("\n");
  },
  watching: (minutes: number) => `✅ Watching the PR (every ${minutes}m). I answer review comments and ping you when it is mergeable`,
  answered: (n: number, open: number) => `✅ Answered ${n} review comment${n === 1 ? "" : "s"}${open ? `; ${open} still open` : ""}`,
  reviewerPick: (logins: string[], fromList = false) => `✅ Reviewers ${fromList ? "from this scanner's reviewer list" : "from the changed files' contributors"}: ${logins.map((l) => `@${l}`).join(", ")}`,
  prClosed: (state: string) => `✅ PR ${state}. Done`,
  rebooted: (stage: string) => `✅ Rebooted by you at *${stage}*. ${stage === "Grilling" ? "Grilling again with fresh research" : "Checking where the last run got to, then continuing"}`,
  working: (line: string) => `✅ Working: ${brief(line, 200)}`,
  conflicts: (base: string, attempt: number) => `✅ Merge conflicts with \`${base}\`${attempt > 1 ? ` (try ${attempt})` : ""}. Resolving them and pushing; not ready to merge until GitHub says clean`,
};
/** one line, cut at a sentence end where possible */
export const brief = (text: string, max: number): string => {
  const one = text.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return `${end > max / 2 ? cut.slice(0, end + 1) : cut.trimEnd()}…`;
};
/**
 * The verifier's "why not" as a few bullets: markers and filler dropped, one sentence per line,
 * the first few kept. The owner reads this on a phone.
 */
export function blockerBullets(text: string, max = 5): string[] {
  // the checker's own one-line blockers, when it wrote them, are the whole message
  const lines = [...text.matchAll(/^\s*[-*]?\s*BLOCKER:\s*(.+)$/gim)].map((m) => brief(m[1]!.replace(/\*\*|__/g, "").trim(), 300)).filter(Boolean);
  if (lines.length) return lines.slice(0, max);
  const clean = text.replace(/\[evidence-approved\]/g, "").replace(/^Evidence inspection did not pass:\s*/i, "").replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim();
  // a numbered list ("1. Story 42 is contradicted… 2. …") is the real reasons: one bullet per number, kept whole
  const numbered = clean.split(/(?:^|\s)\d{1,2}[.)]\s+(?=["“`(A-Z])/);
  const listed = numbered.length > 2 ? numbered.slice(1) : [];
  const sentences = (listed.length ? numbered[0] : clean).split(/(?<=[.!?])\s+(?=[A-Z0-9`(])/);
  const parts = [...sentences, ...listed].map((p) => p.trim()).filter((p) => p.length > 3);
  // narration and a bare verdict say nothing the owner can act on
  const filler = (p: string) => /\b(I'll|I will|Let me|I re-ran|myself)\b|^(Now |Next,?)/i.test(p) || /^I (read|checked|inspected|reviewed|looked at|went through)\b/i.test(p) || /^(Evidence|The evidence|Verdict)?\s*(is|:)?\s*(blocked|not approved|rejected|failed)\.?$/i.test(p);
  const keep = parts.filter((p) => !filler(p));
  const out = (keep.length ? keep : parts).slice(0, max).map((p) => brief(p, 300));
  return out.length ? out : [brief(clean, 300) || "No reason given."];
}
/**
 * What the owner needs when the worker stops. Thrown as a ProblemError by the places that know
 * the details; anything else becomes one through problemOf. Rendered by slackLines.problem.
 */
export type Problem = {
  /** the stage or step: "evidence", "Implementing", "PR watch", "worker" */
  where: string;
  /** the bold first line; defaults to "Stuck at <where>" */
  lead?: string;
  /** one line on what went wrong */
  what: string;
  /** the reasons, one bullet each: verifier blockers, missing files, readiness reasons */
  why?: string[];
  /** the agent's last progress lines, oldest first */
  recent?: string[];
  /** the raw error: message tail, stderr, exit code, stack. Shown in a code block */
  error?: string;
  /** what was already retried on its own */
  tried?: string;
  /** how to answer */
  ask?: string;
};
export class ProblemError extends Error {
  problem: Problem;
  constructor(problem: Problem) { super(problem.what); this.name = "ProblemError"; this.problem = problem; }
}
/**
 * Any thrown value as a Problem. A ProblemError keeps its fields; a plain error gives its first
 * line as the summary and the rest (more lines, stderr, stdout, exit code, a stack for a code bug)
 * as the raw error. `extra` fills what the throw site could not know: the stage, the recent lines, the ask.
 */
export function problemOf(e: unknown, where: string, extra: Partial<Problem> = {}): Problem {
  if (e instanceof ProblemError) return { ...extra, ...e.problem, where: e.problem.where || where, recent: e.problem.recent?.length ? e.problem.recent : extra.recent };
  const err = (typeof e === "object" && e ? e : {}) as { message?: string; stack?: string; stderr?: string; stdout?: string; code?: number | string };
  const message = String(err.message ?? e ?? "unknown error").trim();
  const [first, ...rest] = message.split("\n");
  const bug = /^(TypeError|ReferenceError|RangeError|SyntaxError)\b/.test(message) || /^Cannot read|is not a function|is not defined/.test(first);
  const stack = bug && err.stack ? err.stack.split("\n").slice(1, 4).map((l) => l.trim()).join("\n") : "";
  const detail = [first.length > 200 ? first : "", rest.join("\n").trim(), typeof err.code !== "undefined" ? `exit ${err.code}` : "", (err.stderr ?? "").trim().slice(-600), (err.stdout ?? "").trim().slice(-300), stack].filter(Boolean).join("\n");
  return { where, what: brief(first, 200), ...(detail ? { error: detail } : {}), ...extra };
}
/** the opening turn after `consort-cli reboot`: find out where the last run got to before doing anything else */
export const REBOOT_PROMPT = `The owner stopped this worker and started it again: the previous run died or stalled. You are picking up after it.
First find out where it got to. Read the ticket file and the saved ship state. On the branch run \`git status\` and \`git log --oneline -10\`. Check for uncommitted edits and whether the PR exists.
Keep finished work. Finish or revert half-done edits so the tree is consistent. Then continue from that point; do not redo what is done.
Reply in a few lines: where the last run got to, what you found half-done, and what you are doing next. Never merge.`;
/** the verifier approved when its reply carries the marker, even with prose around it */
export const evidenceApproved = (text: string) => /\[evidence-approved\]/.test(text);

/**
 * The account pool. A task sticks to one account per provider until that account hits a usage
 * limit; then it moves to the least recently used account of the same provider that is not
 * blocked, and its session starts over (the stage handlers are resumable from disk). Blocks
 * expire when the provider says the window resets, or after an hour when it does not say.
 */
export type PoolAccount = { id: string; provider: Provider; blockedUntil?: number; lastUsedAt?: number };
export function pickAccount<A extends PoolAccount>(accounts: A[], provider: Provider, now: number, prefer?: string, exclude: string[] = []): A | undefined {
  const usable = accounts.filter((a) => a.provider === provider && !exclude.includes(a.id) && !(a.blockedUntil && a.blockedUntil > now));
  const sticky = prefer ? usable.find((a) => a.id === prefer) : undefined;
  if (sticky) return sticky;
  return usable.sort((a, b) => (a.lastUsedAt ?? 0) - (b.lastUsedAt ?? 0))[0];
}
/** Try the requested provider first, then the other provider before waiting for a reset. */
export function pickTurnAccount<A extends PoolAccount>(accounts: A[], provider: Provider, now: number, preferred: Partial<Record<Provider, string>>): A | undefined {
  return pickAccount(accounts, provider, now, preferred[provider])
    ?? pickAccount(accounts, provider === "claude" ? "codex" : "claude", now, preferred[provider === "claude" ? "codex" : "claude"]);
}
/** when the soonest blocked account of the provider frees up, for "every account is out" */
export const earliestUnblock = (accounts: PoolAccount[], provider: Provider, now: number) => {
  const times = accounts.filter((a) => a.provider === provider && a.blockedUntil && a.blockedUntil > now).map((a) => a.blockedUntil!);
  return times.length ? Math.min(...times) : undefined;
};
export const DEFAULT_BLOCK_MS = 60 * 60_000;

/**
 * Where a task is on the worker's road, for the dashboard: "3/9" and the step after it. The
 * steps are the ones pipeline.ts walks in order: the local environment, the /ship stages
 * (grilling, build, test), one self-review round per model in the rotation, the evidence, then
 * the watch on the PR. `reviews` is the rotation length (3 unless the scanner says otherwise).
 */
export type TaskStep = { n: number; total: number; name: string; next: string };
/** a review task's steps (cli/reviewJob.ts); the task records the one it is on in reviewStep, 1-based */
export const REVIEW_STEPS = ["Setup", "Overview", "Reviewers", "Verify", "Approve"] as const;
export function taskStep(t: { status: string; envReadyAt?: number; reviewsDone: number; kind?: string; reviewStep?: number; feature: { stage: string; built?: boolean; evidenceAt?: number } }, reviews = 3): TaskStep {
  if (t.kind === "review") {
    const total = REVIEW_STEPS.length;
    if (t.status === "ready" || t.status === "done") return { n: total, total, name: "Done", next: "" };
    const n = Math.min(Math.max(t.reviewStep ?? 1, 1), total);
    return { n, total, name: REVIEW_STEPS[n - 1], next: n === total ? "Done" : REVIEW_STEPS[n] };
  }
  const names = ["Environment", "Grilling", "Build", "Test", ...Array.from({ length: reviews }, (_, i) => `Review ${i + 1}`), "Evidence", "Watch PR"];
  const total = names.length;
  const stage = t.feature.stage;
  let n: number;
  if (t.status === "ready" || t.status === "done") n = total + 1;
  else if (t.status === "monitoring") n = total;
  else if (!t.envReadyAt) n = 1;
  else if (stage === "Grilling") n = 2;
  else if (stage === "Spec'd" || (stage === "Implementing" && !t.feature.built)) n = 3;
  else if (stage === "Implementing" || stage === "Ready to Test" || stage === "Revising") n = 4;
  else if (t.reviewsDone < reviews) n = 5 + t.reviewsDone;
  else if (!t.feature.evidenceAt) n = 5 + reviews;
  else n = total;
  const name = n > total ? (t.status === "done" ? "Done" : "Ready to merge") : names[n - 1];
  const next = n > total ? "" : n === total ? "Ready to merge" : names[n];
  return { n: Math.min(n, total), total, name, next };
}

/**
 * The step tracker under a Slack post's STATUS line, one compact line: done steps ticked, the
 * current one bold with an arrow, the rest hollow. The build shows its tickets done and a ten-cell
 * bar; the review rounds fold into one step.
 *   ✓ Env · ✓ Grill · ▸ *Build 10/18* ▰▰▰▰▰▱▱▱▱▱ · ○ Test · ○ Review · ○ Evidence · ○ PR
 */
export function slackProgress(t: Parameters<typeof taskStep>[0], build?: { done: number; total: number }, reviews = 3): string {
  const step = taskStep(t, reviews);
  const complete = t.status === "ready" || t.status === "done";
  if (t.kind === "review") return REVIEW_STEPS.map((name, i) => (complete || i < step.n - 1 ? `✓ ${name}` : i === step.n - 1 ? `▸ *${name}*` : `○ ${name}`)).join(" · ");
  const short = ["Env", "Grill", "Build", "Test", "Review", "Evidence", "PR"];
  // taskStep's step number → position in the short list (the reviews share one slot)
  const at = complete ? short.length : step.n <= 4 ? step.n - 1 : step.n <= 4 + reviews ? 4 : step.n === 5 + reviews ? 5 : 6;
  const bar = (done: number, total: number) => { const filled = Math.round((10 * done) / Math.max(1, total)); return `${"▰".repeat(filled)}${"▱".repeat(10 - filled)}`; };
  return short.map((name, i) => {
    if (i < at) return `✓ ${name}`;
    if (i > at) return `○ ${name}`;
    if (name === "Build" && build?.total) return `▸ *Build ${build.done}/${build.total}* ${bar(build.done, build.total)}`;
    if (name === "Review") return `▸ *Review ${Math.min(t.reviewsDone + 1, reviews)}/${reviews}*`;
    return `▸ *${name}*`;
  }).join(" · ");
}

/**
 * The STATUS cell describes who acts next. A quiet live worker stays RUNNING with a warning;
 * silence alone does not establish a stall. WAITING needs a Slack answer; STOPPED has no worker.
 */
export type TaskHealth = { label: "RUNNING" | "WAITING" | "LIMIT" | "STOPPED" | "COMPLETED" | "DONE" | "RELEASED"; tone: "ok" | "warn" | "bad" | "off" | "complete"; note?: string };
export function taskHealth(
  t: { status: string; accountIds: Partial<Record<string, string>>; activeProvider?: Provider; activity?: string; note?: string; pauseReason?: string },
  accounts: { id: string; provider: string; blockedUntil?: number }[],
  live: { workerAlive: boolean; logAgeMs: number | undefined },
  now: number,
  stalledAfterMs = 10 * 60_000,
): TaskHealth {
  if (t.status === "ready") return { label: "COMPLETED", tone: "complete" };
  if (t.status === "done") return { label: "DONE", tone: "off" };
  if (t.status === "released") return { label: "RELEASED", tone: "off" };
  if (t.status === "failed") return { label: "STOPPED", tone: "bad", note: t.note };
  if (!live.workerAlive) return { label: "STOPPED", tone: "bad", note: t.note ?? "no worker process" };
  if (t.status === "monitoring") return { label: "RUNNING", tone: "ok", note: t.activity ?? t.pauseReason ?? "checking PR reviews and CI automatically" };
  const limited = accounts.length > 0 && accounts.every((a) => a.blockedUntil && a.blockedUntil > now);
  if (limited || /accounts? at (its|their) limit/i.test(t.activity ?? "")) return { label: "LIMIT", tone: "warn", note: "every account at its usage limit" };
  if (t.status === "waiting") return { label: "WAITING", tone: "warn", note: t.pauseReason ?? t.note ?? "needs your Slack reply to continue" };
  if (live.logAgeMs !== undefined && live.logAgeMs > stalledAfterMs) return { label: "RUNNING", tone: "warn", note: `No progress message for ${Math.round(live.logAgeMs / 60_000)} min; worker is alive. No action needed from you; Consort handles recovery` };
  return { label: "RUNNING", tone: "ok" };
}

/**
 * The thread's first post, kept current by the daemon (cli/slackCard.ts): the emoji heading, then
 * one line that says at a glance whether the task is working, needs the owner, or is done, the
 * step it is on, and when that last changed. Details and questions stay in the thread.
 *   📦 *MIGRATE CURATION TO MONO*
 *   🟠 *Needs @Mitch* · Step 5/9 Review 1 · updated 3:44 PM
 *   _Which design?_
 */
export type SlackCardTask = Parameters<typeof taskStep>[0] & { kind?: string; lifecycle?: string; pauseReason?: string; note?: string; activity?: string; pendingQuestion?: { questions: string[] } };
export function slackCardState(t: SlackCardTask, ownerId?: string, limited = false): { badge: string; detail?: string } {
  const owner = ownerId ? `<@${ownerId}>` : "you";
  const firstLine = (s?: string) => s?.split("\n").map((l) => l.replace(SLACK_MARKER, "").replace(/^[•\-\d.\s]*/u, "").replace(/\s*\(<[^>]*\|ticket>\)/, "").replace(/[*_`]/g, "").trim()).filter((l) => l && !/^(?:need you|reply in this thread\.?)$/i.test(l)).join(" · ");
  if (t.status === "ready") return { badge: "🎉🍭🎊 *Ready to merge*", detail: "Consort will not merge it." };
  if (t.status === "done") return { badge: "🎉🍭🎊 *Done*", detail: t.note };
  if (t.status === "released") return { badge: "⏹️ *Released*", detail: t.note };
  if (t.status === "failed") return { badge: "🔴 *Stopped*", detail: t.note };
  if (t.status === "waiting" || t.pendingQuestion) return { badge: `🟠 *Needs ${owner}*`, detail: brief(firstLine(t.pendingQuestion?.questions[0]) || (t.pauseReason ?? t.note ?? "Reply in the thread").replace(/^Waiting on you:\s*/i, ""), 200) };
  if (t.lifecycle === "paused") return { badge: "⏸️ *Paused*", detail: t.pauseReason ?? t.note };
  if (limited) return { badge: "🟡 *Waiting for AI credits*", detail: "every account is at its usage limit" };
  if (t.status === "monitoring") return t.kind === "review" ? { badge: "🔵 *Waiting on the author's fixes*", detail: t.note } : { badge: "🔵 *Waiting on PR reviews and CI*" };
  return { badge: "🟢 *Working*" };
}
export function slackCard(t: SlackCardTask, links: SlackTaskLinks, opts: { ownerId?: string; limited?: boolean; at: number; /** "author: Mitch Meyer", "reviewing: Will Lerner" */ byline?: string }): { text: string; key: string } {
  const { badge, detail } = slackCardState(t, opts.ownerId, opts.limited);
  const step = taskStep(t);
  const finished = ["ready", "done", "released"].includes(t.status);
  const head = links.heading?.replace(/^(\S+)\s+(.+)$/u, (_m, emoji: string, title: string) => `${emoji} *${title.toUpperCase()}*`);
  const safe = (url?: string) => url && /^https?:\/\//i.test(url) ? url.replace(/\|/g, "%7C").replace(/>/g, "%3E") : undefined;
  const ticket = safe(links.ticket), github = safe(links.github);
  const body = [
    ...(head ? [head] : []),
    `${badge}${finished ? "" : ` · Step ${step.n}/${step.total} ${step.name}`}`,
    ...(detail ? [`_${brief(detail, 220).replace(/_/g, " ")}_`] : []),
    ...(links.progress ? [links.progress] : []),
    // a review has no ticket: its link is the PR
    [t.kind === "review" ? (github ?? ticket) && `<${github ?? ticket}|github>` : ticket && `<${ticket}|ticket>${github && github !== ticket ? ` · <${github}|github>` : ""}`, opts.byline, links.testHint && "type *test* for a remote test server"].filter(Boolean).join(" · "),
  ];
  // key: what the card says, without the time, so the daemon edits the post only when that changes
  const key = body.filter(Boolean).join("\n");
  const sec = Math.floor(opts.at / 1000);
  body[head ? 1 : 0] += ` · <!date^${sec}^updated {time}|updated ${new Date(opts.at).toISOString().slice(11, 16)} UTC>`;
  return { text: body.filter(Boolean).join("\n"), key };
}

/**
 * What a task has spent so far: tokens summed over every agent turn, and dollars. The dollars are
 * an estimate: Claude Code reports its own per-turn estimate (costUSD per model), which is used as
 * is; Codex reports tokens only, priced here from PRICES. A model missing from PRICES counts its
 * tokens but adds no dollars, so the number can be low, never made up.
 */
export type TokenUsage = { input: number; output: number; cacheRead: number; cacheWrite: number };
export type TaskCost = { usd: number; tokens: TokenUsage; turns: number; /** models seen with no price, so the owner knows the dollars are short */ unpriced?: string[] };
export type TurnUsage = { model: string; tokens: TokenUsage; usd?: number };
/** USD per million tokens: input, output, cache read, cache write.
 * OpenAI additions verified 2026-10-21 against https://developers.openai.com/api/docs/pricing:
 * standard short-context processing, 30-minute cache writes. Older Anthropic entries retained.
 * Estimates do not account for long context, processing-tier or regional surcharges.
 */
export const PRICES: Record<string, [input: number, output: number, cacheRead: number, cacheWrite: number]> = {
  "claude-fable-5-1": [10, 50, 0.25, 12.5], "claude-fable-5": [10, 50, 1, 12.5], "claude-mythos-5-1": [10, 50, 0.25, 12.5],
  "claude-opus-5-5": [4, 20, 0.2, 5], "claude-opus-5": [5, 25, 0.5, 6.25], "claude-opus-4-8": [5, 25, 0.5, 6.25], "claude-opus-4-7": [5, 25, 0.5, 6.25], "claude-opus-4-6": [5, 25, 0.5, 6.25],
  "claude-sonnet-5-5": [2, 10, 0.2, 2.5], "claude-sonnet-5": [2, 10, 0.2, 2.5], "claude-sonnet-4-6": [3, 15, 0.3, 3.75],
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125], "claude-haiku-4-5": [1, 5, 0.1, 1.25],
  "gpt-5": [1.25, 10, 0.125, 1.25], "gpt-5-codex": [1.25, 10, 0.125, 1.25], "gpt-5-mini": [0.25, 2, 0.025, 0.25], "gpt-5-nano": [0.05, 0.4, 0.005, 0.05],
  "gpt-6-astra": [10, 50, 1, 12.5], "gpt-6.1-sol": [2, 10, 0.1, 2.5], "gpt-6-luna": [0.1, 0.5, 0.01, 0.125],
  "gpt-5.6-sol": [4, 20, 0.4, 5],
};
/** the price row for a model id, tolerating date stamps and variants ("claude-opus-5-5-20260401", "gpt-5.1-codex-max" → gpt-5-codex) */
export function priceFor(model: string): [number, number, number, number] | undefined {
  const m = model.toLowerCase().replace(/-\d{8}$/, "").replace(/^(us|eu|apac)\./, "").replace(/^anthropic\./, "");
  if (PRICES[m]) return PRICES[m];
  const openai = /^(gpt-\d+(?:\.\d+)?-(?:astra|sol|terra|luna))(?:-|$)/.exec(m)?.[1];
  if (openai) return PRICES[openai]; // Unknown family releases must not inherit generic GPT-5 prices.
  const family = /^(claude-(?:fable|mythos|opus|sonnet|haiku)-\d(?:-\d)?)/.exec(m)?.[1];
  if (family && PRICES[family]) return PRICES[family];
  if (/^gpt-5/.test(m)) return PRICES[/mini/.test(m) ? "gpt-5-mini" : /nano/.test(m) ? "gpt-5-nano" : /codex/.test(m) ? "gpt-5-codex" : "gpt-5"];
  return undefined;
}
export const ZERO_TOKENS: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
export function usdFor(model: string, t: TokenUsage): number | undefined {
  const p = priceFor(model);
  return p ? (t.input * p[0] + t.output * p[1] + t.cacheRead * p[2] + t.cacheWrite * p[3]) / 1e6 : undefined;
}
/** the task's running total after one more turn */
export function addTurnCost(prev: TaskCost | undefined, turns: TurnUsage[]): TaskCost {
  const c: TaskCost = prev ? { ...prev, tokens: { ...prev.tokens }, unpriced: prev.unpriced ? [...prev.unpriced] : undefined } : { usd: 0, tokens: { ...ZERO_TOKENS }, turns: 0 };
  for (const u of turns) {
    for (const k of Object.keys(ZERO_TOKENS) as (keyof TokenUsage)[]) c.tokens[k] += u.tokens[k] || 0;
    const usd = u.usd ?? usdFor(u.model, u.tokens);
    if (usd === undefined) { if (!c.unpriced?.includes(u.model)) c.unpriced = [...(c.unpriced ?? []), u.model]; } else c.usd += usd;
  }
  c.turns += 1;
  return c;
}
export const totalTokens = (t: TokenUsage) => t.input + t.output + t.cacheRead + t.cacheWrite;
/** "1.2M", "340k", "900" */
export const shortTokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
/** "$1.23" (under $10 to the cent, then to the dime); "~" in front when some model had no price */
export const shortUsd = (c: TaskCost) => `${c.unpriced?.length ? "~" : ""}$${c.usd < 10 ? c.usd.toFixed(2) : c.usd.toFixed(1)}`;
/** the dashboard cell: "$1.23 · 340k" */
export const costCell = (c?: TaskCost) => (c ? `${shortUsd(c)} ${shortTokens(totalTokens(c.tokens))}` : "");
/** the line that goes on the PR and the ticket with the evidence */
export const costLine = (c?: TaskCost) => c ? `Agent cost: ${shortUsd(c)} (est.) over ${c.turns} turn${c.turns === 1 ? "" : "s"} and ${shortTokens(totalTokens(c.tokens))} tokens (${shortTokens(c.tokens.input + c.tokens.cacheRead + c.tokens.cacheWrite)} in, ${shortTokens(c.tokens.output)} out${c.tokens.cacheRead ? `, ${Math.round((100 * c.tokens.cacheRead) / Math.max(1, c.tokens.input + c.tokens.cacheRead + c.tokens.cacheWrite))}% from cache` : ""})${c.unpriced?.length ? `; no price known for ${c.unpriced.join(", ")}, so the dollars are low` : ""}.` : "";

/** failed tasks stay on the dashboard for a day; completed ones are the most recent KEEP_COMPLETED */
export const VIEW_RETENTION_MS = 24 * 60 * 60_000;
export const KEEP_COMPLETED = 6;
export const FINISHED: readonly string[] = ["ready", "done", "failed", "released"];
type Finishable = { id: string; status: string; finishedAt?: number; updatedAt: number };
const finishedAt = (t: Finishable) => t.finishedAt ?? t.updatedAt;
/** finished without failing: ready to merge, merged or closed, or released */
export const isCompleted = (t: { status: string }) => FINISHED.includes(t.status) && t.status !== "failed";
/** the newest completed tasks, newest first */
export const recentCompleted = <T extends Finishable>(tasks: T[], keep = KEEP_COMPLETED): T[] =>
  tasks.filter(isCompleted).sort((a, b) => finishedAt(b) - finishedAt(a)).slice(0, keep);
export function visibleTasks<T extends Finishable>(tasks: T[], now: number, retention = VIEW_RETENTION_MS): T[] {
  const recent = new Set(recentCompleted(tasks).map((t) => t.id));
  return tasks.filter((t) => !FINISHED.includes(t.status) || recent.has(t.id) || (t.status === "failed" && now - finishedAt(t) < retention));
}
/**
 * What the daemon keeps in the state file: everything open, the newest KEEP_COMPLETED completed
 * tasks, every task still ready to merge (its PR is open and a Slack update can reopen it), and
 * failed tasks for a week.
 */
export function retainedTasks<T extends Finishable>(tasks: T[], now: number): T[] {
  const recent = new Set(recentCompleted(tasks).map((t) => t.id));
  return tasks.filter((t) => !FINISHED.includes(t.status) || recent.has(t.id) || t.status === "ready" || (t.status === "failed" && now - finishedAt(t) < 7 * 24 * 3_600_000));
}
/** "3m", "2h 05m", "1d 4h" */
export function ago(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** a ClickUp scope to watch: one list, a folder of lists, or a whole space; from the sidebar URL (/v/li/, /v/f/, /v/s/) or a bare id (a list) */
export type ClickupScope = { kind: "list" | "folder" | "space"; id: string; /** the workspace, from the URL when it had one; a space or folder scan needs it */ teamId?: string };
export const clickupScopeFrom = (text: string): ClickupScope | undefined => {
  const t = text.trim();
  const m = /(?:app\.clickup\.com\/(\d+))?\/v\/(li|l|f|s)\/(\d+)/.exec(t);
  if (m) return { kind: m[2] === "s" ? "space" : m[2] === "f" ? "folder" : "list", id: m[3], ...(m[1] ? { teamId: m[1] } : {}) };
  const bare = /^(?:(list|folder|space)[:\s]+)?(\d{6,})$/i.exec(t);
  return bare ? { kind: (bare[1]?.toLowerCase() as ClickupScope["kind"]) ?? "list", id: bare[2] } : undefined;
};
/** a saved secret as the wizard shows it back: first and last few characters only */
export const masked = (v: string) => (v.length > 12 ? `${v.slice(0, 5)}…${v.slice(-4)}` : "••••");
/** what the setup wizard accepts for a ClickUp list: the list's URL or its bare id */
export const clickupListIdFrom = (text: string): string | undefined => { const s = clickupScopeFrom(text); return s?.kind === "list" ? s.id : undefined; };
/** a Slack member id as people paste it: bare, as a mention, or at the end of a profile URL */
export const slackUserIdFrom = (text: string): string | undefined => /\b([UW][A-Z0-9]{6,})\b/.exec(text.trim().toUpperCase())?.[1];
/** "1,3" or "to do,backlog" against a list of names → the chosen names, once each, unknown ones dropped */
export function chooseFrom(answer: string, options: string[]): string[] {
  const picks = answer.split(",").map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of picks) {
    const n = Number(p);
    const name = Number.isInteger(n) && n >= 1 && n <= options.length ? options[n - 1] : options.find((o) => o.toLowerCase() === p.toLowerCase());
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/**
 * Evidence: before a PR is handed to humans, the worker proves the feature works and posts the
 * proof on the PR and the ticket, each linking to the other. The proof is a list of user stories:
 * each one thing a person or a scheduled job does in production once the change ships, with the
 * captures that show it happening. A person's story gets screenshots of the running app over a
 * seeded local database; a scheduled job's story has no screen, so it gets the job's real output
 * and a generated diagram of the tables and steps involved.
 */
export const EVIDENCE_DIR = ".consort/ship/evidence";
export const EVIDENCE_MANIFEST = `${EVIDENCE_DIR}/manifest.json`;
/** the heading the one evidence comment on the PR opens with */
export const EVIDENCE_HEADING = "## User stories";
/** headings older workers used for the same comment; still recognized so it is edited, not duplicated */
export const EVIDENCE_HEADINGS = [EVIDENCE_HEADING, "## Evidence"];
export type EvidenceItem = { title: string; image?: string; text?: string; command?: string; note?: string; /** the image is a generated diagram of data and logic, not a capture of the app */ diagram?: boolean };
/** who does the thing in production: a person (or another system calling in), or a job on a schedule */
export type EvidenceActor = "user" | "cron";
export type EvidenceStory = { actor: EvidenceActor; story: string; status: "passed" | "failed" | "blocked"; expected: string; observed: string; items: string[] };
export type EvidenceManifest = { status?: "passed" | "blocked"; stories?: EvidenceStory[]; blockers?: string[]; kind: "frontend" | "backend" | "mixed"; summary: string; seeded?: string; items: EvidenceItem[] };

export function parseEvidenceManifest(raw: unknown): EvidenceManifest | undefined {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { return undefined; } }
  const r = v as (Partial<EvidenceManifest> & { checks?: unknown }) | undefined;
  if (!r || typeof r !== "object") return undefined;
  const kind = r.kind === "frontend" || r.kind === "mixed" ? r.kind : "backend";
  const items: EvidenceItem[] = (Array.isArray(r.items) ? r.items : []).flatMap((i: any) => {
    if (!i || typeof i.title !== "string" || !i.title.trim()) return [];
    const image = typeof i.image === "string" && /\.(png|jpe?g|gif|webp)$/i.test(i.image) ? i.image.replace(/^\.?\/?/, "").replace(/^\.consort\/ship\/evidence\//, "") : undefined;
    const text = typeof i.text === "string" && i.text.trim() ? i.text.trim().slice(0, 6000) : undefined;
    if (!image && !text) return [];
    return [{ title: i.title.trim(), image, text, command: typeof i.command === "string" ? i.command.trim() : undefined, note: typeof i.note === "string" ? i.note.trim() : undefined, ...(i.diagram === true && image ? { diagram: true } : {}) }];
  });
  // `checks` is what manifests written before user stories called the same list
  const list = Array.isArray(r.stories) ? r.stories : Array.isArray(r.checks) ? r.checks : undefined;
  const stories = list?.map((c: any): EvidenceStory => ({ actor: c?.actor === "cron" ? "cron" : "user", story: [c?.story, c?.title, c?.name].find((t): t is string => typeof t === "string" && !!t.trim())?.trim() ?? "", status: c?.status === "passed" ? "passed" : c?.status === "failed" ? "failed" : "blocked", expected: typeof c?.expected === "string" ? c.expected : "", observed: typeof c?.observed === "string" ? c.observed : "", items: Array.isArray(c?.items) ? c.items.filter((t: unknown): t is string => typeof t === "string") : [] }));
  return { ...(r.status === "passed" || r.status === "blocked" ? { status: r.status } : {}), ...(stories ? { stories } : {}), ...(Array.isArray(r.blockers) ? { blockers: r.blockers.map(String) } : {}), kind, summary: typeof r.summary === "string" ? r.summary.trim() : "", seeded: typeof r.seeded === "string" ? r.seeded.trim() : undefined, items };
}

/** the changed files a user sees in a browser: pages, components and their styles, not their tests */
export const uiFilesOf = (paths: string[]): string[] =>
  paths.filter((p) => /\.(jsx|tsx|vue|svelte|html|css|scss)$/i.test(p) && !/(?:^|\/)(?:__tests__|tests?|e2e|stories)\/|\.(?:test|spec|stories)\.[a-z]+$/i.test(p));

/** a capture of the running app: an image that is neither a diagram nor rendered text */
const isScreenshot = (i: EvidenceItem) => !!i.image && !i.diagram && !i.text;

/** A capture is not proof until every user story passes, points to real output, and nothing is shown that is not part of a story. */
export function evidenceProblems(m: EvidenceManifest | undefined, uiFiles: string[] = []): string[] {
  if (!m) return ["No readable evidence manifest was written."];
  const issues: string[] = [];
  // a change to a page is proven by a screenshot of that page in the running app, never by API output drawn as a picture
  if (uiFiles.length && !m.items.some(isScreenshot)) issues.push(`This change edits pages (${uiFiles.slice(0, 4).map((f) => f.split("/").pop()).join(", ")}${uiFiles.length > 4 ? ", …" : ""}) but no story has a screenshot of them: open each page in the running app and screenshot every step a user takes and the result.`);
  if (m.status !== "passed") issues.push("Evidence has not passed.");
  if (m.blockers?.length) issues.push(...m.blockers);
  if (!m.summary.trim()) issues.push("Evidence needs a summary of the working result.");
  if (!m.items.length) issues.push("Evidence contains no captures or output.");
  else if (m.kind !== "backend" && !m.items.some(isScreenshot)) issues.push("Frontend evidence needs screenshots of the working feature.");
  if (!m.stories?.length) issues.push("User stories are missing.");
  (m.stories ?? []).forEach((c, n) => {
    // name the story and the exact field at fault, so the owner and the next turn know what to fix
    const name = c.story ? `"${brief(c.story, 80)}"` : `Story ${n + 1}`;
    if (!c.story.trim()) issues.push(`Story ${n + 1} has no "story" text: write its trigger and end result in the "story" field.`);
    if (c.status !== "passed") issues.push(`${name} is marked ${c.status}, not passed.`);
    const empty = (["expected", "observed"] as const).filter((f) => !c[f].trim());
    if (empty.length) issues.push(`${name} has an empty "${empty.join('" and "')}" field.`);
    const proof = c.items.map((title) => m.items.find((i) => i.title === title));
    const missing = c.items.filter((title) => !m.items.some((i) => i.title === title));
    if (!c.items.length) issues.push(`${name} lists no items as proof.`);
    else if (missing.length) issues.push(`${name} points to items that do not exist: ${missing.map((t) => `"${brief(t, 60)}"`).join(", ")}.`);
    // a job on a schedule has no screen to capture, so its story shows the tables and steps instead
    else if (c.actor === "cron" && !proof.some((i) => i!.diagram || isScreenshot(i!))) issues.push(`${name} is a scheduled job and needs a generated diagram of its data and logic.`);
  });
  if (m.stories?.length) for (const i of m.items) if (!m.stories.some((c) => c.items.includes(i.title))) issues.push(`Evidence item belongs to no user story: ${i.title}`);
  return issues;
}

/** what counts as a user story, said once for the capture, refresh and verify prompts */
export const USER_STORY_RULES = `A user story is one thing that happens in production once this change ships, written as its trigger and its end result. There are two kinds, set as "actor":
- "user": a person using the product, or another system calling in. "An admin pastes a practice's Elation key on the Connections page → Mono verifies it with Elation and starts syncing that practice."
- "cron": a job on a schedule. "Every day at 7 AM, Mono matches newly enrolled members to their Elation charts."
Only what a user or a scheduled job does in production is a story. A test run, a typecheck, a migration, a seed script, a refactor, or a command only a developer would type is never a story and never an item; mention passing tests in one sentence of the summary at most. Name the real page, button, schedule, table and result in the story, in plain words a reviewer who has not read the diff can follow.`;

export const EVIDENCE_PROMPT = (i: { helper: string; ticketUrl: string; prUrl: string; worktree: string; repoRoot?: string; /** the PHI/PII guard is on: rows come from the task's own seeded database only */ phi?: boolean; /** changed pages and components: each needs a screenshot in the running app */ uiFiles?: string[] }) => `## This turn: user stories that show the feature working, for the people who will merge it

The PR has been through Consort's review rounds. Before it goes to human reviewers, produce proof a reviewer can look at without running anything, and write it to ${EVIDENCE_DIR}/ in this worktree with a manifest at ${EVIDENCE_MANIFEST}.

Reviewers want to see the workflow the way a user sees it: screenshots of the real app, one per step, ending on the result.${i.uiFiles?.length ? ` This change edits pages a user sees (${i.uiFiles.join(", ")}), so the evidence must include browser screenshots of those pages in the running app, with the data this change produces on screen. API responses, database rows or logs drawn as pictures never stand in for a page.` : ""} Use text captures and diagrams only for what has no screen: a scheduled job's run, or another system calling an API.

The proof is a list of user stories. ${USER_STORY_RULES}

Work out the stories first, from SPEC.md, TICKET.md and the diff: list every way a user or a scheduled job meets this change in production. Every acceptance criterion that describes behavior must be shown by at least one story. Then act each story out for real and capture it.

A story must show the feature actually working. An error page, unavailable map tiles, missing API key, broken dependency, or partially working flow is a blocker, never a passed story. Inspect every screenshot and diagram with your image-viewing tool and read every command's output. Fix what you can and capture the successful result again. Preserve diagnostics locally, but exclude failed captures from the successful manifest.

If blocked, stop and ask the owner with [ask-user: <specific blocker and what you need>]. Do not claim success or invent a workaround that changes the business requirement. ${AI_COST_POLICY}

An existing required key covered by the sub-dollar allowance can be used without asking again. For a missing credential, determine its exact env variable and the app's env-file convention from the repo. Ask the owner to add that variable to ${i.repoRoot ?? "the repository root on the Consort machine"}/.env (or the repository's documented root env file), then confirm in Slack. Never ask for a secret in Slack. Only after that confirmation, copy the required named variable from the root env file into the worktree's appropriate ignored env file, preserve unrelated settings, restart the app, and rerun the blocked flow. Never print, post, screenshot, or commit env values, and never copy the entire root env file. Do not copy production secrets that the local feature does not require.

How to capture each kind of story:
- **A person on a screen:** the story is told in screenshots of the real app, not in API output. Seed a local database with data that exercises the feature (use the repo's own seed or fixture scripts, migrations and docker-compose if it has them; invent plausible data where it has none), start the app locally, do what the person would do, and take a screenshot of each step and of the result. Take them with the helper: \`node ${i.helper} <url> [width height]\` captures a page to a PNG and prints its path; move or copy each PNG into ${EVIDENCE_DIR}/ with a descriptive file name. Stop the app and any containers when done.
- **A scheduled job:** there is no screen, so show two things. First, run the job for real against the seeded local database the way the schedule would start it, and capture what it changed: the rows before and after${i.phi ? " (from this task's seeded local database only, never a warehouse or real member rows)" : ""}, the messages or calls it sent. Save that as text in an item, and also as a picture: pipe the text to \`node ${i.helper} --text "<title>" > ${EVIDENCE_DIR}/<name>.png\`. Second, generate a diagram of how the data and logic work, as its own item with "diagram": true: write a JSON file describing the tables the job reads and writes, how they relate, and the steps it takes in order, then run \`node ${i.helper} --erd "<title>" < <file>.json > ${EVIDENCE_DIR}/<name>.png\`. The JSON is { "steps": ["<what happens first, naming the schedule>", "<next>"], "tables": [{ "name": "<table>", "note": "<read or written, and when>", "columns": ["id PK", "member_id FK", "<only the columns this job touches>"] }], "relations": [{ "from": "<table>.<column>", "to": "<table>.<column>", "label": "<how they relate>" }] }. Take table and column names from the real schema, never invented. If the job's result also shows on a page, screenshot that page too.
- **Another system calling in** (an API client, a webhook): make the real call and capture the request and the response as text, and as a picture with \`--text\`.

Manifest schema (JSON):
{ "status": "passed" | "blocked", "blockers": [], "kind": "frontend" | "backend" | "mixed", "summary": "<two or three sentences: what a user and the scheduled jobs can now do, and how it was shown>", "seeded": "<how the local data was seeded, or omitted>",
  "stories": [{ "actor": "user" | "cron", "story": "<trigger → end result>", "status": "passed" | "failed" | "blocked", "expected": "<what should happen>", "observed": "<what did happen>", "items": ["<title of each item that shows this story, in the order a reader should see them>"] }],
  "items": [ { "title": "<what this shows>", "image": "<file name in ${EVIDENCE_DIR}>", "diagram": true, "text": "<the output, for text items>", "command": "<the command run, if any>", "note": "<one line of context>" } ] }

Rules: set status to passed only when every story passed and blockers is empty; every item belongs to exactly one story and an item that shows no story is left out; a "cron" story has a "diagram": true item unless it has a screenshot; set "diagram" only on images made with \`--erd\`; "kind" says whether any story has a screen ("frontend"), none does ("backend"), or both ("mixed"); real output only, never mocked or hand-edited; no secrets or real customer data in any capture; three to eight stories and six to twelve items is plenty; name files for what they show. Consort posts the stories to the PR (${i.prUrl}) and the ticket (${i.ticketUrl}), each linking to the other. ${EVIDENCE_ONE_PLACE} Do not post, upload or link the captures anywhere yourself. Reply with one line per story when done.`;

/** One home for proof: every prompt that lets the agent write on the PR carries this. */
export const EVIDENCE_ONE_PLACE = `Evidence lives in exactly one place on the PR: the single comment that starts with "${EVIDENCE_HEADING}", which Consort writes from the manifest. The PR description never repeats it: no screenshots, no diagrams, no captured output, and no "User stories", "Screenshots", "Evidence" or "Proof" section there. The description says what was built and why; Consort adds one line pointing to the evidence comment.`;

/** marks the line in the PR description that points at the evidence comment */
export const EVIDENCE_POINTER_MARKER = "<!-- consort-evidence-pointer -->";
const EVIDENCE_SECTION = /^(?:\d+[.)]\s*)?(?:user stor(?:y|ies)|screen\s?shots?|evidence|proof|visual (?:proof|evidence)|captures?)\b/i;
/** an image embed hosted where Consort puts evidence: the consort-evidence branch, or a commit-pinned blob link with ?raw=true */
const EVIDENCE_IMAGE = /!\[[^\]]*\]\((?:[^)\s]*consort-evidence[^)\s]*|https:\/\/github\.com\/[^)\s]+\/blob\/[0-9a-f]{7,40}\/[^)\s]+\?raw=true)[^)]*\)|<img\b[^>]*(?:consort-evidence|\/blob\/[0-9a-f]{7,40}\/[^"'>\s]+\?raw=true)[^>]*>/gi;

/**
 * Take evidence out of a PR description so it is not shown twice (once there, once in the evidence
 * comment): sections headed User stories / Screenshots / Evidence / Proof go whole, evidence-hosted images go
 * wherever they sit, and one line pointing at the evidence comment takes the place of the first
 * thing removed. A description with nothing to remove comes back unchanged (\`removed: 0\`).
 */
export function stripEvidenceFromDescription(body: string, evidenceUrl: string): { body: string; removed: number } {
  const pointer = `**User stories:** each one, with its screenshots and captured output, is in [the user stories comment](${evidenceUrl}). ${EVIDENCE_POINTER_MARKER}`;
  const out: string[] = [];
  let removed = 0, skipping = 0 /* heading level of the section being dropped */, fence = false, pointerAt = -1;
  const lines = body.split("\n");
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      if (skipping && heading[1].length <= skipping) skipping = 0;
      if (!skipping && EVIDENCE_SECTION.test(heading[2].replace(/[*_`]/g, ""))) { skipping = heading[1].length; removed++; if (pointerAt < 0) pointerAt = out.length; continue; }
    }
    if (skipping) continue;
    if (line.includes(EVIDENCE_POINTER_MARKER)) { if (pointerAt < 0) pointerAt = out.length; continue; }
    if (!fence && EVIDENCE_IMAGE.test(line)) {
      EVIDENCE_IMAGE.lastIndex = 0;
      const rest = line.replace(EVIDENCE_IMAGE, "").trim();
      removed++;
      if (pointerAt < 0) pointerAt = out.length;
      // a line that held only images (and list or table punctuation around them) goes whole
      if (rest.replace(/[|\-*:\s]/g, "")) out.push(rest);
      continue;
    }
    EVIDENCE_IMAGE.lastIndex = 0;
    out.push(line);
  }
  if (!removed) return { body, removed: 0 };
  out.splice(pointerAt < 0 ? out.length : pointerAt, 0, pointer, "");
  return { body: out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n", removed };
}

/** the agent's reply when a later change left the published evidence and every PR comment accurate */
export const EVIDENCE_CURRENT = "[evidence-current]";
export const evidenceCurrent = (reply: string) => reply.includes(EVIDENCE_CURRENT);

/**
 * After evidence is published the branch keeps changing (review fixes, CI repairs, merges, owner
 * requests). This turn brings what Consort already wrote on the PR back in line with the code, by
 * editing it where it stands rather than posting a correction underneath.
 */
export const EVIDENCE_REFRESH_PROMPT = (i: { helper: string; prUrl: string; pr: number; since?: string; phi?: boolean }) => `## This turn: bring the PR's evidence and comments up to date after a change

The branch changed after Consort published evidence on ${i.prUrl}. Someone reading the PR from the top must find only statements and screenshots that match the code as it is now. Do not change product code in this turn.

1. Make sure this worktree is at the PR's head (git fetch, then fast-forward if it is behind). Read what changed${i.since ? `: \`git diff ${i.since}..HEAD\` and \`git log ${i.since}..HEAD\`` : " since the evidence was captured (compare the commits after the evidence comment's date)"}.
2. Read ${EVIDENCE_MANIFEST} and every capture it names. The manifest is a list of user stories under "stories" (an older manifest calls the list "checks": rename it, and give each story its "actor"). ${USER_STORY_RULES}
   For each story and each of its items decide whether the change made the story's wording, its expected or observed result, or the item's screenshot, diagram, output, command, title, note, or the summary wrong or misleading. Recapture each outdated item the same way it was first captured (screenshots: \`node ${i.helper} <url> [width height]\`; text: \`node ${i.helper} --text "<title>" > ${EVIDENCE_DIR}/<name>.png\`; a scheduled job's diagram, marked "diagram": true in its item: \`node ${i.helper} --erd "<title>" < <file>.json > ${EVIDENCE_DIR}/<name>.png\`, where the JSON is { "steps": ["<in order>"], "tables": [{ "name": "<table>", "note": "<read or written>", "columns": ["<column>"] }], "relations": [{ "from": "<table>.<column>", "to": "<table>.<column>", "label": "<how>" }] } taken from the real schema), ${i.phi ? "from this task's seeded local database only, " : ""}overwrite or replace the old file, and rewrite the manifest so every word of it describes the current code. Add a story when the change added something a user or a scheduled job does in production; drop a story or item that no longer applies, and drop anything that is not a story (a test run, a migration, a developer command). Every item must belong to a story, and a "cron" story with no screenshot needs a diagram item. Keep stories and items the change did not touch exactly as they are. The same rules as the first capture apply: real output only, no secrets or real customer data, an error page is never proof.
3. Read every comment this account wrote on the PR (\`gh api user --jq .login\`, then \`gh api --paginate repos/{owner}/{repo}/issues/${i.pr}/comments\`), and the PR description (\`gh pr view ${i.pr} --json body\`). Leave the comment that starts with "${EVIDENCE_HEADING}" (or, from an older worker, "## Evidence") alone: Consort rewrites it from the manifest. For any other comment of ours, or the description, that now says something untrue (an outdated description of the behavior, a screenshot of the old UI, a file or name that changed, a later "update" comment that corrects an earlier one), edit it in place so it reads correctly on its own: \`gh api -X PATCH repos/{owner}/{repo}/issues/comments/<id> -F body=@<file>\`, \`gh pr edit ${i.pr} --body-file <file>\`. Fold a correction comment into the comment it corrects and delete the correction (\`gh api -X DELETE repos/{owner}/{repo}/issues/comments/<id>\`). ${EVIDENCE_ONE_PLACE} If the description or another comment of ours repeats evidence, remove it there. Never post a new top-level comment in this turn, never edit or delete anyone else's comment, and leave replies inside review threads as they are.

If nothing in the manifest needed to change, end your reply with exactly ${EVIDENCE_CURRENT} (still do step 3). Otherwise end with one line per story or item you changed and why. If you cannot recapture something, ask the owner with [ask-user: <specific blocker and what you need>].`;

/** A fresh agent independently checks artifacts rather than trusting the capture agent's summary. */
export const VERIFY_EVIDENCE_PROMPT = `Independently verify ${EVIDENCE_MANIFEST} against .consort/ship/SPEC.md, TICKET.md, the diff, and the actual evidence files. Read every image using image tools and inspect command output. Do not trust manifest.status or prose claiming success. The manifest is a list of user stories. ${USER_STORY_RULES} Require that every way a user or a scheduled job meets this change in production has a story, that every acceptance criterion describing behavior is shown by a story, and that each story's captures show it working end to end with working external dependencies. A story or item that is not something a user or a scheduled job does in production (a test run, a typecheck, a migration, a developer command) means evidence is blocked until it is removed. A "cron" story needs its real run output and a generated diagram whose tables, columns and steps match the code; a diagram that names a table or column the schema does not have, or skips a step the job takes, is a blocker. API KEY REQUIRED tiles, error pages, missing credentials, failed stories, placeholder output, or unproven criteria mean evidence is blocked. Failure diagnostics do not prove a working feature. A page this change edits that no screenshot shows is a blocker; API output drawn as a picture does not show a page. Only block on what a reviewer would be misled by: a missing, failed or unproven story, a capture that does not show what it claims, or a diagram that does not match the code. Do not block on wording, style, comments in the code, or stories the spec says are out of scope. Do not edit the manifest or publish anything. If every story is proven, reply with exactly [evidence-approved]. Otherwise end with one line per blocker, at most five, each exactly: BLOCKER: <story number or "missing story"> — <what is wrong, one plain sentence> — <what to capture or fix>. Name any required env variable without its value. The capture agent gets these lines and fixes them; never waive a requirement.`;

export type EvidenceTiming = { startedAt: number; endedAt: number };
/** Wall-clock task time through verified evidence, including pauses. */
export function evidenceTimingLines(timing?: EvidenceTiming): string[] {
  if (!timing || !Number.isFinite(timing.startedAt) || !Number.isFinite(timing.endedAt) || timing.endedAt < timing.startedAt) return [];
  const stamp = (at: number) => new Date(at).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
  const seconds = Math.floor((timing.endedAt - timing.startedAt) / 1000);
  const hours = Math.floor(seconds / 3600), minutes = Math.floor((seconds % 3600) / 60);
  const duration = `${hours ? `${hours}h ` : ""}${hours || minutes ? `${minutes}m ` : ""}${seconds % 60}s`;
  return [`Start time: ${stamp(timing.startedAt)}`, `End time (evidence ready): ${stamp(timing.endedAt)}`, `Duration (including pauses): ${duration}`];
}

/** each story with the items that show it, in the story's order; items no story names come last under no story */
function storiesWithItems(m: EvidenceManifest): { story?: EvidenceStory; items: EvidenceItem[] }[] {
  const used = new Set<string>();
  const groups: { story?: EvidenceStory; items: EvidenceItem[] }[] = (m.stories ?? []).map((story) => ({ story, items: story.items.flatMap((title) => { const item = m.items.find((i) => i.title === title); if (!item) return []; used.add(title); return [item]; }) }));
  const rest = m.items.filter((i) => !used.has(i.title));
  if (rest.length) groups.push({ items: rest });
  return groups;
}
const actorLabel = (s: EvidenceStory) => s.actor === "cron" ? "Scheduled job" : "User";

/** the user stories as a GitHub comment: one section per story, its images inline, captured text folded away, the ticket linked */
export function evidenceMarkdownForPr(m: EvidenceManifest, images: Record<string, string>, ticketUrl: string, ticketRefText: string, cost?: TaskCost, timing?: EvidenceTiming): string {
  const metadata = [`Ticket: ${ticketRefText} (${ticketUrl})`, ...(m.seeded ? [`Local data: ${m.seeded}`] : []), ...(cost ? [costLine(cost)] : []), ...evidenceTimingLines(timing)];
  const out = [EVIDENCE_HEADING, "", m.summary || "What a user and the scheduled jobs can do with this change, shown working by Consort before handing the PR to reviewers.", "", metadata.join("  \n"), ""];
  storiesWithItems(m).forEach(({ story, items }, n) => {
    out.push(story ? `### ${n + 1}. ${story.story}` : `### Other captures`);
    if (story) out.push(`_${actorLabel(story)}._ ${story.observed}`.trim());
    for (const it of items) {
      out.push("", `**${it.title}**${it.note ? `  \n${it.note}` : ""}`);
      if (it.command) out.push("", "```", `$ ${it.command}`, "```");
      if (it.image) out.push("", images[it.image] ? `![${it.title}](${images[it.image]})` : `_(image ${it.image} could not be published)_`);
      // the picture carries the story; the raw text stays one click away
      if (it.text) out.push("", ...(it.image ? ["<details><summary>Captured output</summary>", ""] : []), "```", it.text, "```", ...(it.image ? ["", "</details>"] : []));
    }
    out.push("");
  });
  out.push(`_Posted by consort-cli. The same user stories are on the ticket._`);
  return out.join("\n");
}

/** the user stories as a ticket comment: plain text, image links listed, the PR linked */
export function evidenceTextForTicket(m: EvidenceManifest, images: Record<string, string>, prUrl: string, cost?: TaskCost, timing?: EvidenceTiming): string {
  const out = [`User stories shown working (gathered by Consort before handing the PR to reviewers)`, "", m.summary, "", `PR: ${prUrl}`, m.seeded ? `Local data: ${m.seeded}` : "", cost ? costLine(cost) : "", ...evidenceTimingLines(timing), ""];
  storiesWithItems(m).forEach(({ story, items }, n) => {
    out.push(story ? `${n + 1}. ${story.story} (${actorLabel(story).toLowerCase()})` : `Other captures`);
    if (story?.observed) out.push(`   Result: ${story.observed}`);
    for (const it of items) {
      out.push(`   - ${it.title}${it.note ? ` — ${it.note}` : ""}`);
      if (it.command) out.push(`     $ ${it.command}`);
      if (it.image) out.push(`     ${images[it.image] ?? `(image ${it.image} not published)`}`);
      if (it.text) out.push(...it.text.split("\n").slice(0, 40).map((l) => `     ${l}`));
    }
    out.push("");
  });
  out.push(`The same user stories, with the images inline, are on the PR.`);
  return out.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

/**
 * Every task gets an environment of its own so agents on one box never collide: a Docker
 * compose project name and label carrying the task's code, and a block of 100 ports from which
 * the app, database, cache and anything else take fixed offsets. The agent is told these on
 * every turn and keeps its overrides in .consort/env/ inside the worktree, never in tracked
 * files. When the task ends, everything labelled with the code is removed.
 */
export const PORT_FLOOR = 20_000;
export const PORT_BLOCK = 100;
export const PORT_CEILING = 60_000;
/** the first block at or above the floor that no live task holds */
export function allocatePortBase(used: number[], floor = PORT_FLOOR): number {
  const taken = new Set(used);
  for (let base = floor; base < PORT_CEILING; base += PORT_BLOCK) if (!taken.has(base)) return base;
  throw new Error("no free port block");
}
export const ENV_DIR = ".consort/env";
export const ENV_FILE = `${ENV_DIR}/.env.consort`;
export const ENV_DOC = ".consort/ship/ENV.md";
export type TaskEnv = Record<string, string>;
/** the variables every agent turn of the task runs with */
export function taskEnv(code: string, portBase: number): TaskEnv {
  const p = (n: number) => String(portBase + n);
  return {
    CONSORT_RUN: code, COMPOSE_PROJECT_NAME: code, CONSORT_DOCKER_RUN: code,
    CONSORT_PORT_BASE: String(portBase), CONSORT_PORT_RANGE: `${portBase}-${portBase + PORT_BLOCK - 1}`,
    PORT: p(0), CONSORT_APP_PORT: p(0), CONSORT_API_PORT: p(1), CONSORT_WEB_PORT: p(2), CONSORT_WORKER_PORT: p(3),
    CONSORT_DB_PORT: p(10), CONSORT_POSTGRES_PORT: p(10), CONSORT_REDIS_PORT: p(11), CONSORT_MONGO_PORT: p(12), CONSORT_MYSQL_PORT: p(13), CONSORT_ELASTIC_PORT: p(14), CONSORT_RABBIT_PORT: p(15), CONSORT_MAIL_PORT: p(16), CONSORT_S3_PORT: p(17),
    CONSORT_ENV_FILE: ENV_FILE, CONSORT_ENV_DIR: ENV_DIR,
  };
}

/** appended to every headless turn: the task's own ports and names, and the rules that keep tasks apart */
export const ENVIRONMENT_RULES = (env: TaskEnv) => `## Your environment on this machine (other agents share the box; these are yours while this turn runs)

- Docker: every container, network and volume you create must carry the label \`io.consort.run=${env.CONSORT_RUN}\` and a name starting \`${env.CONSORT_RUN}-\`. \`COMPOSE_PROJECT_NAME\` is already \`${env.CONSORT_RUN}\` in your shell, so \`docker compose\` isolates itself; never pass \`-p\` or a fixed \`container_name\` without the prefix.
- These services are one of the machine's shared sets for this repository: other tasks on it use them when this task is waiting, and Consort tears down sets nobody has used for 20 minutes. They may already be running, or hold another branch's data. Run \`${env.CONSORT_ENV_DIR}/up.sh\` before you rely on them (it migrates and seeds); if the schema has tables or migrations this branch does not know, or the data is wrong for your test, reset the database (drop and recreate it, then up.sh).
- Ports: use only ${env.CONSORT_PORT_RANGE}. The app on ${env.CONSORT_APP_PORT} (\`PORT\` is set), a second service on ${env.CONSORT_API_PORT}, Postgres on ${env.CONSORT_DB_PORT}, Redis on ${env.CONSORT_REDIS_PORT}, Mongo on ${env.CONSORT_MONGO_PORT}, MySQL on ${env.CONSORT_MYSQL_PORT}, others from ${env.CONSORT_PORT_BASE}+20 up. Never the defaults (5432, 6379, 3000, 8080…): another task may be on them.
- Configuration: never edit the repo's tracked env or config files. Put your overrides in \`${env.CONSORT_ENV_FILE}\` (DATABASE_URL, REDIS_URL, PORT, hostnames…) and load it before running anything: \`set -a; . ${env.CONSORT_ENV_FILE}; set +a\`. If the repo has a compose file, add \`${env.CONSORT_ENV_DIR}/compose.override.yml\` that remaps its ports into your range and use \`docker compose -f <repo compose> -f ${env.CONSORT_ENV_DIR}/compose.override.yml\`.
- \`${env.CONSORT_ENV_DIR}/up.sh\` starts your services and the app, \`${env.CONSORT_ENV_DIR}/down.sh\` stops them. Use them in the test session and for evidence. When a turn ends, stop the app and any dev servers you started, but leave the database and other services up for the next turn or task; Consort stops sets nobody uses.
- Secrets: only local, throwaway credentials in your overrides. Never copy production values.`;

/** the first turn of a task: find out what running this repo locally takes, and make it work on this task's ports */
export const ENVIRONMENT_PROMPT = (env: TaskEnv) => `## This turn: set up this task's local environment

Before any feature work, work out what it takes to run this repository locally and make it run on this task's own ports and containers, so the test session and the evidence step can start the app with seeded data at any time.

1. Read what the repo says about running it: README and docs, \`docker-compose*.yml\`, \`Dockerfile\`, \`.env.example\` or similar, \`package.json\` scripts (or the equivalent for its language), migrations and seed scripts, CI config. List every service it needs (database and kind, cache, queue, search, mail, object store), the env vars it reads, how migrations and seeds run, and how the dev server starts.
2. Write \`${ENV_DOC}\`: that list, then exactly how to start and stop everything for this task, with the real commands and this task's ports and names.
3. Write \`${env.CONSORT_ENV_FILE}\` with the overrides that point the app at your services on your ports (connection URLs, PORT, hosts), \`${env.CONSORT_ENV_DIR}/compose.override.yml\` if the repo uses compose, and \`${env.CONSORT_ENV_DIR}/up.sh\` / \`down.sh\` (bash, idempotent; up.sh starts services with the label and name prefix, waits until they answer, runs migrations and the seed when there is one, then starts the app in the background with its pid file under ${env.CONSORT_ENV_DIR}; down.sh stops the app and the services).
4. Prove it: run up.sh, check the database answers and the app responds on ${env.CONSORT_APP_PORT} (curl its root or health route), then run down.sh. Fix the scripts until both work.
5. Report in a few lines: the services, the ports, what seeds exist, and anything the repo needs that this machine lacks (name the missing tool; do not install system packages).

If the repository is a library or has no runnable app, say so in ENV.md and write up.sh/down.sh that only prepare what the tests need.`;

/** "3 files changed, 40 insertions(+), 2 deletions(-)" → { files, added, removed }; nothing changed → zeros */
export const parseShortstat = (text: string) => ({
  files: Number(/(\d+) files? changed/.exec(text)?.[1] ?? 0),
  added: Number(/(\d+) insertions?\(\+\)/.exec(text)?.[1] ?? 0),
  removed: Number(/(\d+) deletions?\(-\)/.exec(text)?.[1] ?? 0),
});
/** the DIFF cell: "+40 −2 ·3f", "+0 −0" while nothing has changed, "" when unknown */
export const diffCell = (d: { files: number; added: number; removed: number } | undefined) => (d ? `+${d.added} −${d.removed}${d.files ? ` ·${d.files}f` : ""}` : "");

/** the meters an account row shows: 5-hour, weekly, then one per model family, as short labels */
export type UsageBar = { short: string; label: string; percent: number; resetsAt?: number; tone: "ok" | "high" | "full" };
export function usageBars(windows: { id: string; label: string; percent: number; resetsAt?: number; model?: string; locked?: true }[]): UsageBar[] {
  const tone = (p: number, locked?: true): UsageBar["tone"] => (locked || p >= 95 ? "full" : p >= 80 ? "high" : "ok");
  const pick = (f: (w: (typeof windows)[number]) => boolean) => windows.find(f);
  const five = pick((w) => !w.model && /^5-hour/i.test(w.label));
  const week = pick((w) => !w.model && /^weekly$/i.test(w.label.trim()));
  const out: UsageBar[] = [];
  if (five) out.push({ short: "5h", label: five.label, percent: five.percent, resetsAt: five.resetsAt, tone: tone(five.percent) });
  if (week) out.push({ short: "wk", label: week.label, percent: week.percent, resetsAt: week.resetsAt, tone: tone(week.percent) });
  for (const w of windows.filter((w) => w.model)) out.push({ short: w.model!.toLowerCase().split(/\s+/)[0], label: w.label, percent: w.percent, resetsAt: w.resetsAt, tone: tone(w.percent, w.locked) });
  return out;
}
/** "5h ▰▰▰▱▱▱▱▱▱▱ 24" — one meter as text; `paint` colours by tone */
export const usageBarText = (b: UsageBar, width = 10, paint: (s: string, tone: UsageBar["tone"]) => string = (s) => s): string => {
  const filled = Math.round(Math.min(100, Math.max(0, b.percent)) / 100 * width);
  return `${b.short} ${paint("▰".repeat(filled) + "▱".repeat(width - filled), b.tone)} ${String(b.percent).padStart(3)}`;
};


/** Seconds remain visible until a scanner starts; overdue scanners never pretend to be counting. */
export function scanCountdown(job: { enabled: boolean; lastScanAt?: number; scanStartedAt?: number; everyMinutes: number }, now: number): string {
  if (!job.enabled) return "off";
  const clock = (ms: number) => { const seconds = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`; };
  if (job.scanStartedAt && job.scanStartedAt > (job.lastScanAt ?? 0)) return `scanning · ${clock(now - job.scanStartedAt)} elapsed`;
  const remaining = (job.lastScanAt ?? 0) + job.everyMinutes * 60_000 - now;
  return !job.lastScanAt || remaining <= 0 ? "due now" : `next scan in ${clock(remaining)}`;
}


export const REVIEW_QUIET_MS = 3 * 60_000;
export type ReviewBatch = { fingerprint: string; stableSince: number };
/** A new reply, edit, replacement, or resolved thread restarts the three-minute quiet period. */
export function observeReviewBatch(previous: ReviewBatch | undefined, comments: PrState["unresolved"], now: number): { batch?: ReviewBatch; ready: boolean } {
  if (!comments.length) return { ready: false };
  const fingerprint = JSON.stringify(comments.map((c) => [c.id, c.author, c.body]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  const batch = previous?.fingerprint === fingerprint ? previous : { fingerprint, stableSince: now };
  return { batch, ready: now - batch.stableSince >= REVIEW_QUIET_MS };
}
