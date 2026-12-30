import fs from "node:fs/promises";
import path from "node:path";
import {isDeepStrictEqual} from "node:util";
import {atomicPrivateWrite,privateFolder,readRegular,safeEntry,sha256,MAX_BACKUP_BYTES} from "./protectedBackup.js";

const fields=["settings","quizHistory","questionProgress","bookmarks","wrongQuestions","revision","activeExams","dailyActivity","sync"];
function userFile(id){
 if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id)||Object.hasOwn(Object.prototype,id))throw Error("Invalid aspirant ID");
 return "users/"+id+".json";
}
function encode(value){
 const bytes=Buffer.from(JSON.stringify(value,null,2)+"\n");
 if(bytes.length>MAX_BACKUP_BYTES)throw Error("Aspirant file exceeds 128 MiB safety limit");
 return bytes;
}
export function parseIndex(bytes,decode){
 let root;
 try{root=JSON.parse(bytes.toString());}catch{return decode(bytes);}
 if(![2,3].includes(root?.schemaVersion))return decode(bytes);
 if(root.schemaVersion===3&&!root.catalogHash)throw Error("Aspirant catalog index corrupt");
 if(!root.users||typeof root.users!=="object"||Array.isArray(root.users)||!root.sessionHash)throw Error("Aspirant index corrupt");
 return root;
}

// Single writer. Prepare all changed files first, then publish a redo log.
// Interrupted renames are finished on startup before any request is served.
export async function fileStore(directory,filename,decode){
 let index=path.basename(filename);
 const journal=path.join(directory,".aspirant-commit");
 const file=name=>path.join(directory,name);
 const users=file("users");
 const admin=file("admin"),catalog="admin/catalog.json";
 await privateFolder(users);
 await privateFolder(admin);
 async function finish(plan){
  for(const [name,hash] of Object.entries(plan)){
   if(name!==index&&name!==catalog&&name!=="sessions.json"&&!/^users\/[a-zA-Z0-9_-]{1,128}\.json$/.test(name))throw Error("Invalid commit path");
   const target=file(name),stage=target+".next";
   await safeEntry(target);
   if(hash===null){
    if(!name.startsWith("users/"))throw Error("Invalid removal");
    await fs.rm(target,{force:true});
   }else{
    const pending=await safeEntry(stage);
    if(sha256(await readRegular(pending?stage:target))!==hash)throw Error("Interrupted aspirant write is corrupt");
    if(pending)await fs.rename(stage,target);
   }
  }
  for(const dir of [users,admin,directory]){
   const h=await fs.open(dir,"r");
   try{await h.sync();}finally{await h.close();}
  }
  await fs.unlink(journal);
 }
 if(await safeEntry(journal))await finish(JSON.parse(await readRegular(journal)));
 for(const dir of [directory,users,admin]){
  for(const name of await fs.readdir(dir)){
   if(dir===admin?name==="catalog.json.next":dir===users?/^[\w-]+\.json\.next$/.test(name):[index+".next","sessions.json.next"].includes(name)){
    const abandoned=path.join(dir,name);
    await safeEntry(abandoned);await fs.unlink(abandoned);
   }
  }
 }
 let manifest,expected=null,bytesById=new Map(),prior;
 async function checked(name,hash){
  if(!await safeEntry(file(name)))throw Error("Aspirant database changed or is corrupt");
  const bytes=await readRegular(file(name));
  if(sha256(bytes)!==hash)throw Error("Aspirant database changed or is corrupt");
  return bytes;
 }
 async function verify(full=false){
  if(await safeEntry(journal))throw Error("Pending aspirant commit requires restart");
  if(!await safeEntry(users,true))throw Error("Missing users folder");
  if(!await safeEntry(admin,true))throw Error("Missing admin folder");
  if(expected===null){
   if(await safeEntry(filename))throw Error("Aspirant database appeared unexpectedly");
  }else await checked(index,expected);
  if(full&&manifest){
   if(manifest.catalogHash)await checked(catalog,manifest.catalogHash);
   await checked("sessions.json",manifest.sessionHash);
   for(const [id,entry] of Object.entries(manifest.users))await checked(userFile(id),entry.hash);
  }
 }
 async function read(){
  const raw=await readRegular(filename);
  expected=sha256(raw);
  const root=parseIndex(raw,decode);
  if(root.schemaVersion===1)return root;
  manifest=root;
  const {sessionHash,catalogHash,...data}=structuredClone(root);
  if(catalogHash){
   const value=JSON.parse(await checked(catalog,catalogHash));
   if(value!==null)data.catalog=value;
  }
  data.schemaVersion=1;
  data.sessions=JSON.parse(await checked("sessions.json",sessionHash));
  for(const [id,entry] of Object.entries(root.users)){
   const bytes=await checked(userFile(id),entry.hash);
   const record=JSON.parse(bytes);
   if(record.profile?.id!==id)throw Error("Aspirant identity mismatch");
   data.users[id]={...record.profile,...record.authentication};
   for(const field of fields)if(Object.hasOwn(record,field))data[field][id]=record[field];
   bytesById.set(id,bytes.length);
  }
  prior=data;
  return data;
 }
 async function write(data){
  await verify();
  const sizes=new Map(bytesById),plan=Object.create(null);
  async function stage(name,bytes,old){
   const hash=sha256(bytes);
   if(old===hash)return hash;
   if(old)await checked(name,old);
   else if(await safeEntry(file(name)))throw Error("Unexpected existing aspirant file");
   await atomicPrivateWrite(file(name+".next"),bytes);
   plan[name]=hash;
   return hash;
  }
  const root={...data,schemaVersion:3,users:{}};
  delete root.catalog;
  root.catalogHash=await stage(catalog,encode(data.catalog??null),manifest?.catalogHash);
  delete root.sessions;
  for(const field of fields)root[field]=Object.fromEntries(Object.entries(data[field]).filter(([id])=>!Object.hasOwn(data.users,id)));
  for(const [id,profile] of Object.entries(data.users)){
   const name=userFile(id),old=manifest?.users[id];
   if(profile.id===undefined)profile.id=id;
   if(profile.id!==id)throw Error("Aspirant identity mismatch");
   if(manifest?.schemaVersion===3&&old&&isDeepStrictEqual(prior.users[id],profile)&&fields.every(k=>isDeepStrictEqual(data[k][id],prior[k][id]))){
    root.users[id]=old;continue;
   }
   const record={id,profile:{...profile},authentication:{}};
   for(const k of ["passwordHash","verifyToken","resetToken","logins"]){
    if(!Object.hasOwn(profile,k))continue;
    record.authentication[k]=profile[k];
    delete record.profile[k];
   }
   for(const field of fields)if(Object.hasOwn(data[field],id))record[field]=data[field][id];
   const bytes=encode(record);
   const hash=await stage(name,bytes,old?.hash);
   root.users[id]={id,email:profile.email,hash};
   sizes.set(id,bytes.length);
  }
  for(const [id,entry] of Object.entries(manifest?.users||{})){
   if(!Object.hasOwn(data.users,id)){
    const name=userFile(id);
    await checked(name,entry.hash);
    plan[name]=null;sizes.delete(id);
   }
  }
  root.sessionHash=await stage("sessions.json",encode(data.sessions),manifest?.sessionHash);
  const next=await stage(index,encode(root),expected);
  if(Object.keys(plan).length){
   await atomicPrivateWrite(journal,encode(plan));
   await finish(plan);
  }
  expected=next;manifest=root;bytesById=sizes;prior=data;
 }
 async function promote(){
  if(index==="index.json")return;
  const target=file("index.json");
  if(await safeEntry(target))throw Error("Unexpected aspirant index");
  await fs.rename(filename,target);
  filename=target;index="index.json";
  const h=await fs.open(directory,"r");
  try{await h.sync();}finally{await h.close();}
 }
 return {read,write,verify,promote,needsMigration:()=>manifest?.schemaVersion!==3,size:id=>bytesById.get(id),
  total:async()=>[...bytesById.values()].reduce((a,b)=>a+b,0)+(await safeEntry(filename)).size+(await safeEntry(file("sessions.json"))).size+(await safeEntry(file(catalog))).size};
}
