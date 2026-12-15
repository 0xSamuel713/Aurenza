import {createRequire} from "node:module";
import path from "node:path";
import fs from "node:fs";
import {pathToFileURL} from "node:url";
const root=path.resolve(".build/wallet");
const {buildSync}=createRequire(path.resolve(".build/phase2/package.json"))("esbuild");
for(const [entry,format,out] of [["worker","iife","WalletWorker.js"],["codec","esm","WalletCodec.sys.mjs"]])
  buildSync({entryPoints:["src/wallet/"+entry+".mjs"],nodePaths:[path.join(root,"node_modules")],
    bundle:true,platform:"browser",target:"firefox140",format,outfile:path.join(root,out),legalComments:"inline"});

// Reuse the pinned public address codecs. Do not initialize any wallet service.
const support=path.join(root,"Sponsorship.sys.mjs");
buildSync({entryPoints:["src/support/config.mjs"],nodePaths:[path.join(root,"node_modules")],
  bundle:true,platform:"browser",target:"firefox140",format:"esm",outfile:support,legalComments:"inline"});
const {publicConfig}=await import(pathToFileURL(support));
let config;
try {
  const text=fs.readFileSync("config/sponsorship.json","utf8");
  if (text.length>8192) throw Error();
  config=JSON.parse(text.replace(/^\uFEFF/,""));
} catch { throw Error("Cannot parse config/sponsorship.json (maximum 8192 characters)"); }
// Never include raw or unrecognized configuration fields in the application.
fs.writeFileSync(path.join(root,"sponsorship.json"),JSON.stringify(publicConfig(config)));
