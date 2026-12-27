import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {openStudentDatabase} from "../server/studentDatabase.js";
import {validateProductionEnv,assertProductionStorage,readiness} from "../server/productionConfig.js";
import {createMonitoring} from "../server/monitoring.js";
import {createApiApp} from "../server/apiApp.js";
import {once} from "node:events";
const valid=root=>({VN_REQUIRE_PRODUCTION:"true",STUDENT_DB_DIR:path.join(root,"student"),QUESTION_BANK_DIR:path.join(root,"bank"),QUESTION_RESOURCE_DIR:path.join(root,"resources"),BACKUP_DIR:path.join(root,"backups"),QUESTION_BANK_ADMIN_TOKEN:"i".repeat(48),MONITOR_ADMIN_TOKEN:"m".repeat(48),BACKUP_ENCRYPTION_KEY:"ab".repeat(32),CORS_ORIGINS:"https://quiz.example",VN_RELEASE_SHA:"a".repeat(40)});
test("strict production config fails closed without disclosing secrets or initializing missing database",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-prod-"));
 try{
  const env=valid(root);assert.equal(validateProductionEnv(env).ok,true);
  const invalid=validateProductionEnv({...env,MONITOR_ADMIN_TOKEN:env.QUESTION_BANK_ADMIN_TOKEN,BACKUP_ENCRYPTION_KEY:"private-secret",CORS_ORIGINS:"http://example.test",STUDENT_AUTO_BACKUP:"false"});
  assert.equal(invalid.ok,false);assert.doesNotMatch(JSON.stringify(invalid),/private-secret|iiiiii/);
  for(const dir of [env.QUESTION_BANK_DIR,env.QUESTION_RESOURCE_DIR,env.BACKUP_DIR])await fs.mkdir(dir);
  await assert.rejects(assertProductionStorage(env,path.join(root,"code")),/Existing student database required/);
  await assert.rejects(fs.stat(env.STUDENT_DB_DIR),{code:"ENOENT"});
  const db=await openStudentDatabase(env.STUDENT_DB_DIR,{key:env.BACKUP_ENCRYPTION_KEY});
  await db.transact(d=>{d.users.u={id:"u"};});const filename=path.join(env.STUDENT_DB_DIR,"students.json"),before=await fs.readFile(filename);
  assert.equal((await assertProductionStorage(env,path.join(root,"code"))).ok,true);
  assert.deepEqual(await fs.readFile(filename),before);
  await assert.rejects(assertProductionStorage({...env,BACKUP_DIR:env.STUDENT_DB_DIR},path.join(root,"code")),/separate/);
  await fs.writeFile(filename,"broken");await assert.rejects(assertProductionStorage(env,path.join(root,"code")),/corrupt/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test("readiness blocks deployment until database and encrypted backups verified, without leaking internals",async()=>{
 const m=createMonitoring({emit:()=>{}}),state=()=>readiness({monitor:m,bankValidated:true,strict:true,release:"a".repeat(40)});
 assert.equal(state().ok,false);
 await m.sample({health:async()=>({state:"healthy",checkedAt:Date.now(),databaseBytes:123})});
 await m.backupTask("students",async()=>"/private")();await m.backupTask("question-bank",async()=>"/private")();
 assert.deepEqual(state(),{ok:true,release:"a".repeat(40)});
 const app=createApiApp({monitor:m,ready:state,questionBank:{},backupHandler:(_q,r)=>r.sendStatus(401)});
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 try{
  const url="http://127.0.0.1:"+server.address().port+"/api/ready";
  const r=await fetch(url);assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store");assert.deepEqual(await r.json(),state());
  await assert.rejects(m.backupTask("students",async()=>{throw Error("failure")})());
  const failed=await fetch(url);assert.equal(failed.status,503);assert.equal((await failed.json()).ok,false);
  await m.sample({health:async()=>({state:"unhealthy",checkedAt:Date.now()})});assert.equal(state().ok,false);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
