// Shared browse ordering for guest, account practice and mock tests.
const months=["january","february","march","april","may","june","july","august","september","october","november","december"];
function normalize(value){return String(value).trim().toLowerCase();}
function isCurrentAffairs(value){return /^current affairs?$/.test(normalize(value));}
function monthKey(value){const match=normalize(value).match(/^([a-z]+)(?:\s+(\d{4}))?$/);if(!match)return null;const token=match[1];const month=months.findIndex(name=>name===token||name.slice(0,3)===token||(name==="september"&&token==="sept"));return month<0?null:[Number(match[2]||0),month];}
export function compareTopicNames(a,b,prefix=[],order=[]){
 if(order.length){
  const position=name=>order.findIndex(p=>p.length===prefix.length+1&&p.at(-1)===name&&prefix.every((v,i)=>p[i]===v));
  const x=position(a),y=position(b);
  if(x!==y)return (x<0?Infinity:x)-(y<0?Infinity:y);
 }
 const priority=value=>normalize(value)==="other question banks"?2:prefix.length===0&&isCurrentAffairs(value)?0:1;const rank=priority(a)-priority(b);if(rank)return rank;if(prefix.length&&isCurrentAffairs(prefix[0])){const x=monthKey(a),y=monthKey(b);if(x&&y){const delta=x[0]-y[0]||x[1]-y[1];if(delta)return delta;}else if(x||y)return x?-1:1;}return String(a).localeCompare(String(b),undefined,{numeric:true});}
