import {brand} from "./brand.js";
import {randomUUID,createHash,timingSafeEqual} from "node:crypto";
import {performance} from "node:perf_hooks";
import process from "node:process";
const bounds=[5,10,25,50,100,250,500,1000,2000,5000,10000,30000,60000,Infinity];
const authRoutes=new Set("register login request-verification forgot-password verify-email reset-password session-cookie study revision revision-start wrong-questions bookmarks saved-practice mock-start mock-progress mock-pause mock-pause-incomplete practice-progress complete-practice weak-topic-practice discard-practice me profile settings remove-device devices logout-other-devices logout".split(" "));
const attemptRoutes=new Set(["mock-resume","history","practice-status","practice-resume"]);
const routes=new Set(["/api/health","/api/ready","/api/question-bank","/api/question-bank/select","/api/question-bank/import","/api/question-bank/import-bundled","/api/backup/download"]);
export function routeLabel(path){
 if(routes.has(path))return path;
 const match=/^\/api\/auth\/([a-z-]+)(\/[^/]+)?$/.exec(path);
 if(match&&authRoutes.has(match[1])&&!match[2])return "/api/auth/"+match[1];
 if(match&&attemptRoutes.has(match[1])&&match[2])return "/api/auth/"+match[1]+"/:attemptId";
 return "other";
}
const digest=s=>createHash("sha256").update(s).digest();
export function monitoringAdmin(env=process.env){
 return(req,res,next)=>{
  const secret=env.MONITOR_ADMIN_TOKEN;
  if(typeof secret!=="string"||!/^[A-Za-z0-9_-]{32,128}$/.test(secret)||secret===env.QUESTION_BANK_ADMIN_TOKEN)return res.status(503).json({error:"Monitoring access not configured."});
  const match=/^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.get("Authorization")||"");
  if(!match||!timingSafeEqual(digest(secret),digest(match[1]))){res.set("WWW-Authenticate",`Bearer realm="${brand.name} Monitoring"`);return res.status(401).json({error:"Monitoring authorization required."});}
  next();
 };
}
export function monitoringConfig(env={}){
 const number=(name,def,min,max)=>{
  const raw=env[name];if(raw===undefined||raw==="")return def;
  if(!/^\d+(?:\.\d+)?$/.test(String(raw))||!Number.isFinite(Number(raw))||Number(raw)<min||Number(raw)>max)throw Error("Invalid monitoring configuration: "+name);
  return Number(raw);
 };
 return {slowMs:number("MONITOR_SLOW_MS",1000,5,60000),p95Ms:number("MONITOR_P95_MS",1000,5,60000),errorPct:number("MONITOR_ERROR_PCT",5,.1,100),minRequests:number("MONITOR_MIN_REQUESTS",20,1,100000),rssMiB:number("MONITOR_RSS_MIB",512,16,1048576),cpuPct:number("MONITOR_CPU_PCT",90,1,10000),backupMaxAgeHours:number("MONITOR_BACKUP_MAX_AGE_HOURS",26,1,8760),intervalMs:number("MONITOR_INTERVAL_SECONDS",60,10,3600)*1000,cooldownMs:number("MONITOR_ALERT_COOLDOWN_SECONDS",300,10,86400)*1000,logAll:env.MONITOR_LOG_ALL==="true"};
}
const empty=()=>({count:0,errors:0,clientErrors:0,aborted:0,slow:0,sumMs:0,maxMs:0,hist:bounds.map(()=>0)});
const merge=(a,b)=>{for(const k of ["count","errors","clientErrors","aborted","slow","sumMs"])a[k]+=b[k];a.maxMs=Math.max(a.maxMs,b.maxMs);b.hist.forEach((n,i)=>a.hist[i]+=n);return a;};
const round=n=>Math.round(n*100)/100;
function summarize(s){
 let cumulative=0,p95=null;
 if(s.count){const target=Math.ceil(s.count*.95);for(let i=0;i<bounds.length;i++){cumulative+=s.hist[i];if(cumulative>=target){p95=Number.isFinite(bounds[i])?bounds[i]:round(s.maxMs);break;}}}
 return {requests:s.count,serverErrors:s.errors,clientErrors:s.clientErrors,aborted:s.aborted,slowRequests:s.slow,meanMs:s.count?round(s.sumMs/s.count):0,p95UpperBoundMs:p95,maxMs:round(s.maxMs),errorPct:s.count?round(s.errors/s.count*100):0};
}
export function createMonitoring({env={},now=Date.now,clock=()=>performance.now(),emit=line=>console.log(line),runtime=()=>({memory:process.memoryUsage(),cpu:process.cpuUsage(),uptimeSeconds:process.uptime()})}={}){
 const config=monitoringConfig(env),startedAt=now(),buckets=new Map(),alerts=new Map();
 const backups=Object.fromEntries(["aspirants","question-bank"].map(k=>[k,{state:"not-configured",enabled:false,lastSuccessAt:null,lastFailureAt:null,lastDurationMs:null,failures:0}]));
 let database={state:"not-configured"},activeRequests=0,totalRequests=0,totalErrors=0,totalAborted=0,totalApplicationErrors=0,previousCpu=null,previousTime=null,cpuPct=null;
 function log(event,fields={}){try{emit(JSON.stringify({timestamp:new Date(now()).toISOString(),event,...fields}));}catch{/* Telemetry must never interrupt an API response or committed write. */}}
 function prune(){const minute=Math.floor(now()/60000);for(const k of buckets.keys())if(k<minute-4||k>minute)buckets.delete(k);return minute;}
 function record(label,method,status,duration,aborted){
  const minute=prune();let bucket=buckets.get(minute);if(!bucket){bucket=new Map();buckets.set(minute,bucket);}
  const key=method+" "+label;let s=bucket.get(key);if(!s){s=empty();bucket.set(key,s);}
  s.count++;s.errors+=Number(status>=500&&!aborted);s.clientErrors+=Number(status>=400&&status<500&&!aborted);s.aborted+=Number(aborted);s.slow+=Number(duration>=config.slowMs);s.sumMs+=duration;s.maxMs=Math.max(s.maxMs,duration);s.hist[bounds.findIndex(b=>duration<=b)]++;
  totalRequests++;totalErrors+=Number(status>=500&&!aborted);totalAborted+=Number(aborted);
 }
 function middleware(req,res,next){
  // Always generate server-side; never trust or log client-provided identifiers.
  const requestId=randomUUID(),start=clock(),label=routeLabel(req.path),method=["GET","POST","OPTIONS","HEAD"].includes(req.method)?req.method:"OTHER";
  req.vnRequestId=requestId;res.set("X-Request-ID",requestId);
  const monitored=!/^\/api\/admin\/monitor(?:\/|$)/.test(req.path);
  if(monitored)activeRequests++;
  let done=false;
  function finish(aborted){if(done)return;done=true;if(monitored)activeRequests--;const duration=Math.max(0,clock()-start),status=aborted?0:res.statusCode;
   if(monitored)record(label,method,status,duration,aborted);
   if(config.logAll||aborted||status>=400||duration>=config.slowMs)log("http_request",{requestId,route:label,method,status,durationMs:round(duration),aborted});
  }
  res.once("finish",()=>finish(false));res.once("close",()=>finish(!res.writableFinished));next();
 }
 function snapshot(){
  prune();const perRoute=new Map(),all=empty();
  for(const bucket of buckets.values())for(const [key,stats] of bucket){if(!perRoute.has(key))perRoute.set(key,empty());merge(perRoute.get(key),stats);merge(all,stats);}
  const sample=runtime(),time=clock(),cpu=sample.cpu;
  if(previousCpu&&time-previousTime>=1000){cpuPct=round(Math.max(0,(cpu.user+cpu.system-previousCpu.user-previousCpu.system)/((time-previousTime)*10)));previousCpu=cpu;previousTime=time;}
  else if(!previousCpu){previousCpu=cpu;previousTime=time;}
  return {window:"current and previous four UTC minute buckets",startedAt,observedAt:now(),lifetime:{requests:totalRequests,serverErrors:totalErrors,aborted:totalAborted,applicationErrors:totalApplicationErrors},activeRequests,traffic:summarize(all),routes:Object.fromEntries([...perRoute].sort(([a],[b])=>a.localeCompare(b)).map(([key,s])=>[key,summarize(s)])),runtime:{rssMiB:round(sample.memory.rss/1048576),heapUsedMiB:round(sample.memory.heapUsed/1048576),heapTotalMiB:round(sample.memory.heapTotal/1048576),externalMiB:round(sample.memory.external/1048576),cpuPctOneCore:cpuPct,uptimeSeconds:round(sample.uptimeSeconds)},database:{...database},backups:structuredClone(backups),alerts:[...alerts].filter(([,v])=>v.active).map(([name,v])=>({name,since:v.since,lastEmittedAt:v.lastEmittedAt}))};
 }
 function condition(name,active,details){
  const time=now(),old=alerts.get(name);
  if(active){if(!old?.active||time-old.lastEmittedAt>=config.cooldownMs){alerts.set(name,{active:true,since:old?.active?old.since:time,lastEmittedAt:time});log("monitor_alert",{name,state:"active",...details});}}
  else if(old?.active){alerts.delete(name);log("monitor_alert",{name,state:"recovered"});}
 }
 function evaluate(){
  const s=snapshot(),t=s.traffic,rt=s.runtime,db=s.database;
  condition("api_error_rate",t.requests>=config.minRequests&&t.errorPct>=config.errorPct,{value:t.errorPct,threshold:config.errorPct});
  condition("api_latency",t.requests>=config.minRequests&&t.p95UpperBoundMs>=config.p95Ms,{value:t.p95UpperBoundMs,threshold:config.p95Ms});
  condition("process_memory",rt.rssMiB>=config.rssMiB,{value:rt.rssMiB,threshold:config.rssMiB});
  condition("process_cpu",rt.cpuPctOneCore!==null&&rt.cpuPctOneCore>=config.cpuPct,{value:rt.cpuPctOneCore,threshold:config.cpuPct});
  condition("database_health",db.state==="unhealthy",{});
  for(const [kind,b] of Object.entries(s.backups)){
   condition("backup_failed_"+kind,b.state==="failed"||b.state==="configuration-error",{});
   condition("backup_stale_"+kind,b.enabled&&now()-(b.lastSuccessAt??startedAt)>=config.backupMaxAgeHours*3600000,{thresholdHours:config.backupMaxAgeHours});
  }
  return s;
 }
 function configureBackup(kind,state){if(!Object.hasOwn(backups,kind))throw Error("Unknown backup kind");Object.assign(backups[kind],{state,enabled:["pending","running","healthy","failed"].includes(state)});}
 function backupTask(kind,task){
  return async()=>{
   const b=backups[kind],start=clock();b.enabled=true;b.state="running";
   try{const result=await task();b.state="healthy";b.lastSuccessAt=now();log("backup_result",{kind,status:"success"});return result;}
   catch(error){b.state="failed";b.lastFailureAt=now();b.failures++;log("backup_result",{kind,status:"failed"});throw error;}
   finally{b.lastDurationMs=round(Math.max(0,clock()-start));}
  };
 }
 let sampling=false;
 async function sample(db){
  if(sampling)return false;sampling=true;
  try{if(db){try{database=await db.health();}catch{database={state:"unhealthy",checkedAt:now()};}}evaluate();return true;}
  finally{sampling=false;}
 }
 function start(db){void sample(db);const timer=setInterval(()=>{void sample(db);},config.intervalMs);timer.unref?.();return()=>clearInterval(timer);}
 return {intervalMs:config.intervalMs,backupMaxAgeHours:config.backupMaxAgeHours,middleware,snapshot,evaluate,sample,start,configureBackup,backupTask,applicationError(req){totalApplicationErrors++;log("application_error",{requestId:req.vnRequestId||null,route:routeLabel(req.originalUrl?.split("?")[0]||"")});},log};
}
