import React,{memo,useEffect,useMemo,useRef} from "react";
import {sanitizeQuestionHtml,safeQuestionImage} from "../utils/questionHtml";
import {optimizeVisibleJpeg} from "../utils/webpImages";
import "./questionTables.css";
import dataManager from "../utils/dataManager";
// Only mounted markup is sanitized and images decoded as they become visible.
export default memo(function SafeQuestionSpan({text}){
 const html=useMemo(()=>sanitizeQuestionHtml(text),[text]),ref=useRef(null);
 useEffect(()=>{
  const root=ref.current;if(!root)return;
  let active=true;const timers=new Set();
  const tables=root.querySelectorAll("table");
  // Keep horizontal gestures inside wide tables instead of advancing the quiz.
  const contain=e=>{if(e.currentTarget.scrollWidth>e.currentTarget.clientWidth)e.stopPropagation();};
  const wrappers=[];
  for(const table of tables){
   if(table.parentElement.closest("table"))continue;
   const wrap=document.createElement("div");
   wrap.className="px-table-scroll";wrap.tabIndex=0;
   table.before(wrap);wrap.append(table);
   for(const event of ["touchstart","touchmove","touchend","mousedown"])wrap.addEventListener(event,contain);
   wrappers.push(wrap);
  }
  if(tables.length&&html.includes("$")){
   import("katex/contrib/auto-render").then(({default:render})=>{
    if(active)render(root,{delimiters:[{left:"$$",right:"$$",display:true},{left:"$",right:"$",display:false}],
     trust:false,maxExpand:1000,maxSize:20,throwOnError:false});
   }).catch(()=>{}); // Keep readable source if the optional math bundle is offline.
  }
  const visible=async img=>{
   const current=()=>active&&root.contains(img)&&img.isConnected;
   if(!current())return;
   const id=img.getAttribute("data-missing-image");
   if(id&&!img.getAttribute("src")){
    for(const bank of ["Image_Demo","KaTeX Demo","Art and Culture jk"]){
     try{
      const data=safeQuestionImage(await dataManager.getImageFromJSONImagesStore(bank,id)||await dataManager.getImageFromJSONImagesStore(bank,id.replace(/\.(png|jpe?g|webp)$/i,"")));
      if(!current())return;
      if(data){img.src=data;img.removeAttribute("data-missing-image");break;}
     }catch{if(!current())return;}
    }
   }
   if(!current())return;
   // Let original decode/render first; do not block a navigation event.
   const timer=setTimeout(()=>{timers.delete(timer);void optimizeVisibleJpeg(img,current);},50);timers.add(timer);
  };
  const observer=typeof IntersectionObserver==="function"?new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);void visible(entry.target);}
  }):null;
  for(const img of root.querySelectorAll("img"))observer?observer.observe(img):void visible(img);
  return()=>{active=false;for(const wrap of wrappers)wrap.replaceWith(...wrap.childNodes);observer?.disconnect();for(const t of timers)clearTimeout(t);};
 },[html]);
 return <span ref={ref} dangerouslySetInnerHTML={{__html:html}}/>;
});
