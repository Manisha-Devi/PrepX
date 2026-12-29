import {initializeVolume,privateExclusions} from "./storageLayout.js";
import {normalizeAspirantEnv} from "./aspirantCompatibility.js";
import fs from "node:fs/promises";
import {createMonitoring} from "./monitoring.js";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createApiApp } from "./apiApp.js";
import { openAspirantDatabase, privateAspirantDirectory } from "./aspirantDatabase.js";
import { createAspirantAuthRouter } from "./aspirantAuth.js";
import { createAspirantMailer } from "./aspirantMailer.js";
import { createQuestionBankService } from "./questionBank.js";
import { createBackupHandler } from "./backup.js";
import {backupKey,retentionCount,scheduleBackups,privateFolder} from "./protectedBackup.js";
import {backupQuestionBank,validateQuestionBankDirectory} from "./dataProtection.js";
import {assertProductionStorage,readiness} from "./productionConfig.js";

const env=normalizeAspirantEnv(process.env);
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const dataDirectory = path.join(projectRoot, "server", "data");
const bundledJsonDirectory = env.QUESTION_BANK_DIR || path.join(dataDirectory, "json");
const resourceDirectory = env.QUESTION_RESOURCE_DIR || path.join(dataDirectory, "resources");
const recordStartup=await initializeVolume(env,dataDirectory,path.join(projectRoot,"prepx-seed"));
const strict=env.VN_REQUIRE_PRODUCTION==="true";
if(strict)await assertProductionStorage(env,dataDirectory);
await fs.mkdir(bundledJsonDirectory, { recursive: true });
let bankValidated=false;
try{bankValidated=(await validateQuestionBankDirectory(bundledJsonDirectory,resourceDirectory))>0;}catch{if(strict)throw Error("Question bank validation failed");}
if(strict&&!bankValidated)throw Error("Non-empty validated question bank required");

const questionBank = createQuestionBankService({
  assetDirectory: bundledJsonDirectory,
  resourceDirectory,
});

if(recordStartup && !bankValidated)throw Error("Invalid volume bank");
const monitor=createMonitoring({env});
let aspirantRouter,aspirantDb,privateDir;
// Opt-in only: use a private persistent directory outside the question-bank backup tree.
if (env.ASPIRANT_DB_DIR) {
  privateDir = await privateAspirantDirectory(env.ASPIRANT_DB_DIR,privateExclusions(dataDirectory,env.ASPIRANT_DB_DIR,"aspirants",bundledJsonDirectory,resourceDirectory));
  aspirantDb = await openAspirantDatabase(privateDir,{backupDirectory:env.BACKUP_DIR||path.join(privateDir,"backups")});
  aspirantRouter = createAspirantAuthRouter(aspirantDb, { sendMail: createAspirantMailer(env), lookupQuestions: questionBank.lookupQuestions });
}
// Automatic encrypted backups are opt-in through the key; never fall back to plaintext.
if(recordStartup)await recordStartup();
const key=env.BACKUP_ENCRYPTION_KEY;
if(recordStartup)backupKey(key);
if(key){
 try{
  backupKey(key);
  const keep=retentionCount(env.BACKUP_KEEP||14);
  if(!privateDir&&!env.BACKUP_DIR)throw Error("BACKUP_DIR required without aspirant storage");
  const folder=env.BACKUP_DIR
   ? await privateAspirantDirectory(env.BACKUP_DIR,[...privateExclusions(dataDirectory,env.BACKUP_DIR,"backups",bundledJsonDirectory,resourceDirectory),...(privateDir?[privateDir]:[])])
   : path.join(privateDir,"backups");
  if(!path.isAbsolute(env.BACKUP_DIR||folder))throw Error("Absolute BACKUP_DIR required");
  await privateFolder(folder);
  const split=folder===path.join(dataDirectory,"backups");
  const aspirantFolder=split?path.join(folder,"aspirants"):folder;
  const questionFolder=split?path.join(folder,"question-bank"):folder;
  if(aspirantDb){
   if(env.ASPIRANT_AUTO_BACKUP!=="false"){monitor.configureBackup("aspirants","pending");scheduleBackups(monitor.backupTask("aspirants",()=>aspirantDb.backup({folder:aspirantFolder})),{onError:()=>{}});}
   else monitor.configureBackup("aspirants","disabled");
  }
  if(env.QUESTION_AUTO_BACKUP!=="false"){monitor.configureBackup("question-bank","pending");scheduleBackups(monitor.backupTask("question-bank",()=>backupQuestionBank({dataDirectory,assetDirectory:bundledJsonDirectory,resourceDirectory,withSnapshot:questionBank.withSnapshot,folder:questionFolder,key,keep})),{onError:()=>{}});}
  else monitor.configureBackup("question-bank","disabled");
 }catch(error){if(recordStartup)throw error;if(aspirantDb)monitor.configureBackup("aspirants","configuration-error");monitor.configureBackup("question-bank","configuration-error");monitor.log("backup_configuration_error");}
}else if(aspirantDb||env.BACKUP_DIR)monitor.log("backup_not_configured");


const app = createApiApp({aspirantDb,privateDir,questionBank,aspirantRouter,monitor,ready:()=>readiness({monitor,bankValidated,strict,release:env.VN_RELEASE_SHA}),backupHandler:createBackupHandler({dataDirectory,assetDirectory:bundledJsonDirectory,resourceDirectory,withSnapshot:questionBank.withSnapshot})});

const port = Number(env.PORT) || 5000;


const server=app.listen(port, "0.0.0.0", () => {
  monitor.log("server_started",{port});
  monitor.start(aspirantDb);
});

// Bound request reception; do not cancel a durable transaction after it starts.
server.requestTimeout=60000;
server.headersTimeout=15000;
server.keepAliveTimeout=5000;
