// Public metadata only; concurrent GETs share work. Browser revalidates HTTP cache.
const requests=new Map();
export async function loadQuestionBank(base){
 const url=base.replace(/\/+$/,"")+"/api/question-bank";
 let promise=requests.get(url);
 if(!promise){
  promise=(async()=>{
   const response=await fetch(url,{cache:"no-cache",credentials:"omit",signal:AbortSignal.timeout(20000)});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||"Could not load question bank");
   if(!Array.isArray(data.files))throw new Error("Invalid question bank response");
   if(data.preferences&&data.files.length){
    const {order,defaultExam,disabled}=data.preferences;
    Object.assign(data.files[0],{folderOrder:order,defaultExam,disabledExams:disabled});
   }
   return data;
  })();
  requests.set(url,promise);
  promise.finally(()=>{if(requests.get(url)===promise)requests.delete(url);}).catch(()=>{});
 }
 return structuredClone(await promise);
}
