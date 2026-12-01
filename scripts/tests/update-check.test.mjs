// Tests for the daily update check (scripts/lib/update-check.mjs), with a stubbed GitHub.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { githubRepo, updateLine } from "../lib/update-check.mjs";
import { installGlobal } from "../sync-harnesses.mjs";

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 1, 12);
const INSTALLED = "a".repeat(40);
const LATEST = "b".repeat(40);

function setup(t, source = { source: "C:/src/gifisi-harness", commit: INSTALLED, repo: "GiFiSi/gifisi-harness", hooks: true }) {
  const root = mkdtempSync(path.join(os.tmpdir(), "gifisi-update-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (source) writeFileSync(path.join(root, "source.json"), JSON.stringify(source));
  return { root, stateDir: path.join(root, ".state") };
}

function github(status) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (status === "offline") throw new Error("network down");
    return { ok: true, json: async () => ({ status, commits: status === "ahead" ? [{ sha: LATEST }] : [] }) };
  };
  return { calls, fetchImpl };
}

test("an install behind main gets one offer with the exact update commands", async (t) => {
  const { root, stateDir } = setup(t);
  const { calls, fetchImpl } = github("ahead");
  const line = await updateLine({ root, stateDir, now: T0, fetchImpl });
  assert.match(line, /installed aaaaaaa, latest bbbbbbb/);
  assert.match(line, /git -C "C:\/src\/gifisi-harness" pull --ff-only/);
  assert.match(line, /bash "C:\/src\/gifisi-harness\/install\.sh" --global --hooks/);
  assert.equal(calls[0], `https://api.github.com/repos/GiFiSi/gifisi-harness/compare/${INSTALLED}...main`);
  assert.equal(await updateLine({ root, stateDir, now: T0 + 60_000, fetchImpl }), null, "asked once a day");
  assert.match(await updateLine({ root, stateDir, now: T0 + DAY + 1, fetchImpl }), /update is available/);
});

test("an up-to-date or locally ahead install gets no offer and GitHub is asked once a day", async (t) => {
  for (const status of ["identical", "behind", "diverged"]) {
    const { root, stateDir } = setup(t);
    const { calls, fetchImpl } = github(status);
    assert.equal(await updateLine({ root, stateDir, now: T0, fetchImpl }), null, status);
    assert.equal(await updateLine({ root, stateDir, now: T0 + 1000, fetchImpl }), null, status);
    assert.equal(calls.length, 1, `${status}: cached for the day`);
  }
});

test("offline, no source record or the opt-out flag stay silent", async (t) => {
  const offline = setup(t);
  const net = github("offline");
  assert.equal(await updateLine({ ...offline, now: T0, fetchImpl: net.fetchImpl }), null);
  assert.equal(await updateLine({ ...offline, now: T0 + 1000, fetchImpl: net.fetchImpl }), null);
  assert.equal(net.calls.length, 1, "a failed check is not retried on every prompt");
  const bare = setup(t, null);
  assert.equal(await updateLine({ ...bare, now: T0, fetchImpl: github("ahead").fetchImpl }), null);
  const optedOut = setup(t);
  process.env.GIFISI_UPDATE_CHECK = "0";
  try {
    assert.equal(await updateLine({ ...optedOut, now: T0, fetchImpl: github("ahead").fetchImpl }), null);
  } finally {
    delete process.env.GIFISI_UPDATE_CHECK;
  }
});

test("a new installed commit drops the cached answer for the old one", async (t) => {
  const { root, stateDir } = setup(t);
  await updateLine({ root, stateDir, now: T0, fetchImpl: github("identical").fetchImpl });
  writeFileSync(path.join(root, "source.json"), JSON.stringify({ source: "/s", commit: "c".repeat(40), repo: "GiFiSi/gifisi-harness" }));
  const net = github("ahead");
  assert.match(await updateLine({ root, stateDir, now: T0 + 1000, fetchImpl: net.fetchImpl }), /installed ccccccc/);
});

test("GitHub remote URLs map to owner/name", () => {
  assert.equal(githubRepo("https://github.com/GiFiSi/gifisi-harness.git"), "GiFiSi/gifisi-harness");
  assert.equal(githubRepo("git@github.com:GiFiSi/gifisi-harness.git"), "GiFiSi/gifisi-harness");
  assert.equal(githubRepo("https://github.com/GiFiSi/gifisi-harness"), "GiFiSi/gifisi-harness");
  assert.equal(githubRepo("https://gitlab.com/a/b.git"), null);
  assert.equal(githubRepo(null), null);
});

test("a global install records its source checkout and flags for the update command", (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), "gifisi-update-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  installGlobal(home, { out: () => {}, hooks: true });
  const record = JSON.parse(readFileSync(path.join(home, ".gifisi-harness", "source.json"), "utf8"));
  assert.equal(record.hooks, true);
  assert.ok(record.source.endsWith("/") === false && !record.source.includes("\\"), record.source);
});
