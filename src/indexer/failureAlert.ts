import { execFile } from "node:child_process";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

export const SYNC_FAILURE_ALERT_AFTER_MS = 24 * 60 * 60 * 1000;
const COMMAND_TIMEOUT_MS = 60 * 1000;

const run = promisify(execFile);

export function flashAirFailingSince(db: DatabaseSync): string | null {
  const row = db
    .prepare(
      `SELECT started_at FROM sync_runs
       WHERE status = 'error' AND error_message LIKE '/STR.edf:%'
         AND id > COALESCE((
           SELECT MAX(id) FROM sync_runs
           WHERE status = 'ok' OR (status = 'error' AND error_message NOT LIKE '/STR.edf:%')
         ), 0)
       ORDER BY id LIMIT 1`
    )
    .get() as { started_at: string } | undefined;
  return row?.started_at ?? null;
}

export function createFailureAlert(
  db: DatabaseSync,
  failureCommand: string[] | undefined,
  recoveryCommand: string[] | undefined,
  log: (msg: string) => void
): () => Promise<void> {
  let alertedSince: string | null = null;
  let recovering = false;

  const runForOutage = async (key: string, command: string[], since: string): Promise<boolean> => {
    const [file, ...args] = command.map((part) => part.replaceAll("{since}", since));
    try {
      await run(file, args, { timeout: COMMAND_TIMEOUT_MS });
      log(`Ran ${key} for the FlashAir outage that began ${since}`);
      return true;
    } catch (err) {
      log(`${key} failed: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  };

  const alertIfDown = async (): Promise<void> => {
    if (!failureCommand) {
      return;
    }
    const since = flashAirFailingSince(db);
    if (since === null || since === alertedSince || Date.now() - Date.parse(since) < SYNC_FAILURE_ALERT_AFTER_MS) {
      return;
    }
    alertedSince = since;
    if (!(await runForOutage("syncFailureCommand", failureCommand, since))) {
      alertedSince = null;
    } else if (recoveryCommand) {
      db.prepare("DELETE FROM alerted_outage").run();
      db.prepare("INSERT INTO alerted_outage (since) VALUES (?)").run(since);
    }
  };

  const recoverIfBack = async (): Promise<void> => {
    if (!recoveryCommand || recovering || flashAirFailingSince(db) !== null) {
      return;
    }
    const outage = db.prepare("SELECT since FROM alerted_outage").get() as { since: string } | undefined;
    if (!outage) {
      return;
    }
    recovering = true;
    if (await runForOutage("syncRecoveryCommand", recoveryCommand, outage.since)) {
      db.prepare("DELETE FROM alerted_outage").run();
    }
    recovering = false;
  };

  return async (): Promise<void> => {
    await alertIfDown();
    await recoverIfBack();
  };
}
