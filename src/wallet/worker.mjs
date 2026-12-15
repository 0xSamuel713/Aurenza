// SPDX-License-Identifier: MPL-2.0
// Dedicated parent ChromeWorker. No browser content, RPC, file I/O or logging.
import {entropyToMnemonic,validateMnemonic,mnemonicToSeedSync} from "@scure/bip39";
import {wordlist} from "@scure/bip39/wordlists/english.js";
import {HDKey} from "@scure/bip32";
import {HDKey as Slip} from "micro-key-producer/slip10.js";
import {hex,base58,createBase58check} from "@scure/base";
import {p2wpkh,TEST_NETWORK} from "@scure/btc-signer";
import {sha256} from "@noble/hashes/sha2.js";
import {scrypt} from "@noble/hashes/scrypt.js";
import {xchacha20poly1305} from "@noble/ciphers/chacha.js";
import {Transaction,addr} from "micro-eth-signer";
import {address} from "./codec.mjs";

let db,key,salt;
const encoder=new TextEncoder(),aad=encoder.encode("Serein wallet v1; scrypt N=131072 r=8 p=1; XChaCha20Poly1305");
const random=n=>crypto.getRandomValues(new Uint8Array(n));
function check(test){if(!test)throw Error()}
function derive(pass,s){
  check(typeof pass==="string"&&pass.length>=12&&pass.length<=256);
  const buf=encoder.encode(pass);
  try{return scrypt(buf,s,{N:131072,r:8,p:1,dkLen:32})}finally{buf.fill(0)}
}
function seal(){
  const nonce=random(24),raw=encoder.encode(JSON.stringify(db));
  try{
    check(raw.length<500000);
    return {version:1,salt:hex.encode(salt),nonce:hex.encode(nonce),
      body:hex.encode(xchacha20poly1305(key,nonce,aad).encrypt(raw))};
  }finally{raw.fill(0)}
}
function open(file,password){
  check(file.version===1&&file.salt.length===32&&file.nonce.length===48&&file.body.length<=1000032);
  const s=hex.decode(file.salt),k=derive(password,s);
  let plain;
  try{
    plain=xchacha20poly1305(k,hex.decode(file.nonce),aad).decrypt(hex.decode(file.body));
    const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(plain));
    check(Array.isArray(data.wallets)&&data.wallets.length<=16);
    return {data,k,s};
  }catch{ k.fill(0);throw Error() }finally{plain?.fill(0)}
}
function authenticate(password){
  const k=derive(password,salt);
  let diff=0;for(let i=0;i<32;i++)diff|=key[i]^k[i];k.fill(0);check(!diff);
}
function name(s){
  check(typeof s==="string"&&s.trim()&&s.length<=40&&!/[\p{Cc}\p{Cf}]/u.test(s));
  return s.trim();
}
function root(w){
  const b=mnemonicToSeedSync(w.secret);
  try{return {btc:HDKey.fromMasterSeed(b),sol:Slip.fromMasterSeed(b)}}finally{b.fill(0)}
}
function account(w,i,r){
  if(w.type==="watch")return {evm:address(w.secret)};
  if(w.type==="key")return {evm:addr.fromPrivateKey(w.secret)};
  check(w.type==="hd"&&Number.isInteger(i)&&i>=0&&i<20);
  const derive=path=>r.btc.derive(path);
  const evm=addr.fromPrivateKey(derive("m/44'/60'/0'/0/"+i).privateKey);
  const tron=addr.fromPrivateKey(derive("m/44'/195'/0'/0/"+i).privateKey);
  const sol=r.sol.derive("m/44'/501'/"+i+"'/0'");
  return {evm,sol:base58.encode(sol.publicKeyRaw),trx:createBase58check(sha256).encode(hex.decode("41"+tron.slice(2))),
    btc:p2wpkh(derive("m/84'/0'/0'/0/"+i).publicKey).address,
    tbtc:p2wpkh(derive("m/84'/1'/0'/0/"+i).publicKey,TEST_NETWORK).address};
}
function privateKey(w,i){
  check(w.type!=="watch"&&Number.isInteger(i)&&i>=0&&i<w.count);
  return w.type==="key"?hex.decode(w.secret.slice(2)):root(w).btc.derive("m/44'/60'/0'/0/"+i).privateKey;
}
function summary(data){
  return {wallets:data.wallets.map(w=>{
    check(w.count>=1&&w.count<=20&&Number.isInteger(w.count));
    const r=w.type==="hd"?root(w):null;
    return {id:w.id,type:w.type,name:name(w.name),accounts:Array.from({length:w.count},(_,i)=>account(w,i,r))};
  }),activity:data.activity,tokens:data.tokens,networks:data.networks};
}
function run({op,password,file,id,index=0,value,type,label,tx}){
  if(op==="init"){
    check(!db);salt=random(16);key=derive(password,salt);
    db={wallets:[],activity:[],tokens:[],networks:[]};
  }else if(op==="unlock"||op==="verify"){
    const {data,k,s}=open(file,password);
    if(op==="verify"){
      try{return {count:summary(data).wallets.length}}finally{k.fill(0)}
    }
    check(!db);db=data;key=k;salt=s;
    return {view:summary(db)};
  }else{
    check(db);
    const w=db.wallets.find(x=>x.id===id);
    if(op==="add"){
      check(db.wallets.length<16);
      let secret=value?.trim();
      if(type==="new"){secret=entropyToMnemonic(random(32),wordlist);type="hd"}
      if(type==="hd"){secret=secret.trim().split(/\s+/).join(" ");check(validateMnemonic(secret,wordlist))}
      else if(type==="key"){
        secret="0x"+secret.replace(/^0x/,"");check(/^0x[a-f0-9]{64}$/i.test(secret)&&addr.isValidPrivateKey(secret));
      }else if(type==="watch")secret=address(secret);
      else throw Error();
      const next={id:hex.encode(random(16)),name:name(label),type,secret,count:1};
      const first=account(next,0,type==="hd"?root(next):null);
      check(!summary(db).wallets.some(x=>x.accounts.some(a=>a.evm===first.evm)));
      db.wallets.push(next);
    }else if(op==="remove"){
      check(w&&w.count===value);
      authenticate(password);
      db.wallets=db.wallets.filter(item=>item.id!==id);
    }else if(op==="rename")w.name=name(label);
    else if(op==="derive"){check(w.type==="hd"&&w.count<20);w.count++}
    else if(op==="reveal"){
      authenticate(password);
      if(type==="phrase"){check(w.type==="hd");return {secret:w.secret}}
      const k=privateKey(w,index);
      try{return {secret:"0x"+hex.encode(k)}}finally{k.fill(0)}
    }else if(op==="sign"){
      check(tx.chainId===31337n&&tx.gasLimit<=3000000n&&tx.maxFeePerGas<=1000000000000n);
      authenticate(password);
      const k=privateKey(w,index);
      try{
        const signed=Transaction.prepare(tx).signBy(k);
        check(signed.sender===addr.fromPrivateKey(k));
        return {raw:signed.toHex(),hash:signed.hash};
      }finally{k.fill(0)}
    }else if(op==="clearActivity"){
      check(db.activity.length>0&&Array.isArray(value)&&value.length===db.activity.length&&
        db.activity.every((entry,i)=>entry.hash===value[i]));
      authenticate(password);
      db.activity=[];
    }else if(op==="remember"){
      db.activity.unshift(value);db.activity.length=Math.min(db.activity.length,100);
    }else if(op==="tokens"||op==="networks"){
      check(Array.isArray(value)&&value.length<=100);db[op]=value;
    }else throw Error();
  }
  return {view:summary(db),file:seal()};
}
self.onmessage=({data})=>{
  try{self.postMessage({result:run(data)})}
  catch{self.postMessage({failed:true})}
};
