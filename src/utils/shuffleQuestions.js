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
 if(!selection.shuffleQuestions)return picked;
 const ordered=shuffledCopy(picked,random);
 // A checked shuffle must visibly reorder multi-question sections, even when
 // Fisher–Yates happens to return the original order.
 if(ordered.length>1&&ordered.every((q,i)=>q===picked[i]))ordered.push(ordered.shift());
 return ordered;
}
