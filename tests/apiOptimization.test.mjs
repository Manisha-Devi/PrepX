import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {onRequest} from "../functions/api/auth/[[path]].js";
const raw=await fs.readFile(new URL("../src/services/aspirantStudyApi.js",import.meta.url),"utf8");
const api=await import("data:text/javascript;base64,"+Buffer.from(raw.replace('import dataManager from "../utils/dataManager";','const dataManager={};')).toString("base64"));
const pub=await fs.readFile(new URL("../src/services/publicQuestionApi.js",import.meta.url),"utf8");
const {loadQuestionBank}=await import("data:text/javascript;base64,"+Buffer.from(pub).toString("base64"));
const json=body=>new Response(JSON.stringify(body),{headers:{"Content-Type":"application/json"}});
test("concurrent reads deduplicate only within session and do not share mutable results or cache writes",async()=>{
 let owner="cookie:"+"a".repeat(64),calls=0,release;
 const storage={getItem:()=>owner,removeItem(){},setItem(){}};
 Object.defineProperty(globalThis,"sessionStorage",{value:storage,configurable:true});Object.defineProperty(globalThis,"localStorage",{value:storage,configurable:true});
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async(url,opts)=>{calls++;assert.ok(opts.signal);assert.equal(opts.cache,"no-store");if(calls===1)await new Promise(r=>release=r);return json({settings:{dark:false}});};
  const one=api.studyRequest("settings"),two=api.studyRequest("settings");assert.equal(calls,1);release();
  const [a,b]=await Promise.all([one,two]);a.settings.dark=true;assert.equal(b.settings.dark,false);
  await api.studyRequest("settings");assert.equal(calls,2);
  await Promise.all([api.studyRequest("settings",{dark:true}),api.studyRequest("settings",{dark:true})]);assert.equal(calls,4);
  const pending=api.studyRequest("me");owner="cookie:"+"b".repeat(64);
  await assert.rejects(pending,/session changed/);await api.studyRequest("me");assert.equal(calls,6);
  // Mutating GET (mock resume) is never coalesced.
  await Promise.all([api.studyRequest("mock-resume/a"),api.studyRequest("mock-resume/a")]);assert.equal(calls,8);
 }finally{globalThis.fetch=original;}
});
test("summary and saved-question pagination assemble all pages, detect inconsistent snapshots",async()=>{
 const original=globalThis.fetch;
 try{
  let calls=0;
  globalThis.fetch=async url=>{
   calls++;const q=new URL(url,"https://quiz.example"),offset=Number(q.searchParams.get("offset"));
   if(q.pathname.endsWith("/study"))return json({history:offset===0?[{attemptId:"one"}]:[{attemptId:"two"}],historyPage:{total:2,snapshot:"stable",nextOffset:offset===0?1:null}});
   return json({items:offset===0?[{questionId:"one"}]:[{questionId:"two"}],total:2,snapshot:"stable",nextOffset:offset===0?1:null});
  };
  assert.equal((await api.loadStudySnapshot("summary")).history.length,2);
  assert.equal((await api.loadSavedQuestions("bookmarks")).items.length,2);assert.equal(calls,4);
  globalThis.fetch=async url=>{const q=new URL(url,"https://quiz.example"),offset=Number(q.searchParams.get("offset"));return json({history:[{}],historyPage:{total:2,snapshot:offset?"changed":"first",nextOffset:offset?null:1}});};
  await assert.rejects(api.loadStudySnapshot("summary"),/History changed/);
  globalThis.fetch=async()=>json({history:[{attemptId:"old"}]});assert.equal((await api.loadStudySnapshot("summary")).history[0].attemptId,"old");
 }finally{globalThis.fetch=original;}
});
test("public metadata revalidates and shares concurrent reads only; gateway timeout returns private 504",async()=>{
 const original=globalThis.fetch;let calls=0,release;
 try{
  globalThis.fetch=async(url,opts)=>{calls++;assert.equal(opts.cache,"no-cache");assert.equal(opts.credentials,"omit");assert.ok(opts.signal);if(calls===1)await new Promise(r=>release=r);return json({files:[{filename:"A"}]});};
  const a=loadQuestionBank("https://api.example"),b=loadQuestionBank("https://api.example/");assert.equal(calls,1);release();
  const [x,y]=await Promise.all([a,b]);x.files[0].filename="changed";assert.equal(y.files[0].filename,"A");
  await loadQuestionBank("https://api.example");assert.equal(calls,2);
  globalThis.fetch=async(_url,opts)=>{assert.ok(opts.signal);throw new DOMException("timeout","TimeoutError");};
  const result=await onRequest({request:new Request("https://quiz.example/api/auth/me",{headers:{"X-VN-Client":"cookie"}}),env:{}});
  assert.equal(result.status,504);assert.match(result.headers.get("cache-control"),/no-store/);
 }finally{globalThis.fetch=original;}
});
