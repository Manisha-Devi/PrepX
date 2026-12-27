import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
const [branch,expectedHead,verifiedCommit,mode="plan"]=process.argv.slice(2);
assert.ok(["main","server"].includes(branch),"Production branch required");
for(const sha of [expectedHead,verifiedCommit])assert.match(sha,/^[a-f0-9]{40}$/);
assert.ok(["plan","prepare"].includes(mode));
const git=(...args)=>execFileSync("git",args,{encoding:"utf8"}).trim();
assert.equal(git("rev-parse","HEAD"),expectedHead,"Current checkout changed");
assert.equal(git("status","--porcelain"),"","Clean checkout required");
assert.equal(git("rev-parse",verifiedCommit+"^{commit}"),verifiedCommit);
const tree=git("rev-parse",verifiedCommit+"^{tree}"),currentTree=git("rev-parse","HEAD^{tree}");
assert.notEqual(tree,currentTree,"Already identical");
console.log(JSON.stringify({branch,current:expectedHead,target:verifiedCommit,targetTree:tree,mode,warning:"Code rollback only; no data restore. Verify target CI, host compatibility and backup before promotion."}));
if(mode==="prepare"){
 // Detached local commit only; never pushes or force-updates any branch.
 const candidate=git("commit-tree",tree,"-p",expectedHead,"-m","Restore verified release "+verifiedCommit);
 assert.equal(git("rev-parse",candidate+"^{tree}"),tree);
 console.log(JSON.stringify({candidate,push:"Not performed. Review and use protected release process."}));
}
