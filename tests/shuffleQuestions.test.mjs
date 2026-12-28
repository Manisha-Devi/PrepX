import test from "node:test";
import assert from "node:assert/strict";
import {selectLocalSection} from "../src/utils/shuffleQuestions.js";
import {shuffleAnswerOptions} from "../src/utils/shuffleAnswerOptions.js";
const make=(section,n,level)=>({questionId:section+n,section,level,question:"Choose the correct item",options:["alpha","beta","gamma"],answer:1});
const a=[make("A",1,0),make("A",2,1),make("A",3,0)],b=[make("B",1,0),make("B",2,1)];
const ids=items=>items.map(q=>q.questionId);
const pick=(bank,shuffleQuestions)=>selectLocalSection(bank,{mode:"range",startIndex:1,endIndex:bank.length,shuffleQuestions},()=>0);
test("independent Questions and Options flags preserve sections, IDs and correct answers",()=>{
 for(const qFlag of [false,true])for(const oFlag of [false,true]){
  const selected=[...pick(a,qFlag),...pick(b,qFlag)];
  const actual=oFlag?shuffleAnswerOptions(selected,()=>0):selected;
  assert.deepEqual(actual.map(x=>x.section),["A","A","A","B","B"]);
  assert.equal(new Set(ids(actual)).size,5);
  if(qFlag){assert.notDeepEqual(ids(actual.slice(0,3)),ids(a));assert.notDeepEqual(ids(actual.slice(3)),ids(b));}
  else assert.deepEqual(ids(actual),ids([...a,...b]));
  for(const row of actual){
   assert.equal(row.options[row.answer],"beta");
   if(oFlag)assert.notDeepEqual(row.options,["alpha","beta","gamma"]);
   else assert.deepEqual(row.options,["alpha","beta","gamma"]);
  }
 }
});
test("difficulty subset is in bank order when Questions is unchecked; range is unchanged",()=>{
 const result=selectLocalSection(a,{mode:"difficulty",counts:{0:1,1:1},shuffleQuestions:false},()=>0);
 assert.deepEqual(ids(result),["A2","A3"]);
 assert.deepEqual(ids(selectLocalSection(a,{mode:"range",startIndex:2,endIndex:3,shuffleQuestions:false})),["A2","A3"]);
 assert.deepEqual(ids(a),["A1","A2","A3"]);
});
test("enabled Questions reorders a two-question section even on identity draw",()=>{
 assert.notDeepEqual(ids(selectLocalSection(b,{mode:"range",startIndex:1,endIndex:2,shuffleQuestions:true},()=>0.999)),ids(b));
});
