import {summarizeBrowserCoverage} from "./helpers/browserCoverage.mjs";
import {chromium} from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import {once} from "node:events";
import express from "express";
import {createApiApp} from "../phase10-backend/server/apiApp.js";
import {createQuestionBankService} from "../phase10-backend/server/questionBank.js";
import {openAspirantDatabase} from "../phase10-backend/server/aspirantDatabase.js";
import {createAspirantAuthRouter} from "../phase10-backend/server/aspirantAuth.js";
import {onRequest} from "../functions/api/auth/[[path]].js";
const origin="https://127.0.0.1:4174",backendOrigin="https://127.0.0.1:4175";
const tls={key:await fs.readFile(process.env.VN_TEST_TLS_KEY),cert:await fs.readFile(process.env.VN_TEST_TLS_CERT)};
const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-integrated-"));
const output=path.resolve("advanced-test-results");
await fs.mkdir(output,{recursive:true});
let backend,frontend,browser;
async function start(app,port){const server=https.createServer(tls,app);server.listen(port,"127.0.0.1");await once(server,"listening");return server;}
const close=async server=>{if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}};
const poll=async predicate=>{for(let i=0;i<120;i++){const value=await predicate();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw Error("Integration polling timed out");};
try{
 const bankDir=path.join(root,"bank"),resourceDir=path.join(root,"resources");await fs.mkdir(bankDir);await fs.mkdir(resourceDir);
 const bank=createQuestionBankService({assetDirectory:bankDir,resourceDirectory:resourceDir});
 const fixture={question:"<b>Which number is even?</b> $2+2$ <img src='javascript:alert(1)' onerror='window.__realXss=1'>",options:["1","2","3","5"],answer:1,subject:"Mathematics",topic:"Numbers",level:0,explanation:"2 is even."};
 assert.equal((await bank.importUploadedFiles([{filename:"Math",questions:[fixture],metadata:{title:"Mathematics",index:["Mathematics","Arithmetic","Number System"],exams:["JKSSB JA"]}}])).imported,1);
 for(const name of ["Shuffle Alpha","Shuffle Beta"]){
  const questions=[1,2].map(n=>({question:name+" question "+n,options:["A","B","C","D"],answer:1,subject:"Shuffle Test",topic:name,level:0,explanation:"B"}));
  assert.equal((await bank.importUploadedFiles([{filename:name,questions,metadata:{title:name,index:["Shuffle Test"],exams:["JKSSB JA"]}}])).imported,1);
 }
 const db=await openAspirantDatabase(path.join(root,"aspirant"),{key:"ab".repeat(32)});
 const api=createApiApp({questionBank:bank,aspirantRouter:createAspirantAuthRouter(db,{lookupQuestions:bank.lookupQuestions}),backupHandler:(_q,res)=>res.sendStatus(401),env:{CORS_ORIGINS:origin,MONITOR_ADMIN_TOKEN:"m".repeat(48)}});
 backend=await start(api,4175);
 // Test-only local hosting adapter. Actual Pages Function and actual upstream HTTPS fetch.
 // Never expose the temporary database or any test route outside loopback.
 const site=express();
 const headerFile=await fs.readFile("public/_headers","utf8");
 const headers=Object.fromEntries(headerFile.split("\n").filter(line=>/^  [A-Za-z-]+:/.test(line)).map(line=>{const i=line.indexOf(":");return [line.slice(0,i).trim(),line.slice(i+1).trim()];}));
 site.use((_q,res,next)=>{res.set(headers);next();});
 site.use(async(req,res,next)=>{
  if(!req.path.startsWith("/api/"))return next();
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const body=Buffer.concat(chunks),method=req.method;
   const h=new Headers();
   for(const [k,v] of Object.entries(req.headers))if(v!==undefined)h.set(k,Array.isArray(v)?v.join(", "):v);
   const hasBody=!["GET","HEAD"].includes(method);
   let response;
   if(req.path.startsWith("/api/auth/")){
    response=await onRequest({request:new Request(origin+req.originalUrl,{method,headers:h,...(hasBody?{body}: {})}),env:{AUTH_API_ORIGIN:backendOrigin}});
   }else{
    const forwarded=new Headers({Accept:"application/json"});
    if(h.has("Content-Type"))forwarded.set("Content-Type",h.get("Content-Type"));
    response=await fetch(backendOrigin+req.originalUrl,{method,headers:forwarded,...(hasBody?{body}:{}),signal:AbortSignal.timeout(15000)});
   }
   res.status(response.status);
   for(const [k,v] of response.headers)if(!["content-encoding","content-length","transfer-encoding","connection"].includes(k))res.set(k,v);
   if(response.status===204||response.status===304)return res.end();
   res.end(Buffer.from(await response.arrayBuffer()));
  }catch(error){console.error("Local test adapter:",error.message);res.status(502).json({error:"Local test adapter failed"});}
 });
 site.use(express.static(path.resolve("dist-e2e"),{index:false}));
 site.use((_q,res)=>res.sendFile(path.resolve("dist-e2e/index.html")));
 frontend=await start(site,4174);
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:360,height:800}});
 await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 const page=await context.newPage(),errors=[];
 page.on("pageerror",e=>errors.push(e.message));page.on("dialog",d=>d.accept());
 await page.coverage.startJSCoverage({resetOnNavigation:false,reportAnonymousScripts:false});
 await page.goto(origin+"/login");
 await page.getByRole("link",{name:/Quick Practice/}).click();
 await page.locator(".vn-folder-button").first().waitFor();
 assert.equal(await page.getByRole("navigation",{name:"Aspirant navigation"}).count(),0);
 await page.goto(origin+"/signup");
 const form=page.locator("form.vn-auth-form");
 await form.getByLabel("Full name",{exact:true}).fill("Integration Aspirant");
 await form.getByLabel("Email Address",{exact:true}).fill("integration@example.test");
 await form.getByLabel("Password",{exact:true}).fill("integration-only-password");
 await form.getByRole("button",{name:"Create Account",exact:true}).click();
 await page.waitForURL(origin+"/");
 await page.getByText("Welcome, Integration Aspirant",{exact:true}).waitFor();
 assert.ok((await context.cookies()).some(c=>c.name==="__Secure-vn_session"&&c.httpOnly&&c.secure&&c.sameSite==="Strict"));
 assert.match(await page.evaluate(()=>localStorage.getItem("prepx.aspirant.session")),/^cookie:[a-f0-9]{64}$/);
 assert.ok(!(await page.evaluate(()=>document.cookie)).includes("__Secure-vn_session"));
 const forbidden=await page.evaluate(async()=>{const r=await fetch("/api/auth/me",{headers:{"X-VN-Client":"cookie","X-VN-Session":"0".repeat(64)}});return {status:r.status,id:r.headers.get("X-Request-ID")};});
 assert.equal(forbidden.status,401);assert.match(forbidden.id,/^[a-f0-9-]{36}$/);
 const admin=await fetch(backendOrigin+"/api/admin/monitor",{headers:{Authorization:"Bearer "+"m".repeat(48)}});assert.equal(admin.status,200);assert.match(admin.headers.get("cache-control"),/no-store/);assert.ok((await admin.json()).traffic.requests>0);
 await page.getByRole("button",{name:"Expand All",exact:true}).click();
 await page.getByRole("checkbox",{name:"Select Mathematics",exact:true}).check();
 await page.getByRole("button",{name:"Continue to Quiz Setup"}).click();
 await page.locator(".section-card").first().waitFor();
 assert.equal(await page.locator(".config-practice input").isChecked(),false);
 await page.locator(".config-practice").click();
 assert.ok(await page.locator(".config-practice input").isChecked());
 const questionShuffle=page.getByRole("checkbox",{name:"Shuffle Questions"}),optionShuffle=page.getByRole("checkbox",{name:"Shuffle Options"});
 assert.equal(await questionShuffle.isChecked(),false);assert.equal(await optionShuffle.isChecked(),false);
 await questionShuffle.check();assert.equal(await optionShuffle.isChecked(),false);

 await page.locator(".difficulty-level-0 button[title=Increase]").first().click();
 const pending=page.waitForResponse(res=>res.url().endsWith("/api/auth/practice-progress")&&res.status()===200);
 await page.getByRole("button",{name:"Start Quiz",exact:true}).click();
 await page.waitForURL("**/exam");
 const initial=(await (await pending).json()).progress;
 assert.equal(initial.quizSettings.shuffleQuestions,true);assert.equal(initial.quizSettings.shuffleAnswerOptions,false);
 await page.locator(".katex").first().waitFor();
 assert.equal(await page.evaluate(()=>window.__realXss),undefined);
 assert.equal(await page.locator("img[onerror]").count(),0);
 const correct=initial.optionOrders[0].indexOf(fixture.answer);
 // Real offline write, then reconnect; response loss on completion AFTER server commit.
 await context.setOffline(true);
 await page.getByLabel("Option "+String.fromCharCode(65+correct),{exact:true}).click();
 const readLocal=key=>page.evaluate(async key=>{const db=await new Promise((resolve,reject)=>{const req=indexedDB.open("quizDatabase",5);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});try{return await new Promise((resolve,reject)=>{const req=db.transaction("examData","readonly").objectStore("examData").get(key);req.onsuccess=()=>resolve(req.result?.data);req.onerror=()=>reject(req.error);});}finally{db.close();}},key);
 const marker=(await page.evaluate(()=>localStorage.getItem("prepx.aspirant.session"))).slice(7);
 const pendingKey="aspirantPending:"+marker+":"+initial.attemptId,submissionKey="aspirantSubmission:"+marker+":"+initial.attemptId;
 await poll(async()=> (await readLocal(pendingKey))?.answers?.[0]===correct);
 await context.setOffline(false);
 let lost=0;
 await page.route("**/api/auth/complete-practice",async route=>{
  if(lost)return route.continue();
  const committed=await route.fetch({maxRetries:0});
  assert.equal(committed.status(),200);
  lost++;await route.abort("failed");
 });
 await page.locator("button.submit").click();
 await page.locator(".submit-modal-btn.confirm-btn").click();
 await page.waitForURL("**/result");
 const record=await poll(async()=>{const data=await db.read();return Object.values(data.quizHistory).flatMap(Object.values)[0];});
 assert.equal(lost,1);assert.equal(record.correct,1);assert.equal(record.scoreVerified,true);assert.equal(record.canonicalAnswers[0],fixture.answer);
 await poll(async()=>!(await readLocal(submissionKey)));
 await page.goto(origin+"/history");
 await page.locator(".sd-history-card").first().waitFor();
 const data=await db.read();assert.equal(Object.values(data.quizHistory).flatMap(Object.values).length,1);
 // A separately authenticated browser cannot retrieve the first aspirant's attempt.
 const second=await browser.newContext({ignoreHTTPSErrors:true});
 const other=await second.newPage();await other.goto(origin+"/signup");
 const otherForm=other.locator("form.vn-auth-form");
 await otherForm.getByLabel("Full name",{exact:true}).fill("Second Aspirant");
 await otherForm.getByLabel("Email Address",{exact:true}).fill("other@example.test");
 await otherForm.getByLabel("Password",{exact:true}).fill("integration-only-password");
 await otherForm.getByRole("button",{name:"Create Account",exact:true}).click();
 await other.waitForURL(origin+"/");
 const status=await other.evaluate(async id=>{const marker=localStorage.getItem("prepx.aspirant.session").slice(7);const r=await fetch("/api/auth/practice-status/"+id,{headers:{"X-VN-Client":"cookie","X-VN-Session":marker}});return {status:r.status,body:await r.json()};},record.attemptId);
 assert.deepEqual(status,{status:200,body:{progress:null,record:null}});
 await second.close();
 await page.goto(origin+"/profile");
 await page.getByRole("button",{name:"Logout",exact:true}).click();
 await page.waitForURL("**/login");
 assert.equal((await context.cookies()).filter(c=>c.name==="__Secure-vn_session").length,0);

 // Fresh range selections are returned in source order by the API, just as on the older live
 // backend. Both Guest and Login must perform real question reordering in the browser.
 async function assertFreshQuestionShuffle(guest){
  await page.getByRole("button",{name:"Expand All",exact:true}).click();
  await page.getByRole("checkbox",{name:"Select Shuffle Alpha",exact:true}).check();
  await page.getByRole("checkbox",{name:"Select Shuffle Beta",exact:true}).check();
  await page.getByRole("button",{name:guest?/Continue with 2 topics/:/Continue to Quiz Setup/}).click();
  await page.locator(".section-card").first().waitFor();
  const sections=page.locator(".section-card");
  assert.equal(await sections.count(),2);
  for(const card of await sections.all()){
   const range=card.locator(".shuffle-checkbox");
   await range.click();
   assert.ok(await range.locator("input").isChecked());
  }
  await page.getByRole("checkbox",{name:"Shuffle Questions",exact:true}).check();
  assert.equal(await page.getByRole("checkbox",{name:"Shuffle Options",exact:true}).isChecked(),false);
  const selected=page.waitForResponse(res=>res.url().endsWith("/api/question-bank/select")&&res.status()===200);
  await page.getByRole("button",{name:"Start Quiz",exact:true}).click();
  await page.waitForURL("**/exam");
  const response=await selected,source=(await response.json()).questions;
  assert.ok(response.request().postDataJSON().files.every(f=>f.mode==="range"&&f.shuffleQuestions===false));
  assert.equal(source.length,4);
  const arranged=await poll(async()=>{const q=await readLocal("finalQuiz");return q?.length===4?q:null;});
  assert.deepEqual(arranged.map(q=>q.section),source.map(q=>q.section));
  assert.deepEqual(arranged.map(q=>q.questionId),[source[1],source[0],source[3],source[2]].map(q=>q.questionId));
  for(const q of arranged){assert.deepEqual(q.options,["A","B","C","D"]);assert.equal(q.answer,1);}
  if(guest)assert.equal(await page.getByRole("navigation",{name:"Aspirant navigation"}).count(),0);
  console.log((guest?"Guest":"Login")+" two-section question-only shuffle passed");
 }
 await page.getByRole("link",{name:/Quick Practice/}).click();
 await page.locator(".vn-folder-button").first().waitFor();
 await assertFreshQuestionShuffle(true);
 await page.goto(origin+"/signup");
 const shuffleForm=page.locator("form.vn-auth-form");
 await shuffleForm.getByLabel("Full name",{exact:true}).fill("Shuffle Aspirant");
 await shuffleForm.getByLabel("Email Address",{exact:true}).fill("shuffle@example.test");
 await shuffleForm.getByLabel("Password",{exact:true}).fill("integration-only-password");
 await shuffleForm.getByRole("button",{name:"Create Account",exact:true}).click();
 await page.waitForURL(origin+"/");
 await page.getByText("Welcome, Shuffle Aspirant",{exact:true}).waitFor();
 await assertFreshQuestionShuffle(false);
 assert.deepEqual(errors,[]);
 const entries=await page.coverage.stopJSCoverage();
 const report=summarizeBrowserCoverage(entries,origin);
 const {generatedChars:total,executedChars:used}=report;
 assert.ok(total>0&&used>0&&used<=total);
 await fs.writeFile(path.join(output,"browser-coverage.json"),JSON.stringify(report,null,2));
 console.log("PHASE10_BROWSER_COVERAGE "+JSON.stringify({generatedChars:total,executedChars:used,percent:report.percent}));
 console.log("Passed integrated HTTPS gateway, real LowDB signup, guest, scored quiz, offline answers, lost completion response, history, cross-account isolation and logout");
 await context.close();
}finally{if(browser)await browser.close();await close(frontend);await close(backend);await fs.rm(root,{recursive:true,force:true});}
