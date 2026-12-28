// Only legacy storage identifiers are retained here so existing users can upgrade.
const legacyFields={studentAttemptId:"aspirantAttemptId",studentSession:"aspirantSession",studentVersion:"aspirantVersion"};
const legacyPrefixes={studentPending:"aspirantPending",studentSubmission:"aspirantSubmission",studentConflict:"aspirantConflict"};
export function renamedExamMeta(meta){
 if(!meta||typeof meta!=="object")return meta;
 const result={...meta};
 for(const [oldKey,newKey] of Object.entries(legacyFields)){
  if(!Object.hasOwn(result,oldKey))continue;
  if(Object.hasOwn(result,newKey)&&result[newKey]!==result[oldKey])throw Error("Conflicting saved quiz identity");
  result[newKey]=result[oldKey];delete result[oldKey];
 }
 return result;
}
export function renamedJournalKey(key){
 if(typeof key!=="string")return key;
 const colon=key.indexOf(":");
 if(colon<0)return key;
 const prefix=key.slice(0,colon);
 return Object.hasOwn(legacyPrefixes,prefix)?legacyPrefixes[prefix]+key.slice(colon):key;
}
export function isPendingAspirantRecord(key){
 const renamed=renamedJournalKey(key);
 return typeof renamed==="string"&&(renamed.startsWith("aspirantPending:")||renamed.startsWith("aspirantSubmission:")||renamed.startsWith("aspirantConflict:"));
}
export function migrateAspirantExamRecords(store,tx){
 const req=store.openCursor();
 req.onsuccess=()=>{
  const cursor=req.result;if(!cursor)return;
  try{
   if(cursor.primaryKey==="examMeta"){
    const before=cursor.value.data,after=renamedExamMeta(before);
    if(JSON.stringify(before)!==JSON.stringify(after))cursor.update({...cursor.value,data:after});
    cursor.continue();return;
   }
   const newKey=renamedJournalKey(cursor.primaryKey);
   if(newKey===cursor.primaryKey){cursor.continue();return;}
   const value={...cursor.value,id:newKey},existing=store.get(newKey);
   existing.onsuccess=()=>{
    try{
     // Never overwrite divergent pending records: transaction abort preserves both.
     if(existing.result&&JSON.stringify(existing.result)!==JSON.stringify(value)){tx.abort();return;}
     if(!existing.result)store.add(value);
     cursor.delete();cursor.continue();
    }catch{tx.abort();}
   };
  }catch{tx.abort();}
 };
}
