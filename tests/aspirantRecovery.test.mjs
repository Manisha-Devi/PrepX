import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
test("Lost progress response recovers only exact snapshot; conflicts retain pending records",async()=>{
 const data=new Map(),token="cookie:"+"a".repeat(64);
 const storage={getItem:()=>token};
 Object.defineProperty(globalThis,"sessionStorage",{value:storage,configurable:true});
 Object.defineProperty(globalThis,"localStorage",{value:storage,configurable:true});
 globalThis.__recoveryData={setExamData:async(k,v)=>{data.set(k,v);return true;},deleteExamData:async k=>{data.delete(k);return true;},getExamData:async k=>data.get(k)};
 const raw=await fs.readFile(new URL("../src/services/aspirantStudyApi.js",import.meta.url),"utf8");
 const source=raw.replace('import dataManager from "../utils/dataManager";','const dataManager=globalThis.__recoveryData;').replace('import.meta.env.VITE_API_BASE_URL','"https://test.invalid"');
 const {createProgressSync,samePracticeSnapshot}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
 const realFetch=globalThis.fetch;
 const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
 try{
  let remote,posts=0;
  globalThis.fetch=async(url,opts)=>{
   if(url.endsWith("/practice-progress")){
    posts++;const body=JSON.parse(opts.body);
    if(posts===1){remote={...body,mode:"practice",version:1};throw new Error("Connection dropped after commit");}
    return response({error:"Conflict"},409);
   }
   if(url.includes("/practice-status/"))return response({record:null,progress:remote});
   if(url.endsWith("/study"))return response({history:[],activeExams:[remote]});
   throw Error("Unexpected request");
  };
  const sync=createProgressSync("a",["q1"],0,[[0,1]]);
  await assert.rejects(sync.save([0],0,[false],[false],[null]),/Connection dropped/);
  assert.equal(data.size,1);
  const recovered=await sync.save([0],0,[false],[false],[null]);
  assert.equal(recovered.version,1);assert.equal(data.size,0);
  assert.equal(samePracticeSnapshot(remote,{...remote,answers:[1]}),false);
  assert.equal(samePracticeSnapshot(remote,{...remote,fiftyFiftyFlags:[true]}),false);
  const conflict=createProgressSync("a",["q1"],0,[[0,1]]);
  await assert.rejects(conflict.save([1],0,[false],[false],[null]),/conflict/i);
  assert.equal(data.size,1);
  assert.deepEqual([...data.values()][0].answers,[1]);
 }finally{globalThis.fetch=realFetch;delete globalThis.__recoveryData;}
});

test("secure cookie login stores only a marker and retains legacy recovery fingerprint",async()=>{
 const key="prepx.aspirant.session",legacy="b".repeat(64),store=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
 const local=store(),session=store();local.setItem("vidyaneer.student.session",legacy);
 Object.defineProperty(globalThis,"localStorage",{value:local,configurable:true});Object.defineProperty(globalThis,"sessionStorage",{value:session,configurable:true});Object.defineProperty(globalThis,"navigator",{value:{onLine:true},configurable:true});
 globalThis.__recoveryData={};const raw=await fs.readFile(new URL("../src/services/aspirantStudyApi.js",import.meta.url),"utf8");
 const source=raw.replace('import dataManager from "../utils/dataManager";','const dataManager=globalThis.__recoveryData;');
 const api=await import("data:text/javascript;base64,"+Buffer.from(source+"\n// migration test").toString("base64"));
 const original=await api.sessionFingerprint(legacy),realFetch=globalThis.fetch;let upgraded=false;
 const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
 try{
 globalThis.fetch=async(url,opts)=>{
  assert.equal(opts.credentials,"same-origin");assert.equal(opts.headers["X-VN-Client"],"cookie");
  if(url.endsWith("/session-cookie")){assert.equal(opts.headers.Authorization,"Bearer "+legacy);upgraded=true;return response({sessionId:original});}
  assert.equal(opts.headers.Authorization,undefined);assert.equal(opts.headers["X-VN-Session"],original);
  return upgraded?response({user:{id:"aspirant"}}):response({error:"Login required"},401);
 };
 await api.migrateAspirantSession();assert.equal(local.getItem(key),"cookie:"+original);assert.equal(session.getItem(key),null);assert.equal(local.getItem("vidyaneer.student.session"),null);
 assert.equal(await api.sessionFingerprint(),original);assert.equal((await api.studyRequest("me")).user.id,"aspirant");
 }finally{globalThis.fetch=realFetch;delete globalThis.__recoveryData;}
});

test("offline newer answers survive lost acknowledgement, duplicate completion and session changes",async()=>{
 const data=new Map(),owner="cookie:"+"c".repeat(64);let token=owner,online=true,remote=null,record=null,dropProgress=true,dropComplete=true,posts=0,completions=0;
 const storage={getItem:()=>token};Object.defineProperty(globalThis,"sessionStorage",{value:storage,configurable:true});Object.defineProperty(globalThis,"localStorage",{value:storage,configurable:true});
 Object.defineProperty(globalThis,"navigator",{value:{get onLine(){return online;}},configurable:true});
 globalThis.__recoveryData={setExamData:async(k,v)=>{data.set(k,structuredClone(v));return true;},deleteExamData:async k=>{data.delete(k);return true;},getExamData:async k=>structuredClone(data.get(k))};
 const raw=await fs.readFile(new URL("../src/services/aspirantStudyApi.js",import.meta.url),"utf8"),source=raw.replace('import dataManager from "../utils/dataManager";','const dataManager=globalThis.__recoveryData;');
 const api=await import("data:text/javascript;base64,"+Buffer.from(source+"\n// phase 9 network test").toString("base64"));
 const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}}),realFetch=globalThis.fetch;
 try{
  globalThis.fetch=async(url,opts)=>{
   assert.equal(online,true);assert.equal(token,owner);
   if(url.includes("/practice-status/"))return response({record,progress:remote});
   const body=JSON.parse(opts.body);
   if(url.endsWith("/practice-progress")){
    posts++;
    if(remote?.lastMutationId===body.mutationId)return response({progress:remote});
    if(body.version!==(remote?.version||0))return response({error:"Conflict"},409);
    remote={...body,mode:"practice",version:body.version+1,lastMutationId:body.mutationId};
    if(dropProgress){dropProgress=false;throw Error("Lost progress response");}
    return response({progress:remote});
   }
   if(url.endsWith("/complete-practice")){
    if(!record){assert.equal(body.version,remote.version);completions++;record={...remote,mode:"practice",completedAt:Date.now()};remote=null;}
    if(dropComplete){dropComplete=false;throw Error("Lost completion response");}
    return response({record});
   }
   throw Error("Unexpected request");
  };
  const sync=api.createProgressSync("attempt",["q1"],0,[[0,1]]);
  await assert.rejects(sync.save([0],0,[false],[false],[null]),/Lost progress/);
  online=false;await assert.rejects(sync.save([1],0,[true],[false],[null]),/Offline/);
  assert.equal(posts,1);const pending=[...data.values()][0];assert.deepEqual(pending.answers,[1]);assert.deepEqual(pending.inFlight.answers,[0]);
  // Reload: a new sync object has no in-memory version but retains the exact operation.
  const reopened=api.createProgressSync("attempt",["q1"],0,[[0,1]]);
  online=true;const progress=await reopened.save([1],0,[true],[false],[null]);assert.equal(progress.version,2);assert.deepEqual(progress.answers,[1]);assert.equal(posts,3);assert.equal(data.size,0);
  const snapshot={attemptId:"attempt",questionIds:["q1"],answers:[1],optionOrders:[[0,1]],currentIndex:0,reviewFlags:[true],fiftyFiftyFlags:[false],hiddenOptions:[null],version:2};
  online=false;await api.queuePracticeSubmission("attempt",snapshot);await assert.rejects(api.retryPracticeSubmission("attempt"),/Offline/);assert.equal(data.size,1);
  online=true;await assert.rejects(api.retryPracticeSubmission("attempt"),/Lost completion/);assert.equal(completions,1);assert.equal(data.size,1);
  token="cookie:"+"d".repeat(64);await assert.rejects(api.retryPracticeSubmission("attempt",owner),/session changed/i);assert.equal(data.size,1);
  token=owner;const recovered=await api.retryPracticeSubmission("attempt");assert.deepEqual(recovered.answers,[1]);assert.equal(completions,1);assert.equal(data.size,0);
 }finally{globalThis.fetch=realFetch;delete globalThis.__recoveryData;}
});

test("legacy shuffle acknowledgement is retained until upgraded backend confirms completed quiz",async()=>{
 const data=new Map(),owner="cookie:"+"e".repeat(64),storage={getItem:()=>owner};
 Object.defineProperty(globalThis,"sessionStorage",{value:storage,configurable:true});
 Object.defineProperty(globalThis,"localStorage",{value:storage,configurable:true});
 Object.defineProperty(globalThis,"navigator",{value:{onLine:true},configurable:true});
 globalThis.__recoveryData={setExamData:async(k,v)=>{data.set(k,structuredClone(v));return true;},deleteExamData:async k=>{data.delete(k);return true;},getExamData:async k=>structuredClone(data.get(k))};
 const raw=await fs.readFile(new URL("../src/services/aspirantStudyApi.js",import.meta.url),"utf8"),source=raw.replace('import dataManager from "../utils/dataManager";','const dataManager=globalThis.__recoveryData;');
 const api=await import("data:text/javascript;base64,"+Buffer.from(source+"\n// legacy shuffle recovery").toString("base64"));
 const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}}),realFetch=globalThis.fetch;
 const quizSettings={practiceMode:true,quizTime:10,retryMode:false,enableDrawing:false,shuffleAnswerOptions:false,shuffleQuestions:true};
 let remote,record,upgraded=false,posts=0,complete=0;
 try{
  globalThis.fetch=async(url,opts)=>{
   if(url.includes("/practice-status/"))return response({record,progress:remote});
   const body=JSON.parse(opts.body);
   if(url.endsWith("/practice-progress")){
    posts++;
    if(body.version!==(remote?.version??0))return response({error:"Conflict"},409);
    const {shuffleQuestions,...legacy}=body.quizSettings;
    remote={...body,mode:"practice",quizSettings:upgraded?body.quizSettings:legacy,version:body.version+1,lastMutationId:body.mutationId};
    return response({progress:remote});
   }
   if(url.endsWith("/complete-practice")){
    assert.equal(body.version,remote.version);assert.equal(remote.quizSettings.shuffleQuestions,true);
    complete++;record={...remote,completedAt:Date.now()};remote=null;return response({record});
   }
   throw Error("Unexpected request");
  };
  const sync=api.createProgressSync("legacy-attempt",["q1"],0,[[1,0]],quizSettings);
  await assert.rejects(sync.save([0],0,[false],[false],[null]),/Backend update required/);
  assert.equal(posts,1);assert.equal(data.size,1);
  const snapshot={attemptId:"legacy-attempt",questionIds:["q1"],answers:[1],optionOrders:[[1,0]],currentIndex:0,reviewFlags:[true],fiftyFiftyFlags:[false],hiddenOptions:[null],quizSettings,version:0};
  await api.queuePracticeSubmission(snapshot.attemptId,snapshot);assert.equal(data.size,2);
  // A different device mutation must never be accepted as the lost local acknowledgement.
  const ownMutation=remote.lastMutationId;remote.lastMutationId="different-mutation";upgraded=true;
  await assert.rejects(api.retryPracticeSubmission(snapshot.attemptId),/conflict/i);
  assert.equal(data.size,2);assert.equal(complete,0);
  remote.lastMutationId=ownMutation;
  const final=await api.retryPracticeSubmission(snapshot.attemptId);
  assert.deepEqual(final.answers,[1]);assert.deepEqual(final.optionOrders,[[1,0]]);
  assert.equal(final.quizSettings.shuffleQuestions,true);assert.equal(complete,1);assert.equal(data.size,0);
  assert.equal(await api.retryPracticeSubmission(snapshot.attemptId),null);assert.equal(complete,1);
 }finally{globalThis.fetch=realFetch;delete globalThis.__recoveryData;}
});
