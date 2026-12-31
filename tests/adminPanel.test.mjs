import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {createServer} from "vite";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";

test("only /admin loads the isolated panel, no public navigation or signup",async()=>{
 const main=await fs.readFile("src/main.jsx","utf8");
 assert.ok(main.includes("window.location.pathname === '/admin'"));
 for(const dir of ["src/pages","src/components","src"]){
  for(const f of await fs.readdir(dir)){
   if(f.endsWith(".jsx")&&f!=="main.jsx")assert.doesNotMatch(await fs.readFile(dir+"/"+f,"utf8"),/["'`]\/admin\b/);
  }
 }
 const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true}});
 try{
  const {default:Panel,Dashboard,Aspirants,Banks,Folders}=await vite.ssrLoadModule("/src/admin/Panel.jsx");
  const login=renderToStaticMarkup(React.createElement(Panel));
  assert.match(login,/Admin sign in/);
  assert.match(login,/type="password"/);
  assert.doesNotMatch(login,/signup|register|@|Dashboard/i);
  const data={catalog:{},files:[{filename:"Algebra",metadata:{index:["Math"]},questionCount:12}],storage:{total:1e9,free:1e7},users:[{id:"one",storageBytes:4500000000,name:"Example",email:"user@example.test",attempts:[],devices:[],createdAt:Date.now()}]};
  for(const [component,label] of [[Dashboard,"Total questions"],[Aspirants,"Example"],[Banks,"Algebra"],[Folders,"Math"]]){
   const html=renderToStaticMarkup(React.createElement(component,data));
   assert.ok(html.includes(label));if(component===Aspirants)assert.match(html,/Cloud storage · 4[.]5 GB</);
  }
 }finally{await vite.close();}
});

test("admin views render activity, compact navigation, pagination and confirmation controls",async()=>{
 const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true}});
 try{
  const {Frame,Decision,Dashboard}=await vite.ssrLoadModule("/src/admin/Workspace.jsx");
  const {Aspirants,Banks,Folders}=await vite.ssrLoadModule("/src/admin/Panel.jsx");
  const render=(view,props)=>renderToStaticMarkup(React.createElement(view,props));
  const now=Date.now();
  const data={users:Array.from({length:13},(_,id)=>({id,name:"Person "+id,email:"example"+id+"@example.test",createdAt:now,devices:[],attempts:[{mode:"Practice",completedAt:now}]})),files:Array.from({length:15},(_,n)=>({filename:"Sample "+n,questionCount:10,metadata:{index:["Math","Unit "+n]}})),catalog:{},storage:{total:1e9,free:5e8}};
  const overview=render(Dashboard,data);
  assert.match(overview,/13 total/);
  assert.match(overview,/150/);
  assert.doesNotMatch(overview,/NaN|Infinity/);
  assert.match(render(Aspirants,data),/1–12 of 13/);
  assert.match(render(Banks,data),/1–12 of 15/);
  assert.match(render(Folders,data),/Math \/ Unit 14/);
  const shell=render(Frame,{sections:["Dashboard","Aspirants","Question Bank","Folder Management"],page:0});
  assert.equal((shell.match(/aria-current="page"/g)||[]).length,1);
  assert.match(shell,/Switch theme/);
  const editor=render(Frame,{sections:["Dashboard","Aspirants","Question Bank","Folder Management"],page:2,
   editor:{title:"APR 2026",folder:"Current Affairs / Jammu & Kashmir / 2026"}});
  assert.match(editor,/Current Affairs \/ Jammu &amp; Kashmir \/ 2026[\s\S]*<h1>APR 2026<\/h1>/);
  assert.match(render(Decision,{title:"New folder",label:"Folder path"}),/Folder path/);
 }finally{await vite.close();}
});

test("cloud usage shows just the measured value and unit",async()=>{
 const {cloudStorage}=await import("../src/utils/cloudStorage.js");
 assert.deepEqual([0,432,4096,1550000,4000000000,undefined].map(cloudStorage),["0 B","432 B","4.1 KB","1.55 MB","4 GB","—"]);
});
