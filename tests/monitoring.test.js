import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {once} from "node:events";
import {createMonitoring,routeLabel,monitoringConfig} from "../server/monitoring.js";
import {createApiApp} from "../server/apiApp.js";
import {openAspirantDatabase} from "../server/aspirantDatabase.js";
import {createAspirantAuthRouter} from "../server/aspirantAuth.js";
const token="m".repeat(48),importToken="i".repeat(48);
test("admin-only telemetry, bounded route labels, redacted logs and request tracing",async()=>{
 const lines=[],env={MONITOR_ADMIN_TOKEN:token,QUESTION_BANK_ADMIN_TOKEN:importToken,MONITOR_LOG_ALL:"true",CORS_ORIGINS:"https://quiz.example"};
 const monitor=createMonitoring({env,emit:line=>lines.push(JSON.parse(line))});
 const app=createApiApp({env,monitor,questionBank:{listFiles:async()=>{throw Object.assign(Error("private-secret-file"),{code:"private-error"});}},backupHandler:(_q,r)=>r.sendStatus(401)});
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port;
 const call=(url,headers={})=>fetch(base+url,{headers});
 try{
  assert.equal((await call("/api/admin/monitor")).status,401);
  for(const bad of [importToken,"x".repeat(64)])assert.equal((await call("/api/admin/monitor",{Authorization:"Bearer "+bad})).status,401);
  assert.equal((await call("/api/admin/monitor?token="+token)).status,401);
  const response=await call("/api/question-bank?email=private-email",{Origin:"https://quiz.example","X-Request-ID":"private-id"});
  assert.equal(response.status,500);assert.match(response.headers.get("x-request-id"),/^[a-f0-9-]{36}$/);assert.equal(response.headers.get("access-control-expose-headers"),"X-Request-ID");
  await call("/api/auth/practice-status/private-attempt?secret=private-query");
  await call("/api/private-path");
  const admin=await call("/api/admin/monitor",{Authorization:"Bearer "+token});
  assert.equal(admin.status,200);assert.match(admin.headers.get("cache-control"),/no-store/);assert.equal(admin.headers.get("etag"),null);
  const s=await admin.json();assert.equal(s.traffic.requests,3);assert.equal(s.traffic.serverErrors,1);assert.equal(s.lifetime.applicationErrors,1);
  assert.equal(s.routes["GET /api/auth/practice-status/:attemptId"].requests,1);
  assert.equal(s.routes["GET other"].requests,1);
  assert.ok(lines.some(x=>x.event==="application_error"&&x.requestId===response.headers.get("x-request-id")));
  assert.doesNotMatch(JSON.stringify({lines,s}),/private-|email=|Bearer|mmmmmmmm|iiiiiiii/);
  env.MONITOR_ADMIN_TOKEN=importToken;assert.equal((await call("/api/admin/monitor",{Authorization:"Bearer "+importToken})).status,503);
  delete env.MONITOR_ADMIN_TOKEN;assert.equal((await call("/api/admin/monitor",{Authorization:"Bearer "+token})).status,503);
  assert.equal((await call("/api/health")).status,200);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test("minute histogram, alert cooldown/recovery, process sample and backup state",async()=>{
 let time=600000,elapsed=0,cpu=0;
 const lines=[],m=createMonitoring({env:{MONITOR_MIN_REQUESTS:"1",MONITOR_SLOW_MS:"100",MONITOR_P95_MS:"100",MONITOR_RSS_MIB:"16",MONITOR_CPU_PCT:"50",MONITOR_ALERT_COOLDOWN_SECONDS:"10",MONITOR_BACKUP_MAX_AGE_HOURS:"1"},now:()=>time,clock:()=>elapsed,emit:l=>lines.push(JSON.parse(l)),runtime:()=>({memory:{rss:32*1048576,heapUsed:1,heapTotal:2,external:0},cpu:{user:cpu,system:0},uptimeSeconds:1})});
 const {EventEmitter}=await import("node:events");
 const req={path:"/api/health",method:"GET"},res=Object.assign(new EventEmitter(),{set(){},statusCode:500,writableFinished:true});
 m.middleware(req,res,()=>{});elapsed=180;res.emit("finish");res.emit("close");
 m.evaluate();m.evaluate();
 assert.equal(m.snapshot().traffic.p95UpperBoundMs,250);assert.equal(m.snapshot().traffic.requests,1);
 assert.equal(lines.filter(x=>x.name==="api_error_rate").length,1);
 time+=11000;elapsed+=11000;cpu+=8000000;m.evaluate();
 assert.equal(lines.filter(x=>x.name==="api_error_rate").length,2);assert.ok(m.snapshot().runtime.cpuPctOneCore>=50);
 m.configureBackup("aspirants","pending");
 await assert.rejects(m.backupTask("aspirants",async()=>{throw Error("secret-file")})());
 await m.sample({health:async()=>({state:"unhealthy"})});assert.ok(m.snapshot().alerts.some(x=>x.name==="database_health"));
 assert.equal(m.snapshot().backups.aspirants.failures,1);
 await m.backupTask("aspirants",async()=>"/secret-backup-file")();
 await m.sample({health:async()=>({state:"healthy",databaseBytes:123})});
 assert.equal(m.snapshot().backups.aspirants.state,"healthy");
 assert.ok(lines.some(x=>x.name==="backup_failed_aspirants"&&x.state==="recovered"));
 assert.ok(lines.some(x=>x.name==="database_health"&&x.state==="recovered"));
 time+=3600001;m.evaluate();assert.equal(m.snapshot().traffic.requests,0);
 assert.ok(m.snapshot().alerts.some(x=>x.name==="backup_stale_aspirants"));
 assert.doesNotMatch(JSON.stringify({lines,s:m.snapshot()}),/secret-file|secret-backup-file/);
 assert.equal(routeLabel("/api/auth/history/123"),"/api/auth/history/:attemptId");
 assert.throws(()=>monitoringConfig({MONITOR_CPU_PCT:"no"}));
});
test("real LowDB health does not mutate data and detects corruption",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-monitor-"));
 try{
  const db=await openAspirantDatabase(root),filename=path.join(root,"index.json");
  await db.transact(d=>{d.users.u={id:"u",email:"private@example.test"};});
  const before=await fs.readFile(filename);
  const good=await db.health();assert.equal(good.state,"healthy");assert.equal(good.databaseBytes,before.length+(await fs.stat(path.join(root,"admin/catalog.json"))).size+(await fs.stat(path.join(root,"sessions.json"))).size+(await fs.stat(path.join(root,"users/u.json"))).size);assert.ok(good.lastWriteAt);
  assert.deepEqual(await fs.readFile(filename),before);
  await fs.writeFile(filename,"corrupt");assert.equal((await db.health()).state,"unhealthy");
  await assert.rejects(db.transact(d=>{d.users.u.name="changed";}));assert.equal((await db.health()).writeFailures,1);
  assert.equal(await fs.readFile(filename,"utf8"),"corrupt");
  assert.doesNotMatch(JSON.stringify(await db.health()),/private|aspirants.json/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
