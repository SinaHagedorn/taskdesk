// Tests never touch the system Keychain (#1883). A test that saves or reads keys through the service (vaults,
// messenger bot tokens, voice keys) imports this first, before any of the service's modules load:
//
//   import './testkeychain.ts';
//
// - It pins the file key store (TASKDESK_KIT_SECRETS=file): the vaults' keys (tokenstore.ts) and the kit's old keys
//   (kit/lib/secrets.mjs) stay in the test's TASKDESK_SECRETS_DIR and HOME, on a Mac too. Without it a test on a Mac
//   wrote them into the login Keychain, or, with a temporary HOME, made macOS ask to create a new keychain.
// - It refuses every run of macOS's `security` tool (a command that fails runs instead) and fails the test file at
//   exit when one was tried, naming the tool's first argument (never a value).
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

process.env.TASKDESK_KIT_SECRETS = 'file';

/** The `security` runs this process tried, each refused: the tool's first argument, or "a shell command". */
export const keychainRuns: string[] = [];

const isSecurity = (file: unknown) => typeof file === 'string' && /(^|\/)security$/.test(file);
const inShell = (cmd: unknown) => typeof cmd === 'string' && /(^|[\s;&|('"/])security(\s|$)/.test(cmd);
const SHELLS = new Set(['sh', 'bash', 'zsh', '/bin/sh', '/bin/bash', '/bin/zsh']);
const FAIL = [process.execPath, ['-e', 'process.exit(1)']] as const;

type Run = (this: unknown, ...a: unknown[]) => unknown;
const mod = cp as unknown as Record<string, Run>;
for (const name of ['execFileSync', 'execFile', 'spawnSync', 'spawn']) {
  const orig = mod[name];
  mod[name] = function (file, ...rest) {
    const args = Array.isArray(rest[0]) ? (rest[0] as unknown[]) : [];
    const shell = typeof file === 'string' && SHELLS.has(file) && args.some(inShell);
    if (!isSecurity(file) && !shell) return orig.call(this, file, ...rest);
    keychainRuns.push(shell ? 'a shell command' : String(args[0] ?? ''));
    return orig.call(this, FAIL[0], [...FAIL[1]], ...(Array.isArray(rest[0]) ? rest.slice(1) : rest));
  };
}
for (const name of ['execSync', 'exec']) {
  const orig = mod[name];
  mod[name] = function (cmd, ...rest) {
    if (!inShell(cmd)) return orig.call(this, cmd, ...rest);
    keychainRuns.push('a shell command');
    return orig.call(this, `"${FAIL[0]}" -e "process.exit(1)"`, ...rest);
  };
}
// ESM imports (`import { execFileSync } from 'node:child_process'`) see the wrapped functions too.
syncBuiltinESMExports();

process.on('exit', () => {
  if (!keychainRuns.length) return;
  console.error(`This test ran macOS's security tool (refused): ${keychainRuns.join(', ')}. Keys in tests stay in their own files (server/testkeychain.ts).`);
  process.exitCode = 1;
});
