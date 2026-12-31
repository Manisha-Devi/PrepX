import React,{useState,useRef,useEffect,useLayoutEffect} from "react";
import {layout,limits,merge,split,resizeColumn,restructure,toggleHeader} from "./tableEditing";

export function TableDialog({insert,close}){
 const dialog=useRef(null);
 const [rows,setRows]=useState(3),[cols,setCols]=useState(2);
 useEffect(()=>{const node=dialog.current;node.showModal();return ()=>node.close();},[]);
 return <dialog ref={dialog} className="rt-dialog" aria-label="Insert table" onCancel={close}>
  <form onSubmit={e=>{e.preventDefault();dialog.current.close();insert(Number(rows),Number(cols),e.currentTarget.elements.heading.checked);}}>
   <h2>Insert table</h2>
   <div className="rt-grid">{Array.from({length:48},(_,i)=>{
    const r=Math.floor(i/8)+1,c=i%8+1;
    return <button key={i} type="button" aria-label={r+" rows by "+c+" columns"} className={r<=rows&&c<=cols?"filled":""} onClick={()=>{setRows(r);setCols(c);}}/>;
   })}</div>
   <div className="pa-row">
    <label>Rows<input required type="number" min="1" max={limits.rows} value={rows} onChange={e=>setRows(e.target.value)}/></label>
    <label>Columns<input required type="number" min="1" max={limits.columns} value={cols} onChange={e=>setCols(e.target.value)}/></label>
   </div>
   <label className="rt-check"><input type="checkbox" name="heading" defaultChecked/> Include header row</label>
   <div className="pa-row"><button type="button" onClick={close}>Cancel</button><button className="primary">Insert table</button></div>
  </form>
 </dialog>;
}
const groups=["Rows","Columns","Cells","Style","More"];

// Use the top layer so a menu never expands the card or gets clipped by its editor.
function useMenuPosition(bar,panel,menu,dismiss){
 useLayoutEffect(()=>{
  const node=panel.current,root=bar.current;
  if(!node||!root||!menu)return;
  const trigger=root.querySelector('[aria-expanded="true"]');
  node.showPopover?.();
  function place(){
   if(node.querySelector('input[type=range]:active'))return;
   const rect=trigger.getBoundingClientRect(),bounds=root.getBoundingClientRect();
   const view=window.visualViewport;
   const left=(view?.offsetLeft||0)+8,top=(view?.offsetTop||0)+8;
   const width=(view?.width||innerWidth)-16,bottom=top+(view?.height||innerHeight)-16;
   const above=rect.top-top-10,below=bottom-rect.bottom-10;
   node.style.maxWidth=Math.min(width,bounds.width)+"px";
   const up=below<node.scrollHeight+2&&above>below;
   node.style.maxHeight=Math.max(44,up?above:below)+"px";
   const x=rect.left+(rect.width-node.offsetWidth)/2;
   const y=up?rect.top-node.offsetHeight-10:rect.bottom+10;
   node.style.left=Math.max(left,bounds.left,Math.min(x,bounds.right-node.offsetWidth,left+width-node.offsetWidth))+"px";
   node.style.top=Math.max(top,Math.min(y,bottom-node.offsetHeight))+"px";
  }
  function outside(e){if(!root.contains(e.target))dismiss("");}
  function escape(e){if(e.key==="Escape"){dismiss("");trigger.focus({preventScroll:true});}}
  place();
  // Anchor again after a drag without moving the slider under the pointer.
  node.addEventListener("pointerup",place);
  node.addEventListener("change",place);
  document.addEventListener("pointerdown",outside,true);
  document.addEventListener("keydown",escape);
  window.addEventListener("scroll",place,true);
  window.addEventListener("resize",place);
  window.visualViewport?.addEventListener("resize",place);
  window.visualViewport?.addEventListener("scroll",place);
  return ()=>{
   node.removeEventListener("pointerup",place);
   node.removeEventListener("change",place);
   if(node.isConnected)node.hidePopover?.();
   document.removeEventListener("pointerdown",outside,true);
   document.removeEventListener("keydown",escape);
   window.removeEventListener("scroll",place,true);
   window.removeEventListener("resize",place);
   window.visualViewport?.removeEventListener("resize",place);
   window.visualViewport?.removeEventListener("scroll",place);
  };
 },[menu,dismiss]);
}

export function TableTools({cells,multi,toggle,commit}){
 const [menu,open]=useState(""),[error,warn]=useState("");
 const bar=useRef(null),panel=useRef(null),drag=useRef(null);
 useMenuPosition(bar,panel,menu,open);
 const cell=cells[0],table=cell.closest("table");
 if(!table)return null;
 const map=layout(table);
 function run(fn,keep=false){
  try{
   warn("");
   const next=fn();
   if(next!==undefined)commit(next);
   if(!keep)open("");
  }catch(e){warn(e.message);}
 }
 function style(key,value,all=false){
  for(const x of all?map.pos.keys():cells)x.style[key]=value;
  commit(cell);
 }
 function action(icon,name,fn,disabled=false,danger=false){
  return <button type="button" className={danger?"danger":""} disabled={disabled} onClick={()=>run(fn)}>
   <span aria-hidden="true">{icon}</span>{name}
  </button>;
 }
 function dimension(label,min,max,current,apply){
  const value=Math.max(min,Math.min(max,current));
  return <label className="rt-dimension">
   <span>{label}</span><span aria-hidden="true">{value} px</span>
   <input type="range" min={min} max={max} value={value} aria-label={label} aria-valuetext={value+" pixels"}
    style={{"--progress":(value-min)*100/(max-min)+"%"}}
    onPointerDown={()=>{drag.current={};}}
    onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}
    onChange={e=>{
     try{
      warn("");
      apply(e.currentTarget.valueAsNumber);
      commit(cell,drag.current);
     }catch(err){warn(err.message);}
    }}/>
  </label>;
 }
 return <div className="rt-tools" ref={bar} role="group" aria-label="Table tools">
  {groups.map(name=><button type="button" key={name} aria-label={name} aria-expanded={name===menu}
    onClick={()=>{warn("");open(menu===name?"":name);}}>
   {name==="More"?"⋮":name}
  </button>)}
  {menu&&<div key={menu} ref={panel} popover="manual" className={"rt-popup"+(menu==="Style"?" rt-style":menu==="More"?" rt-more":"")} role="group" aria-label={menu+" tools"}>
   {!map&&menu!=="More"?<small>Table exceeds the editable grid. Text is still editable.</small>:<>
    {menu==="Rows"&&<>
     {action("↑","Insert row above",()=>restructure(table,cell,"row",-1))}
     {action("↓","Insert row below",()=>restructure(table,cell,"row",1))}
     {action("−","Delete row",()=>restructure(table,cell,"row",0),false,true)}
    </>}
    {menu==="Columns"&&<>
     {action("←","Insert column left",()=>restructure(table,cell,"col",-1))}
     {action("→","Insert column right",()=>restructure(table,cell,"col",1))}
     {action("−","Delete column",()=>restructure(table,cell,"col",0),false,true)}
    </>}
    {menu==="Cells"&&<>
     {action("▦",multi?"Stop selecting":"Select cells",toggle)}
     {action("⊞","Merge cells",()=>merge(table,cells),cells.length<2)}
     {action("⊟","Split cell",()=>split(table,cell),cell.colSpan===1&&cell.rowSpan===1)}
     {action("⌫","Clear cell text",()=>{for(const x of cells)x.replaceChildren(document.createElement("br"));return cell;},false,true)}
    </>}
    {menu==="Style"&&<>
     <strong>Cell styling</strong>
     <div>{["Left","Center","Right"].map(v=><button type="button" key={v} onClick={()=>style("textAlign",v.toLowerCase())}>{v}</button>)}</div>
     <label>Cell colour<input type="color" defaultValue="#e9e4ff" onChange={e=>style("backgroundColor",e.target.value)}/></label>
     <label>Border colour<input type="color" defaultValue="#a7b2c8" onChange={e=>style("borderColor",e.target.value,true)}/></label>
     <label>Border size<select defaultValue={parseInt(cell.style.borderWidth||"1",10)} onChange={e=>style("borderWidth",e.target.value+"px",true)}>
      {[0,1,2,3,4].map(n=><option key={n} value={n}>{n?n+" px":"None"}</option>)}
     </select></label>
     <button type="button" onClick={()=>open("")}>Done</button>
    </>}
    {menu==="More"&&<>
     {map&&<>
      {dimension("Row height",25,300,parseInt(cell.parentElement.style.height,10)||cell.parentElement.offsetHeight,n=>{cell.parentElement.style.height=n+"px";})}
      {dimension("Column width",50,500,parseInt(table.querySelector(":scope > colgroup")?.children[map.pos.get(cell)[1]]?.style.width,10)||cell.offsetWidth/cell.colSpan,n=>resizeColumn(table,cell,n))}
     </>}
     {action("▤","Toggle header row",()=>toggleHeader(table,cell),!map)}
     {action("×","Delete table",()=>{if(window.confirm("Delete this table?")){table.remove();return null;}},false,true)}
    </>}
   </>}
   {error&&<small role="alert">{error}</small>}
  </div>}
 </div>;
}
