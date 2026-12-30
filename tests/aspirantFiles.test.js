import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {openAspirantDatabase} from "../server/aspirantDatabase.js";
import {sha256} from "../server/protectedBackup.js";
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"prepx-shards-"));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 return dir;
}
test("legacy migration preserves sessions and catalog, isolates writes and counts UTF-8 bytes",async t=>{
 const dir=await fixture(t);
 const original={schemaVersion:1,users:{a:{id:"a",name:"अजय"},b:{id:"b",name:"Example"}},sessions:{test:{userId:"b"}},catalog:{hidden:["test"]},settings:{},quizHistory:{a:{old:{score:7}}},questionProgress:{},bookmarks:{},wrongQuestions:{},revision:{},activeExams:{},dailyActivity:{},sync:{}};
 await fs.writeFile(path.join(dir,"aspirants.json"),JSON.stringify(original));
 const db=await openAspirantDatabase(dir);
 assert.deepEqual(await db.read(),original);
 const a=path.join(dir,"users/a.json"),b=path.join(dir,"users/b.json");
 const before=await fs.stat(b),bytes=db.storageBytes("a");
 assert.equal(bytes,(await fs.stat(a)).size);
 assert.equal(JSON.parse(await fs.readFile(a)).quizHistory.old.score,7);
 assert.equal(JSON.parse(await fs.readFile(path.join(dir,"sessions.json"))).test.userId,"b");
 await db.transact(d=>{d.bookmarks.a={one:{questionId:"Q1"}};});
 assert.ok(db.storageBytes("a")>bytes);
 assert.equal(db.storageBytes("a"),(await fs.stat(a)).size);
 assert.equal((await fs.stat(b)).ino,before.ino);
 const next=await openAspirantDatabase(dir);
 assert.deepEqual(await next.read(),await db.read());
 await next.transact(d=>{delete d.users.b;delete d.sessions.test;});
 await assert.rejects(fs.access(b),{code:"ENOENT"});
 await assert.rejects(next.transact(d=>{d.users["../escape"]={id:"../escape"};}),/Invalid aspirant ID/);
 await fs.writeFile(a,"{}");
 await assert.rejects(next.transact(d=>{d.users.a.name="edit";}),/changed or is corrupt/);
 await assert.rejects(openAspirantDatabase(dir),/changed or is corrupt/);
});
test("restart completes a partially published update",async t=>{
 const dir=await fixture(t),db=await openAspirantDatabase(dir);
 await db.transact(d=>{d.users.a={id:"a",name:"Old"};});
 const index=path.join(dir,"aspirants.json"),old=await fs.readFile(index);
 await db.transact(d=>{d.users.a.name="New";});
 const updated=await fs.readFile(index);
 await fs.writeFile(index+".next",updated);
 await fs.writeFile(index,old);
 await fs.writeFile(path.join(dir,".aspirant-commit"),JSON.stringify({"users/a.json":sha256(await fs.readFile(path.join(dir,"users/a.json"))),"aspirants.json":sha256(updated)}));
 assert.equal((await (await openAspirantDatabase(dir)).read()).users.a.name,"New");
});
