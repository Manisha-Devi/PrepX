import fs from "node:fs/promises";
import path from "node:path";
import {randomUUID,randomBytes,createCipheriv,createDecipheriv,createHash} from "node:crypto";
import {constants} from "node:fs";

export const MAX_BACKUP_BYTES=128*1024*1024;
export const sha256=bytes=>createHash("sha256").update(bytes).digest("hex");
export function backupKey(value){
 if(typeof value!=="string"||!/^[a-fA-F0-9]{64}$/.test(value))throw Error("BACKUP_ENCRYPTION_KEY must be 64 hexadecimal characters");
 return Buffer.from(value,"hex");
}
export async function safeEntry(filename,directory=false){
 const s=await fs.lstat(filename).catch(e=>{if(e.code==="ENOENT")return null;throw e;});
 if(s&&(s.isSymbolicLink()||!(directory?s.isDirectory():s.isFile())||(!directory&&s.nlink!==1)))throw Error("Invalid private database entry");
 return s;
}
export async function privateFolder(folder){
 if(!path.isAbsolute(folder))throw Error("Absolute private backup directory required");
 await safeEntry(folder,true);await fs.mkdir(folder,{recursive:true,mode:0o700});await safeEntry(folder,true);await fs.chmod(folder,0o700);
 return folder;
}
export async function readRegular(file,max=MAX_BACKUP_BYTES){
 await safeEntry(file);
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
 try{
  const s=await handle.stat();if(!s.isFile()||s.nlink!==1||s.size>max)throw Error("Invalid or oversized data file");
  const bytes=await handle.readFile();if(bytes.length>max)throw Error("Oversized data file");return bytes;
 }finally{await handle.close();}
}
export async function atomicPrivateWrite(target,bytes){
 const temp=target+"."+randomUUID()+".tmp";
 await safeEntry(target);
 let handle;
 try{
  handle=await fs.open(temp,"wx",0o600);await handle.writeFile(bytes);await handle.sync();await handle.close();handle=null;
  await safeEntry(target);await fs.rename(temp,target);
  // A rename has committed: do not report rollback if directory sync is unavailable.
  try{const dir=await fs.open(path.dirname(target),"r");try{await dir.sync();}finally{await dir.close();}}
  catch{console.warn("Database directory sync unavailable; check filesystem durability");}
 }finally{if(handle)await handle.close().catch(()=>{});await fs.rm(temp,{force:true}).catch(()=>{});}
}
const header=kind=>{
 if(!["aspirants","students","question-bank"].includes(kind))throw Error("Unknown backup kind");
 return Buffer.from("VNBACKUP1:"+kind+"\n","utf8");
};
export function encryptBackup(bytes,kind,key){
 const plain=Buffer.from(bytes);if(plain.length>MAX_BACKUP_BYTES)throw Error("Backup exceeds 128 MiB safety limit");
 const aad=header(kind),iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",backupKey(key),iv);
 cipher.setAAD(aad);
 return Buffer.concat([aad,iv,cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
}
export function decryptBackup(bytes,kind,key){
 const data=Buffer.from(bytes);
 // Authenticate the exact original header; do not rewrite encrypted archives.
 const admissible=kind==="aspirants"||kind==="students"?["aspirants","students"]:[kind];
 const aad=admissible.map(header).find(h=>data.subarray(0,h.length).equals(h))||header(kind);
 if(data.length<aad.length+28||data.length>MAX_BACKUP_BYTES+128||!data.subarray(0,aad.length).equals(aad))throw Error("Invalid backup format or kind");
 const decipher=createDecipheriv("aes-256-gcm",backupKey(key),data.subarray(aad.length,aad.length+12));
 decipher.setAAD(aad);decipher.setAuthTag(data.subarray(-16));
 try{return Buffer.concat([decipher.update(data.subarray(aad.length+12,-16)),decipher.final()]);}
 catch{throw Error("Backup authentication failed (wrong key or damaged backup)");}
}
export function retentionCount(value=14){
 if(!/^\d+$/.test(String(value))||Number(value)<2||Number(value)>365)throw Error("BACKUP_KEEP must be 2–365");
 return Number(value);
}
export async function saveEncryptedBackup({folder,kind,bytes,key,keep=14,verify=()=>{}}){
 keep=retentionCount(keep);backupKey(key);await privateFolder(folder);
 const target=path.join(folder,kind+"-"+new Date().toISOString().replace(/[:.]/g,"-")+"-"+randomUUID()+".vnbak");
 const encrypted=encryptBackup(bytes,kind,key);
 await atomicPrivateWrite(target,encrypted);
 // Do not prune anything until the new archive has been read back and authenticated.
 const restored=decryptBackup(await readRegular(target,MAX_BACKUP_BYTES+128),kind,key);
 if(!restored.equals(Buffer.from(bytes)))throw Error("Backup readback mismatch");
 await verify(restored);
 const pattern=new RegExp("^"+kind+"-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-\\d{3}Z-[a-f0-9-]{36}\\.vnbak$");
 const entries=(await fs.readdir(folder,{withFileTypes:true})).filter(e=>e.isFile()&&pattern.test(e.name));
 // Always retain this verified backup, even if clocks move backwards.
 const others=entries.map(e=>e.name).filter(n=>n!==path.basename(target)).sort().reverse();
 for(const name of others.slice(keep-1)){
  const candidate=path.join(folder,name);
  // Keep unknown/damaged/key-rotated archives for explicit operator review.
  try{decryptBackup(await readRegular(candidate,MAX_BACKUP_BYTES+128),kind,key);}
  catch{console.warn("Backup rotation skipped an unverifiable archive");continue;}
  await fs.unlink(candidate);
 }
 return target;
}
export function scheduleBackups(task,{intervalMs=86400000,onError=()=>console.error("Encrypted backup failed")}={}){
 let running=false;
 const run=async()=>{if(running)return false;running=true;try{await task();return true;}catch{onError();return false;}finally{running=false;}};
 const first=run();
 const timer=setInterval(()=>{void run();},intervalMs);timer.unref?.();
 return {first,run,stop:()=>clearInterval(timer)};
}
