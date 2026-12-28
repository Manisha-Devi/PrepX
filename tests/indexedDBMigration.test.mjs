import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
test("migration does not delete stores",async()=>{
 const source=await fs.readFile(new URL("../src/utils/indexedDB.jsx",import.meta.url),"utf8");
 assert.match(source,/indexedDB\.open\("quizDatabase", 5\)/);
 assert.doesNotMatch(source,/deleteObjectStore/);
 for(const name of ["jsonFiles","jsonImages","examData","userSettings","examResults"]) assert.ok(source.includes(name));
});

import {renamedExamMeta,renamedJournalKey,isPendingAspirantRecord} from "../src/utils/aspirantMigration.js";
test("Aspirant terminology migration retains existing quiz identity and pending journals",()=>{
 const old={studentAttemptId:"attempt",studentSession:"owner",studentVersion:3,examName:"JKSSB JA"};
 assert.deepEqual(renamedExamMeta(old),{aspirantAttemptId:"attempt",aspirantSession:"owner",aspirantVersion:3,examName:"JKSSB JA"});
 assert.equal(old.studentAttemptId,"attempt");
 assert.throws(()=>renamedExamMeta({...old,aspirantAttemptId:"other"}),/Conflicting/);
 for(const kind of ["Pending","Submission","Conflict"]){
  const oldKey="student"+kind+":owner:attempt",expected="aspirant"+kind+":owner:attempt";
  assert.equal(renamedJournalKey(oldKey),expected);assert.ok(isPendingAspirantRecord(oldKey));assert.ok(isPendingAspirantRecord(expected));
 }
 assert.equal(renamedJournalKey("finalQuiz"),"finalQuiz");
 assert.equal(isPendingAspirantRecord("examMeta"),false);
});
