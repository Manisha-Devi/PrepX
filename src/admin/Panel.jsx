import React,{useState,useEffect} from "react";
import {railwayOrigin} from "../apiOrigin.js";
import "./panel.css";

const sections=["Dashboard","Aspirants","Question Bank","Folder Management"];
const date=t=>new Date(t).toLocaleString("en-IN");
const split=(v,sep=",")=>v.split(sep).map(s=>s.trim()).filter(Boolean);
const pathOf=(f,c)=>c.paths?.find(([key])=>key===f.filename)?.[1]??f.metadata?.index??[];
const exams=files=>[...new Set(["JKSSB JA","JKSSB Constable","JKSSB FAA",...files.flatMap(f=>f.metadata?.exams||[])])];
const base=(import.meta.env.VITE_API_BASE_URL||railwayOrigin).replace(/\/+$/,"")+"/api/panel/";
export default function Panel(){
 const [token,setToken]=useState(""),[data,setData]=useState(null),[page,setPage]=useState(0),[notice,message]=useState(""),[busy,lock]=useState(false),[night,theme]=useState(false);
 function clear(){setToken("");setData(null);setPage(0);}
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
 const Page=[Dashboard,Aspirants,Banks,Folders][page];
 return <div className={"px-admin"+(night?" night":"")}>
 {!token||!data?<form className="pa-login" onSubmit={e=>{
  e.preventDefault();const values=Object.fromEntries(new FormData(e.currentTarget));
  run(async()=>{const r=await api("login",values);await reload(r.token);setToken(r.token);});
 }}>
 <strong>PrepX</strong><h1>Admin sign in</h1>
 <label>Email<input type="email" name="email" autoComplete="username" required/></label>
 <label>Password<input type="password" name="password" autoComplete="current-password" required/></label>
 <button disabled={busy}>{busy?"Signing in…":"Sign in"}</button>
 <p role="alert">{notice}</p></form>:
 <div className="pa-frame">
 <aside><strong>PrepX</strong><small>Administration</small>
 <nav>{sections.map((s,i)=><button key={s} disabled={busy} aria-current={page===i?"page":undefined} onClick={()=>{setPage(i);message("");}}>{s}</button>)}</nav></aside>
 <main><div className="pa-row"><h1>{sections[page]}</h1>
 <button onClick={()=>theme(!night)}>{night?"Light":"Dark"}</button>
 <button disabled={busy} onClick={()=>run(()=>reload())}>Refresh</button>
 <button disabled={busy} onClick={()=>run(async()=>{try{await api("logout",{});}finally{clear();}})}>Sign out</button></div>
 <div role="status">{busy?"Working…":notice}</div>
 <fieldset disabled={busy}><Page {...data} {...{run,api,save,message,reload}}/></fieldset>
 </main></div>}
 </div>;
}

export function Dashboard({users,files,storage}){
 const [days,period]=useState(1);
 const since=Date.now()-days*86400000;
 const attempts=users.flatMap(u=>u.attempts).filter(a=>a.completedAt>=since);
 return <><div className="pa-row">{[1,7,30].map(d=><button key={d} aria-pressed={days===d} onClick={()=>period(d)}>Last {d===1?"24 hours":d+" days"}</button>)}</div>
 <div className="pa-cards">{[
 ["Total aspirants",users.length],["New registrations",users.filter(u=>u.createdAt>=since).length],
 ["Active aspirants",users.filter(u=>u.logins?.some(t=>t>=since)||u.attempts.some(a=>a.completedAt>=since)).length],
 ["Total questions",files.reduce((n,f)=>n+f.questionCount,0)],
 ...["Practice","Exam","Mock"].map(m=>[m+" attempts",attempts.filter(a=>a.mode===m).length]),
 ["API status","Online"],["Volume used",((storage.total-storage.free)/1073741824).toFixed(2)+" GB"]
 ].map(([k,v])=><article key={k}>{k}<strong>{v}</strong></article>)}</div>
 <p>Activity counts sign-ins and completed attempts. Totals include all dates.</p>
 <article><h2>Completed attempts</h2>{["Practice","Exam","Mock"].map(m=><label key={m}>{m}<progress max={attempts.length||1} value={attempts.filter(a=>a.mode===m).length}/></label>)}</article></>;
}

export function Aspirants({users,save,run}){
 const [q,search]=useState(""),[status,filter]=useState("All");
 return <><div className="pa-row"><input placeholder="Search name, ID, email or mobile" value={q} onChange={e=>search(e.target.value)}/><select value={status} onChange={e=>filter(e.target.value)}>{["All","Enabled","Blocked"].map(s=><option key={s}>{s}</option>)}</select></div>
 {users.filter(u=>(status==="All"||!!u.blocked===(status==="Blocked"))&&[u.name,u.email,u.mobile,u.id].join(" ").toLowerCase().includes(q.toLowerCase())).map(u=>
 <details key={u.id}><summary>{u.name} · {u.email} · {u.blocked?"Blocked":u.verified?"Verified":"Unverified"}</summary>
 <p>{u.id} · {u.mobile} · Joined {date(u.createdAt)}</p>
 <div className="pa-row">{[u.blocked?"unblock":"block","logout","delete"].map(action=><button key={action} onClick={()=>{
 if(!window.confirm(action+" account "+u.email+"?"))return;
 const confirm=action==="delete"?window.prompt("Permanent deletion. Type "+u.email):undefined;
 if(confirm!==null)run(()=>save("aspirant",{id:u.id,action,confirm}));
 }}>{action==="logout"?"Log out all devices":action==="delete"?"Delete permanently":action}</button>)}</div>
 <h3>Devices ({u.devices.length})</h3>{u.devices.map(d=><p key={d.deviceId}>{d.deviceId} · {date(d.createdAt)}</p>)}
 <h3>Recent logins</h3>{u.logins?.map(t=><p key={t}>{date(t)}</p>)}
 <h3>Completed attempts ({u.attempts.length})</h3>{u.attempts.map((a,i)=><p key={i}>{a.name||a.mode} · {a.score??"—"}% · {date(a.completedAt)}</p>)}</details>)}
 {!users.length&&<p>No aspirants yet.</p>}</>;
}

const empty=()=>({question:"",options:["","","",""],answer:0,level:0,explanation:""});
export function Banks({files,api,run,reload,message,catalog}){
 const [file,set]=useState(null),[i,pick]=useState(0),[q,search]=useState("");
 const open=async(name,version="")=>{
  const result=await api("bank?"+new URLSearchParams({name,version}));
  set({...result,filename:name,version});pick(0);
 };
 const items=file?.questions||[],item=items[i],m=file?.metadata||{};
 const update=change=>set({...file,questions:items.map((v,n)=>n===i?{...v,...change}:v)});
 const meta=change=>set({...file,metadata:{...m,...change}});
 const duplicate=items.findIndex((v,n)=>i!==n&&v.question.trim().toLowerCase()===item.question.trim().toLowerCase());
 const download=()=>{
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify({metadata:m,questions:items},null,2)],{type:"application/json"}));a.download=file.filename+".json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 };
 if(!file)return <>
 <div className="pa-row"><input placeholder="Find a file" value={q} onChange={e=>search(e.target.value)}/>
 <button onClick={()=>{const filename=prompt("New JSON filename")?.trim().replace(/\.json$/i,"");if(filename){pick(0);set({filename,questions:[empty()],metadata:{title:filename,exams:[catalog.defaultExam||"JKSSB JA"],index:[]}});}}}>New file</button></div>
 <article><label>Upload new JSON files<input type="file" accept=".json" multiple onChange={e=>{
 const uploads=Array.from(e.target.files);e.target.value="";
 if(uploads.length&&confirm("Validate and add "+uploads.length+" files? Existing files will be skipped."))run(async()=>{
 const errors=[];for(const f of uploads)try{
 const data=JSON.parse(await f.text());
 await api("bank",{filename:f.name.replace(/\.json$/i,""),metadata:data.metadata,questions:data.questions??data});
 }catch(error){errors.push(f.name+" · "+error.message);}
 await reload();message((uploads.length-errors.length)+" imported. "+errors.join(" "));
 });
 }}/></label></article>
 {files.filter(f=>f.filename.toLowerCase().includes(q.toLowerCase())).map(f=><button className="pa-file" key={f.filename} onClick={()=>run(()=>open(f.filename))}>{f.filename} <b>{f.questionCount} MCQs</b></button>)}</>;
 return <><div className="pa-row"><button onClick={()=>{if(confirm("Close editor and discard unsaved changes?"))set(null);}}>Back</button><h2>{file.filename}</h2><button onClick={download}>Download JSON</button>
 {file.updatedAt&&<select value={file.version} onChange={e=>{const version=e.target.value;if(confirm("Switch version and discard unsaved changes?"))run(()=>open(file.filename,version));}}><option value="">Current version</option>{file.versions.map(v=><option key={v} value={v}>{date(Number(v.split("-")[0]))}</option>)}</select>}</div>
 <fieldset disabled={!!file.version}>
 <article><label>Title<input value={m.title||""} onChange={e=>meta({title:e.target.value})}/></label>
 <label>Exams, separated by commas<input key={file.filename+file.version} defaultValue={m.exams?.join(", ")} onChange={e=>meta({exams:split(e.target.value)})}/></label>
 <label>Folder path<input disabled={!!file.updatedAt} defaultValue={pathOf(file,catalog).join(" / ")} onChange={e=>meta({index:split(e.target.value,"/")})}/></label>
 <div className="pa-row"><select value={i} onChange={e=>pick(+e.target.value)}>{items.map((v,n)=><option key={n} value={n}>{n+1}. {v.question.slice(0,48)}</option>)}</select>
 <button onClick={()=>{set({...file,questions:[...items,empty()]});pick(items.length);}}>Add MCQ</button>
 <button disabled={items.length===1} onClick={()=>{if(confirm("Remove question? Save to apply.")){set({...file,questions:items.filter((_,n)=>i!==n)});pick(Math.max(0,i-1));}}}>Delete MCQ</button></div>
 <label>Question<textarea value={item.question} onChange={e=>update({question:e.target.value})}/></label>
 {duplicate>=0&&<p role="alert">Duplicate of question {duplicate+1}</p>}
 {item.options.map((v,n)=><label className="pa-row" key={n}><input type="radio" name="answer" checked={item.answer===n} onChange={()=>update({answer:n})}/><input aria-label={"Option "+(n+1)} value={v} onChange={e=>update({options:item.options.map((x,k)=>k===n?e.target.value:x)})}/></label>)}
 <div className="pa-row"><button disabled={item.options.length>=6} onClick={()=>update({options:[...item.options,""]})}>Add option</button><button disabled={item.options.length<=2} onClick={()=>update({options:item.options.slice(0,-1),answer:Math.min(item.answer,item.options.length-2)})}>Remove last</button>
 <select value={item.level} onChange={e=>update({level:+e.target.value})}>{["Easy","Medium","Hard"].map((v,n)=><option key={v} value={n}>{v}</option>)}</select></div>
 <label>Explanation<textarea value={item.explanation||""} onChange={e=>update({explanation:e.target.value})}/></label>
 <button onClick={()=>run(async()=>{
 if(items.some(v=>v.options.some(o=>!o.trim())))throw Error("Fill all options before saving.");
 if(!m.exams?.length&&file.metadata)throw Error("Enter an exam.");
 if(!confirm("Publish changes to "+file.filename+"?"))return;
 await api("bank",{filename:file.filename,metadata:m,questions:items,updatedAt:file.updatedAt});await open(file.filename);await reload();message("Published.");
 })}>Validate & publish</button></article></fieldset>
 <article><h3>Question preview</h3><p>{item.question}</p>{item.options.map((v,n)=><p key={n}>{n===item.answer?"✓ ":"○ "}{v}</p>)}<p>{item.explanation}</p></article></>;
}

const key=JSON.stringify;
const under=(p,root)=>root.every((v,i)=>p[i]===v);
const unique=paths=>[...new Map(paths.map(p=>[key(p),p])).values()];
export function Folders({files,catalog,run,save,message}){
 const choices=exams(files);
 const c={paths:[],order:[],hidden:[],disabled:[],defaultExam:"JKSSB JA",...catalog};
 const paths=files.map(f=>[f.filename,pathOf(f,c)]);
 const folders=unique([...c.order,...paths.map(([,p])=>p)].flatMap(p=>p.map((_,i)=>p.slice(0,i+1))));
 const commit=patch=>run(()=>save("catalog",{...c,...patch}));
 const change=(p,remove=false)=>{
  const next=remove?[]:split(prompt("Folder path, separated by /",p.join("/"))||"","/");
  if(!remove&&(!next.length||folders.some(f=>key(f)===key(next))||(p.length&&under(next,p))))return message("Choose a new, non-nested destination.");
  if(remove&&(paths.some(([,f])=>under(f,p))||folders.some(f=>f.length>p.length&&under(f,p))))return message("Move files and subfolders first.");
  if(remove&&!confirm("Delete empty folder?"))return;
  const move=f=>p.length&&under(f,p)?[...next,...f.slice(p.length)]:f;
  commit({order:p.length?folders.filter(f=>!remove||!under(f,p)).map(move):[...folders,next],hidden:c.hidden.filter(f=>!remove||!under(f,p)).map(move),paths:paths.map(([k,f])=>[k,move(f)])});
 };
 return <><article><label>Default exam<select value={c.defaultExam} onChange={e=>commit({defaultExam:e.target.value})}>{choices.map(v=><option key={v} disabled={c.disabled.includes(v)}>{v}</option>)}</select></label>
 <div className="pa-row">{choices.map(v=><button key={v} disabled={v===c.defaultExam} onClick={()=>commit({disabled:c.disabled.includes(v)?c.disabled.filter(x=>x!==v):[...c.disabled,v]})}>{v} · {c.disabled.includes(v)?"Off":"On"}</button>)}</div></article>
 <div className="pa-row"><h2>Folders</h2><button onClick={()=>change([])}>New folder</button></div><p>Folders are shared across exams. Drag a folder onto a sibling to reorder.</p>
 {folders.map((p,i)=>{
 const hidden=c.hidden.some(f=>key(f)===key(p));
 const reorder=j=>{
 if(j<0||j>=folders.length||key(folders[j].slice(0,-1))!==key(p.slice(0,-1)))return;
 const order=folders.slice();[order[j],order[i]]=[order[i],order[j]];commit({order});
 };
 const previous=folders.findLastIndex((f,j)=>j<i&&key(f.slice(0,-1))===key(p.slice(0,-1)));
 return <div key={key(p)} className="pa-row pa-file" draggable onDragStart={e=>e.dataTransfer.setData("text/plain",String(i))} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();reorder(parseInt(e.dataTransfer.getData("text/plain"),10));}}>
 <b>{p.join(" / ")}</b><button disabled={previous<0} onClick={()=>reorder(previous)}>↑</button>
 <button onClick={()=>change(p)}>Rename / move</button><button onClick={()=>commit({hidden:hidden?c.hidden.filter(f=>key(f)!==key(p)):[...c.hidden,p]})}>{hidden?"Show":"Hide"}</button><button onClick={()=>change(p,true)}>Delete</button></div>;
 })}
 <h2>File locations</h2>{paths.map(([k,p])=><label key={k}>{k}<select value={key(p)} onChange={e=>commit({paths:paths.map(([name,f])=>[name,name===k?JSON.parse(e.target.value):f])})}><option value="[]">Other Question Banks</option>{folders.map(f=><option value={key(f)} key={key(f)}>{f.join(" / ")}</option>)}</select></label>)}</>;
}
