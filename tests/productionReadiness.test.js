import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {openAspirantDatabase} from "../server/aspirantDatabase.js";
import {validateProductionEnv,assertProductionStorage,readiness} from "../server/productionConfig.js";
import {createMonitoring} from "../server/monitoring.js";
import {createApiApp} from "../server/apiApp.js";
import {once} from "node:events";
const valid=root=>({VN_REQUIRE_PRODUCTION:"true",ASPIRANT_DB_DIR:path.join(root,"aspirant"),QUESTION_BANK_DIR:path.join(root,"bank"),QUESTION_RESOURCE_DIR:path.join(root,"resources"),BACKUP_DIR:path.join(root,"backups"),QUESTION_BANK_ADMIN_TOKEN:"i".repeat(48),MONITOR_ADMIN_TOKEN:"m".repeat(48),BACKUP_ENCRYPTION_KEY:"ab".repeat(32),CORS_ORIGINS:"https://quiz.example",VN_RELEASE_SHA:"a".repeat(40)});
test("strict production config fails closed without disclosing secrets or initializing missing database",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-prod-"));
 try{
  const env=valid(root);assert.equal(validateProductionEnv(env).ok,true);
  const invalid=validateProductionEnv({...env,MONITOR_ADMIN_TOKEN:env.QUESTION_BANK_ADMIN_TOKEN,BACKUP_ENCRYPTION_KEY:"private-secret",CORS_ORIGINS:"http://example.test",ASPIRANT_AUTO_BACKUP:"false"});
  assert.equal(invalid.ok,false);assert.doesNotMatch(JSON.stringify(invalid),/private-secret|iiiiii/);
  for(const dir of [env.QUESTION_BANK_DIR,env.QUESTION_RESOURCE_DIR,env.BACKUP_DIR])await fs.mkdir(dir);
  await assert.rejects(assertProductionStorage(env,path.join(root,"code")),/Existing aspirant database required/);
  await assert.rejects(fs.stat(env.ASPIRANT_DB_DIR),{code:"ENOENT"});
  const db=await openAspirantDatabase(env.ASPIRANT_DB_DIR,{key:env.BACKUP_ENCRYPTION_KEY});
  await db.transact(d=>{d.users.u={id:"u"};});const filename=path.join(env.ASPIRANT_DB_DIR,"aspirants.json"),before=await fs.readFile(filename);
  assert.equal((await assertProductionStorage(env,path.join(root,"code"))).ok,true);
  assert.deepEqual(await fs.readFile(filename),before);
  await assert.rejects(assertProductionStorage({...env,BACKUP_DIR:env.ASPIRANT_DB_DIR},path.join(root,"code")),/separate/);
  await fs.writeFile(filename,"broken");await assert.rejects(assertProductionStorage(env,path.join(root,"code")),/corrupt/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test("readiness blocks deployment until database and encrypted backups verified, without leaking internals",async()=>{
 const m=createMonitoring({emit:()=>{}}),state=()=>readiness({monitor:m,bankValidated:true,strict:true,release:"a".repeat(40)});
 assert.equal(state().ok,false);
 assert.equal(readiness({monitor:m,bankValidated:true,strict:false,release:"a".repeat(40)}).ok,false);
 await m.sample({health:async()=>({state:"healthy",checkedAt:Date.now(),databaseBytes:123})});
 await m.backupTask("aspirants",async()=>"/private")();await m.backupTask("question-bank",async()=>"/private")();
 assert.deepEqual(state(),{ok:true,release:"a".repeat(40)});
 const app=createApiApp({monitor:m,ready:state,questionBank:{},backupHandler:(_q,r)=>r.sendStatus(401)});
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 try{
  const url="http://127.0.0.1:"+server.address().port+"/api/ready";
  const r=await fetch(url);assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store");assert.deepEqual(await r.json(),state());
  await assert.rejects(m.backupTask("aspirants",async()=>{throw Error("failure")})());
  const failed=await fetch(url);assert.equal(failed.status,503);assert.equal((await failed.json()).ok,false);
  await m.sample({health:async()=>({state:"unhealthy",checkedAt:Date.now()})});assert.equal(state().ok,false);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test("strict server startup and actual encrypted backup readiness in isolated process",async()=>{
 const {spawn}=await import("node:child_process");
 const {createServer}=await import("node:net");
 const {restoreEncryptedBackup}=await import("../server/dataProtection.js");
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-production-start-"));
 let child;
 try{
  const env=valid(root);
  for(const dir of [env.QUESTION_BANK_DIR,env.QUESTION_RESOURCE_DIR,env.BACKUP_DIR])await fs.mkdir(dir);
  await fs.writeFile(path.join(env.QUESTION_BANK_DIR,"Math.json"),JSON.stringify([{question:"2+2",options:["4","5"],answer:0,level:0}]));
  const db=await openAspirantDatabase(env.ASPIRANT_DB_DIR,{key:env.BACKUP_ENCRYPTION_KEY});
  await db.transact(d=>{d.users.u={id:"u",email:"fixture@example.test"};d.quizHistory.u={attempt:{attemptId:"attempt",mode:"practice"}};});
  const socket=createServer();socket.listen(0,"127.0.0.1");await once(socket,"listening");const port=socket.address().port;await new Promise(r=>socket.close(r));
  const envForChild={...process.env,...env,PORT:String(port),MONITOR_INTERVAL_SECONDS:"10",ASPIRANT_MAIL_API_KEY:"",ASPIRANT_MAIL_FROM:"",ASPIRANT_APP_URL:"",BACKUP_PASSWORD:""};
  child=spawn(process.execPath,["server/index.js"],{env:envForChild,stdio:["ignore","ignore","pipe"]});
  let stderr="";child.stderr.on("data",b=>{stderr+=String(b).slice(0,1000);});
  let ready=false;
  for(let n=0;n<160;n++){
   if(child.exitCode!==null)throw Error("Strict process exited: "+stderr.slice(0,1000));
   try{const response=await fetch("http://127.0.0.1:"+port+"/api/ready",{signal:AbortSignal.timeout(1000)});if(response.status===200){assert.deepEqual(await response.json(),{ok:true,release:env.VN_RELEASE_SHA});ready=true;break;}}catch(error){if(error.name==="AssertionError")throw error;}
   await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(ready,"Strict startup never became ready");
  const files=await fs.readdir(env.BACKUP_DIR);
  const aspirant=files.find(n=>n.startsWith("aspirants-")&&n.endsWith(".vnbak")),bank=files.find(n=>n.startsWith("question-bank-")&&n.endsWith(".vnbak"));
  assert.ok(aspirant&&bank);
  const restored=path.join(root,"restored"),restoredBank=path.join(root,"restored-bank");
  await restoreEncryptedBackup({source:path.join(env.BACKUP_DIR,aspirant),destination:restored,kind:"aspirants",key:env.BACKUP_ENCRYPTION_KEY});
  await restoreEncryptedBackup({source:path.join(env.BACKUP_DIR,bank),destination:restoredBank,kind:"question-bank",key:env.BACKUP_ENCRYPTION_KEY});
  const copy=await openAspirantDatabase(restored,{key:env.BACKUP_ENCRYPTION_KEY});assert.equal((await copy.read()).quizHistory.u.attempt.attemptId,"attempt");
  assert.equal(JSON.parse(await fs.readFile(path.join(restoredBank,"data","json","Math.json"),"utf8"))[0].question,"2+2");
 }finally{if(child&&child.exitCode===null){child.kill();await once(child,"exit");}await fs.rm(root,{recursive:true,force:true});}
});
