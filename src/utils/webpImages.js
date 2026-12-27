import {safeQuestionImage} from "./questionHtml";
// Small, bounded in-memory variants. Originals remain in IndexedDB and HTML.
const variants=new Map(),budget=4*1024*1024;
let bytes=0,busy=false;
const eligible=src=>typeof src==="string"&&/^data:image\/jpeg;base64,/i.test(src)&&src.length>=32768&&src.length<=2*1024*1024;
function remember(src,variant){
 const cost=2*(src.length+variant.length);
 if(cost>budget)return;
 while(variants.size&&(variants.size>=24||bytes+cost>budget)){
  const k=variants.keys().next().value;bytes-=variants.get(k).cost;variants.delete(k);
 }
 variants.set(src,{variant,cost});bytes+=cost;
}
export async function optimizeVisibleJpeg(img,isCurrent=()=>true){
 const original=img.getAttribute("src");
 if(!eligible(original)||!safeQuestionImage(original)||!isCurrent())return;
 let result=variants.get(original);
 if(result){variants.delete(original);variants.set(original,result);}
 else{
  if(busy)return;busy=true;
  try{
   await img.decode();
   if(!isCurrent()||img.getAttribute("src")!==original||!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>4000000)return;
   const canvas=document.createElement("canvas");canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
   try{
    const ctx=canvas.getContext("2d");if(!ctx)return;
    ctx.drawImage(img,0,0);
    const webp=canvas.toDataURL("image/webp",.95);
    if(!webp.startsWith("data:image/webp;base64,")||webp.length>=original.length*.9)return;
    // Check decoding and dimensions before replacing any visible image.
    const check=new Image();check.src=webp;await check.decode();
    if(check.naturalWidth!==img.naturalWidth||check.naturalHeight!==img.naturalHeight)return;
    remember(original,webp);result={variant:webp};
   }finally{canvas.width=canvas.height=0;}
  }catch{return;}finally{busy=false;}
 }
 if(!result||!isCurrent()||img.getAttribute("src")!==original)return;
 const fallback=()=>{if(img.getAttribute("src")===result.variant)img.setAttribute("src",original);};
 img.addEventListener("error",fallback,{once:true});
 img.setAttribute("src",result.variant);
}
