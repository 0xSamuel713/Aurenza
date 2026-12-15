import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as js from "../.build/Rush.sys.mjs";
const wasm = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL("../.build/output.wasm",import.meta.url)))).exports;
let checked=0;
function check(name,...args) {
  const lowered=args.flatMap(a=>typeof a==="bigint"?[Number(a),Number(a>>32n)]:[a]);
  const result=Number(js[name](...lowered));
  assert.equal(result, Number(wasm[name](...args)));
  checked++;
  return result;
}
for (let l=0n;l<=3n;l++) {
  assert.equal(check("api_cosmetic",l),[0,3,7,7][Number(l)]);
  assert.equal(check("api_cookies",l),l>=2n?1:5);
  assert.equal(check("api_controls",l),[1,1,7,31][Number(l)]);
  for (let s=-1n;s<=4n;s++) assert.equal(check("api_level",l,s),Number(s>=0n&&s<=3n?s:l||1n));
  for (let f=0n;f<1024n;f++) for(let t=0;t<8;t++) {
    const third=!!(t&1),doc=!!(t&2),script=!!(t&4);
    const r=check("api_decide",l,f,third,doc,script);
    if (!l || f&128n || (third&&f&512n)) assert.equal(r,0);
    else if (f&64n || (third&&f&256n)) assert.equal(r,3);
    else if (doc || f&16n || (third&&f&32n)) assert.equal(r,0);
    else if (f&1n || (third&&f&4n)) assert.equal(r,1);
    else if ((third&&f&10n)||(l>=2n&&f&2n)) assert.equal(r,2);
    else assert.equal(r,third&&script&&l===3n?4:0);
  }
}
for(let p=-1n;p<=1n;p++) for(let r=0n;r<5n;r++) for(const a of [true,false])
  assert.equal(check("api_record",p,a,r),p===0n?(a?2:0)+(r?1:0):0);
for (const a of [true,false]) for (const t of [true,false])
  assert.equal(check("api_rule",a,t),64<<(Number(a)+Number(t)*2));
for(const level of [0n,1n,2n,3n])for(const mode of [0n,1n,2n,3n]){
  assert.equal(check("api_features",mode,1857n,level),level?[0,level>=2n?95:77,255,833][Number(mode)]:0);
}
for(const flags of [0n,77n,255n,256n,512n,1023n])
  for(const kind of [0n,1n,2n,3n])for(const third of [true,false]){
    for(const pb of [-1n,0n,1n])
      assert.equal(check("api_alias",flags,third,kind,pb),Number(!!(flags&128n)&&!third&&kind!==1n&&!pb));
    for(const user of [0n,1n,2n])for(const sub of [0n,1n,2n,3n])
      for(const risk of [false,true])for(const max of [false,true]){
        let expected=0;
        if(flags&&user===1n)expected=3;
        else if(flags&&!user&&sub!==3n&&(kind!==1n||(third&&risk&&flags&64n))){
          if((third||flags&2n)&&sub===1n&&flags&1n)expected=1;
          else if((third||flags&2n)&&sub===2n&&flags&4n)expected=2;
          else if(third&&kind===2n&&(max||flags&256n))expected=4;
          else if(third&&kind===3n&&flags&512n)expected=3;
        }
        assert.equal(check("api_network",flags,user,sub,third,kind,risk,max),expected);
      }
  }
for(const mode of [1n,2n,3n])for(const flags of [0n,1n,33n,77n])
 for(const user of [0n,1n,2n])for(const sub of [0n,1n,2n,3n])
  for(const doc of [0,1])for(const third of [0,1])for(const enabled of [0,1]){
   const expect=!!(enabled&&!doc&&!third&&!user&&sub!==3n&&(flags&1n)&&(mode!==3n||(flags&32n)));
   assert.equal(check("api_video_request",mode,flags,enabled,user,sub,doc,third),Number(expect));
  }
for(let i=1n;i<=4n;i++)assert.equal(check("api_privacy",i,2048n+19n),[0,707,743,1023,19][Number(i)]);
for(let level=0n;level<=5n;level++)for(const custom of [0n,16n,707n,1023n])
  for(const keep of [0,1])for(const locked of [0,1])
    assert.equal(check("api_rtc_allowed",level,custom,keep,locked),
      Number(!locked&&level>=1n&&level<=4n&&(level===3n?keep:level!==4n||!(custom&16n))));
for(let i=-1n;i<=3n;i++)assert.equal(check("api_site_privacy",4n,i,32n),i===-1n?2:Number(i));
for(let i=0;i<16;i++)for(const pb of [-1n,0n,1n]){
  const a=!!(i&1),b=!!(i&2),c=!!(i&4),d=!!(i&8);
  assert.equal(check("api_monitor",pb,a,b,c,d),pb?0:a?(c?2:0)+(d?1:0):b&&c?4:0);
  for(let mode=0n;mode<=3n;mode++)
    assert.equal(check("api_transfer",mode,pb,a,b,c),Number(!pb&&a&&b&&(mode===1n||mode===2n&&c)));
}
for(const n of [0n,1n,15n,60n,1440n,10080n,43200n])assert.equal(check("api_expiry",n),n===1n?0:Number(n));
for(let mode=0n;mode<=4n;mode++)for(const f of [0n,1n,32n,33n,77n,255n])for(const on of [false,true]){
  assert.equal(check("api_video",mode,f,on), Number(!!(on&&(f&1n)&&(mode===1n||mode===2n||mode===3n&&f&32n))));
}
for(let mask=0;mask<128;mask++){
  const [a,b,c,d,e,f,g]=Array.from({length:7},(_,i)=>!!(mask&(1<<i)));
  assert.equal(check("api_wallet",a,b,c,d,e),a&&b&&!c?1+2*d+4*e:0);
  for(const chain of [1n,56n,31337n,11155111n])
    assert.equal(check("api_release",chain,a,b,c,d,e,f,g),Number(chain===31337n&&a&&b&&!c&&d&&e&&(!f||g)));
  for(let k=0n;k<6n;k++){
    assert.equal(check("api_rpc",k,a,b,c),!c?0:k===1n?1:!b?0:k===2n&&!a?2:a&&(k===2n||k===3n)?3:0);
    assert.equal(check("api_risk",k,a,b,c),k>4n?3:a||b||k===3n||k===0n&&c?2:k?1:0);
  }
}
for(let mask=0;mask<16;mask++){
  const [a,b,c,d]=[1,2,4,8].map(n=>!!(n&mask));
  for(let m=-1n;m<=3n;m++)for(let t=-1n;t<=3n;t++)
    assert.equal(check("api_ai_route",m,t,a,b,c,d),Number(a&&!b&&c&&!d&&m>=0&&m<=2&&t>=0&&t<=2&&(t===2n?m>0:m<2)));
  for(let k=0n;k<=7n;k++){
    assert.equal(check("api_ai_read",k,a,b,c,d),Number(k>0&&k<=6&&a&&b&&c&&d));
    assert.equal(check("api_ai_action",k,a,b,c),Number(k>0&&k<=4&&a&&b&&c));
  }
}
for(let cost=-1n;cost<=5n;cost++)for(let tokens=0n;tokens<=5n;tokens++)
  assert.equal(check("api_ai_budget",cost,3n,2n,tokens,4n),Number(cost>=0&&cost<=2&&tokens>0&&tokens<=4));
assert.equal(check("api_ai_fit",4096n,3072n,4096n),0);
assert.equal(check("api_ai_fit",8192n,2048n,4096n),1);
for(let m=-1n;m<=5n;m++)for(let i=0;i<64;i++){
 const [a,b,c,d,e,f]=Array.from({length:6},(_,j)=>Number(!!(i&(1<<j))));
 assert.equal(check("api_firewall",m,a,b,c,d,e),e?1:a?2:m<1||m>4?3:(m===2n||m===3n)&&d?4:b?0:m===3n?5:m===2n&&c?6:0);
 assert.equal(check("api_net_path",m,a,b,c,d,e,f),m===0n?0:!a||m<1||m>2?1:b||!f&&((d&&!e)||(c&&e))?2:m===1n?3:4);
}
for(const x of [-1n,0n,4n,5n,180n,181n,899n,900n]){
 for(let i=0;i<2;i++){
  assert.equal(check("api_net_log",1,i,x),Number(!i&&x>=0&&x<900));
  for(const y of [1n,5n])assert.equal(check("api_net_state",i,x,y),Number(i&&x>=0&&x<=180&&y<5));
 }
}
for(const n of [-1n,0n,29n,30n,60n,120n,240n]) for(const limit of [0n,1n,30n,60n,120n,180n])
 for(const veto of [false,true]) assert.equal(check("api_sleep",n,limit,veto),Number(!veto&&[30n,60n,120n].includes(limit)&&n>=limit));
console.log(checked,"Rush ABI and policy checks passed");
