import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
test("Lost progress response recovers only exact snapshot; conflicts retain pending records",async()=>{
 const data=new Map(),token="cookie:"+"a".repeat(64);
 const storage={getItem:()=>token};
 Object.defineProperty(globalThis,"sessionStorage",{value:storage,configurable:true});
 Object.defineProperty(globalThis,"localStorage",{value:storage,configurable:true});
 globalThis.__recoveryData={setExamData:async(k,v)=>{data.set(k,v);return true;},deleteExamData:async k=>{data.delete(k);return true;},getExamData:async k=>data.get(k)};
 const raw=await fs.readFile(new URL("../src/services/studentStudyApi.js",import.meta.url),"utf8");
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
  await assert.rejects(conflict.save([1],0,[false],[false],[null]),/Conflict/);
  assert.equal(data.size,1);
  assert.deepEqual([...data.values()][0].answers,[1]);
 }finally{globalThis.fetch=realFetch;delete globalThis.__recoveryData;}
});

test("secure cookie login stores only a marker and retains legacy recovery fingerprint",async()=>{
 const key="vidyaneer.student.session",legacy="b".repeat(64),store=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
 const local=store(),session=store();local.setItem(key,legacy);
 Object.defineProperty(globalThis,"localStorage",{value:local,configurable:true});Object.defineProperty(globalThis,"sessionStorage",{value:session,configurable:true});Object.defineProperty(globalThis,"navigator",{value:{onLine:true},configurable:true});
 globalThis.__recoveryData={};const raw=await fs.readFile(new URL("../src/services/studentStudyApi.js",import.meta.url),"utf8");
 const source=raw.replace('import dataManager from "../utils/dataManager";','const dataManager=globalThis.__recoveryData;');
 const api=await import("data:text/javascript;base64,"+Buffer.from(source+"\n// migration test").toString("base64"));
 const original=await api.sessionFingerprint(legacy),realFetch=globalThis.fetch;let upgraded=false;
 const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
 try{
 globalThis.fetch=async(url,opts)=>{
  assert.equal(opts.credentials,"same-origin");assert.equal(opts.headers["X-VN-Client"],"cookie");
  if(url.endsWith("/session-cookie")){assert.equal(opts.headers.Authorization,"Bearer "+legacy);upgraded=true;return response({sessionId:original});}
  assert.equal(opts.headers.Authorization,undefined);assert.equal(opts.headers["X-VN-Session"],original);
  return upgraded?response({user:{id:"student"}}):response({error:"Login required"},401);
 };
 await api.migrateStudentSession();assert.equal(local.getItem(key),"cookie:"+original);assert.equal(session.getItem(key),null);
 assert.equal(await api.sessionFingerprint(),original);assert.equal((await api.studyRequest("me")).user.id,"student");
 }finally{globalThis.fetch=realFetch;delete globalThis.__recoveryData;}
});
