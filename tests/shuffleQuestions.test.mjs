import test from "node:test";
import assert from "node:assert/strict";
import {selectLocalSection,shuffleQuestionsWithinSections} from "../src/utils/shuffleQuestions.js";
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

test("server-backed Guest, Aspirant and Mock reorder once within each section, even if API returns original order",()=>{
 const source=[...a,...b,make("C",1,0)],original=structuredClone(source);
 for(const enabled of [false,true])for(const options of [false,true]){
  // Use an identity Fisher–Yates draw to verify the explicit reorder guarantee.
  const arranged=shuffleQuestionsWithinSections(source,enabled,()=>0.9999);
  const quiz=options?shuffleAnswerOptions(arranged,()=>0):arranged;
  assert.deepEqual(quiz.map(q=>q.section),source.map(q=>q.section));
  assert.equal(new Set(ids(quiz)).size,source.length);
  if(enabled){
   assert.notDeepEqual(ids(quiz.slice(0,3)),ids(a));
   assert.deepEqual(ids(quiz.slice(3,5)),ids([...b].reverse()));
  }else assert.deepEqual(ids(quiz),ids(source));
  assert.equal(quiz.at(-1).questionId,"C1");
  quiz.forEach(q=>{assert.equal(q.options[q.answer],"beta");if(!options)assert.deepEqual(q.options,["alpha","beta","gamma"]);});
 }
 assert.deepEqual(source,original);
});
test("even interleaved section slots never exchange questions across section names",()=>{
 const source=[a[0],b[0],a[1],b[1],a[2]];
 const arranged=shuffleQuestionsWithinSections(source,true,()=>0.9999);
 assert.deepEqual(arranged.map(q=>q.section),source.map(q=>q.section));
 assert.notDeepEqual(ids(arranged.filter(q=>q.section==="A")),ids(a));
 assert.notDeepEqual(ids(arranged.filter(q=>q.section==="B")),ids(b));
 assert.throws(()=>shuffleQuestionsWithinSections([{questionId:"bad"}],true),/section information/);
});
