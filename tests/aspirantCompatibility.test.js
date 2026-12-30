import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {normalizeAspirantEnv} from "../server/aspirantCompatibility.js";
import {openAspirantDatabase} from "../server/aspirantDatabase.js";
import {encryptBackup} from "../server/protectedBackup.js";
import {restoreEncryptedBackup} from "../server/dataProtection.js";

test("existing environment aliases are supported and conflicts refuse startup",()=>{
 assert.equal(normalizeAspirantEnv({STUDENT_DB_DIR:"/legacy"}).ASPIRANT_DB_DIR,"/legacy");
 assert.equal(normalizeAspirantEnv({STUDENT_MAIL_FROM:"old@example.test"}).ASPIRANT_MAIL_FROM,"old@example.test");
 assert.throws(()=>normalizeAspirantEnv({STUDENT_DB_DIR:"/legacy",ASPIRANT_DB_DIR:"/different"}),/Conflicting configuration: ASPIRANT_DB_DIR/);
});

test("legacy database and encrypted backup survive the Aspirant rename",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"aspirant-rename-")),key="ab".repeat(32);
 try{
  const dbdir=path.join(root,"account"),db=await openAspirantDatabase(path.join(root,"seed"),{key});
  await db.transact(d=>{d.users.existing={id:"existing",name:"Existing account"};d.quizHistory.existing={saved:{attemptId:"saved"}};});
  await fs.mkdir(dbdir);
  await fs.writeFile(path.join(dbdir,"aspirants.json"),JSON.stringify(await db.read()));
  await fs.writeFile(path.join(dbdir,".aspirants-initialized"),"schema=1");
  // Simulate the existing deployment's file and marker names.
  await fs.rename(path.join(dbdir,"aspirants.json"),path.join(dbdir,"students.json"));
  await fs.rename(path.join(dbdir,".aspirants-initialized"),path.join(dbdir,".students-initialized"));
  const legacy=await openAspirantDatabase(dbdir,{key});
  assert.equal((await legacy.read()).quizHistory.existing.saved.attemptId,"saved");
  await legacy.transact(d=>{d.users.existing.name="Retained";});
  assert.equal(JSON.parse(await fs.readFile(path.join(dbdir,"users/existing.json"),"utf8")).profile.name,"Retained");
  await assert.rejects(fs.stat(path.join(dbdir,"aspirants.json")),{code:"ENOENT"});
  const archive=path.join(root,"legacy.vnbak"),destination=path.join(root,"restored");
  await fs.writeFile(archive,encryptBackup(Buffer.from(JSON.stringify(await legacy.read())),"students",key));
  await restoreEncryptedBackup({source:archive,destination,kind:"aspirants",key});
  assert.equal((await (await openAspirantDatabase(destination,{key})).read()).users.existing.name,"Retained");
  await fs.unlink(path.join(dbdir,"index.json"));
  await assert.rejects(openAspirantDatabase(dbdir,{key}),/database missing/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
