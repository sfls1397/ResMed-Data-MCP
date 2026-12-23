import { beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "../src/db/open.js";
import { openDatabase } from "../src/db/open.js";
import { runQueryRaw, runGetTrend, runListNights } from "../src/mcp/tools.js";

function freshDb(): DatabaseSync {
  const db = openDatabase(":memory:");
  db.exec(`ALTER TABLE nightly_summary ADD COLUMN AHI REAL`);
  db.prepare(`INSERT INTO nightly_summary (date, updated_at, AHI) VALUES (?, ?, ?)`).run(
    "2026-09-20",
    "2026-09-20T00:00:00Z",
    3.4
  );
  db.prepare(`INSERT INTO nightly_summary (date, updated_at, AHI) VALUES (?, ?, ?)`).run(
    "2026-09-21",
    "2026-09-21T00:00:00Z",
    5.3
  );
  return db;
}

describe("runQueryRaw", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = freshDb();
  });

  it("runs a single SELECT and refuses everything that could write", () => {
    expect(JSON.parse(runQueryRaw(db, { sql: "SELECT date FROM nightly_summary ORDER BY date" })).count).toBe(2);
    for (const sql of [
      "DELETE FROM nightly_summary",
      "SELECT 1; DROP TABLE nightly_summary",
      "SELECT 1; SELECT 2",
      "SELECT * FROM nightly_summary WHERE date = (SELECT date FROM nightly_summary) OR 1=1 -- INSERT",
      undefined
    ]) {
      expect(JSON.parse(runQueryRaw(db, { sql })).error, sql).toBeTruthy();
    }
    expect(db.prepare("SELECT COUNT(*) AS n FROM nightly_summary").get()).toMatchObject({ n: 2 });
  });
});

describe("runGetTrend", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = freshDb();
  });

  it("rejects an unknown column instead of interpolating it into SQL", () => {
    const result = JSON.parse(runGetTrend(db, { column: "AHI; DROP TABLE nightly_summary" }));
    expect(result.error).toMatch(/Unknown nightly_summary column/);
  });

  it("computes stats for a real column", () => {
    const result = JSON.parse(runGetTrend(db, { column: "AHI" }));
    expect(result.stats.count).toBe(2);
    expect(result.stats.max).toBe(5.3);
  });
});

describe("runListNights", () => {
  it("orders newest first and respects limit", () => {
    const db = freshDb();
    const result = JSON.parse(runListNights(db, { limit: 1 }));
    expect(result.count).toBe(1);
    expect(result.nights[0].date).toBe("2026-09-21");
  });
});
