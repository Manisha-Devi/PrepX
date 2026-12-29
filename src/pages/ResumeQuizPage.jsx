import {LoadingState,ErrorState,EmptyState} from "../components/UiFeedback";
import AspirantIcon from "../components/AspirantIcon";
import {AspirantHeader} from "../components/AspirantNavigation";
import React,{useEffect,useState} from "react";
import {Link,useNavigate} from "react-router-dom";
import {savedQuizMode,loadStudy,discardPractice,aspirantToken,sessionFingerprint,studyRequest,readPendingPractice,samePracticeSnapshot,flushPendingPractice,archivePendingPractice} from "../services/aspirantStudyApi";
import dataManager from "../utils/dataManager";
import "./AspirantAccount.css";
import "./AspirantDashboard.css";
export default function ResumeQuizPage(){
 const [records,setRecords]=useState([]),[message,setMessage]=useState(""),[busy,setBusy]=useState(true),[dark,setDark]=useState(false),[mode,setMode]=useState("all"),[now,setNow]=useState(Date.now());
 const navigate=useNavigate();
 const [localAvailable,setLocalAvailable]=useState(false);
 useEffect(()=>{let active=true;const check=async()=>{try{const owner=aspirantToken(),fingerprint=await sessionFingerprint(owner),meta=await dataManager.readRecoveryRecord("examMeta"),quiz=await dataManager.readRecoveryRecord("finalQuiz");const queued=meta?.aspirantAttemptId&&await dataManager.readRecoveryRecord("aspirantSubmission:"+fingerprint+":"+meta.aspirantAttemptId);if(active)setLocalAvailable(!!(owner&&aspirantToken()===owner&&fingerprint&&meta?.aspirantAttemptId&&meta.aspirantSession===fingerprint&&!meta.mock&&!queued&&!meta.localCompletedAt&&Array.isArray(quiz)&&quiz.length));}catch{if(active)setLocalAvailable(false);}};void check();window.addEventListener("offline",check);window.addEventListener("online",check);return()=>{active=false;window.removeEventListener("offline",check);window.removeEventListener("online",check);};},[]);
 useEffect(()=>{let active=true;if(!aspirantToken()){navigate("/login",{replace:true});return;}Promise.all([studyRequest("mock-pause-incomplete",{}),studyRequest("settings")]).then(async ([paused,s])=>{const d=await loadStudy("active");if(active){setRecords(d.activeExams||paused.activeExams||[]);setDark(!!s.settings.dark);}}).catch(e=>{if(active)setMessage(e.message);}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[navigate]);
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[]);
 async function resume(record){
 setBusy(true);setMessage("");
 try{
 const token=aspirantToken();
 const fingerprint=await sessionFingerprint(token);
 if(record.mode==="mock"){
   if(!window.confirm("Resume saved mock answers and continue from the remaining time? Unsynced local answers may be replaced."))return;
   const recovered=await studyRequest("mock-resume/"+encodeURIComponent(record.attemptId),undefined,token);
   if(aspirantToken()!==token||!fingerprint)throw new Error("Aspirant session changed");
   if(recovered.record){navigate("/history");return;}
   const p=recovered.progress,questions=recovered.questions;
   const answers=Object.fromEntries(p.answers.flatMap((a,i)=>a===null?[]:[[i,a]]));
   const review=Object.fromEntries((p.reviewFlags||[]).flatMap((v,i)=>v?[[i,true]]:[]));
   for(const [k,v] of [["practiceMode",false],["retryMode",false],["enableDrawing",false],["quizTime",p.mock.duration]])if(!await dataManager.setUserSetting(k,v))throw new Error("Could not save mock settings");
   if(!await dataManager.setExamData("finalQuiz",questions)||!await dataManager.setFileImageMap(recovered.fileImageMap||{})||!await dataManager.setExamData("examState",{answers,review,current:p.currentIndex,fiftyFiftyUsed:{}})||!await dataManager.setExamData("examMeta",{examName:p.examName,startedAt:Date.now()-(recovered.serverNow-p.startedAt),mock:{...p.mock,attemptId:p.attemptId,session:fingerprint,serverVersion:p.version,deadline:p.deadline,serverOffset:recovered.serverNow-Date.now()}}))throw new Error("Could not recover mock test locally");
   navigate("/exam");return;
 }
 const quiz=await dataManager.getExamData("finalQuiz"),meta=await dataManager.getExamData("examMeta");
 const local=await dataManager.getExamData("examState");
 const same=Array.isArray(quiz)&&meta?.aspirantAttemptId===record.attemptId&&meta.aspirantSession===fingerprint&&JSON.stringify(quiz.map(q=>q.questionId))===JSON.stringify(record.questionIds);
 if(!window.confirm(same?"Resume saved cloud progress? Unsynced local answers may be replaced.":"Recover this test from your account? Current local test may be replaced."))return;
 const recovered=await studyRequest("practice-resume/"+encodeURIComponent(record.attemptId),undefined,token);
 let progress=recovered.progress;
 const questions=recovered.questions;
 const pending=await readPendingPractice(record.attemptId);
 if(pending){
   if(!window.confirm("Unsynced local answers found. Try syncing these answers before resuming? Cancel keeps both copies unchanged."))return;
   try{progress=await flushPendingPractice(record.attemptId,token)||progress;}
   catch(error){
    if(error.status!==409)throw error;
    if(!window.confirm("Another device changed this test. Use cloud answers instead? Your local pending answers will be archived on this device. Cancel keeps both copies."))return;
    await archivePendingPractice(record.attemptId,token);
    progress=(await studyRequest("practice-resume/"+encodeURIComponent(record.attemptId),undefined,token)).progress;
   }
 }

 if(aspirantToken()!==token)throw new Error("Aspirant session changed");
 const matchingOrder=same&&JSON.stringify(quiz.map(q=>q.originalOptionIndices??q.options.map((_,i)=>i)))===JSON.stringify(progress.optionOrders);
 const answers=Object.fromEntries(progress.answers.flatMap((a,i)=>a===null?[]:[[i,a]]));
 const settings=progress.quizSettings||(matchingOrder?meta?.quizSettings:null)||{practiceMode:true,quizTime:Math.max(1,Math.min(300,questions.length)),retryMode:false,enableDrawing:false,shuffleAnswerOptions:false};
 for(const [key,value] of Object.entries(settings))if(!await dataManager.setUserSetting(key,value))throw new Error("Could not restore test settings");
 if(!matchingOrder){
   if(!await dataManager.setExamData("finalQuiz",questions))throw new Error("Could not recover test");
   await dataManager.setFileImageMap(recovered.fileImageMap||{});
 }
 if(!await dataManager.setExamData("examState",{answers,current:progress.currentIndex,review:Array.isArray(progress.reviewFlags)?Object.fromEntries(progress.reviewFlags.flatMap((v,i)=>v?[[i,true]]:[])):matchingOrder?local?.review||{}:{},fiftyFiftyUsed:Array.isArray(progress.hiddenOptions)?Object.fromEntries(progress.hiddenOptions.flatMap((v,i)=>Array.isArray(v)?[[i,v]]:[])):matchingOrder?Object.fromEntries(Object.entries(local?.fiftyFiftyUsed||{}).filter(([,v])=>Array.isArray(v))):{}}))throw new Error("Local state save failed");
 if(!await dataManager.setExamData("examMeta",{examName:progress.examName||(matchingOrder?meta?.examName:undefined),startedAt:matchingOrder?meta.startedAt||Date.now():Date.now(),aspirantAttemptId:progress.attemptId,aspirantVersion:progress.version,aspirantSession:fingerprint,quizSettings:settings,...(progress.quizId&&progress.quizId!==progress.attemptId?{retakeOf:progress.quizId}:{})}))throw new Error("Local metadata save failed");
 // The journal is removed only after acknowledgement or explicit archival.
 navigate("/exam");
 }catch(e){setMessage(e.message);}finally{setBusy(false);}
 }
 async function discard(id){if(!window.confirm("Discard this saved test?"))return;setBusy(true);try{await discardPractice(id);setRecords(old=>old.filter(r=>r.attemptId!==id));}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 const filtered=records.filter(r=>mode==="all"||savedQuizMode(r)===mode);
 const countdown=r=>{const n=Math.max(0,Math.ceil((r.pausedAt?r.remainingMs:r.deadline-now)/1000));return Math.floor(n/60)+":"+String(n%60).padStart(2,"0");};
 return <main className={"sd vn-resume-page "+(dark?"sd-dark":"")}><AspirantHeader title="Resume Test" icon="play" dark={dark} onTheme={()=>setDark(v=>!v)}/><section><h2>Incomplete Tests</h2><div className="sd-grid sd-history-stats vn-three-stats">{[[records.filter(r=>savedQuizMode(r)==="practice").length,"Practice","blue","book"],[records.filter(r=>savedQuizMode(r)==="exam").length,"Exam","lavender","history"],[records.filter(r=>r.mode==="mock").length,"Mock","orange","test"]].map(([v,l,c,i])=><div key={l} className={"sd-tile "+c}><strong>{v}</strong><AspirantIcon name={i}/><span>{l}</span></div>)}</div><div className="vn-info"><AspirantIcon name="cloud"/><span>Resume server-saved progress on any device. Mock test timers are paused here and continue when you resume.</span></div>{localAvailable&&<div className="vn-info"><span>Practice saved on this device can be opened without internet.</span><button className="sd-primary" disabled={busy} onClick={()=>navigate("/exam")}>Resume local test</button></div>}<div className="vn-choice-row">{[["all","All"],["practice","Practice"],["exam","Exam"],["mock","Mock"]].map(([v,l])=><button key={v} aria-pressed={mode===v} onClick={()=>setMode(v)}>{l}</button>)}</div>{busy&&<LoadingState label="Loading saved tests…" rows={2}/>} {message&&<ErrorState message={message}/>} {!busy&&!message&&!filtered.length&&!localAvailable&&<EmptyState title="No saved incomplete tests" description="Start a new test to see your saved progress." icon="history"/>}{filtered.map(r=>{const answered=r.answers.filter(a=>a!==null).length,total=r.questionIds.length,reviewed=(r.reviewFlags||[]).filter(Boolean).length;return <article className="vn-resume-card" key={r.attemptId}><div className="vn-resume-title"><AspirantIcon name={r.mode==="mock"?"test":"book"} size={26}/><div><b>{r.examName||(r.mode==="mock"?"Mock":savedQuizMode(r)==="exam"?"Exam":"Practice")}</b><small>Saved {new Date(r.updatedAt).toLocaleString("en-IN")}</small></div><strong>{Math.round(answered/Math.max(1,total)*100)}%</strong></div><div className="vn-progress-line"><span>Progress</span><b>{answered} / {total}</b></div><progress max={total||1} value={answered}/><div className="sd-grid">{[[answered,"Answered","green"],[total-answered,"Remaining","lavender"],[reviewed,"For Review","blue"],[r.mode==="mock"?countdown(r):savedQuizMode(r)==="exam"?r.quizSettings.quizTime+" min":"Unlimited",savedQuizMode(r)==="exam"?"Duration":"Time Left","orange"]].map(([v,l,c])=><div key={l} className={"sd-tile "+c}><strong>{v}</strong><span>{l}</span></div>)}</div><div className="vn-step-actions"><button disabled={busy} onClick={()=>discard(r.attemptId)}>Discard</button><button disabled={busy} className="sd-primary" onClick={()=>resume(r)}><AspirantIcon name="play" size={19}/>{r.mode==="mock"&&!r.pausedAt&&r.deadline<=now?"View Result":"Resume"}</button></div></article>;})}<Link className="sd-primary" to="/"><AspirantIcon name="plus"/> New Practice</Link></section></main>;
}
