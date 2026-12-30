import express from "express";
import {promisify} from "node:util";
import {randomBytes,scrypt,timingSafeEqual,createHash} from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {rateLimit,validateJsonBody} from "./apiSecurity.js";
import {normalizeFilename} from "./questionBank.js";
import {atomicPrivateWrite,readRegular,safeEntry} from "./protectedBackup.js";

const derive=promisify(scrypt);
const digest=value=>createHash("sha256").update(value).digest("hex");
function check(ok,message,status=400){
 if(!ok)throw Object.assign(new Error(message),{status});
}
export function publicCatalog(files,c={}){
 if(!c.version)return {files};
 const visible=files.flatMap(file=>{
  const m=file.metadata||{},index=c.paths.find(pair=>pair[0]===file.filename)?.[1]??m.index??[];
  if(c.hidden.some(p=>p.every((v,i)=>v===index[i])))return [];
  const exams=(m.exams||[]).filter(e=>!c.disabled.includes(e));
  if(m.exams?.length&&!exams.length)return [];
  return [{...file,metadata:{...m,index,exams}}];
 });
 return {files:visible,preferences:{order:c.order.filter(p=>!c.hidden.some(h=>h.every((v,i)=>v===p[i]))),disabled:c.disabled,defaultExam:c.defaultExam}};
}

export function adminRouter({db,privateDir,bank,env}){
 const router=express.Router();
 let session="",expires=0;
 router.post("/login",rateLimit({max:8,windowMs:600000}),rateLimit({max:25,key:()=>"global"}),express.json({limit:"2kb"}),validateJsonBody,async(req,res)=>{
  const {email,password}=req.body;
  const hash=env.PREPX_ADMIN_HASH||"";
  check(env.PREPX_ADMIN_EMAIL&&/^[a-f0-9]{40}\.[a-f0-9]{128}$/.test(hash),"Unavailable",503);
  const [salt,expected]=hash.split(".");
  const actual=await derive(typeof password==="string"?password:"",salt,64,{N:32768,maxmem:67108864});
  check(timingSafeEqual(actual,Buffer.from(expected,"hex"))&&email===env.PREPX_ADMIN_EMAIL,"Invalid email or password.",401);
  const token=randomBytes(32).toString("hex");
  session=digest(token);expires=Date.now()+3600000;
  res.json({token});
 });
 router.use((req,res,next)=>{
  const token=/^Bearer ([a-f0-9]{64})$/.exec(req.get("Authorization")||"")?.[1];
  if(!token||Date.now()>=expires||digest(token)!==session)return res.status(401).json({error:"Sign in again."});
  next();
 });
 router.use(express.json({limit:"15mb"}));
 router.post("/logout",(_req,res)=>{session="";res.json({ok:true});});
 router.get("/summary",async(_req,res)=>{
  const [data,files,space]=await Promise.all([db.read(),bank.listFiles(),fs.statfs(privateDir)]);
  const users=Object.values(data.users).map(({id,name,email,createdAt,mobile,blocked,verified,logins})=>({
   id,name,email,createdAt,mobile,blocked,verified,logins,storageBytes:db.storageBytes(id),
   devices:Object.values(data.sessions).filter(s=>s.userId===id&&s.expiresAt>Date.now()).map(({deviceId,createdAt})=>({deviceId,createdAt})),
   attempts:Object.values(data.quizHistory[id]||{}).map(r=>({name:r.examName,mode:r.mode==="mock"?"Mock":r.quizSettings?.practiceMode===false?"Exam":"Practice",score:r.scorePercent,completedAt:r.completedAt}))
  }));
  res.json({users,files,catalog:data.catalog||{},storage:{total:space.blocks*space.bsize,free:space.bavail*space.bsize}});
 });
 router.post("/aspirant",validateJsonBody,async(req,res)=>{
  const {id,action,confirm}=req.body;
  await db.transact(d=>{
   check(typeof id==="string"&&Object.hasOwn(d.users,id)&&["block","unblock","logout","delete"].includes(action),"Unknown account or action.");
   if(action==="delete"){
    check(confirm===d.users[id].email,"Type the account email.");
    for(const collection of ["users","settings","quizHistory","questionProgress","bookmarks","wrongQuestions","revision","activeExams","dailyActivity","sync"])delete d[collection][id];
   }else if(action!=="logout")d.users[id].blocked=action==="block";
   if(action!=="unblock")for(const [key,s] of Object.entries(d.sessions))if(s.userId===id)delete d.sessions[key];
  });
  res.json({ok:true});
 });
 router.post("/catalog",validateJsonBody,async(req,res)=>{
  const {version=0,paths,order,hidden,disabled,defaultExam}=req.body;
  const name=v=>typeof v==="string"&&v.trim()&&v.length<=500;
  const folder=p=>Array.isArray(p)&&p.length<=100&&p.every(name);
  check(Array.isArray(paths)&&paths.every(p=>Array.isArray(p)&&name(p[0])&&folder(p[1]))&&[hidden,order].every(a=>Array.isArray(a)&&a.every(p=>folder(p)&&p.length))&&folder(disabled)&&name(defaultExam)&&!disabled.includes(defaultExam),"Invalid folders or default exam.");
  await db.transact(d=>{
   check(version===(d.catalog?.version||0),"Catalog changed. Refresh first.",409);
   d.catalog={version:version+1,paths,order,hidden,disabled,defaultExam};
  });
  res.json({ok:true});
 });
 const folder=name=>path.join(privateDir,"bank-history",digest(name));
 router.get("/bank",async(req,res)=>{
  const name=normalizeFilename(req.query.name),version=req.query.version;
  const versions=await fs.readdir(folder(name)).catch(e=>{if(e.code==="ENOENT")return [];throw e;});
  if(version)check(/^\d+-[a-f0-9]+$/.test(version)&&versions.includes(version),"Invalid version.");
  const data=version?JSON.parse(await readRegular(path.join(folder(name),version))):await bank.adminRead(name);
  res.json({...data,versions:versions.sort().reverse()});
 });
 router.post("/bank",validateJsonBody,async(req,res)=>{
  const {filename,questions,metadata,updatedAt,originalName=filename}=req.body;
  const name=normalizeFilename(filename);
  check(filename===name&&Array.isArray(questions),"Invalid question file.");
  const from=normalizeFilename(originalName);
  check(from===originalName,"Invalid original file name.");
  let archive;
  const rename=from!==name ? {from,commit:async writeBank=>{
   let moved=false;
   try{
    await db.transact(async data=>{
     const catalog=data.catalog;
     if(catalog?.version){
      check(!catalog.paths.some(([key])=>key===name),"Destination already has a folder mapping.",409);
      catalog.paths=catalog.paths.map(([key,p])=>[key===from?name:key,p]);
      catalog.version++;
     }
     await fs.rename(folder(from),folder(name));moved=true;
     await writeBank();
    });
   }catch(error){
    if(moved)await fs.rename(folder(name),folder(from));
    if(archive)await fs.rm(archive,{force:true});
    throw error;
   }
  }} : undefined;
  const result=await bank.importUploadedFiles([{filename,questions,metadata}],async previous=>{
   check((previous?.updatedAt||null)===(updatedAt||null)&&(!rename||previous),"File exists or changed. Open the latest version to edit.",409);
   if(!previous)return;
   if(rename)check(!await safeEntry(folder(name),true),"Destination already has version history.",409);
   await fs.mkdir(folder(from),{recursive:true,mode:0o700});
   const {metadata,questions,updatedAt:timestamp}=previous;
   archive=path.join(folder(from),Date.now()+"-"+randomBytes(6).toString("hex"));
   await atomicPrivateWrite(archive,Buffer.from(JSON.stringify({filename:from,metadata,questions,updatedAt:timestamp})));
  },rename);
  check(result.imported===1,result.errors[0]?.errors?.join(" ")||"Invalid question file.");
  res.json({ok:true});
 });
 return router;
}
