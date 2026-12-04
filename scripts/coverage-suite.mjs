import path from 'node:path';

export function createMiddlewareSuiteSource(files) {
  return files
    .map((file) => `import ${JSON.stringify(`./${path.basename(file)}`)};`)
    .join('\n');
}
