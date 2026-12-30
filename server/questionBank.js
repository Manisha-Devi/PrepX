import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import {atomicPrivateWrite,readRegular} from "./protectedBackup.js";
import {createImageCache} from "./imageCache.js";

const supportedImageTypes = {
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

const badRequest = (message) => {
  const error = new Error(message);
  error.status = 400;
  return error;
};

export function normalizeFilename(filename) {
  if (typeof filename !== "string") {
    throw badRequest("Each file needs a filename.");
  }

  if (/[\\/]/.test(filename) || Buffer.byteLength(filename.trim(),"utf8") > 240) throw badRequest("Invalid JSON filename.");
  const basename = filename.trim();
  const normalized = basename.replace(/\.json$/i, "").trim();
  const containsControlCharacter = [...normalized].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });

  if (
    !normalized ||
    normalized === "." ||
    normalized === ".." ||
    containsControlCharacter ||
    /[<>:"/\\|?*]/.test(normalized)
  ) {
    throw badRequest(`Invalid JSON filename: ${filename}`);
  }

  return normalized;
}

export function validateQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    return ["The JSON file must contain a non-empty array of questions."];
  }

  const errors = [];

  questions.forEach((question, index) => {
    const prefix = `Question ${index + 1}`;

    if (
      !question ||
      typeof question.question !== "string" ||
      question.question.trim() === "" || question.question.length > 100000
    ) {
      errors.push(`${prefix}: missing question text.`);
    }

    if (
      !Array.isArray(question?.options) ||
      question.options.length < 2 ||
      question.options.length > 6 || !question.options.every(option => typeof option === "string" && option.length <= 100000)
    ) {
      errors.push(`${prefix}: must have 2–6 options.`);
    } else if (
      !Number.isInteger(question.answer) ||
      question.answer < 0 ||
      question.answer >= question.options.length
    ) {
      errors.push(`${prefix}: answer must point to an existing option.`);
    }

    if (question?.explanation != null && (typeof question.explanation !== "string" || question.explanation.length > 100000)) errors.push(`${prefix}: invalid explanation.`);
    if (![0, 1, 2].includes(question?.level)) {
      errors.push(`${prefix}: level must be 0, 1, or 2.`);
    }
  });

  return errors;
}

export function getLevelCounts(questions) {
  return questions.reduce(
    (counts, question) => {
      if ([0, 1, 2].includes(question?.level)) {
        counts[question.level] += 1;
      }
      return counts;
    },
    { 0: 0, 1: 0, 2: 0 },
  );
}

function shuffle(items) {
  const shuffled = [...items];

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [
      shuffled[swapIndex],
      shuffled[index],
    ];
  }

  return shuffled;
}

async function getImageCount(assetDirectory, filename) {
  try {
    const entries = await fs.readdir(path.join(assetDirectory, filename), {
      withFileTypes: true,
    });
    return entries.filter(
      (entry) =>
        entry.isFile() &&
        Object.hasOwn(supportedImageTypes, path.extname(entry.name).toLowerCase()),
    ).length;
  } catch (error) {
    if (error.code === "ENOENT") return 0;
    throw error;
  }
}

async function getImagesForQuestions(assetDirectory, filename, questions, imageCache) {
  const referencedNames = new Set();
  const imageTagPattern = /<img\b[^>]*\bid=['"]([^'"]+)['"][^>]*>/gi;

  for (const question of questions) {
    const textValues = [
      question.question,
      question.explanation,
      ...(Array.isArray(question.options) ? question.options : []),
    ];

    for (const text of textValues) {
      if (typeof text !== "string") continue;
      for (const match of text.matchAll(imageTagPattern)) {
        referencedNames.add(path.basename(match[1].trim()));
      }
    }
  }

  if (referencedNames.size === 0) return [];

  let imageFiles;
  try {
    const folder=path.join(assetDirectory,filename);
    const stat=await fs.lstat(folder);
    if(!stat.isDirectory()||stat.isSymbolicLink())throw Error("Unsafe image resource directory");
    imageFiles=(await fs.readdir(folder,{withFileTypes:true})).filter(e=>e.isFile()).map(e=>e.name);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const images = [];
  const available = imageFiles.filter((imageName) =>
    Object.hasOwn(supportedImageTypes, path.extname(imageName).toLowerCase()),
  );

  for (const reference of referencedNames) {
    const referenceStem = path.parse(reference).name.toLowerCase();
    // Exact extension wins; a WebP or other same-stem file remains a legacy fallback.
    const match=available.find(name=>name.toLowerCase()===reference.toLowerCase())||
      available.find(name=>path.parse(name).name.toLowerCase()===referenceStem);

    if (!match) continue;

    const mimeType=supportedImageTypes[path.extname(match).toLowerCase()];
    const data=await imageCache.read(path.join(assetDirectory,filename,match),mimeType);
    if(!images.some(image=>image.name===match))images.push({name:match,data});
  }

  return images;
}

// Identity is assigned before selection/shuffling, never from quiz position.
// Exact duplicate questions receive distinct occurrence suffixes.
export function assignQuestionIds(questions, bankKey, previous = []) {
  const fingerprint = q => crypto.createHash("sha256").update(JSON.stringify([
    q.question, q.options, q.answer
  ])).digest("hex");
  const prefix = crypto.createHash("sha256").update(bankKey).digest("hex");
  const old = new Map();
  for (const q of previous) {
    const key = fingerprint(q);
    if (!old.has(key)) old.set(key, []);
    if (typeof q.questionId === "string") old.get(key).push(q.questionId);
  }
  const used = new Set();
  return questions.map(q => {
    const key = fingerprint(q);
    let questionId = old.get(key)?.shift();
    if (!questionId || used.has(questionId)) {
      let n = 1;
      do { questionId = prefix + "-" + key + "-" + n++; } while (used.has(questionId));
    }
    used.add(questionId);
    return { ...q, questionId };
  });
}

export function createQuestionBankService({ assetDirectory, resourceDirectory = assetDirectory, cacheBytes=16*1024*1024, cacheQuestions=25000, cacheFiles=128, imageCacheBytes=8*1024*1024, imageCacheEntries=128 }){
  const imageCache=createImageCache({maxBytes:imageCacheBytes,maxEntries:imageCacheEntries});
  if(![cacheBytes,cacheQuestions,cacheFiles].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error("Invalid question cache limits");
  const cache=new Map();
  let cachedBytes=0,cachedQuestions=0;
  const stats={hits:0,misses:0,parses:0,evictions:0};
  const signature=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(":");
  function evict(filename){
    const item=cache.get(filename);
    if(item){cachedBytes-=item.bytes;cachedQuestions-=item.bank.questions.length;cache.delete(filename);}
  }
  function clearRemoved(entries){
    const current=new Set(entries.filter(e=>e.isFile()&&e.name.endsWith(".json")).map(e=>e.name.slice(0,-5)));
    for(const filename of cache.keys())if(!current.has(filename))evict(filename);
  }
  function remember(filename,entry){
    evict(filename);
    if(!cacheFiles||entry.bytes>cacheBytes||entry.bank.questions.length>cacheQuestions)return;
    while(cache.size&&(cache.size>=cacheFiles||cachedBytes+entry.bytes>cacheBytes||cachedQuestions+entry.bank.questions.length>cacheQuestions)){
      evict(cache.keys().next().value);stats.evictions++;
    }
    cache.set(filename,entry);cachedBytes+=entry.bytes;cachedQuestions+=entry.bank.questions.length;
  }
  let writeQueue = Promise.resolve();
  const counterPath = path.join(assetDirectory, ".serial-counter");
  const defaultExams = ["JKSSB JA", "JKSSB Constable", "JKSSB FAA"];
  const validId = /^JSON\/\d{4}\/(0[1-9]|1[0-2])\/\d{4,}$/;
  const atomicWrite = (target,value) => atomicPrivateWrite(target,Buffer.from(JSON.stringify(value,null,2)+"\n"));
  const allocateId = async () => {
    const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).formatToParts(new Date());
    const prefix = "JSON/" + month.find(p => p.type === "year").value + "/" + month.find(p => p.type === "month").value + "/";
    let counters = {};
    try { counters = JSON.parse(await fs.readFile(counterPath, "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    let serial = counters[prefix] || 0;
    for (const entry of await fs.readdir(assetDirectory, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const bank=await readFile(normalizeFilename(entry.name));
      const id=bank.metadata?.id;
      if (typeof id === "string" && validId.test(id) && id.startsWith(prefix)) serial = Math.max(serial, Number(id.split("/").pop()));
    }
    counters[prefix] = ++serial;
    await atomicWrite(counterPath, counters);
    return prefix + String(serial).padStart(4, "0");
  };

  const readFile = async (filename) => {
    const location = path.join(assetDirectory, filename + ".json");
    const stat=await fs.lstat(location,{bigint:true}).catch(error=>{evict(filename);throw error;});
    if(!stat.isFile()||stat.nlink!==1n){evict(filename);throw badRequest("Not a regular JSON file.");}
    const version=signature(stat),cached=cache.get(filename);
    if(cached?.version===version){stats.hits++;cache.delete(filename);cache.set(filename,cached);return cached.bank;}
    evict(filename);stats.misses++;
    const bytes=await readRegular(location);
    // Do not cache a partial/replaced file if an external writer changed it mid-read.
    const after=await fs.lstat(location,{bigint:true});
    if(signature(after)!==version||!after.isFile()||after.nlink!==1n)throw badRequest("Question file changed during read. Retry.");
    const data=JSON.parse(bytes.toString("utf8"));stats.parses++;
    const questions = Array.isArray(data) ? data : data.questions;
    const metadata = Array.isArray(data) ? null : data.metadata;
    if (metadata && (!validId.test(metadata.id) || metadata.resources !== metadata.id.replaceAll("/", ""))) throw badRequest("Invalid bank ID or resource folder.");
    const errors = validateQuestions(questions);
    if (errors.length) throw badRequest(errors.slice(0, 8).join("; "));
    const assigned=assignQuestionIds(questions,metadata?.id||filename,questions);
    const byId=new Map(),byLevel=[[],[],[]];
    for(const question of assigned){
      byId.set(question.questionId,byId.has(question.questionId)?null:question);
      byLevel[question.level].push(question);
    }
    const bank={filename,questions:assigned,metadata,updatedAt:stat.mtime.toISOString(),byId,byLevel,levelCounts:{0:byLevel[0].length,1:byLevel[1].length,2:byLevel[2].length}};
    remember(filename,{version,bytes:bytes.length,bank});
    return bank;
  };

  const persistFiles = (files,guard,rename) => {
    const write = writeQueue.then(async () => {
      for (const file of files) {
        const target = path.join(assetDirectory, file.filename + ".json");
        const sourceName=rename ? normalizeFilename(rename.from) : file.filename;
        const source=path.join(assetDirectory,sourceName+".json");
        if(rename){
          const exists=await fs.lstat(target).catch(e=>{if(e.code!=="ENOENT")throw e;});
          if(exists)throw Object.assign(badRequest("That file name already exists."),{status:409});
        }
        let previous;
        try { previous = await readFile(sourceName); }
        catch (error) { if (error.code !== "ENOENT") throw error; }
        if(guard)await guard(previous);
        const id = previous?.metadata?.id || await allocateId();
        const input = file.metadata || {};
        const old = previous?.metadata || {};
        const metadata = {
          id,
          title: input.title ?? old.title ?? file.filename,
          description: input.description ?? old.description ?? "",
          index: input.index ?? old.index ?? [],
          exams: input.exams ?? old.exams ?? defaultExams,
          language: input.language ?? old.language ?? "English",
          resources: id.replaceAll("/", ""),
        };
        if (!Array.isArray(metadata.index) || !metadata.index.every(x => typeof x === "string") || !Array.isArray(metadata.exams) || !metadata.exams.every(x => typeof x === "string") || !["title","description","language"].every(k => typeof metadata[k] === "string")) throw badRequest("Invalid metadata.");
        const value={metadata,questions:assignQuestionIds(file.questions,id,previous?.questions||[])};
        const oldResources=path.join(resourceDirectory,sourceName);
        const newResources=path.join(resourceDirectory,metadata.resources);
        const original=rename?await readRegular(source):null;
        let movedResources=false,movedFile=false,written=false;
        const writeBank=async()=>{
          if(previous&&!previous.metadata&&oldResources!==newResources){
            try { await fs.rename(oldResources,newResources);movedResources=true; }
            catch(error){if(error.code!=="ENOENT")throw error;}
          }
          if(rename){await fs.rename(source,target);movedFile=true;}
          await atomicWrite(target,value);
          written=true;
        };
        try{
          if(rename)await rename.commit(writeBank);
          else await writeBank();
        }catch(error){
          if(movedFile){
            if(written)await atomicPrivateWrite(target,original);
            await fs.rename(target,source);
          }
          if(movedResources)await fs.rename(newResources,oldResources);
          throw error;
        }
        evict(sourceName);
        evict(file.filename);imageCache.clear();
      }
    });
    writeQueue = write.catch(() => {});
    return write;
  };

  const listFiles = async () => {
    const entries = await fs.readdir(assetDirectory, { withFileTypes: true });
    clearRemoved(entries);
    const files=[];
    for(const entry of entries){
      if(!entry.isFile()||!entry.name.endsWith(".json"))continue;
      let file;
      try{file=await readFile(normalizeFilename(entry.name));}
      catch(error){console.warn(JSON.stringify({timestamp:new Date().toISOString(),event:"question_bank_invalid_file"}));continue;}
      files.push({filename:file.filename,questionCount:file.questions.length,levelCounts:{...file.levelCounts},
        metadata:structuredClone(file.metadata),imageCount:await getImageCount(resourceDirectory,file.metadata?.resources||file.filename),updatedAt:file.updatedAt});
    }

    return files.sort((a, b) =>
      a.filename.localeCompare(b.filename, undefined, { sensitivity: "base" }),
    );
  };

  const importBundledFiles = async () => {
    const entries = await fs.readdir(assetDirectory, { withFileTypes: true });
    const jsonFiles = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .sort((a, b) => a.name.localeCompare(b.name));

    const imported = [];
    const errors = [];

    for (const entry of jsonFiles) {
      try {
        const filename = normalizeFilename(entry.name);
        const content = await fs.readFile(
          path.join(assetDirectory, entry.name),
          "utf8",
        );
        const data = JSON.parse(content);
        const questions = Array.isArray(data) ? data : data.questions;
        const validationErrors = validateQuestions(questions);

        if (validationErrors.length > 0) {
          errors.push({
            filename: entry.name,
            errors: validationErrors.slice(0, 8),
          });
          continue;
        }

        imported.push({ filename, questions });
      } catch (error) {
        errors.push({ filename: entry.name, errors: [error.message] });
      }
    }

    // Files are already in the live directory; sync only validates them.

    return {
      imported: imported.length,
      errors,
      files: await listFiles(),
    };
  };

  const importUploadedFiles = async (files,guard,rename) => {
    if (!Array.isArray(files) || files.length === 0) {
      throw badRequest("Choose at least one JSON file to import.");
    }
    if (files.length > 20) {
      throw badRequest("Import up to 20 JSON files at a time.");
    }

    const imported = [];
    const errors = [];
    const seen = new Set();

    for (const file of files) {
      try {
        const filename = normalizeFilename(file?.filename);
        if (seen.has(filename)) throw badRequest("Duplicate filename in import.");
        seen.add(filename);
        const payload = file?.questions;
        const questions = Array.isArray(payload) ? payload : payload?.questions;
        const validationErrors = validateQuestions(questions);

        if (validationErrors.length > 0) {
          errors.push({
            filename,
            errors: validationErrors.slice(0, 8),
          });
          continue;
        }

        const metadata = file.metadata ?? payload?.metadata;
        if (metadata != null && (typeof metadata !== "object" || Array.isArray(metadata))) throw badRequest("Invalid metadata.");
        if (metadata) {
          for (const key of ["title","description","language"]) if (metadata[key] != null && (typeof metadata[key] !== "string" || metadata[key].length > 10000)) throw badRequest("Invalid metadata.");
          for (const key of ["index","exams"]) if (metadata[key] != null && (!Array.isArray(metadata[key]) || metadata[key].length > 100 || !metadata[key].every(x=>typeof x==="string" && x.length <= 500))) throw badRequest("Invalid metadata.");
        }
        imported.push({ filename, questions, metadata });
      } catch (error) {
        errors.push({
          filename: file?.filename || "Unknown file",
          errors: [error.message],
        });
      }
    }

    if (imported.length > 0) await persistFiles(imported,guard,rename);

    return {
      imported: imported.length,
      errors,
      files: await listFiles(),
    };
  };

  const selectQuestions = async (fileSelections) => {
    if (!Array.isArray(fileSelections) || fileSelections.length === 0) {
      throw badRequest("Select at least one question file.");
    }
    if (fileSelections.length > 100) {
      throw badRequest("Select no more than 100 files for one quiz.");
    }

    const selectedQuestions = [];
    const fileImageMap = {};
    const seenFiles = new Set();

    for (const selection of fileSelections) {
      const filename = normalizeFilename(selection?.filename);
      if (seenFiles.has(filename)) {
        throw badRequest(`The file ${filename} is selected more than once.`);
      }
      seenFiles.add(filename);

      let bankFile;
      try { bankFile = await readFile(filename); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (!bankFile) {
        throw badRequest(
          `The server question file "${filename}" was not found. Refresh the server list and try again.`,
        );
      }

      let sectionQuestions = [];
      if(selection.shuffleQuestions!==undefined&&typeof selection.shuffleQuestions!=="boolean")throw badRequest("Invalid question shuffle setting.");
      const shuffleQuestions=selection.shuffleQuestions??(selection.mode==="difficulty");

      if (selection.mode === "range") {
        const { startIndex, endIndex } = selection;
        if (
          !Number.isInteger(startIndex) ||
          !Number.isInteger(endIndex) ||
          startIndex < 1 ||
          endIndex < startIndex ||
          endIndex > bankFile.questions.length
        ) {
          throw badRequest(`The question range for "${filename}" is invalid.`);
        }

        sectionQuestions = bankFile.questions.slice(startIndex - 1, endIndex);
      } else if (selection.mode === "difficulty") {
        const counts = selection.counts || {};
        const levelCounts = bankFile.levelCounts;

        for (const level of [0, 1, 2]) {
          const count = counts[level] ?? counts[String(level)] ?? 0;
          if (
            !Number.isInteger(count) ||
            count < 0 ||
            count > levelCounts[level]
          ) {
            throw badRequest(
              `The selected question count for level ${level} in "${filename}" is invalid.`,
            );
          }

          if(count===0)continue;
          // Partial Fisher–Yates sampling keeps the same uniform no-replacement distribution.
          const candidates=bankFile.byLevel[level].slice();
          for(let i=0;i<count;i++){
            const j=i+Math.floor(Math.random()*(candidates.length-i));
            [candidates[i],candidates[j]]=[candidates[j],candidates[i]];
            sectionQuestions.push(candidates[i]);
          }
        }

      } else {
        throw badRequest(`The selection mode for "${filename}" is invalid.`);
      }

      if(selection.mode==="difficulty"){
        const picked=new Set(sectionQuestions);
        sectionQuestions=bankFile.questions.filter(q=>picked.has(q));
      }
      if(shuffleQuestions){
        const reordered=shuffle(sectionQuestions);
        if(selection.shuffleQuestions===true&&reordered.length>1&&reordered.every((q,i)=>q===sectionQuestions[i]))reordered.push(reordered.shift());
        sectionQuestions=reordered;
      }
      const sectionQuestionsWithName=sectionQuestions.map(question=>({...structuredClone(question),section:filename}));
      selectedQuestions.push(...sectionQuestionsWithName);

      const images = await getImagesForQuestions(
        resourceDirectory,
        bankFile.metadata?.resources || filename,
        sectionQuestions,imageCache,
      );
      if (images.length > 0) fileImageMap[`${filename}.json`] = images;
    }

    if (selectedQuestions.length === 0) {
      throw badRequest("Select at least one question before starting the quiz.");
    }

    return {
      questions: selectedQuestions,
      fileImageMap,
      selectedCount: selectedQuestions.length,
    };
  };

  const withSnapshot = (operation) => {
    const pending = writeQueue.then(operation);
    writeQueue = pending.catch(() => {});
    return pending;
  };

  const lookupQuestions = (ids,includeImages=false) => withSnapshot(async()=>{
    const wanted=new Set(ids), found=new Map(), ambiguous=new Set(), fileImageMap={};
    const entries=await fs.readdir(assetDirectory,{withFileTypes:true});clearRemoved(entries);
    for(const entry of entries){
      if(!entry.isFile()||!entry.name.endsWith(".json"))continue;
      let bank;
      try{bank=await readFile(normalizeFilename(entry.name));}catch{continue;}
      const filename=normalizeFilename(entry.name);
      const matched=[];
      for(const id of (wanted.size<=bank.byId.size?wanted:bank.byId.keys())){
        if(!wanted.has(id)||!bank.byId.has(id))continue;
        const q=bank.byId.get(id);
        if(!q||found.has(id))ambiguous.add(id);
        if(q){found.set(id,{...structuredClone(q),section:filename});matched.push(q);}
      }
      if(includeImages){const images=await getImagesForQuestions(resourceDirectory,bank.metadata?.resources||filename,matched,imageCache);if(images.length)fileImageMap[filename+'.json']=images;}
    }
    const questions=ids.map(id=>ambiguous.has(id)?null:found.get(id)||null);
    return includeImages?{questions,fileImageMap}:questions;
  });

  return {
    adminRead:name=>withSnapshot(async()=>{const {metadata,questions,updatedAt}=await readFile(normalizeFilename(name));return {metadata,questions,updatedAt};}),
    lookupQuestions,
    withSnapshot,
    importBundledFiles,
    importUploadedFiles,
    listFiles:()=>withSnapshot(listFiles),
    selectQuestions:selections=>withSnapshot(()=>selectQuestions(selections)),
    imageCacheStats:()=>imageCache.stats(),
    cacheStats:()=>({...stats,files:cache.size,sourceBytes:cachedBytes,questions:cachedQuestions}),
  };
}
