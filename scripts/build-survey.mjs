import './prepare-vite-temp.mjs';
import { build } from 'vite';
import { copyFile } from 'node:fs/promises';
await build({ base: '/survey/', build: { outDir: 'release/survey', emptyOutDir: true, rollupOptions: { input: 'survey/index.html' } } });
await copyFile('release/survey/survey/index.html', 'release/survey/index.html');
