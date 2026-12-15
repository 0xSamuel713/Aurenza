import {compile} from "./filters.mjs";
self.onmessage=({data:{text,id}})=>{
  try {
    const value=compile(text,id);
    self.postMessage({value},[value.binary.buffer]);
  } catch(e){self.postMessage({error:String(e.message)})}
};
