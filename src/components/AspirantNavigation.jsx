import {BrandLogo} from "./BrandMark";
import React,{useLayoutEffect} from "react";
import "./AspirantNavigation.css";
import {Link,useLocation} from "react-router-dom";
import AspirantIcon from "./AspirantIcon";
import {aspirantToken} from "../services/aspirantStudyApi";
export function AspirantHeader({title,icon="book",dark,onTheme,cloud=false}){
 return <header className="vn-aspirant-header"><Link className="vn-header-button" to="/dashboard" aria-label="Back to Dashboard"><AspirantIcon name="back"/></Link><span className="vn-header-title">{icon==="brand"?<BrandLogo width={109}/>:<><AspirantIcon name={icon}/><strong>{title}</strong></>}</span><div className="vn-header-actions">{cloud&&<span className="vn-header-button" title="Cloud account"><AspirantIcon name="cloud" size={19}/></span>}{onTheme&&<button type="button" className="vn-header-button" onClick={onTheme} aria-label="Toggle theme" aria-pressed={!!dark}><AspirantIcon name={dark?"sun":"moon"} size={20}/></button>}</div></header>;
}
const dashboardPages=new Set(["/dashboard","/history","/wrong-questions","/bookmarks","/mock-test","/analytics","/resume"]);
export function aspirantNavTab(pathname,search=""){
 if(!aspirantToken())return null;
 const path=pathname.replace(/\/+$/,"")||"/";
 if((path==="/"||path==="/server-data")&&["upload","quick"].includes(new URLSearchParams(search).get("mode")))return null;
 if(path==="/"||path==="/server-data")return "/";
 if(dashboardPages.has(path))return "/dashboard";
 if(path==="/revision"||path==="/profile")return path;
 return null;
}
export function AspirantBottomNav(){
 const {pathname,search}=useLocation(),tab=aspirantNavTab(pathname,search);
 if(!tab)return null;
 return <nav className="vn-global-bottom-nav" aria-label="Aspirant navigation">{[["/","home","Home"],["/dashboard","grid","Dashboard"],["/revision","calendar","Revision"],["/profile","user","Profile"]].map(([url,icon,label])=><Link key={url} to={url} aria-current={url===tab?(url===pathname?"page":"location"):undefined}><AspirantIcon name={icon} size={23}/><span>{label}</span></Link>)}</nav>;
}
export function AspirantNavigationFrame({children}){
 const {pathname,search}=useLocation(),tab=aspirantNavTab(pathname,search);
 useLayoutEffect(()=>{if(tab)window.scrollTo(0,0);},[pathname,search,tab]);
 return <div className={"App"+(tab?" vn-bottom-layout":"")}>{children}{tab&&<AspirantBottomNav/>}</div>;
}
