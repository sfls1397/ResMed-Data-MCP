import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/open.js";
import { runIndexerDaemon } from "../src/indexer/daemon.js";

const tempDirs: string[] = [];

afterEach(() => {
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
