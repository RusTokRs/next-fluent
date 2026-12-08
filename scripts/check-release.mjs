import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const packagePath = new URL('../package.json', import.meta.url);
const { version } = JSON.parse(await readFile(packagePath, 'utf8'));
const eventName = process.env.GITHUB_EVENT_NAME;
const refName = process.env.GITHUB_REF_NAME;
const releaseTag = process.env.RELEASE_TAG;
const dryRun = process.env.PUBLISH_DRY_RUN === 'true';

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
} else if (eventName === 'workflow_dispatch' && !dryRun && refName !== 'main') {
  throw new Error(
    `[next-fluent] A real manual publish must run from "main" (received "${refName ?? '<unknown>'}"). Use dry-run on other refs.`
  );
}

console.log('[next-fluent] Release context is valid.');
