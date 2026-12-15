// SPDX-License-Identifier: MPL-2.0
import {Wallet as vault} from "resource:///modules/Wallet.sys.mjs";
import {address,units,decimal,word,verifyBlock} from "resource:///modules/WalletCodec.sys.mjs";
import {api_risk,api_release} from "resource:///modules/Rush.sys.mjs";
import {setTimeout,clearTimeout} from "resource://gre/modules/Timer.sys.mjs";
export const chains=new Map([[31337,"Anvil · ETH"],[11155111,"Sepolia · ETH"],[1,"Ethereum · ETH"],
 [56,"BNB Smart Chain · BNB"],[97,"BNB Testnet · tBNB"],[137,"Polygon · POL"],[43114,"Avalanche · AVAX"],
 [42161,"Arbitrum · ETH"],[10,"Optimism · ETH"],[8453,"Base · ETH"]]);
const loop=u=>["127.0.0.1","[::1]"].includes(u.hostname);
function require(ok,message="节点数据无效"){if(!ok)throw Error(message)}
export function endpoint(value){
 const u=new URL(value);
 require(!u.username&&!u.password&&!u.search&&!u.hash&&(u.protocol==="https:"||(loop(u)&&u.protocol==="http:")),
   "仅支持 HTTPS 或回环 HTTP，禁止凭据、查询参数和片段");
 return u.href;
}
const q=n=>"0x"+BigInt(n).toString(16);
function num(n){
 require(typeof n==="string"&&/^0x[0-9a-f]{1,64}$/i.test(n));
 return BigInt(n);
}
async function call(url,method,params=[]){
 vault.assert();const epoch=vault.epoch;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
 vault.controllers.add(controller);
 try{
   const res=await fetch(endpoint(url),{method:"POST",headers:{"Content-Type":"application/json"},
     body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),redirect:"error",cache:"no-store",
     credentials:"omit",referrerPolicy:"no-referrer",signal:controller.signal});
   require(res.ok&&res.body);
   const reader=res.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
   let data="",size=0;
   for(;;){
     const part=await reader.read();if(part.done)break;
     if((size+=part.value.length)>524288){await reader.cancel();throw Error()}
     data+=decoder.decode(part.value,{stream:true});
   }
   const r=JSON.parse(data+decoder.decode());
   require(r.jsonrpc==="2.0"&&r.id===1&&!r.error&&Object.hasOwn(r,"result"));
   vault.assert(epoch);return r.result;
 }catch{throw Error("RPC 请求失败或模拟被拒绝 · "+method)}
 finally{clearTimeout(timer);vault.controllers.delete(controller)}
}
async function readPublic(url,max){
 vault.assert();const epoch=vault.epoch;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 vault.controllers.add(controller);
 try{
   const res=await fetch(url,{signal:controller.signal,credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"});
   require(res.ok&&res.body);
   const reader=res.body.getReader(),bytes=new Uint8Array(max);let size=0;
   for(;;){
     const part=await reader.read();if(part.done)break;
     if(size+part.value.length>max){await reader.cancel();throw Error()}
     bytes.set(part.value,size);size+=part.value.length;
   }
   vault.assert(epoch);return bytes.slice(0,size);
 }catch{throw Error("服务不可用、已取消或响应超过限制")}
 finally{clearTimeout(timer);vault.controllers.delete(controller)}
}
export async function ipfs(input,gateway){
 const cid=input.replace(/^ipfs:\/\//,"");
 require(/^bafkrei[a-z2-7]{52}$/.test(cid),"仅支持 CIDv1 raw SHA-256");
 const url=endpoint(gateway).replace(/\/$/,"")+"/ipfs/"+cid+"?format=raw";
 return verifyBlock(cid,await readPublic(url,262144));
}
export async function market(currency){
 require(["usd","myr","cny","jpy","eur"].includes(currency));
 const ids=["bitcoin","ethereum","binancecoin","solana","tron","avalanche-2","polygon-ecosystem-token"];
 const raw=await readPublic("https://api.coingecko.com/api/v3/simple/price?ids="+ids.join(",")+"&vs_currencies="+currency+"&include_last_updated_at=true",16384);
 const prices=JSON.parse(new TextDecoder().decode(raw));
 const rows=[];
 for(const id of ids){
   const v=prices[id],rate=v?.[currency],time=v?.last_updated_at;
   if(Number.isFinite(rate)&&rate>0&&Number.isSafeInteger(time)&&time>0)
     rows.push({id,rate,time:time*1000});
 }
 require(rows.length,"行情数据缺失");
 return rows;
}
export async function connect(net){
 const epoch=vault.epoch;
 for(const input of [net.url,net.fallback].filter(Boolean)){
   vault.assert(epoch);
   try{
     const url=endpoint(input);
     const id=Number(num(await call(url,"eth_chainId")));
     require(Number.isSafeInteger(id)&&id>0&&(!net.chain||net.chain===id));
     const height=num(await call(url,"eth_blockNumber"));
     return {url,chain:id,height:String(height)};
   }catch{}
 }
 throw Error("无法连接，或节点与选定的链 ID 不一致");
}
export async function addNetwork({url,fallback,chain}){
 const row={url:endpoint(url),fallback:fallback?endpoint(fallback):"",chain};
 const found=await connect(row);
 row.chain=found.chain;
 if(row.fallback)await connect({...row,url:row.fallback,fallback:""});
 const next=vault.view.networks.filter(n=>n.chain!==row.chain);
 await vault.command({op:"networks",value:[...next,row]});
 return found;
}
const contractCall=(n,to,data)=>call(n.url,"eth_call",[{to:address(to),data},"latest"]);
const code=async(n,to)=>{
 const c=await call(n.url,"eth_getCode",[address(to),"latest"]);
 require(typeof c==="string"&&/^0x([a-f0-9]{2})*$/i.test(c));return c!=="0x";
};
async function precision(n,token){
 require(await code(n,token),"该地址没有合约代码");
 const d=Number(num(await contractCall(n,token,"0x313ce567")));
 require(d<=36,"代币精度不支持");return d;
}
export async function tokenInfo(n,token,owner){
 token=address(token);
 const d=await precision(n,token);
 const raw=await contractCall(n,token,"0x70a08231"+word(address(owner)));
 return {chain:n.chain,token,d,balance:decimal(num(raw),d)};
}
export async function portfolio(net){
 const owner=vault.account.evm,session=vault.session,n=await connect(net);
 const balance=decimal(num(await call(n.url,"eth_getBalance",[owner,"latest"])));
 const tokens=[];
 for(const t of vault.view.tokens.filter(t=>t.chain===n.chain)){
   try{tokens.push(await tokenInfo(n,t.token,owner))}catch{tokens.push({...t,balance:"读取失败"})}
 }
 require(session===vault.session,"账户已变更");
 return {...n,owner,balance,tokens,at:Date.now()};
}
export async function allowance(n,token,owner,spender,nft){
 const data=(nft?"0xe985e9c5":"0xdd62ed3e")+word(address(owner))+word(address(spender));
 const value=num(await contractCall(n,token,data));
 if(nft)return value===1n?"已授权全部 NFT":"未授权";
 return value===(1n<<256n)-1n?"无限额度":decimal(value,await precision(n,token));
}
export async function nftOwner(n,token,id,owner,multi){
 const asset=word(units(id,0));
 const r=num(await contractCall(n,token,multi?"0x00fdd58e"+word(address(owner))+asset:"0x6352211e"+asset));
 return multi?String(r):address("0x"+word(r).slice(24));
}
export async function receipt(n,hash){
 require(/^0x[0-9a-f]{64}$/i.test(hash));
 const r=await call(n.url,"eth_getTransactionReceipt",[hash]);
 if(!r)return "待确认或未知";
 require(r.transactionHash?.toLowerCase()===hash.toLowerCase());
 return (num(r.status)===1n?"成功":"失败")+" · 区块 "+num(r.blockNumber);
}
export async function quote(n,router,tokenIn,tokenOut,amount,bps){
 require(Number.isInteger(bps)&&bps>=0&&bps<=500,"滑点须在 0–500 基点之间");
 const a=address(tokenIn),b=address(tokenOut);
 const d=await precision(n,a),out=await precision(n,b);
 const data="0xd06ca61f"+word(units(amount,d))+word(64)+word(2)+word(a)+word(b);
 const raw=await contractCall(n,router,data);
 require(/^0x[\da-f]{256}$/i.test(raw)&&raw.slice(2,130)===word(32)+word(2));
 const r=num("0x"+raw.slice(-64));
 return {output:decimal(r,out),minimum:decimal(r*BigInt(10000-bps)/10000n,out)};
}
function local(n){return n.chain===31337&&loop(new URL(n.url))}
export async function preview(net,{kind,to,amount,token,fee}){
 vault.assert();vault.pending=null;
 const session=vault.session,owner=vault.account?.evm;
 const wallet=vault.view.wallets.find(x=>x.id===vault.selected?.id);
 require(owner&&wallet.type!=="watch","观察账户不能发送");
 const n=await connect(net);
 require(local(n)&&Number.isInteger(kind)&&kind>=0&&kind<=4,"只允许本机 31337 测试链");
 to=address(to);
 const receiverContract=await code(n,to);
 const similar=vault.view.activity.some(r=>r.to!==to&&r.to.slice(0,6).toLowerCase()===to.slice(0,6).toLowerCase()&&r.to.slice(-4).toLowerCase()===to.slice(-4).toLowerCase());
 let dest=to,value=0n,data="0x",unlimited=false;
 if(kind===0){
   value=units(amount);require(value>0n,"金额必须大于零");
 }else{
   dest=address(token);
   require(await code(n,dest),"目标不是合约");
   if(kind<=2){
     const d=await precision(n,dest),v=units(amount,d);
     require(kind===2||v>0n);unlimited=v===(1n<<256n)-1n;
     data=(kind===1?"0xa9059cbb":"0x095ea7b3")+word(to)+word(v);
   }else if(kind===3){
     require(amount==="0"||amount==="1","NFT 操作者授权输入 1，撤销输入 0");
     data="0xa22cb465"+word(to)+word(amount);
   }else{
     require(await nftOwner(n,dest,amount,owner,false)===owner,"不是当前 NFT 所有者");
     data="0x42842e0e"+word(owner)+word(to)+word(units(amount,0));
   }
 }
 const request={from:owner,to:dest,value:q(value),data};
 const [sim,gas,nonce,price,balance]=await Promise.all([
   call(n.url,"eth_call",[request,"pending"]),call(n.url,"eth_estimateGas",[request]),
   call(n.url,"eth_getTransactionCount",[owner,"pending"]),call(n.url,"eth_gasPrice"),
   call(n.url,"eth_getBalance",[owner,"pending"])]);
 require(sim==="0x"||((kind===1||kind===2)&&num(sim)===1n),"模拟返回失败");
 const gasLimit=num(gas)*12n/10n,cap=fee?units(fee,9):num(price)*2n+1000000000n;
 require(cap>0n&&cap<=1000000000000n&&gasLimit<=3000000n&&value+gasLimit*cap<=num(balance),"余额不足或费用超限");
 const tx=Object.freeze({to:dest,chainId:31337n,gasLimit,value,data,nonce:num(nonce),maxFeePerGas:cap,maxPriorityFeePerGas:cap<1000000000n?cap:1000000000n});
 const risk=api_risk(kind,0,unlimited,similar,receiverContract);
 require(session===vault.session,"账户已更改");
 const entry=Object.freeze({owner,to,amount,kind,chain:31337,contract:kind?dest:"",maxFee:decimal(cap*gasLimit),gas:String(gasLimit),gwei:decimal(cap,9),risk,similar,unlimited,receiverContract});
 const ticket=Object.freeze({entry,session,tx,url:n.url,expires:Date.now()+90000});
 vault.pending=ticket;return ticket;
}
export async function submit(ticket,password,confirmed,repeated){
 vault.assert();
 require(ticket&&ticket===vault.pending&&Date.now()<ticket.expires,"预览失效");
 vault.pending=null;
 const {tx,entry,url,session}=ticket;
 const permitted=()=>session===vault.session&&vault.account?.evm===entry.owner&&Date.now()<ticket.expires&&
   api_release(31337,0,loop(new URL(url)),!!vault.view,vault.view.wallets.find(x=>x.id===vault.selected.id).type==="watch",true,confirmed===true,entry.risk>=2,repeated===true);
 require(permitted(),"未授权签名");
 await connect({url,chain:31337});
 require(permitted());
 vault.authorization=tx;
 const {raw,hash}=await vault.command({op:"sign",password,tx,...vault.selected});
 require(permitted());
 await vault.command({op:"remember",value:{...entry,hash,at:Date.now()}});
 require(permitted());
 try{require((await call(url,"eth_sendRawTransaction",[raw]))===hash)}
 catch{throw Error("广播状态未知，请先核对本地交易哈希，勿重复发送")}
 return hash;
}
