import {spawnSync} from "node:child_process";
const args=process.argv.slice(2);
for(const [command,parameters] of [[process.execPath,["node_modules/vite/bin/vite.js","build",...args]],[process.execPath,["scripts/releaseManifest.mjs",...args]]]){
 const result=spawnSync(command,parameters,{stdio:"inherit"});
 if(result.error)throw result.error;
 if(result.status!==0)process.exit(result.status??1);
}
