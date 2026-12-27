import {fixture,listen,raw} from "../tests/helpers/apiFixture.js";
import {performance} from "node:perf_hooks";
import assert from "node:assert/strict";
const {app,token}=fixture();
await listen(app,async base=>{
 const auth={Authorization:"Bearer "+token};
 const samples=[];
 async function measure(label,route,headers,expected=200,n=8){
  let bytes=0;const start=performance.now();
  for(let i=0;i<n;i++){const r=await raw(base,route,headers);assert.equal(r.status,expected);bytes+=r.body.length;}
  samples.push({label,iterations:n,meanMs:+((performance.now()-start)/n).toFixed(3),meanBodyBytes:Math.round(bytes/n)});
 }
 const initial=await raw(base,"/api/question-bank",{"Accept-Encoding":"identity"});
 await measure("public identity","/api/question-bank",{"Accept-Encoding":"identity"});
 await measure("public gzip","/api/question-bank",{"Accept-Encoding":"gzip"});
 await measure("public Brotli","/api/question-bank",{"Accept-Encoding":"br"});
 await measure("public revalidation","/api/question-bank",{"If-None-Match":initial.headers.etag},304);
 await measure("full study","/api/auth/study",auth);
 await measure("summary first page (100 records)","/api/auth/study?view=summary&limit=100",auth);
 const first=JSON.parse((await raw(base,"/api/auth/study?view=summary&limit=100",auth)).body);
 let bytes=0,records=0;
 for(const offset of [0,100,200]){
  const page=await raw(base,"/api/auth/study?view=summary&limit=100&offset="+offset+"&snapshot="+first.historyPage.snapshot,auth);assert.equal(page.status,200);bytes+=page.body.length;records+=JSON.parse(page.body).history.length;
 }
 assert.equal(records,205);
 console.log("PHASE6_API_BENCHMARK "+JSON.stringify({publicFiles:200,historyRecords:205,questionsPerRecord:100,samples,allSummaryPagesBytes:bytes}));
});
