import {createHash} from "node:crypto";
import {promisify} from "node:util";
import {gzip,brotliCompress,constants} from "node:zlib";
const gz=promisify(gzip),br=promisify(brotliCompress);
export const fingerprint=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function pageParams(query){
 const number=(value,defaultValue,max)=>{
  if(value===undefined)return defaultValue;
  if(typeof value!=="string"||!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>max)throw Object.assign(Error("Invalid pagination parameters."),{status:400});
  return Number(value);
 };
 const offset=number(query.offset,0,Number.MAX_SAFE_INTEGER),limit=number(query.limit,50,100);
 if(limit<1)throw Object.assign(Error("Invalid pagination limit."),{status:400});
 return {offset,limit};
}
export function pageInfo(total,offset,limit){
 const next=offset+limit;
 return {total,offset,limit,nextOffset:next<total?next:null};
}
const summaryFields=["attemptId","quizId","mode","examName","quizSettings","completedAt","total","answered","correct","wrong","skipped","accuracy","scorePercent","scoreVerified","durationSeconds","breakdown","difficulty"];
export const historySummary=record=>Object.fromEntries(summaryFields.filter(k=>Object.hasOwn(record,k)).map(k=>[k,record[k]]));
// Compress public JSON only. Avoid compression side channels and shared caching on private responses.
let activeCompression=0;
export async function sendPublicJson(req,res,value,{revalidate=false}={}){
 const plain=Buffer.from(JSON.stringify(value));
 res.type("application/json");res.vary("Accept-Encoding");
 if(revalidate){
  res.set("Cache-Control","public, max-age=0, must-revalidate");
  res.set("ETag",'W/"'+createHash("sha256").update(plain).digest("hex")+'"');
  if(req.fresh)return res.status(304).end();
 }
 const encoding=req.acceptsEncodings("br","gzip","identity");
 if(!encoding){res.set("Cache-Control","no-store");return res.status(406).json({error:"No supported response encoding."});}
 // Limit compression work under concurrent load, not the valid response payload.
 const compress=(plain.length>=1024&&activeCompression<4)||!req.acceptsEncodings("identity");
 if(compress&&encoding!=="identity"&&activeCompression<4){
  activeCompression++;
  try{
   const body=encoding==="br"?await br(plain,{params:{[constants.BROTLI_PARAM_QUALITY]:4}}):await gz(plain,{level:4});
   res.set("Content-Encoding",encoding);return res.send(body);
  }finally{activeCompression--;}
 }
 if(!req.acceptsEncodings("identity")){res.set("Cache-Control","no-store");res.removeHeader("ETag");res.set("Retry-After","1");return res.status(503).json({error:"Response compression busy. Try again."});}
 return res.send(plain);
}
