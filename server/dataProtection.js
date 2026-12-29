import fs from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import {Writable} from "node:stream";
import {pipeline} from "node:stream/promises";
import {buildBackup} from "./backup.js";
import {createQuestionBankService,normalizeFilename} from "./questionBank.js";
import {decodeAspirantData} from "./aspirantDatabase.js";
import {atomicPrivateWrite,readRegular,safeEntry,decryptBackup,saveEncryptedBackup,MAX_BACKUP_BYTES} from "./protectedBackup.js";

export async function validateQuestionBankDirectory(assetDirectory,resourceDirectory){
 const entries=await fs.readdir(assetDirectory,{withFileTypes:true});
 const files=entries.filter(e=>e.isFile()&&e.name.endsWith(".json"));
 for(const entry of entries)if(entry.isSymbolicLink())throw Error("Unsafe question-bank entry");
 for(const entry of files)if(normalizeFilename(entry.name)+".json"!==entry.name)throw Error("Invalid question-bank filename");
 const service=createQuestionBankService({assetDirectory,resourceDirectory});
 if((await service.listFiles()).length!==files.length)throw Error("Question-bank contains invalid question data");
 const counter=path.join(assetDirectory,".serial-counter");
 if(await safeEntry(counter)){
  const value=JSON.parse((await readRegular(counter)).toString("utf8"));
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.entries(value).some(([k,v])=>!/^JSON\/\d{4}\/(0[1-9]|1[0-2])\/$/.test(k)||!Number.isSafeInteger(v)||v<0))throw Error("Invalid question-bank counter");
 }
 return files.length;
}
async function collectBounded(stream,budget){
 const chunks=[];
 await pipeline(stream,new Writable({write(chunk,_encoding,callback){
  budget.remaining-=chunk.length;
  if(budget.remaining<0)return callback(Error("Backup exceeds configured safety limit"));
  chunks.push(Buffer.from(chunk));callback();
 }}));
 return Buffer.concat(chunks);
}
async function parseBankArchive(bytes){
 const zip=await JSZip.loadAsync(bytes);
 const entries=Object.values(zip.files);
 if(entries.length>20000)throw Error("Too many backup entries");
 for(const entry of entries){
  const original=entry.unsafeOriginalName||entry.name;
  const parts=original.replace(/\/$/,"").split("/");
  if(parts[0]!=="data"||parts.some(p=>!p||p==="."||p===".."||/[\\:\x00-\x1f\x7f]/.test(p))||original!==entry.name)throw Error("Unsafe backup archive path");
 }
 return entries;
}
export async function backupQuestionBank({dataDirectory,assetDirectory,resourceDirectory,withSnapshot,folder,key,keep}){
 const bytes=await withSnapshot(async()=>{
  await validateQuestionBankDirectory(assetDirectory,resourceDirectory);
  const zip=await buildBackup({dataDirectory,assetDirectory,resourceDirectory});
  // Bound compressed archive memory rather than collecting an unbounded ZIP.
  return collectBounded(zip.generateNodeStream({streamFiles:true,compression:"DEFLATE",compressionOptions:{level:3}}),{remaining:MAX_BACKUP_BYTES});
 });
 return saveEncryptedBackup({folder,kind:"question-bank",bytes,key,keep,verify:parseBankArchive});
}
// Restore only to a new directory. Never replace the current database or bank.
export async function restoreEncryptedBackup({source,destination,kind,key}){
 if(!path.isAbsolute(source)||!path.isAbsolute(destination))throw Error("Absolute restore paths required");
 if(await fs.lstat(destination).catch(e=>{if(e.code==="ENOENT")return null;throw e;}))throw Error("Restore destination already exists; choose a new directory");
 const bytes=decryptBackup(await readRegular(source,MAX_BACKUP_BYTES+128),kind,key);
 const stage=await fs.mkdtemp(path.join(path.dirname(destination),".prepx-restore-"));
 try{
  await fs.chmod(stage,0o700);
  if(kind==="aspirants"||kind==="students"){
   const data=decodeAspirantData(bytes);
   // Rollback must not resurrect revoked sessions or previously used reset links.
   data.sessions={};
   for(const user of Object.values(data.users)){if(user&&typeof user==="object"){delete user.verifyToken;delete user.resetToken;}}
   await atomicPrivateWrite(path.join(stage,"aspirants.json"),Buffer.from(JSON.stringify(data,null,2)+"\n"));
   await atomicPrivateWrite(path.join(stage,".aspirants-initialized"),Buffer.from("schema=1\n"));
  }else if(kind==="question-bank"){
   const budget={remaining:512*1024*1024};
   for(const entry of await parseBankArchive(bytes)){
    const target=path.join(stage,entry.name);
    if(entry.dir){await fs.mkdir(target,{recursive:true,mode:0o700});continue;}
    await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
    await atomicPrivateWrite(target,await collectBounded(entry.nodeStream("nodebuffer"),budget));
   }
   await validateQuestionBankDirectory(path.join(stage,"data","json"),path.join(stage,"data","resources"));
  }else throw Error("Unknown backup kind");
  if(await fs.lstat(destination).catch(e=>{if(e.code==="ENOENT")return null;throw e;}))throw Error("Restore destination already exists");
  await fs.rename(stage,destination);
  return destination;
 }finally{await fs.rm(stage,{recursive:true,force:true});}
}
