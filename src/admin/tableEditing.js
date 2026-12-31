// DOM operations are limited to the table inside the active contenteditable.
export const limits={rows:30,columns:12};
function blank(header){
 const cell=document.createElement(header?"th":"td");
 cell.append(document.createElement("br"));
 return cell;
}
export function makeTable(rows,cols,head){
 const table=document.createElement("table");
 for(let r=0;r<rows;r++){
  const row=table.insertRow();
  for(let c=0;c<cols;c++)row.append(blank(head&&r===0));
 }
 return table;
}

// Bound the expanded grid even for imported markup with large row/column spans.
export function layout(table){
 const grid=[],pos=new Map();
 if(table.rows.length>limits.rows)return null;
 for(const row of table.rows){
  const r=row.rowIndex;
  grid[r]??=[];
  let c=0;
  for(const cell of row.cells){
   while(grid[r][c])c++;
   if(!cell.rowSpan||r+cell.rowSpan>table.rows.length||c+cell.colSpan>limits.columns)return null;
   pos.set(cell,[r,c]);
   for(let i=r;i<r+cell.rowSpan;i++){
    grid[i]??=[];
    for(let j=c;j<c+cell.colSpan;j++){
     if(grid[i][j])return null;
     grid[i][j]=cell;
    }
   }
  }
 }
 const width=grid[0]?.length;
 if(!width||grid.some(row=>row.length!==width||row.includes(undefined)))return null;
 return {grid,pos,width};
}

export function rectangle(table,start,end){
 const map=layout(table);
 if(!map?.pos.has(start)||!map.pos.has(end))return [end];
 const [a,b]=map.pos.get(start),[r,c]=map.pos.get(end);
 const rows=map.grid.slice(Math.min(a,r),Math.max(a,r)+1);
 return [...new Set(rows.flatMap(row=>row.slice(Math.min(b,c),Math.max(b,c)+1)))];
}

export function merge(table,cells){
 const {grid,pos}=layout(table);
 const points=cells.map(cell=>pos.get(cell));
 const top=Math.min(...points.map(([r])=>r)),left=Math.min(...points.map(([,c])=>c));
 const bottom=Math.max(...points.map(([r],i)=>r+cells[i].rowSpan));
 const right=Math.max(...points.map(([,c],i)=>c+cells[i].colSpan));
 for(let i=top;i<bottom;i++)for(let j=left;j<right;j++){
  if(!cells.includes(grid[i][j]))throw Error("Select a complete rectangle.");
 }
 const base=grid[top][left];
 if(cells.some(c=>c.parentElement.parentElement!==base.parentElement.parentElement))throw Error("Select cells within one table section.");
 for(const cell of cells){
  if(cell===base)continue;
  if(cell.textContent.trim()||cell.querySelector("img")){
   if(!base.textContent.trim()&&!base.querySelector("img"))base.replaceChildren();
   else base.append(document.createElement("br"));
   base.append(...cell.childNodes);
  }
  cell.remove();
 }
 base.rowSpan=bottom-top;base.colSpan=right-left;
 return base;
}

export function split(table,cell){
 const {pos}=layout(table),[r,c]=pos.get(cell),w=cell.colSpan,h=cell.rowSpan;
 cell.colSpan=cell.rowSpan=1;
 for(let i=r;i<r+h;i++){
  const row=table.rows[i],next=[...row.cells].find(x=>pos.get(x)[1]>=c+w);
  for(let j=c;j<c+w;j++)if(i!==r||j!==c)row.insertBefore(blank(cell.tagName==="TH"),next||null);
 }
 return cell;
}

export function restructure(table,cell,axis,side){
 const map=layout(table);
 if(!map||map.pos.size!==map.width*table.rows.length)throw Error("Split merged cells before changing rows or columns.");
 const r=cell.parentElement.rowIndex,c=cell.cellIndex;
 if(axis==="row"){
  if(!side){
   if(table.rows.length===1)throw Error("Use Delete table to remove the last row.");
   table.deleteRow(r);
   return table.rows[Math.min(r,table.rows.length-1)].cells[c];
  }
  if(table.rows.length>=limits.rows)throw Error("Maximum 30 rows.");
  const row=table.insertRow(r+Number(side>0));
  for(let j=0;j<map.width;j++)row.append(blank(false));
  return row.cells[c];
 }
 if(!side&&map.width===1)throw Error("Use Delete table to remove the last column.");
 if(side&&map.width>=limits.columns)throw Error("Maximum 12 columns.");
 const index=c+Number(side>0);
 for(const row of table.rows){
  if(!side)row.deleteCell(c);
  else row.insertBefore(blank(row.cells[0].tagName==="TH"),row.cells[index]||null);
 }
 const group=table.querySelector(":scope > colgroup");
 if(group){
  if(!side)group.children[c]?.remove();
  else group.insertBefore(document.createElement("col"),group.children[index]||null);
  table.style.width="";
 }
 return table.rows[r].cells[Math.min(index,table.rows[r].cells.length-1)];
}

export function toggleHeader(table,cell){
 const row=table.rows[0],tag=row.cells[0].tagName==="TH"?"td":"th";
 for(const old of [...row.cells]){
  const next=document.createElement(tag);
  next.rowSpan=old.rowSpan;next.colSpan=old.colSpan;next.style.cssText=old.style.cssText;
  next.append(...old.childNodes);old.replaceWith(next);
  if(old===cell)cell=next;
 }
 return cell;
}

export function resizeColumn(table,cell,width){
 const map=layout(table);
 let group=table.querySelector(":scope > colgroup");
 if(!group){
  group=document.createElement("colgroup");
  const size=Math.max(60,Math.round(table.offsetWidth/map.width));
  for(let i=0;i<map.width;i++){
   const col=document.createElement("col");col.style.width=size+"px";group.append(col);
  }
  table.prepend(group);
 }
 if(group.children.length!==map.width)throw Error("This column layout cannot be resized.");
 group.children[map.pos.get(cell)[1]].style.width=width+"px";
 table.style.width=[...group.children].reduce((sum,x)=>sum+(parseInt(x.style.width,10)||100),0)+"px";
}
