// Tell an installed harness that its source has moved on. The global install records where it
// came from in <harness home>/source.json. At most once a day, a real prompt asks GitHub whether
// the source repository's main is ahead of the installed commit; when it is, the gate asks the
// agent to offer the update to the user once that day. Short timeout, and any failure is silent.
import { execFileSync } from "./proc.mjs";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { toPosix } from "./paths.mjs";

export const SOURCE_FILE = "source.json";
const DAY_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 2500;

const git = (cwd, args) => {
  try {
    return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};

// "owner/name" for a GitHub remote URL, or null.
export function githubRepo(url) {
  const match = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(String(url ?? ""));
  return match ? `${match[1]}/${match[2]}` : null;
}

// What the installer records. Same checkout and commit, same text: a rerun writes nothing.
// source: the checkout to record as the origin when the files were installed from a temp copy of it.
export function sourceRecord(sourceRoot, { hooks = false, source = null } = {}) {
  const record = {
    source: toPosix(path.resolve(source ?? sourceRoot)),
    commit: git(sourceRoot, ["rev-parse", "HEAD"]),
    repo: githubRepo(git(sourceRoot, ["remote", "get-url", "origin"])),
    hooks,
  };
  return `${JSON.stringify(record, null, 2)}\n`;
}

function readJson(file) {
  try {
    const value = JSON.parse(readFileSync(file, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, file);
}

// Asks GitHub how main compares with the installed commit. Returns main's sha when main is
// strictly ahead (the install is behind, with nothing of its own), else null.
export async function latestAhead(repo, commit, fetchImpl = fetch) {
  const url = `https://api.github.com/repos/${repo}/compare/${commit}...main`;
  const response = await fetchImpl(url, {
    headers: { accept: "application/vnd.github+json", "user-agent": "gifisi-harness-update-check" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return null;
  const body = await response.json();
  const latest = body?.commits?.at?.(-1)?.sha;
  return body?.status === "ahead" && typeof latest === "string" ? latest : null;
}

// One line for the gate, or null. state: <stateDir>/update.json { checkedAt, latest, offeredAt }.
export async function updateLine({ root, stateDir, now = Date.now(), fetchImpl = fetch }) {
  if (process.env.GIFISI_UPDATE_CHECK === "0") return null;
  const source = readJson(path.join(root, SOURCE_FILE));
  if (!source?.repo || !source?.commit || !source?.source) return null;
  const stateFile = path.join(stateDir, "update.json");
  const state = readJson(stateFile) ?? {};
  if (typeof state.offeredAt === "number" && now - state.offeredAt < DAY_MS) return null;
  let latest = state.installed === source.commit ? state.latest ?? null : null;
  if (!(typeof state.checkedAt === "number" && now - state.checkedAt < DAY_MS && state.installed === source.commit)) {
    try {
      latest = await latestAhead(source.repo, source.commit, fetchImpl);
    } catch {
      latest = null;
    }
    Object.assign(state, { checkedAt: now, installed: source.commit, latest });
  }
  if (!latest) {
    writeJson(stateFile, state);
    return null;
  }
  writeJson(stateFile, { ...state, offeredAt: now });
  const install = `bash "${source.source}/install.sh" --global${source.hooks ? " --hooks" : ""}`;
  return `A gifisi-harness update is available (installed ${source.commit.slice(0, 7)}, latest ${latest.slice(0, 7)}). After the header, ask the user once, in plain words, whether to update the harness now. On yes, run \`git -C "${source.source}" pull --ff-only\` and then \`${install}\`, and report the result in one line. On no, carry on; the offer comes back tomorrow.`;
}
