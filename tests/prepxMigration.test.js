import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { openAspirantDatabase } from "../server/aspirantDatabase.js";
import { migrate } from "../scripts/migratePrepX.mjs";

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),"prepx-test-"));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const dir = path.join(root,"vidyaneer-students");
  // Offline migration accepts the original single-file schema.
  await fs.mkdir(dir);
  const data={schemaVersion:1,users:{a:{id:"a"}},quizHistory:{a:[{score:7}]},sessions:{},settings:{},questionProgress:{},bookmarks:{},wrongQuestions:{},revision:{},activeExams:{},dailyActivity:{},sync:{}};
  await fs.writeFile(path.join(dir,"aspirants.json"),JSON.stringify(data));
  await fs.writeFile(path.join(dir,".aspirants-initialized"),"schema=1");
  return {root,dir};
}
test("offline migration preserves records and archives without overwriting",async t=>{
  const {root,dir}=await fixture(t);
  await fs.rename(path.join(dir,"aspirants.json"),path.join(dir,"students.json"));
  await fs.rename(path.join(dir,".aspirants-initialized"),path.join(dir,".students-initialized"));
  const archives=path.join(root,"vidyaneer-backups");
  await fs.mkdir(archives);
  await fs.writeFile(path.join(archives,"example.vnbak"),"archive bytes");
  const preview=await migrate(root);
  assert.equal(preview.aspirants,1);
  await assert.rejects(fs.access(preview.db));
  const {db,backups}=await migrate(root,true);
  assert.deepEqual(await fs.readFile(path.join(db,"aspirants.json")),await fs.readFile(path.join(dir,"students.json")));
  assert.equal(await fs.readFile(path.join(backups,"example.vnbak"),"utf8"),"archive bytes");
  await openAspirantDatabase(db);
  await assert.rejects(migrate(root,true),/Destination exists/);
});
test("corrupt databases and linked backups block copying",async t=>{
  const {root,dir}=await fixture(t);
  await fs.symlink(dir,path.join(root,"vidyaneer-backups"));
  await assert.rejects(migrate(root,true),/Invalid private/);
  await fs.writeFile(path.join(dir,"aspirants.json"),"{}");
  await assert.rejects(migrate(root,true),/corrupt/);
  await assert.rejects(fs.access(path.join(root,"prepx-aspirants")));
});
