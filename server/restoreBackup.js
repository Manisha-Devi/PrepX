import {restoreEncryptedBackup} from "./dataProtection.js";
const [kind,source,destination]=process.argv.slice(2);
try{
 if(!kind||!source||!destination)throw Error("Usage: node server/restoreBackup.js aspirants|question-bank /absolute/backup.vnbak /absolute/new-directory");
 await restoreEncryptedBackup({kind,source,destination,key:process.env.BACKUP_ENCRYPTION_KEY});
 console.log("Restore verified in new directory. Current data was not replaced.");
}catch(error){console.error("Restore refused:",error.message);process.exitCode=1;}
