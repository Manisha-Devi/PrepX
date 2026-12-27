import fs from "node:fs/promises";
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
import {backupQuestionBank} from "./dataProtection.js";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const dataDirectory = path.join(projectRoot, "server", "data");
const bundledJsonDirectory = process.env.QUESTION_BANK_DIR || path.join(dataDirectory, "json");
const resourceDirectory = process.env.QUESTION_RESOURCE_DIR || path.join(dataDirectory, "resources");
await fs.mkdir(bundledJsonDirectory, { recursive: true });

const questionBank = createQuestionBankService({
  assetDirectory: bundledJsonDirectory,
  resourceDirectory,
});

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
  if(studentDb&&process.env.STUDENT_AUTO_BACKUP!=="false")scheduleBackups(()=>studentDb.backup({folder}),{onError:()=>console.error("Encrypted student backup failed")});
  if(process.env.QUESTION_AUTO_BACKUP!=="false")scheduleBackups(()=>backupQuestionBank({dataDirectory,assetDirectory:bundledJsonDirectory,resourceDirectory,withSnapshot:questionBank.withSnapshot,folder,key,keep}),{onError:()=>console.error("Encrypted question-bank backup failed")});
 }catch{console.error("Encrypted automatic backups not started; check backup configuration");}
}else if(studentDb||process.env.BACKUP_DIR)console.warn("Encrypted automatic backups disabled: configure BACKUP_ENCRYPTION_KEY");


const app = createApiApp({questionBank,studentRouter,backupHandler:createBackupHandler({dataDirectory,assetDirectory:bundledJsonDirectory,resourceDirectory,withSnapshot:questionBank.withSnapshot})});

const port = Number(process.env.PORT) || 5000;


const server=app.listen(port, "0.0.0.0", () => {
  console.log(
    `Quiz backend API listening on port ${port}`,
  );
});

// Bound request reception; do not cancel a durable transaction after it starts.
server.requestTimeout=60000;
server.headersTimeout=15000;
server.keepAliveTimeout=5000;
