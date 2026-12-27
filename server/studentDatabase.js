import { Low } from "lowdb";
import {atomicPrivateWrite,readRegular,safeEntry,sha256,saveEncryptedBackup,backupKey} from "./protectedBackup.js";
import fs from "node:fs/promises";
import path from "node:path";


const defaults = () => ({
  schemaVersion: 1, users: {}, sessions: {}, settings: {},
  quizHistory: {}, questionProgress: {}, bookmarks: {}, wrongQuestions: {},
  revision: {}, activeExams: {}, dailyActivity: {}, sync: {}
});

// Resolve existing ancestors before creating a path, including symlink aliases.
async function resolvedPath(value) {
  const absolute=path.resolve(value);
  try{return await fs.realpath(absolute);}
  catch(error){
    if(error.code!=="ENOENT")throw error;
    const parent=path.dirname(absolute);
    if(parent===absolute)throw error;
    // Do not treat a dangling symlink as an ordinary missing directory.
    const stat=await fs.lstat(absolute).catch(e=>{if(e.code==="ENOENT")return null;throw e;});
    if(stat?.isSymbolicLink())throw new Error("Invalid database or backup path");
    return path.join(await resolvedPath(parent),path.basename(absolute));
  }
}
const contains=(root,target)=>{
  const relative=path.relative(root,target);
  return !relative||(!path.isAbsolute(relative)&&relative!==".."&&!relative.startsWith(".."+path.sep));
};
export async function privateStudentDirectory(directory,excludedRoots){
  const candidate=await resolvedPath(directory);
  for(const root of excludedRoots){
    const excluded=await resolvedPath(root);
    if(contains(excluded,candidate)||contains(candidate,excluded))throw new Error("Student database must be separate from question-bank backup directories");
  }
  return candidate;
}
export function validateStudentData(data){
 if(!data||typeof data!=="object"||Array.isArray(data)||data.schemaVersion!==1)throw Error("Unsupported student database schema");
 for(const key of Object.keys(defaults())){
  if(key!=="schemaVersion"&&(!data[key]||typeof data[key]!=="object"||Array.isArray(data[key])))throw Error("Invalid database collection: "+key);
 }
 return data;
}
export function decodeStudentData(bytes){
 try{return validateStudentData(JSON.parse(bytes.toString("utf8")));}
 catch(error){throw Error("Student database is corrupt or invalid: "+(error instanceof SyntaxError?"invalid JSON":error.message));}
}
export async function openStudentDatabase(directory,{key=process.env.BACKUP_ENCRYPTION_KEY,backupDirectory=path.join(directory||"","backups"),keep=process.env.BACKUP_KEEP||14}={}) {
 if(!directory||!path.isAbsolute(directory))throw Error("Absolute private database directory required");
 await safeEntry(directory,true);await fs.mkdir(directory,{recursive:true,mode:0o700});await fs.chmod(directory,0o700);
 const filename=path.join(directory,"students.json"),marker=path.join(directory,".students-initialized");
 const existing=await safeEntry(filename),initialized=await safeEntry(marker);
 if(!existing&&(initialized||await safeEntry(path.join(directory,"backups"),true)))throw Error("Student database missing; restore to a new directory before restarting");
 let expected=null,committedData=null;
 const adapter={
  async read(){
   if(!existing)return null;
   const bytes=await readRegular(filename);const data=decodeStudentData(bytes);expected=sha256(bytes);return data;
  },
  async write(data){
   validateStudentData(data);
   const bytes=Buffer.from(JSON.stringify(data,null,2)+"\n");
   if(bytes.length>128*1024*1024)throw Error("Student database exceeds 128 MiB safety limit");
   // The validated JSON round-trip is already an isolated copy of the draft.
   const detached=decodeStudentData(bytes);
   await assertUnchanged();
   await atomicPrivateWrite(filename,bytes);expected=sha256(bytes);committedData=detached;
  }
 };
 async function assertUnchanged(){
  const current=await safeEntry(filename);
  if(expected===null){if(current)throw Error("Student database appeared unexpectedly");return;}
  if(!current||sha256(await readRegular(filename))!==expected)throw Error("Student database changed or is corrupt; stop and inspect storage");
 }
 const db=new Low(adapter,defaults());
 await db.read();
 validateStudentData(db.data);
 if(!initialized)await atomicPrivateWrite(marker,Buffer.from("schema=1\n"));
 if(!existing){await db.write();db.data=committedData;committedData=null;}
 else await fs.chmod(filename,0o600);
 let queue=Promise.resolve(),pendingOperations=0,writeFailures=0,lastWriteAt=null;
 const serial=operation=>{pendingOperations++;const pending=queue.then(operation).finally(()=>{pendingOperations--;});queue=pending.catch(()=>{});return pending;};
 const own=(obj,key)=>obj&&Object.hasOwn(obj,key)?obj[key]:undefined;
 let indexSource=null,emailIndex=new Map(),sessionIndex=new Map();
 function indexes(){
  if(indexSource!==db.data){
   const emails=new Map(),sessions=new Map();
   for(const u of Object.values(db.data.users))if(u&&typeof u.email==="string"&&!emails.has(u.email))emails.set(u.email,u);
   for(const [key,s] of Object.entries(db.data.sessions)){
    if(!s||typeof s.userId!=="string")continue;
    if(!sessions.has(s.userId))sessions.set(s.userId,[]);
    sessions.get(s.userId).push([key,s]);
   }
   emailIndex=emails;sessionIndex=sessions;indexSource=db.data;
  }
 }
 const userCollections=new Set(["settings","quizHistory","questionProgress","bookmarks","wrongQuestions","revision","activeExams","dailyActivity","sync"]);
 return {
  health:()=>serial(async()=>{
   const checkedAt=Date.now();
   try{await assertUnchanged();validateStudentData(db.data);const stat=await safeEntry(filename);return {state:"healthy",checkedAt,databaseBytes:stat.size,pendingOperations:Math.max(0,pendingOperations-1),writeFailures,lastWriteAt};}
   catch{return {state:"unhealthy",checkedAt,pendingOperations:Math.max(0,pendingOperations-1),writeFailures,lastWriteAt};}
  }),
  read:()=>serial(()=>structuredClone(db.data)),
  findUserByEmail:email=>serial(()=>{indexes();return structuredClone(emailIndex.get(email));}),
  readSession:key=>serial(()=>{
   const session=own(db.data.sessions,key),user=session?own(db.data.users,session.userId):undefined;
   return structuredClone({session,user});
  }),
  readUser:(id,collections)=>serial(()=>{
   const result={};
   for(const name of collections){
    if(!userCollections.has(name))throw Error("Invalid user collection");
    const value=own(db.data[name],id);
    result[name]=value===undefined?{}:{[id]:value};
   }
   return structuredClone(result);
  }),
  readDevices:id=>serial(()=>{indexes();return structuredClone(Object.fromEntries(sessionIndex.get(id)||[]));}),
  transact:operation=>serial(async()=>{
   const previous=db.data,draft=structuredClone(previous);
   const result=await operation(draft),output=structuredClone(result);
   validateStudentData(draft);db.data=draft;
   try{
    await db.write();
    db.data=committedData;committedData=null;
    // Indexes are derived from committed state only; release old references immediately.
    indexSource=null;emailIndex.clear();sessionIndex.clear();
    lastWriteAt=Date.now();
   }catch(error){writeFailures++;db.data=previous;committedData=null;throw error;}
   return output;
  }),
  backup:({folder=backupDirectory}={})=>serial(async()=>{
   backupKey(key);
   await assertUnchanged();
   const bytes=await readRegular(filename);
   if(sha256(bytes)!==expected)throw Error("Student database changed or is corrupt; stop and inspect storage");
   return saveEncryptedBackup({folder,kind:"students",bytes,key,keep,verify:decodeStudentData});
  })
 };
}
