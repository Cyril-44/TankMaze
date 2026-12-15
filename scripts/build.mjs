import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
const result=await build({entryPoints:['apps/web/main.ts'],bundle:true,write:false,minify:true,format:'iife',legalComments:'inline',target:['es2022'],define:{'process.env.NODE_ENV':'"production"'}});
const shell=await readFile('index.html','utf8');
const bundled=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
await mkdir('dist',{recursive:true});
await writeFile('dist/index.html',shell.replace('<script type="module" src="/apps/web/main.ts"></script>',()=>'<script>'+bundled+'</script>'));

await build({entryPoints:['server/serve.mjs'],outfile:'dist/host.mjs',bundle:true,platform:'node',target:'node22',format:'esm',
  legalComments:'inline',banner:{js:"import {createRequire as __bundleCreateRequire} from 'node:module';const require=__bundleCreateRequire(import.meta.url);"}});
