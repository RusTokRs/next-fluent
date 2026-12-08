import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const packagePath = new URL('../package.json', import.meta.url);
const { name, version, publishConfig } = JSON.parse(await readFile(packagePath, 'utf8'));
const expectedPackageName = '@rustokrs/next-fluent';
if (name !== expectedPackageName) {
  throw new Error(
    `[next-fluent] Refusing to publish unexpected package "${name}". Expected "${expectedPackageName}".`
  );
}
if (publishConfig?.access !== 'public') {
  throw new Error('[next-fluent] Scoped package must declare publishConfig.access as "public".');
}
const eventName = process.env.GITHUB_EVENT_NAME;
const refName = process.env.GITHUB_REF_NAME;
const refType = process.env.GITHUB_REF_TYPE;
const releaseTag = process.env.RELEASE_TAG;
const dryRun = process.env.PUBLISH_DRY_RUN === 'true';

/**
 * A GitHub Release event is attached to a tag, not to the branch from which
 * the tag was created. Verify the checked-out tag commit is reachable from
 * the current main branch before allowing an npm publish.
 */
function assertReleaseCommitIsOnMain() {
  try {
    execFileSync(
      'git',
      ['merge-base', '--is-ancestor', 'HEAD', 'refs/remotes/origin/main'],
      { stdio: 'ignore' }
    );
  } catch {
    throw new Error(
      '[next-fluent] Release tag "' + releaseTag +
      '" must point to a commit reachable from origin/main.'
    );
  }
}

if (eventName === 'release') {
  if (!releaseTag) {
    throw new Error('[next-fluent] Publish workflow received a release event without a tag name.');
  }
  const expectedTag = `v${version}`;
  if (releaseTag !== expectedTag || refName !== releaseTag) {
    throw new Error(
      `[next-fluent] Release tag "${releaseTag}" must match package.json version "${version}" (expected "${expectedTag}").`
    );
  }
  assertReleaseCommitIsOnMain();
} else if (eventName === 'workflow_dispatch' && !dryRun && (refName !== 'main' || refType !== 'branch')) {
  throw new Error(
    `[next-fluent] A real manual publish must run from "main" (received ${refType ?? 'unknown ref type'} "${refName ?? '<unknown>'}"). Use dry-run on other refs.`
  );
}

console.log('[next-fluent] Release context is valid.');
