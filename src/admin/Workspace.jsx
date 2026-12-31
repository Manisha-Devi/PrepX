import React,{useState} from "react";
import Icon from "../components/AspirantIcon";
import {BrandLogo} from "../components/BrandMark";

const glyphs={
 refresh:"M20 5v6h-6M4 19v-6h6M5 9a8 8 0 0 1 14-2l1 4M4 13l1 4a8 8 0 0 0 14-2",
 exit:"M10 4H4v16h6M9 12h12m-5-5 5 5-5 5",
 search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
 plus:"M5 12h14M12 5v14",
 users:"M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20a7 7 0 0 1 14 0M17 5a4 4 0 0 1 0 7m1 2q4 1 4 6",
 upload:"M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4",
 next:"m9 6 6 6-6 6",
 edit:"m4 16 12-12 4 4-12 12-5 1zM14 6l4 4",
 trash:"M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"
};
export function I({name,size=19}){
 return glyphs[name]?<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={glyphs[name]}/></svg>:<Icon name={name} size={size}/>;
}
function Academy(){
 return <svg aria-hidden="true" className="px-art" viewBox="0 0 480 390">
 <defs>
 {["#e0ddff #8781ff","#8178ff #4130bd","#6355f1 #251761","#ffe8a7 #ffac46","#ffffff #cdc7fb","#5ce5e0 #19a0c7"].map((pair,i)=><linearGradient key={i} id={"pxG"+i} x2="1" y2=".7">{pair.split(" ").map((c,n)=><stop key={c} offset={n} stopColor={c}/>)}</linearGradient>)}
 <pattern id="pxLines" width="1" height="4" patternUnits="userSpaceOnUse"><path d="M0 1h1" stroke="#57498d" opacity=".18"/></pattern>
 <filter id="pxGlow" x="-60%" y="-100%" width="220%" height="300%"><feGaussianBlur stdDeviation="14"/></filter>
 <path id="pxStar" d="M0-14Q1-1 12 0 1 1 0 14-1 1-12 0-1-1 0-14"/>
 </defs>
 <ellipse cx="241" cy="330" rx="122" ry="19" fill="#160949" opacity=".62" filter="url(#pxGlow)"/>
 <g fill="none" stroke="#e7e6ff" opacity=".27"><circle cx="238" cy="187" r="160" strokeDasharray="3 6"/><ellipse cx="240" cy="190" rx="222" ry="76" transform="rotate(-24 240 190)"/><circle cx="238" cy="187" r="134"/></g>
 {[[70,103,1],[398,217,.7],[345,44,.6],[117,300,.6],[151,55,.4],[416,106,1.1]].map(([x,y,s],i)=><use key={i} href="#pxStar" fill={i%2?"#ffcf75":"#fff"} transform={"translate("+x+" "+y+") scale("+s+")"}/>)}
 <g transform="translate(238 269) rotate(-4)">
 {[[0,0,1],[12,-43,5],[-5,-85,0]].map(([x,y,n])=><g key={n} transform={"translate("+x+" "+y+")"}>
 <path d="M-135-4 0-57 134-4V30L0 87-135 32Z" fill="#312276"/>
 <path d="M-133-3 0 50V84L-133 31Q-146 14-133-3" fill={"url(#pxG"+n+")"}/>
 <path d="M0 54 128 0Q122 15 128 28L0 81Z" fill="url(#pxG4)"/>
 <path d="M0 54 128 0Q122 15 128 28L0 81Z" fill="url(#pxLines)"/>
 <path d="M-135-4 0-60 136-4 0 53Z" fill={"url(#pxG"+n+")"} stroke="#fff" strokeOpacity=".47"/>
 <path d="m-115 8 0 25m7-22v25m82 9v24m7-21v24" stroke="#fff" opacity=".55" strokeWidth="3"/>
 {n===0&&<path d="M43 43 68 33v53L56 79 43 96Z" fill="url(#pxG3)"/>}
 </g>)}</g>
 <g transform="rotate(6 236 120)">
 <path d="M150 116v49q86 64 176 0v-49" fill="url(#pxG2)"/>
 <path d="M151 158q88 57 174 0" stroke="#baaaff" strokeWidth="3" fill="none"/>
 <path d="M84 93 235 27 389 93v9l-154 69L84 102Z" fill="#261461"/>
 <path d="M84 93 235 24 389 93 235 159Z" fill="url(#pxG2)" stroke="#aea5ff" strokeWidth="2"/>
 <path d="m110 93 125-56 127 56-127 54Z" fill="none" stroke="#aa9aff" strokeOpacity=".54"/>
 <path d="M235 91 351 115V173" fill="none" stroke="#ffc463" strokeWidth="5" strokeLinejoin="round"/>
 <ellipse cx="235" cy="90" rx="12" ry="7" fill="url(#pxG3)"/>
 <path d="M349 172q-8 7-10 39 9 7 24 0-2-32-10-39" fill="url(#pxG3)"/><circle cx="351" cy="172" r="8" fill="#ffe09a"/>
 </g></svg>;
}
export function Login({busy,notice,submit}){
 const [visible,set]=useState(false);
 return <div className="px-portal"><section className="px-entry">
 <div className="px-cover"><div className="px-stamp"><I name="cap" size={24}/> PrepX</div><Academy/>
 <div className="px-copy"><h2>Admin workspace</h2><p>Manage aspirants, organise question banks and track exam activity.</p></div></div>
 <form onSubmit={submit}><BrandLogo width={126}/><h1>Admin sign in</h1><p>Enter your administrator credentials to continue.</p>
 <label htmlFor="ownerEmail">Email address</label><div className="px-input"><I name="mail"/><input id="ownerEmail" type="email" name="email" autoComplete="username" placeholder="Enter your email" required/></div>
 <label htmlFor="ownerPass">Password</label><div className="px-input"><I name="lock"/><input id="ownerPass" type={visible?"text":"password"} name="password" autoComplete="current-password" placeholder="Enter your password" required/><button type="button" aria-label={visible?"Hide password":"Show password"} onClick={()=>set(!visible)}><I name={visible?"eyeOff":"eye"}/></button></div>
 {notice&&<div className="px-note" role="alert">{notice}</div>}
 <button className="primary" disabled={busy}>{busy?"Signing in…":"Sign in"}<I name="arrowRight"/></button>
 <small><I name="shield" size={16}/> Restricted to the account owner</small></form></section></div>;
}
export function Frame({editor,sections,page,go,night,theme,busy,refresh,logout,notice,children}){
 const icons=["grid","users","book","folder"];
 return <div className="px-frame"><aside><div className="px-brand"><BrandLogo width={112}/><span>Admin</span></div>
 <small>Workspace</small><nav>{sections.map((s,i)=><button key={s} disabled={busy} aria-label={s} aria-current={page===i?"page":undefined} onClick={()=>go(i)}><I name={icons[i]} size={20}/><span>{s}</span><b>{["Overview","Aspirants","Questions","Folders"][i]}</b></button>)}</nav>
 <div className="px-owner"><i><I name="shield"/></i><div>Administrator<small>Account owner</small></div></div></aside>
 <main><header><div className="px-mobile"><BrandLogo width={88}/></div><span className="px-breadcrumb">Workspace <I name="next" size={15}/> <b>{sections[page]}</b></span>
 <button title="Refresh data" aria-label="Refresh data" disabled={busy} onClick={refresh}><I name="refresh"/></button>
 <button title="Switch theme" aria-label="Switch theme" onClick={()=>theme(!night)}><I name={night?"sun":"moon"}/></button>
 <button disabled={busy} onClick={logout}><I name="exit"/>Sign out</button></header>
 <section className="px-work">{editor&&<div className="px-folder-path" aria-label="Folder path"><I name="folder" size={16}/><span>{editor.folder}</span></div>}
 <h1>{editor?.title||sections[page]}</h1>{!editor&&<p>{["Monitor learner activity and platform usage.","Review progress and manage account access.","Create, edit and publish exam questions.","Organise subjects, chapters and exam visibility."][page]}</p>}
 {(busy||notice)&&<div className="px-note" role="status">{busy?"Working…":notice}</div>}
 <fieldset disabled={busy}>{children}</fieldset></section></main></div>;
}
const fmt=n=>n.toLocaleString("en-IN");
const modes=["Practice","Exam","Mock"];
const palette=["#6950ec","#16b3aa","#f6a740"];
export function Dashboard({users,files,storage,go}){
 const [days,period]=useState(7);
 const now=Date.now(),since=now-days*86400000;
 const attempts=users.flatMap(u=>u.attempts).filter(a=>a.completedAt>=since&&a.completedAt<=now);
 const bins=days===1?6:days===7?7:10;
 const step=(now-since)/bins;
 const series=Array.from({length:bins},(_,i)=>({t:since+step*i,count:0}));
 attempts.forEach(a=>series[Math.min(bins-1,Math.floor((a.completedAt-since)/step))].count++);
 const max=Math.max(4,...series.map(s=>s.count));
 const counts=modes.map(m=>attempts.filter(a=>a.mode===m).length);
 const angles=counts.map(c=>c*360/(attempts.length||1));
 const used=storage.total-storage.free;
 return <><div className="px-line px-period"><h2>Overview</h2><div className="px-tabs">{[1,7,30].map(d=><button key={d} aria-pressed={days===d} onClick={()=>period(d)}>{d===1?"24 hours":d+" days"}</button>)}</div></div>
 <div className="px-metrics">{[
 ["Total aspirants",users.length,"users"],["Active aspirants",users.filter(u=>u.logins?.some(t=>t>=since)||u.attempts.some(a=>a.completedAt>=since)).length,"zap"],
 ["New registrations",users.filter(u=>u.createdAt>=since).length,"user"],["Total questions",files.reduce((n,f)=>n+f.questionCount,0),"book"]
 ].map(([k,v,icon])=><article key={k}><i><I name={icon} size={21}/></i><div>{k}<strong>{fmt(v)}</strong></div></article>)}</div>
 <div className="px-charts"><article><h2>Completed attempts</h2><small>{["4-hour","24-hour","3-day"][[1,7,30].indexOf(days)]} intervals · {fmt(attempts.length)} total</small>
 <div className="px-bars">{series.map(({t,count})=><div key={t} title={new Date(t).toLocaleString("en-IN")+" · "+count+" attempts"}><b>{count}</b><span style={{height:count/max*78+"%"}}/><small>{new Date(t).toLocaleString("en-GB",days===1?{hour:"2-digit",minute:"2-digit"}:{day:"numeric",month:"short"})}</small></div>)}</div></article>
 <article><h2>By mode</h2><div className="px-ring" style={{background:attempts.length?"conic-gradient("+palette[0]+" "+angles[0]+"deg,"+palette[1]+" 0 "+(angles[0]+angles[1])+"deg,"+palette[2]+" 0)":"var(--line)"}}><b>{fmt(attempts.length)}<small>Attempts</small></b></div>
 {modes.map((m,i)=><div className="px-legend" key={m}><em style={{background:palette[i]}}/>{m}<b>{fmt(counts[i])}</b></div>)}</article></div>
 <div className="px-charts"><article><div className="px-line"><h2>Recent registrations</h2><button onClick={()=>go(1)}>View all <I name="arrowRight" size={16}/></button></div>
 {[...users].sort((a,b)=>b.createdAt-a.createdAt).slice(0,4).map(u=><div className="px-person" key={u.id}><i>{u.name?.[0]}</i><b>{u.name}</b><small>{new Date(u.createdAt).toLocaleDateString("en-IN")}</small></div>)}
 {!users.length&&<p>No registrations yet.</p>}</article>
 <article><h2>System status</h2><div className="px-line"><span>Backend API</span><span className="px-badge">Online</span></div><h3>Volume storage</h3><progress value={used} max={storage.total}/><small>{(used/1073741824).toFixed(2)} of {(storage.total/1073741824).toFixed(2)} GB used</small></article></div>
 <small>Active aspirants signed in or completed a test during the selected period. Totals include all dates.</small></>;
}

export function Decision({title,detail,label,initial="",accept,danger,finish}){
 const dialog=React.useRef(null);
 React.useEffect(()=>{const node=dialog.current;node.showModal();return ()=>node.close();},[]);
 return <dialog ref={dialog} aria-labelledby="px-decision" onCancel={()=>finish(null)}>
 <form onSubmit={e=>{e.preventDefault();finish(label?new FormData(e.currentTarget).get("value").trim():true);}}>
 <i><I name={danger?"trash":label?"edit":"shield"}/></i><h2 id="px-decision">{title}</h2>
 {detail&&<p>{detail}</p>}
 {label&&<label>{label}<input name="value" defaultValue={initial} required maxLength={500} autoFocus/></label>}
 <div className="px-line"><button type="button" onClick={()=>finish(null)}>Cancel</button><button className={danger?"primary remove":"primary"}>{accept||"Continue"}</button></div>
 </form></dialog>;
}
