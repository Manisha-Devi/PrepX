import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import {createStudentAuthRouter} from "../server/studentAuth.js";
import {digestSessionToken} from "../server/studentSecurity.js";
test("HttpOnly sessions, CSRF binding, legacy migration and logout revocation",async()=>{
 let data={users:{},sessions:{}};
 const db={read:async()=>structuredClone(data),transact:async fn=>{const draft=structuredClone(data);const result=await fn(draft);data=draft;return result;}};
 const app=express();app.use(express.json());app.use("/api/auth",createStudentAuthRouter(db));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/api/auth/";
 const req=(route,body,headers={})=>fetch(base+route,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const info={name:"Student",email:"cookie@example.test",password:"long-test-password",remember:true};
 const cookieHeader={"X-VN-Client":"cookie"};
 try{
  const register=await req("register",info,cookieHeader);assert.equal(register.status,201);
  const json=await register.json(),set=register.headers.get("set-cookie"),cookie=set.split(";")[0];
  assert.equal(json.token,undefined);assert.match(set,/HttpOnly/i);assert.match(set,/Secure/i);assert.match(set,/SameSite=Strict/i);assert.match(set,/Path=\/api\/auth/i);assert.match(set,/Max-Age=/i);assert.doesNotMatch(set,/Domain=/i);
  const raw=cookie.split("=")[1];assert.equal(json.sessionId,digestSessionToken(raw));
  const headers={...cookieHeader,Cookie:cookie,"X-VN-Session":json.sessionId};
  assert.equal((await req("me",undefined,headers)).status,200);
  assert.equal((await req("me",undefined,{Cookie:cookie})).status,401);
  assert.equal((await req("me",undefined,{...headers,"X-VN-Session":"wrong"})).status,401);
  assert.equal((await req("me",undefined,{Authorization:"Bearer "+raw})).status,401);
  assert.equal((await req("me",undefined,{Authorization:"Bearer "+json.sessionId})).status,401);
  const logout=await req("logout",{},headers);assert.equal(logout.status,204);assert.match(logout.headers.get("set-cookie"),/Expires=/i);
  assert.equal((await req("me",undefined,headers)).status,401);
  const legacy=await req("login",info);assert.equal(legacy.status,200);const {token}=await legacy.json();
  const upgrade=await req("session-cookie",{remember:true},{...cookieHeader,Authorization:"Bearer "+token});assert.equal(upgrade.status,200);
  const upgraded=await upgrade.json(),migrated=upgrade.headers.get("set-cookie").split(";")[0];
  assert.equal(upgraded.sessionId,digestSessionToken(token));
  assert.equal((await req("me",undefined,{Authorization:"Bearer "+token})).status,200);
  assert.equal((await req("me",undefined,{...cookieHeader,Cookie:migrated,"X-VN-Session":upgraded.sessionId})).status,200);
  assert.equal((await req("me",undefined,{Authorization:"Bearer "+token})).status,401);
  assert.equal((await req("session-cookie",{remember:true},{...cookieHeader,Authorization:"Bearer "+token})).status,401);
  const transient=await req("login",{...info,remember:false},cookieHeader);assert.equal(transient.status,200);assert.doesNotMatch(transient.headers.get("set-cookie"),/Max-Age=/i);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
