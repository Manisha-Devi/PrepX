import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {openAspirantDatabase} from "../server/aspirantDatabase.js";
import {encryptBackup,decryptBackup,scheduleBackups} from "../server/protectedBackup.js";
import {backupQuestionBank,restoreEncryptedBackup} from "../server/dataProtection.js";
import {createQuestionBankService} from "../server/questionBank.js";
import JSZip from "jszip";
import {fileURLToPath} from "node:url";
const key="ab".repeat(32),wrong="cd".repeat(32);
const question={question:"Sample <b>question</b>",options:["A","B"],answer:0,level:0};
async function temp(fn){const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-protection-"));try{await fn(root);}finally{await fs.rm(root,{recursive:true,force:true});}}
test("aspirant backups authenticated, rotated, and restored without replacing live data",()=>temp(async root=>{
 const dir=path.join(root,"aspirants"),db=await openAspirantDatabase(dir,{key,keep:2});
 await db.transact(d=>{d.users.u={name:"Private Aspirant",email:"private@example.test",resetToken:{digest:"used"},verifyToken:{digest:"old"}};d.sessions.old={userId:"u"};d.quizHistory.u={attempt:{correct:1}};d.activeExams.u={next:{answers:[0]}};d.settings.u={dark:true};});
 const folder=path.join(dir,"backups");
 const first=await db.backup();
 await fs.writeFile(path.join(folder,"aspirants-legacy.json"),"legacy");
 await fs.writeFile(path.join(folder,"notes.txt"),"keep");
 await db.backup();
 const last=await db.backup();
 const listing=await fs.readdir(folder);
 assert.equal(listing.filter(x=>x.endsWith(".vnbak")).length,2);
 assert.ok(!listing.includes(path.basename(first)));
 assert.ok(listing.includes("aspirants-legacy.json"));assert.ok(listing.includes("notes.txt"));
 const ciphertext=await fs.readFile(last);
 assert.ok(!ciphertext.includes(Buffer.from("Private Aspirant")));assert.equal((await fs.stat(last)).mode&0o777,0o600);
 assert.throws(()=>decryptBackup(ciphertext,"aspirants",wrong),/authentication failed/);
 const changed=Buffer.from(ciphertext);changed[changed.length-1]^=1;
 assert.throws(()=>decryptBackup(changed,"aspirants",key),/authentication failed/);
 const damaged=path.join(root,"damaged.vnbak");await fs.writeFile(damaged,changed);
 const dest=path.join(root,"restored");
 await assert.rejects(restoreEncryptedBackup({source:damaged,destination:dest,kind:"aspirants",key}),/authentication failed/);
 await assert.rejects(fs.stat(dest),{code:"ENOENT"});
 await assert.rejects(restoreEncryptedBackup({source:last,destination:dir,kind:"aspirants",key}),/already exists/);
 await restoreEncryptedBackup({source:last,destination:dest,kind:"aspirants",key});
 const restored=await openAspirantDatabase(dest,{key}),data=await restored.read();
 assert.equal(data.users.u.email,"private@example.test");assert.equal(data.quizHistory.u.attempt.correct,1);
 assert.deepEqual(data.activeExams.u.next.answers,[0]);assert.equal(data.settings.u.dark,true);
 assert.deepEqual(data.sessions,{});assert.equal(data.users.u.resetToken,undefined);assert.equal(data.users.u.verifyToken,undefined);
 assert.ok((await db.read()).sessions.old);
}));
test("invalid, missing and externally changed database fails closed without data overwrite",()=>temp(async root=>{
 for(const [i,bad] of ["null","{}","{broken","[]"].entries()){
  const dir=path.join(root,"bad"+i);await fs.mkdir(dir);const target=path.join(dir,"aspirants.json");await fs.writeFile(target,bad);
  await assert.rejects(openAspirantDatabase(dir),/corrupt or invalid/);assert.equal(await fs.readFile(target,"utf8"),bad);
 }
 const dir=path.join(root,"live"),db=await openAspirantDatabase(dir,{key}),file=path.join(dir,"aspirants.json");
 await db.transact(d=>{d.dailyActivity.count=9;});
 const before=await fs.readFile(file,"utf8");
 await assert.rejects(db.transact(d=>{d.users=null;}),/Invalid database collection/);
 assert.equal(await fs.readFile(file,"utf8"),before);
 await fs.writeFile(file,"{corrupt");
 await assert.rejects(db.transact(d=>{d.dailyActivity.count=0;}),/changed or is corrupt/);
 assert.equal((await db.read()).dailyActivity.count,9);assert.equal(await fs.readFile(file,"utf8"),"{corrupt");
 await assert.rejects(db.backup(),/changed or is corrupt/);
 await fs.unlink(file);await assert.rejects(openAspirantDatabase(dir),/database missing/);await assert.rejects(fs.stat(file),{code:"ENOENT"});
 const empty=await openAspirantDatabase(path.join(root,"new"),{key:""});
 await assert.rejects(empty.backup(),/BACKUP_ENCRYPTION_KEY/);
}));
test("encrypted question bank restore keeps IDs, counter and resources, rejects unsafe archive",()=>temp(async root=>{
 const dataDirectory=path.join(root,"data"),assetDirectory=path.join(root,"bank"),resourceDirectory=path.join(root,"resources"),folder=path.join(root,"vault");
 await fs.mkdir(dataDirectory);await fs.mkdir(assetDirectory);await fs.mkdir(resourceDirectory);
 const bank=createQuestionBankService({assetDirectory,resourceDirectory});
 const imported=await bank.importUploadedFiles([{filename:"Sample",questions:[question]}]);assert.equal(imported.imported,1);
 const data=JSON.parse(await fs.readFile(path.join(assetDirectory,"Sample.json"),"utf8"));
 await fs.mkdir(path.join(resourceDirectory,data.metadata.resources));
 await fs.writeFile(path.join(resourceDirectory,data.metadata.resources,"image.png"),Buffer.from([1,2,3]));
 await fs.writeFile(path.join(dataDirectory,"notes.txt"),"notes");
 const archive=await backupQuestionBank({dataDirectory,assetDirectory,resourceDirectory,withSnapshot:bank.withSnapshot,folder,key,keep:2});
 const target=path.join(root,"restored-bank");
 await restoreEncryptedBackup({source:archive,destination:target,kind:"question-bank",key});
 const bankDir=path.join(target,"data","json"),resources=path.join(target,"data","resources");
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(bankDir,"Sample.json"),"utf8")),data);
 assert.deepEqual(await fs.readFile(path.join(bankDir,".serial-counter")),await fs.readFile(path.join(assetDirectory,".serial-counter")));
 assert.deepEqual(await fs.readFile(path.join(resources,data.metadata.resources,"image.png")),Buffer.from([1,2,3]));
 assert.equal(await fs.readFile(path.join(target,"data","notes.txt"),"utf8"),"notes");
 assert.equal((await createQuestionBankService({assetDirectory:bankDir,resourceDirectory:resources}).listFiles()).length,1);
 await fs.writeFile(path.join(assetDirectory,"Broken.json"),"null");
 await assert.rejects(backupQuestionBank({dataDirectory,assetDirectory,resourceDirectory,withSnapshot:bank.withSnapshot,folder,key,keep:2}),/invalid question data/);
 assert.equal((await fs.readdir(folder)).filter(x=>x.endsWith(".vnbak")).length,1);
 const zip=new JSZip();zip.file("data/../escape.txt","unsafe");const malicious=path.join(root,"bad.vnbak");
 await fs.writeFile(malicious,encryptBackup(await zip.generateAsync({type:"nodebuffer"}),"question-bank",key));
 await assert.rejects(restoreEncryptedBackup({source:malicious,destination:path.join(root,"unsafe"),kind:"question-bank",key}),/Unsafe backup archive path/);
 await assert.rejects(fs.stat(path.join(root,"unsafe")),{code:"ENOENT"});
}));
test("automatic scheduler starts immediately, avoids overlapping runs and reports failure",async()=>{
 let release,calls=0,errors=0;
 const schedule=scheduleBackups(async()=>{calls++;if(calls===1)await new Promise(r=>release=r);else throw Error("test");},{intervalMs:60000,onError:()=>errors++});
 try{assert.equal(calls,1);assert.equal(await schedule.run(),false);release();assert.equal(await schedule.first,true);assert.equal(await schedule.run(),false);assert.equal(errors,1);}
 finally{schedule.stop();}
});

test("existing bundled question bank survives encrypted backup and restore",()=>temp(async root=>{
 const dataDirectory=fileURLToPath(new URL("../server/data/",import.meta.url)),assetDirectory=path.join(dataDirectory,"json"),resourceDirectory=path.join(dataDirectory,"resources");
 const bank=createQuestionBankService({assetDirectory,resourceDirectory});
 const before=await bank.listFiles();
 assert.ok(before.length>0);
 const archive=await backupQuestionBank({dataDirectory,assetDirectory,resourceDirectory,withSnapshot:bank.withSnapshot,folder:path.join(root,"vault"),key,keep:2});
 const destination=path.join(root,"restored");
 await restoreEncryptedBackup({source:archive,destination,kind:"question-bank",key});
 const after=await createQuestionBankService({assetDirectory:path.join(destination,"data","json"),resourceDirectory:path.join(destination,"data","resources")}).listFiles();
 const stable=files=>files.map(({updatedAt,...entry})=>entry);
 assert.deepEqual(stable(after),stable(before));
}));
