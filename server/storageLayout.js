import fs from "node:fs/promises";
import path from "node:path";
import {safeEntry,privateFolder,readRegular,atomicPrivateWrite,sha256} from "./protectedBackup.js";
import {validateQuestionBankDirectory} from "./dataProtection.js";
import {resolveAspirantFiles} from "./aspirantCompatibility.js";

// Only permit the two fixed private siblings inside the public content parent.
export function privateExclusions(root, candidate, name, bank, resources) {
  return candidate === path.join(root,name)
    ? [bank,resources] : [root,bank,resources];
}

async function syncSeed(from,to,prior,next,prefix) {
  await safeEntry(to,true);
  await fs.mkdir(to,{recursive:true});
  for (const entry of await fs.readdir(from,{withFileTypes:true})) {
    const src=path.join(from,entry.name), dst=path.join(to,entry.name);
    const id=prefix+"/"+entry.name;
    if(entry.isDirectory()) {
      await syncSeed(src,dst,prior,next,id);
      continue;
    }
    if(!entry.isFile()) throw Error("Unexpected bundled content");
    const bytes=await readRegular(src), hash=sha256(bytes);
    if(!await safeEntry(dst)) {
      if(!Object.hasOwn(prior,id)) await atomicPrivateWrite(dst,bytes);
    } else if(prior[id] && prior[id]!==hash && sha256(await readRegular(dst))===prior[id]) {
      await atomicPrivateWrite(dst,bytes);
    }
    next[id]=hash;
  }
}

export async function initializeVolume(env,root,seed) {
  if(env.PREPX_VOLUME_ENABLED!=="true") return;
  const bank=path.join(root,"json"), resources=path.join(root,"resources");
  const db=path.join(root,"aspirants"), backups=path.join(root,"backups");
  if(env.RAILWAY_VOLUME_MOUNT_PATH!==root || env.ASPIRANT_DB_DIR!==db ||
     env.BACKUP_DIR!==backups || env.QUESTION_BANK_DIR!==bank ||
     env.QUESTION_RESOURCE_DIR!==resources || !await safeEntry(root,true) ||
     await fs.realpath(root)!==root) throw Error("PrepX volume configuration mismatch");
  const manifest=path.join(root,".prepx-seed.json");
  const prior=await safeEntry(manifest)?JSON.parse((await readRegular(manifest)).toString()):null;
  await safeEntry(db,true);
  if(prior && !(await resolveAspirantFiles(db)).existing) throw Error("Missing persistent aspirant database");
  const next={};
  for(const name of ["json","resources"]) {
    await syncSeed(path.join(seed,name),path.join(root,name),prior||{},next,name);
  }
  const files=await validateQuestionBankDirectory(bank,resources);
  if(!files) throw Error("Empty persistent question bank");
  await privateFolder(backups);
  for(const name of ["aspirants","question-bank"]) await privateFolder(path.join(backups,name));
  return async function recordStartup(){
    await atomicPrivateWrite(manifest,Buffer.from(JSON.stringify(next)));
    console.log(JSON.stringify({event:"prepx_volume_ready",files,firstStart:!prior}));
  };
}
