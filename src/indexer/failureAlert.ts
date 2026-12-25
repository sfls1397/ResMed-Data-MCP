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
       WHERE status = 'error' AND error_message LIKE '%FlashAir%'
         AND id > COALESCE((
           SELECT MAX(id) FROM sync_runs
           WHERE status = 'ok' OR (status = 'error' AND error_message NOT LIKE '%FlashAir%')
         ), 0)
       ORDER BY id LIMIT 1`
    )
    .get() as { started_at: string } | undefined;
  return row?.started_at ?? null;
}

export function createFailureAlert(
  db: DatabaseSync,
  command: string[] | undefined,
  log: (msg: string) => void
): () => Promise<void> {
  let alertedSince: string | null = null;

  return async (): Promise<void> => {
    if (!command) {
      return;
    }
    const since = flashAirFailingSince(db);
    if (since === null || since === alertedSince || Date.now() - Date.parse(since) < SYNC_FAILURE_ALERT_AFTER_MS) {
      return;
    }
    const [file, ...args] = command.map((part) => part.replaceAll("{since}", since));
    alertedSince = since;
    try {
      await run(file, args, { timeout: COMMAND_TIMEOUT_MS });
      log(`FlashAir has failed since ${since}; ran syncFailureCommand`);
    } catch (err) {
      alertedSince = null;
      log(`syncFailureCommand failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
}
