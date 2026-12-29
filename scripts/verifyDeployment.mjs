import {apiOrigin} from "../src/apiOrigin.js";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
const [front,back,frontSha,backSha]=process.argv.slice(2);
function origin(value){const u=new URL(value);if(u.protocol!=="https:"||u.origin!==value)throw Error("HTTPS origin required");return u.origin;}
async function get(url,options={}){
 const r=await fetch(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20000),...options});
 return r;
}
export async function verify(front,back,frontSha,backSha){
 const f=origin(front),b=origin(back);
 for(const sha of [frontSha,backSha])assert.match(sha,/^[a-f0-9]{40}$/,"Exact expected Git SHA required");
 const [health,ready,page,manifest,denied,worker]=await Promise.all([get(b+"/api/health"),get(b+"/api/ready"),get(f+"/"),get(f+"/release.json"),get(f+"/api/auth/me",{headers:{"X-VN-Client":"cookie"}}),get(f+"/sw.js")]);
 assert.equal(health.status,200);assert.equal((await health.json()).ok,true);
 assert.equal(ready.status,200);assert.deepEqual(await ready.json(),{ok:true,release:backSha});
 assert.match(ready.headers.get("cache-control")||"",/no-store/);
 assert.equal(page.status,200);assert.match(page.headers.get("content-security-policy")||"",/script-src 'self'/);
 assert.equal(page.headers.get("x-content-type-options"),"nosniff");assert.equal(page.headers.get("x-frame-options"),"DENY");
 const html=await page.text();
 assert.equal(manifest.status,200);const release=await manifest.json();assert.equal(release.release,frontSha);
 assert.ok(Array.isArray(release.assets)&&release.assets.length>0&&release.assets.length<=100);
 const expected=[...new Set([...html.matchAll(/(?:src|href)=["'](\/assets\/[^"'?#]+)["']/g)].map(m=>m[1]))].sort();
 assert.deepEqual(release.assets.map(a=>a.path).sort(),expected);
 for(const asset of release.assets){
  assert.match(asset.path,/^\/assets\/[A-Za-z0-9_.-]+$/);
  const response=await get(f+asset.path);assert.equal(response.status,200);
  assert.doesNotMatch(response.headers.get("content-type")||"",/text\/html/);
  const bytes=Buffer.from(await response.arrayBuffer());assert.equal(createHash("sha256").update(bytes).digest("hex"),asset.sha256);
 }
 assert.equal(denied.status,401);assert.match(denied.headers.get("cache-control")||"",/no-store/);
 assert.match(denied.headers.get("x-request-id")||"",/^[a-f0-9-]{36}$/);
 assert.equal(worker.status,200);assert.match(worker.headers.get("content-type")||"",/javascript|ecmascript/);
 const bank=await get(b+"/api/question-bank");assert.equal(bank.status,200);const data=await bank.json();assert.ok(Array.isArray(data.files)&&data.files.length>0);
 return {ok:true,frontendRelease:frontSha,backendRelease:backSha,assets:release.assets.length,questionFiles:data.files.length};
}
if(process.argv[1]?.endsWith("verifyDeployment.mjs")){try{console.log(JSON.stringify(await verify(front,apiOrigin(back),frontSha,backSha)));}catch(error){console.error("Deployment verification failed:",error.name);process.exitCode=1;}}
