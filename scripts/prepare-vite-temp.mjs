import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// On Windows, a sandbox-labelled esbuild executable may run at Low integrity.
// It cannot delete Medium-integrity handoff files created by Node in %TEMP%.
// Keep both sides of the handoff in the workspace, inheriting its permissions.
// Run before importing Vite/esbuild; their child process inherits these values.
if (process.platform === 'win32') {
  const directory = fileURLToPath(new URL('../temp/vite/', import.meta.url));
  mkdirSync(directory, { recursive: true });
  process.env.TEMP = directory;
  process.env.TMP = directory;
  process.env.TMPDIR = directory;
}
