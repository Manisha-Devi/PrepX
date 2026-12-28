import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import express from "express";
import {createApiApp} from "./apiApp.js";
import {createQuestionBankService} from "./questionBank.js";
import {rateLimit} from "./apiSecurity.js";
import {createAspirantAuthRouter} from "./aspirantAuth.js";
import {openAspirantDatabase} from "./aspirantDatabase.js";

const token="a".repeat(64);
const sample={question:"2+2?",options:["3","4"],answer:1,level:0};
const selection={files:[{filename:"Math",mode:"difficulty",counts:{0:1}}]};
async function listen(app,fn){
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 try {await fn("http://127.0.0.1:"+server.address().port);}
 finally {await new Promise(resolve=>server.close(resolve));}
}
const post=(base,route,body,authorization)=>fetch(base+route,{method:"POST",headers:{"Content-Type":"application/json",...(authorization?{Authorization:authorization}:{})},body:JSON.stringify(body)});
test("real HTTP import authorization, guest selection and invalid inputs",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"vn-api-security-"));
 try{
  await fs.writeFile(path.join(dir,"Math.json"),JSON.stringify([sample]));
  const bank=createQuestionBankService({assetDirectory:dir});
  const env={QUESTION_BANK_ADMIN_TOKEN:token,CORS_ORIGINS:"https://quiz.example"};
  const db=await openAspirantDatabase(path.join(dir,"aspirants"));
  const app=createApiApp({questionBank:bank,aspirantRouter:createAspirantAuthRouter(db),env,maxSelection:2,backupHandler:(_req,res)=>res.sendStatus(401)});
  await listen(app,async base=>{
   const payload={files:[{filename:"New",questions:[sample]}]};
   assert.equal((await fetch(base+"/api/health")).status,200);
   assert.equal((await fetch(base+"/api/question-bank")).status,200);
   const guest=await post(base,"/api/question-bank/select",selection);
   assert.equal(guest.status,200);assert.equal((await guest.json()).selectedCount,1);
   for(const route of ["/api/question-bank/import","/api/question-bank/import-bundled"]){
    assert.equal((await post(base,route,payload)).status,401);
    assert.equal((await post(base,route,payload,"Bearer "+"b".repeat(64))).status,401);
   }
   const registration=await post(base,"/api/auth/register",{name:"Test Aspirant",email:"aspirant@example.test",password:"test-password-long"});
   assert.equal(registration.status,201);
   const aspirantToken=(await registration.json()).token;
   assert.equal((await fetch(base+"/api/auth/me",{headers:{Authorization:"Bearer "+aspirantToken}})).status,200);
   assert.equal((await post(base,"/api/question-bank/import",payload,"Bearer "+aspirantToken)).status,401);
   assert.equal((await bank.listFiles()).length,1);
   assert.equal((await post(base,"/api/question-bank/import",payload,"Bearer "+token)).status,200);
   assert.equal((await bank.listFiles()).length,2);
   assert.equal((await post(base,"/api/question-bank/import-bundled",{},"Bearer "+token)).status,200);
   assert.equal((await post(base,"/api/question-bank/import",{files:[{filename:"../Escape",questions:[sample]}]},"Bearer "+token)).status,422);
   assert.equal((await post(base,"/api/question-bank/import",{files:[{filename:"Invalid",questions:[{...sample,options:[{},4]}]}]},"Bearer "+token)).status,422);
   assert.equal((await post(base,"/api/question-bank/import",{files:[{filename:"Invalid",questions:[sample],metadata:{exams:"wrong"}}]},"Bearer "+token)).status,422);
   assert.equal((await bank.listFiles()).length,2);
   for(const body of [[],{}, {files:[{filename:"Math",mode:"difficulty",counts:{0:"1"}}]}, {files:[{filename:"Math",mode:"range",startIndex:1,endIndex:3}]},JSON.parse('{"files":[],"__proto__":{"polluted":true}}')]) assert.equal((await post(base,"/api/question-bank/select",body)).status,400);
   assert.equal((await post(base,"/api/question-bank/select",{files:[],padding:"x".repeat(1024*1024)})).status,413);
   const malformed=await fetch(base+"/api/question-bank/select",{method:"POST",headers:{"Content-Type":"application/json"},body:"{"});
   assert.equal(malformed.status,400);assert.equal((await malformed.json()).error,"Malformed JSON.");
   assert.equal((await fetch(base+"/api/question-bank/select",{method:"POST",body:"text"})).status,415);
   const preflight=await fetch(base+"/api/question-bank/select",{method:"OPTIONS",headers:{Origin:"https://quiz.example"}});
   assert.equal(preflight.status,204);
   assert.equal((await fetch(base+"/api/question-bank/select",{method:"OPTIONS",headers:{Origin:"https://other.example"}})).status,403);
   delete env.QUESTION_BANK_ADMIN_TOKEN;
   assert.equal((await post(base,"/api/question-bank/import",payload,"Bearer "+token)).status,503);
   assert.equal((await post(base,"/api/question-bank/select",selection)).status,200);
  });
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test("rate limiter rejects excess requests, ignores spoofed forwarded IP by default, and resets",async()=>{
 let now=0;const app=express();app.get("/",rateLimit({max:2,windowMs:1000,now:()=>now}),(_req,res)=>res.sendStatus(200));
 await listen(app,async base=>{
  assert.equal((await fetch(base)).status,200);
  assert.equal((await fetch(base,{headers:{"X-Forwarded-For":"192.0.2.1"}})).status,200);
  const blocked=await fetch(base,{headers:{"X-Forwarded-For":"192.0.2.2"}});
  assert.equal(blocked.status,429);assert.equal(blocked.headers.get("retry-after"),"1");
  now=1001;assert.equal((await fetch(base)).status,200);
 });
});
test("admin route throttles invalid credentials without disabling guest reads",async()=>{
 const bank={listFiles:async()=>[],importUploadedFiles:async()=>{throw Error("must not import");}};
 const app=createApiApp({questionBank:bank,env:{QUESTION_BANK_ADMIN_TOKEN:token},backupHandler:(_req,res)=>res.sendStatus(401)});
 await listen(app,async base=>{
  for(let i=0;i<20;i++)assert.equal((await post(base,"/api/question-bank/import",{})).status,401);
  const response=await post(base,"/api/question-bank/import",{});assert.equal(response.status,429);assert.ok(response.headers.get("retry-after"));
  assert.equal((await fetch(base+"/api/question-bank")).status,200);
 });
});

test("account login limit applies across independent client IPs",async()=>{
 const db={read:async()=>({users:{},sessions:{}})};
 const app=express();app.set("trust proxy","loopback");app.use(express.json());app.use("/auth",createAspirantAuthRouter(db));
 await listen(app,async base=>{
  for(let i=1;i<=11;i++){
   const response=await fetch(base+"/auth/"+(i===11?"LOGIN/":"login"),{method:"POST",headers:{"Content-Type":"application/json","X-Forwarded-For":"192.0.2."+i},body:JSON.stringify({email:"account@example.test",password:"invalid-password"})});
   assert.equal(response.status,i<=10?401:429);
   if(i===11)assert.ok(response.headers.get("retry-after"));
  }
 });
});
