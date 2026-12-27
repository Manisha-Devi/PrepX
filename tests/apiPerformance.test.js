import test from "node:test";
import assert from "node:assert/strict";
import {gunzipSync,brotliDecompressSync} from "node:zlib";
import {fixture,listen,raw} from "./helpers/apiFixture.js";
test("public cache validators, gzip/Brotli and private no-store boundaries",async()=>{
 const {app,files,token}=fixture();
 await listen(app,async base=>{
  const route="/api/question-bank",plain=await raw(base,route,{"Accept-Encoding":"identity",Origin:"https://quiz.example"});
  assert.equal(plain.status,200);assert.match(plain.headers["cache-control"],/must-revalidate/);assert.match(plain.headers.vary,/Origin/i);assert.match(plain.headers.vary,/Accept-Encoding/i);
  assert.equal(plain.headers["access-control-allow-origin"],"https://quiz.example");
  const etag=plain.headers.etag;
  for(const [encoding,decode] of [["gzip",gunzipSync],["br",brotliDecompressSync]]){
   const result=await raw(base,route,{"Accept-Encoding":encoding});assert.equal(result.headers["content-encoding"],encoding);
   assert.deepEqual(decode(result.body),plain.body);assert.ok(result.body.length<plain.body.length);
   const unchanged=await raw(base,route,{"Accept-Encoding":encoding,"If-None-Match":etag});
   assert.equal(unchanged.status,304);assert.equal(unchanged.body.length,0);
  }
  files.push({filename:"new",questionCount:1});
  const changed=await raw(base,route,{"If-None-Match":etag,"Accept-Encoding":"identity"});assert.equal(changed.status,200);assert.notEqual(changed.headers.etag,etag);
  const select=await raw(base,route+"/select",{"Accept-Encoding":"gzip"},{files:[{filename:"Bank",mode:"range",startIndex:1,endIndex:50}]});
  assert.equal(select.status,200);assert.equal(select.headers["content-encoding"],"gzip");assert.equal(select.headers["cache-control"],"no-store");assert.equal(select.headers.etag,undefined);assert.equal(JSON.parse(gunzipSync(select.body)).selectedCount,50);
  for(const path of ["/api/auth/study","/api/auth/study?view=summary","/api/health","/api/backup/download"]){
   const response=await raw(base,path,{"Accept-Encoding":"gzip",Authorization:"Bearer "+token,"If-None-Match":etag});
   assert.notEqual(response.status,304);assert.equal(response.headers["cache-control"],"no-store");assert.equal(response.headers["content-encoding"],undefined);assert.equal(response.headers.etag,undefined);
  }
 });
});
test("paginated summaries preserve totals and private detail, reject snapshot drift and invalid parameters",async()=>{
 const {app,data,token,other}=fixture();
 await listen(app,async base=>{
  const get=async(path,t=token)=>{const r=await raw(base,"/api/auth/"+path,{Authorization:"Bearer "+t});return {status:r.status,data:JSON.parse(r.body)};};
  const full=(await get("study")).data;assert.equal(full.history.length,205);assert.equal(full.history[0].answers.length,100);
  const first=(await get("study?view=summary&offset=0&limit=100")).data;
  assert.equal(first.history.length,100);assert.equal(first.historyPage.total,205);assert.equal(first.historyPage.nextOffset,100);assert.equal(first.history[0].attemptId,"a204");assert.equal(first.history[0].answers,undefined);assert.deepEqual(first.history[0].breakdown,full.history[0].breakdown);
  const suffix="&snapshot="+first.historyPage.snapshot;
  const second=(await get("study?view=summary&offset=100&limit=100"+suffix)).data;
  const third=(await get("study?view=summary&offset=200&limit=100"+suffix)).data;
  assert.equal(third.history.length,5);assert.equal(third.historyPage.nextOffset,null);assert.equal(new Set([...first.history,...second.history,...third.history].map(r=>r.attemptId)).size,205);
  assert.equal((await get("study?view=summary",other)).data.historyPage.total,1);
  assert.equal((await get("study?view=active")).data.history,undefined);
  data.quizHistory.u.a0.correct=81;
  assert.equal((await get("study?view=summary&offset=100&limit=100"+suffix)).status,409);
  for(const path of ["study?view=summary&limit=0","study?view=summary&limit=101","study?view=summary&offset=-1","bookmarks?offset=foo","wrong-questions?limit=1&limit=2"])assert.equal((await get(path)).status,400);
  const saved=(await get("bookmarks?limit=1")).data;assert.equal(saved.items[0].questionId,"one");assert.equal(saved.nextOffset,1);
  assert.equal((await get("bookmarks?limit=1&offset=1&snapshot="+saved.snapshot)).data.items[0].questionId,"two");
  delete data.bookmarks.u.one;assert.equal((await get("bookmarks?limit=1&offset=1&snapshot="+saved.snapshot)).status,409);
 });
});
