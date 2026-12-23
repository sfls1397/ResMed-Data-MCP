import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { loadOrCreateHttpAuthToken } from '../src/mcp/httpAuth.js';

const keychain = vi.hoisted(() => ({ saved: true }));

vi.mock('node:child_process', async (original) => {
  const actual: Record<string, unknown> = await original();
  const execFileSync = (_file: string, args: string[]) => {
    if (args[0] === 'find-generic-password' && !keychain.saved) throw Object.assign(new Error('not found'), { status: 44 });
    return Buffer.from('FAKE_KEYCHAIN_TOKEN\n');
  };
  return { ...actual, execFileSync };
});

function load(env: NodeJS.ProcessEnv, read: () => Buffer) {
  const commands: string[] = [];
  let timeout: unknown;
  const exec = ((_file: string, args: string[], options: { timeout?: number }) => {
    commands.push(args[0]);
    if (args[0] !== 'find-generic-password') return Buffer.from('');
    timeout = options.timeout;
    return read();
  }) as never;
  const result = () => loadOrCreateHttpAuthToken({ env, execFileSync: exec, randomBytes: (() => Buffer.alloc(32, 7)) as never, log: () => {} });
  return { result, commands, timeout: () => timeout };
}

it('takes the server token from the variable without a Keychain read, else from the Keychain, else creates and stores one', () => {
  const saved = () => Buffer.from('FAKE_KEYCHAIN_TOKEN\n');
  const missing = () => { throw Object.assign(new Error('not found'), { status: 44 }); };
  const cases: [NodeJS.ProcessEnv, () => Buffer, string, boolean, string[]][] = [
    [{ RESMED_DATA_MCP_TOKEN: 'FAKE_ENV_TOKEN' }, saved, 'FAKE_ENV_TOKEN', false, []],
    [{}, saved, 'FAKE_KEYCHAIN_TOKEN', false, ['find-generic-password']],
    [{ RESMED_DATA_MCP_TOKEN: '   ' }, saved, 'FAKE_KEYCHAIN_TOKEN', false, ['find-generic-password']],
    [{}, missing, '07'.repeat(32), true, ['find-generic-password', '-i']]
  ];
  for (const [env, read, token, generated, commands] of cases) {
    const run = load(env, read);
    expect(run.result()).toEqual({ token, generated });
    expect(run.commands).toEqual(commands);
  }
});

it('a locked or failing Keychain is an error in bounded time, never a new token over the saved one', () => {
  for (const status of [36, 51, 1, undefined]) {
    const run = load({}, () => { throw Object.assign(new Error('security failed FAKE_KEYCHAIN_TOKEN'), { status }); });
    let message = '';
    try { run.result(); } catch (error) { message = String(error); }
    expect(message).toMatch(/Keychain read failed/);
    expect(message).not.toContain('FAKE');
    expect(run.commands).toEqual(['find-generic-password']);
    expect(run.timeout()).toBeGreaterThan(0);
  }
});

it('http-token prints the Keychain token, never the variable the running server may be using', async () => {
  const argv = process.argv;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'resmed-token-'));
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubEnv('RESMED_DATA_MCP_TOKEN', 'FAKE_ENV_TOKEN');
  vi.stubEnv('RESMED_DATA_HOME', home);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.argv = ['node', 'cli', 'http-token'];
  try {
    await import('../src/cli.js');
    keychain.saved = false;
    vi.resetModules();
    await import('../src/cli.js');
    expect(output.mock.calls).toEqual([['FAKE_KEYCHAIN_TOKEN'], [expect.stringMatching(/^[0-9a-f]{64}$/)]]);
  } finally {
    process.argv = argv;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
