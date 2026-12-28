import React,{useEffect,useState} from "react";
import {useLocation} from "react-router-dom";
import {aspirantToken,recoverPending} from "../services/aspirantStudyApi";
export default function SubmissionRecovery(){
 const {pathname}=useLocation();
 const [message,setMessage]=useState("");
 useEffect(()=>{
  let active=true,running=false;
  const recover=async()=>{
   const owner=aspirantToken();
   if(!owner||!navigator.onLine||running||pathname==="/exam")return;
   running=true;
   try{
    const result=await recoverPending(owner);
    if(active&&aspirantToken()===owner)setMessage(result.submissionRecoveryError?"Quiz recovery pending — local data retained. "+result.submissionRecoveryError:result.synchronized?"Pending quiz data synchronized.":"");
   }catch{if(active)setMessage("Pending quiz recovery unavailable.");}
   finally{running=false;}
  };
  recover();window.addEventListener("online",recover);
  const timer=setInterval(recover,30000);
  return()=>{active=false;clearInterval(timer);window.removeEventListener("online",recover);};
 },[pathname]);
 return message&&aspirantToken()&&pathname!=="/exam"?<div role="status" style={{padding:8,textAlign:"center",fontSize:13}}>{message}</div>:null;
}
