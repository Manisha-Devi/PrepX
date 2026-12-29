import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveAspirantFiles, aspirantFiles, normalizeAspirantEnv } from "../server/aspirantCompatibility.js";
import { decodeAspirantData } from "../server/aspirantDatabase.js";
import { safeEntry, readRegular, MAX_BACKUP_BYTES } from "../server/protectedBackup.js";

// Run offline. Never remove or overwrite an existing database or archive.
export async function migrate(root, apply = false) {
  if (!path.isAbsolute(root) || await fs.realpath(root) !== root) throw Error("Use a real absolute storage root");
  const source = path.join(root, "vidyaneer-students");
  const archives = path.join(root, "vidyaneer-backups");
  const db = path.join(root, "prepx-aspirants");
  const backups = path.join(root, "prepx-backups");
  if (!await safeEntry(source, true)) throw Error("Missing source directory");
  if (await safeEntry(db,true) || await safeEntry(backups,true)) throw Error("Destination exists, inspect before proceeding");
  const {filename,marker,existing} = await resolveAspirantFiles(source);
  if (!existing) throw Error("Missing source database");
  const bytes = await readRegular(filename);
  const data = decodeAspirantData(bytes);
  const allowed = [path.basename(filename),path.basename(marker)];
  if ((await fs.readdir(source)).some(name=>!allowed.includes(name))) throw Error("Unexpected source entries, inspect before migrating");
  const files = await safeEntry(archives,true) ? await fs.readdir(archives) : [];
  for (const name of files) {
    if (!await safeEntry(path.join(archives,name))) throw Error("Missing archive");
  }
  const summary = {aspirants:Object.keys(data.users).length, archives:files.length, db, backups};
  if (!apply) return summary;
  async function copyVerified(target,content) {
    await fs.writeFile(target,content,{flag:"wx",mode:0o600,flush:true});
    if (!(await readRegular(target,MAX_BACKUP_BYTES+128)).equals(content)) throw Error("Copy verification failed");
  }
  await fs.mkdir(backups,{mode:0o700});
  for (const name of files) {
    await copyVerified(path.join(backups,name),await readRegular(path.join(archives,name),MAX_BACKUP_BYTES+128));
  }
  if (!(await readRegular(filename)).equals(bytes)) throw Error("Database changed during copy");
  await fs.mkdir(db,{mode:0o700});
  await copyVerified(path.join(db,aspirantFiles.marker),Buffer.from("schema=1\n"));
  await copyVerified(path.join(db,aspirantFiles.db),bytes);
  return summary;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = normalizeAspirantEnv(process.env);
  const root = process.argv[2] || "/tmp";
  const apply = process.argv[3] === "--apply-offline";
  if (env.ASPIRANT_DB_DIR && env.ASPIRANT_DB_DIR !== path.join(root,"vidyaneer-students")) throw Error("Check configured source database");
  if (env.BACKUP_DIR && env.BACKUP_DIR !== path.join(root,"vidyaneer-backups")) throw Error("Check configured backup location");
  console.log(apply ? "Verified copy" : "Preview only",await migrate(root,apply));
}
