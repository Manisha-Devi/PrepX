import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {once} from "node:events";
import {performance} from "node:perf_hooks";
import {openAspirantDatabase} from "../server/aspirantDatabase.js";
import {createAspirantAuthRouter} from "../server/aspirantAuth.js";
import {createQuestionBankService} from "../server/questionBank.js";
import {createApiApp} from "../server/apiApp.js";
import {digestSessionToken} from "../server/aspirantSecurity.js";
import {restoreEncryptedBackup} from "../server/dataProtection.js";
const key="ab".repeat(32),users=24;
async function fixture(fn){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-advanced-"));
 let server;
 try{
  const dir=path.join(root,"aspirant"),bankDir=path.join(root,"bank"),resources=path.join(root,"resources");
  await fs.mkdir(bankDir);await fs.mkdir(resources);
  const bank=createQuestionBankService({assetDirectory:bankDir,resourceDirectory:resources});
  const imported=await bank.importUploadedFiles([{filename:"Math",questions:Array.from({length:6},(_,i)=>({question:"Fixture "+i,options:["A","B","C","D"],answer:i%4,level:i%3,subject:"Math",topic:"Numbers"})),metadata:{title:"Mathematics",index:["Mathematics","Arithmetic","Number System"],exams:["JKSSB JA"]}}]);
  assert.equal(imported.imported,1);
  const db=await openAspirantDatabase(dir,{key});
  const tokens=Array.from({length:users},(_,i)=>(i+1).toString(16).padStart(64,"0"));
  await db.transact(d=>{for(let i=0;i<users;i++){const id="u"+i;d.users[id]={id,name:"Test "+i,email:id+"@example.test"};d.sessions[digestSessionToken(tokens[i])]={userId:id,expiresAt:Date.now()+3600000};}});
  const app=createApiApp({questionBank:bank,aspirantRouter:createAspirantAuthRouter(db,{lookupQuestions:bank.lookupQuestions}),backupHandler:(_q,res)=>res.sendStatus(401),env:{CORS_ORIGINS:"https://quiz.example"}});
  server=app.listen(0,"127.0.0.1");await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port+"/api/";
  const request=async(route,body,token,headers={})=>{
   const response=await fetch(base+route,{method:body===undefined?"GET":"POST",headers:{...(body===undefined?{}:{"Content-Type":"application/json"}),...(token?{Authorization:"Bearer "+token}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
   return {status:response.status,headers:response.headers,body:response.headers.get("content-type")?.includes("application/json")?await response.json():await response.text()};
  };
  const selected=await request("question-bank/select",{files:[{filename:"Math",mode:"range",startIndex:1,endIndex:6}]});
  assert.equal(selected.status,200);assert.equal(selected.body.questions.length,6);
  await fn({db,dir,root,request,tokens,questions:selected.body.questions});
 }finally{if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}await fs.rm(root,{recursive:true,force:true});}
}
const percentile=(a,p)=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1];
test("24 concurrent aspirant lifecycles, duplicate writes, isolation and durable stress",()=>fixture(async({db,dir,root,request,tokens,questions})=>{
 const times=[];let requests=0;
 const hit=async(...args)=>{const start=performance.now();const result=await request(...args);times.push(performance.now()-start);requests++;assert.equal(result.status,200,JSON.stringify(result.body));return result.body;};
 const begin=performance.now();
 await Promise.all(tokens.map(async(token,i)=>{
  const id="attempt-"+i,questionIds=questions.map(q=>q.questionId),optionOrders=questions.map(()=>[2,0,3,1]);
  const answers=questions.map((q,j)=>j===0?null:j===1?(optionOrders[j].indexOf(q.answer)+1)%4:optionOrders[j].indexOf(q.answer));
  const snapshot={attemptId:id,questionIds,optionOrders,answers,currentIndex:2,version:0,mutationId:"write-"+i};
  const [first,duplicate]=await Promise.all([hit("auth/practice-progress",snapshot,token),hit("auth/practice-progress",snapshot,token)]);
  assert.deepEqual(first.progress,duplicate.progress);assert.equal(first.progress.version,1);
  const [finished,replay]=await Promise.all([hit("auth/complete-practice",{attemptId:id,version:1},token),hit("auth/complete-practice",{attemptId:id,version:1},token)]);
  assert.deepEqual(finished.record,replay.record);
  assert.deepEqual([finished.record.correct,finished.record.wrong,finished.record.skipped],[4,1,1]);
  assert.equal(finished.record.scoreVerified,true);
  const study=await hit("auth/study?view=summary",undefined,token);
  assert.equal(study.historyPage.total,1);assert.equal(study.history[0].attemptId,id);
  const other=await hit("auth/practice-status/attempt-"+((i+1)%users),undefined,token);assert.equal(other.record,null);assert.equal(other.progress,null);
 }));
 const elapsed=performance.now()-begin;
 // Real durable write queue, including rejected transactions and encrypted snapshots.
 const operations=Array.from({length:80},(_,i)=>db.transact(async d=>{
  const count=d.dailyActivity.stress||0;
  await Promise.resolve();
  if(i%10===0)throw Error("Intentional rollback");
  d.dailyActivity.stress=count+1;
 }));
 const backupTask=db.backup();
 const results=await Promise.allSettled(operations);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,72);
 assert.equal((await db.read()).dailyActivity.stress,72);
 const restored=path.join(root,"restored");
 await restoreEncryptedBackup({source:await backupTask,destination:restored,kind:"aspirants",key});
 const reopened=await openAspirantDatabase(dir,{key}),copy=await openAspirantDatabase(restored,{key});
 for(const data of [await reopened.read(),await copy.read()]){
  assert.equal(data.dailyActivity.stress,72);
  assert.equal(Object.keys(data.quizHistory).length,users);
  assert.equal(Object.values(data.quizHistory).flatMap(Object.values).length,users);
  assert.equal(Object.values(data.activeExams).flatMap(Object.values).length,0);
 }
 console.log("PHASE10_LOAD "+JSON.stringify({concurrentAspirants:users,requests,elapsedMs:+elapsed.toFixed(2),requestsPerSecond:+(requests/(elapsed/1000)).toFixed(2),p50Ms:+percentile(times,.5).toFixed(2),p95Ms:+percentile(times,.95).toFixed(2),p99Ms:+percentile(times,.99).toFixed(2),successfulWrites:72,rolledBackWrites:8}));
}));
test("real LowDB switchable timer boundaries, canonical scoring, stale-device and cross-mode security",()=>fixture(async({db,request,tokens,questions})=>{
 const token=tokens[0],ids=questions.map(q=>q.questionId),orders=questions.map(()=>[2,0,3,1]),correct=questions.map((q,i)=>orders[i].indexOf(q.answer));
 const start=await request("auth/mock-start",{questionIds:ids,optionOrders:orders,duration:2,marks:1.5,penalty:.25,pattern:"Custom",review:true,sections:[{count:3,minutes:1},{count:3,minutes:1}],sectionTiming:"switchable"},token);
 assert.equal(start.status,200);const p=start.body.progress,id=p.attemptId;assert.equal(p.answerKey,undefined);
 await db.transact(d=>{d.activeExams.u0[id].mock.sectionClock.since=Date.now()-15000;});
 const snap={attemptId:id,version:0,answers:correct,reviewFlags:ids.map(()=>true),currentIndex:3,sourceSection:0,switchSection:true,submit:false};
 const first=await request("auth/mock-progress",snap,token);assert.equal(first.status,200);
 const moved=first.body.progress;assert.equal(moved.mock.sectionClock.active,1);assert.ok(moved.mock.sectionClock.remainingMs[0]<=45000&&moved.mock.sectionClock.remainingMs[0]>40000);
 assert.deepEqual(moved.answers,[...correct.slice(0,3),null,null,null]);
 assert.equal((await request("auth/mock-progress",snap,token)).status,409);
 assert.equal((await request("auth/mock-resume/"+id,undefined,tokens[1])).status,404);
 await db.transact(d=>{d.activeExams.u0[id].mock.sectionClock.since=Date.now()-61000;});
 const lock=await request("auth/mock-progress",{...snap,version:1,sourceSection:1},token);assert.equal(lock.status,200);
 assert.equal(lock.body.progress.mock.sectionClock.remainingMs[1],0);assert.equal(lock.body.progress.mock.sectionClock.active,0);
 assert.deepEqual(lock.body.progress.answers,moved.answers);
 const pause=await request("auth/mock-progress",{...snap,version:2,sourceSection:0,currentIndex:0,switchSection:false,pause:true},token);assert.equal(pause.status,200);const paused=pause.body.progress;
 assert.ok(paused.pausedAt);const study=await request("auth/study",undefined,token);assert.equal(study.body.activeExams[0].remainingMs,paused.remainingMs);assert.equal(study.body.activeExams[0].answerKey,undefined);
 const resume=await request("auth/mock-resume/"+id,undefined,token);assert.equal(resume.status,200);assert.ok(Math.abs(resume.body.progress.deadline-resume.body.serverNow-paused.remainingMs)<1000);
 const answers=[correct[0],(correct[1]+1)%4,null,...correct.slice(3)];
 const finish=await request("auth/mock-progress",{...snap,version:resume.body.progress.version,sourceSection:0,currentIndex:0,switchSection:false,answers,submit:true},token);
 assert.equal(finish.status,200);const record=finish.body.record;assert.deepEqual([record.correct,record.wrong,record.skipped,record.marks,record.maxMarks],[1,1,4,1.25,9]);assert.equal(record.answerKey,undefined);
 const duplicate=await request("auth/mock-progress",{...snap,submit:true},token);assert.deepEqual(duplicate.body.record,record);
 assert.equal((await request("auth/complete-practice",{attemptId:id,version:1},token)).status,409);
 assert.equal((await request("auth/practice-status/"+id,undefined,token)).body.record,null);
 const unauthorized=await request("question-bank/import",{files:[]},token);assert.equal(unauthorized.status,503);
 assert.equal((await request("auth/study",undefined,null)).status,401);
}));
