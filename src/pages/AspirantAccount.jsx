import {cloudStorage} from "../utils/cloudStorage.js";
import {brand} from "../brand";
import {BrandLogo} from "../components/BrandMark";
import {LoadingState,ErrorState,EmptyState} from "../components/UiFeedback";
import React,{useState,useEffect} from "react";
import {Link,useNavigate,useLocation} from "react-router-dom";
import "./AspirantAccount.css";
import AspirantIcon from "../components/AspirantIcon";
import {AspirantHeader} from "../components/AspirantNavigation";
import "./AspirantDashboard.css";
import {accountRequest as api,aspirantToken as token,startAspirantSession,clearAspirantSession,loadStudySnapshot} from "../services/aspirantStudyApi";
export default function AspirantAccount(){
 const {pathname,hash}=useLocation(),navigate=useNavigate();
 const profile=pathname==="/profile",reset=pathname==="/reset-password",verify=pathname==="/verify-email",signup=pathname==="/signup",forgot=pathname==="/forgot-password";
 const [devices,setDevices]=useState([]),[edit,setEdit]=useState(false),[study,setStudy]=useState(null);
 const [name,setName]=useState(""),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[remember,setRemember]=useState(true),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[user,setUser]=useState(null),[dark,setDark]=useState(false);
 const [profileLoading,setProfileLoading]=useState(false),[profileError,setProfileError]=useState(""),[profileRefresh,setProfileRefresh]=useState(0);
 useEffect(()=>{
  let active=true;const owner=token();setMessage("");setPassword("");
  if(!profile){setUser(null);setStudy(null);setDevices([]);return;}
  if(!owner){navigate("/login",{replace:true});return;}
  setProfileLoading(true);setProfileError("");setUser(null);setStudy(null);setDevices([]);
  const current=()=>active&&token()===owner;
  const calls=[
   api("me",undefined,owner).then(d=>{if(current()){setUser(d.user);setName(d.user.name);}}),
   api("settings",undefined,owner).then(d=>{if(current())setDark(d.settings.dark);}),
   api("devices",undefined,owner).then(d=>{if(current())setDevices(d.devices);}),
   loadStudySnapshot("summary",owner).then(d=>{if(current())setStudy(d);})
  ];
  Promise.allSettled(calls).then(results=>{if(current()){const failed=results.find(x=>x.status==="rejected");setProfileError(failed?failed.reason?.message||"Could not load profile":"");setProfileLoading(false);}});
  return()=>{active=false;};
 },[pathname,profileRefresh,navigate,profile]);
 async function submit(e){e.preventDefault();if(busy)return;setBusy(true);setMessage("");try{
 const linkToken=new URLSearchParams(hash.slice(1)).get("token");
 if(verify){await api("verify-email",{token:linkToken});setMessage("Email verified. You can now log in.");}
 else if(reset){await api("reset-password",{token:linkToken,password});setMessage("Password updated. Please log in.");}
 else if(forgot){await api("forgot-password",{email});setMessage("If eligible, a reset email will be sent.");}
 else {await startAspirantSession(signup?"register":"login",{name,email,password,remember});navigate("/");}
 }catch(e){setMessage(e.message);}finally{setBusy(false);}}
 async function logout(){setBusy(true);try{await api("logout",{},token());clearAspirantSession();navigate("/login");}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 const history=study?.history||[],scored=history.filter(r=>r.scoreVerified),correct=scored.reduce((n,r)=>n+(r.correct||0),0),attempted=scored.reduce((n,r)=>n+(r.correct||0)+(r.wrong||0),0);
 const day=t=>new Date(t).toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"}),dates=new Set(history.map(r=>day(r.completedAt)));let streak=0,now=Date.now();if(!dates.has(day(now)))now-=86400000;while(dates.has(day(now-streak*86400000)))streak++;
 return <main className={"vn-account "+(profile?"vn-profile ":"vn-auth ")+(dark?"vn-dark":"")}>{profile?<AspirantHeader title="My Profile" icon="user" dark={dark} onTheme={()=>setDark(!dark)}/>:<><header className="vn-auth-top"><Link className="vn-auth-back" to="/" aria-label="Back to Home"><AspirantIcon name="arrowLeft" size={20}/></Link><button type="button" onClick={()=>setDark(!dark)} aria-label="Toggle theme"><AspirantIcon name={dark?"sun":"moon"}/></button></header><section className="vn-brand"><h1><BrandLogo width={210}/></h1><p>{brand.tagline}</p></section></>}<section className="vn-panel">
 {profile?<><h2>My Profile</h2>{profileLoading&&!user&&<LoadingState label="Loading profile…"/>}{profileError&&<ErrorState message={profileError} onRetry={()=>setProfileRefresh(n=>n+1)}/>} {user&&<><div className="vn-profile-identity"><div className="vn-avatar">{user.name.trim().split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()).join("")}</div><div><h3>{user.name}</h3><p>{user.email}</p><span className={"vn-verified "+(user.verified?"yes":"")}>{user.verified?"Verified account":"Email not verified"}</span></div></div><div className="vn-wrong-stats vn-profile-stats">{[[history.length,"Tests","purple","test"],[attempted?Math.round(correct/attempted*100)+"%":"—","Accuracy","green","target"],[streak,"Day Streak","orange","flame"]].map(([v,l,c,i])=><div key={l} className={c}><strong>{study?v:"—"}</strong><AspirantIcon name={i}/><small>{l}</small></div>)}</div>{!user.verified&&<button className="vn-profile-verification" disabled={busy} onClick={async()=>{setBusy(true);try{await api("request-verification",{email:user.email});setMessage("Verification requested.");}catch(e){setMessage(e.message);}finally{setBusy(false);}}}>Request verification</button>}<details><summary><AspirantIcon name="user" size={19}/> Account Settings</summary>{edit?<form onSubmit={async e=>{e.preventDefault();setBusy(true);try{const d=await api("profile",{name},token());setUser(d.user);setEdit(false);}catch(e){setMessage(e.message);}finally{setBusy(false);}}}><label>Name<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><button disabled={busy}>Save</button><button type="button" onClick={()=>setEdit(false)}>Cancel</button></form>:<button onClick={()=>{setName(user.name);setEdit(true);}}>Edit Profile</button>}<Link to="/forgot-password">Change password via email</Link></details>
 <details><summary><AspirantIcon name="shield" size={19}/> Security & Devices</summary>{devices.map((d,i)=><div key={d.id||i}><span>{d.current?"Current device":"Other session"} · {new Date(d.expiresAt).toLocaleDateString()}</span>{!d.current&&d.id&&<button disabled={busy} onClick={async()=>{setBusy(true);try{await api("remove-device",{id:d.id},token());setDevices(old=>old.filter(x=>x.id!==d.id));}catch(e){setMessage(e.message);}finally{setBusy(false);}}}>Remove</button>}</div>)}<button disabled={busy} onClick={async()=>{setBusy(true);try{await api("logout-other-devices",{},token());setDevices(old=>old.filter(d=>d.current));}catch(e){setMessage(e.message);}finally{setBusy(false);}}}>Logout Other Devices</button></details>
 <details><summary><AspirantIcon name="cloud" size={19}/> Cloud Data & Sync <span className="vn-cloud-used" aria-label={"Cloud storage used "+cloudStorage(user.storageBytes)}>{cloudStorage(user.storageBytes)}</span></summary><p>{study?history.length+" completed tests · "+(study.activeExams?.length||0)+" incomplete":"Cloud data not loaded"}</p><button disabled={busy} onClick={async()=>{setBusy(true);try{const owner=token();const [latest,account]=await Promise.all([loadStudySnapshot("summary",owner),api("me",undefined,owner)]);if(token()!==owner)return;setStudy(latest);setUser(account.user);setMessage("Cloud data refreshed.");}catch(e){setMessage(e.message);}finally{setBusy(false);}}}>Refresh Cloud Data</button></details><button className="vn-logout" disabled={busy} onClick={logout}>Logout</button></>}</>:<>
 <h2>{verify?"Verify Email":reset?"Reset Password":forgot?"Forgot Password":signup?"Create Account":"Welcome back!"}</h2>
 <p className="vn-auth-description">{verify?"Confirm your email address to secure your account.":reset?"Choose a new password for your study account.":forgot?"Enter your email to request a password reset link.":signup?"Create your account and save your study progress.":"Sign in to access your study account."}</p>
 {!reset&&!verify&&!forgot&&<nav aria-label="Account access"><Link to="/login" className={!signup?"active":""} aria-current={!signup?"page":undefined}>Login</Link><Link to="/signup" className={signup?"active":""} aria-current={signup?"page":undefined}>Sign Up</Link></nav>}
 <form onSubmit={submit} className="vn-auth-form" aria-busy={busy}>
 {signup&&<label className="vn-auth-field">Full name<span className="vn-auth-input"><AspirantIcon name="user" size={20}/><input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} autoComplete="name" placeholder="Enter your full name"/></span></label>}
 {!reset&&!verify&&<label className="vn-auth-field">Email Address<span className="vn-auth-input"><AspirantIcon name="mail" size={20}/><input required type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" placeholder="Enter your email"/></span></label>}
 {!forgot&&!verify&&<div className="vn-auth-field"><label htmlFor="vn-auth-password">Password</label><span className="vn-auth-input"><AspirantIcon name="lock" size={20}/><input id="vn-auth-password" required type={show?"text":"password"} minLength={signup||reset?12:undefined} maxLength={256} value={password} onChange={e=>setPassword(e.target.value)} autoComplete={signup||reset?"new-password":"current-password"} placeholder="Enter your password"/><button type="button" aria-label={show?"Hide password":"Show password"} aria-pressed={show} onClick={()=>setShow(!show)}><AspirantIcon name={show?"eyeOff":"eye"} size={20}/></button></span></div>}
 {!forgot&&!verify&&!reset&&<div className="vn-options"><label><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> Remember me</label><Link to="/forgot-password">Forgot Password?</Link></div>}
 <button type="submit" className="vn-primary" disabled={busy}>{busy?"Please wait…":verify?"Verify Email":reset?"Reset Password":forgot?"Send Reset Link":signup?"Create Account":"Sign In"}<AspirantIcon name="arrowRight" size={20}/></button></form>
 {(forgot||verify||reset)&&<Link className="vn-auth-return" to="/login">Back to Login</Link>}
 <div className="vn-or"><span>OR CONTINUE AS GUEST</span></div>
 <Link className="vn-quick vn-quick-practice" to="/?mode=quick"><span className="vn-auth-guest-icon"><AspirantIcon name="zap" size={24}/></span><span className="vn-auth-guest-copy">Quick Practice<small>Start without login</small></span><AspirantIcon name="arrowRight" size={20}/></Link>
 <div className="vn-benefits">{[["shield","Secure Account"],["cloud","Cloud Sync"],["phone","All Devices"]].map(([icon,label])=><div key={icon}><AspirantIcon name={icon}/><small>{label}</small></div>)}</div>
 </>}{message&&<p role="status" className={profile?undefined:"vn-auth-message"}>{message}</p>}{!profile&&<footer>© {new Date().getFullYear()} {brand.name}</footer>}</section></main>;
}
