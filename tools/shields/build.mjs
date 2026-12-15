import fs from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
const root=process.cwd(), tmp=path.join(root,'.build/phase2');
const require=createRequire(path.join(tmp,'package.json'));
const {buildSync}=require('esbuild');
buildSync({stdin:{contents:"import nacl from 'tweetnacl';export {nacl}",resolveDir:tmp},
 platform:'browser',bundle:true,format:'esm',target:'firefox140',legalComments:'inline',
 outfile:path.join(tmp,'Box.sys.mjs')});
buildSync({stdin:{contents:"import jsQR from 'jsqr';export {jsQR}",resolveDir:tmp},
 platform:'browser',bundle:true,format:'esm',target:'firefox140',legalComments:'inline',
 outfile:path.join(tmp,'DecodeQR.sys.mjs')});
for(const worker of [false,true]) {
 const name=worker?'ListWorker.js':'Filtering.sys.mjs';
 buildSync({entryPoints:['src/shields/'+(worker?'worker.js':'filters.mjs')],bundle:true,platform:'browser',
   nodePaths:[path.join(tmp,'node_modules')],format:worker?'iife':'esm',target:'firefox140',
   minify:true,legalComments:'inline',outfile:path.join(tmp,name)});
}
const {compile}=await import(pathToFileURL(path.join(tmp,'Filtering.sys.mjs')));
const bundled={},metadata=[];
for(const id of ['easylist','easyprivacy']){
 const bytes=fs.readFileSync('filters/'+id+'.txt');
 const compiled=compile(bytes.toString('utf8'),id);
 compiled.sha=createHash('sha256').update(bytes).digest('hex');
 metadata.push({name:id,source:'https://easylist.to/easylist/'+id+'.txt',version:compiled.version,
   accepted:compiled.count,popupRules:compiled.popupCount,selectorEntries:compiled.elements.length,ignored:compiled.ignored,
   duplicates:compiled.duplicates,sha256:compiled.sha});
 console.log(id,compiled.count,'network,',compiled.elements.length,'cosmetic');
 bundled[id]={...compiled,binary:Buffer.from(compiled.binary).toString('base64'),
   popup:compiled.popup&&Buffer.from(compiled.popup).toString('base64')};
}
fs.writeFileSync(path.join(tmp,'subscriptions.json'),JSON.stringify(metadata,null,2));
fs.writeFileSync(path.join(tmp,'Bundled.sys.mjs'),'export const bundled='+JSON.stringify(bundled)+';\n');
