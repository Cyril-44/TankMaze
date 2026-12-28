import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
const result=await build({entryPoints:['apps/web/main.ts'],bundle:true,write:false,minify:true,format:'iife',legalComments:'inline',target:['es2022'],define:{'process.env.NODE_ENV':'"production"'}});
const css=(await readFile('apps/web/menu.css','utf8')).replace('./valley.png','data:image/png;base64,'+(await readFile('apps/web/valley.png')).toString('base64'));
const shell=(await readFile('index.html','utf8')).replace('<link rel="stylesheet" href="./apps/web/menu.css">',()=>'<style>'+css+'</style>');
const bundled=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
await mkdir('dist/frontend',{recursive:true});
await mkdir('dist/backend',{recursive:true});
const html=shell.replace('<script type="module" src="/apps/web/main.ts"></script>',()=>'<script>'+bundled+'</script>');
await writeFile('dist/frontend/index.html',html);
await writeFile('dist/frontend/.nojekyll','');
const assets={};
for(const file of ['index.html','app.js','style.css'])assets[file]=await readFile('server/admin/'+file,'utf8');
await build({define:{__ADMIN_ASSETS__:JSON.stringify(assets)},entryPoints:['server/serve.mjs'],outfile:'dist/backend/host.mjs',bundle:true,platform:'node',target:'node22',format:'esm',
  legalComments:'inline',banner:{js:"import {createRequire as __bundleCreateRequire} from 'node:module';const require=__bundleCreateRequire(import.meta.url);"}});
for(const [dir,file] of [['frontend','PHASER'],['backend','WS']]){
  await writeFile('dist/'+dir+'/LICENSE-'+file+'.txt',await readFile('licenses/'+file+'-LICENSE.txt'));
}
await writeFile('dist/frontend/servers.json',await readFile('servers.json'));
for(const dir of ['frontend','backend']){
  await writeFile('dist/'+dir+'/LICENSE',await readFile('LICENSE'));
}
await writeFile('dist/backend/tankmaze.service',await readFile('tankmaze.service'));
