import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {verify} from "../scripts/verifyDeployment.mjs";
test("release manifest binds actual built assets and rejects missing asset",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-release-"));
 try{
  await fs.mkdir(path.join(root,"assets"));await fs.writeFile(path.join(root,"index.html"),'<script src="/assets/app.js"></script>');
  for(const name of ["_headers","sw.js","assets/app.js"])await fs.writeFile(path.join(root,name),"fixture");
  const script=new URL("../scripts/releaseManifest.mjs",import.meta.url);
  const env={...process.env,CF_PAGES_COMMIT_SHA:"a".repeat(40)};
  execFileSync(process.execPath,[script.pathname,"--outDir",root],{env});
  const m=JSON.parse(await fs.readFile(path.join(root,"release.json"),"utf8"));
  assert.equal(m.release,"a".repeat(40));assert.equal(m.assets[0].sha256,createHash("sha256").update("fixture").digest("hex"));
  await fs.unlink(path.join(root,"assets/app.js"));
  assert.throws(()=>execFileSync(process.execPath,[script.pathname,"--outDir",root],{env,stdio:"pipe"}));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test("deployment smoke fails on wrong release and asset corruption",async()=>{
 const real=globalThis.fetch,sha="a".repeat(40),asset="fixture",hash=createHash("sha256").update(asset).digest("hex");
 let wrong=false,corrupt=false;
 globalThis.fetch=async url=>{
  const p=new URL(url).pathname;
  const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json",...headers}});
  if(p==="/api/health")return json({ok:true});
  if(p==="/api/ready")return json({ok:true,release:wrong?"b".repeat(40):sha},200,{"Cache-Control":"no-store"});
  if(p==="/")return new Response('<script src="/assets/app.js"></script>',{headers:{"Content-Security-Policy":"script-src 'self'","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY"}});
  if(p==="/release.json")return json({release:sha,assets:[{path:"/assets/app.js",sha256:hash}]});
  if(p==="/api/auth/me")return json({},401,{"Cache-Control":"no-store","X-Request-ID":"a".repeat(36)});
  if(p==="/sw.js")return new Response("worker",{headers:{"Content-Type":"application/javascript"}});
  if(p==="/assets/app.js")return new Response(corrupt?"broken":asset,{headers:{"Content-Type":"application/javascript"}});
  if(p==="/api/question-bank")return json({files:[{}]});
  throw Error("Unexpected URL");
 };
 try{
  const call=()=>verify("https://front.example","https://back.example",sha,sha);
  assert.equal((await call()).ok,true);wrong=true;await assert.rejects(call());wrong=false;corrupt=true;await assert.rejects(call());
 }finally{globalThis.fetch=real;}
});
test("rollback creates only an exact-tree local candidate, never changes HEAD",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-rollback-"));
 try{
  const git=(...a)=>execFileSync("git",a,{cwd:root,encoding:"utf8"}).trim();
  git("init","-q");git("config","user.name","Test");git("config","user.email","test@example.test");
  await fs.writeFile(path.join(root,"a"),"known good");git("add","a");git("commit","-qm","good");const good=git("rev-parse","HEAD");
  await fs.writeFile(path.join(root,"a"),"new");git("commit","-qam","new");const head=git("rev-parse","HEAD");
  const out=execFileSync(process.execPath,[new URL("../scripts/rollbackPlan.mjs",import.meta.url).pathname,"main",head,good,"prepare"],{cwd:root,encoding:"utf8"});
  const candidate=JSON.parse(out.trim().split("\n").at(-1)).candidate;
  assert.equal(git("rev-parse",candidate+"^{tree}"),git("rev-parse",good+"^{tree}"));
  assert.equal(git("rev-parse","HEAD"),head);assert.equal(git("status","--porcelain"),"");
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
