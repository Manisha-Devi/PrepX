import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {performance} from "node:perf_hooks";
import assert from "node:assert/strict";
import {openAspirantDatabase} from "../server/aspirantDatabase.js";
import {createQuestionBankService} from "../server/questionBank.js";
const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-benchmark-"));
async function measure(label,n,fn){
 const start=performance.now();for(let i=0;i<n;i++)await fn(i);
 const total=performance.now()-start;
 return {label,iterations:n,totalMs:+total.toFixed(2),meanMs:+(total/n).toFixed(3)};
}
try{
 const db=await openAspirantDatabase(path.join(root,"aspirants"));
 const users=1000,historyPerUser=20,bankFiles=10,questionsPerFile=1000;
 await db.transact(d=>{
  for(let i=0;i<users;i++){
   const id="aspirant-"+i;
   d.users[id]={id,email:id+"@example.test",name:id};d.sessions["session-"+i]={userId:id,expiresAt:9999999999999};
   d.quizHistory[id]=Object.fromEntries(Array.from({length:historyPerUser},(_,j)=>["attempt-"+j,{score:j,questionIds:Array.from({length:10},(_,k)=>"q"+k),answers:Array(10).fill(0)}]));
  }
 });
 const dir=path.join(root,"bank");await fs.mkdir(dir);
 for(let f=0;f<bankFiles;f++)await fs.writeFile(path.join(dir,"Bank"+f+".json"),JSON.stringify(Array.from({length:questionsPerFile},(_,i)=>({questionId:"q-"+f+"-"+i,question:"Question "+f+" "+i,options:["A","B","C","D"],answer:i%4,level:i%3}))));
 const cold=createQuestionBankService({assetDirectory:dir,cacheBytes:0}),warm=createQuestionBankService({assetDirectory:dir});
 const ids=Array.from({length:100},(_,i)=>"q-"+(i%bankFiles)+"-"+i);
 const baseline=await cold.lookupQuestions(ids),optimized=await warm.lookupQuestions(ids);
 assert.deepEqual(optimized,baseline);assert.ok(optimized.every(Boolean));
 await db.findUserByEmail("aspirant-0@example.test");
 const results=[];
 results.push(await measure("full database clone + session/user lookup",50,async i=>{const d=await db.read();assert.ok(d.users[d.sessions["session-"+i].userId]);}));
 results.push(await measure("scoped session + user lookup",50,async i=>assert.ok((await db.readSession("session-"+i)).user)));
 results.push(await measure("full database clone + email scan",50,async i=>assert.ok(Object.values((await db.read()).users).find(u=>u.email==="aspirant-"+i+"@example.test"))));
 results.push(await measure("indexed email lookup",50,async i=>assert.ok(await db.findUserByEmail("aspirant-"+i+"@example.test"))));
 results.push(await measure("uncached question lookup (100 IDs)",10,async()=>assert.deepEqual(await cold.lookupQuestions(ids),baseline)));
 results.push(await measure("warm cached question lookup (100 IDs)",10,async()=>assert.deepEqual(await warm.lookupQuestions(ids),baseline)));
 results.push(await measure("serialized durable LowDB transaction",5,i=>db.transact(d=>{d.settings["aspirant-0"]={dark:i%2===0};})));
 console.log("PHASE5_BENCHMARK "+JSON.stringify({users,historyPerUser,bankFiles,questionsPerFile,results,uncached:cold.cacheStats(),cached:warm.cacheStats()}));
}finally{await fs.rm(root,{recursive:true,force:true});}
