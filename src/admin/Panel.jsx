import {cloudStorage} from "../utils/cloudStorage.js";
import {Decision,I,Login,Dashboard,Frame} from "./Workspace";
export {Dashboard};
import React,{useState,useEffect} from "react";
import {railwayOrigin} from "../apiOrigin.js";
const QuestionCard=React.lazy(()=>import("../components/QuestionCard"));
import "../styles/ResultPage.css";
import "./panel.css";
import Rich,{hasContent} from "./Rich";

const sections=["Dashboard","Aspirants","Question Bank","Folder Management"];
const date=t=>new Date(t).toLocaleString("en-IN");
const split=(v,sep=",")=>v.split(sep).map(s=>s.trim()).filter(Boolean);
const pathOf=(f,c)=>c.paths?.find(([key])=>key===f.filename)?.[1]??f.metadata?.index??[];
const exams=files=>[...new Set(["JKSSB JA","JKSSB Constable","JKSSB FAA",...files.flatMap(f=>f.metadata?.exams||[])])];
const base=(import.meta.env.VITE_API_BASE_URL||railwayOrigin).replace(/\/+$/,"")+"/api/panel/";
export default function Panel(){
 const [token,setToken]=useState(""),[data,setData]=useState(null),[page,setPage]=useState(0),[notice,message]=useState(""),[busy,lock]=useState(false),[night,theme]=useState(false);
 const [editor,setEditor]=useState(null);
 const [bankKey,resetBank]=useState(0);
 const [decision,show]=useState(null);
 const ask=options=>new Promise(resolve=>show({...options,finish:value=>{show(null);resolve(value);}}));
 function clear(){setEditor(null);show(null);setToken("");setData(null);setPage(0);}
 useEffect(()=>{
  if(!token)return;
  const timer=setTimeout(()=>{clear();message("Session expired. Sign in again.");},3600000);
  return ()=>clearTimeout(timer);
 },[token]);
 async function api(route,body,key=token){
  const r=await fetch(base+route,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(60000),method:body?"POST":"GET",headers:{...(body?{"Content-Type":"application/json"}:{}),...(key?{Authorization:"Bearer "+key}:{})},body:body&&JSON.stringify(body)});
  if(r.status===401)clear();
  const result=await r.json().catch(()=>null);
  if(!r.ok||!result)throw Error(result?.error||"Admin service unavailable.");
  return result;
 }
 async function run(fn){
  if(busy)return;
  lock(true);message("");
  try{await fn();}catch(e){message(e.message);}finally{lock(false);}
 }
 const reload=async key=>setData(await api("summary",null,key));
 const save=async(route,body)=>{await api(route,body);await reload();message("Changes saved.");};

 const go=async i=>{
  if(editor){
   if(!await ask({title:"Close editor?",detail:"Unpublished edits will be lost.",accept:"Close editor"}))return;
   setEditor(null);resetBank(k=>k+1);
  }
  setPage(i);message("");window.scrollTo(0,0);};
 const Page=[Dashboard,Aspirants,Banks,Folders][page];
 return <div className={"px-admin"+(night?" night":"")}>
 {!token||!data?<Login {...{busy,notice}} submit={e=>{
  e.preventDefault();const values=Object.fromEntries(new FormData(e.currentTarget));
  run(async()=>{const r=await api("login",values);await reload(r.token);setToken(r.token);});

 }}/>:<Frame {...{editor,sections,page,go,night,theme,busy,notice}} refresh={()=>run(()=>reload())} logout={()=>run(async()=>{try{await api("logout",{});}finally{clear();}})}>
 <Page key={bankKey} setEditor={setEditor} {...data} {...{run,api,save,message,reload,go,ask,night}}/></Frame>}
 {decision&&<Decision {...decision}/>}
 </div>;
}
function Search({value,onChange,label}){
 return <div className="px-input"><I name="search"/><input type="search" aria-label={label} placeholder={label} value={value} onChange={e=>onChange(e.target.value)}/></div>;
}
function Pager({n,total,set}){
 return total>12?<div className="px-line"><small>{n*12+1}–{Math.min(total,n*12+12)} of {total}</small>
 <button disabled={!n} onClick={()=>set(n-1)}>Previous</button><button disabled={12*(n+1)>=total} onClick={()=>set(n+1)}>Next</button></div>:null;
}
export function Aspirants({ask,users,save,run}){
 const [q,search]=useState(""),[status,filter]=useState("All"),[page,move]=useState(0);
 const list=users.filter(u=>(status==="All"||!!u.blocked===(status==="Blocked"))&&[u.name,u.email,u.mobile,u.id].join(" ").toLowerCase().includes(q.toLowerCase())).sort((a,b)=>b.createdAt-a.createdAt);
 const n=Math.min(page,Math.max(0,Math.ceil(list.length/12)-1));
 return <article><div className="px-line"><h2>Accounts ({list.length})</h2>
 <Search value={q} onChange={v=>{search(v);move(0);}} label="Name, email, mobile or ID"/>
 <select value={status} aria-label="Account status" onChange={e=>{filter(e.target.value);move(0);}}>{["All","Enabled","Blocked"].map(v=><option key={v} value={v}>{v==="All"?"All accounts":v}</option>)}</select></div>
 <div className="px-people px-head"><span>Aspirant</span><span>Status</span><span>Attempts</span><span>Joined</span></div>
 {list.slice(n*12,n*12+12).map(u=><details key={u.id}><summary className="px-people">
 <span className="px-person"><i>{u.name?.[0]}</i><span><b>{u.name}</b><small>{u.email}</small><small className="px-cloud-used">Cloud storage · {cloudStorage(u.storageBytes)}</small></span></span>
 <span className={"px-badge"+(u.blocked?" bad":u.verified?"":" muted")}>{u.blocked?"Blocked":u.verified?"Verified":"Unverified"}</span>
 <span>{u.attempts.length}</span><span>{new Date(u.createdAt).toLocaleDateString("en-IN")}</span><I name="next" size={16}/></summary>
 <div className="px-detail">
 <p>{u.id} · {u.mobile} · Joined {date(u.createdAt)}</p>
 <div className="pa-row">{[u.blocked?"unblock":"block","logout","delete"].map(action=><button className={action==="delete"?"danger":""} key={action} onClick={async()=>{
 const removing=action==="delete";
 const title={delete:"Delete account permanently?",logout:"Log out all devices?",block:"Block this aspirant?",unblock:"Unblock this aspirant?"}[action];
 if(!await ask({title,detail:u.email,danger:removing}))return;
 const confirm=removing?await ask({title:"Confirm deletion",detail:"This permanently removes the account and its study history.",label:"Type "+u.email,accept:"Delete permanently",danger:true}):undefined;
 if(confirm!==null)run(()=>save("aspirant",{id:u.id,action,confirm}));
 }}>{action==="logout"?"Log out all devices":action==="delete"?"Delete permanently":action==="block"?"Block":"Unblock"}</button>)}</div>
 <h3>Devices ({u.devices.length})</h3>{u.devices.map(d=><p key={d.deviceId}>{d.deviceId} · {date(d.createdAt)}</p>)}
 <h3>Recent logins</h3>{u.logins?.map(t=><p key={t}>{date(t)}</p>)}
 <h3>Completed attempts ({u.attempts.length})</h3>{u.attempts.map((a,i)=><p key={i}>{a.name||a.mode} · {a.score??"—"}% · {date(a.completedAt)}</p>)}</div></details>)}

 {!list.length&&<p>No matching accounts.</p>}<Pager n={n} total={list.length} set={move}/></article>;
}
const empty=()=>({question:"",options:["","","",""],answer:0,level:0,explanation:""});
export function Banks({ask,files,api,run,reload,message,catalog,night,setEditor}){
 const [current,set]=useState(null),[snapshot,showVersion]=useState(null);
 const [position,moveCurrent]=useState(0),[archivePosition,moveArchive]=useState(0);
 const file=snapshot||current, i=snapshot?archivePosition:position, pick=snapshot?moveArchive:moveCurrent;
 const [details,change]=useState(null);
 const title=file?.filename||"";
 const folder=current ? pathOf({...current,filename:current.sourceName||current.filename},catalog).join(" / ")||"Other Question Banks" : "";
 useEffect(()=>{setEditor?.(title?{title,folder}:null)},[title,folder,setEditor]);
 const [q,search]=useState("");
 // Use the original question object as the key so drafts survive navigation and deletions.
 const [drafts,setDrafts]=useState(()=>new Map());
 const begin=(original,added=false)=>setDrafts(prev=>new Map(prev).set(original,{value:original,added}));
 const finish=()=>setDrafts(prev=>{const next=new Map(prev);next.delete(original);return next;});
 const start=React.useRef(null);
 const beginSwipe=e=>{
  const t=e.touches[0];
  start.current=e.touches.length===1 && !e.target.closest("input,textarea:focus,select,button,a,.katex-display,.rich,table,.px-table-scroll")
   ? {x:t.clientX,y:t.clientY} : null;
 };
 const endSwipe=e=>{
  const origin=start.current;
  start.current=null;
  if(!origin||e.touches.length||window.getSelection()?.type==="Range")return;
  const t=e.changedTouches[0],dx=t.clientX-origin.x,dy=t.clientY-origin.y;
  if(Math.abs(dx)>=52 && Math.abs(dx)>1.6*Math.abs(dy)){
   const next=i+(dx<0?1:-1);
   if(next>=0&&next<items.length)pick(next);
  }
 };
 const open=async name=>{
  const result=await api("bank?"+new URLSearchParams({name}));
  set({...result,filename:name,sourceName:name});
  showVersion(null);moveCurrent(0);setDrafts(new Map());change(null);
 };
 const switchVersion=version=>{
  if(!version){showVersion(null);return;}
  run(async()=>{
   const data=await api("bank?"+new URLSearchParams({name:current.sourceName,version}));
   moveArchive(0);
   showVersion({...data,filename:data.filename||current.sourceName,version});
  });
 };
 const items=file?.questions||[],original=items[i],m=file?.metadata||{};
 const draft=drafts.get(original),item=draft?.value??original;
 const update=change=>setDrafts(prev=>{
  const entry=prev.get(original);
  return entry?new Map(prev).set(original,{...entry,value:{...entry.value,...change}}):prev;
 });
 const remove=()=>{
  finish();
  set({...file,questions:items.filter((_,n)=>i!==n)});
  pick(Math.max(0,i-1));
 };
 const cancel=()=>{
  if(!draft.added)return finish();
  if(items.length>1)return remove();
  if(file.updatedAt)return finish();
  finish();
  set(null);
 };
 const saveQuestion=()=>{
  set({...file,questions:items.map(v=>v===original?item:v)});
  message?.("Question saved in this draft. Use Validate & publish to update the server.");
  finish();
 };
 const saved={name:title,title:m.title??title,exams:(m.exams||[]).join(", ")};
 const fields=snapshot? saved : details||saved;
 const dirty=!snapshot&&Object.keys(saved).some(k=>fields[k]!==saved[k]);
 const field=k=>({value:fields[k],onChange:e=>change({...fields,[k]:e.target.value})});
 const saveDetails=e=>{
  e.preventDefault();
  const name=fields.name.trim().replace(/\.json$/i,"").trim();
  const exams=split(fields.exams),label=fields.title.trim();
  if(!name||name==="."||name===".."||/[<>:"/\\|?*]/.test(name)||/\.json$/i.test(name)||new TextEncoder().encode(name).length>240)return message("Enter a valid file name.");
  if(!label||!exams.length)return message("Enter a title and at least one exam.");
  if(files.some(f=>f.filename!==file.sourceName&&f.filename===name))return message("That file name already exists.");
  set({...file,filename:name,metadata:{...m,title:label,exams}});
  change(null);message("Details saved in draft. Validate & publish to update the server.");
 };
 const duplicate=items.findIndex((v,n)=>i!==n&&v.question.trim().toLowerCase()===item.question.trim().toLowerCase());
 const download=()=>{
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify({metadata:m,questions:items},null,2)],{type:"application/json"}));a.download=file.filename+".json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 };

 const [page,move]=useState(0);
 const list=files.filter(f=>[f.filename,...pathOf(f,catalog)].join(" ").toLowerCase().includes(q.toLowerCase()));
 const n=Math.min(page,Math.max(0,Math.ceil(list.length/12)-1));
 if(!file)return <article><div className="px-line"><h2>Files ({list.length})</h2>
 <Search value={q} onChange={v=>{search(v);move(0);}} label="Find a file or folder"/>
 <button className="primary" onClick={async()=>{const filename=(await ask({title:"New question file",label:"File name",detail:"The .json extension is added automatically.",accept:"Create file"}))?.trim().replace(/\.json$/i,"");if(filename){change(null);const first=empty();setDrafts(new Map([[first,{value:first,added:true}]]));pick(0);set({filename,questions:[first],metadata:{title:filename,exams:[catalog.defaultExam||"JKSSB JA"],index:[]}});}}}><I name="plus"/>New file</button>
 <label className="px-upload"><I name="upload"/>Upload JSON<input type="file" accept=".json" multiple onChange={async e=>{
 const uploads=Array.from(e.target.files);e.target.value="";
 if(uploads.length&&await ask({title:"Import "+uploads.length+" files?",detail:"Each file will be validated. Existing files will be skipped.",accept:"Import"}))run(async()=>{
 const errors=[];for(const f of uploads)try{
 const data=JSON.parse(await f.text());
 await api("bank",{filename:f.name.replace(/\.json$/i,""),metadata:data.metadata,questions:data.questions??data});
 }catch(error){errors.push(f.name+" · "+error.message);}
 await reload();message((uploads.length-errors.length)+" imported. "+errors.join(" "));
 });
 }}/></label></div>

 <div className="px-files px-head"><span>Question file</span><span>Folder</span><span>MCQs</span></div>
 {list.slice(n*12,n*12+12).map(f=><button className="px-files" key={f.filename} onClick={()=>run(()=>open(f.filename))}>
 <span className="px-person"><i><I name="file"/></i><b>{f.filename}</b></span><small>{pathOf(f,catalog).join(" / ")||"Other Question Banks"}</small><span className="px-badge muted">{f.questionCount}</span><I name="next" size={16}/></button>)}
 {!list.length&&<p>No files found.</p>}<Pager n={n} total={list.length} set={move}/></article>;
 return <div className="px-editor">
 {snapshot&&<small>Previous version · Read only</small>}
 <div className="px-pager-mcq">
  <button aria-label="Previous question" disabled={i===0} onClick={()=>pick(i-1)}>←</button>
  <strong aria-live="polite">Question {i+1} of {items.length}</strong>
  <button aria-label="Next question" disabled={i===items.length-1} onClick={()=>pick(i+1)}>→</button>
 </div>
 <div className={"px-card-view result-page"+(night?" dark-mode":"")}
  onTouchStart={beginSwipe} onTouchCancel={()=>{start.current=null;}} onTouchEnd={endSwipe}>
  <React.Suspense fallback={<p>Loading question…</p>}>
  <QuestionCard key={i+":"+items.length} question={item} index={i}
   bookmarkControl={!file.version && (draft ? <>
    <button onClick={cancel}>Cancel</button>
    <button className="px-save" disabled={!hasContent(item.question)||item.options.some(v=>!v.trim())} onClick={saveQuestion}>Save</button>
   </> : <button onClick={()=>begin(original)}>Edit</button>)}
   editor={draft && {
    prompt:<>
     <Rich label="Question" value={item.question} change={question=>update({question})}/>
     {duplicate>=0&&<small role="alert">Duplicate of question {duplicate+1}</small>}
    </>,
    option:(value,n)=><textarea rows={1} aria-label={"Option "+(n+1)} placeholder={"Option "+(n+1)} value={value}
     onChange={e=>update({options:item.options.map((v,k)=>k===n?e.target.value:v)})}/>,
    answer:n=><input aria-label={"Correct answer "+(n+1)} type="radio" name="answer" checked={item.answer===n} onChange={()=>update({answer:n})}/>,
    controls:<>
     <small>Choose the correct answer using the circles.</small>
 <div className="pa-row"><button disabled={item.options.length>=6} onClick={()=>update({options:[...item.options,""]})}>Add option</button><button disabled={item.options.length<=2} onClick={()=>update({options:item.options.slice(0,-1),answer:Math.min(item.answer,item.options.length-2)})}>Remove last</button>
 <select aria-label="Difficulty" value={item.level} onChange={e=>update({level:+e.target.value})}>{["Easy","Medium","Hard"].map((v,n)=><option key={v} value={n}>{v}</option>)}</select></div>
    </>,
    explanation:<Rich label="Explanation" value={item.explanation||""} change={explanation=>update({explanation})}/>
   }}/>
 </React.Suspense>
 </div>
 {!snapshot&&drafts.size>0 && <small>Save or cancel edits before downloading or publishing. Editing Q{items.map((v,n)=>drafts.has(v)?n+1:null).filter(Boolean).join(", Q")}</small>}

 <fieldset disabled={!!file.version}>
 <div className="pa-row">
 <button onClick={()=>{const added=empty();begin(added,true);set({...file,questions:[...items,added]});pick(items.length);}}>Add MCQ</button>
 <button disabled={items.length===1||items.every(v=>v===original||drafts.get(v)?.added)} onClick={async()=>{if(await ask({title:"Remove question "+(i+1)+"?",detail:"The change takes effect when you publish.",accept:"Remove",danger:true})){remove();}}}>Delete MCQ</button></div>
 </fieldset>
 <details><summary>File details</summary>
 <label>Version<select aria-label="Version" value={file.version||""} onChange={e=>switchVersion(e.target.value)}>
  <option value="">Current version</option>
  {(current.versions||[]).map(v=><option key={v} value={v}>{date(Number(v.split("-")[0]))}</option>)}
 </select></label>
 <form onSubmit={saveDetails}>
 <fieldset disabled={!!snapshot}>
  <label>File name<input required {...field("name")}/></label>
  <label>Title<input required {...field("title")}/></label>
  <label>Exams, separated by commas<input required {...field("exams")}/></label>
  <label>Folder path · Read only<input readOnly value={folder}/></label>
 </fieldset>
 <div className="pa-row">
  {!snapshot&&<button className="primary" disabled={!dirty}>Save details</button>}
  <button type="button" disabled={!snapshot&&(dirty||drafts.size>0)} onClick={download}>Download JSON</button>
 </div>
 </form>
 </details>
 {!snapshot&&<button className="primary" disabled={dirty||drafts.size>0} onClick={()=>run(async()=>{
 if(items.some(v=>v.options.some(o=>!o.trim())))throw Error("Fill all options before saving.");
 if(!m.exams?.length&&file.metadata)throw Error("Enter an exam.");
 if(!await ask({title:"Publish changes?",detail:file.filename+" · "+items.length+" questions",accept:"Publish"}))return;
 await api("bank",{filename:file.filename,originalName:file.sourceName,metadata:m,questions:items,updatedAt:file.updatedAt});await open(file.filename);await reload();message("Published.");
 })}>Validate & publish</button>}
 </div>;
}

const key=JSON.stringify;
const under=(p,root)=>root.every((v,i)=>p[i]===v);
const unique=paths=>[...new Map(paths.map(p=>[key(p),p])).values()];
export function Folders({ask,files,catalog,run,save,message}){
 const choices=exams(files);
 const c={paths:[],order:[],hidden:[],disabled:[],defaultExam:"JKSSB JA",...catalog};
 const paths=files.map(f=>[f.filename,pathOf(f,c)]);
 const folders=unique([...c.order,...paths.map(([,p])=>p)].flatMap(p=>p.map((_,i)=>p.slice(0,i+1))));
 const commit=patch=>run(()=>save("catalog",{...c,...patch}));
 const change=async(p,remove=false)=>{
  const value=remove?"":await ask({title:p.length?"Rename or move folder":"New folder",label:"Folder path",initial:p.join("/"),detail:"Separate levels with /, for example Math / Algebra.",accept:p.length?"Save changes":"Create folder"});
  if(value===null)return;
  const next=split(value,"/");
  if(!remove&&(!next.length||folders.some(f=>key(f)===key(next))||(p.length&&under(next,p))))return message("Choose a new, non-nested destination.");
  if(remove&&(paths.some(([,f])=>under(f,p))||folders.some(f=>f.length>p.length&&under(f,p))))return message("Move files and subfolders first.");
  if(remove&&!await ask({title:"Delete empty folder?",detail:p.join(" / "),accept:"Delete",danger:true}))return;
  const move=f=>p.length&&under(f,p)?[...next,...f.slice(p.length)]:f;
  commit({order:p.length?folders.filter(f=>!remove||!under(f,p)).map(move):[...folders,next],hidden:c.hidden.filter(f=>!remove||!under(f,p)).map(move),paths:paths.map(([k,f])=>[k,move(f)])});
 };

 const [view,select]=useState(0),[q,search]=useState("");
 return <><article><div className="px-line"><h2>Exam visibility</h2><label className="px-default">Default exam <select value={c.defaultExam} onChange={e=>commit({defaultExam:e.target.value})}>{choices.map(v=><option key={v} disabled={c.disabled.includes(v)}>{v}</option>)}</select></label></div>
 <div className="pa-row">{choices.map(v=><button key={v} role="switch" aria-checked={!c.disabled.includes(v)} disabled={v===c.defaultExam} onClick={()=>commit({disabled:c.disabled.includes(v)?c.disabled.filter(x=>x!==v):[...c.disabled,v]})}>{v}<em/></button>)}</div></article>
 <article><div className="px-line"><div className="px-tabs">{["Folders","File locations"].map((v,i)=><button key={v} aria-pressed={view===i} onClick={()=>select(i)}>{v}</button>)}</div>
 {!view?<button className="primary" onClick={()=>change([])}><I name="plus"/>New folder</button>:<Search value={q} onChange={search} label="Find a file"/>}</div>
 {!view?<><p>Drag folders at the same level to reorder them, or use the up arrow.</p>
 {folders.map((p,i)=>{
 const hidden=c.hidden.some(f=>key(f)===key(p));
 const reorder=j=>{
 if(!Number.isInteger(j)||j<0||j>=folders.length||key(folders[j].slice(0,-1))!==key(p.slice(0,-1)))return;
 const order=folders.slice();[order[j],order[i]]=[order[i],order[j]];commit({order});
 };
 const previous=folders.findLastIndex((f,j)=>j<i&&key(f.slice(0,-1))===key(p.slice(0,-1)));
 return <div key={key(p)} className="pa-row pa-file" draggable onDragStart={e=>e.dataTransfer.setData("text/plain",String(i))} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();reorder(parseInt(e.dataTransfer.getData("text/plain"),10));}}>
 <b><I name="folder"/> {p.join(" / ")}</b><button aria-label="Move up" disabled={previous<0} onClick={()=>reorder(previous)}>↑</button>
 <button onClick={()=>change(p)}><I name="edit" size={16}/>Rename / move</button><button onClick={()=>commit({hidden:hidden?c.hidden.filter(f=>key(f)!==key(p)):[...c.hidden,p]})}><I name={hidden?"eyeOff":"eye"} size={16}/>{hidden?"Show":"Hide"}</button><button className="danger" aria-label="Delete folder" onClick={()=>change(p,true)}><I name="trash" size={16}/></button></div>;
 })}

 {!folders.length&&<p>No folders yet.</p>}</>:<>{paths.filter(([name])=>name.toLowerCase().includes(q.toLowerCase())).map(([k,p])=><label className="px-location" key={k}><I name="file"/>{k}<select value={key(p)} onChange={e=>commit({paths:paths.map(([name,f])=>[name,name===k?JSON.parse(e.target.value):f])})}><option value="[]">Other Question Banks</option>{folders.map(f=><option value={key(f)} key={key(f)}>{f.join(" / ")}</option>)}</select></label>)}</>}</article></>;
}
