import {adminRouter,publicCatalog} from "./panel.js";
import express from "express";
import {createMonitoring,monitoringAdmin} from "./monitoring.js";
import {sendPublicJson} from "./apiPerformance.js";
import {rateLimit,requireImportAdmin,validateJsonBody,requireFiles,validateSelection} from "./apiSecurity.js";

export function createApiApp({aspirantDb,privateDir,questionBank,aspirantRouter,backupHandler,env=process.env,maxSelection=10000,ready=()=>({ok:false,release:null}),monitor=createMonitoring({env})}) {
  const app = express();
  app.use((req,res,next)=>req.path.startsWith("/api/")?monitor.middleware(req,res,next):next());
  const hops = env.TRUST_PROXY_HOPS;
  if (hops !== undefined && hops !== "") {
    if (!/^[1-5]$/.test(hops)) throw new Error("TRUST_PROXY_HOPS must be an integer from 1 to 5");
    app.set("trust proxy",Number(hops));
  }
  const generalLimit=rateLimit({max:600});
  const publicLimit=rateLimit({max:120});
  const adminLimit=rateLimit({max:20});
  const backupLimit=rateLimit({max:20});
  const admin=requireImportAdmin(env);
  const normalJson=express.json({limit:"1mb"});
  const importJson=express.json({limit:"15mb"});
  app.use("/api",(_req,res,next)=>{res.set({"X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; base-uri 'none'","Permissions-Policy":"camera=(), microphone=(), geolocation=()"});next();});
  app.disable("x-powered-by");
  app.disable("etag"); // Only explicitly public content receives validators.
  app.use("/api",(_req,res,next)=>{res.set("Cache-Control","no-store");next();});
  const allowedOrigins = new Set((env.CORS_ORIGINS || "")
    .split(",").map(value => value.trim()).filter(Boolean));
  app.use("/api", (request, response, next) => {
    const origin = request.get("Origin");
    response.vary("Origin");
    if (origin && allowedOrigins.has(origin)) {
      response.set("Access-Control-Allow-Origin", origin);
      response.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      response.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      response.set("Access-Control-Expose-Headers","X-Request-ID");
      if (request.method === "OPTIONS") return response.sendStatus(204);
    } else if (origin && request.method === "OPTIONS") {
      return response.sendStatus(403);
    }
    next();
  });
  app.use("/api",generalLimit);
  if(aspirantDb)app.use("/api/panel",adminRouter({db:aspirantDb,privateDir,bank:questionBank,env}));
  app.get("/api/admin/monitor",rateLimit({max:20}),monitoringAdmin(env),(_req,res)=>res.json(monitor.snapshot()));
  
  if (aspirantRouter) app.use("/api/auth",normalJson,(req,res,next)=>req.method==="POST"?validateJsonBody(req,res,next):next(),aspirantRouter);
  
  app.get("/api/health", (_request, response) => {
    response.set("Cache-Control", "no-store");
    response.json({ ok: true, questionBankSchema: 2 });
  });
  
  app.get("/api/ready",publicLimit,(_req,res)=>{const result=ready();res.status(result.ok?200:503).json(result);});
  app.get("/api/backup/download", backupLimit, backupHandler);
  
  app.get("/api/question-bank", publicLimit, async (_request, response) => {
    await sendPublicJson(_request,response,{schemaVersion:2,...publicCatalog(await questionBank.listFiles(),await aspirantDb?.catalog())},{revalidate:true});
  });
  
  app.post("/api/question-bank/import-bundled", adminLimit, admin, async (_request, response) => {
    const result = await questionBank.importBundledFiles();
    if (result.imported === 0 && result.errors.length > 0) {
      response.status(422).json(result);
      return;
    }
    response.json(result);
  });
  
  app.post("/api/question-bank/import", adminLimit, admin, importJson, validateJsonBody, requireFiles, async (request, response) => {
    const result = await questionBank.importUploadedFiles(request.body?.files);
    if (result.imported === 0 && result.errors.length > 0) {
      response.status(422).json(result);
      return;
    }
    response.json(result);
  });
  
  app.post("/api/question-bank/select", publicLimit, normalJson, validateJsonBody, requireFiles, validateSelection(maxSelection), async (request, response) => {
    const catalog=await aspirantDb?.catalog();
    if(catalog?.hidden?.length||catalog?.disabled?.length){
      const allowed=new Set(publicCatalog(await questionBank.listFiles(),catalog).files.map(f=>f.filename));
      if(request.body.files.some(f=>!allowed.has(String(f.filename).replace(/\.json$/i,"").trim())))return response.status(403).json({error:"Topic unavailable."});
    }
    const result = await questionBank.selectQuestions(request.body?.files);
    await sendPublicJson(request,response,result);
  });
  
  app.use((error, _request, response, next) => {
    if (!error.status || error.status >= 500) monitor.applicationError(_request);
    if (response.headersSent) {
      next(error);
      return;
    }
    const status = Number.isInteger(error.status) ? error.status : 500;
    response.status(status).json({
      error: status >= 500 ? "Server request failed." : error.type === "entity.parse.failed" ? "Malformed JSON." : error.type === "entity.too.large" ? "Request body too large." : error.message,
    });
  });
  
  
  return app;
}
