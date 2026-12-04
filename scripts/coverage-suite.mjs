import path from 'node:path';

export function createMiddlewareSuiteSource(files) {
  return [
    "process.env.NODE_ENV = 'development';",
    ...files.map((file) => `await import(${JSON.stringify(`./${path.basename(file)}`) });`)
  ].join('\n');
}
