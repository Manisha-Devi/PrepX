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

let studentRouter;
// Opt-in only: use a private persistent directory outside the question-bank backup tree.
if (process.env.STUDENT_DB_DIR) {
  const privateDir = await privateStudentDirectory(process.env.STUDENT_DB_DIR,[dataDirectory,bundledJsonDirectory,resourceDirectory]);
  const studentDb = await openStudentDatabase(privateDir);
  studentRouter = createStudentAuthRouter(studentDb, { sendMail: createStudentMailer(), lookupQuestions: questionBank.lookupQuestions });
  if (process.env.STUDENT_AUTO_BACKUP === "true") {
    const backup = () => studentDb.backup().catch(() => console.error("Student backup failed"));
    await backup();
    setInterval(backup, 86400000).unref();
  }
}

const app = createApiApp({questionBank,studentRouter,backupHandler:createBackupHandler({dataDirectory,assetDirectory:bundledJsonDirectory,resourceDirectory,withSnapshot:questionBank.withSnapshot})});

const port = Number(process.env.PORT) || 5000;


app.listen(port, "0.0.0.0", () => {
  console.log(
    `Quiz backend API listening on port ${port}`,
  );
});
