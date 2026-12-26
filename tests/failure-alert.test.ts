import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, type DatabaseSync } from "../src/db/open.js";
import { buildSummary } from "./summary.js";
import { runIndexerDaemon } from "../src/indexer/daemon.js";
import { createFailureAlert } from "../src/indexer/failureAlert.js";

const tempDirs: string[] = [];
const cards: http.Server[] = [];
const databases: DatabaseSync[] = [];

afterEach(() => {
  for (const card of cards.splice(0)) {
    card.close();
  }
  for (const db of databases.splice(0)) {
    db.close();
  }
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const HOUR = 3600 * 1000;
const ago = (hours: number): string => new Date(Date.now() - hours * HOUR).toISOString();
const DOWN = "/STR.edf: FlashAir request failed for /STR.edf: fetch failed";

async function cycle(history: [number, string, string | null][]): Promise<{ sent: string[]; since: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "resmed-alert-test-"));
  tempDirs.push(dir);
  const out = path.join(dir, "sent.txt");
  const db = openDatabase(":memory:");
  const insert = db.prepare("INSERT INTO sync_runs (started_at, status, error_message) VALUES (?, ?, ?)");
  const starts = history.map(([hours]) => ago(hours));
  history.forEach(([, status, message], i) => insert.run(starts[i], status, message));
  await runIndexerDaemon({
    db,
    lockFile: path.join(dir, "indexer.lock"),
    once: true,
    log: () => {},
    config: {
      pollIntervalMs: 60_000,
      pollIntervalHuman: "1m",
      flashAirBaseUrl: "http://127.0.0.1:1",
      dbPath: ":memory:",
      serverHost: "127.0.0.1",
      serverPort: 0,
      syncFailureCommand: [process.execPath, "-e", "require('fs').appendFileSync(process.argv[1], process.argv[2] + '\\n')", out, "since={since}"]
    }
  });
  db.close();
  return { sent: fs.existsSync(out) ? fs.readFileSync(out, "utf8").trim().split("\n") : [], since: starts.find((_, i) => history[i][1] !== "ok") ?? "" };
}

async function outage(failRecoveryOnce = false): Promise<{ sent: () => string[]; restart: (card: "up" | "down") => Promise<void>; since: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "resmed-alert-test-"));
  tempDirs.push(dir);
  const out = path.join(dir, "sent.txt");
  const failed = path.join(dir, "failed-once");
  let up = false;
  const card = http.createServer((request, response) => {
    const url = request.url ?? "";
    if (up && url === "/STR.edf") response.end(buildSummary(["AHI"], [1]));
    else if (up && url.startsWith("/command.cgi")) response.end("WLANSD_FILELIST\r\n");
    else response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => card.listen(0, "127.0.0.1", resolve));
  cards.push(card);
  const db = openDatabase(path.join(dir, "data.sqlite"));
  databases.push(db);
  const since = ago(25);
  db.prepare("INSERT INTO sync_runs (started_at, status, error_message) VALUES (?, 'error', ?)").run(since, DOWN);
  const append = "require('fs').appendFileSync(process.argv[1], process.argv[2] + '\\n')";
  const failFirst = "const fs=require('fs');if(!fs.existsSync(process.argv[3])){fs.writeFileSync(process.argv[3],'');process.exit(1)}";
  const config = {
    pollIntervalMs: 60_000,
    pollIntervalHuman: "1m",
    flashAirBaseUrl: `http://127.0.0.1:${(card.address() as AddressInfo).port}`,
    dbPath: path.join(dir, "data.sqlite"),
    serverHost: "127.0.0.1",
    serverPort: 0,
    syncFailureCommand: [process.execPath, "-e", append, out, "down {since}"],
    syncRecoveryCommand: [process.execPath, "-e", failRecoveryOnce ? `${failFirst};${append}` : append, out, "back {since}", failed]
  };
  const restart = (state: "up" | "down"): Promise<void> => {
    up = state === "up";
    return runIndexerDaemon({ db, lockFile: path.join(dir, "indexer.lock"), once: true, log: () => {}, config });
  };
  await restart("down");
  return { sent: () => fs.readFileSync(out, "utf8").trim().split("\n"), restart, since };
}

describe("FlashAir recovery command", () => {
  it("runs once when the card can be read again, even after an indexer restart", async () => {
    const { sent, restart, since } = await outage();
    expect(sent()).toEqual([`down ${since}`]);
    await restart("up");
    await restart("up");
    expect(sent()).toEqual([`down ${since}`, `back ${since}`]);
  }, 60_000);

  it("tries again after the recovery command fails", async () => {
    const { sent, restart, since } = await outage(true);
    await restart("up");
    expect(sent()).toEqual([`down ${since}`]);
    await restart("up");
    expect(sent()).toEqual([`down ${since}`, `back ${since}`]);
  }, 60_000);

  it("does not start a second recovery command while one is still running", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "resmed-alert-test-"));
    tempDirs.push(dir);
    const out = path.join(dir, "sent.txt");
    const db = openDatabase(":memory:");
    databases.push(db);
    const insert = db.prepare("INSERT INTO sync_runs (started_at, status, error_message) VALUES (?, ?, ?)");
    const say = (word: string): string[] => [process.execPath, "-e", "require('fs').appendFileSync(process.argv[1], process.argv[2])", out, word];
    const report = createFailureAlert(db, say("down "), say("back "), () => {});
    insert.run(ago(25), "error", DOWN);
    await report();
    insert.run(ago(0), "ok", null);
    await Promise.all([report(), report()]);
    expect(fs.readFileSync(out, "utf8")).toBe("down back ");
  }, 60_000);
});

describe("FlashAir failure alert", () => {
  it("runs the command once the card has failed for 24 hours, naming when it began", async () => {
    const { sent, since } = await cycle([[25, "error", DOWN], [1, "error", DOWN]]);
    expect(sent).toEqual([`since=${since}`]);
  }, 60_000);

  it("counts another device answering at the card's address", async () => {
    const { sent } = await cycle([[25, "error", "/STR.edf: Failed to parse EDF header"]]);
    expect(sent).toHaveLength(1);
  }, 60_000);

  it("stays quiet when the card answers and one other file keeps failing", async () => {
    const { sent } = await cycle([[25, "error", "/DATALOG/20261201/x.edf: FlashAir request failed"]]);
    expect(sent).toEqual([]);
  }, 60_000);

  it("stays quiet before 24 hours, counting only from the last good sync", async () => {
    const { sent } = await cycle([[30, "error", DOWN], [23, "ok", null], [22, "error", DOWN]]);
    expect(sent).toEqual([]);
  }, 60_000);
});
