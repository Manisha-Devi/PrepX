import React,{useRef} from "react";
export default function ExamNameField({value,onChange,mode,id="config-exam-name"}){
 const input=useRef(null);
 return <div style={{gridColumn:"1 / -1",minWidth:0,padding:12,borderRadius:12,background:"rgba(128,110,190,.08)",marginBottom:8}}>
 <label htmlFor={id} style={{display:"block",position:"static",marginBottom:8,fontWeight:600}}>Exam Name</label>
 <div style={{display:"flex",alignItems:"center",gap:8,minWidth:0}}>
 <div style={{display:"flex",alignItems:"center",flex:"1 1 0",minWidth:0,border:"1px solid #a99bc8",borderRadius:8,padding:4}}>
 <input ref={input} id={id} value={value} maxLength={100} onChange={e=>onChange(e.target.value)} style={{width:"100%",minWidth:0,flex:1,border:0,padding:8,background:"transparent",color:"inherit",fontSize:16}}/>
 <button type="button" aria-label="Edit exam name" onClick={()=>{input.current?.focus();input.current?.select();}} style={{border:0,background:"transparent",color:"inherit",padding:8,cursor:"pointer"}}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m16 3 5 5M4 20l5-1L21 7l-5-5L4 14z"/></svg></button>
 </div><span style={{flexShrink:0,padding:"10px 8px",borderRadius:8,background:"rgba(128,110,190,.16)",fontWeight:600}}>({mode})</span>
 </div></div>;
}
