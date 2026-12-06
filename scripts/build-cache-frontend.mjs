import './prepare-vite-temp.mjs';

process.env.VITE_CACHE_API_ENABLED = 'true';
process.env.VITE_API_BASE_URL = '/api';
const { build } = await import('vite');
await build();
