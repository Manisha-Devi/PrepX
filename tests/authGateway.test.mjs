import test from "node:test";
import assert from "node:assert/strict";
import {onRequest} from "../functions/api/auth/[[path]].js";
test("same-origin gateway rejects CSRF and forwards only intended auth credentials",async()=>{
 const real=globalThis.fetch;
 let calls=0;const trace="12345678-1234-4123-8123-123456789abc";
 globalThis.fetch=async(url,opts)=>{
  calls++;assert.equal(String(url),"https://prepx-production-26467cec.up.railway.app/api/auth/me");
  assert.equal(opts.headers.get("Cookie"),"__Secure-vn_session="+"a".repeat(64));
  assert.equal(opts.headers.get("Authorization"),null);assert.equal(opts.headers.get("X-Request-ID"),null);assert.equal(opts.redirect,"manual");
  return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json","X-Request-ID":calls===1?trace:"untrusted-value","Set-Cookie":"__Secure-vn_session=test; HttpOnly; Secure; SameSite=Strict; Path=/api/auth"}});
 };
 try{
  const url="https://quiz.example/api/auth/me",h={"X-VN-Client":"cookie","X-VN-Session":"b".repeat(64),"X-Request-ID":"untrusted-client-id",Cookie:"other=secret; __Secure-vn_session="+"a".repeat(64)};
  const call=headers=>onRequest({request:new Request(url,{headers}),env:{}});
  assert.equal((await call({...h,Origin:"https://evil.example"})).status,403);
  assert.equal((await call({...h,"Sec-Fetch-Site":"cross-site"})).status,403);
  assert.equal((await call({})).status,403);
  assert.equal((await call({...h,Authorization:"Bearer "+"a".repeat(64)})).status,403);
  assert.equal(calls,0);
  const response=await call({...h,"Sec-Fetch-Site":"same-origin"});
  assert.equal(response.status,200);assert.equal(calls,1);assert.match(response.headers.get("set-cookie"),/HttpOnly/);assert.match(response.headers.get("cache-control"),/no-store/);assert.equal(response.headers.get("x-request-id"),trace);
  assert.equal((await onRequest({request:new Request(url,{headers:h}),env:{AUTH_API_ORIGIN:"https://prepx.onvoroa.com"}})).status,200);
  assert.equal((await call(h)).headers.get("x-request-id"),null);
  assert.match((await call({})).headers.get("x-request-id"),/^[a-f0-9-]{36}$/);
 }finally{globalThis.fetch=real;}
});
