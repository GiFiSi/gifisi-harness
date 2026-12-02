// Two branches that each append a row to the append-only decision log must merge without a conflict:
// every PR adds rows at the end of .gifisi/decisions.tsv, and hand-merging it cost a conflict per merge.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const HEADER = "ts\tphase\tdecision\twhy\tevidence\tresult";

test("two branches that append decision rows merge cleanly and keep both rows", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gifisi-decisions-merge-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const git = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const log = path.join(dir, ".gifisi", "decisions.tsv");
  mkdirSync(path.dirname(log), { recursive: true });
  copyFileSync(path.join(ROOT, ".gitattributes"), path.join(dir, ".gitattributes"));
  writeFileSync(log, `${HEADER}\n2026-12-02T10:00:00Z\tsignal\tbase\twhy\tev\tdone\n`);
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "base");

  const append = (row) => writeFileSync(log, `${readFileSync(log, "utf8")}${row}\n`);
  git("switch", "-q", "-c", "a");
  append("2026-12-02T11:00:00Z\tverify\trow from branch a\twhy\tev\tpass");
  git("commit", "-q", "-am", "a");
  git("switch", "-q", "main");
  git("switch", "-q", "-c", "b");
  append("2026-12-02T12:00:00Z\tverify\trow from branch b\twhy\tev\tpass");
  git("commit", "-q", "-am", "b");
  git("switch", "-q", "main");
  assert.equal(git("merge", "-q", "--no-edit", "a").status, 0);
  const merged = git("merge", "-q", "--no-edit", "b");
  assert.equal(merged.status, 0, `merge conflicted: ${merged.out}`);
  const text = readFileSync(log, "utf8");
  assert.match(text, /row from branch a/);
  assert.match(text, /row from branch b/);
  assert.doesNotMatch(text, /^(<<<<<<<|=======|>>>>>>>)/m);
});
