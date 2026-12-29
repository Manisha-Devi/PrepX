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
  const data={catalog:{},files:[{filename:"Algebra",metadata:{index:["Math"]},questionCount:12}],storage:{total:1e9,free:1e7},users:[{id:"one",name:"Example",email:"user@example.test",attempts:[],devices:[],createdAt:Date.now()}]};
  for(const [component,label] of [[Dashboard,"Total questions"],[Aspirants,"Example"],[Banks,"Algebra"],[Folders,"Math"]]){
   const html=renderToStaticMarkup(React.createElement(component,data));
   assert.ok(html.includes(label));
  }
 }finally{await vite.close();}
});
