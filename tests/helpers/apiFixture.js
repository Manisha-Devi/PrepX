import http from "node:http";
import {once} from "node:events";
import {createApiApp} from "../../server/apiApp.js";
import {createAspirantAuthRouter} from "../../server/aspirantAuth.js";
import {digestSessionToken} from "../../server/aspirantSecurity.js";
export function fixture(){
 const token="a".repeat(64),other="b".repeat(64);
 const rows=Object.fromEntries(Array.from({length:205},(_,i)=>["a"+i,{attemptId:"a"+i,quizId:"q"+i,mode:"practice",quizSettings:{practiceMode:true},completedAt:i,total:100,answered:90,correct:80,wrong:10,skipped:10,scoreVerified:true,scorePercent:80,breakdown:[{subject:"Math",correct:80}],difficulty:[],questionIds:Array.from({length:100},(_,j)=>"question"+j),answers:Array(100).fill(1),optionOrders:Array.from({length:100},()=>[0,1,2,3])}]));
 const data={users:{u:{id:"u",name:"Aspirant",email:"s@example.test"},v:{id:"v",name:"Other"}},sessions:{[digestSessionToken(token)]:{userId:"u",expiresAt:Date.now()+1000000},[digestSessionToken(other)]:{userId:"v",expiresAt:Date.now()+1000000}},quizHistory:{u:rows,v:{secret:{attemptId:"secret"}}},activeExams:{},settings:{},bookmarks:{u:{one:{questionId:"one",savedAt:1},two:{questionId:"two",savedAt:1}}},wrongQuestions:{},revision:{}};
 const files=Array.from({length:200},(_,i)=>({filename:"Bank "+i,questionCount:100,levelCounts:{0:50,1:30,2:20},metadata:{title:"Example question bank "+i,index:["Math","Arithmetic","Number System"],exams:["JKSSB JA"]}}));
 const bank={listFiles:async()=>files,selectQuestions:async()=>({questions:Array.from({length:50},(_,i)=>({questionId:"q"+i,question:"Repeated practice question "+i,options:["A","B"],answer:0})),selectedCount:50,fileImageMap:{}})};
 const db={read:async()=>structuredClone(data)};
 const app=createApiApp({questionBank:bank,aspirantRouter:createAspirantAuthRouter(db),backupHandler:(_q,res)=>res.sendStatus(401),env:{CORS_ORIGINS:"https://quiz.example"}});
 return {app,data,files,token,other};
}
export async function listen(app,fn){
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 try{await fn("http://127.0.0.1:"+server.address().port);}
 finally{await new Promise(r=>server.close(r));}
}
export const raw=(base,url,headers={},body)=>new Promise((resolve,reject)=>{
 const req=http.request(base+url,{method:body===undefined?"GET":"POST",headers:{...headers,...(body===undefined?{}:{"Content-Type":"application/json"})}},res=>{
  const chunks=[];res.on("data",x=>chunks.push(x));res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));res.on("error",reject);
 });req.on("error",reject);req.end(body===undefined?undefined:JSON.stringify(body));
});
