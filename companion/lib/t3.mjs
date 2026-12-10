import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import os from "node:os";

const PROJECTS_SQL = "select project_id from projection_projects where deleted_at is null and archived_at is null";
const PENDING_SQL = "select thread_id, kind from orchestration_v2_projection_runtime_requests where status = 'pending'";
const STATE_ORDER = { approval: 0, question: 1, failed: 2, working: 3, waiting: 4, done: 5 };
const ACTIVE_RUN = new Set(["preparing", "queued", "starting", "running", "waiting"]);

function defaultExec(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { maxBuffer: 10 * 1024 * 1024, timeout: 10000 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr: String(stderr ?? "") }));
      else resolve(String(stdout));
    });
  });
}

function parseJson(text, fallback) {
  if (String(text).trim() === "") return fallback;
  return JSON.parse(text);
}

export function keepThread(t) {
  return !t.parentThreadId && t.settled !== true && t.snoozed !== true && t.archived !== true;
}

export function mapThread(t, kinds = []) {
  if (kinds.some((k) => k !== "user_input" && k !== "dynamic_tool_call" && k !== "auth_refresh")) return "approval";
  if (kinds.includes("user_input")) return "question";
  // Same order as T3 Code's sidebar (docs/T3_STATUS.md).
  if (t.status === "running" && t.blockedOnThreadWait === true) return "waiting";
  if (ACTIVE_RUN.has(t.status)) return "working";
  if (t.pendingBackgroundTasks?.length > 0) return "waiting";
  if (t.status === "failed" || t.status === "error") return "failed";
  return "done";
}

/** Turns a failed sqlite3 or t3 call into what to do about it. */
export function explainExecError(err, { file, t3Bin, dbPath }) {
  const code = err?.code;
  if (file === "sqlite3" && code === "ENOENT") {
    return new Error("sqlite3 not found: it comes with macOS; on Linux install the sqlite3 package");
  }
  if (file === "sqlite3" && /unable to open|no such file|no such table/i.test(String(err?.stderr ?? err?.message ?? ""))) {
    return new Error(`T3 Code's database isn't readable at ${dbPath}: open T3 Code once, or set T3CODE_HOME`);
  }
  if (file === t3Bin && (code === "ENOENT" || code === "EACCES")) {
    return new Error(`t3 CLI not found at ${t3Bin}: install T3 Code, or set T3_BIN to its t3 command`);
  }
  if (err?.killed) {
    return new Error(`${file === "sqlite3" ? "sqlite3" : "t3"} took longer than 10 s; is T3 Code busy?`);
  }
  return err instanceof Error ? err : new Error(String(err));
}

export async function fetchT3Threads({
  t3Bin = process.env.T3_BIN || `${os.homedir()}/.t3/bin/t3`,
  t3Home = process.env.T3CODE_HOME || `${os.homedir()}/.t3`,
  exec: rawExec = defaultExec,
} = {}) {
  const dbPath = `${t3Home}/userdata/statev2.sqlite`;
  const exec = (file, args) => rawExec(file, args).catch((err) => {
    throw explainExecError(err, { file, t3Bin, dbPath });
  });
  const projects = parseJson(await exec("sqlite3", ["-readonly", "-json", dbPath, PROJECTS_SQL]), []);
  const pending = parseJson(await exec("sqlite3", ["-readonly", "-json", dbPath, PENDING_SQL]), []);
  const kindsByThread = new Map();
  for (const r of pending) {
    if (!kindsByThread.has(r.thread_id)) kindsByThread.set(r.thread_id, []);
    kindsByThread.get(r.thread_id).push(r.kind);
  }

  const threads = [];
  for (const p of projects) {
    const list = parseJson(await exec(t3Bin, ["thread", "list", "--project", p.project_id, "--json"]), []);
    for (const t of list) {
      if (keepThread(t)) threads.push(t);
    }
  }

  const people = [];
  for (const t of threads) {
    people.push({
      // Hashed: ids share long prefixes ("mcp:launch:..."), and the bar needs a short one.
      id: createHash("sha256").update(String(t.threadId)).digest("hex").slice(0, 8),
      name: t.title,
      state: mapThread(t, kindsByThread.get(t.threadId) ?? []),
      updatedAt: String(t.updatedAt ?? ""),
    });
  }

  people.sort((a, b) => {
    const byState = STATE_ORDER[a.state] - STATE_ORDER[b.state];
    if (byState !== 0) return byState;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  return { people: people.slice(0, 8) };
}
