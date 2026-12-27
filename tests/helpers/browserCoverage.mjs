import assert from "node:assert/strict";
function executedRanges(entry){
 const events=[];
 for(const fn of entry.functions){
  for(const range of fn.ranges){
   const {startOffset:start,endOffset:end,count}=range;
   assert.ok(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end<=entry.source.length&&start<=end&&Number.isFinite(count)&&count>=0,"Invalid V8 coverage range");
   if(start===end)continue;
   const r={start,end,count};
   events.push({position:start,add:true,r},{position:end,add:false,r});
  }
 }
 events.sort((a,b)=>a.position-b.position||Number(a.add)-Number(b.add));
 const active=new Set(),out=[];
 let previous=0;
 for(const event of events){
  if(event.position>previous&&active.size){
   // V8 ranges nest; the most specific range overrides a broader function.
   let specific=null;
   for(const r of active)if(!specific||r.end-r.start<specific.end-specific.start||(r.end-r.start===specific.end-specific.start&&r.count>specific.count))specific=r;
   if(specific.count>0)out.push([previous,event.position]);
  }
  if(event.add)active.add(event.r);else active.delete(event.r);
  previous=event.position;
 }
 return out;
}
export function summarizeBrowserCoverage(entries,origin){
 const scripts=new Map();
 for(const entry of entries){
  if(!entry.url.startsWith(origin+"/assets/")||!entry.url.endsWith(".js"))continue;
  if(typeof entry.source!=="string"||!Array.isArray(entry.functions))throw Error("Missing V8 source or function coverage");
  let record=scripts.get(entry.url);
  if(!record){record={source:entry.source,ranges:[]};scripts.set(entry.url,record);}
  assert.equal(record.source,entry.source,"Content-hashed asset changed during test");
  record.ranges.push(...executedRanges(entry));
 }
 const files=[...scripts].map(([url,record])=>{
  const ranges=record.ranges.sort((a,b)=>a[0]-b[0]),generatedChars=record.source.length;
  let end=0,executedChars=0;
  for(const [start,nextEnd] of ranges){executedChars+=Math.max(0,nextEnd-Math.max(end,start));end=Math.max(end,nextEnd);}
  return {file:new URL(url).pathname,generatedChars,executedChars};
 });
 const generatedChars=files.reduce((n,e)=>n+e.generatedChars,0),executedChars=files.reduce((n,e)=>n+e.executedChars,0);
 return {scope:"Chromium generated JavaScript execution range coverage, integrated journey only; not source-line coverage",files,generatedChars,executedChars,percent:generatedChars?+(executedChars/generatedChars*100).toFixed(2):0};
}
