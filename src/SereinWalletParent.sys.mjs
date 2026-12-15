// SPDX-License-Identifier: MPL-2.0
import {Wallet} from "resource:///modules/Wallet.sys.mjs";
export class SereinWalletParent extends JSWindowActorParent {
 didDestroy(){Wallet.clients.delete(this)}
 receiveMessage({name,data}){
  try{
    if(name==="Request"&&typeof data==="string"&&data.length<50){
      const result=Wallet.request(this,data);
      if(data==="ready"&&result.value)Wallet.clients.add(this);
      return result;
    }
  }catch{}
  return {error:4100};
 }
}
