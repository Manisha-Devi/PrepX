import {decryptBackup} from "../server/protectedBackup.js";
const backupTestKey="ab".repeat(32);
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openAspirantDatabase, privateAspirantDirectory } from "../server/aspirantDatabase.js";
import { hashPassword, verifyPassword, newSessionToken, digestSessionToken } from "../server/aspirantSecurity.js";
test("serialized writes, rollback, persistence and backup", async () => {
 const dir = await fs.mkdtemp(path.join(os.tmpdir(),"vidyaneer-"));
 try {
  const db = await openAspirantDatabase(dir,{key:backupTestKey});
  await Promise.all(Array.from({length:20},()=>db.transact(d=>{d.dailyActivity.count=(d.dailyActivity.count||0)+1;})));
  await assert.rejects(db.transact(d=>{d.dailyActivity.count=0;throw Error("abort");}));
  assert.equal((await db.read()).dailyActivity.count,20);
  const backup=await db.backup();
  assert.equal(JSON.parse(decryptBackup(await fs.readFile(backup),"aspirants",backupTestKey).toString("utf8")).dailyActivity.count,20);
  const reopened=await openAspirantDatabase(dir,{key:backupTestKey});
  assert.equal((await reopened.read()).dailyActivity.count,20);
 } finally {await fs.rm(dir,{recursive:true,force:true});}
});
test("password and session primitives",async()=>{
 const password="test-password-123";
 const hash=await hashPassword(password);
 assert.notEqual(hash,password);
 assert.equal(await verifyPassword(password,hash),true);
 assert.equal(await verifyPassword("wrong",hash),false);
 const token=newSessionToken();
 assert.equal(token.length,64);
 assert.notEqual(digestSessionToken(token),token);
});

test("private aspirant storage rejects overlapping roots and unsafe file links",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"vn-private-"));
 try{
  const bank=path.join(dir,"bank"),aspirant=path.join(dir,"aspirant"),alias=path.join(dir,"alias");
  await fs.mkdir(bank);await fs.symlink(bank,alias,"dir");
  await assert.rejects(privateAspirantDirectory(path.join(alias,"aspirants"),[bank]),/must be separate/);
  await assert.rejects(privateAspirantDirectory(dir,[bank]),/must be separate/);
  assert.equal(await privateAspirantDirectory(aspirant,[bank]),path.join(await fs.realpath(dir),"aspirant"));
  await fs.mkdir(aspirant);
  const external=path.join(bank,"data.json");await fs.writeFile(external,"{}");
  const file=path.join(aspirant,"aspirants.json");
  await fs.symlink(external,file);
  await assert.rejects(openAspirantDatabase(aspirant,{key:backupTestKey}),/Invalid private database entry/);
  await fs.unlink(file);
  await fs.link(external,file);
  await assert.rejects(openAspirantDatabase(aspirant,{key:backupTestKey}),/Invalid private database entry/);
  await fs.unlink(file);
  const db=await openAspirantDatabase(aspirant,{key:backupTestKey});
  await fs.symlink(bank,path.join(aspirant,"backups"),"dir");
  await assert.rejects(db.backup(),/Invalid private database entry/);
  assert.equal(await fs.readFile(external,"utf8"),"{}");
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
