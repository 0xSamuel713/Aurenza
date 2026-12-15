// Local parser tests. Generate random public identifiers only, never signing keys.
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {publicConfig,safeURL,validAccount,networks} from "../.build/wallet/Sponsorship.sys.mjs";
const require=createRequire(new URL("../.build/wallet/package.json",import.meta.url));
const {createBase58check}=require("@scure/base");
const {sha256}=require("@noble/hashes/sha2.js");
const b58=createBase58check(sha256);
const source=JSON.parse(readFileSync("config/sponsorship.json","utf8").replace(/^\uFEFF/,""));
assert(JSON.stringify(publicConfig(source))===readFileSync(".build/wallet/sponsorship.json","utf8"),
  "Sponsorship configuration changed. Rebuild first.");
const token="test"+randomBytes(7).toString("hex");
const test={
  githubSponsorsUrl:"https://github.com/sponsors/"+token,
  kofiUrl:"https://ko-fi.com/"+token,
  buyMeACoffeeUrl:"https://www.buymeacoffee.com/"+token,
  paypalUrl:"https://www.paypal.com/donate/?hosted_button_id="+randomBytes(7).toString("hex").slice(0,13).toUpperCase(),
  cryptoWallets:Object.fromEntries(networks.map(k=>[k,k.endsWith("TRC20") ?
    b58.encode(Uint8Array.of(0x41,...randomBytes(20))) : "0x"+randomBytes(20).toString("hex")]))
};
const rejected=[
 test.paypalUrl+"&return=bad",test.paypalUrl.replace("paypal.com","paypal.com.evil.invalid"),
 "http://github.com/sponsors/x","javascript:alert(1)","data:text/html,x","file:///x",
 "//github.com/sponsors/name","https://github.com/sponsors/","https://github.com/other",
 "https://github.com.evil.invalid/sponsors/u","https://github.com@sponsor.invalid/sponsors/u",
 "https://x@github.com/sponsors/x","https://github.com:443/sponsors/name",
 "https://github.com\\@example.org/sponsors/x","https://github.com/sponsors/u?return_to=https://evil.invalid",
 "https://github.com/sponsors/u#here","https://github.com/sponsors/%2e%2e",
 "https://github.com//sponsors/x","https://github.com/sponsors/x\n",
 "https://github.com/sponsors/x\"><img","https://ko-fi.com.evil.invalid/user",
 "https://ko-fi.com/a/b","https://ko-fi.com/../x","https://buymeacoffee.com:8800/x",
 "https://buymeacoffee.com/a?redirect=1","https://www.buymeacoffee.com/user%2Fnext",
 "https://evil.invalid/","https://ko-fi.com./test",{},["https://ko-fi.com/x"],null,"",0
];
for(const value of rejected) for(const k of Object.keys(test).slice(0,4)) assert.equal(safeURL(k,value),null);
assert.deepEqual(publicConfig(test),test);
assert.deepEqual(publicConfig(null),{});
assert.deepEqual(publicConfig({githubSponsorsUrl:test.kofiUrl,kofiUrl:test.buyMeACoffeeUrl,buyMeACoffeeUrl:test.githubSponsorsUrl}),{});
assert.equal(safeURL("buyMeACoffeeUrl","https://buymeacoffee.com/name"),"https://buymeacoffee.com/name");
const tron=test.cryptoWallets.USDT_TRC20;
for(const value of [tron.slice(0,-1)+(tron.endsWith("1")?"2":"1"),test.cryptoWallets.USDT_ERC20,
  b58.encode(Uint8Array.of(0x41,...new Uint8Array(20))),b58.encode(Uint8Array.of(0x42,...randomBytes(20)))])
  assert(!validAccount("USDT_TRC20",value));
for(const key of networks.slice(1))for(const value of [tron,"0x"+"0".repeat(40),"0x"+"1".repeat(64),
  "0x52908400098527886E0F7030069857D2E4169Ee7","0x"+ "9".repeat(40)+"\n","0x"+ "q".repeat(40),{},null,""])
  assert(!validAccount(key,value));
const single=publicConfig({cryptoWallets:{USDT_TRC20:tron,unlisted:tron,USDC_ERC20:""},arbitrary:"discard"});
assert.deepEqual(single,{cryptoWallets:{USDT_TRC20:tron}});
if(process.argv.includes("--fixture")) process.stdout.write(JSON.stringify(test));
else console.log("Public configuration passed. Rejected",rejected.length*4,"unsafe/malformed combinations and invalid public addresses.");
