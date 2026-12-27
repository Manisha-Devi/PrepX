import fs from "node:fs/promises";
import {readRegular} from "./protectedBackup.js";
// Byte budget includes UTF-16 data URI storage conservatively; original files remain untouched.
export function createImageCache({maxBytes=8*1024*1024,maxEntries=128}={}){
 if(![maxBytes,maxEntries].every(v=>Number.isSafeInteger(v)&&v>=0))throw Error("Invalid image cache limits");
 const entries=new Map(),stats={hits:0,misses:0,reads:0,evictions:0};
 let bytes=0;
 const version=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(":");
 function remove(key){const old=entries.get(key);if(old){bytes-=old.cost;entries.delete(key);}}
 async function read(file,mime){
  let s;
  try{s=await fs.lstat(file,{bigint:true});}catch(e){remove(file);throw e;}
  if(!s.isFile()||s.nlink!==1n){remove(file);throw Error("Unsafe image resource");}
  const stamp=version(s),old=entries.get(file);
  if(old?.stamp===stamp&&old.mime===mime){stats.hits++;entries.delete(file);entries.set(file,old);return old.data;}
  remove(file);stats.misses++;
  const buffer=await readRegular(file);stats.reads++;
  const after=await fs.lstat(file,{bigint:true});
  if(!after.isFile()||after.nlink!==1n||version(after)!==stamp)throw Error("Image changed during read. Retry.");
  const data="data:"+mime+";base64,"+buffer.toString("base64"),cost=2*(data.length+file.length+stamp.length);
  if(maxEntries&&cost<=maxBytes){
   while(entries.size&&(entries.size>=maxEntries||bytes+cost>maxBytes)){remove(entries.keys().next().value);stats.evictions++;}
   entries.set(file,{stamp,mime,data,cost});bytes+=cost;
  }
  return data;
 }
 return {read,stats:()=>({...stats,entries:entries.size,estimatedStringBytes:bytes}),clear:()=>{entries.clear();bytes=0;}};
}
