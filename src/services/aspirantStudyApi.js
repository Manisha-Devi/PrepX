import dataManager from "../utils/dataManager";
const key="prepx.aspirant.session";
const legacyKey="vidyaneer.student.session";
function storedMarker(storage){
 const current=storage.getItem(key);if(current)return current;
 const previous=storage.getItem(legacyKey);if(previous){storage.setItem(key,previous);storage.removeItem(legacyKey);}return previous;
}
const markerPrefix="cookie:";
const isMarker=value=>typeof value==="string"&&/^cookie:[a-f0-9]{64}$/.test(value);
export function aspirantToken(){return storedMarker(sessionStorage)||storedMarker(localStorage);}
export function clearAspirantSession(){pendingReads.clear();for(const storage of [sessionStorage,localStorage]){storage.removeItem(key);storage.removeItem(legacyKey);}}
function storeMarker(id,remember){
 if(!/^[a-f0-9]{64}$/.test(id||""))throw new Error("Secure session response invalid.");
 clearAspirantSession();(remember?localStorage:sessionStorage).setItem(key,markerPrefix+id);
}
function cookieHeaders(owner){
 return {"Content-Type":"application/json","X-VN-Client":"cookie",...(isMarker(owner)?{"X-VN-Session":owner.slice(markerPrefix.length)}:{})};
}
const pendingReads=new Map();
async function requestAuth(path,body,owner,legacyToken){
 const write=body!==undefined||path.startsWith("mock-resume/");
 if(write)pendingReads.clear();
 const share=!write&&isMarker(owner)&&aspirantToken()===owner&&!legacyToken;
 const id=owner+"\n"+path;
 if(share&&pendingReads.has(id))return structuredClone(await pendingReads.get(id));
 const promise=fetchAuth(path,body,owner,legacyToken);
 if(share&&pendingReads.size<64)pendingReads.set(id,promise);
 try{return structuredClone(await promise);}
 finally{
  if(write)pendingReads.clear();
  if(pendingReads.get(id)===promise)pendingReads.delete(id);
 }
}
async function fetchAuth(path,body,owner,legacyToken){
 const response=await fetch("/api/auth/"+path,{method:body===undefined?"GET":"POST",credentials:"same-origin",cache:"no-store",headers:{...cookieHeaders(owner),...(legacyToken?{Authorization:"Bearer "+legacyToken}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
 const isJson=response.headers.get("content-type")?.includes("application/json");
 if(!response.ok){const detail=isJson?await response.json().catch(()=>null):null;const error=new Error(detail?.error||"Aspirant service unavailable ("+response.status+")");error.status=response.status;const trace=response.headers.get("X-Request-ID");if(/^[a-f0-9-]{36}$/i.test(trace||""))error.requestId=trace;throw error;}
 if(response.status===204)return null;
 if(!isJson)throw new Error("Secure aspirant service unavailable. Check API proxy deployment.");
 return response.json();
}
export async function accountRequest(path,body,owner){
 if(owner&&!isMarker(owner))throw new Error("Secure session upgrade pending. Reopen the app when online.");
 const data=await requestAuth(path,body,owner);
 if(owner&&aspirantToken()!==owner)throw new Error("Aspirant session changed");
 return data;
}
export async function startAspirantSession(path,body){
 const data=await requestAuth(path,body);
 if(!/^[a-f0-9]{64}$/.test(data?.sessionId||""))throw new Error("Secure session service unavailable. Check backend deployment.");
 // Confirm the cookie actually arrived; never store the bearer token.
 await requestAuth("me",undefined,markerPrefix+data.sessionId);
 storeMarker(data.sessionId,body.remember===true);return data;
}
export async function migrateAspirantSession(){
 const owner=aspirantToken();
 if(!owner||isMarker(owner)||navigator.onLine===false)return;
 if(!/^[a-f0-9]{64}$/.test(owner))return;
 const fingerprint=await sessionFingerprint(owner),marker=markerPrefix+fingerprint;
 const remember=localStorage.getItem(key)===owner;
 try{
  // Handles a prior migration whose response was lost after cookie confirmation.
  try{await requestAuth("me",undefined,marker);}
  catch(error){
   if(error.status!==401)throw error;
   const data=await requestAuth("session-cookie",{remember},undefined,owner);
   if(data.sessionId!==fingerprint)throw new Error("Session migration mismatch.");
   await requestAuth("me",undefined,marker);
  }
  if(aspirantToken()===owner)storeMarker(fingerprint,remember);
 }catch(error){if(error.status===401&&aspirantToken()===owner)clearAspirantSession();else console.warn("Secure session upgrade deferred");}
}
export async function revokeStoredAspirantSession(){
 const owner=aspirantToken();
 try{if(isMarker(owner))await requestAuth("logout",{},owner);}
 finally{clearAspirantSession();}
}
export async function studyRequest(path,body,expectedToken=aspirantToken()){
 if(!expectedToken||aspirantToken()!==expectedToken) throw new Error("Aspirant session changed");
 if(!isMarker(expectedToken))throw new Error("Secure session upgrade pending. Reopen the app when online.");
 const data=await requestAuth(path,body,expectedToken);
 if(aspirantToken()!==expectedToken) throw new Error("Aspirant session changed");
 return data;
}
// Shared recovery runner for current session, never replay another user's queue.
let recoveryLoad=null;
export function recoverPending(owner=aspirantToken()){
 if(recoveryLoad?.owner===owner)return recoveryLoad.promise;
 const promise=(async()=>{
  let pendingSubmissions=0,pendingProgress=0,recoveryError="",synchronized=0;
  if(owner&&globalThis.navigator?.onLine!==false){
   try{
    const fingerprint=await sessionFingerprint(owner);
    const {openDb}=await import("../utils/indexedDB");
    const db=await openDb();let keys;
    try{keys=await new Promise((resolve,reject)=>{
     const req=db.transaction("examData","readonly").objectStore("examData").getAllKeys();
     req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });}finally{db.close();}
    const prefix="aspirantSubmission:"+fingerprint+":",progressPrefix="aspirantPending:"+fingerprint+":";
    const submissions=keys.filter(k=>typeof k==="string"&&k.startsWith(prefix)).map(k=>k.slice(prefix.length));
    const progress=keys.filter(k=>typeof k==="string"&&k.startsWith(progressPrefix)).map(k=>k.slice(progressPrefix.length)).filter(id=>!submissions.includes(id));
    // A local answer may have committed immediately before the debounce/network save.
    // Reconstruct only the matching unfinished local attempt, without guessing the option order.
    const meta=await readRecord("examMeta"),state=await readRecord("examState"),quiz=await readRecord("finalQuiz");
    if(meta?.aspirantSession===fingerprint&&meta.aspirantAttemptId&&!meta.localCompletedAt&&!meta.mock&&Array.isArray(quiz)&&quiz.length&&state&&!submissions.includes(meta.aspirantAttemptId)){
     const id=meta.aspirantAttemptId;
     const snapshot={attemptId:id,...(meta.examName?{examName:meta.examName}:{}),...(meta.retakeOf?{retakeOf:meta.retakeOf}:{}),...(meta.quizSettings?{quizSettings:meta.quizSettings}:{}),questionIds:quiz.map(q=>q.questionId),optionOrders:quiz.map(q=>q.originalOptionIndices??q.options.map((_,i)=>i)),answers:quiz.map((_,i)=>Number.isInteger(state.answers?.[i])?state.answers[i]:null),currentIndex:state.current??0,reviewFlags:quiz.map((_,i)=>!!state.review?.[i]),fiftyFiftyFlags:quiz.map((_,i)=>!!state.fiftyFiftyUsed?.[i]),hiddenOptions:quiz.map((_,i)=>Array.isArray(state.fiftyFiftyUsed?.[i])?state.fiftyFiftyUsed[i]:null)};
     // Only stage when a journal exists or the current local state has unsynced edits.
     if(progress.includes(id)&&state.localDirty===true){
      await attemptLock(id,owner,async fp=>{
       const latest=await readRecord("examMeta"),latestState=await readRecord("examState");
       if(latest?.aspirantAttemptId===id&&latest.aspirantSession===fp&&!latest.localCompletedAt&&equal(latestState,state)&&!await readRecord(submissionKey(fp,id)))await stageSnapshot(id,snapshot,meta.aspirantVersion||0,fp);
      });
      if(!progress.includes(id))progress.push(id);
     }
    }
    for(const [ids,submit] of [[submissions,true],[progress,false]]){
     for(const id of ids){
      if(aspirantToken()!==owner)throw new Error("Aspirant session changed");
      try{if(submit)await retryPracticeSubmission(id,owner);else await flushPendingPractice(id,owner);synchronized++;}
      catch(e){if(submit)pendingSubmissions++;else pendingProgress++;recoveryError=e.message;}
     }
    }
   }catch(e){recoveryError=e.message;}
  }
  return {pendingSubmissions,pendingProgress,submissionRecoveryError:recoveryError,synchronized};
 })();
 recoveryLoad={owner,promise};
 promise.finally(()=>{if(recoveryLoad?.promise===promise)recoveryLoad=null;}).catch(()=>{});
 return promise;
}
export async function loadStudySnapshot(view="full",owner=aspirantToken()){
 if(view==="full")return studyRequest("study",undefined,owner);
 if(view==="active")return studyRequest("study?view=active",undefined,owner);
 const first=await studyRequest("study?view=summary&offset=0&limit=100",undefined,owner);
 // Compatible with older backend versions, which return the full snapshot.
 if(!first.historyPage)return first;
 const all=[...first.history],snapshot=first.historyPage.snapshot,total=first.historyPage.total;
 let next=first.historyPage.nextOffset;
 while(next!==null){
  if(!Number.isSafeInteger(next)||next!==all.length||next>=total||!snapshot)throw new Error("Invalid history pagination");
  const page=await studyRequest("study?view=summary&offset="+next+"&limit=100&snapshot="+encodeURIComponent(snapshot),undefined,owner);
  if(page.historyPage?.snapshot!==snapshot||page.historyPage?.total!==total||!Array.isArray(page.history)||!page.history.length)throw new Error("History changed. Refresh and try again.");
  all.push(...page.history);next=page.historyPage.nextOffset;
 }
 if(all.length!==total)throw new Error("Incomplete history response");
 return {...first,history:all};
}
const studyLoads=new Map();
export function loadStudy(view="full"){
 const owner=aspirantToken(),id=owner+"\n"+view;
 if(studyLoads.has(id))return studyLoads.get(id);
 const recovery=recoverPending(owner);
 const promise=(async()=>({...await loadStudySnapshotAfterRecovery(),...await recovery}))();
 // Start recovery before loading the view, and share it across different screens.
 function loadStudySnapshotAfterRecovery(){return recovery.then(()=>loadStudySnapshot(view,owner));}
 studyLoads.set(id,promise);
 promise.finally(()=>{if(studyLoads.get(id)===promise)studyLoads.delete(id);}).catch(()=>{});
 return promise;
}
export async function loadSavedQuestions(path,owner=aspirantToken(),isActive=()=>true){
 if(!["bookmarks","wrong-questions"].includes(path))throw new Error("Invalid saved list");
 const all=[];let offset=0,snapshot,total;
 while(isActive()){
  const page=await studyRequest(path+"?offset="+offset+"&limit=100"+(snapshot?"&snapshot="+encodeURIComponent(snapshot):""),undefined,owner);
  if(!isActive())return null;
  if(!Array.isArray(page.items)||!Number.isSafeInteger(page.total)||page.total<0)throw new Error("Invalid saved question response");
  if(snapshot&&(page.snapshot!==snapshot||page.total!==total))throw new Error("Saved questions changed. Refresh and try again.");
  snapshot=page.snapshot;total=page.total;all.push(...page.items);
  const next=page.nextOffset===undefined?(all.length<total?all.length:null):page.nextOffset;
  if(next===null){if(all.length!==total)throw new Error("Incomplete saved question response");return {items:all,total};}
  if(!page.items.length||next!==all.length||next<=offset||next>=total)throw new Error("Invalid saved question pagination");
  offset=next;
 }
 return null;
}
export const saveBookmark=(questionId,saved)=>studyRequest("bookmarks",{questionId,saved});
export const discardPractice=attemptId=>studyRequest("discard-practice",{attemptId});
const snapshotFields=["attemptId","questionIds","answers","optionOrders","currentIndex","reviewFlags","fiftyFiftyFlags","hiddenOptions"];
const equal=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
export function samePracticeSnapshot(remote,local){
 return !!remote&&remote.mode!=="mock"&&snapshotFields.every(k=>equal(remote[k],local[k]))&&(!local.quizSettings||equal(remote.quizSettings,local.quizSettings));
}
// The older deployed backend persisted all progress but omitted the new question-shuffle flag.
// Only recognize that one missing field; never accept changed answers, order, flags or configuration.
function sameLegacyShuffleSnapshot(remote,local){
 if(!remote?.quizSettings||!local?.quizSettings||Object.hasOwn(remote.quizSettings,"shuffleQuestions")||typeof local.quizSettings.shuffleQuestions!=="boolean")return false;
 const {shuffleQuestions,...quizSettings}=local.quizSettings;
 return samePracticeSnapshot(remote,{...local,quizSettings});
}
function sameLegacyShuffleAcknowledgement(remote,operation){
 return !!operation.mutationId&&remote?.version===operation.version+1&&remote.lastMutationId===operation.mutationId&&sameLegacyShuffleSnapshot(remote,operation);
}
function sameCompleted(record,snapshot){
 return record?.mode==="practice"&&["attemptId","questionIds","answers","optionOrders"].every(k=>equal(record[k],snapshot[k]))&&(!snapshot.quizSettings||equal(record.quizSettings,snapshot.quizSettings));
}
const locks=new Map();
async function attemptLock(attemptId,owner,task){
 const fingerprint=await sessionFingerprint(owner);
 if(!fingerprint||aspirantToken()!==owner)throw new Error("Aspirant session changed");
 const name="vn-sync:"+fingerprint+":"+attemptId;
 const run=async()=>{if(aspirantToken()!==owner)throw new Error("Aspirant session changed");return task(fingerprint);};
 if(globalThis.navigator?.locks?.request)return navigator.locks.request(name,run);
 const previous=locks.get(name)||Promise.resolve(),job=previous.catch(()=>{}).then(run);
 locks.set(name,job);
 try{return await job;}finally{if(locks.get(name)===job)locks.delete(name);}
}
const pendingKey=(fingerprint,id)=>"aspirantPending:"+fingerprint+":"+id;
const submissionKey=(fingerprint,id)=>"aspirantSubmission:"+fingerprint+":"+id;
const readRecord=k=>dataManager.readRecoveryRecord?dataManager.readRecoveryRecord(k):dataManager.getExamData(k);
async function persist(k,value){if(!await dataManager.setExamData(k,value))throw new Error("Could not persist pending progress");}
async function remove(k){if(!await dataManager.deleteExamData(k))throw new Error("Could not remove acknowledged local record");}
function conflict(message="Progress conflict — local progress retained"){
 const e=new Error(message);e.status=409;return e;
}
const offline=()=>globalThis.navigator?.onLine===false;
const payloadFields=[...snapshotFields,"quizSettings","retakeOf","examName","version","mutationId"];
const payloadOf=s=>Object.fromEntries(payloadFields.filter(k=>s[k]!==undefined).map(k=>[k,s[k]]));
async function statusOf(id,owner){
 try{return await studyRequest("practice-status/"+encodeURIComponent(id),undefined,owner);}
 catch(error){
  if(error.status!==404)throw error;
  const d=await studyRequest("study",undefined,owner);
  return {progress:d.activeExams.find(p=>p.attemptId===id),record:d.history.find(p=>p.attemptId===id)};
 }
}
async function sendProgress(operation,owner){
 if(offline())throw new Error("Offline — local progress retained");
 try{
  const result=await studyRequest("practice-progress",payloadOf(operation),owner);
  if(sameLegacyShuffleAcknowledgement(result?.progress,operation))throw new Error("Backend update required — local progress retained");
  if(result?.progress?.version!==operation.version+1||!samePracticeSnapshot(result.progress,operation))throw conflict("Invalid progress acknowledgement — local progress retained");
  return result.progress;
 }catch(error){
  if(error.status!==409)throw error;
  const {progress}=await statusOf(operation.attemptId,owner);
  if(progress?.version===operation.version+1&&samePracticeSnapshot(progress,operation)&&(!progress.lastMutationId||progress.lastMutationId===operation.mutationId))return progress;
  // An upgraded server rejects the old mutation hash. Rebase only our own exact committed operation.
  // flushJournal then resends the desired snapshot at the acknowledged version with a new mutation ID.
  if(sameLegacyShuffleAcknowledgement(progress,operation))return progress;
  throw conflict();
 }
}
async function acknowledge(key,fingerprint,id,version){
 if(dataManager.acknowledgePractice){
  if(!await dataManager.acknowledgePractice(key,fingerprint,id,version))throw new Error("Could not persist progress acknowledgement");
 }else await remove(key);
}
async function flushJournal(id,owner,fingerprint){
 const key=pendingKey(fingerprint,id);
 let journal=await readRecord(key);
 if(!journal)return null;
 if(offline())throw new Error("Offline — local progress retained");
 for(let step=0;step<2;step++){
  const operation=journal.inFlight||{...payloadOf(journal),mutationId:crypto.randomUUID()};
  if(!journal.inFlight){journal={...journal,inFlight:operation};await persist(key,journal);}
  const progress=await sendProgress(operation,owner);
  if(samePracticeSnapshot(progress,journal)){
   await acknowledge(key,fingerprint,id,progress.version);
   return progress;
  }
  journal={...journal,version:progress.version,inFlight:null};
  await persist(key,journal);
 }
 throw new Error("Progress remains pending");
}
export function flushPendingPractice(id,owner=aspirantToken()){
 return attemptLock(id,owner,fingerprint=>flushJournal(id,owner,fingerprint));
}
async function stageSnapshot(id,snapshot,version,fingerprint){
 const key=pendingKey(fingerprint,id),previous=await readRecord(key);
 if(previous&&(!equal(previous.questionIds,snapshot.questionIds)||!equal(previous.optionOrders,snapshot.optionOrders)))throw conflict("Local quiz identity changed — recovery blocked");
 await persist(key,{...snapshot,version:previous?.version??version,updatedAt:Date.now(),inFlight:previous?.inFlight??null});
}
export function createProgressSync(attemptId,questionIds,initialVersion=0,optionOrders,quizSettings,retakeOf,examName){
 const owner=aspirantToken();
 let version=initialVersion,queue=Promise.resolve();
 return {save(answers,currentIndex,reviewFlags,fiftyFiftyFlags,hiddenOptions){
  const snapshot={attemptId,...(examName?{examName}:{}),...(retakeOf?{retakeOf}:{}),...(quizSettings?{quizSettings}:{}),questionIds:[...questionIds],answers:[...answers],currentIndex,...(reviewFlags?{reviewFlags:[...reviewFlags]}:{}),...(hiddenOptions?{hiddenOptions:hiddenOptions.map(v=>Array.isArray(v)?[...v]:null)}:{}),...(fiftyFiftyFlags?{fiftyFiftyFlags:[...fiftyFiftyFlags]}:{}),...(optionOrders?{optionOrders:optionOrders.map(order=>[...order])}:{})};
  const job=queue.catch(()=>{}).then(()=>attemptLock(attemptId,owner,async fingerprint=>{
   if(await readRecord(submissionKey(fingerprint,attemptId)))throw conflict("Submission already queued — local result retained");
   await stageSnapshot(attemptId,snapshot,version,fingerprint);
   const result=await flushJournal(attemptId,owner,fingerprint);
   version=result.version;return result;
  }));
  queue=job.catch(()=>{});return job;
 }};
}
export async function sessionFingerprint(value=aspirantToken()){if(!value)return null;if(isMarker(value))return value.slice(markerPrefix.length);return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,"0")).join("");}
export async function readPendingPractice(attemptId){const fingerprint=await sessionFingerprint();if(!fingerprint)return null;return readRecord(pendingKey(fingerprint,attemptId));}
export async function queuePracticeSubmission(attemptId,snapshot,owner=aspirantToken(),localResult=null){
 return attemptLock(attemptId,owner,async fingerprint=>{
  const key=submissionKey(fingerprint,attemptId),existing=await readRecord(key);
  const desired={...snapshot,attemptId};
  if(existing&&!samePracticeSnapshot(existing,desired))throw conflict("A different submission is already queued — local result retained");
  if(existing)return;
  const meta=await dataManager.getExamData("examMeta");
  const version=meta?.aspirantAttemptId===attemptId&&meta.aspirantSession===fingerprint?Math.max(snapshot.version,meta.aspirantVersion||0):snapshot.version;
  if(localResult&&dataManager.queueLocalSubmission){
   if(!await dataManager.queueLocalSubmission(key,{...desired,version},fingerprint,attemptId,localResult))throw new Error("Could not persist local submission");
  }else await persist(key,{...desired,version});
 });
}
export async function retryPracticeSubmission(attemptId,owner=aspirantToken()){
 return attemptLock(attemptId,owner,async fingerprint=>{
  const key=submissionKey(fingerprint,attemptId),snapshot=await readRecord(key);
  if(!snapshot)return null;
  if(offline())throw new Error("Offline — local submission retained");
  let {record,progress}=await statusOf(attemptId,owner);
  const finish=async confirmed=>{
   if(!sameCompleted(confirmed,snapshot))throw conflict("Completed cloud result differs — local submission retained");
   await remove(pendingKey(fingerprint,attemptId));await remove(key);return confirmed;
  };
  if(record)return finish(record);
  const journal=await readRecord(pendingKey(fingerprint,attemptId));
  if(journal){
   await stageSnapshot(attemptId,snapshot,journal.version,fingerprint);
   progress=await flushJournal(attemptId,owner,fingerprint);
  }else if(!samePracticeSnapshot(progress,snapshot)){
   const legacy=sameLegacyShuffleSnapshot(progress,snapshot);
   if(!legacy&&(progress?.version??0)!==snapshot.version)throw conflict("Submission conflict — local result retained");
   await stageSnapshot(attemptId,snapshot,legacy?progress.version:snapshot.version,fingerprint);
   progress=await flushJournal(attemptId,owner,fingerprint);
  }
  const result=await studyRequest("complete-practice",{attemptId,version:progress.version},owner);
  return finish(result.record);
 });
}
export async function archivePendingPractice(id,owner=aspirantToken()){
 return attemptLock(id,owner,async fingerprint=>{
  const key=pendingKey(fingerprint,id),journal=await readRecord(key);
  if(await readRecord(submissionKey(fingerprint,id)))throw conflict("A pending submission must be resolved before replacing progress");
  if(journal){
   await persist("aspirantConflict:"+fingerprint+":"+id+":"+crypto.randomUUID(),journal);
   await remove(key);
  }
 });
}
export function savedQuizMode(record){
 return record.mode==="mock"?"mock":record.quizSettings?.practiceMode===false?"exam":"practice";
}
export function quizSettingsForRetake(record,questionCount){
 if(record.quizSettings)return record.quizSettings;
 if(record.mode==="mock")throw new Error("Mock configuration missing.");
 // Old history did not record Practice vs timed exam. Ask instead of guessing.
 const choice=window.prompt("Original mode was not saved for this older quiz. Enter Practice or Exam to retake it:","Practice");
 if(choice===null)return null;
 const mode=choice.trim().toLowerCase();
 if(!["practice","exam"].includes(mode))throw new Error("Enter Practice or Exam.");
 const fallback=Math.max(1,Math.min(300,questionCount));
 let quizTime=fallback;
 if(mode==="exam"){
  const duration=window.prompt("Enter original exam duration in minutes (1–300):",String(fallback));
  if(duration===null)return null;
  quizTime=Number(duration);
  if(!Number.isInteger(quizTime)||quizTime<1||quizTime>300)throw new Error("Invalid exam duration.");
 }
 return {practiceMode:mode==="practice",quizTime,retryMode:false,enableDrawing:false,shuffleAnswerOptions:false};
}
export async function startHistoryRetake(recovered,owner=aspirantToken()){
 const {record,questions,fileImageMap}=recovered;
 const fingerprint=await sessionFingerprint(owner);
 if(!owner||!fingerprint||aspirantToken()!==owner)throw new Error("Session changed");
 if(!Array.isArray(questions)||!questions.length)throw new Error("Original questions are unavailable.");
 let settings,meta;
 if(record.mode==="mock"){
  const mock=record.mock;
  if(!mock||!Number.isInteger(mock.duration))throw new Error("Original mock configuration is unavailable.");
  const sections=mock.windows?.map(w=>({count:w.end-w.start,minutes:w.to-w.from}))??null;
  const {progress,serverNow}=await studyRequest("mock-start",{questionIds:questions.map(q=>q.questionId),optionOrders:questions.map(q=>q.originalOptionIndices??q.options.map((_,i)=>i)),duration:mock.duration,marks:mock.marks,penalty:mock.penalty,pattern:mock.pattern,review:mock.review,sections,shuffleQuestions:mock.shuffleQuestions,shuffleAnswerOptions:mock.shuffleAnswerOptions,sectionTiming:sections?"switchable":undefined,retakeOf:record.attemptId,examName:record.examName},owner);
  settings={practiceMode:false,quizTime:mock.duration,retryMode:false,enableDrawing:false,shuffleAnswerOptions:!!mock.shuffleAnswerOptions,shuffleQuestions:!!mock.shuffleQuestions};
  meta={examName:record.examName,startedAt:Date.now()-(serverNow-progress.startedAt),mock:{...progress.mock,attemptId:progress.attemptId,session:fingerprint,serverVersion:progress.version,deadline:progress.deadline,serverOffset:serverNow-Date.now()}};
 }else{
  settings=quizSettingsForRetake(record,questions.length);if(!settings)return false;
  meta={startedAt:Date.now(),aspirantAttemptId:crypto.randomUUID(),aspirantVersion:0,aspirantSession:fingerprint,quizSettings:settings,retakeOf:record.attemptId};
 }
 if(aspirantToken()!==owner)throw new Error("Session changed");
 for(const [key,value] of Object.entries(settings))if(!await dataManager.setUserSetting(key,value))throw new Error("Could not save quiz settings");
 for(const key of ["examAnswers","reviewMarks","retryAnswers","retryCompleted","retryQuestions","currentRetryIndex","retryStats"])await dataManager.deleteExamResults(key);
 const writes=await Promise.all([dataManager.setExamData("finalQuiz",questions),dataManager.setFileImageMap(fileImageMap||{}),dataManager.setExamData("examState",{answers:{},current:0,review:{},fiftyFiftyUsed:{}}),dataManager.setExamData("examMeta",meta)]);
 if(writes.some(v=>!v))throw new Error("Local quiz setup failed");
 return true;
}

// Best-effort server pause on page close; the Incomplete screen also pauses saved attempts.
export function pauseMockOnExit(attemptId,version,owner=aspirantToken()){
 if(!isMarker(owner)||aspirantToken()!==owner)return;
 fetch("/api/auth/mock-pause",{method:"POST",credentials:"same-origin",cache:"no-store",headers:cookieHeaders(owner),body:JSON.stringify({attemptId,version}),keepalive:true}).catch(()=>{});
}

// One completed quiz card per original quiz; every attempt is retained for review.
export function groupCompletedQuizzes(records){
 const groups=new Map();
 for(const r of records){const key=r.quizId||r.attemptId;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
 return [...groups].map(([quizId,attempts])=>{attempts.sort((a,b)=>(b.completedAt||0)-(a.completedAt||0)||String(b.attemptId).localeCompare(String(a.attemptId)));return {quizId,latest:attempts[0],attempts};});
}
