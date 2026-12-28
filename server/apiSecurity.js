import {brand} from "./brand.js";
import { createHash, timingSafeEqual } from "node:crypto";

const digest = value => createHash("sha256").update(value).digest();
export const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

// Single-process bounded fixed-window limiter. No external database.
export function rateLimit({ max, windowMs = 60000, key = req => req.ip, capacity = 10000, now = Date.now }) {
  const entries = new Map();
  let nextSweep = 0;
  return (req, res, next) => {
    const time = now();
    const identity = key(req);
    if (!identity) return next();
    if (time >= nextSweep) {
      for (const [k, v] of entries) if (v.until <= time) entries.delete(k);
      nextSweep = time + windowMs;
    }
    let entry = entries.get(identity);
    if (!entry || entry.until <= time) {
      if (!entry && entries.size >= capacity) {
        res.set("Retry-After", String(Math.ceil(windowMs / 1000)));
        return res.status(429).json({error:"Too many requests. Try again later."});
      }
      entry = {count:0,until:time+windowMs};
      entries.set(identity,entry);
    }
    if (++entry.count > max) {
      res.set("Retry-After", String(Math.max(1,Math.ceil((entry.until-time)/1000))));
      return res.status(429).json({error:"Too many requests. Try again later."});
    }
    next();
  };
}

export function requireImportAdmin(env = process.env) {
  return (req,res,next) => {
    res.set("Cache-Control","no-store");
    const secret = env.QUESTION_BANK_ADMIN_TOKEN;
    if (typeof secret !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(secret)) {
      return res.status(503).json({error:"Admin imports are disabled until securely configured."});
    }
    const match = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.get("Authorization") || "");
    if (!match || !timingSafeEqual(digest(match[1]),digest(secret))) {
      res.set("WWW-Authenticate",`Bearer realm="${brand.name} Admin"`);
      return res.status(401).json({error:"Admin authorization required."});
    }
    next();
  };
}

// Reject malformed or excessively nested JSON before business logic.
export function validateJsonBody(req,res,next) {
  if (!req.is("application/json")) return res.status(415).json({error:"Content-Type must be application/json."});
  if (!isRecord(req.body)) return res.status(400).json({error:"Expected a JSON object."});
  const stack = [[req.body,0]];
  let count = 0;
  while (stack.length) {
    const [value,depth] = stack.pop();
    if (++count > 500000 || depth > 32) return res.status(400).json({error:"JSON body is too complex."});
    if (value && typeof value === "object") {
      for (const [k,v] of Object.entries(value)) {
        if (k === "__proto__" || k === "prototype" || k === "constructor") return res.status(400).json({error:"Invalid JSON property."});
        stack.push([v,depth+1]);
        if (stack.length + count > 500000) return res.status(400).json({error:"JSON body is too complex."});
      }
    }
  }
  next();
}

export const requireFiles = (req,res,next) => Array.isArray(req.body.files) && req.body.files.length
  ? next() : res.status(400).json({error:"A non-empty files array is required."});

export function validateSelection(maxQuestions = 10000) {
  return (req,res,next) => {
    const files = req.body.files;
    let total = 0;
    if (files.length > 100) return res.status(400).json({error:"Select no more than 100 files."});
    for (const file of files) {
      if (!isRecord(file) || typeof file.filename !== "string") return res.status(400).json({error:"Invalid file selection."});
      if(file.shuffleQuestions!==undefined&&typeof file.shuffleQuestions!=="boolean")return res.status(400).json({error:"Invalid question shuffle setting."});
      if (file.mode === "range") {
        if (!Number.isSafeInteger(file.startIndex) || !Number.isSafeInteger(file.endIndex) || file.startIndex < 1 || file.endIndex < file.startIndex) return res.status(400).json({error:"Invalid question range."});
        total += file.endIndex-file.startIndex+1;
      } else if (file.mode === "difficulty") {
        if (!isRecord(file.counts) || Object.keys(file.counts).some(k=>!["0","1","2"].includes(k))) return res.status(400).json({error:"Invalid difficulty counts."});
        for (const n of Object.values(file.counts)) {
          if (!Number.isSafeInteger(n) || n < 0) return res.status(400).json({error:"Invalid question count."});
          total += n;
        }
      } else return res.status(400).json({error:"Invalid selection mode."});
      if (total > maxQuestions) return res.status(400).json({error:"Quiz selection exceeds the question limit."});
    }
    if (!total) return res.status(400).json({error:"Select at least one question."});
    next();
  };
}
