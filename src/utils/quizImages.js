import {safeQuestionImage,escapeHtmlAttribute} from "./questionHtml";
const suffix=/\.(?:png|jpe?g|webp|gif|svg|bmp)$/i;
// Map per-bank aliases, never confuse different banks with same image name.
export function indexQuizImages(map={}){
 const banks=new Map(),global=new Map(),ambiguous=new Set();
 for(const [file,images] of Object.entries(map||{})){
  if(!Array.isArray(images))continue;
  const index=new Map();banks.set(file.replace(/\.json$/i,""),index);
  for(const item of images){
   if(typeof item?.name!=="string"||typeof item.data!=="string")continue;
   const name=item.name.toLowerCase(),stem=name.replace(suffix,"");
   for(const key of [name,stem]){
    if(!index.has(key)||key===name)index.set(key,item.data);
    if(global.has(key)&&global.get(key)!==item.data)ambiguous.add(key);
    else global.set(key,item.data);
   }
  }
 }
 return {banks,global,ambiguous};
}
export function injectQuizImages(html,index,section){
 if(typeof html!=="string"||!html.includes("<"))return html;
 return html.replace(/<img\b[^>]*>/gi,tag=>{
  const id=/(?:\s)id\s*=\s*(['"])(.*?)\1/i.exec(tag)?.[2];
  if(!id)return tag;
  const name=id.trim().toLowerCase(),stem=name.replace(suffix,""),local=index.banks.get(String(section||"").replace(/\.json$/i,""));
  const data=local?(local.get(name)||local.get(stem)):(!index.ambiguous.has(name)?index.global.get(name):undefined)||(!index.ambiguous.has(stem)?index.global.get(stem):undefined);
  const safe=safeQuestionImage(data);
  if(!safe)return tag; // Keep original inline source or ID for local recovery.
  return tag.replace(/\s+src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,"").replace(/\/?>$/,ending=>' src="'+escapeHtmlAttribute(safe)+'"'+ending);
 });
}
