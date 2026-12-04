import { randomUUID } from "node:crypto";
import { loadState, mutateState, processAlive, type CliState, type Job, type Task } from "./state";

/** Separate task backlog, provider turns, and environments: polling consumes no AI slot. */
const open = (task: Task) => ["working", "waiting", "monitoring"].includes(task.status);
const positive = (value: number | undefined, fallback: number) => Number.isInteger(value) && value! > 0 ? value! : fallback;
export const openTaskLimit = (job: Job) => positive(job.maxOpenTasks, Math.max(8, job.maxParallel * 4));
export const environmentLimit = (job: Job) => positive(job.maxEnvironments, openTaskLimit(job));
/** a review waiting on the owner's word or on the author's next push runs no AI: only reviews in progress use a review scanner's slots */
export const availableReviewSlots = (state: CliState, job: Job) => Math.max(0, openTaskLimit(job) - state.tasks.filter(t => t.jobId === job.id && t.status === "working").length);
export const availableTaskSlots = (state: CliState, job: Job) => Math.max(0, Math.min(openTaskLimit(job) - state.tasks.filter(t => t.jobId === job.id && open(t)).length, positive(state.capacity?.maxOpenTasks, 32) - state.tasks.filter(open).length));

/** the lease the covered analyst takes (cli/covered.ts); it is not one of the subscription accounts */
export const COVERED_ACCOUNT = "covered";

export class AccountUnavailableError extends Error {
  constructor(public accountId: string, public busy = false) { super(busy ? `Account ${accountId} had no free turn slot.` : `Account ${accountId} reached its usage limit while waiting for capacity.`); this.name = "AccountUnavailableError"; }
}

export const maxAgentTurnUnits = (taskId: string, accountId: string): number => {
  const state = loadState();
  const task = state.tasks.find(t => t.id === taskId);
  const job = state.jobs.find(j => j.id === task?.jobId);
  const account = state.accounts.find(a => a.id === accountId);
  if (!task || !job || !account) throw new Error(`Missing task, job or account for task ${taskId}.`);
  return Math.min(positive(job.maxParallel, 2), positive(account.maxActiveTurns, 2), positive(state.capacity?.maxActiveTurns, 4));
};

/** how many agent turns each account is running right now, across every worker */
export function runningTurns(state: CliState): Map<string, number> {
  const out = new Map<string, number>();
  for (const turn of state.tasks.flatMap(t => t.activeTurns ?? [])) if (processAlive(turn.pid)) out.set(turn.accountId, (out.get(turn.accountId) ?? 0) + (turn.units ?? 1));
  return out;
}

export function tryAcquireAgentTurn(taskId: string, accountId: string, units = 1): string | undefined {
  if (!Number.isInteger(units) || units < 1) throw new Error("Agent capacity units must be a positive integer.");
  return mutateState(state => {
    for (const t of state.tasks) t.activeTurns = t.activeTurns?.filter(turn => processAlive(turn.pid));
    const task = state.tasks.find(t => t.id === taskId);
    if (!task || !open(task)) throw new Error(`Task ${taskId} cannot start an agent turn.`);
    const job = state.jobs.find(j => j.id === task.jobId);
    // the covered analyst is not a subscription account: it has its own installation-wide limit and no usage block
    const account = accountId === COVERED_ACCOUNT ? { maxActiveTurns: state.phi?.coveredMaxActive ?? 1, blockedUntil: undefined } : state.accounts.find(a => a.id === accountId);
    if (!job || !account) throw new Error(`Missing job or account for task ${taskId}.`);
    if (account.blockedUntil && account.blockedUntil > Date.now()) throw new AccountUnavailableError(accountId);
    const active = state.tasks.flatMap(t => (t.activeTurns ?? []).map(turn => ({ ...turn, jobId: t.jobId })));
    const total = (turns: typeof active) => turns.reduce((n, turn) => n + (turn.units ?? 1), 0);
    const globalLimit = positive(state.capacity?.maxActiveTurns, 4);
    const jobLimit = positive(job.maxParallel, 2);
    const accountLimit = positive(account.maxActiveTurns, 2);
    if (units > Math.min(globalLimit, jobLimit, accountLimit)) throw new Error(`Agent capacity request ${units} exceeds task ${taskId} limits.`);
    if (total(active) + units > globalLimit) return undefined;
    if (total(active.filter(t => t.jobId === job.id)) + units > jobLimit) return undefined;
    if (total(active.filter(t => t.accountId === accountId)) + units > accountLimit) return undefined;
    const id = randomUUID();
    (task.activeTurns ??= []).push({ id, pid: process.pid, accountId, startedAt: Date.now(), units });
    return id;
  });
}
/** Try all eligible accounts before queueing behind any one account. Each reservation is locked. */
export function tryAcquireAnyAgentTurn(taskId: string, accountIds: string[]): { accountId: string; lease: string } | undefined {
  for (const accountId of accountIds) {
    try {
      const lease = tryAcquireAgentTurn(taskId, accountId);
      if (lease) return { accountId, lease };
    } catch (error) { if (!(error instanceof AccountUnavailableError)) throw error; }
  }
  return undefined;
}
export function releaseAgentTurn(taskId: string, lease: string) {
  mutateState(state => { const t = state.tasks.find(t => t.id === taskId); if (t) t.activeTurns = t.activeTurns?.filter(turn => turn.id !== lease); });
}
/** waits for a free turn slot on the account; with `maxWaitMs`, gives up so the caller can try another account */
export async function withAgentTurn<T>(taskId: string, accountId: string, action: () => Promise<T>, units = 1, maxWaitMs?: number): Promise<T> {
  let lease: string | undefined;
  const until = maxWaitMs === undefined ? Infinity : Date.now() + maxWaitMs;
  while (!(lease = tryAcquireAgentTurn(taskId, accountId, units))) {
    if (Date.now() >= until) throw new AccountUnavailableError(accountId, true);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  try { return await action(); } finally { releaseAgentTurn(taskId, lease); }
}
