// SPDX-License-Identifier: MPL-2.0
// Offline verifier only. No trusted host, public key or production feed ships with this RC.
import {verify,createHash} from 'node:crypto';
export function verifyArtifact(bytes,signature,payload,{key,origin,channel,installed,highest,now=Date.now()}){
  const reject=()=>{throw Error("Untrusted update")};
  if(!Buffer.isBuffer(bytes)||bytes.length>8192||key?.type!=="public"||key.asymmetricKeyType!=="ed25519"||
     !verify(null,bytes,key,signature))reject();
  const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!['nightly','beta','stable'].includes(channel)||m.channel!==channel||
     ![installed,highest,m.build,m.expiry,m.size,now].every(v=>Number.isSafeInteger(v)&&v>0)||
     m.build<=Math.max(installed,highest)||m.expiry<=now||m.expiry-now>31*86400000||
     m.product!=="Aurenza"||m.platform!=="windows-x64"||m.kind!=="full"||
     !/^https:\/\/[a-z0-9.-]+$/.test(origin)||new URL(origin).origin!==origin||
     m.url!==origin+'/'+channel+'/'+m.build+'/Aurenza.msi'||
     m.size!==payload.length||createHash('sha256').update(payload).digest('hex')!==m.sha256)reject();
  return Object.freeze({channel,build:m.build,url:m.url,sha256:m.sha256});
}
