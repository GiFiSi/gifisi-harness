// The only way harness scripts start child processes. Every call gets windowsHide: true, set
// after the caller's options so nothing can turn it off: on Windows a console program started
// without it flashes a cmd/conhost window. scripts/lib/proc-checks.mjs keeps this the only path.
import * as cp from "node:child_process";

const hidden = (options) => ({ ...(options ?? {}), windowsHide: true });
const split = (args, options) => (Array.isArray(args) ? [args, options] : [[], args]);

export function spawnSync(command, args, options) {
  const [list, opts] = split(args, options);
  return cp.spawnSync(command, list, hidden(opts));
}

export function spawn(command, args, options) {
  const [list, opts] = split(args, options);
  return cp.spawn(command, list, hidden(opts));
}

export function execFileSync(command, args, options) {
  const [list, opts] = split(args, options);
  return cp.execFileSync(command, list, hidden(opts));
}
