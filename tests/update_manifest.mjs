import {sign,generateKeyPairSync,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {verifyArtifact} from '../tools/update_manifest.mjs';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const trust={key:publicKey,origin:'https://updates.invalid',channel:'beta',installed:1,highest:2};
const payload=Buffer.from("offline verifier unit test");
const manifest={channel:'beta',product:'Aurenza',kind:'full',platform:'windows-x64',build:3,
 url:trust.origin+'/beta/3/Aurenza.msi',size:payload.length,expiry:Date.now()+60000,
 sha256:createHash('sha256').update(payload).digest('hex')};
function check(changes={},settings={},data=payload){
 const body=Buffer.from(JSON.stringify({...manifest,...changes}));
 return verifyArtifact(body,sign(null,body,privateKey),data,{...trust,...settings});
}
assert.equal(check().build,3);
for(const change of [{product:'x'},{channel:'esr'},{build:1},{expiry:1},{size:4},{platform:'android'},
 {url:'https://updates.invalid.example.org/x'},{url:'http://updates.invalid/beta/3/Aurenza.msi'},{kind:'delta'}])
 assert.throws(()=>check(change));
assert.throws(()=>check({},{highest:3}));
assert.throws(()=>check({},{key:generateKeyPairSync('ed25519').publicKey}));
assert.throws(()=>check({},{},Buffer.alloc(payload.length)));
assert.throws(()=>verifyArtifact(Buffer.from('{}'),Buffer.alloc(64),payload,trust));
console.log('Signed manifest positive and 13 rejection cases passed. No installer executed.');
