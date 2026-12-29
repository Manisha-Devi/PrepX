// Pick the requested set without replacement, then independently decide its order.
// Difficulty selection may still sample a subset; shuffle OFF means source order.
export function shuffledCopy(items, random=Math.random) {
 const result=[...items];
 for(let i=result.length-1;i>0;i--){
  const j=Math.floor(random()*(i+1));
  [result[i],result[j]]=[result[j],result[i]];
 }
 return result;
}
export function selectLocalSection(questions,selection,random=Math.random){
 let picked;
 if(selection.mode==="range"){
  picked=questions.slice(selection.startIndex-1,selection.endIndex);
 }else{
  const chosen=new Set();
  for(const level of [0,1,2]){
   const candidates=questions.map((q,index)=>({q,index})).filter(item=>item.q.level===level);
   for(const item of shuffledCopy(candidates,random).slice(0,selection.counts?.[level]||0))chosen.add(item.index);
  }
  picked=questions.filter((_,index)=>chosen.has(index));
 }
 return selection.shuffleQuestions?shuffleSection(picked,random):picked;
}

function shuffleSection(items,random){
 const ordered=shuffledCopy(items,random);
 // Always visibly reorder any section with multiple selected questions.
 if(ordered.length>1&&ordered.every((q,i)=>q===items[i]))ordered.push(ordered.shift());
 return ordered;
}

// The response contains per-question section names on both old and new backends.
// Reorder only the selected rows in slots belonging to the same section, without
// changing section boundaries, question identity, or answer/option arrays.
// Used for fresh server-backed Guest, Aspirant and Mock setups, not resumes/retakes.
export function shuffleQuestionsWithinSections(questions,enabled,random=Math.random){
 if(!Array.isArray(questions))throw new Error("Invalid selected questions.");
 if(!enabled)return questions;
 const result=[...questions],groups=new Map();
 questions.forEach((q,index)=>{
  if(typeof q?.section!=="string"||!q.section.trim())throw new Error("Question section information is missing. Refresh the question bank.");
  if(!groups.has(q.section))groups.set(q.section,[]);
  groups.get(q.section).push({question:q,index});
 });
 for(const slots of groups.values()){
  const ordered=shuffleSection(slots.map(slot=>slot.question),random);
  slots.forEach((slot,i)=>{result[slot.index]=ordered[i];});
 }
 return result;
}
