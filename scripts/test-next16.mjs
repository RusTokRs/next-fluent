// Keep the Next 16 integration command shell-independent (including Windows cmd.exe).
process.env.NEXT_FLUENT_NEXT_VERSION = '16';
// Keep the Server/Client negative-build gate inside the publish-time `npm run check` too.
process.env.NEXT_FLUENT_SERVER_BOUNDARY = '1';
await import('./test-next-integration.mjs');
