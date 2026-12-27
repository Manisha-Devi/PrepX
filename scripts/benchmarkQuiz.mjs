import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {performance} from "node:perf_hooks";
import assert from "node:assert/strict";
import {createQuestionBankService} from "../server/questionBank.js";
const root=await fs.mkdtemp(path.join(os.tmpdir(),"vn-quiz-bench-"));
try{
 const bankDir=path.join(root,"bank"),resources=path.join(root,"resources");await fs.mkdir(bankDir);await fs.mkdir(resources);await fs.mkdir(path.join(resources,"Math"));
 const count=5000,images=24;
 for(let i=0;i<images;i++)await fs.writeFile(path.join(resources,"Math","diagram"+i+".png"),Buffer.alloc(65536,i));
 await fs.writeFile(path.join(bankDir,"Math.json"),JSON.stringify(Array.from({length:count},(_,i)=>({question:"Question "+i+" <img id='diagram"+(i%images)+".png'>",options:["A","B","C","D"],answer:i%4,level:i%3}))));
 const opts={assetDirectory:bankDir,resourceDirectory:resources};
 const cold=createQuestionBankService({...opts,imageCacheBytes:0}),warm=createQuestionBankService(opts);
 const selections=[{filename:"Math",mode:"range",startIndex:1,endIndex:count}];
 const expected=await cold.selectQuestions(selections);assert.deepEqual(await warm.selectQuestions(selections),expected);
 const results=[];
 for(const [label,service] of [["uncached images",cold],["warm image cache",warm]]){
  const start=performance.now();for(let i=0;i<5;i++){const result=await service.selectQuestions(selections);assert.equal(result.selectedCount,count);assert.equal(result.fileImageMap["Math.json"].length,images);}
  results.push({label,meanMs:+((performance.now()-start)/5).toFixed(3),...service.imageCacheStats()});
 }
 console.log("PHASE8_IMAGE_BENCHMARK "+JSON.stringify({questions:count,images,sourceImageBytes:images*65536,results}));
}finally{await fs.rm(root,{recursive:true,force:true});}
