import { defineConfig } from 'vite';

// Minimal env typing: the project's tsconfig intentionally ships
// without @types/node (vite.config runs in Node regardless).
declare const process: { env: Record<string, string | undefined> };

// Base path: production (GitHub Pages) has always shipped './' so the
// game also runs from any subpath or file mirror; itch.io builds pass
// VITE_BASE=./ explicitly via scripts/package_itch.py. VITE_BASE exists
// so a future host that needs an absolute base can set one without
// touching this file.
export default defineConfig({ base: process.env.VITE_BASE ?? './' });
