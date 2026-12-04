// Keep the Next 16 integration command shell-independent (including Windows cmd.exe).
process.env.NEXT_FLUENT_NEXT_VERSION = '16';
await import('./test-next-integration.mjs');
