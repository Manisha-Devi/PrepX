import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const browser=await chromium.launch({headless:true});
const now=Date.now(),qid="visual-test-q1";
const question={questionId:qid,question:"<b>Which number is even?</b> $2+2$ <img id='diagram.png' alt='Diagram'> <img src='javascript:alert(1)' onerror='window.__quizXss=1'> <script>window.__quizXss=2</script> <a href='javascript:alert(2)'>Link text</a> <span style='background-image:url(https://example.invalid/pixel)'>Styled</span>",options:["1","2","3","5"],answer:1,subject:"Mathematics",section:"Math",topic:"Numbers",level:0,explanation:"2 is divisible by 2."};
const quizSettings={practiceMode:true,quizTime:10,retryMode:false,enableDrawing:false,shuffleAnswerOptions:true};
const result={attemptId:"visual-attempt",mode:"practice",quizSettings,completedAt:now,total:10,answered:9,correct:6,wrong:3,skipped:1,accuracy:66.67,scorePercent:60,scoreVerified:true,breakdown:[{subject:"Mathematics",topic:"Numbers",total:10,correct:6,wrong:3,skipped:1}],difficulty:[{level:"Easy",total:10,correct:6,wrong:3,skipped:1}]};
const mock={attemptId:"visual-mock",mode:"mock",questionIds:[qid],answers:[null],reviewFlags:[false],updatedAt:now,deadline:now+1200000,pausedAt:now,remainingMs:1200000};
const user={storageBytes:4500000000,id:"visual-user",name:"Sample Aspirant",email:"aspirant@example.test",verified:true};
const imageData="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHVQAAAAASUVORK5CYII=";
const sessionId="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",cookieValue="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const settings=dark=>({practice:true,drawing:false,shuffle:true,retry:false,dark,bold:false});
const study={history:[result],activeExams:[mock],bookmarks:[],wrongQuestions:[]};
const headers={"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,content-type"};
await fs.mkdir("visual-smoke",{recursive:true});
const assertShuffleTiles=async(page)=>{
 const group=page.getByRole("group",{name:"Shuffle",exact:true});
 assert.equal(await group.locator(".prepx-shuffle-tile").count(),2);
 const sizes=await group.locator(".prepx-shuffle-tile").evaluateAll(tiles=>tiles.map(tile=>({width:tile.clientWidth,height:tile.clientHeight,scrollWidth:tile.scrollWidth,label:tile.querySelector(".prepx-shuffle-tile-label").textContent,icons:tile.querySelectorAll("svg").length})));
 assert.deepEqual(sizes.map(x=>x.label),["Questions","Options"]);
 assert.ok(sizes.every(x=>x.width>=44&&x.height>=44&&x.scrollWidth<=x.width+1&&x.icons===2),"Both shuffle tiles must fit and retain icons and tap targets");
};

try{
 // Open a true version-4 IndexedDB and legacy login marker, then boot the new bundle.
 const upgradedContext=await browser.newContext({ignoreHTTPSErrors:true});
 try{
  const page=await upgradedContext.newPage(),origin="https://127.0.0.1:4173";
  await page.route(origin+"/migration-seed",route=>route.fulfill({contentType:"text/html",body:"<!doctype html><title>seed</title>"}));
  await page.goto(origin+"/migration-seed");
  await page.evaluate(async()=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("quizDatabase",4);r.onupgradeneeded=()=>r.result.createObjectStore("examData",{keyPath:"id"});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   await new Promise((resolve,reject)=>{const tx=db.transaction("examData","readwrite"),store=tx.objectStore("examData");tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);store.put({id:"examMeta",data:{studentAttemptId:"legacy-attempt",studentSession:"legacy-owner",studentVersion:7,examName:"Saved quiz"}});store.put({id:"studentPending:legacy-owner:legacy-attempt",data:{answers:[1]}});store.put({id:"studentSubmission:legacy-owner:legacy-attempt",data:{answers:[0]}});store.put({id:"finalQuiz",data:[{questionId:"kept"}]});store.put({id:"quizData",data:[{name:"Legacy",questions:[{question:"Legacy?",options:["Yes","No"],answer:0,level:0}]}]});});db.close();
   localStorage.setItem("vidyaneer.student.session","cookie:"+"c".repeat(64));
  });
  await page.goto(origin+"/login");
  await page.getByRole("heading",{name:"PrepX",exact:true}).waitFor();
  const logo=page.getByRole("heading",{name:"PrepX",exact:true}).getByRole("img",{name:"PrepX"});
  await logo.waitFor({state:"visible"});
  assert.ok(await logo.evaluate(async img=>{await img.decode();return img.naturalWidth>0;}),"Approved logo must load in sign-in view");
  const saved=await page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("quizDatabase",5);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});const tx=db.transaction("examData","readonly"),store=tx.objectStore("examData"),records=await new Promise((resolve,reject)=>{const r=store.getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();return {records,marker:localStorage.getItem("prepx.aspirant.session"),oldMarker:localStorage.getItem("vidyaneer.student.session")};});
  const records=Object.fromEntries(saved.records.map(r=>[r.id,r.data]));
  assert.equal(saved.marker,"cookie:"+"c".repeat(64));assert.equal(saved.oldMarker,null);
  assert.deepEqual(records.examMeta,{aspirantAttemptId:"legacy-attempt",aspirantSession:"legacy-owner",aspirantVersion:7,examName:"Saved quiz"});
  assert.deepEqual(records["aspirantPending:legacy-owner:legacy-attempt"],{answers:[1]});
  assert.deepEqual(records["aspirantSubmission:legacy-owner:legacy-attempt"],{answers:[0]});
  assert.deepEqual(records.finalQuiz,[{questionId:"kept"}]);assert.ok(!("studentPending:legacy-owner:legacy-attempt" in records));
  // A signed-in legacy URL must canonicalize to aspirant mode.
  await page.route("**/api/auth/settings",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({settings:{dark:false}})}));
  await page.goto(origin+"/sections?mode=student&source=legacy");
  await page.waitForURL("**/sections?mode=aspirant&source=legacy");
 }finally{await upgradedContext.close();}
 for(const [device,width,height] of [["mobile",360,800],["desktop",1280,900]])for(const dark of [false,true]){
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height},colorScheme:dark?"dark":"light"});
  const progressRequests=[];
  let savedPractice=null,completedPractice=null;
  let loginRequests=0;
  await context.route("**/api/**",async route=>{
   const url=new URL(route.request().url()),path=url.pathname;
   if(path.startsWith("/api/auth/")){
    const h=await route.request().allHeaders();assert.equal(h["x-vn-client"],"cookie");assert.equal(h.authorization,undefined);
    if(!["/api/auth/login"].includes(path)){assert.equal(h["x-vn-session"],sessionId);assert.ok((h.cookie||"").includes("__Secure-vn_session="+cookieValue));}
   }
   if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
   if(path.startsWith("/api/auth/practice-status/"))return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify({progress:savedPractice,record:completedPractice})});
   if(path==="/api/auth/practice-progress"){
    const body=route.request().postDataJSON();progressRequests.push(body);
    savedPractice={...body,mode:"practice",version:body.version+1,updatedAt:Date.now()};
    return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify({progress:savedPractice})});
   }
   if(path==="/api/auth/complete-practice"){
    const body=route.request().postDataJSON();
    assert.equal(body.attemptId,savedPractice?.attemptId);assert.equal(body.version,savedPractice?.version);
    completedPractice={...result,attemptId:body.attemptId,questionIds:savedPractice.questionIds,answers:savedPractice.answers,optionOrders:savedPractice.optionOrders,quizSettings:savedPractice.quizSettings,total:1,answered:1,completedAt:Date.now()};
    savedPractice=null;
    return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify({record:completedPractice})});
   }
   if(path==="/api/auth/login"){
    const body=route.request().postDataJSON();
    assert.equal(body.email,user.email);assert.equal(body.password,"visual-test-password");loginRequests++;
   }
   const responses={
    "/api/auth/mock-pause-incomplete":{activeExams:[mock]},
    "/api/auth/login":{user,sessionId},"/api/auth/me":{user},"/api/auth/settings":{settings:settings(dark)},"/api/auth/devices":{devices:[]},
    "/api/auth/study":{...study,history:[...study.history,...(completedPractice?[completedPractice]:[])],activeExams:[...study.activeExams,...(savedPractice?[savedPractice]:[])]},"/api/auth/revision":{items:[{questionId:qid,stage:1,status:"due",calendarStatus:"today",dueAt:now-1000,question}],counts:{today:1,overdue:0,upcoming:0,completed:0}},
    "/api/auth/bookmarks":{total:1,items:[{questionId:qid,question,savedAt:now}]},
    "/api/auth/wrong-questions":{total:1,items:[{questionId:qid,question,wrongCount:2,mastered:false,lastWrongAnswer:0}]},
    "/api/question-bank/select":{questions:[question],fileImageMap:{"Math.json":[{name:"diagram.png",data:imageData}]}},"/api/question-bank":{files:[{filename:"Math",questionCount:50,levelCounts:{0:50,1:0,2:0},metadata:{title:"Mathematics",index:["Mathematics","Arithmetic","Number System"],exams:["JKSSB JA"]}}]}
   };
   return route.fulfill({status:responses[path]?200:404,headers:{...headers,...(path==="/api/auth/login"?{"Set-Cookie":"__Secure-vn_session="+cookieValue+"; Path=/api/auth; HttpOnly; Secure; SameSite=Strict"}:{})},contentType:"application/json",body:JSON.stringify(responses[path]||{error:"Not mocked"})});
  });
  const page=await context.newPage();
  const errors=[];page.on("pageerror",err=>{errors.push(err.message);console.log("Browser error:",err.message);});
  // Quick Practice must not reserve space or render account navigation.
  const loginPage=await page.goto("https://127.0.0.1:4173/login");
  assert.match(loginPage.headers()["content-security-policy"],/script-src 'self';/);
  assert.equal(loginPage.headers()["x-frame-options"],"DENY");
  assert.equal(await page.evaluate(()=>{const s=document.createElement("script");s.textContent="window.__cspProbe=1";document.body.append(s);s.remove();return window.__cspProbe;}),undefined);

  await page.getByRole("link",{name:/Quick Practice/}).click();
  await page.locator(".vn-exam-panel").waitFor({state:"visible"});
  assert.equal(await page.getByRole("navigation",{name:"Aspirant navigation"}).count(),0,"Guest Quick Practice must have no aspirant bar");
  assert.equal(await page.locator(".vn-bottom-layout").count(),0,"Guest Quick Practice must have no bottom clearance");
  assert.equal(await page.locator(".vn-aspirant-home").count(),0,"Guest must use original home");
  const guestBrand=await page.locator(".app-header .prepx-brand-logo").evaluate(el=>({background:getComputedStyle(el).backgroundColor,filter:getComputedStyle(el.querySelector("img")).filter}));
  assert.equal(guestBrand.background,"rgba(0, 0, 0, 0)","Gradient header must show through the wordmark");
  assert.match(guestBrand.filter,/brightness\(0\).*invert\(1\)/);
  assert.equal(await page.locator(".server-data-page h1 .prepx-brand-logo img").evaluate(el=>getComputedStyle(el).filter),"none","Content wordmark must keep its approved purple colors");
  await page.screenshot({path:"visual-smoke/"+device+"-"+(dark?"dark":"light")+"-guest.png",fullPage:true});
  // The original guest path must also render each nested folder.
  const guestFolders=page.locator(".vn-folder-button");
  await guestFolders.first().waitFor({state:"visible"});
  await guestFolders.filter({hasText:"Mathematics"}).click();
  await guestFolders.filter({hasText:"Arithmetic"}).click();
  await guestFolders.filter({hasText:"Number System"}).click();
  await page.getByRole("checkbox",{name:"Select Mathematics",exact:true}).check();
  assert.equal(await page.getByRole("navigation",{name:"Aspirant navigation"}).count(),0);
  assert.equal(progressRequests.length,0);
  // Login and verify the exact same three-level metadata hierarchy in Aspirant Home.
  await page.goto("https://127.0.0.1:4173/login");
  const loginForm=page.locator("form.vn-auth-form");
  await loginForm.getByLabel("Email Address",{exact:true}).fill(user.email);
  await loginForm.getByLabel("Password",{exact:true}).fill("visual-test-password");
  await loginForm.getByRole("button",{name:"Sign In",exact:true}).click();
  await page.waitForURL("https://127.0.0.1:4173/");
  await page.getByText("Welcome, Sample Aspirant",{exact:true}).waitFor();
  assert.equal(loginRequests,1,"Login must call the account API once");
  assert.equal(await page.evaluate(()=>localStorage.getItem("prepx.aspirant.session")),"cookie:"+sessionId);
  assert.ok((await context.cookies()).some(c=>c.name==="__Secure-vn_session"&&c.httpOnly&&c.secure&&c.sameSite==="Strict"));
  assert.ok(!(await page.evaluate(()=>document.cookie)).includes(cookieValue));
  assert.equal(await page.getByRole("navigation",{name:"Aspirant navigation"}).count(),1,"Logged-in home must show account navigation");
  assert.equal(await page.locator(".vn-exam-panel").count(),0);
  const aspirantBrand=await page.locator(".vn-aspirant-header .prepx-brand-logo").evaluate(el=>({background:getComputedStyle(el).backgroundColor,filter:getComputedStyle(el.querySelector("img")).filter}));
  assert.equal(aspirantBrand.background,"rgba(0, 0, 0, 0)");
  assert.match(aspirantBrand.filter,/brightness\(0\).*invert\(1\)/);
  const folders=page.locator(".vn-home-folder-button");
  await folders.first().waitFor({state:"visible"});
  const folder=name=>folders.filter({has:page.locator("b",{hasText:new RegExp("^"+name+"$")})});
  assert.equal(await folders.count(),3);
  assert.equal(await folder("Mathematics").getAttribute("aria-expanded"),"false");
  await folder("Mathematics").click();
  await folder("Arithmetic").click();
  await folder("Number System").click();
  assert.equal(await folder("Number System").getAttribute("aria-expanded"),"true");
  const topic=page.getByRole("checkbox",{name:"Select Mathematics",exact:true});
  await topic.check();
  await page.getByRole("button",{name:"Remove Mathematics",exact:true}).click();
  assert.equal(await topic.isChecked(),false);
  await page.getByRole("button",{name:"Collapse All",exact:true}).click();
  assert.equal(await page.locator(".vn-home-folder-button[aria-expanded=true]").count(),0);
  await page.getByRole("button",{name:"Expand All",exact:true}).click();
  assert.equal(await page.locator(".vn-home-folder-button[aria-expanded=true]").count(),3);
  await page.getByRole("textbox",{name:"Search topics"}).fill("Number System");
  assert.equal(await page.locator(".vn-home-folder-button[aria-expanded=true]").count(),3);
  await topic.check();
  await page.getByRole("button",{name:"Continue to Setup"}).click();
  await page.waitForURL("**/sections?mode=aspirant");
  await page.locator(".section-card").first().waitFor({state:"visible"});
  assert.equal(await page.locator(".config-practice input").isChecked(),false,"Aspirant practice defaults unchecked");
  assert.equal(await page.getByRole("button",{name:"Start Exam",exact:true}).count(),1);
  await page.locator(".config-practice").click();
  assert.ok(await page.locator(".config-practice input").isChecked());
  const questionShuffle=page.getByRole("checkbox",{name:"Shuffle Questions"}),optionShuffle=page.getByRole("checkbox",{name:"Shuffle Options"});
  assert.equal(await questionShuffle.isChecked(),false);assert.equal(await optionShuffle.isChecked(),false);
  await assertShuffleTiles(page);
  await optionShuffle.check();assert.equal(await questionShuffle.isChecked(),false);
  await questionShuffle.check();assert.ok(await optionShuffle.isChecked());
  await questionShuffle.uncheck();assert.ok(await optionShuffle.isChecked());

  await page.locator(".difficulty-level-0 button[title=Increase]").first().click();
  const sync=page.waitForRequest(req=>req.url().endsWith("/api/auth/practice-progress")&&req.method()==="POST");
  await page.getByRole("button",{name:"Start Practice",exact:true}).click();
  await page.waitForURL("**/exam");
  const firstProgress=(await sync).postDataJSON();
  assert.equal(firstProgress.quizSettings.shuffleQuestions,false);assert.equal(firstProgress.quizSettings.shuffleAnswerOptions,true);
  await page.locator(".katex").first().waitFor({state:"visible"});
  assert.equal(await page.evaluate(()=>window.__quizXss),undefined);
  assert.equal(await page.locator("img[onerror],script:not([src]),a[href^=javascript],span[style*=background-image]").count(),0);
  assert.ok(await page.getByText("Which number is even?",{exact:true}).first().isVisible());
  const diagram=page.locator('img[src^="data:image/png;base64,"]').first();
  await diagram.waitFor({state:"visible"});
  assert.equal(await diagram.getAttribute("src"),imageData);
  assert.equal(await diagram.getAttribute("loading"),"lazy");assert.equal(await diagram.getAttribute("decoding"),"async");
  const correctIndex=firstProgress.optionOrders[0].indexOf(question.answer);
  assert.ok(correctIndex>=0,"Shuffled options must preserve the canonical answer");
  await page.getByLabel("Option "+String.fromCharCode(65+correctIndex),{exact:true}).click();
  await page.locator("button.submit").click();
  await page.locator(".submit-modal-btn.confirm-btn").click();
  await page.waitForURL("**/result");
  await page.locator('.current-question-wrapper img[src^="data:image/png;base64,"]').first().waitFor({state:"visible"});
  assert.equal(await page.locator('.current-question-wrapper img[src^="data:image/png;base64,"]').first().getAttribute("src"),imageData);
  assert.ok(completedPractice,"Account quiz completion must reach the mock cloud API");
  assert.deepEqual(completedPractice.answers,[correctIndex]);
  assert.equal(completedPractice.optionOrders[0][completedPractice.answers[0]],question.answer);
  for(const [path,selector,expected] of [
   ["/",".vn-aspirant-home","Start Practice or Exam"],["/dashboard",".sd-tools","Detailed Analysis"],["/login",".vn-benefits","Secure Account"],["/signup",".vn-panel","Create Account"],["/profile",".vn-profile-identity","Sample Aspirant"],["/history",".sd-history-card","Practice"],["/wrong-questions",".vn-wrong-card","Which number"],["/bookmarks",".vn-wrong-card","Which number"],["/revision",".sr-card","Numbers"],["/mock-test","#vn-mock-exam","JKSSB JA"],["/analytics",".pa-answer","Correct"],["/resume",".vn-resume-card","Mock"]
  ]){
   console.log(`Checking ${device} ${dark?"dark":"light"} ${path}`);
   await page.goto("https://127.0.0.1:4173"+path);
   await page.locator(selector).first().waitFor({state:"visible",timeout:15000});
   assert.ok((await page.locator(selector).first().innerText()).includes(expected),path+" missing "+expected);
   if(path==="/profile")assert.equal(await page.locator(".vn-cloud-used").innerText(),"4.5 GB");
   if(dark&&["/login","/signup"].includes(path))await page.getByRole("button",{name:"Toggle theme"}).click();
   if(path==="/mock-test"){
    const next=page.getByRole("button",{name:"Next",exact:true});
    await page.getByRole("button",{name:/Edit Questions:/}).click();
    await page.getByRole("spinbutton",{name:"Questions",exact:true}).fill("1");
    await page.getByRole("button",{name:"Save",exact:true}).click();
    await next.click();
    await page.getByRole("heading",{name:"Subjects",exact:true}).waitFor();
    assert.ok(await next.isDisabled(),"Mock setup must require topic selection");
    await page.getByRole("button",{name:"Expand All",exact:true}).click();
    await page.getByRole("checkbox",{name:"Select Mathematics",exact:true}).check();
    await next.click();
    await page.getByRole("heading",{name:"Finish",exact:true}).waitFor();
    await page.locator(".section-card").first().waitFor({state:"visible"});
    const start=page.getByRole("button",{name:"Start Mock",exact:true});
    assert.ok(await start.isDisabled(),"Mock setup must require exact question count");
    await page.locator(".difficulty-level-0 button[title=Increase]").first().click();
    assert.ok(await start.isEnabled(),"Valid mock setup must allow start");
    const mockQuestions=page.getByRole("checkbox",{name:"Shuffle Questions"}),mockOptions=page.getByRole("checkbox",{name:"Shuffle Options"});
    assert.equal(await mockQuestions.isChecked(),false);assert.equal(await mockOptions.isChecked(),false);
    await assertShuffleTiles(page);
    await mockQuestions.check();assert.equal(await mockOptions.isChecked(),false);
    await mockOptions.check();assert.ok(await mockQuestions.isChecked());
    await mockOptions.uncheck();assert.ok(await mockQuestions.isChecked());

    await page.getByRole("button",{name:/Sectional Timer/}).click();
    await page.locator(".vn-mock-timer-panel").waitFor({state:"visible"});
    assert.ok((await page.locator(".vn-mock-timer-name").innerText()).includes("Mathematics"));
    await page.getByRole("button",{name:/Sectional Timer/}).click();
   }
   const nav=page.getByRole("navigation",{name:"Aspirant navigation"});
   if(!["/login","/signup"].includes(path)){
    assert.equal(await nav.count(),1,path+" must have exactly one bottom bar");
    assert.deepEqual(await nav.getByRole("link").allTextContents(),["Home","Dashboard","Revision","Profile"]);
    const tab=path==="/"?"/":path==="/revision"?"/revision":path==="/profile"?"/profile":"/dashboard";
    assert.equal(await nav.locator("[aria-current]").getAttribute("href"),tab);
    const checkBottom=()=>page.evaluate(()=>{const r=document.querySelector(".vn-global-bottom-nav").getBoundingClientRect();return Math.abs(r.bottom-window.innerHeight)<=1&&r.left>=-1&&r.right<=window.innerWidth+1;});
    assert.ok(await checkBottom(),path+" bar not anchored");
    // Wait for the async account library and any font/layout changes before checking the bottom.
    await page.evaluate(()=>document.fonts.ready);
    if(path==="/")await page.locator(".vn-home-folder-button").first().waitFor({state:"visible"});
    await page.waitForFunction(()=>{
      const root=document.scrollingElement;
      window.scrollTo({top:root.scrollHeight,behavior:"instant"});
      const bar=document.querySelector(".vn-global-bottom-nav"),main=document.querySelector(".App > main");
      return root.scrollHeight-root.scrollTop-root.clientHeight<=2&&(!main||main.getBoundingClientRect().bottom<=bar.getBoundingClientRect().top+1);
    },null,{timeout:10000});
    assert.ok(await checkBottom(),path+" bar moved on scroll");
    assert.ok(await page.evaluate(()=>{const bar=document.querySelector(".vn-global-bottom-nav").getBoundingClientRect();const main=document.querySelector(".App > main");return !main||main.getBoundingClientRect().bottom<=bar.top+1;}),path+" last content overlaps bar");
    await page.evaluate(()=>window.scrollTo(0,0));
   }else assert.equal(await nav.count(),0,"Auth pages should not show hub navigation");
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),path+" horizontal overflow at "+device);
   await page.screenshot({path:"visual-smoke/"+device+"-"+(dark?"dark":"light")+"-"+path.slice(1)+".png",fullPage:true});
  }
  assert.deepEqual(errors,[],device+" page errors");
  console.log(`Passed ${device} ${dark?"dark":"light"} guest, login, quiz and page checks`);
  await context.close();
 }
 // Test transient states independently from normal screenshots and account mutations.
 const stateContext=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:320,height:760},reducedMotion:"reduce"});
 let bankRequests=0,releaseBank;
 const hold=new Promise(resolve=>{releaseBank=resolve;});
 const bank={files:[{filename:"Math",questionCount:50,levelCounts:{0:50,1:0,2:0},metadata:{title:"Mathematics",index:["Mathematics","Arithmetic","Number System"],exams:["JKSSB JA"]}}]};
 await stateContext.route("**/api/question-bank",async route=>{
  bankRequests++;
  if(bankRequests===1){await hold;return route.fulfill({status:503,headers,contentType:"application/json",body:JSON.stringify({error:"Temporary network issue"})});}
  return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify(bank)});
 });
 const statePage=await stateContext.newPage();
 const stateErrors=[];statePage.on("pageerror",e=>stateErrors.push(e.message));
 try{
  await statePage.goto("https://127.0.0.1:4173/?mode=quick");
  const loading=statePage.locator(".vn-feedback-loading").filter({hasText:"Loading server topics"});
  await loading.waitFor({state:"visible"});
  assert.equal(await loading.getAttribute("role"),"status");
  assert.equal(await loading.locator(".vn-skeleton-list").getAttribute("aria-hidden"),"true");
  assert.equal(await loading.locator(".vn-skeleton-row span").first().evaluate(e=>getComputedStyle(e).animationName),"none");
  assert.equal(await statePage.getByRole("navigation",{name:"Aspirant navigation"}).count(),0);
  releaseBank();
  const error=statePage.getByRole("alert").filter({hasText:"Temporary network issue"});
  await error.waitFor();
  assert.equal(await statePage.locator(".vn-feedback-empty").count(),0,"Load failure must not appear as an empty library");
  await statePage.getByRole("button",{name:"Try again",exact:true}).click();
  await statePage.locator(".vn-folder-button").first().waitFor({state:"visible"});
  assert.equal(bankRequests,2);
  await statePage.getByRole("textbox",{name:"Search topics"}).fill("no-such-topic-xyz");
  await statePage.getByText("No matching topics found.",{exact:true}).waitFor();
  await statePage.getByRole("button",{name:"Clear search",exact:true}).click();
  await statePage.locator(".vn-folder-button").first().waitFor({state:"visible"});
  const dropdown=statePage.locator("#vn-exam");
  await dropdown.focus();
  await statePage.keyboard.press("Enter");
  assert.equal(await dropdown.getAttribute("aria-expanded"),"true");
  await statePage.keyboard.press("Escape");
  assert.equal(await dropdown.getAttribute("aria-expanded"),"false");
  assert.ok(await statePage.evaluate(()=>document.activeElement?.id==="vn-exam"),"Escape returns focus to exam trigger");
  assert.ok(await statePage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"320px guest viewport overflow");
  assert.deepEqual(stateErrors,[]);
  console.log("Passed 320px guest loading, error, retry, empty search, reduced motion and keyboard navigation");
 }finally{releaseBank();await stateContext.close();}
 // Large guest quiz on actual IndexedDB/production bundle; no mocked aspirant writes.
 const large=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1280,height:900}});
 await large.route("**/api/question-bank",route=>route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify(bank)}));
 const largePage=await large.newPage(),largeErrors=[];
 largePage.on("pageerror",error=>largeErrors.push(error.message));
 try{
  await largePage.goto("https://127.0.0.1:4173/?mode=quick");
  await largePage.locator(".vn-folder-button").first().waitFor();
  const fixture=await largePage.evaluate(async()=>{
   const canvas=document.createElement("canvas");canvas.width=256;canvas.height=256;
   const ctx=canvas.getContext("2d"),pixels=ctx.createImageData(256,256);
   let seed=123456;
   for(let i=0;i<pixels.data.length;i+=4){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;pixels.data[i]=seed>>>24;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;pixels.data[i+1]=seed>>>24;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;pixels.data[i+2]=seed>>>24;pixels.data[i+3]=255;
   }
   ctx.putImageData(pixels,0,0);
   const jpeg=canvas.toDataURL("image/jpeg",1);
   canvas.width=8;canvas.height=8;ctx.fillStyle="#00ff00";ctx.fillRect(0,0,8,8);const green=canvas.toDataURL("image/png");
   ctx.fillStyle="#ff0000";ctx.fillRect(0,0,8,8);const red=canvas.toDataURL("image/png");
   const quiz=Array.from({length:5000},(_,i)=>({questionId:"large-"+i,question:"Large question "+(i+1)+(i===0?" <img id='photo.jpg'> $2+2$":i===2499||i===2500?" <img id='same.png'>":""),section:i<2500?"A":"B",options:["A","B","C","D"],answer:1,level:0}));
   const db=await new Promise((resolve,reject)=>{const request=indexedDB.open("quizDatabase",5);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
   await new Promise((resolve,reject)=>{const tx=db.transaction(["examData","userSettings"],"readwrite"),exam=tx.objectStore("examData"),settings=tx.objectStore("userSettings");for(const [id,data] of Object.entries({finalQuiz:quiz,fileImageMap:{"A.json":[{name:"photo.jpg",data:jpeg},{name:"same.png",data:red}],"B.json":[{name:"same.png",data:green}]},examState:{answers:{},review:{},current:0,fiftyFiftyUsed:{}},examMeta:{startedAt:Date.now()}}))exam.put({id,data});for(const [id,value] of Object.entries({practiceMode:true,enableDrawing:false,quizTime:60,darkMode:false,retryMode:false}))settings.put({id,value});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
   db.close();return {jpeg,red,green};
  });
  const start=Date.now();
  await largePage.goto("https://127.0.0.1:4173/exam");
  await largePage.locator(".q-text").filter({hasText:"Large question 1"}).waitFor();
  const initialMs=Date.now()-start;
  const photo=largePage.locator('.q-text img[alt="photo.jpg"]');
  await photo.waitFor();
  await largePage.locator('.q-text img[alt="photo.jpg"][src^="data:image/webp;base64,"]').waitFor({state:"visible"});
  const optimized=await photo.getAttribute("src");
  assert.ok(optimized.length<fixture.jpeg.length*.9);
  assert.equal(await photo.getAttribute("loading"),"lazy");
  const nav=largePage.getByRole("button",{name:"Open question navigator"});
  await nav.click();
  assert.equal(await largePage.locator(".nav-dot").count(),5000);
  const jumpStart=Date.now();
  await largePage.getByRole("button",{name:"Question 2500",exact:true}).click();
  await largePage.locator(".q-text").filter({hasText:"Large question 2500"}).waitFor();
  assert.equal(await largePage.locator('.q-text img[alt="same.png"]').getAttribute("src"),fixture.red);
  await largePage.getByRole("button",{name:"Question 2501",exact:true}).click();
  await largePage.locator(".q-text").filter({hasText:"Large question 2501"}).waitFor();
  assert.equal(await largePage.locator('.q-text img[alt="same.png"]').getAttribute("src"),fixture.green);
  await largePage.getByRole("button",{name:"Question 5000",exact:true}).click();
  await largePage.locator(".q-text").filter({hasText:"Large question 5000"}).waitFor();
  const threeJumpsMs=Date.now()-jumpStart;
  // Force unsupported encoder in a fresh document, then revisit the original JPEG.
  await largePage.addInitScript(()=>{const encode=HTMLCanvasElement.prototype.toDataURL;HTMLCanvasElement.prototype.toDataURL=function(type,...args){if(type==="image/webp"){document.documentElement.dataset.webpAttempted="true";throw Error("WebP encoder unavailable");}return encode.call(this,type,...args);};});
  await largePage.reload();
  await largePage.getByRole("button",{name:"Open question navigator"}).click();
  await largePage.getByRole("button",{name:"Question 1",exact:true}).click();
  await largePage.locator(".q-text").filter({hasText:"Large question 1"}).waitFor();
  await largePage.locator('html[data-webp-attempted="true"]').waitFor({state:"attached"});
  assert.equal(await largePage.locator('.q-text img[alt="photo.jpg"]').getAttribute("src"),fixture.jpeg);
  assert.deepEqual(largeErrors,[]);
  console.log("PHASE8_BROWSER_BENCHMARK "+JSON.stringify({questions:5000,initialMs,threeJumpsMs,originalJpegChars:fixture.jpeg.length,webpChars:optimized.length}));
 }finally{await large.close();}
 // Real IndexedDB + offline browser context: save, reload, submit, reconnect.
 const offlineContext=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:360,height:800}});
 const offlinePage=await offlineContext.newPage(),offlineErrors=[];
 offlinePage.on("pageerror",e=>offlineErrors.push(e.message));offlinePage.on("dialog",d=>d.accept());
 let remote=null,completed=null,completionCount=0;
 const offlineId="offline-attempt",origin="https://127.0.0.1:4173";
 await offlineContext.addCookies([{name:"__Secure-vn_session",value:cookieValue,domain:"127.0.0.1",path:"/api/auth",httpOnly:true,secure:true,sameSite:"Strict"}]);
 await offlineContext.route("**/api/**",async route=>{
  const path=new URL(route.request().url()).pathname;
  if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
  let body={};
  if(path==="/api/question-bank")body=bank;
  else if(path==="/api/auth/me")body={user};
  else if(path.startsWith("/api/auth/practice-status/"))body={progress:remote,record:completed};
  else if(path==="/api/auth/practice-progress"){
   const p=route.request().postDataJSON();assert.equal(p.attemptId,offlineId);
   if(remote?.lastMutationId===p.mutationId)body={progress:remote};
   else{assert.equal(p.version,remote?.version||0);remote={...p,mode:"practice",version:p.version+1,lastMutationId:p.mutationId};body={progress:remote};}
  }else if(path==="/api/auth/complete-practice"){
   const p=route.request().postDataJSON();
   if(!completed){assert.equal(p.version,remote.version);completed={...remote,mode:"practice",completedAt:Date.now()};completionCount++;remote=null;}
   body={record:completed};
  }else if(path==="/api/auth/study")body={history:completed?[completed]:[],activeExams:remote?[remote]:[]};
  else if(path==="/api/auth/settings")body={settings:settings(false)};
  else if(path==="/api/auth/mock-pause-incomplete")body={activeExams:[]};
  else if(path==="/api/auth/devices")body={devices:[]};
  return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify(body)});
 });
 try{
  await offlinePage.goto(origin+"/?mode=quick");
  await offlinePage.locator(".vn-folder-button").first().waitFor();
  await offlinePage.evaluate(async({sessionId,offlineId,question,quizSettings})=>{
   localStorage.setItem("prepx.aspirant.session","cookie:"+sessionId);
   const db=await new Promise((resolve,reject)=>{const req=indexedDB.open("quizDatabase",5);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
   await new Promise((resolve,reject)=>{const tx=db.transaction(["examData","userSettings"],"readwrite"),store=tx.objectStore("examData"),settings=tx.objectStore("userSettings");for(const [id,data] of Object.entries({finalQuiz:[question],fileImageMap:{},examState:{answers:{},review:{},current:0,fiftyFiftyUsed:{}},examMeta:{startedAt:Date.now(),aspirantAttemptId:offlineId,aspirantSession:sessionId,aspirantVersion:0,quizSettings}}))store.put({id,data});for(const [id,value] of Object.entries({practiceMode:true,enableDrawing:false,quizTime:10,darkMode:false,retryMode:false}))settings.put({id,value});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();
  },{sessionId,offlineId,question,quizSettings});
  await offlinePage.goto(origin+"/exam");
  await offlinePage.locator(".q-text").waitFor();
  // Stop API traffic while leaving the app shell available for deterministic reload.
  await offlineContext.setOffline(true);
  await offlinePage.getByLabel("Option B",{exact:true}).click();
  const readLocal=async key=>offlinePage.evaluate(async key=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("quizDatabase",5);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise((resolve,reject)=>{const r=db.transaction("examData","readonly").objectStore("examData").get(key);r.onsuccess=()=>resolve(r.result?.data);r.onerror=()=>reject(r.error);});}finally{db.close();}},key);
  const poll=async predicate=>{for(let i=0;i<100;i++){if(await predicate())return;await new Promise(r=>setTimeout(r,100));}throw Error("Offline recovery polling timed out");};
  const pendingKey="aspirantPending:"+sessionId+":"+offlineId,submissionKey="aspirantSubmission:"+sessionId+":"+offlineId;
  await poll(async()=> (await readLocal(pendingKey))?.answers?.[0]===1);
  assert.equal((await readLocal("examState")).answers[0],1);
  await offlinePage.locator("button.submit").click();
  await offlinePage.locator(".submit-modal-btn.confirm-btn").click();
  await offlinePage.waitForURL("**/result");
  assert.equal((await readLocal(submissionKey)).answers[0],1);
  assert.ok((await readLocal("examMeta")).localCompletedAt);
  await offlineContext.setOffline(false);
  await poll(()=>completionCount===1);
  await poll(async()=>!(await readLocal(submissionKey)));
  assert.deepEqual(completed.answers,[1]);
  assert.equal(completionCount,1);
  assert.deepEqual(offlineErrors,[]);
  console.log("Passed real IndexedDB offline answer, atomic submission queue, reconnect and exactly-once cloud completion");
 }finally{await offlineContext.close();}
}finally{await browser.close();}
