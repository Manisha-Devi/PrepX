import { apiOrigin } from "../../../src/apiOrigin.js";
// Cloudflare Pages same-origin auth gateway. No secrets or tokens in the browser bundle.
const cookieName="__Secure-vn_session";
const baseHeaders={"Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
const fail=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{...baseHeaders,"Content-Type":"application/json","X-Request-ID":crypto.randomUUID()}});
export async function onRequest({request,env}){
 const url=new URL(request.url);
 const origin=request.headers.get("Origin"),site=request.headers.get("Sec-Fetch-Site");
 if((origin&&origin!==url.origin)||(site&&site!=="same-origin"&&site!=="none"))return fail(403,"Cross-origin request denied.");
 if(!["GET","POST"].includes(request.method))return fail(405,"Method not allowed.");
 if(request.headers.get("X-VN-Client")!=="cookie")return fail(403,"Secure client required.");
 if(!/^\/api\/auth\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)?$/.test(url.pathname))return fail(404,"Unknown authentication route.");
 let upstream;
 try{
  const target=new URL(apiOrigin(env?.AUTH_API_ORIGIN));
  if(target.protocol!=="https:"||target.username||target.password||target.pathname!=="/"||target.search||target.hash||target.origin===url.origin)throw Error("Invalid origin");
  upstream=new URL(url.pathname+url.search,target.origin);
 }catch{return fail(503,"Auth gateway not configured.");}
 const h=new Headers({"X-VN-Client":"cookie","Accept":"application/json"});
 for(const name of ["Content-Type","X-VN-Session"])if(request.headers.has(name))h.set(name,request.headers.get(name));
 const cookies=(request.headers.get("Cookie")||"").split(";").map(v=>v.trim()).filter(v=>v.startsWith(cookieName+"="));
 if(cookies.length===1)h.set("Cookie",cookies[0]);
 const authorization=request.headers.get("Authorization");
 if(authorization){
  if(url.pathname!=="/api/auth/session-cookie"||!/^Bearer [a-f0-9]{64}$/.test(authorization))return fail(403,"Bearer authorization not permitted.");
  h.set("Authorization",authorization);
 }
 try{
  const signal=AbortSignal.timeout(12000);
  const response=await fetch(upstream,{method:request.method,headers:h,...(request.method==="POST"?{body:request.body,duplex:"half"}:{}),redirect:"manual",cache:"no-store",signal});
  if(response.status>=300&&response.status<400)return fail(502,"Unexpected auth redirect.");
  const out=new Headers(baseHeaders);
  for(const name of ["Content-Type","Retry-After","WWW-Authenticate","Set-Cookie"])if(response.headers.has(name))out.set(name,response.headers.get(name));
  const requestId=response.headers.get("X-Request-ID");
  if(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId||""))out.set("X-Request-ID",requestId);
  return new Response(response.body,{status:response.status,headers:out});
 }catch(error){return error?.name==="TimeoutError"||error?.name==="AbortError"?fail(504,"Aspirant service timed out. Check saved progress before retrying."):fail(502,"Aspirant service unavailable.");}
}
