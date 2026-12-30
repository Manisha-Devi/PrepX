import path from "node:path";
import {safeEntry} from "./protectedBackup.js";

// Existing deployments may still use the original environment variable names.
// Refuse conflicting values instead of silently opening another user's database.
export function normalizeAspirantEnv(env) {
 const normalized={...env};
 for(const suffix of ["DB_DIR","AUTO_BACKUP","MAIL_API_KEY","MAIL_FROM","APP_URL"]){
  const desired="ASPIRANT_"+suffix,legacy="STUDENT_"+suffix;
  if(env[desired]!==undefined&&env[legacy]!==undefined&&env[desired]!==env[legacy])throw Error("Conflicting configuration: "+desired);
  if(env[desired]===undefined&&env[legacy]!==undefined)normalized[desired]=env[legacy];
 }
 return normalized;
}
export const aspirantFiles={db:"aspirants.json",marker:".aspirants-initialized"};
export const legacyAspirantFiles={db:"students.json",marker:".students-initialized"};
export async function resolveAspirantFiles(directory){
 const current=path.join(directory,aspirantFiles.db),legacy=path.join(directory,legacyAspirantFiles.db);
 const currentMarker=path.join(directory,aspirantFiles.marker),legacyMarker=path.join(directory,legacyAspirantFiles.marker);
 const [hasCurrent,hasLegacy,hasCurrentMarker,hasLegacyMarker]=await Promise.all([current,legacy,currentMarker,legacyMarker].map(p=>safeEntry(p)));
 if(hasCurrent&&hasLegacy)throw Error("Multiple aspirant database files found; stop and inspect storage");
 if((hasCurrent&&hasLegacyMarker)||(hasLegacy&&hasCurrentMarker))throw Error("Conflicting aspirant database markers; stop and inspect storage");
 const index=path.join(directory,"index.json"),split=await safeEntry(index);
 const legacySource=hasCurrent?current:hasLegacy?legacy:null;
 if(split&&legacySource)throw Error("Multiple aspirant database files found");
 return {filename:legacySource||index,marker:hasLegacy||hasLegacyMarker?legacyMarker:currentMarker,
  existing:split||hasCurrent||hasLegacy,initialized:hasCurrentMarker||hasLegacyMarker};
}
