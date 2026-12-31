import React,{useState,useRef,useEffect} from "react";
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
export function TableTools({cells,multi,toggle,commit,close}){
 const [error,warn]=useState("");
 const cell=cells[0],table=cell.closest("table");
 if(!table)return null;
 const map=layout(table);
 function run(fn){
  try{warn("");commit(fn());}catch(e){warn(e.message);}
 }
 function style(key,value,all=false){
  for(const x of all?map.pos.keys():cells)x.style[key]=value;
  commit(cell);
 }
 function button(name,fn,disabled=false){
  return <button type="button" disabled={disabled} onClick={()=>run(fn)}>{name}</button>;
 }
 const dimension=(label,min,max,current,apply)=><label>{label}
  <input key={label+current} type="number" min={min} max={max} defaultValue={current}
   onKeyDown={e=>{if(e.key==="Enter")e.target.blur();}}
   onBlur={e=>{const v=e.target.valueAsNumber;if(v!==current&&v>=min&&v<=max)run(()=>apply(Math.round(v)));}}/>
 </label>;
 return <div className="rt-tools" role="group" aria-label="Table tools">
  <div><strong>Table tools</strong><button type="button" onClick={close}>Done</button></div>
  {!map?<small>Table layout exceeds the editable grid. Text is still editable.</small>:<>
   <div>{["Above","Below","Delete row"].map((name,i)=><React.Fragment key={name}>{button(name==="Delete row"?name:"Row "+name.toLowerCase(),()=>restructure(table,cell,"row",[-1,1,0][i]))}</React.Fragment>)}</div>
   <div>{["Column left","Column right","Delete column"].map((name,i)=><React.Fragment key={name}>{button(name,()=>restructure(table,cell,"col",[-1,1,0][i]))}</React.Fragment>)}</div>
   <div><button type="button" aria-pressed={multi} onClick={toggle}>Select cells</button>
    {button("Merge",()=>merge(table,cells),cells.length<2)}
    {button("Split",()=>split(table,cell),cell.colSpan===1&&cell.rowSpan===1)}
    {button("Header row",()=>toggleHeader(table,cell))}
   </div>
   {multi&&<small>Tap the opposite corner of the cells to merge.</small>}
   <div>{["Left","Center","Right"].map(v=><button type="button" key={v} onClick={()=>style("textAlign",v.toLowerCase())}>{v}</button>)}</div>
   <div>
    <label>Cell colour<input type="color" defaultValue="#e9e4ff" onChange={e=>style("backgroundColor",e.target.value)}/></label>
    <label>Border<input type="color" defaultValue="#a7b2c8" onChange={e=>style("borderColor",e.target.value,true)}/></label>
    <select aria-label="Border thickness" defaultValue="1" onChange={e=>style("borderWidth",e.target.value+"px",true)}>
     {[0,1,2,3,4].map(n=><option key={n} value={n}>{n?n+" px":"None"}</option>)}
    </select>
   </div>
   <div>{dimension("Width",50,500,cell.offsetWidth,n=>{resizeColumn(table,cell,n);return cell;})}
    {dimension("Height",25,300,cell.parentElement.offsetHeight,n=>{cell.parentElement.style.height=n+"px";return cell;})}</div>
  </>}
  {error&&<small role="alert">{error}</small>}
  <button type="button" className="danger" onClick={()=>{if(window.confirm("Delete this table?")){table.remove();commit(null);}}}>Delete table</button>
 </div>;
}
