// SPDX-License-Identifier: MPL-2.0
// Run from the repository root. Never fetch lists or npm packages during Gradle builds.
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
import vm from "node:vm";
const dep=fs.existsSync("tools/shields/node_modules/esbuild")?"tools/shields":".build/phase2";
const require=createRequire(path.resolve(dep,"package.json"));
const lock=JSON.parse(fs.readFileSync("tools/shields/package-lock.json"));
const modules=path.resolve(dep,"node_modules");
const {buildSync}=require("esbuild");
const out="android/app/build/generated/ruleAssets";
for(const dir of ["rules","licenses"])fs.mkdirSync(out+"/"+dir,{recursive:true});
const {outputFiles,metafile}=buildSync({entryPoints:["src/shields/filters.mjs"],nodePaths:[modules],
  bundle:true,format:"iife",globalName:"AurenzaFilters",platform:"browser",target:"firefox140",
  metafile:true,write:false,legalComments:"inline",minify:true});
const library=outputFiles[0].text;
fs.writeFileSync(out+"/rules/engine.js",library);
const {compile}=vm.runInThisContext(library+"\nAurenzaFilters");
const notices=["EasyList and EasyPrivacy © The EasyList authors\nhttps://easylist.to/pages/licence.html\nCC BY-SA 3.0 https://creativecommons.org/licenses/by-sa/3.0/\nModified by Aurenza. Compiled network and selector indexes are distributed under CC BY-SA 3.0. Unsupported syntax and popup rules excluded."];
const names=new Set();
for(const file of Object.keys(metafile.inputs)){
  const name=file.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
  if(name)names.add(name);
}
for(const name of [...names,"esbuild"].sort()){
  const dir=path.join(modules,name);
  const pkg=JSON.parse(fs.readFileSync(dir+"/package.json"));
  if(pkg.version!==lock.packages["node_modules/"+name]?.version)throw Error("Unpinned dependency "+name);
  if(name==="esbuild")continue;
  notices.push(name+" "+pkg.version+" ("+pkg.license+")\n"+fs.readFileSync(dir+"/LICENSE","utf8"));
}
if(!names.has("@ghostery/adblocker"))throw Error("Missing matcher");
for(const id of ["easylist","easyprivacy"]){
  const raw=fs.readFileSync("filters/"+id+".txt");
  const sha=createHash("sha256").update(raw).digest("hex");
  const {binary,elements,count,popupCount,version,ignored,duplicates}=compile(raw.toString("utf8"),id);
  const seed={id,sha,version,count:count-popupCount,elements,binary:Buffer.from(binary).toString("base64"),
    ignored:ignored+popupCount,duplicates};
  fs.writeFileSync(out+"/rules/"+id+".json",JSON.stringify(seed));
  notices.push("https://easylist.to/easylist/"+id+".txt\n"+version+" SHA-256 "+sha);
  console.log(id,version,seed.count,"network rules",elements.length,"selector entries");
}
fs.writeFileSync(out+"/licenses/lists.txt",notices.join("\n\n"));
