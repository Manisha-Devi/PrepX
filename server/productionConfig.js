import {parseIndex} from "./aspirantFiles.js";
import {privateExclusions} from "./storageLayout.js";
import {normalizeAspirantEnv,resolveAspirantFiles} from "./aspirantCompatibility.js";
import path from "node:path";
import fs from "node:fs/promises";
import {backupKey,retentionCount,safeEntry,readRegular} from "./protectedBackup.js";
import {privateAspirantDirectory,decodeAspirantData} from "./aspirantDatabase.js";
import {monitoringConfig} from "./monitoring.js";
const token=/^[A-Za-z0-9_-]{32,128}$/;
const httpsOrigin=value=>{try{const u=new URL(value);return u.protocol==="https:"&&u.origin===value&&!u.username&&!u.password;}catch{return false;}};
export function validateProductionEnv(env){
 try{env=normalizeAspirantEnv(env);}catch(error){return {ok:false,errors:[error.message],warnings:[]};}
 const errors=[],warnings=[],need=(ok,name)=>{if(!ok)errors.push(name);};
 need(env.VN_REQUIRE_PRODUCTION==="true","VN_REQUIRE_PRODUCTION");
 need(path.isAbsolute(env.ASPIRANT_DB_DIR||""),"ASPIRANT_DB_DIR");
 need(path.isAbsolute(env.QUESTION_BANK_DIR||""),"QUESTION_BANK_DIR");
 need(path.isAbsolute(env.QUESTION_RESOURCE_DIR||""),"QUESTION_RESOURCE_DIR");
 need(path.isAbsolute(env.BACKUP_DIR||""),"BACKUP_DIR");
 need(token.test(env.QUESTION_BANK_ADMIN_TOKEN||""),"QUESTION_BANK_ADMIN_TOKEN");
 need(token.test(env.MONITOR_ADMIN_TOKEN||"")&&env.MONITOR_ADMIN_TOKEN!==env.QUESTION_BANK_ADMIN_TOKEN,"MONITOR_ADMIN_TOKEN");
 try{backupKey(env.BACKUP_ENCRYPTION_KEY);}catch{errors.push("BACKUP_ENCRYPTION_KEY");}
 try{retentionCount(env.BACKUP_KEEP||14);}catch{errors.push("BACKUP_KEEP");}
 need(env.ASPIRANT_AUTO_BACKUP!=="false"&&env.QUESTION_AUTO_BACKUP!=="false","AUTO_BACKUP");
 need(!!env.CORS_ORIGINS&&env.CORS_ORIGINS.split(",").every(s=>httpsOrigin(s.trim())),"CORS_ORIGINS");
 need(!env.TRUST_PROXY_HOPS||/^[1-5]$/.test(env.TRUST_PROXY_HOPS),"TRUST_PROXY_HOPS");
 need(!env.PORT||(/^\d+$/.test(env.PORT)&&Number(env.PORT)>0&&Number(env.PORT)<=65535),"PORT");
 need(!env.BACKUP_PASSWORD||env.BACKUP_PASSWORD.length>=16,"BACKUP_PASSWORD");
 if(!env.BACKUP_PASSWORD)warnings.push("Legacy ZIP download disabled");
 const mail=[env.ASPIRANT_MAIL_API_KEY,env.ASPIRANT_MAIL_FROM,env.ASPIRANT_APP_URL];
 if(mail.some(Boolean))need(mail.every(Boolean)&&httpsOrigin(env.ASPIRANT_APP_URL),"ASPIRANT_MAIL_CONFIGURATION");
 else warnings.push("Aspirant email delivery not configured");
 try{monitoringConfig(env);}catch{errors.push("MONITOR_CONFIGURATION");}
 need(/^[a-f0-9]{40}$/.test(env.VN_RELEASE_SHA||""),"VN_RELEASE_SHA");
 return {ok:!errors.length,errors,warnings};
}
export async function assertProductionStorage(env,codeDataDir){
 const result=validateProductionEnv(env);
 if(!result.ok)throw Error("Production configuration invalid: "+result.errors.join(", "));
 env=normalizeAspirantEnv(env);
 const bank=await fs.realpath(env.QUESTION_BANK_DIR),resources=await fs.realpath(env.QUESTION_RESOURCE_DIR);
 for(const dir of [bank,resources])if(!(await safeEntry(dir,true)))throw Error("Persistent question storage missing");
 const aspirant=await privateAspirantDirectory(env.ASPIRANT_DB_DIR,privateExclusions(codeDataDir,env.ASPIRANT_DB_DIR,"aspirants",bank,resources));
 await privateAspirantDirectory(env.BACKUP_DIR,[...privateExclusions(codeDataDir,env.BACKUP_DIR,"backups",bank,resources),aspirant]);
 // Strict production never silently initializes a missing aspirant database.
 const database=await resolveAspirantFiles(aspirant);
 if(!database.existing)throw Error("Existing aspirant database required; provision or restore explicitly offline");
 if(!await safeEntry(env.BACKUP_DIR,true))throw Error("Existing backup directory required");
 parseIndex(await readRegular(database.filename),decodeAspirantData);
 return result;
}
export function readiness({monitor,bankValidated,strict,release}){
 const s=monitor.snapshot(),db=s.database;
 const fresh=Number.isFinite(db.checkedAt)&&Date.now()-db.checkedAt<Math.max(180000,3*(monitor.intervalMs||60000));
 const backups=Object.values(s.backups).every(b=>b.enabled&&b.state==="healthy"&&Number.isFinite(b.lastSuccessAt)&&Date.now()-b.lastSuccessAt<(monitor.backupMaxAgeHours||26)*3600000);
 const ok=Boolean(strict&&bankValidated&&db.state==="healthy"&&fresh&&backups);
 return {ok,release:/^[a-f0-9]{40}$/.test(release||"")?release:null};
}
