// The sandbox app, run from package SOURCE, with the theme swapped for one whose every token is a marker colour
// when the page asks for it (localStorage figma-mark). See mark.ts.
import { createRequire } from 'module'; import { fileURLToPath } from 'url'; import path from 'path';
const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, '../../..');
const react = (await import(createRequire(repo + '/apps/sandbox/package.json').resolve('@vitejs/plugin-react'))).default;
export default { root: repo + '/apps/sandbox', plugins: [react()], cacheDir: here + '/../out/vite', define: { 'process.env': {} },
  server: { port: 5199, strictPort: true, host: '127.0.0.1', fs: { allow: [repo] } },
  resolve: { dedupe: ['react', 'react-dom'], alias: [
    { find: '@real-tokens', replacement: repo + '/packages/tokens/src/index.ts' },
    { find: /^@audacity-ui\/tokens$/, replacement: here + '/mark.ts' },
    { find: /^@audacity-ui\/components$/, replacement: repo + '/packages/components/src/index.ts' },
    { find: /^@audacity-ui\/core$/, replacement: repo + '/packages/core/src/index.ts' }] } };
