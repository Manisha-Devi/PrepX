import test from "node:test";
import assert from "node:assert/strict";
import {summarizeBrowserCoverage} from "./helpers/browserCoverage.mjs";
const origin="https://127.0.0.1:4174",url=origin+"/assets/a.js",source="0123456789";
const range=(startOffset,endOffset,count)=>({startOffset,endOffset,count});
const entry=ranges=>({url,source,functions:[{ranges}]});
test("V8 nested zero ranges are excluded and repeat navigation coverage is unioned",()=>{
 const first=entry([range(0,10,1),range(2,8,0),range(4,6,1)]);
 assert.equal(summarizeBrowserCoverage([first],origin).executedChars,6);
 const second=entry([range(0,10,0),range(2,5,1)]);
 const result=summarizeBrowserCoverage([first,second],origin);
 assert.equal(result.generatedChars,10);assert.equal(result.executedChars,8);assert.equal(result.percent,80);
 assert.equal(summarizeBrowserCoverage([first,{...first,url:"https://external.test/assets/a.js"}],origin).generatedChars,10);
});
