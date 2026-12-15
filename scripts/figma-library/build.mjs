// Bundles harness.jsx against the packages' SOURCE (not dist), into out/.
import {createRequire} from 'module'; import path from 'path'; import fs from 'fs';
import {fileURLToPath} from 'url';
const here=path.dirname(fileURLToPath(import.meta.url)); const repo=path.resolve(here,'../..');
fs.mkdirSync(here+'/out',{recursive:true});
const es=fs.readdirSync(repo+'/node_modules/.pnpm').filter(d=>/^esbuild@/.test(d)).sort().pop();
const esbuild=createRequire(import.meta.url)(`${repo}/node_modules/.pnpm/${es}/node_modules/esbuild`);
await esbuild.build({entryPoints:[here+'/harness.jsx'],bundle:true,outfile:here+'/out/h.js',format:'iife',jsx:'automatic',
 nodePaths:[repo+'/packages/components/node_modules',repo+'/node_modules'],
 alias:{'@src':repo+'/packages/components/src','@audacity-ui/tokens':repo+'/packages/tokens/src/index.ts','@audacity-ui/core':repo+'/packages/core/src/index.ts'},
 loader:{'.ttf':'dataurl','.png':'dataurl','.svg':'dataurl','.jpg':'dataurl'},define:{'process.env.NODE_ENV':'"production"'},logLevel:'warning'});
fs.writeFileSync(here+'/out/h.html','<!doctype html><meta charset=utf-8><link rel=stylesheet href=h.css><style>*{box-sizing:border-box;transition:none!important;animation:none!important}body{margin:40px;font-family:Inter}</style><div id=root></div><script src=h.js></script>');
