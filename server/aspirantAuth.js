import express from "express";
import {rateLimit} from "./apiSecurity.js";
import {pageParams,pageInfo,historySummary,fingerprint} from "./apiPerformance.js";
import { randomUUID } from "node:crypto";
import { hashPassword, verifyPassword, newSessionToken, digestSessionToken } from "./aspirantSecurity.js";

const cookieName="__Secure-vn_session";
const cookieOptions={httpOnly:true,secure:true,sameSite:"strict",path:"/api/auth"};
const cookieClient=req=>req.get("X-VN-Client")==="cookie";
function cookieToken(req){
 const values=(req.get("Cookie")||"").split(";").map(s=>s.trim()).filter(s=>s.startsWith(cookieName+"="));
 if(values.length!==1)return null;
 const value=values[0].slice(cookieName.length+1);
 return /^[a-f0-9]{64}$/.test(value)?value:null;
}
const bearerToken=req=>/^Bearer ([a-f0-9]{64})$/.exec(req.get("Authorization")||"")?.[1];
function sendCookie(res,token,expiresAt,remember){
 res.cookie(cookieName,token,{...cookieOptions,...(remember?{maxAge:Math.max(0,expiresAt-Date.now())}:{})});
}
function sendSession(req,res,result,status=200){
 if(!cookieClient(req))return res.status(status).json(result);
 sendCookie(res,result.token,result.expiresAt,req.body?.remember===true);
 return res.status(status).json({user:result.user,sessionId:digestSessionToken(result.token),expiresAt:result.expiresAt});
}

export function createAspirantAuthRouter(db, { sendMail, lookupQuestions } = {}) {
  const router = express.Router();
  const fail = (res, status, error) => res.status(status).json({error});
  const emailOf = value => typeof value === "string" ? value.trim().toLowerCase() : "";
  const publicUser = u => ({id:u.id,name:u.name,email:u.email,verified:u.verified});
  // Fallback supports older test adapters; production LowDB uses scoped reads.
  const findUserByEmail=async email=>db.findUserByEmail?db.findUserByEmail(email):Object.values((await db.read()).users).find(u=>u.email===email);
  const readSession=async key=>{
    if(db.readSession)return db.readSession(key);
    const data=await db.read(),session=data.sessions[key];
    return {session,user:session?data.users[session.userId]:undefined};
  };
  const readUser=async(id,...collections)=>db.readUser?db.readUser(id,collections):db.read();
  const readDevices=async id=>db.readDevices?db.readDevices(id):(await db.read()).sessions;
  router.use((_req,res,next)=>{res.set("Cache-Control","no-store");next();});
  const limit = rateLimit({max:5});
  const validEmail = value => value.length<=254 && /^\S+@\S+\.\S+$/.test(value);
  const accountKey = req => {const email=emailOf(req.body?.email);return validEmail(email)?req.route.path+":"+email:null;};
  const accountLimit = rateLimit({max:10,windowMs:900000,key:accountKey});
  const aspirantLimit = rateLimit({max:240,key:req=>req.aspirant.id});
  const session = (data,userId,remember,cookieOnly=false) => {
    const token=newSessionToken();
    const expiresAt=Date.now()+(remember?30:1)*86400000;
    for(const [id,s] of Object.entries(data.sessions)) if(s.expiresAt<=Date.now()) delete data.sessions[id];
    const user=data.users[userId];
    user.logins=[Date.now(),...(user.logins||[])].slice(0,30);
    data.sessions[digestSessionToken(token)]={userId,expiresAt,deviceId:randomUUID(),createdAt:Date.now(),...(cookieOnly?{cookieOnly:true}:{})};
    return {token,expiresAt};
  };
  router.post("/register",limit,async(req,res)=>{
    const {name,password,remember}=req.body||{};
    const email=emailOf(req.body?.email);
    if(typeof name!=="string"||!name.trim()||name.length>100||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||typeof password!=="string"||password.length<12||password.length>256) return fail(res,400,"Invalid registration details.");
    if(email===process.env.PREPX_ADMIN_EMAIL)return fail(res,409,"Email unavailable.");
    const passwordHash=await hashPassword(password);
    const result=await db.transact(data=>{
      if(Object.values(data.users).some(u=>u.email===email)) return null;
      const user={id:randomUUID(),name:name.trim(),email,passwordHash,verified:false,createdAt:Date.now()};
      data.users[user.id]=user;
      return {user:publicUser(user),...session(data,user.id,remember===true,cookieClient(req))};
    });
    if(!result) return fail(res,409,"Account already exists.");
    sendSession(req,res,result,201);
  });
  router.post("/login",limit,accountLimit,async(req,res)=>{
    const email=emailOf(req.body?.email), password=req.body?.password;
    if(!validEmail(email)||typeof password!=="string"||password.length>256) return fail(res,401,"Invalid email or password.");
    const user=await findUserByEmail(email);
    if(!user||!await verifyPassword(password,user.passwordHash)) return fail(res,401,"Invalid email or password.");
    const result=await db.transact(data=>{
      const current=data.users[user.id];
      if(!current||current.blocked||current.passwordHash!==user.passwordHash) return null;
      return {user:publicUser(current),...session(data,user.id,req.body?.remember===true,cookieClient(req))};
    });
    if(!result) return fail(res,401,"Invalid email or password.");
    sendSession(req,res,result);
  });
  // Store only token digests; tokens are single-use and expire.
  const issueLink = purpose => async(req,res)=>{
    if(!sendMail) return fail(res,503,"Email service unavailable.");
    const email=emailOf(req.body?.email);
    if(!validEmail(email)) return fail(res,400,"Invalid email.");
    const token=newSessionToken();
    const recipient=await db.transact(data=>{
      const u=Object.values(data.users).find(u=>u.email===email);
      if(!u || (purpose==="verify" && u.verified)) return null;
      u[purpose+"Token"]={digest:digestSessionToken(token),expiresAt:Date.now()+1800000};
      return u.email;
    });
    if(recipient) {
      try { await sendMail({email:recipient,purpose,token}); }
      catch { console.error("Aspirant email delivery failed"); }
    }
    res.json({message:"If eligible, an email will be sent."});
  };
  router.post("/request-verification",limit,accountLimit,issueLink("verify"));
  router.post("/forgot-password",limit,accountLimit,issueLink("reset"));
  router.post("/verify-email",limit,async(req,res)=>{
    const token=req.body?.token;
    if(typeof token!=="string"||!/^[a-f0-9]{64}$/.test(token)) return fail(res,400,"Invalid token.");
    const digest=digestSessionToken(token);
    const ok=await db.transact(data=>{
      const u=Object.values(data.users).find(u=>u.verifyToken?.digest===digest&&u.verifyToken.expiresAt>Date.now());
      if(!u) return false;
      u.verified=true;delete u.verifyToken;return true;
    });
    if(!ok) return fail(res,400,"Invalid or expired token.");
    res.json({verified:true});
  });
  router.post("/reset-password",limit,async(req,res)=>{
    const {token,password}=req.body||{};
    if(typeof token!=="string"||!/^[a-f0-9]{64}$/.test(token)||typeof password!=="string"||password.length<12||password.length>256) return fail(res,400,"Invalid reset details.");
    const digest=digestSessionToken(token);
    const hash=await hashPassword(password);
    const ok=await db.transact(data=>{
      const u=Object.values(data.users).find(u=>u.resetToken?.digest===digest&&u.resetToken.expiresAt>Date.now());
      if(!u) return false;
      u.passwordHash=hash;delete u.resetToken;
      for(const [key,s] of Object.entries(data.sessions)) if(s.userId===u.id) delete data.sessions[key];
      return true;
    });
    if(!ok) return fail(res,400,"Invalid or expired token.");
    res.sendStatus(204);
  });
  // Rotate the legacy credential while retaining the non-secret recovery ID.
  // Retain the old session only until the new cookie is confirmed.
  router.post("/session-cookie",limit,async(req,res)=>{
    if(!cookieClient(req))return fail(res,400,"Cookie client required.");
    const token=bearerToken(req);
    if(!token)return fail(res,401,"Login required.");
    const legacyKey=digestSessionToken(token),fresh=newSessionToken(),key=digestSessionToken(fresh);
    const result=await db.transact(data=>{
      const s=data.sessions[legacyKey];
      if(!s||s.cookieOnly||s.expiresAt<=Date.now()||!data.users[s.userId])return null;
      if(s.pendingCookieKey&&data.sessions[s.pendingCookieKey]?.migrationFrom===legacyKey)delete data.sessions[s.pendingCookieKey];
      s.pendingCookieKey=key;
      data.sessions[key]={userId:s.userId,expiresAt:s.expiresAt,deviceId:s.deviceId,createdAt:s.createdAt,cookieOnly:true,sessionId:legacyKey,migrationFrom:legacyKey};
      return {sessionId:legacyKey,expiresAt:s.expiresAt};
    });
    if(!result)return fail(res,401,"Session expired.");
    sendCookie(res,fresh,result.expiresAt,req.body?.remember===true);
    res.json(result);
  });
  router.use(async(req,res,next)=>{
    const viaCookie=cookieClient(req);
    const token=viaCookie?cookieToken(req):bearerToken(req);
    if(!token|| (viaCookie && req.get("Authorization"))) return fail(res,401,"Login required.");
    const key=digestSessionToken(token);
    let {session:s,user}=await readSession(key);
    if(!s||s.expiresAt<=Date.now()||!user||user.blocked||(!viaCookie&&s.cookieOnly)) return fail(res,401,"Session expired.");
    if(viaCookie&&(!s.cookieOnly||req.get("X-VN-Session")!==(s.sessionId||key)))return fail(res,401,"Session changed.");
    if(viaCookie&&s.migrationFrom){
      const confirmed=await db.transact(d=>{
        const current=d.sessions[key];
        if(!current||current.expiresAt<=Date.now()||!d.users[current.userId])return false;
        if(!current.migrationFrom)return current.cookieOnly===true;
        const previous=d.sessions[current.migrationFrom];
        if(!previous||previous.pendingCookieKey!==key||previous.userId!==current.userId||previous.expiresAt<=Date.now())return false;
        delete d.sessions[current.migrationFrom];
        delete current.migrationFrom;
        return true;
      });
      if(!confirmed)return fail(res,401,"Session expired.");
      ({session:s,user}=await readSession(key));
      if(!s||s.expiresAt<=Date.now()||!user)return fail(res,401,"Session expired.");
    }
    req.aspirant={id:s.userId,sessionKey:key,user:publicUser(user)};
    next();
  });
  router.use(aspirantLimit);
  // Aspirant-owned records; never accept a user ID from the client.
  const validId = id => typeof id==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && id!=="prototype" && !Object.hasOwn(Object.prototype,id);
  // Bank IDs contain two SHA-256 hex digests plus an occurrence suffix. Keep attempt IDs separately bounded.
  const validQuestionId = id => typeof id==="string" && /^[a-zA-Z0-9_-]{1,192}$/.test(id) && id!=="prototype" && !Object.hasOwn(Object.prototype,id);
  router.get("/study",async(req,res)=>{
    const id=req.aspirant.id,view=req.query.view;
    if(view!==undefined&&!["summary","active"].includes(view))return fail(res,400,"Invalid study view.");
    const collections=view==="active"?["activeExams"]:view==="summary"?["quizHistory","activeExams"]:["quizHistory","bookmarks","activeExams","wrongQuestions"];
    const paging=view==="summary"?pageParams(req.query):null;
    let data=await readUser(id,...collections);
    if(Object.values(data.activeExams[id]||{}).some(p=>mockExpired(p,Date.now()))){
      await db.transact(d=>{const now=Date.now();for(const p of Object.values(d.activeExams[id]||{}))if(mockExpired(p,now))finishMock(d,id,p,now);});
      data=await readUser(id,...collections);
    }
    const activeExams=()=>Object.values(data.activeExams[id]||{}).map(({answerKey,...p})=>p);
    if(view==="active")return res.json({activeExams:activeExams()});
    const history=Object.values(data.quizHistory[id]||{});
    if(paging){
      const rows=history.map(historySummary).sort((a,b)=>(b.completedAt||0)-(a.completedAt||0)||String(a.attemptId).localeCompare(String(b.attemptId)));
      const snapshot=fingerprint(rows);
      if(req.query.snapshot!==undefined&&req.query.snapshot!==snapshot)return fail(res,409,"History changed. Refresh and try again.");
      const {offset,limit}=paging;
      return res.json({history:rows.slice(offset,offset+limit),historyPage:{...pageInfo(rows.length,offset,limit),snapshot},...(offset===0?{activeExams:activeExams()}: {})});
    }
    res.json({history,bookmarks:Object.values(data.bookmarks[id]||{}),activeExams:activeExams(),wrongQuestions:Object.values(data.wrongQuestions[id]||{})});
  });
  router.get("/revision",async(req,res)=>{
    const data=await readUser(req.aspirant.id,"revision"),now=Date.now();
    const records=Object.values(data.revision[req.aspirant.id]||{});
    const items=records.map(r=>({...r,status:r.completed?"completed":r.dueAt<=now?"due":"upcoming"})).sort((a,b)=>(a.dueAt??Infinity)-(b.dueAt??Infinity));
    const day=t=>Math.floor((t+19800000)/86400000);
    const questions=lookupQuestions&&items.length?await lookupQuestions(items.map(r=>r.questionId)):items.map(()=>null);
    const enriched=items.map((r,i)=>({...r,calendarStatus:r.status==="due"?(day(r.dueAt)<day(now)?"overdue":"today"):r.status,question:questions[i]?{question:questions[i].question,subject:questions[i].subject||questions[i].section,topic:questions[i].topic}:null}));
    res.json({items:enriched,counts:{due:items.filter(r=>r.status==="due").length,today:enriched.filter(r=>r.calendarStatus==="today").length,overdue:enriched.filter(r=>r.calendarStatus==="overdue").length,upcoming:items.filter(r=>r.status==="upcoming").length,completed:items.filter(r=>r.completed).length}});
  });
  router.post("/revision-start",async(req,res)=>{
    const ids=req.body?.questionIds;
    if(!Array.isArray(ids)||ids.length<1||ids.length>500||new Set(ids).size!==ids.length||!ids.every(validQuestionId))return fail(res,400,"Select 1–500 unique questions.");
    const data=await readUser(req.aspirant.id,"revision"),now=Date.now(),records=data.revision[req.aspirant.id]||{};
    if(!ids.every(id=>records[id]&&!records[id].completed&&records[id].dueAt<=now))return fail(res,409,"Select only due revision questions.");
    if(!lookupQuestions)return fail(res,503,"Question bank unavailable.");
    const {questions,fileImageMap}=await lookupQuestions(ids,true);
    if(!questions.every(q=>q&&Array.isArray(q.options)&&q.options.length>=2))return fail(res,409,"Some original questions are unavailable.");
    res.json({questions,fileImageMap});
  });
  router.get("/wrong-questions",async(req,res)=>{
    const data=await readUser(req.aspirant.id,"wrongQuestions");
    const records=Object.values(data.wrongQuestions[req.aspirant.id]||{}).sort((a,b)=>b.lastWrongAt-a.lastWrongAt||String(a.questionId).localeCompare(String(b.questionId)));
    const {offset,limit}=pageParams(req.query);
    const snapshot=fingerprint(records);
    if(req.query.snapshot!==undefined&&req.query.snapshot!==snapshot)return fail(res,409,"Saved questions changed. Refresh and try again.");
    const page=records.slice(offset,offset+limit);
    const questions=lookupQuestions&&page.length?await lookupQuestions(page.map(r=>r.questionId)):page.map(()=>null);
    res.json({...pageInfo(records.length,offset,limit),snapshot,items:page.map((record,i)=>({...record,question:questions[i]||null}))});
  });
  router.get("/bookmarks",async(req,res)=>{
    const data=await readUser(req.aspirant.id,"bookmarks");
    const records=Object.values(data.bookmarks[req.aspirant.id]||{}).sort((a,b)=>b.savedAt-a.savedAt||String(a.questionId).localeCompare(String(b.questionId)));
    const {offset,limit}=pageParams(req.query);
    const snapshot=fingerprint(records);
    if(req.query.snapshot!==undefined&&req.query.snapshot!==snapshot)return fail(res,409,"Saved questions changed. Refresh and try again.");
    const page=records.slice(offset,offset+limit);
    const questions=lookupQuestions&&page.length?await lookupQuestions(page.map(r=>r.questionId)):page.map(()=>null);
    res.json({...pageInfo(records.length,offset,limit),snapshot,items:page.map((r,i)=>({...r,question:questions[i]||null}))});
  });
  router.post("/saved-practice",async(req,res)=>{
    const {source,questionIds}=req.body||{};
    if(!["bookmarks","wrongQuestions"].includes(source)||!Array.isArray(questionIds)||questionIds.length<1||questionIds.length>500||new Set(questionIds).size!==questionIds.length||!questionIds.every(validQuestionId))return fail(res,400,"Invalid saved question selection.");
    const data=await readUser(req.aspirant.id,source),records=data[source][req.aspirant.id]||{};
    if(!questionIds.every(id=>Object.hasOwn(records,id)))return fail(res,404,"Some selected questions are not in your saved list.");
    if(!lookupQuestions)return fail(res,503,"Question bank unavailable.");
    const {questions,fileImageMap}=await lookupQuestions(questionIds,true);
    if(!Array.isArray(questions)||questions.length!==questionIds.length||!questions.every((q,i)=>q&&q.questionId===questionIds[i]&&Array.isArray(q.options)&&q.options.length>=2&&Number.isInteger(q.answer)&&q.answer>=0&&q.answer<q.options.length))return fail(res,409,"Original questions unavailable or changed.");
    res.json({questions,fileImageMap:fileImageMap||{}});
  });
  router.post("/bookmarks",async(req,res)=>{
    const {questionId,saved}=req.body||{};
    if(!validQuestionId(questionId)||typeof saved!=="boolean") return fail(res,400,"Invalid bookmark.");
    await db.transact(data=>{
      const records=data.bookmarks[req.aspirant.id]??={};
      if(saved) records[questionId]={questionId,savedAt:Date.now()};
      else delete records[questionId];
    });
    res.sendStatus(204);
  });
  const summarizeQuestions=(questions,answers,key)=>{
    const topics=new Map(),difficulty=new Map();
    questions.forEach((q,i)=>{
      const subject=String(q.subject||q.section||"Uncategorized"),topic=String(q.topic||"General");
      const level=[0,1,2].includes(q.level)?["Easy","Medium","Hard"][q.level]:"Unknown";
      const outcome=answers[i]===null?"skipped":answers[i]===key[i]?"correct":"wrong";
      const k=JSON.stringify([subject,topic]),row=topics.get(k)||{subject,topic,total:0,correct:0,wrong:0,skipped:0};
      row.total++;row[outcome]++;topics.set(k,row);
      const d=difficulty.get(level)||{level,total:0,correct:0,wrong:0,skipped:0};d.total++;d[outcome]++;difficulty.set(level,d);
    });
    return {breakdown:[...topics.values()],difficulty:[...difficulty.values()]};
  };
// Section time is consumed only by the active section. Never accept client clocks.
function projectSectionClock(windows,clock,now){
 if(!windows||!clock)return null;
 const remaining=clock.remainingMs.slice();let active=clock.active,since=clock.since;
 let elapsed=Math.max(0,now-since);
 while(active>=0&&elapsed>=remaining[active]){
  const used=remaining[active];remaining[active]=0;elapsed-=used;since+=used;
  const from=active;active=-1;
  for(let offset=1;offset<=windows.length;offset++){const i=(from+offset)%windows.length;if(remaining[i]>0){active=i;break;}}
 }
 return {active,remainingMs:remaining,since};
}
// Convert an already-running fixed-window attempt without refunding elapsed time.
function legacySectionClock(windows,startedAt,now){
 const elapsed=Math.max(0,now-startedAt);
 const remainingMs=windows.map(w=>Math.max(0,w.to*60000-Math.max(w.from*60000,elapsed)));
 return {active:remainingMs.findIndex(ms=>ms>0),remainingMs,since:now};
}
function sectionIndex(windows,index){return windows.findIndex(w=>index>=w.start&&index<w.end);}
function switchSectionClock(windows,clock,now,target){
 const next=projectSectionClock(windows,clock,now);
 if(next.active<0||target<0||target>=windows.length||next.remainingMs[target]<=0||target===next.active)return next;
 next.remainingMs[next.active]=Math.max(0,next.remainingMs[next.active]-Math.max(0,now-next.since));
 return {...next,active:target,since:now};
}
// Pausing a mock preserves its absolute budget, including all section locks.
function mockExpired(p,now){return p.mode==="mock"&&!p.pausedAt&&p.deadline<=now;}
function pauseMockClock(p,now){
 if(p.pausedAt||p.deadline<=now)return false;
 p.pausedAt=now;p.remainingMs=p.deadline-now;p.updatedAt=now;
 if(p.mock.windows){
  const clock=p.mock.sectionClock?projectSectionClock(p.mock.windows,p.mock.sectionClock,now):legacySectionClock(p.mock.windows,p.startedAt,now);
  p.mock.sectionClock=clock;
  const w=p.mock.windows[clock.active];
  if(w&&(p.currentIndex<w.start||p.currentIndex>=w.end))p.currentIndex=w.start;
 }
 return true;
}
function resumeMockClock(p,now){
 if(!p.pausedAt)return false;
 const gap=Math.max(0,now-p.pausedAt);
 p.startedAt+=gap;p.deadline=now+p.remainingMs;
 if(p.mock.sectionClock)p.mock.sectionClock.since+=gap;
 delete p.pausedAt;delete p.remainingMs;p.updatedAt=now;p.version++;
 return true;
}
  // Keep independent quiz creations separate, but link every retake to its original quiz.
  const quizRoot=(data,id,retakeOf,attemptId,questionIds,mode)=>{
    if(!retakeOf)return attemptId;
    const parent=data.quizHistory[id]?.[retakeOf];
    if(!parent||parent.mode!==mode||JSON.stringify(parent.questionIds)!==JSON.stringify(questionIds))return null;
    return parent.quizId||parent.attemptId;
  };
  const finishMock=(data,id,p,now)=>{
    const correct=p.answers.filter((a,i)=>a!==null&&a===p.answerKey[i]).length,answered=p.answers.filter(a=>a!==null).length,wrong=answered-correct,total=p.questionIds.length;
    const marks=Number((correct*p.mock.marks-wrong*p.mock.penalty).toFixed(2)),maxMarks=Number((total*p.mock.marks).toFixed(2));
    const record={attemptId:p.attemptId,quizId:p.quizId||p.attemptId,mode:"mock",...(p.examName?{examName:p.examName}:{}),questionIds:p.questionIds,optionOrders:p.optionOrders,answers:p.answers,canonicalAnswers:p.answers.map((a,i)=>a===null?null:p.optionOrders[i][a]),total,answered,correct,wrong,skipped:total-answered,marks,maxMarks,accuracy:answered?Math.round(correct/answered*10000)/100:0,scorePercent:Math.round(marks/maxMarks*10000)/100,scoreVerified:true,mock:p.mock,startedAt:p.startedAt,completedAt:Math.min(now,p.deadline),durationSeconds:Math.max(0,Math.round((Math.min(now,p.deadline)-p.startedAt)/1000))};
    if(Array.isArray(p.questionMeta)&&p.questionMeta.length===p.answers.length)Object.assign(record,summarizeQuestions(p.questionMeta,p.answers,p.answerKey));
    (data.quizHistory[id]??={})[p.attemptId]=record;delete data.activeExams[id][p.attemptId];return record;
  };
  const publicMock=p=>{const {answerKey,...rest}=p;return rest;};
  router.post("/mock-start",async(req,res)=>{
    const {questionIds,optionOrders,duration,marks,penalty,pattern,review,sections,sectionTiming,retakeOf,examName,shuffleQuestions,shuffleAnswerOptions}=req.body||{};
    if([shuffleQuestions,shuffleAnswerOptions].some(v=>v!==undefined&&typeof v!=="boolean"))return fail(res,400,"Invalid shuffle settings.");
    if(examName!==undefined&&(typeof examName!=="string"||examName.length>120||!examName.trim()))return fail(res,400,"Invalid exam name.");
    if(retakeOf!==undefined&&!validId(retakeOf))return fail(res,400,"Invalid original test.");
    if(!Array.isArray(questionIds)||!questionIds.length||questionIds.length>500||new Set(questionIds).size!==questionIds.length||!questionIds.every(validQuestionId)||!Array.isArray(optionOrders)||optionOrders.length!==questionIds.length||!Number.isInteger(duration)||duration<1||duration>300||!Number.isFinite(marks)||marks<=0||marks*questionIds.length<.5-1e-9||marks*questionIds.length>2000+1e-9||!Number.isFinite(penalty)||penalty<0||penalty>10||typeof pattern!=="string"||pattern.length>100||typeof review!=="boolean")return fail(res,400,"Invalid mock configuration.");
    if(!lookupQuestions)return fail(res,503,"Question bank unavailable.");
    const questions=await lookupQuestions(questionIds);
    if(!questions.every((q,i)=>q&&Array.isArray(q.options)&&Number.isInteger(q.answer)&&q.answer>=0&&q.answer<q.options.length&&Array.isArray(optionOrders[i])&&optionOrders[i].length===q.options.length&&new Set(optionOrders[i]).size===q.options.length&&optionOrders[i].every(n=>Number.isInteger(n)&&n>=0&&n<q.options.length)))return fail(res,409,"Question bank changed.");
    let windows=null;
    if(sections!==undefined&&sections!==null){
      if(!Array.isArray(sections)||!sections.length||sections.length>questionIds.length||!sections.every(s=>s&&Number.isInteger(s.count)&&s.count>0&&Number.isInteger(s.minutes)&&s.minutes>0)||sections.reduce((n,s)=>n+s.count,0)!==questionIds.length||sections.reduce((n,s)=>n+s.minutes,0)!==duration)return fail(res,400,"Invalid section allocation.");
      let index=0,minute=0;
      windows=sections.map(s=>{const w={start:index,end:index+s.count,from:minute,to:minute+s.minutes};index=w.end;minute=w.to;return w;});
    }
    const progress=await db.transact(data=>{
      const id=req.aspirant.id,records=data.activeExams[id]??={},now=Date.now();
      for(const p of Object.values(records))if(mockExpired(p,now))finishMock(data,id,p,now);
      if(Object.keys(records).length>=50)return null;
      const attemptId=randomUUID(),quizId=quizRoot(data,id,retakeOf,attemptId,questionIds,"mock");
      if(!quizId)return null;
      const mock={pattern,duration,marks,penalty,review,windows,...(shuffleQuestions===undefined?{}:{shuffleQuestions}),...(shuffleAnswerOptions===undefined?{}:{shuffleAnswerOptions}),...(windows&&sectionTiming==="switchable"?{sectionClock:{active:0,remainingMs:windows.map(w=>(w.to-w.from)*60000),since:now}}:{})};
      return records[attemptId]={attemptId,quizId,mode:"mock",examName:data.quizHistory[id]?.[retakeOf]?.examName||examName,questionIds,optionOrders,questionMeta:questions.map(q=>({subject:q.subject||q.section,topic:q.topic,level:q.level})),answerKey:questions.map((q,i)=>optionOrders[i].indexOf(q.answer)),answers:questionIds.map(()=>null),reviewFlags:questionIds.map(()=>false),currentIndex:0,version:0,startedAt:now,deadline:now+duration*60000,updatedAt:now,mock};
    });
    if(!progress)return fail(res,409,"Attempt limit reached.");
    res.json({progress:publicMock(progress),serverNow:Date.now()});
  });
  router.get("/mock-resume/:attemptId",async(req,res)=>{
    const attemptId=req.params.attemptId,id=req.aspirant.id;
    if(!validId(attemptId))return fail(res,400,"Invalid attempt.");
    const readAttempt=async()=>{
      const data=await readUser(id,"quizHistory","activeExams"),record=data.quizHistory[id]?.[attemptId],p=data.activeExams[id]?.[attemptId];
      if(record?.mode==="mock")return {record};
      if(p?.mode!=="mock")return null;
      if(mockExpired(p,Date.now()))return db.transact(d=>{
        const old=d.quizHistory[id]?.[attemptId],current=d.activeExams[id]?.[attemptId];
        if(old?.mode==="mock")return {record:old};
        if(current?.mode!=="mock")return null;
        return mockExpired(current,Date.now())?{record:finishMock(d,id,current,Date.now())}:{progress:current};
      });
      return {progress:p};
    };
    const initial=await readAttempt();
    if(!initial)return fail(res,404,"Mock attempt not found.");
    if(initial.record)return res.json({...initial,serverNow:Date.now()});
    if(!lookupQuestions)return fail(res,503,"Question bank unavailable.");
    const {questions,fileImageMap}=await lookupQuestions(initial.progress.questionIds,true);
    const latest=await readAttempt();
    if(!latest)return fail(res,404,"Mock attempt not found.");
    if(latest.record)return res.json({...latest,serverNow:Date.now()});
    const p=latest.progress;
    if(!questions.every((q,i)=>q&&Array.isArray(q.options)&&q.options.length===p.optionOrders[i].length&&p.optionOrders[i].indexOf(q.answer)===p.answerKey[i]))return fail(res,409,"Original questions unavailable or changed.");
    const snapshot=questions.map((q,i)=>({...q,questionId:p.questionIds[i],originalOptionIndices:p.optionOrders[i],options:p.optionOrders[i].map(j=>q.options[j]),answer:p.answerKey[i]}));
    const resumed=await db.transact(d=>{
      const existing=d.quizHistory[id]?.[attemptId],current=d.activeExams[id]?.[attemptId],now=Date.now();
      if(existing?.mode==="mock")return {record:existing};
      if(current?.mode!=="mock")return null;
      if(mockExpired(current,now))return {record:finishMock(d,id,current,now)};
      resumeMockClock(current,now);return {progress:current};
    });
    if(!resumed)return fail(res,404,"Mock attempt not found.");
    if(resumed.record)return res.json({...resumed,serverNow:Date.now()});
    const live=resumed.progress,now=Date.now();
    const elapsed=(now-live.startedAt)/60000,clock=projectSectionClock(live.mock.windows,live.mock.sectionClock,now),w=clock?live.mock.windows[clock.active]:live.mock.windows?.find(w=>elapsed>=w.from&&elapsed<w.to);
    const currentIndex=w&&(live.currentIndex<w.start||live.currentIndex>=w.end)?w.start:live.currentIndex;
    res.json({progress:{...publicMock(live),mock:{...live.mock,...(clock?{sectionClock:clock}:{})},currentIndex},questions:snapshot,fileImageMap,serverNow:now});
  });
  router.post("/mock-progress",async(req,res)=>{
    const {attemptId,version,answers,currentIndex,reviewFlags,submit,sourceSection,switchSection,pause}=req.body||{};
    if(!validId(attemptId)||!Number.isSafeInteger(version)||version<0||!Array.isArray(answers)||!Array.isArray(reviewFlags)||!Number.isInteger(currentIndex)||typeof submit!=="boolean")return fail(res,400,"Invalid mock progress.");
    const result=await db.transact(data=>{
      const id=req.aspirant.id,now=Date.now(),existing=data.quizHistory[id]?.[attemptId];
      if(existing?.mode==="mock")return {record:existing};
      const p=data.activeExams[id]?.[attemptId];
      if(!p||p.mode!=="mock")return null;
      if(p.pausedAt)return pause===true&&!submit?{progress:publicMock(p)}:null;
      if(mockExpired(p,now))return {record:finishMock(data,id,p,now)};
      if(p.version!==version||answers.length!==p.questionIds.length||reviewFlags.length!==answers.length||currentIndex<0||currentIndex>=answers.length||!reviewFlags.every(v=>typeof v==="boolean")||!answers.every((a,i)=>a===null||(Number.isInteger(a)&&a>=0&&a<p.optionOrders[i].length)))return null;
      if(p.mock.windows&&!p.mock.sectionClock&&switchSection===true&&!submit){
        p.mock.sectionClock=legacySectionClock(p.mock.windows,p.startedAt,now);
      }
      if(p.mock.sectionClock){
        const windows=p.mock.windows,clock=projectSectionClock(windows,p.mock.sectionClock,now);
        if(clock.active<0)return {record:finishMock(data,id,p,now)};
        const sourceMatches=Number.isInteger(sourceSection)&&sourceSection===clock.active;
        const window=windows[clock.active],allowed=i=>sourceMatches&&i>=window.start&&i<window.end;
        p.answers=p.answers.map((a,i)=>allowed(i)?answers[i]:a);
        p.reviewFlags=p.reviewFlags.map((a,i)=>allowed(i)&&p.mock.review?reviewFlags[i]:a);
        const requested=sectionIndex(windows,currentIndex);
        const next=switchSection===true&&!submit?switchSectionClock(windows,clock,now,requested):clock;
        p.mock.sectionClock=next;
        const activeWindow=windows[next.active];
        p.currentIndex=requested===next.active?currentIndex:(p.currentIndex>=activeWindow.start&&p.currentIndex<activeWindow.end?p.currentIndex:activeWindow.start);
      }else{
        const elapsed=(now-p.startedAt)/60000;
        const allowed=i=>!p.mock.windows||p.mock.windows.some(w=>elapsed>=w.from&&elapsed<w.to&&i>=w.start&&i<w.end);
        p.answers=p.answers.map((a,i)=>allowed(i)?answers[i]:a);
        p.reviewFlags=p.reviewFlags.map((a,i)=>allowed(i)&&p.mock.review?reviewFlags[i]:a);
        p.currentIndex=allowed(currentIndex)?currentIndex:(p.mock.windows?.find(w=>elapsed>=w.from&&elapsed<w.to)?.start??p.currentIndex);
      }
      if(pause===true&&!submit)pauseMockClock(p,now);
      p.version++;p.updatedAt=now;
      return submit?{record:finishMock(data,id,p,now)}:{progress:publicMock(p)};
    });
    if(!result)return fail(res,409,"Mock conflict or invalid progress.");
    res.json({...result,serverNow:Date.now()});
  });
  // Fallback for browser close/navigation when a final answer snapshot cannot be sent.
  router.post("/mock-pause",async(req,res)=>{
    const {attemptId,version}=req.body||{};
    if(!validId(attemptId)||!Number.isSafeInteger(version)||version<0)return fail(res,400,"Invalid pause request.");
    const result=await db.transact(data=>{
      const id=req.aspirant.id,now=Date.now(),p=data.activeExams[id]?.[attemptId],existing=data.quizHistory[id]?.[attemptId];
      if(existing?.mode==="mock")return {record:existing};
      if(p?.mode!=="mock")return null;
      if(p.pausedAt)return {progress:publicMock(p)};
      if(mockExpired(p,now))return {record:finishMock(data,id,p,now)};
      if(p.version!==version)return null;
      pauseMockClock(p,now);p.version++;return {progress:publicMock(p)};
    });
    if(!result)return fail(res,409,"Mock pause conflict.");
    res.json({...result,serverNow:Date.now()});
  });
  // Only the explicit Incomplete Quizzes screen invokes this; generic study reads do not pause attempts.
  router.post("/mock-pause-incomplete",async(req,res)=>{
    const activeExams=await db.transact(data=>{
      const id=req.aspirant.id,now=Date.now(),records=data.activeExams[id]||{};
      for(const p of Object.values(records)){
        if(mockExpired(p,now))finishMock(data,id,p,now);
        else if(p.mode==="mock"&&pauseMockClock(p,now))p.version++;
      }
      return Object.values(records).map(({answerKey,...p})=>p);
    });
    res.json({activeExams,serverNow:Date.now()});
  });
  router.post("/practice-progress",async(req,res)=>{
    const {attemptId,questionIds,answers,currentIndex,version,optionOrders,reviewFlags,fiftyFiftyFlags,hiddenOptions,quizSettings,retakeOf,mutationId,examName}=req.body||{};
    if(mutationId!==undefined&&!validId(mutationId))return fail(res,400,"Invalid mutation ID.");
    if(examName!==undefined&&(typeof examName!=="string"||examName.length>120||!examName.trim()))return fail(res,400,"Invalid exam name.");
    if(retakeOf!==undefined&&!validId(retakeOf))return fail(res,400,"Invalid original test.");
    if(quizSettings!==undefined&&(!quizSettings||typeof quizSettings!=="object"||!Number.isInteger(quizSettings.quizTime)||quizSettings.quizTime<1||quizSettings.quizTime>300||!["practiceMode","retryMode","enableDrawing","shuffleAnswerOptions"].every(k=>typeof quizSettings[k]==="boolean")))return fail(res,400,"Invalid quiz settings.");
    if(quizSettings?.shuffleQuestions!==undefined&&typeof quizSettings.shuffleQuestions!=="boolean")return fail(res,400,"Invalid question shuffle setting.");
    const config=quizSettings?{practiceMode:quizSettings.practiceMode,quizTime:quizSettings.quizTime,retryMode:quizSettings.retryMode,enableDrawing:quizSettings.enableDrawing,shuffleAnswerOptions:quizSettings.shuffleAnswerOptions,...(quizSettings.shuffleQuestions===undefined?{}:{shuffleQuestions:quizSettings.shuffleQuestions})}:null;
    if(!validId(attemptId)||!Array.isArray(questionIds)||questionIds.length<1||questionIds.length>500||!questionIds.every(validQuestionId)||new Set(questionIds).size!==questionIds.length||!Array.isArray(answers)||answers.length!==questionIds.length||!answers.every(a=>a===null||(Number.isInteger(a)&&a>=0&&a<20))||!Number.isInteger(currentIndex)||currentIndex<0||currentIndex>=questionIds.length||!Number.isSafeInteger(version)||version<0) return fail(res,400,"Invalid practice progress.");
    if(hiddenOptions!==undefined&&(!Array.isArray(hiddenOptions)||hiddenOptions.length!==questionIds.length||!Array.isArray(optionOrders)||optionOrders.length!==questionIds.length||!hiddenOptions.every((v,i)=>v===null||(Array.isArray(v)&&Array.isArray(optionOrders[i])&&v.length>0&&v.length<optionOrders[i].length&&new Set(v).size===v.length&&v.every(n=>Number.isInteger(n)&&n>=0&&n<optionOrders[i].length)))))return fail(res,400,"Invalid hidden options.");
    if([reviewFlags,fiftyFiftyFlags].some(flags=>flags!==undefined&&(!Array.isArray(flags)||flags.length!==questionIds.length||!flags.every(v=>typeof v==="boolean"))))return fail(res,400,"Invalid practice flags.");
    if(optionOrders!==undefined && (!Array.isArray(optionOrders)||optionOrders.length!==questionIds.length||!optionOrders.every((order,i)=>Array.isArray(order)&&order.length>=2&&order.length<=20&&new Set(order).size===order.length&&order.every(n=>Number.isInteger(n)&&n>=0&&n<order.length)&&(answers[i]===null||answers[i]<order.length))))return fail(res,400,"Invalid option order.");
    const result=await db.transact(data=>{
      const id=req.aspirant.id, records=data.activeExams[id]??={};
      if(data.quizHistory[id]?.[attemptId]) return null;
      const previous=records[attemptId];
      if(previous?.mode==="mock")return null;
      // Only an identical operation with the same client-issued ID can replay.
      const mutationHash=mutationId?fingerprint([version,questionIds,answers,currentIndex,optionOrders,reviewFlags,fiftyFiftyFlags,hiddenOptions,config,retakeOf,examName]):null;
      if(previous?.lastMutationId===mutationId&&mutationId){
        return previous.version===version+1&&previous.lastMutationHash===mutationHash?previous:null;
      }
      const quizId=previous?.quizId||quizRoot(data,id,retakeOf,attemptId,questionIds,"practice");
      if(!quizId||(previous&&retakeOf&&quizRoot(data,id,retakeOf,attemptId,questionIds,"practice")!==quizId))return null;
      if(previous?.quizSettings&&config&&JSON.stringify(previous.quizSettings)!==JSON.stringify(config)){
        // A legacy server did not store shuffleQuestions. Permit filling only that missing flag,
        // with the normal attempt/version/question/option checks below. Never alter any saved setting.
        const {shuffleQuestions,...legacyConfig}=config;
        if(Object.hasOwn(previous.quizSettings,"shuffleQuestions")||typeof shuffleQuestions!=="boolean"||JSON.stringify(previous.quizSettings)!==JSON.stringify(legacyConfig))return null;
      }
      if((previous?.version??0)!==version || (previous&&JSON.stringify(previous.questionIds)!==JSON.stringify(questionIds))) return null;
      if(previous&&JSON.stringify(previous.optionOrders??null)!==JSON.stringify(optionOrders??null))return null;
      if(!previous&&Object.keys(records).length>=50) return null;
      return records[attemptId]={attemptId,quizId,questionIds,answers,optionOrders:optionOrders??null,canonicalAnswers:optionOrders?answers.map((a,i)=>a===null?null:optionOrders[i][a]):null,reviewFlags:reviewFlags??previous?.reviewFlags??null,fiftyFiftyFlags:fiftyFiftyFlags??previous?.fiftyFiftyFlags??null,hiddenOptions:hiddenOptions??previous?.hiddenOptions??null,currentIndex,version:version+1,updatedAt:Date.now(),mode:"practice",examName:previous?.examName||data.quizHistory[id]?.[retakeOf]?.examName||examName,...(mutationId?{lastMutationId:mutationId,lastMutationHash:mutationHash}:{}),...(config||previous?.quizSettings?{quizSettings:config||previous.quizSettings}:{})};
    });
    if(!result) return fail(res,409,"Progress conflict or limit reached.");
    res.json({progress:result});
  });
  router.post("/complete-practice",async(req,res)=>{
    const {attemptId,version}=req.body||{};
    if(!validId(attemptId)||!Number.isSafeInteger(version)||version<1) return fail(res,400,"Invalid attempt.");
    const result=await db.transact(async data=>{
      const id=req.aspirant.id, history=data.quizHistory[id]??={};
      if(history[attemptId]) return history[attemptId].mode==="practice"?history[attemptId]:null;
      const progress=data.activeExams[id]?.[attemptId];
      if(!progress||progress.mode==="mock"||progress.version!==version) return null;
      const record={attemptId,quizId:progress.quizId||attemptId,mode:"practice",...(progress.examName?{examName:progress.examName}:{}),...(progress.quizSettings?{quizSettings:progress.quizSettings}:{}),questionIds:progress.questionIds,answers:progress.answers,optionOrders:progress.optionOrders??null,canonicalAnswers:progress.canonicalAnswers??null,total:progress.questionIds.length,answered:progress.answers.filter(a=>a!==null).length,completedAt:Date.now(),scoreVerified:false};
      if(lookupQuestions && progress.optionOrders && progress.canonicalAnswers){
        const questions=await lookupQuestions(progress.questionIds);
        if(questions.every((q,i)=>q&&q.options.length===progress.optionOrders[i].length&&Number.isInteger(q.answer)&&q.answer>=0&&q.answer<q.options.length)){
          let correct=0,wrong=0,skipped=0;
          const breakdown=new Map();
          questions.forEach((q,i)=>{
            const a=progress.canonicalAnswers[i];
            const questionId=progress.questionIds[i];
            const subject=String(q.subject||q.section||"Uncategorized"),topic=String(q.topic||"General");
            const key=JSON.stringify([subject,topic]);
            const stats=breakdown.get(key)||{subject,topic,total:0,correct:0,wrong:0,skipped:0};
            stats.total++;stats[a===null?"skipped":a===q.answer?"correct":"wrong"]++;breakdown.set(key,stats);
            const bank=data.wrongQuestions[id]??={};
            const previous=bank[questionId];
            const revisions=data.revision[id]??={};
            const revision=revisions[questionId];
            const intervals=[1,3,7,15], day=86400000;
            if(a!==null&&a!==q.answer){
              revisions[questionId]={questionId,stage:0,dueAt:record.completedAt+day,completed:false,updatedAt:record.completedAt};
            }else if(a===q.answer&&revision&&!revision.completed&&record.completedAt>=revision.dueAt){
              const stage=revision.stage+1;
              revisions[questionId]={...revision,stage,completed:stage>=intervals.length,dueAt:stage>=intervals.length?null:record.completedAt+intervals[stage]*day,updatedAt:record.completedAt};
            }
            if(a===null)skipped++;
            else if(a===q.answer){
              correct++;
              if(previous)bank[questionId]={...previous,correctCount:(previous.correctCount||0)+1,consecutiveCorrect:(previous.consecutiveCorrect||0)+1,lastPracticedAt:record.completedAt,mastered:revisions[questionId]?.completed===true};
            }else{
              wrong++;
              bank[questionId]={...previous,questionId,wrongCount:(previous?.wrongCount||0)+1,correctCount:previous?.correctCount||0,consecutiveCorrect:0,lastWrongAnswer:a,lastWrongAt:record.completedAt,lastPracticedAt:record.completedAt,mastered:false};
            }
          });
          Object.assign(record,{...summarizeQuestions(questions,progress.canonicalAnswers,questions.map(q=>q.answer)),correct,wrong,skipped,accuracy:correct+wrong?Math.round(correct/(correct+wrong)*10000)/100:0,scorePercent:Math.round(correct/questions.length*10000)/100,scoreVerified:true});
        }
      }
      history[attemptId]=record;
      delete data.activeExams[id][attemptId];
      return record;
    });
    if(!result)return fail(res,409,"Save latest progress before submitting.");
    res.json({record:result});
  });
  router.post("/weak-topic-practice",async(req,res)=>{
    const {topics,mode,days}=req.body||{};
    if(!Array.isArray(topics)||topics.length<1||topics.length>20||!topics.every(t=>t&&typeof t.subject==="string"&&typeof t.topic==="string"&&t.subject.length<=300&&t.topic.length<=300)||!["all","practice","exam","mock"].includes(mode)||![0,7,30].includes(days))return fail(res,400,"Invalid topic selection.");
    if(!lookupQuestions)return fail(res,503,"Question bank unavailable.");
    const data=await readUser(req.aspirant.id,"quizHistory"),cutoff=days?Date.now()-days*86400000:0;
    const studyMode=r=>r.mode==="mock"?"mock":r.quizSettings?.practiceMode===false?"exam":"practice";
    const history=Object.values(data.quizHistory[req.aspirant.id]||{}).filter(r=>r.scoreVerified&&r.completedAt>=cutoff&&(mode==="all"||studyMode(r)===mode)).sort((a,b)=>b.completedAt-a.completedAt);
    const ids=[...new Set(history.flatMap(r=>r.questionIds||[]))].slice(0,3000);
    const questions=await lookupQuestions(ids);
    const wanted=new Set(topics.map(t=>JSON.stringify([t.subject,t.topic])));
    const matched=questions.filter(q=>q&&wanted.has(JSON.stringify([String(q.subject||q.section||"Uncategorized"),String(q.topic||"General")]))).slice(0,100);
    if(!matched.length)return fail(res,404,"No available questions for selected topics.");
    const recovered=await lookupQuestions(matched.map(q=>q.questionId),true);
    if(!recovered.questions.every(q=>q&&Array.isArray(q.options)&&q.options.length>=2))return fail(res,409,"Question bank changed. Try again.");
    res.json(recovered);
  });
  router.get("/history/:attemptId",async(req,res)=>{
    const attemptId=req.params.attemptId;
    if(!validId(attemptId))return fail(res,400,"Invalid attempt.");
    const data=await readUser(req.aspirant.id,"quizHistory"),record=data.quizHistory[req.aspirant.id]?.[attemptId];
    if(!record)return fail(res,404,"Test history not found.");
    if(!lookupQuestions||!record.optionOrders)return fail(res,409,"Original option order unavailable.");
    const {questions,fileImageMap}=await lookupQuestions(record.questionIds,true);
    if(!questions.every((q,i)=>q&&Array.isArray(q.options)&&q.options.length===record.optionOrders[i].length))return fail(res,409,"Original questions unavailable or changed.");
    const snapshot=questions.map((q,i)=>({...q,questionId:record.questionIds[i],originalOptionIndices:record.optionOrders[i],options:record.optionOrders[i].map(j=>q.options[j]),answer:record.optionOrders[i].indexOf(q.answer)}));
    res.json({record,questions:snapshot,fileImageMap});
  });
  // Lightweight per-attempt acknowledgement, scoped to the authenticated aspirant.
  router.get("/practice-status/:attemptId",async(req,res)=>{
    const attemptId=req.params.attemptId,id=req.aspirant.id;
    if(!validId(attemptId))return fail(res,400,"Invalid attempt.");
    const data=await readUser(id,"activeExams","quizHistory");
    const record=data.quizHistory[id]?.[attemptId],progress=data.activeExams[id]?.[attemptId];
    if(record?.mode==="practice")return res.json({record});
    if(progress?.mode==="practice")return res.json({progress});
    return res.json({progress:null,record:null});
  });
  router.get("/practice-resume/:attemptId",async(req,res)=>{
    const attemptId=req.params.attemptId;
    if(!validId(attemptId))return fail(res,400,"Invalid attempt.");
    const data=await readUser(req.aspirant.id,"activeExams");
    const progress=data.activeExams[req.aspirant.id]?.[attemptId];
    if(!progress||progress.mode==="mock")return fail(res,404,"Practice attempt not found.");
    if(!lookupQuestions||!progress.optionOrders)return fail(res,409,"Original option order unavailable.");
    const {questions,fileImageMap}=await lookupQuestions(progress.questionIds,true);
    if(!questions.every((q,i)=>q&&Array.isArray(q.options)&&q.options.length===progress.optionOrders[i].length))return fail(res,409,"Original questions unavailable or changed.");
    const snapshot=questions.map((q,i)=>{
      const order=progress.optionOrders[i];
      return {...q,questionId:progress.questionIds[i],originalOptionIndices:order,options:order.map(index=>q.options[index]),answer:order.indexOf(q.answer)};
    });
    res.json({progress,questions:snapshot,fileImageMap});
  });
  router.post("/discard-practice",async(req,res)=>{
    const id=req.body?.attemptId;
    if(!validId(id)) return fail(res,400,"Invalid attempt.");
    await db.transact(data=>{if(data.activeExams[req.aspirant.id]) delete data.activeExams[req.aspirant.id][id];});
    res.sendStatus(204);
  });
  router.get("/me",(req,res)=>res.json({user:{...req.aspirant.user,storageBytes:db.storageBytes?.(req.aspirant.id)}}));
  router.post("/profile",async(req,res)=>{
    const name=req.body?.name;
    if(typeof name!=="string"||!name.trim()||name.length>100) return fail(res,400,"Invalid name.");
    const user=await db.transact(data=>{
      const u=data.users[req.aspirant.id];u.name=name.trim();return publicUser(u);
    });
    res.json({user:{...user,storageBytes:db.storageBytes?.(user.id)}});
  });
  const defaults={practice:true,drawing:false,shuffle:true,retry:false,dark:false,bold:false};
  router.get("/settings",async(req,res)=>{
    const data=await readUser(req.aspirant.id,"settings");
    res.json({settings:{...defaults,...data.settings[req.aspirant.id]}});
  });
  router.post("/settings",async(req,res)=>{
    const patch=req.body;
    if(!patch||typeof patch!=="object"||Array.isArray(patch)||Object.entries(patch).some(([k,v])=>!Object.hasOwn(defaults,k)||typeof v!=="boolean")) return fail(res,400,"Invalid settings.");
    const settings=await db.transact(data=>{
      const next={...defaults,...data.settings[req.aspirant.id],...patch};
      data.settings[req.aspirant.id]=next;return next;
    });
    res.json({settings});
  });
  router.post("/remove-device",async(req,res)=>{
    await db.transact(data=>{
      for(const [key,s] of Object.entries(data.sessions)) if(s.userId===req.aspirant.id&&key!==req.aspirant.sessionKey&&s.deviceId===req.body?.id) delete data.sessions[key];
    });
    res.sendStatus(204);
  });
  router.get("/devices",async(req,res)=>{
    const sessions=await readDevices(req.aspirant.id);
    res.json({devices:Object.entries(sessions).filter(([,s])=>s.userId===req.aspirant.id&&s.expiresAt>Date.now()).map(([id,s])=>({id:s.deviceId,current:id===req.aspirant.sessionKey,expiresAt:s.expiresAt,createdAt:s.createdAt}))});
  });
  router.post("/logout-other-devices",async(req,res)=>{
    await db.transact(data=>{
      for(const [key,s] of Object.entries(data.sessions)) if(s.userId===req.aspirant.id&&key!==req.aspirant.sessionKey) delete data.sessions[key];
    });
    res.sendStatus(204);
  });
  router.post("/logout",async(req,res)=>{
    await db.transact(data=>{delete data.sessions[req.aspirant.sessionKey];});
    if(cookieClient(req))res.clearCookie(cookieName,cookieOptions);
    res.sendStatus(204);
  });
  return router;
}
