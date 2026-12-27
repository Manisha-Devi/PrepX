import {validateProductionEnv,assertProductionStorage} from "../server/productionConfig.js";
import {validateQuestionBankDirectory} from "../server/dataProtection.js";
import {fileURLToPath} from "node:url";
const result=validateProductionEnv(process.env);
console.log(JSON.stringify(result));
if(!result.ok)process.exitCode=1;
else try{
 await assertProductionStorage(process.env,fileURLToPath(new URL("../server/data",import.meta.url)));
 const files=await validateQuestionBankDirectory(process.env.QUESTION_BANK_DIR,process.env.QUESTION_RESOURCE_DIR);
 if(!files)throw Error("empty bank");
 console.log(JSON.stringify({storageValidated:true,questionFiles:files}));
}catch{console.error("Production storage validation failed; inspect persistent paths and database offline.");process.exitCode=1;}
