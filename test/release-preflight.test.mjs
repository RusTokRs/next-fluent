import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/check-release.mjs', import.meta.url));
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const releaseTag = `v${version}`;
const mismatchedTag = `${releaseTag}-wrong`;

function run(overrides, cwd = process.cwd()) {
  return spawnSync(process.execPath, [script], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_EVENT_NAME: '',
      GITHUB_REF_NAME: '',
      GITHUB_REF_TYPE: 'branch',
      RELEASE_TAG: '',
      PUBLISH_DRY_RUN: 'true',
      ...overrides,
    },
  });
}

async function createReleaseRepo(t, { featureTag = false } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), 'next-fluent-release-preflight-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });

  git('init', '-b', 'main');
  git('config', 'user.name', 'next-fluent release test');
  git('config', 'user.email', 'next-fluent-release-test@example.invalid');

  await writeFile(join(cwd, 'README.md'), 'main release base\n');
  git('add', 'README.md');
  git('commit', '-m', 'main release base');
  const releaseCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();

  await writeFile(join(cwd, 'README.md'), 'main branch tip\n');
  git('commit', '-am', 'main branch tip');
  const mainTip = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
  git('update-ref', 'refs/remotes/origin/main', mainTip);

  if (featureTag) {
    git('checkout', '-b', 'feature/release', releaseCommit);
    await writeFile(join(cwd, 'feature.txt'), 'unmerged feature\n');
    git('add', 'feature.txt');
    git('commit', '-m', 'unmerged feature');
  }

  git('tag', releaseTag, 'HEAD');
  git('checkout', '--detach', 'refs/tags/' + releaseTag);
  return cwd;
}

test('published GitHub release tag must match the package version and be on main history', async (t) => {
  const cwd = await createReleaseRepo(t);
  const valid = run({
    GITHUB_EVENT_NAME: 'release',
    GITHUB_REF_NAME: releaseTag,
    RELEASE_TAG: releaseTag,
  }, cwd);
  assert.equal(valid.status, 0, valid.stderr || valid.stdout);

  const mismatch = run({
    GITHUB_EVENT_NAME: 'release',
    GITHUB_REF_NAME: mismatchedTag,
    RELEASE_TAG: mismatchedTag,
  }, cwd);
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /must match package.json version/);
});

test('release tag on an unmerged feature branch is rejected', async (t) => {
  const cwd = await createReleaseRepo(t, { featureTag: true });
  const result = run({
    GITHUB_EVENT_NAME: 'release',
    GITHUB_REF_NAME: releaseTag,
    RELEASE_TAG: releaseTag,
  }, cwd);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /must point to a commit reachable from origin\/main/);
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

  const tagPublish = run({
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF_NAME: 'main',
    GITHUB_REF_TYPE: 'tag',
    PUBLISH_DRY_RUN: 'false',
  });
  assert.notEqual(tagPublish.status, 0);
  assert.match(tagPublish.stderr, /must run from "main"/);

  const missingRefType = run({
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF_NAME: 'main',
    GITHUB_REF_TYPE: '',
    PUBLISH_DRY_RUN: 'false',
  });
  assert.notEqual(missingRefType.status, 0);

  const tagDryRun = run({
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF_NAME: 'main',
    GITHUB_REF_TYPE: 'tag',
    PUBLISH_DRY_RUN: 'true',
  });
  assert.equal(tagDryRun.status, 0, tagDryRun.stderr || tagDryRun.stdout);

  const branchDryRun = run({
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF_NAME: 'feature/release-test',
    PUBLISH_DRY_RUN: 'true',
  });
  assert.equal(branchDryRun.status, 0, branchDryRun.stderr || branchDryRun.stdout);
});
