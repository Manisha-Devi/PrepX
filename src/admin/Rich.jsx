import React,{useRef,useEffect,useState} from 'react'
import {sanitizeQuestionHtml} from '../utils/questionHtml'
import './rich.css'
import {makeTable,rectangle} from "./tableEditing";
import {TableDialog,TableTools} from "./TableTools";
const icon=d=><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" aria-hidden="true"><path d={d}/></svg>
const tools=[
 ['bold','Bold',<b>B</b>],['italic','Italic',<i>I</i>],['underline','Underline',<u>U</u>],
 ['strikeThrough','Strikethrough',<s>S</s>],
 ['hiliteColor','Highlight',icon('M5 17l4-4 3 3-4 4H5zM8 12l9-9 4 4-9 9M3 22h14')],
 ['insertUnorderedList','Bullets',icon('M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1')],
 ['insertOrderedList','Numbering',icon('M10 6h11M10 17h11M3 4l2-1v6M3 14q4-3 3 1l-3 4h4')],
 ['undo','Undo',icon('M9 5l-6 6 6 6M4 11h11q6 0 6 8')],
 ['redo','Redo',icon('M15 5l6 6-6 6M20 11H9q-6 0-6 8')],
 ['removeFormat','Clear formatting',<span>Tₓ</span>]];

export function hasContent(html){
 const template=document.createElement("template");
 template.innerHTML=sanitizeQuestionHtml(html);
 return Boolean(template.content.textContent.trim()||template.content.querySelector("img"));
}

export default function Rich({label,value,change}){
 const ref=useRef(null),last=useRef(null),anchor=useRef(null),history=useRef([]),future=useRef([]);
 const initial=useRef(value);
 const [active,setActive]=useState([]),[dialog,show]=useState(false);
 const [cells,select]=useState([]),[multi,setMulti]=useState(false);
 // The browser owns the caret and editable DOM for this question, including during IME input.
 useEffect(()=>{
  const box=ref.current;
  box.innerHTML=sanitizeQuestionHtml(initial.current);
  history.current=[box.innerHTML];future.current=[];
  const track=()=>{
   const sel=window.getSelection();
   if(sel.rangeCount&&box.contains(sel.anchorNode)&&box.contains(sel.focusNode)){
    last.current=sel.getRangeAt(0).cloneRange();
    setActive(tools.slice(0,7).filter(([c])=>c==="hiliteColor"?document.queryCommandValue("backColor")==="rgb(255, 235, 151)":document.queryCommandState(c)).map(([c])=>c));
   }else setActive([]);
  };
  document.addEventListener("selectionchange",track);
  return ()=>document.removeEventListener("selectionchange",track);
 },[]);
 // A dismissed popup can leave focus on the document. Also handle taps outside
 // the editor so only the cell being edited keeps its toolbar.
 useEffect(()=>{
  if(!cells.length)return;
  const root=ref.current.closest(".rich");
  const outside=e=>{
   if(!root.contains(e.target)){
    anchor.current=null;setMulti(false);select([]);
   }
  };
  document.addEventListener("click",outside,true);
  return ()=>document.removeEventListener("click",outside,true);
 },[cells.length]);
 useEffect(()=>{
  cells.forEach(x=>x.classList.add("rt-selected"));
  return ()=>cells.forEach(x=>x.classList.remove("rt-selected"));
 },[cells]);
 function pick(cell,extend=false){
  if(!extend||!anchor.current){anchor.current=cell;setMulti(false);}
  select(cell?rectangle(cell.closest("table"),anchor.current,cell):[]);
 }
 function sync(gesture){
  const box=ref.current;
  if(cells.some(c=>!box.contains(c)))pick(null);
  const html=box.textContent.trim()||box.querySelector("table,img") ? sanitizeQuestionHtml(box.innerHTML) : "";
  const log=history.current;
  if(log.at(-1)===html)return;
  // Keep a single undo point for all live updates from one slider drag.
  if(gesture && gesture.last===log.at(-1))log.pop();
  if(gesture)gesture.last=html;
  log.push(html);future.current=[];
  while(log.length>1&&(log.length>60||log.length*html.length>3000000))log.shift();
  change(html);
 }
 function restore(){
  const box=ref.current,range=last.current;
  box.focus({preventScroll:true});
  if(range&&box.contains(range.commonAncestorContainer)){
   const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
  }
 }
 function undo(redo){
  const log=history.current,stack=future.current;
  if(redo ? !stack.length : log.length<2)return;
  if(redo)log.push(stack.pop());else stack.push(log.pop());
  pick(null);last.current=null;
  ref.current.innerHTML=log.at(-1);
  change(log.at(-1));
 }
 function format(cmd,arg){
  if(cmd==="undo"||cmd==="redo")return undo(cmd==="redo");
  restore();
  document.execCommand("styleWithCSS",false,cmd==="foreColor"||cmd==="hiliteColor");
  document.execCommand(cmd,false,cmd==="hiliteColor"?(active.includes(cmd)?"transparent":"#ffeb97"):arg);
  document.execCommand("styleWithCSS",false,false);
  sync();
 }
 function focusCell(cell){
  ref.current.focus({preventScroll:true});
  const range=document.createRange();
  range.selectNodeContents(cell);range.collapse(true);
  const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
  last.current=range.cloneRange();pick(cell);
 }
 function insert(rows,cols,head){
  const box=ref.current,range=last.current,table=makeTable(rows,cols,head);
  const tail=document.createElement("p");tail.append(document.createElement("br"));
  if(range&&box.contains(range.commonAncestorContainer)){
   const node=range.startContainer;
   const parent=node.nodeType===3?node.parentElement:node;
   const existing=parent.closest("table");
   if(existing)existing.after(table,tail);
   else{
    range.collapse(false);
    const remainder=document.createRange();
    remainder.selectNodeContents(box);remainder.setStart(range.startContainer,range.startOffset);
    const fragment=remainder.extractContents();
    box.append(table,tail,fragment);
   }
  }else box.append(table,tail);
  show(false);focusCell(table.rows[0].cells[0]);sync();
 }
 function keys(e){
  if((e.ctrlKey||e.metaKey)&&["z","y"].includes(e.key.toLowerCase())){
   e.preventDefault();undo(e.shiftKey||e.key.toLowerCase()==="y");return;
  }
  const node=window.getSelection()?.anchorNode;
  const cell=(node?.nodeType===3?node.parentElement:node)?.closest?.("td,th");
  if(cell&&e.key==="Tab"){
   const all=[...cell.closest("table").querySelectorAll("td,th")];
   const next=all[all.indexOf(cell)+(e.shiftKey?-1:1)];
   if(next){e.preventDefault();focusCell(next);}
  }
 }
 return <div className="rich" onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))pick(null);}}>
  <div className="format" role="group" aria-label={label+" formatting"}>
   {tools.map(([cmd,name,glyph])=><button key={cmd} type="button" title={name} aria-label={name}
    aria-pressed={active.includes(cmd)} onMouseDown={e=>e.preventDefault()} onClick={()=>format(cmd)}>{glyph}</button>)}
   <label className="rt-color" title="Text colour">A<input type="color" aria-label="Text colour" defaultValue="#7046df" onChange={e=>format("foreColor",e.target.value)}/></label>
   <button className="rt-insert" aria-label="Insert table" type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>show(true)}>
    {icon("M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18")} Table
   </button>
  </div>
  <div ref={ref} className="copy" contentEditable suppressContentEditableWarning role="textbox" aria-label={label}
   aria-multiline="true" data-placeholder={"Enter "+label.toLowerCase()} onInput={()=>sync()}
   onClick={e=>pick(e.target.closest("td,th"),multi||e.shiftKey)} onKeyDown={keys}
   onDrop={e=>e.preventDefault()} onPaste={e=>{e.preventDefault();document.execCommand("insertText",false,e.clipboardData.getData("text/plain"));}}/>
  {dialog&&<TableDialog insert={insert} close={()=>show(false)}/>}
  {!!cells.length&&<TableTools cells={cells} multi={multi} toggle={()=>{anchor.current=cells[0];setMulti(!multi);select([cells[0]]);}}
   commit={(cell,gesture)=>{sync(gesture);pick(cell);}}/>}
 </div>;
}
