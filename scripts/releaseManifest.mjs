import fs from "node:fs/promises";
import path from "node:path";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
const args=process.argv.slice(2),idx=args.indexOf("--outDir"),dir=path.resolve(idx>=0?args[idx+1]:"dist");
const sha=process.env.CF_PAGES_COMMIT_SHA||process.env.GITHUB_SHA||execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
if(!/^[a-f0-9]{40}$/.test(sha))throw Error("Invalid release commit");
const html=await fs.readFile(path.join(dir,"index.html"),"utf8");
const assets=[...new Set([...html.matchAll(/(?:src|href)=["'](\/assets\/[^"'?#]+)["']/g)].map(m=>m[1]))];
if(!assets.some(p=>p.endsWith(".js")))throw Error("Missing built JavaScript");
const files=[];
for(const asset of assets){
 if(!/^\/assets\/[A-Za-z0-9_.-]+$/.test(asset))throw Error("Invalid asset path");
 const bytes=await fs.readFile(path.join(dir,asset.slice(1)));
 if(!bytes.length)throw Error("Empty asset");
 files.push({path:asset,sha256:createHash("sha256").update(bytes).digest("hex")});
}
for(const name of ["_headers","sw.js"])await fs.access(path.join(dir,name));
await fs.writeFile(path.join(dir,"release.json"),JSON.stringify({release:sha,assets:files},null,2)+"\n");
console.log("Release manifest validated: "+sha+" ("+files.length+" assets)");
