import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
const result=await build({entryPoints:['apps/web/main.ts'],bundle:true,write:false,minify:true,format:'iife',legalComments:'inline',target:['es2022'],define:{'process.env.NODE_ENV':'"production"'}});
const shell=await readFile('index.html','utf8');
const bundled=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
await mkdir('dist',{recursive:true});
const html=shell.replace('<script type="module" src="/apps/web/main.ts"></script>',()=>'<script>'+bundled+'</script>');
await writeFile('dist/index.html',html);
const configured=process.env.TANK_PUBLIC_WS;
if(configured){
  const u=new URL(configured);
  if(u.protocol!=='wss:'||u.pathname!=='/ws'||u.username||u.password||u.search||u.hash)throw Error('TANK_PUBLIC_WS must be wss://HOST/ws');
  await mkdir('dist/pages',{recursive:true});
  await writeFile('dist/pages/index.html',html.replace('</head>',()=>'<meta name="tank-ws" content="'+u.href.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"></head>'));
  await writeFile('dist/pages/.nojekyll','');
}

await build({entryPoints:['server/serve.mjs'],outfile:'dist/host.mjs',bundle:true,platform:'node',target:'node22',format:'esm',
  legalComments:'inline',banner:{js:"import {createRequire as __bundleCreateRequire} from 'node:module';const require=__bundleCreateRequire(import.meta.url);"}});
