import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {createImageCache} from "../server/imageCache.js";
import {createQuestionBankService} from "../server/questionBank.js";
async function temp(fn){const dir=await fs.mkdtemp(path.join(os.tmpdir(),"vn-images-"));try{await fn(dir);}finally{await fs.rm(dir,{recursive:true,force:true});}}
test("bounded image cache reuses unchanged files, invalidates replacements and rejects unsafe entries",()=>temp(async dir=>{
 const a=path.join(dir,"a.png"),b=path.join(dir,"b.png"),c=createImageCache({maxBytes:4096,maxEntries:1});
 await fs.writeFile(a,Buffer.from([1,2]));await fs.writeFile(b,Buffer.from([3,4]));
 assert.equal(await c.read(a,"image/png"),"data:image/png;base64,AQI=");
 await c.read(a,"image/png");assert.equal(c.stats().hits,1);assert.equal(c.stats().reads,1);
 await c.read(b,"image/png");assert.equal(c.stats().entries,1);assert.equal(c.stats().evictions,1);
 const tmp=path.join(dir,"tmp");await fs.writeFile(tmp,Buffer.from([7,8]));await fs.rename(tmp,b);
 assert.equal(await c.read(b,"image/png"),"data:image/png;base64,Bwg=");
 await fs.unlink(b);await assert.rejects(c.read(b,"image/png"),{code:"ENOENT"});assert.equal(c.stats().entries,0);
 await fs.symlink(a,b);await assert.rejects(c.read(b,"image/png"),/Unsafe image/);
 const tiny=createImageCache({maxBytes:1});await tiny.read(a,"image/png");assert.equal(tiny.stats().entries,0);
}));
test("bank retains original image and exact extension, deduplicates payload, updates cached image",()=>temp(async dir=>{
 const resources=path.join(dir,"resources"),bankDir=path.join(dir,"bank");await fs.mkdir(resources);await fs.mkdir(bankDir);await fs.mkdir(path.join(resources,"Math"));
 const question={question:"<img id='diagram.png'> <img id='diagram'>",options:["A","B"],answer:0,level:0};
 await fs.writeFile(path.join(bankDir,"Math.json"),JSON.stringify([question]));
 const png=path.join(resources,"Math","diagram.png");await fs.writeFile(png,Buffer.from([1,2,3]));
 await fs.writeFile(path.join(resources,"Math","diagram.webp"),Buffer.from([4,5]));
 const bank=createQuestionBankService({assetDirectory:bankDir,resourceDirectory:resources});
 const select=()=>bank.selectQuestions([{filename:"Math",mode:"range",startIndex:1,endIndex:1}]);
 const first=await select();assert.deepEqual(first.fileImageMap["Math.json"],[{name:"diagram.png",data:"data:image/png;base64,AQID"}]);
 const again=await select();assert.deepEqual(again,first);assert.ok(bank.imageCacheStats().hits>0);assert.equal(bank.imageCacheStats().reads,1);
 await fs.writeFile(png,Buffer.from([6,7,8,9]));assert.equal((await select()).fileImageMap["Math.json"][0].data,"data:image/png;base64,BgcICQ==");
}));
