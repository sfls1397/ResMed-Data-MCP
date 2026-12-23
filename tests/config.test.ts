import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveConfig } from "../src/config.js";

let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), "resmed-config-")); });
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

describe("resolveConfig", () => {
  it("reads the poll interval in any unit, keeps it between 30 seconds and an hour, and falls back to 5 minutes", () => {
    const cases: [string, number, string][] = [
      ["45000", 45_000, "45s"], ["30s", 30_000, "30s"], ["10m", 600_000, "10m"], ["1h", 3_600_000, "1h"],
      ["1s", 30_000, "30s"], ["2h", 3_600_000, "1h"], ["banana", 300_000, "5m"], ["", 300_000, "5m"]
    ];
    for (const [value, pollIntervalMs, pollIntervalHuman] of cases) {
      expect(resolveConfig({ env: { RESMED_DATA_HOME: home, RESMED_DATA_POLL_INTERVAL: value }, warn: () => {} }))
        .toMatchObject({ pollIntervalMs, pollIntervalHuman });
    }
  });

  it("keeps the saved card address across upgrades, with the environment as the override", () => {
    fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ flashAirBaseUrl: "http://192.0.2.25/", pollIntervalMs: 90_000 }));
    const env = { RESMED_DATA_HOME: home };
    expect(resolveConfig({ env })).toMatchObject({ flashAirBaseUrl: "http://192.0.2.25", pollIntervalMs: 90_000 });
    expect(resolveConfig({ env: { ...env, RESMED_DATA_FLASHAIR_URL: "http://192.0.2.30/" } }).flashAirBaseUrl).toBe("http://192.0.2.30");
  });
});
