import { describe, expect, it } from "vitest";
import { decodeFatDateTime, FlashAirClient } from "../src/flashair/client.js";

describe("decodeFatDateTime", () => {
  it("decodes a real listing's date and reads an unknown or impossible date as none", () => {
    expect(decodeFatDateTime(23862, 26720)).toBe("2026-09-22T13:03:00");
    expect(decodeFatDateTime(0, 0)).toBeNull();
    expect(decodeFatDateTime(0b0000000_0000_00001, 0)).toBeNull();
  });

  it("keeps a slow download alive while bytes are still arriving", async () => {
    const client = new FlashAirClient({
      baseUrl: "http://flashair.test",
      timeoutMs: 40,
      maxAttempts: 1,
      fetchFn: async () => {
        let count = 0;
        const stream = new ReadableStream<Uint8Array>({
          async pull(controller) {
            if (count >= 3) {
              controller.close();
              return;
            }
            await new Promise((resolve) => setTimeout(resolve, 25));
            count += 1;
            controller.enqueue(new Uint8Array([count]));
          }
        });
        return { ok: true, body: stream } as Response;
      }
    });

    await expect(client.getFile("/DATALOG/night_BRP.edf")).resolves.toEqual(Buffer.from([1, 2, 3]));
  });

  it("retries a stalled download before giving up", async () => {
    let calls = 0;
    const client = new FlashAirClient({
      baseUrl: "http://flashair.test",
      timeoutMs: 5,
      maxAttempts: 2,
      retryDelayMs: 0,
      fetchFn: async (_url, init) => {
        calls += 1;
        if (calls === 1) {
          return {
            ok: true,
            arrayBuffer: () => new Promise((_, reject) => {
              init?.signal?.addEventListener("abort", () => reject(new Error("This operation was aborted")));
            })
          } as Response;
        }
        return {
          ok: true,
          arrayBuffer: async () => Uint8Array.from([9]).buffer
        } as Response;
      }
    });

    await expect(client.getFile("/STR.edf")).resolves.toEqual(Buffer.from([9]));
    expect(calls).toBe(2);
  });
});
