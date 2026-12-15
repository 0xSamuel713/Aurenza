// SPDX-License-Identifier: MPL-2.0
import {base32} from "@scure/base";
import {sha256} from "@noble/hashes/sha2.js";
export function verifyBlock(cid,bytes){
  const hash=sha256(bytes);
  const expected="b"+base32.encode(new Uint8Array([1,0x55,0x12,32,...hash])).toLowerCase().replace(/=+$/,"");
  if(cid!==expected)throw Error("CID 不匹配或不支持该编码");
  return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
}
import {addr} from "micro-eth-signer";
export function address(value){
  if(typeof value!=="string"||!/^0x[a-fA-F0-9]{40}$/.test(value)||!addr.isValid(value)||/^0x0+$/.test(value))
    throw Error("无效地址、校验和错误或零地址");
  return addr.addChecksum(value.toLowerCase());
}
export function units(value,d=18){
  if(!/^(0|[1-9]\d{0,77})(\.\d+)?$/.test(value)||value.length>100)throw Error("数量格式无效");
  const [i,f=""]=value.split(".");
  if(f.length>d)throw Error("超出资产精度");
  const n=BigInt(i+f.padEnd(d,"0"));
  if(n>=1n<<256n)throw Error("数量过大");
  return n;
}
export function decimal(x,d=18){
  const s=BigInt(x).toString().padStart(d+1,"0");
  return d?s.slice(0,-d)+("."+s.slice(-d)).replace(/0+$/,"").replace(/\.$/,""):s;
}
export const word=x=>BigInt(x).toString(16).padStart(64,"0");
