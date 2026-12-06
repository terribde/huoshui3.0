import './prepare-vite-temp.mjs';

// Delegate to the original CLI so flags, exit codes and signals remain intact.
await import(new URL('bin/vite.js', import.meta.resolve('vite/package.json')).href);
