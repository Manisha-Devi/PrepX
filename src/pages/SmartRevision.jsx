import {LoadingState,ErrorState,EmptyState} from "../components/UiFeedback";
import AspirantIcon from "../components/AspirantIcon";
import {AspirantHeader} from "../components/AspirantNavigation";
import React,{useEffect,useState} from "react";
import {Link,useNavigate} from "react-router-dom";
import {aspirantToken,studyRequest,sessionFingerprint} from "../services/aspirantStudyApi";
import dataManager from "../utils/dataManager";
import "./AspirantDashboard.css";
import "./SmartRevision.css";
const dateKey=t=>new Date(t).toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
const stages=[1,3,7,15];
export default function SmartRevision(){
 const navigate=useNavigate(),[data,setData]=useState(null),[filter,setFilter]=useState("due"),[selected,setSelected]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[dark,setDark]=useState(false);
 const [refresh,setRefresh]=useState(0),[loadFailed,setLoadFailed]=useState(false);
 useEffect(()=>{let active=true;setError("");setLoadFailed(false);const token=aspirantToken();if(!token){navigate("/login",{replace:true});return;}Promise.all([studyRequest("revision",undefined,token),studyRequest("settings",undefined,token)]).then(([r,s])=>{if(active){setData(r);setDark(!!s.settings.dark);}}).catch(e=>{if(active){setLoadFailed(true);setError(e.message);}});return()=>{active=false;};},[navigate,refresh]);
 const items=data?.items||[],counts=data?.counts||{},now=Date.now();
 const visible=items.filter(r=>filter==="due"?r.status==="due":r.calendarStatus===filter);
 const eligible=visible.filter(r=>r.status==="due"&&r.question);
 const chosen=items.filter(r=>r.status==="due"&&r.question&&selected.includes(r.questionId));
 const all=eligible.length>0&&eligible.every(r=>selected.includes(r.questionId));
 async function start(){
  if(!chosen.length||chosen.length>500){setError("Select 1–500 available due questions.");return;}
  if(!window.confirm("Start revision? Current local test will be replaced."))return;
  setBusy(true);setError("");
  try{
   const owner=aspirantToken(),fingerprint=await sessionFingerprint(owner);
   const recovered=await studyRequest("revision-start",{questionIds:chosen.map(r=>r.questionId)},owner);
   if(!fingerprint||aspirantToken()!==owner)throw new Error("Aspirant session changed");
   const questions=recovered.questions;
   for(const [k,v] of [["practiceMode",true],["retryMode",false],["enableDrawing",false],["quizTime",questions.length]])if(!await dataManager.setUserSetting(k,v))throw new Error("Could not save settings");
   if(!await dataManager.setExamData("finalQuiz",questions)||!await dataManager.setFileImageMap(recovered.fileImageMap||{})||!await dataManager.setExamData("examState",{answers:{},current:0,review:{},fiftyFiftyUsed:{}})||!await dataManager.setExamData("examMeta",{startedAt:Date.now(),aspirantAttemptId:crypto.randomUUID(),aspirantVersion:0,aspirantSession:fingerprint}))throw new Error("Could not save revision session");
   navigate("/exam");
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }
 return <main className={"sd sr "+(dark?"sd-dark":"")}><AspirantHeader title="Smart Revision" icon="calendar" dark={dark} onTheme={()=>setDark(v=>!v)}/><section>
 <div className="sd-grid sd-stats">{[["today","Due Today","lavender"],["overdue","Overdue","red"],["upcoming","Upcoming","orange"],["completed","Completed","green"]].map(([k,l,c])=><button key={k} className={"sd-tile "+c} aria-pressed={filter===k} onClick={()=>setFilter(k)}><strong>{data?counts[k]??0:"—"}</strong><AspirantIcon name={k==="completed"?"test":k==="overdue"?"wrong":"calendar"}/><span>{l}</span></button>)}</div>
 <h3>Upcoming 7 days</h3><div className="sr-calendar">{Array.from({length:7},(_,i)=>{const d=now+i*86400000,key=dateKey(d),n=items.filter(r=>!r.completed&&r.dueAt&&dateKey(r.dueAt)===key).length;return <div key={key} className={i===0?"lavender":""}><small>{new Date(d).toLocaleDateString("en-IN",{weekday:"short",timeZone:"Asia/Kolkata"})}</small><b>{new Date(d).toLocaleDateString("en-IN",{day:"numeric",timeZone:"Asia/Kolkata"})}</b><small>{n} due</small></div>;})}</div>
 <h3>Revision Cycle</h3><div className="sr-cycle">{stages.map((v,i)=><div key={v} className="lavender"><b>Day {v}</b><small>{["First","Second","Third","Final"][i]}</small></div>)}</div><p>Intervals start after each successful due revision. Incorrect answers restart the cycle.</p>
 <div className="sr-filters">{[["due","All due"],["today","Today"],["overdue","Overdue"],["upcoming","Upcoming"],["completed","Completed"]].map(([v,l])=><button key={v} aria-pressed={filter===v} onClick={()=>setFilter(v)}>{l}</button>)}</div>
 {error&&<ErrorState message={error} onRetry={loadFailed?()=>setRefresh(n=>n+1):undefined}/>} {!data&&!loadFailed&&<LoadingState label="Loading revision schedule…"/>}{data&&!visible.length&&<EmptyState title="No questions in this category." description="Choose another revision filter or practice to build your schedule." action="Start practice" to="/"/>}
 {!!eligible.length&&<label><input type="checkbox" checked={all} onChange={()=>setSelected(old=>all?old.filter(id=>!eligible.some(r=>r.questionId===id)):[...new Set([...old,...eligible.map(r=>r.questionId)])])}/> Select all available</label>}
 {visible.map(r=><article className="sr-card" key={r.questionId}><div className="sr-head"><AspirantIcon name="book" size={24}/><b>{r.question?.topic||r.question?.subject||"Revision question"}</b><input aria-label="Select revision question" type="checkbox" disabled={r.status!=="due"||!r.question||busy} checked={selected.includes(r.questionId)} onChange={()=>setSelected(old=>old.includes(r.questionId)?old.filter(id=>id!==r.questionId):[...old,r.questionId])}/></div><small>{r.question?.subject||"Question unavailable"} · {r.completed?"Completed":r.calendarStatus}</small><details><summary>View Details</summary><p>{r.question?.question||"Original question unavailable"}</p></details><p>{r.completed?"All stages complete":"Stage "+(r.stage+1)+" · "+new Date(r.dueAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</p><div className="sr-progress">{stages.map((_,i)=><span key={i} style={{background:i<r.stage?"#22c55e":i===r.stage?"#7664cf":"#cbd5e1"}}/>)}</div></article>)}
 <button className="sd-primary" disabled={busy||!chosen.length||chosen.length>500} onClick={start}>{busy?"Starting…":"Start Revision ("+chosen.length+") →"}</button>
 </section></main>;
}
