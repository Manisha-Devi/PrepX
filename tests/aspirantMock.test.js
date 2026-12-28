import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import {createAspirantAuthRouter} from "../server/aspirantAuth.js";
test("mock deadline, section locks, isolation and idempotent scoring",async()=>{
 let data=Object.fromEntries(["users","sessions","settings","quizHistory","questionProgress","bookmarks","wrongQuestions","revision","activeExams","dailyActivity","sync"].map(k=>[k,{}]));
 const db={read:async()=>structuredClone(data),transact:async fn=>{const draft=structuredClone(data);const result=await fn(draft);data=draft;return result;}};
 const lookupQuestions=async(ids,images=false)=>{const questions=ids.map(questionId=>({questionId,options:["A","B"],answer:0,question:"Test",subject:"Math",topic:"Numbers",level:0}));return images?{questions,fileImageMap:{}}:questions;};
 const app=express();app.set("trust proxy","loopback"); // Local test-only proxy simulates independent clients.
 app.use(express.json());app.use("/auth",createAspirantAuthRouter(db,{lookupQuestions}));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/auth/";
 const request=(path,body,token,clientIp)=>fetch(base+path,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",...(clientIp?{"X-Forwarded-For":clientIp}:{}),...(token?{Authorization:"Bearer "+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
  let client=0;
  const register=async email=>{const r=await request("register",{name:"Aspirant",email,password:"long-test-password"},undefined,"192.0.2."+(++client));assert.equal(r.status,201);return r.json();};
  const a=await register("a@example.com"),b=await register("b@example.com");
  const config={questionIds:["q1","q2"],optionOrders:[[0,1],[0,1]],duration:2,marks:1,penalty:.25,pattern:"Custom",review:true,sections:[{count:1,minutes:1},{count:1,minutes:1}]};
  assert.equal((await request("mock-start",{...config,sections:[{count:2,minutes:1}]},a.token)).status,400);
  // Custom card values must be accepted and validated by the scoring server.
  for(const invalid of [{marks:0},{marks:1001},{marks:.1},{penalty:-.25},{penalty:10.25},{marks:"1"}]){
   assert.equal((await request("mock-start",{...config,...invalid},a.token)).status,400);
  }
  const c=await register("c@example.com");
  const custom=await request("mock-start",{...config,marks:1.75,penalty:.75},c.token);
  assert.equal(custom.status,200);
  const customProgress=(await custom.json()).progress;
  assert.equal(customProgress.mock.marks,1.75);assert.equal(customProgress.mock.penalty,.75);
  const customResult=await request("mock-progress",{attemptId:customProgress.attemptId,version:0,answers:[0,null],reviewFlags:[false,false],currentIndex:0,submit:true},c.token);
  assert.equal(customResult.status,200);
  const customRecord=(await customResult.json()).record;
  assert.equal(customRecord.maxMarks,3.5);assert.equal(customRecord.marks,1.75);
  const start=await request("mock-start",config,a.token);assert.equal(start.status,200);
  const {progress}=await start.json();assert.equal(progress.answerKey,undefined);
  const attemptId=progress.attemptId;
  const snapshot={attemptId,version:0,answers:[0,0],reviewFlags:[true,true],currentIndex:0,submit:false};
  assert.equal((await request("mock-progress",snapshot,b.token)).status,409);
  const first=await request("mock-progress",snapshot,a.token);assert.equal(first.status,200);
  assert.deepEqual((await first.json()).progress.answers,[0,null]);
  assert.equal((await request("mock-progress",snapshot,a.token)).status,409);
  assert.equal((await request("mock-resume/"+attemptId,undefined,b.token)).status,404);
  const resumed=await (await request("mock-resume/"+attemptId,undefined,a.token)).json();
  assert.deepEqual(resumed.progress.answers,[0,null]);assert.equal(resumed.progress.version,1);
  assert.equal(resumed.progress.deadline,progress.deadline);assert.equal(resumed.progress.answerKey,undefined);
  const owner=a.user.id;
  data.activeExams[owner][attemptId].startedAt=Date.now()-65000;
  data.activeExams[owner][attemptId].deadline=data.activeExams[owner][attemptId].startedAt+120000;
  const section=await (await request("mock-resume/"+attemptId,undefined,a.token)).json();assert.equal(section.progress.currentIndex,1);
  const finished=await request("mock-progress",{...snapshot,version:1,answers:[1,1],currentIndex:1,submit:true},a.token);assert.equal(finished.status,200);
  const {record}=await finished.json();assert.deepEqual(record.answers,[0,1]);assert.equal(record.marks,.75);assert.equal(record.scorePercent,37.5);assert.deepEqual(record.breakdown,[{subject:"Math",topic:"Numbers",total:2,correct:1,wrong:1,skipped:0}]);assert.deepEqual(record.difficulty,[{level:"Easy",total:2,correct:1,wrong:1,skipped:0}]);
  assert.equal((await request("mock-progress",{...snapshot,version:1,submit:true},a.token)).status,200);
  const practice=await request("weak-topic-practice",{topics:[{subject:"Math",topic:"Numbers"}],mode:"mock",days:7},a.token);assert.equal(practice.status,200);assert.equal((await practice.json()).questions.length,2);
  assert.equal((await request("weak-topic-practice",{topics:[{subject:"Math",topic:"Numbers"}],mode:"mock",days:7},b.token)).status,404);
  const second=(await (await request("mock-start",config,a.token)).json()).progress;
  data.activeExams[owner][second.attemptId].startedAt=Date.now()-121000;
  data.activeExams[owner][second.attemptId].deadline=data.activeExams[owner][second.attemptId].startedAt+120000;
  const expired=await (await request("mock-resume/"+second.attemptId,undefined,a.token)).json();assert.equal(expired.record.skipped,2);assert.equal(expired.progress,undefined);
  // Separate account: manual switch pauses time; expired sections reject writes and navigation.
  const d=await register("switch@example.com");
  const switched=(await (await request("mock-start",{...config,sectionTiming:"switchable"},d.token)).json()).progress;
  const p=data.activeExams[d.user.id][switched.attemptId];
  p.mock.sectionClock.since=Date.now()-20000;
  const payload={attemptId:p.attemptId,version:0,answers:[0,null],reviewFlags:[true,false],currentIndex:1,sourceSection:0,switchSection:true,submit:false};
  const move=await request("mock-progress",payload,d.token);assert.equal(move.status,200);
  const moved=(await move.json()).progress;assert.equal(moved.mock.sectionClock.active,1);assert.ok(moved.mock.sectionClock.remainingMs[0]<=40000&&moved.mock.sectionClock.remainingMs[0]>0);assert.deepEqual(moved.answers,[0,null]);
  data.activeExams[d.user.id][p.attemptId].mock.sectionClock.since=Date.now()-61000;
  const locked=await request("mock-progress",{...payload,version:1,currentIndex:1,answers:[1,1],sourceSection:1},d.token);assert.equal(locked.status,200);
  const frozen=(await locked.json()).progress;assert.equal(frozen.mock.sectionClock.active,0);assert.equal(frozen.mock.sectionClock.remainingMs[1],0);assert.equal(frozen.currentIndex,0);assert.deepEqual(frozen.answers,[0,null]);
  const blocked=await request("mock-progress",{...payload,version:2,sourceSection:0,answers:[0,1],currentIndex:1},d.token);assert.equal(blocked.status,200);
  const blockedProgress=(await blocked.json()).progress;assert.equal(blockedProgress.currentIndex,0);assert.deepEqual(blockedProgress.answers,[0,null]);
  // Click a section tab in a fixed-window attempt, then return to the paused section.
  const e=await register("legacy-switch@example.com");
  const legacy=(await (await request("mock-start",config,e.token)).json()).progress;
  const legacyStored=data.activeExams[e.user.id][legacy.attemptId];
  legacyStored.startedAt=Date.now()-15000;legacyStored.deadline=legacyStored.startedAt+120000;
  const click={attemptId:legacy.attemptId,version:0,answers:[0,null],reviewFlags:[true,false],currentIndex:1,sourceSection:0,switchSection:true,submit:false};
  const movedLegacy=await request("mock-progress",click,e.token);assert.equal(movedLegacy.status,200);
  const lp=(await movedLegacy.json()).progress;
  assert.equal(lp.currentIndex,1);assert.equal(lp.mock.sectionClock.active,1);assert.ok(lp.mock.sectionClock.remainingMs[0]>0&&lp.mock.sectionClock.remainingMs[0]<=45000);assert.equal(lp.answers[0],0);
  const back=await request("mock-progress",{...click,version:1,currentIndex:0,sourceSection:1,answers:[1,0]},e.token);assert.equal(back.status,200);
  const bp=(await back.json()).progress;assert.equal(bp.mock.sectionClock.active,0);assert.equal(bp.mock.sectionClock.remainingMs[0],lp.mock.sectionClock.remainingMs[0]);assert.deepEqual(bp.answers,[0,0]);
  const f=await register("pause@example.com");
  const pa=(await (await request("mock-start",{...config,sectionTiming:"switchable"},f.token)).json()).progress;
  const pp=await request("mock-progress",{attemptId:pa.attemptId,version:0,answers:[0,null],reviewFlags:[true,false],currentIndex:0,sourceSection:0,pause:true,submit:false},f.token);
  assert.equal(pp.status,200);const paused=(await pp.json()).progress;assert.ok(paused.pausedAt);assert.ok(paused.remainingMs>0);assert.deepEqual(paused.answers,[0,null]);
  const stored=data.activeExams[f.user.id][pa.attemptId];stored.pausedAt-=180000;stored.startedAt-=180000;stored.deadline-=180000;stored.mock.sectionClock.since-=180000;
  const savedStudy=await (await request("study",undefined,f.token)).json();assert.equal(savedStudy.activeExams[0].remainingMs,paused.remainingMs);
  const resumedPause=await (await request("mock-resume/"+pa.attemptId,undefined,f.token)).json();
  assert.equal(resumedPause.progress.pausedAt,undefined);assert.equal(resumedPause.progress.version,paused.version+1);assert.ok(Math.abs(resumedPause.progress.deadline-resumedPause.serverNow-paused.remainingMs)<1000);assert.deepEqual(resumedPause.progress.answers,[0,null]);
  const study=await (await request("study",undefined,a.token)).json();
  assert.equal(study.activeExams.length,0);assert.equal(study.history.length,2);
  assert.equal(study.history.find(r=>r.attemptId===second.attemptId).skipped,2);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
