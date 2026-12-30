import {isDeepStrictEqual} from "node:util";
import {fileStore} from "./aspirantFiles.js";
import {resolveAspirantFiles} from "./aspirantCompatibility.js";
import { Low } from "lowdb";
import {atomicPrivateWrite,safeEntry,saveEncryptedBackup,backupKey} from "./protectedBackup.js";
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
export async function privateAspirantDirectory(directory,excludedRoots){
  const candidate=await resolvedPath(directory);
  for(const root of excludedRoots){
    const excluded=await resolvedPath(root);
    if(contains(excluded,candidate)||contains(candidate,excluded))throw new Error("Aspirant database must be separate from question-bank backup directories");
  }
  return candidate;
}
export function validateAspirantData(data){
 if(!data||typeof data!=="object"||Array.isArray(data)||data.schemaVersion!==1)throw Error("Unsupported aspirant database schema");
 for(const key of Object.keys(defaults())){
  if(key!=="schemaVersion"&&(!data[key]||typeof data[key]!=="object"||Array.isArray(data[key])))throw Error("Invalid database collection: "+key);
 }
 return data;
}
export function decodeAspirantData(bytes){
 try{return validateAspirantData(JSON.parse(bytes.toString("utf8")));}
 catch(error){throw Error("Aspirant database is corrupt or invalid: "+(error instanceof SyntaxError?"invalid JSON":error.message));}
}
export async function openAspirantDatabase(directory,{key=process.env.BACKUP_ENCRYPTION_KEY,backupDirectory=path.join(directory||"","backups"),keep=process.env.BACKUP_KEEP||14}={}) {
 if(!directory||!path.isAbsolute(directory))throw Error("Absolute private database directory required");
 await safeEntry(directory,true);await fs.mkdir(directory,{recursive:true,mode:0o700});await fs.chmod(directory,0o700);
 const {filename,marker,existing,initialized}=await resolveAspirantFiles(directory);
 if(!existing&&(initialized||await safeEntry(path.join(directory,"backups"),true)))throw Error("Aspirant database missing; restore to a new directory before restarting");
 const store=await fileStore(directory,filename,decodeAspirantData);
 let committedData=null;
 const adapter={
  read:()=>existing?store.read():null,
  async write(data){
   validateAspirantData(data);
   const detached=validateAspirantData(JSON.parse(JSON.stringify(data)));
   await store.write(detached);
   committedData=detached;
  }
 };
 const db=new Low(adapter,defaults());
 await db.read();
 validateAspirantData(db.data);
 if(store.needsMigration()){
  const source=structuredClone(db.data);
  if(existing){
   const bytes=Buffer.from(JSON.stringify(source));
   if(key)await saveEncryptedBackup({folder:path.join(backupDirectory,"pre-split"),kind:"aspirants",bytes,key,verify:decodeAspirantData});
   else if(process.env.PREPX_VOLUME_ENABLED==="true")throw Error("Aspirant migration requires backup encryption");
   else await atomicPrivateWrite(path.join(directory,".pre-split.bak"),bytes);
  }
  await db.write();
  const verified=validateAspirantData(await store.read());
  if(!isDeepStrictEqual(verified,source))throw Error("Aspirant migration verification failed");
  db.data=verified;committedData=null;
  if(existing)console.log(JSON.stringify({event:"aspirant_split_verified",records:Object.keys(verified.users).length}));
 }
 await store.promote();
 if(!initialized)await atomicPrivateWrite(marker,Buffer.from("schema=3\n"));
 await fs.chmod(path.join(directory,"index.json"),0o600);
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
   try{await store.verify(true);validateAspirantData(db.data);return {state:"healthy",checkedAt,databaseBytes:await store.total(),pendingOperations:Math.max(0,pendingOperations-1),writeFailures,lastWriteAt};}
   catch{return {state:"unhealthy",checkedAt,pendingOperations:Math.max(0,pendingOperations-1),writeFailures,lastWriteAt};}
  }),
  storageBytes:store.size,
  catalog:()=>serial(()=>structuredClone(db.data.catalog||{})),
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
   validateAspirantData(draft);db.data=draft;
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
   await store.verify(true);
   const bytes=Buffer.from(JSON.stringify(db.data)+"\n");
   return saveEncryptedBackup({folder,kind:"aspirants",bytes,key,keep,verify:decodeAspirantData});
  })
 };
}
