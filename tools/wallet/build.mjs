import {createRequire} from "node:module";
import path from "node:path";
const root=path.resolve(".build/wallet");
const {buildSync}=createRequire(path.resolve(".build/phase2/package.json"))("esbuild");
for(const [entry,format,out] of [["worker","iife","WalletWorker.js"],["codec","esm","WalletCodec.sys.mjs"]])
  buildSync({entryPoints:["src/wallet/"+entry+".mjs"],nodePaths:[path.join(root,"node_modules")],
    bundle:true,platform:"browser",target:"firefox140",format,outfile:path.join(root,out),legalComments:"inline"});
