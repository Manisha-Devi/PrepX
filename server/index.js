import fs from "node:fs/promises";
import {createMonitoring} from "./monitoring.js";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createApiApp } from "./apiApp.js";
import { openStudentDatabase, privateStudentDirectory } from "./studentDatabase.js";
import { createStudentAuthRouter } from "./studentAuth.js";
import { createStudentMailer } from "./studentMailer.js";
import { createQuestionBankService } from "./questionBank.js";
import { createBackupHandler } from "./backup.js";
import {backupKey,retentionCount,scheduleBackups,privateFolder} from "./protectedBackup.js";
import {backupQuestionBank,validateQuestionBankDirectory} from "./dataProtection.js";
import {assertProductionStorage,readiness} from "./productionConfig.js";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const dataDirectory = path.join(projectRoot, "server", "data");
const bundledJsonDirectory = process.env.QUESTION_BANK_DIR || path.join(dataDirectory, "json");
const resourceDirectory = process.env.QUESTION_RESOURCE_DIR || path.join(dataDirectory, "resources");
const strict=process.env.VN_REQUIRE_PRODUCTION==="true";
if(strict)await assertProductionStorage(process.env,dataDirectory);
await fs.mkdir(bundledJsonDirectory, { recursive: true });
let bankValidated=false;
try{bankValidated=(await validateQuestionBankDirectory(bundledJsonDirectory,resourceDirectory))>0;}catch{if(strict)throw Error("Question bank validation failed");}
if(strict&&!bankValidated)throw Error("Non-empty validated question bank required");

const questionBank = createQuestionBankService({
  assetDirectory: bundledJsonDirectory,
  resourceDirectory,
});

const monitor=createMonitoring({env:process.env});
let studentRouter,studentDb,privateDir;
// Opt-in only: use a private persistent directory outside the question-bank backup tree.
if (process.env.STUDENT_DB_DIR) {
  privateDir = await privateStudentDirectory(process.env.STUDENT_DB_DIR,[dataDirectory,bundledJsonDirectory,resourceDirectory]);
  studentDb = await openStudentDatabase(privateDir,{backupDirectory:process.env.BACKUP_DIR||path.join(privateDir,"backups")});
  studentRouter = createStudentAuthRouter(studentDb, { sendMail: createStudentMailer(), lookupQuestions: questionBank.lookupQuestions });
}
// Automatic encrypted backups are opt-in through the key; never fall back to plaintext.
const key=process.env.BACKUP_ENCRYPTION_KEY;
if(key){
 try{
  backupKey(key);
  const keep=retentionCount(process.env.BACKUP_KEEP||14);
  if(!privateDir&&!process.env.BACKUP_DIR)throw Error("BACKUP_DIR required without student storage");
  const folder=process.env.BACKUP_DIR
   ? await privateStudentDirectory(process.env.BACKUP_DIR,[dataDirectory,bundledJsonDirectory,resourceDirectory,...(privateDir?[privateDir]:[])])
   : path.join(privateDir,"backups");
  if(!path.isAbsolute(process.env.BACKUP_DIR||folder))throw Error("Absolute BACKUP_DIR required");
  await privateFolder(folder);
  if(studentDb){
   if(process.env.STUDENT_AUTO_BACKUP!=="false"){monitor.configureBackup("students","pending");scheduleBackups(monitor.backupTask("students",()=>studentDb.backup({folder})),{onError:()=>{}});}
   else monitor.configureBackup("students","disabled");
  }
  if(process.env.QUESTION_AUTO_BACKUP!=="false"){monitor.configureBackup("question-bank","pending");scheduleBackups(monitor.backupTask("question-bank",()=>backupQuestionBank({dataDirectory,assetDirectory:bundledJsonDirectory,resourceDirectory,withSnapshot:questionBank.withSnapshot,folder,key,keep})),{onError:()=>{}});}
  else monitor.configureBackup("question-bank","disabled");
 }catch{if(studentDb)monitor.configureBackup("students","configuration-error");monitor.configureBackup("question-bank","configuration-error");monitor.log("backup_configuration_error");}
}else if(studentDb||process.env.BACKUP_DIR)monitor.log("backup_not_configured");


const app = createApiApp({questionBank,studentRouter,monitor,ready:()=>readiness({monitor,bankValidated,strict,release:process.env.VN_RELEASE_SHA}),backupHandler:createBackupHandler({dataDirectory,assetDirectory:bundledJsonDirectory,resourceDirectory,withSnapshot:questionBank.withSnapshot})});

const port = Number(process.env.PORT) || 5000;


const server=app.listen(port, "0.0.0.0", () => {
  monitor.log("server_started",{port});
  monitor.start(studentDb);
});

// Bound request reception; do not cancel a durable transaction after it starts.
server.requestTimeout=60000;
server.headersTimeout=15000;
server.keepAliveTimeout=5000;
