import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import path from "node:path";
import fs from "node:fs/promises";
import os from "node:os";
import {openAspirantDatabase} from "../server/aspirantDatabase.js";
import {sha256,decryptBackup} from "../server/protectedBackup.js";
import {restoreEncryptedBackup} from "../server/dataProtection.js";

const key="df".repeat(32);
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"individual-"));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const dir=path.join(root,"private");
 await fs.mkdir(dir);
 const a=randomUUID(),b=randomUUID();
 const seed=await openAspirantDatabase(path.join(root,"seed"));
 const data=await seed.read();
 data.users[a]={id:a,name:"अभ्यास",email:"a@example.com",passwordHash:"example",logins:[1]};
 data.users[b]={id:b,email:"b@example.com"};
 for(const k of ["settings","bookmarks","quizHistory","questionProgress","activeExams","revision","wrongQuestions","sync","dailyActivity"])data[k][a]={saved:"हिन्दी"};
 data.sessions.example={userId:a,expiresAt:42};
 data.catalog={version:1,defaultExam:"JKSSB JA"};
 await fs.writeFile(path.join(dir,"aspirants.json"),JSON.stringify(data));
 return {root,dir,data,a,b,file:id=>path.join(dir,"users",id+".json")};
}
test("migrate, verify encrypted rollback copy, update one UUID, restart and restore",async t=>{
 const {root,dir,data,a,b,file}=await fixture(t);
 const db=await openAspirantDatabase(dir,{key});
 assert.deepEqual(await db.read(),data);
 await assert.rejects(fs.stat(path.join(dir,"aspirants.json")),{code:"ENOENT"});
 const archive=path.join(dir,"backups","pre-split");
 const source=path.join(archive,(await fs.readdir(archive))[0]);
 assert.deepEqual(JSON.parse(decryptBackup(await fs.readFile(source),"aspirants",key)),data);
 const destination=path.join(root,"restore");
 await restoreEncryptedBackup({source,destination,key,kind:"aspirants"});
 const restored=await openAspirantDatabase(destination,{key});
 assert.deepEqual(await restored.read(),{...data,sessions:{}});
 const before=await fs.stat(file(b));
 const size=await db.storageBytes(a);
 assert.equal(size,(await fs.stat(file(a))).size);
 const own=JSON.parse(await fs.readFile(file(a)));
 assert.equal(own.authentication.passwordHash,"example");
 assert.equal(own.profile.passwordHash,undefined);
 assert.equal(own.sessions,undefined);
 assert.ok(!JSON.stringify(own).includes("b@example"));
 const idx=await fs.readFile(path.join(dir,"index.json"),"utf8");
 assert.ok(!idx.includes("passwordHash")&&!idx.includes("हिन्दी"));
 await Promise.all(Array.from({length:8},()=>db.transact(d=>{d.bookmarks[a].saved+="नया";})));
 assert.equal((await fs.stat(file(b))).ino,before.ino);
 assert.equal((await fs.stat(file(b))).mtimeMs,before.mtimeMs);
 assert.equal(await db.storageBytes(a),size+8*Buffer.byteLength("नया"));
 const reopened=await openAspirantDatabase(dir,{key});
 assert.deepEqual(await reopened.read(),await db.read());
 await reopened.transact(d=>{delete d.users[b];});
 await assert.rejects(fs.stat(file(b)),{code:"ENOENT"});
 assert.equal((await reopened.health()).state,"healthy");
});
test("failed migration preserves source and rejects unsafe identifiers",async t=>{
 const {dir,data}=await fixture(t);
 const file=path.join(dir,"aspirants.json");
 await assert.rejects(openAspirantDatabase(dir,{key:"invalid"}));
 assert.deepEqual(JSON.parse(await fs.readFile(file)),data);
 data.users["../unsafe"]={};
 await fs.writeFile(file,JSON.stringify(data));
 await assert.rejects(openAspirantDatabase(dir,{key}),/Invalid aspirant ID/);
 assert.deepEqual(JSON.parse(await fs.readFile(file)),data);
});

test("upgrade deployed v2 index without losing sessions, auth or admin settings",async t=>{
 const {dir,a,b,file,data}=await fixture(t);
 await fs.mkdir(path.join(dir,"users"));
 const index={...data,schemaVersion:2,users:{}};
 for(const id of [a,b]){
  const record={profile:data.users[id]};
  for(const field of ["settings","quizHistory","questionProgress","bookmarks","wrongQuestions","revision","activeExams","dailyActivity","sync"]){
   if(data[field][id])record[field]=data[field][id];
   index[field]={};
  }
  const bytes=Buffer.from(JSON.stringify(record));
  await fs.writeFile(file(id),bytes);
  index.users[id]={id,email:data.users[id].email,hash:sha256(bytes)};
 }
 const sessions=Buffer.from(JSON.stringify(data.sessions));
 await fs.writeFile(path.join(dir,"sessions.json"),sessions);
 index.sessionHash=sha256(sessions);delete index.sessions;
 await fs.writeFile(path.join(dir,"aspirants.json"),JSON.stringify(index));
 const db=await openAspirantDatabase(dir,{key});
 assert.deepEqual(await db.read(),data);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir,"admin/catalog.json"))),data.catalog);
 assert.equal(JSON.parse(await fs.readFile(file(a))).authentication.passwordHash,"example");
 assert.equal(JSON.parse(await fs.readFile(path.join(dir,"index.json"))).catalog,undefined);
 assert.deepEqual(await (await openAspirantDatabase(dir,{key})).read(),data);
});
