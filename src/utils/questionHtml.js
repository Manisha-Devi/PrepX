// Rebuild untrusted question markup from inert template nodes. Never copy raw attributes.
const tags=new Set("b strong i em u s strike del ins sub sup br hr p div span small big mark blockquote pre code kbd samp var ul ol li dl dt dd table caption colgroup col thead tbody tfoot tr td th h1 h2 h3 h4 h5 h6 img".split(" "));
const drop=new Set("script style iframe frame frameset object embed applet svg math template form input button select textarea link meta base audio video source track noscript".split(" "));
const ns="http://www.w3.org/1999/xhtml";
export function safeQuestionImage(value){
 if(typeof value!=="string")return "";
 // Images originate in the local question resource store, not arbitrary remote URLs.
 return /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml|bmp);base64,[A-Za-z0-9+/\s]+={0,2}$/i.test(value)?value:"";
}
export const escapeHtmlAttribute=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const color=/^(?:#[0-9a-f]{3,8}|[a-z]{1,24}|rgba?\(\s*[\d.,%\s]+\)|hsla?\(\s*[\d.,%\s]+\))$/i;
const length=/^(?:0|auto|[0-9]{1,4}(?:\.[0-9]{1,3})?(?:px|%|em|rem|pt))$/i;
const safeStyles={
 color, "background-color":color, "font-weight":/^(normal|bold|bolder|lighter|[1-9]00)$/i,
 "font-style":/^(normal|italic|oblique)$/i,"text-decoration":/^(none|underline|line-through|overline)$/i,
 "text-align":/^(left|right|center|justify|start|end)$/i,"vertical-align":/^(top|middle|bottom|baseline|sub|super)$/i,
 "font-size":length,width:length,height:length,"max-width":length,"max-height":length,
 "border-width":length,"border-color":color,"border-style":/^(none|solid|dashed|dotted|double)$/i,
 "border-collapse":/^(collapse|separate)$/i,padding:length,margin:length,
 "white-space":/^(normal|pre|pre-wrap|pre-line|nowrap)$/i
};
function copy(node,parent,doc,state,depth=0){
 if(depth>100||++state.nodes>10000)return;
 if(node.nodeType===3){parent.append(doc.createTextNode(node.data));return;}
 if(node.nodeType!==1||node.namespaceURI!==ns)return;
 const tag=node.localName;
 if(drop.has(tag))return;
 if(!tags.has(tag)){for(const child of node.childNodes)copy(child,parent,doc,state,depth+1);return;}
 const el=doc.createElement(tag);
 for(const name of ["title","lang","dir"]){
  const value=node.getAttribute(name);
  if(value!==null&&(name!=="dir"||/^(ltr|rtl|auto)$/.test(value)))el.setAttribute(name,value.slice(0,500));
 }
 for(const name of ["colspan","rowspan","span","start","width","height"]){
  const value=node.getAttribute(name);
  if(value!==null&&/^\d{1,4}%?$/.test(value))el.setAttribute(name,value);
 }
 // Copy only known CSS properties with bounded, non-URL values.
 for(const [name,pattern] of Object.entries(safeStyles)){
  const value=node.style.getPropertyValue(name).trim();
  if(value&&pattern.test(value))el.style.setProperty(name,value);
 }
 if(tag==="img"){
  const src=safeQuestionImage(node.getAttribute("src"));
  const alt=node.getAttribute("alt")||node.getAttribute("id")||"Image";
  el.setAttribute("alt",alt.slice(0,500));
  el.setAttribute("loading","lazy");el.setAttribute("decoding","async");
  if(src)el.setAttribute("src",src);
  else {
   const id=node.getAttribute("data-missing-image")||node.getAttribute("id");
   if(id&&id.length<=500)el.setAttribute("data-missing-image",id);
 }
  el.style.maxWidth="100%";el.style.height="auto";
 }
 for(const child of node.childNodes)copy(child,el,doc,state,depth+1);
 parent.append(el);
}
export function sanitizeQuestionHtml(value){
 const doc=document.implementation.createHTMLDocument("");
 const source=doc.createElement("template");
 source.innerHTML=String(value??"");
 const output=doc.createElement("div");
 const state={nodes:0};
 for(const child of source.content.childNodes)copy(child,output,doc,state);
 return output.innerHTML;
}
