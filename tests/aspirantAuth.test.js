import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { createAspirantAuthRouter } from "../server/aspirantAuth.js";
test("registration, verification, reset and revoked sessions",async()=>{
 let data={users:{},sessions:{}};
 const db={read:async()=>structuredClone(data),transact:async fn=>{const draft=structuredClone(data);const result=await fn(draft);data=draft;return result;}};
 const mail=[];
 const app=express();app.use(express.json());app.use("/auth",createAspirantAuthRouter(db,{sendMail:async m=>mail.push(m)}));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/auth";
 const post=(route,body)=>fetch(base+route,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 try{
 const email="aspirant@example.com",password="long-test-password";
 const registration=await post("/register",{email,password,name:"Aspirant"});
 assert.equal(registration.status,201);
 const {token,user}=await registration.json();
 assert.equal(user.verified,false);assert.equal(user.passwordHash,undefined);
 assert.equal((await post("/request-verification",{email})).status,200);
 assert.equal((await post("/verify-email",{token:mail[0].token})).status,200);
 assert.equal((await post("/forgot-password",{email})).status,200);
 assert.equal((await post("/reset-password",{token:mail[1].token,password:"new-long-password"})).status,204);
 assert.equal((await fetch(base+"/me",{headers:{Authorization:"Bearer "+token}})).status,401);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test("practice progress can fill only missing legacy shuffle setting before completion",async()=>{
 let data={users:{},sessions:{},activeExams:{},quizHistory:{}};
 const db={read:async()=>structuredClone(data),transact:async fn=>{const draft=structuredClone(data);const result=await fn(draft);data=draft;return result;}};
 const app=express();app.use(express.json());app.use("/auth",createAspirantAuthRouter(db));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/auth";
 const post=(route,body,token)=>fetch(base+route,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
 try{
  const reg=await post("/register",{name:"Legacy Aspirant",email:"legacy@example.com",password:"long-test-password"});
  assert.equal(reg.status,201);const {token}=await reg.json();
  const quizSettings={practiceMode:true,quizTime:10,retryMode:false,enableDrawing:false,shuffleAnswerOptions:false};
  const original={attemptId:"legacy-quiz",questionIds:["q1"],answers:[0],optionOrders:[[1,0]],currentIndex:0,reviewFlags:[false],fiftyFiftyFlags:[false],hiddenOptions:[null],quizSettings,version:0,mutationId:"old-mutation"};
  const first=await post("/practice-progress",original,token);assert.equal(first.status,200);assert.equal((await first.json()).progress.version,1);
  const upgraded={...original,version:1,mutationId:"new-mutation",quizSettings:{...quizSettings,shuffleQuestions:true}};
  // Wrong version, changed option order, or changed established settings still conflict.
  assert.equal((await post("/practice-progress",{...upgraded,version:0},token)).status,409);
  assert.equal((await post("/practice-progress",{...upgraded,optionOrders:[[0,1]]},token)).status,409);
  assert.equal((await post("/practice-progress",{...upgraded,quizSettings:{...upgraded.quizSettings,quizTime:11}},token)).status,409);
  const saved=await post("/practice-progress",{...upgraded,answers:[1]},token);assert.equal(saved.status,200);
  const {progress}=await saved.json();assert.equal(progress.version,2);assert.equal(progress.quizSettings.shuffleQuestions,true);assert.deepEqual(progress.answers,[1]);
  assert.equal((await post("/practice-progress",{...upgraded,version:2,mutationId:"different-mutation",quizSettings:{...upgraded.quizSettings,shuffleQuestions:false}},token)).status,409);
  const completed=await post("/complete-practice",{attemptId:original.attemptId,version:2},token);assert.equal(completed.status,200);
  const {record}=await completed.json();assert.deepEqual(record.answers,[1]);assert.equal(record.quizSettings.shuffleQuestions,true);
  const duplicate=await post("/complete-practice",{attemptId:original.attemptId,version:2},token);assert.deepEqual((await duplicate.json()).record,record);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
