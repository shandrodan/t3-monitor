import assert from "node:assert/strict";
import http from "node:http";
import { afterEach, describe, it } from "node:test";
import { FEED_PATH, pushFeed } from "../lib/bar.mjs";

describe("bar client pushFeed", () => {
  const servers = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      await new Promise((resolve) => s.close(resolve));
    }
  });

  async function startFakeBar(handler) {
    const server = http.createServer(handler);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    servers.push(server);
    return `127.0.0.1:${server.address().port}`;
  }

  it("POSTs octet-stream feed JSON to storage/write without key over USB", async () => {
    let seen = null;
    const host = await startFakeBar((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        seen = {
          method: req.method,
          url: req.url,
          contentType: req.headers["content-type"],
          apiToken: req.headers["x-api-token"],
          body: Buffer.concat(chunks).toString("utf8"),
        };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      });
    });

    const feed = { v: 1, updated: 1000, people: [] };
    await pushFeed(host, feed);

    assert.equal(seen.method, "POST");
    assert.equal(seen.url, `/api/storage/write?path=${FEED_PATH}`);
    assert.equal(seen.contentType, "application/octet-stream");
    assert.equal(seen.apiToken, undefined);
    assert.deepEqual(JSON.parse(seen.body), feed);
  });

  it("includes X-API-Token when key is set and never leaks key in errors", async () => {
    const secretKey = "super-secret-bar-key-999";
    let statusToSend = 200;
    let seenToken = null;

    const host = await startFakeBar((req, res) => {
      seenToken = req.headers["x-api-token"];
      res.writeHead(statusToSend, { "Content-Type": "text/plain" });
      res.end(`denied for ${secretKey}`);
    });

    await pushFeed(host, { v: 1, updated: 1, people: [] }, { key: secretKey });
    assert.equal(seenToken, secretKey);

    statusToSend = 403;
    await assert.rejects(
      () => pushFeed(host, { v: 1, updated: 1, people: [] }, { key: secretKey }),
      (err) => {
        assert.equal(
          err.message,
          "BUSY Bar refused the write (403): set T3_MONITOR_BAR_KEY for Wi-Fi",
        );
        assert.equal(err.message.includes(secretKey), false);
        return true;
      },
    );

    statusToSend = 404;
    await assert.rejects(
      () => pushFeed(host, { v: 1, updated: 1, people: [] }, { key: secretKey }),
      (err) => {
        assert.equal(
          err.message,
          "Firmware too old: T3 Monitor needs BUSY Bar firmware 1.4.1 or newer (404 on /api/storage)",
        );
        assert.equal(err.message.includes(secretKey), false);
        return true;
      },
    );

    statusToSend = 500;
    await assert.rejects(
      () => pushFeed(host, { v: 1, updated: 1, people: [] }, { key: secretKey }),
      (err) => {
        assert.match(err.message, /BUSY Bar write failed \(HTTP 500\)/);
        assert.equal(err.message.includes(secretKey), false);
        return true;
      },
    );
  });

  it("formats unreachable errors cleanly without leaking key", async () => {
    const server = http.createServer();
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    await new Promise((resolve) => server.close(resolve));

    const secretKey = "my-wifi-secret-key";
    await assert.rejects(
      () => pushFeed(`127.0.0.1:${port}`, { v: 1, updated: 1, people: [] }, { key: secretKey }),
      (err) => {
        assert.equal(
          err.message,
          `BUSY Bar not reachable at 127.0.0.1:${port}: is it on USB?`,
        );
        assert.equal(err.message.includes(secretKey), false);
        return true;
      },
    );
  });
});
