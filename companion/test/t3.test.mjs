import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fetchT3Threads, keepThread, mapThread } from "../lib/t3.mjs";

const base = {
  parentThreadId: null,
  settled: false,
  snoozed: false,
  archived: false,
  updatedAt: "2026-12-07T13:00:00.000Z",
};

const PROJECTS_SQL =
  "select project_id from projection_projects where deleted_at is null and archived_at is null";
const PENDING_SQL =
  "select thread_id, kind from orchestration_v2_projection_runtime_requests where status = 'pending'";

describe("keepThread", () => {
  it("keeps an open top-level thread", () => {
    assert.equal(keepThread({ ...base, status: "running" }), true);
  });
  it("drops settled, snoozed, archived and subagent threads", () => {
    assert.equal(keepThread({ ...base, settled: true }), false);
    assert.equal(keepThread({ ...base, snoozed: true }), false);
    assert.equal(keepThread({ ...base, archived: true }), false);
    assert.equal(keepThread({ ...base, parentThreadId: "abc" }), false);
  });
});

describe("mapThread", () => {
  it("maps a pending approval to approval, before a question", () => {
    assert.equal(mapThread({ status: "running" }, ["command_approval"]), "approval");
    assert.equal(mapThread({ status: "running" }, ["user_input", "file_change_approval"]), "approval");
  });
  it("maps a pending user_input to question", () => {
    assert.equal(mapThread({ status: "running" }, ["user_input"]), "question");
  });
  it("ignores dynamic_tool_call and auth_refresh", () => {
    assert.equal(mapThread({ status: "running" }, ["dynamic_tool_call", "auth_refresh"]), "working");
  });
  it("maps running without pending requests to working", () => {
    assert.equal(mapThread({ status: "running" }, []), "working");
    assert.equal(mapThread({ status: "running" }), "working");
  });
  it("maps a finished turn with background work to waiting, like T3's sidebar", () => {
    const pendingBackgroundTasks = [{ taskId: "bg1" }];
    assert.equal(mapThread({ status: "completed", pendingBackgroundTasks }, []), "waiting");
    assert.equal(mapThread({ status: "interrupted", pendingBackgroundTasks }, []), "waiting");
  });
  it("maps a run blocked on another thread to waiting", () => {
    assert.equal(mapThread({ status: "running", blockedOnThreadWait: true }, []), "waiting");
  });
  it("maps every active run status to working", () => {
    for (const status of ["preparing", "queued", "starting", "running", "waiting"]) {
      assert.equal(mapThread({ status }, []), "working", status);
    }
  });
  it("maps failed and error to failed", () => {
    assert.equal(mapThread({ status: "failed" }, []), "failed");
    assert.equal(mapThread({ status: "error" }, []), "failed");
  });
  it("maps anything else to done", () => {
    assert.equal(mapThread({ status: "completed" }, []), "done");
    assert.equal(mapThread({ status: "idle" }, []), "done");
    assert.equal(mapThread({ status: "interrupted" }, []), "done");
  });
});

describe("fetchT3Threads", () => {
  it("reads projects and pending requests, lists threads, sorts by T3's priority, never calls show", async () => {
    const calls = [];
    const threadsByProject = {
      p1: [
        { ...base, threadId: "aaaaaaaa-1", title: "Old done", status: "completed", updatedAt: "2026-12-07T10:00:00.000Z" },
        { ...base, threadId: "bbbbbbbb-1", title: "Working one", status: "running", updatedAt: "2026-12-07T12:00:00.000Z" },
        { ...base, threadId: "cccccccc-1", title: "Settled", status: "completed", settled: true },
        { ...base, threadId: "gggggggg-1", title: "Has a question", status: "running", updatedAt: "2026-12-07T07:00:00.000Z" },
      ],
      p2: [
        { ...base, threadId: "dddddddd-1", title: "Asks approval", status: "running", updatedAt: "2026-12-07T09:00:00.000Z" },
        { ...base, threadId: "eeeeeeee-1", title: "Broke", status: "failed", updatedAt: "2026-12-07T08:00:00.000Z" },
        { ...base, threadId: "ffffffff-1", title: "New done", status: "completed", updatedAt: "2026-12-07T11:00:00.000Z" },
      ],
    };
    const exec = async (file, args) => {
      calls.push([file, ...args]);
      if (file === "sqlite3" && args[3] === PROJECTS_SQL) {
        return JSON.stringify([{ project_id: "p1" }, { project_id: "p2" }]);
      }
      if (file === "sqlite3" && args[3] === PENDING_SQL) {
        return JSON.stringify([
          { thread_id: "dddddddd-1", kind: "command_approval" },
          { thread_id: "gggggggg-1", kind: "user_input" },
        ]);
      }
      if (args[0] === "thread" && args[1] === "list") {
        return JSON.stringify(threadsByProject[args[3]]);
      }
      throw new Error(`unexpected call ${file} ${args.join(" ")}`);
    };

    const { people } = await fetchT3Threads({ t3Bin: "/x/t3", t3Home: "/h", exec });

    assert.deepEqual(
      people.map((p) => [p.name, p.state]),
      [
        ["Asks approval", "approval"],
        ["Has a question", "question"],
        ["Broke", "failed"],
        ["Working one", "working"],
        ["New done", "done"],
        ["Old done", "done"],
      ],
    );

    assert.deepEqual(calls[0], ["sqlite3", "-readonly", "-json", "/h/userdata/statev2.sqlite", PROJECTS_SQL]);
    assert.deepEqual(calls[1], ["sqlite3", "-readonly", "-json", "/h/userdata/statev2.sqlite", PENDING_SQL]);
    assert.deepEqual(calls[2], ["/x/t3", "thread", "list", "--project", "p1", "--json"]);
    assert.equal(calls.filter((c) => c[2] === "show").length, 0);
  });

  it("returns an empty list when sqlite prints nothing", async () => {
    const exec = async () => "";
    const { people } = await fetchT3Threads({ t3Bin: "t3", t3Home: "/h", exec });
    assert.deepEqual(people, []);
  });

  it("gives threads that share an id prefix or suffix different ids", async () => {
    const ids = ["mcp:launch:aaaa-tail1234", "mcp:launch:bbbb-tail1234"];
    let listed = ids.map((threadId, i) => ({ ...base, threadId, title: `T${i}`, status: "completed" }));
    const exec = async (file, args) => {
      if (file === "sqlite3" && args[3] === PROJECTS_SQL) return JSON.stringify([{ project_id: "p" }]);
      if (file === "sqlite3") return "";
      return JSON.stringify(listed);
    };
    const read = async () =>
      Object.fromEntries((await fetchT3Threads({ t3Bin: "t3", t3Home: "/h", exec })).people.map((p) => [p.name, p.id]));
    const first = await read();
    assert.equal(new Set(Object.values(first)).size, 2);
    for (const id of Object.values(first)) assert.match(id, /^[0-9a-f]{8}$/);
    // The bar keys "since" times and the watched thread on these, so an id must follow its thread, not its row.
    listed = listed.reverse();
    assert.deepEqual(await read(), first);
  });

  it("keeps only the first 8 threads", async () => {
    const list = Array.from({ length: 10 }, (_, i) => ({
      ...base,
      threadId: `t${i}xxxxxxx`,
      title: `T${i}`,
      status: "completed",
      updatedAt: `2026-12-07T1${i}:00:00.000Z`,
    }));
    const exec = async (file, args) => {
      if (file === "sqlite3" && args[3] === PROJECTS_SQL) return JSON.stringify([{ project_id: "p" }]);
      if (file === "sqlite3") return "";
      return JSON.stringify(list);
    };
    const { people } = await fetchT3Threads({ t3Bin: "t3", t3Home: "/h", exec });
    assert.equal(people.length, 8);
  });
});
