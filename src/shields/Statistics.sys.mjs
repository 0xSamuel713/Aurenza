// SPDX-License-Identifier: MPL-2.0
import {setTimeout} from "resource://gre/modules/Timer.sys.mjs";
import {AsyncShutdown} from "resource://gre/modules/AsyncShutdown.sys.mjs";
const path=()=>PathUtils.join(PathUtils.profileDir,"serein-statistics-v2.json");
export function dateKey(d=new Date()){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")}
function empty(){return {total:0,ads:0,trackers:0,manual:0,scripts:0,bytes:0,ms:0,samples:0,cookies:0,fingerprints:0,stripped:0,playerResponses:0,adCards:0}}
function sum(a,b){for(const k of Object.keys(a))a[k]+=Number(b[k])||0;return a}
const group=["","ads","trackers","manual","manual"];
export const Stats={
  days:new Map(),sites:new Map(),calibration:new Map(),all:empty(),pending:Promise.resolve(),timer:null,
  init(){
    this.ready=this.restore();
    AsyncShutdown.profileBeforeChange.addBlocker("Aurenza: flush local totals",()=>this.flush());
  },
  async restore(){
    try{
      if(!await IOUtils.exists(path()))return;
      const data=await IOUtils.readJSON(path());
      if(this.cleared)return;
      sum(this.all,data.all);
      for(const name of ["days","sites"])for(const [k,v] of data[name])
        this[name].set(k,sum(this[name].get(k)||empty(),v));
    }catch(e){this.error="统计文件读取失败"}
  },
  flush(){
    this.pending=this.pending.catch(()=>{}).then(async()=>{
      await this.ready;
      const file=path();
      await IOUtils.writeJSON(file,{days:[...this.days],sites:[...this.sites],all:this.all},{tmpPath:file+".tmp"});
    }).catch(()=>{this.error="统计文件写入失败"});
    return this.pending;
  },
  site(host){return this.sites.get(host)||empty()},
  period(num){
    const data=empty(),d=new Date();
    for(let i=0;i<num;i++,d.setDate(d.getDate()-1))sum(data,this.days.get(dateKey(d))||{});
    return data;
  },
  observe(ch,type){
    try{
      const size=Number(ch.transferSize);
      const t=ch.QueryInterface(Ci.nsITimedChannel);
      const ms=(t.responseEndTime-t.requestStartTime)/1000;
      if(!(size>0&&size<=16777216&&ms>0&&ms<60000))return;
      const a=this.calibration.get(type)||[0,0,0];
      if(a[0]>=200)return;
      a[0]++;a[1]+=size;a[2]+=ms;this.calibration.set(type,a);
    }catch{}
  },
  protection(kind,site=null,count=1){
    const day=dateKey(),today=this.days.get(day)||empty();
    if(site){
      const row=this.site(site);row[kind]+=count;this.sites.set(site,row);
      if(this.sites.size>1500)this.sites.delete(this.sites.keys().next().value);
    }
    today[kind]+=count;this.all[kind]+=count;this.days.set(day,today);
    if(this.days.size>93)this.days.delete([...this.days.keys()].sort()[0]);
    if(!this.timer)this.timer=setTimeout(()=>{this.timer=null;this.flush()},2500);
  },
  record(host,reason,type){
    const day=dateKey(),change=empty();
    change.total=1;change[group[reason]]=1;if(type==="script")change.scripts=1;
    const a=this.calibration.get(type);
    if(a&&a[0]>=5){change.bytes=Math.round(a[1]/a[0]);change.ms=Math.round(a[2]/a[0]);change.samples=1}
    sum(this.all,change);
    this.days.set(day,sum(this.days.get(day)||empty(),change));
    this.sites.set(host,sum(this.site(host),change));
    if(this.days.size>93)this.days.delete([...this.days.keys()].sort()[0]);
    if(this.sites.size>1500)this.sites.delete(this.sites.keys().next().value);
    if(!this.timer)this.timer=setTimeout(()=>{this.timer=null;this.flush()},2500);
  },
  clear(){
    this.cleared=true;this.days.clear();this.sites.clear();this.calibration.clear();this.all=empty();return this.flush()
  }
};
