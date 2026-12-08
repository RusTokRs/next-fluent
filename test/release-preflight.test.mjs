import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/check-release.mjs', import.meta.url));
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const releaseTag = `v${version}`;
const mismatchedTag = `${releaseTag}-wrong`;

function run(overrides) {
  return spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_EVENT_NAME: '',
      GITHUB_REF_NAME: '',
      RELEASE_TAG: '',
      PUBLISH_DRY_RUN: 'true',
      ...overrides,
    },
  });
}

test('published GitHub release tag must match the package version', () => {
  const valid = run({
    GITHUB_EVENT_NAME: 'release',
    GITHUB_REF_NAME: releaseTag,
    RELEASE_TAG: releaseTag,
  });
  assert.equal(valid.status, 0, valid.stderr || valid.stdout);

  const mismatch = run({
    GITHUB_EVENT_NAME: 'release',
    GITHUB_REF_NAME: mismatchedTag,
    RELEASE_TAG: mismatchedTag,
  });
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /must match package.json version/);
});

test('manual publication requires main but a dry-run can use another ref', () => {
  const mainPublish = run({
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF_NAME: 'main',
    PUBLISH_DRY_RUN: 'false',
  });
  assert.equal(mainPublish.status, 0, mainPublish.stderr || mainPublish.stdout);

  const branchPublish = run({
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF_NAME: 'feature/release-test',
    PUBLISH_DRY_RUN: 'false',
  });
  assert.notEqual(branchPublish.status, 0);
  assert.match(branchPublish.stderr, /must run from "main"/);

  const branchDryRun = run({
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF_NAME: 'feature/release-test',
    PUBLISH_DRY_RUN: 'true',
  });
  assert.equal(branchDryRun.status, 0, branchDryRun.stderr || branchDryRun.stdout);
});
