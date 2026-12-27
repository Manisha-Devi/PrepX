import React,{memo,useEffect,useMemo,useRef} from "react";
import {sanitizeQuestionHtml,safeQuestionImage} from "../utils/questionHtml";
import {optimizeVisibleJpeg} from "../utils/webpImages";
import dataManager from "../utils/dataManager";
// Only mounted markup is sanitized and images decoded as they become visible.
export default memo(function SafeQuestionSpan({text}){
 const html=useMemo(()=>sanitizeQuestionHtml(text),[text]),ref=useRef(null);
 useEffect(()=>{
  const root=ref.current;if(!root)return;
  let active=true;const timers=new Set();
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
  return()=>{active=false;observer?.disconnect();for(const t of timers)clearTimeout(t);};
 },[html]);
 return <span ref={ref} dangerouslySetInnerHTML={{__html:html}}/>;
});
