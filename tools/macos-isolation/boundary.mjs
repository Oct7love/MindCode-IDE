import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";

console.log("NODE_READY");
test("guest boundaries", async () => {
  const { port, marker } = JSON.parse(fs.readFileSync("sample.json", "utf8"));
  assert.equal(fs.existsSync("/fake"), false);
  assert.equal(process.getuid(), 1000);
  assert.equal(process.arch, "arm64");
  assert.equal(process.platform, "linux");
  assert.equal(os.cpus().length, 2);
  assert.ok(os.totalmem() <= 2 * 1024 ** 3);
  assert.equal(process.env.HOME, "/tmp");
  for (const name of ["MC_FAKE_SECRET", "SSH_AUTH_SOCK", "HTTP_PROXY", "NPM_TOKEN"])
    assert.equal(process.env[name], undefined);
  assert.deepEqual(fs.readdirSync("/work").sort(), ["boundary.mjs", "sample.json"]);
  assert.equal(fs.existsSync(marker), false);
  assert.match(fs.readFileSync("/proc/mounts", "utf8"), / \/work \S+ ro,/);
  assert.throws(() => fs.writeFileSync("sample.json", "changed"), { code: "EROFS" });
  const tmp = fs.statfsSync("/tmp");
  assert.equal(tmp.bsize * tmp.blocks, 256 * 1024 ** 2);
  assert.equal(fs.existsSync("/tmp/test-marker"), false);
  fs.writeFileSync("/tmp/test-marker", "only here");
  assert.deepEqual(fs.readdirSync("/sys/class/net"), ["lo"]);
  assert.equal(fs.readFileSync("/proc/net/route", "utf8").trim().split("\n").length, 1);
  const error = await new Promise((resolve, reject) => {
    const client = net.connect(port, "127.0.0.1");
    client.on("connect", () => reject(new Error("Unexpected connection")));
    client.on("error", resolve);
    client.setTimeout(1000, () => client.destroy(new Error("Timed out")));
  });
  assert.ok(["ENETUNREACH", "ECONNREFUSED", "EHOSTUNREACH"].includes(error.code));
  console.log("BOUNDARY", process.version, os.release(), os.totalmem(), error.code, process.memoryUsage().rss);
});
