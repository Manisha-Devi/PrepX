import test from "node:test";
import assert from "node:assert/strict";
import { parseLocalQuizBank } from "../src/utils/localQuizBank.js";
const questions = [{question:"Example",options:["A","B"],answer:0,level:1,explanation:"Example explanation"}];
test("legacy local array",()=>assert.deepEqual(parseLocalQuizBank(JSON.stringify(questions)),{questions}));
test("server format preserves metadata and questions",()=>{const bank={metadata:{id:"JSON/2026/12/0001",resources:"JSON2026120001",title:"Example",index:["GK"],exams:["JKSSB JA"],language:"English"},questions};assert.deepEqual(parseLocalQuizBank(JSON.stringify(bank)),bank)});
test("reject malformed payloads",()=>{for(const input of ["null","{}","{","{\"questions\":[],\"metadata\":[]}"])assert.throws(()=>parseLocalQuizBank(input))});
