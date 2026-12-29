import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {brand} from "../src/brand.js";
const read=(file)=>fs.readFile(new URL("../"+file,import.meta.url),"utf8");
test("PrepX web and PWA metadata match the central public brand",async()=>{
 const html=await read("index.html"), manifest=JSON.parse(await read("public/manifest.json"));
 assert.equal(manifest.name,brand.name);
 assert.equal(manifest.short_name,brand.name);
 assert.equal(manifest.description,brand.description);
 assert.equal(manifest.theme_color,brand.themeColor);
 assert.ok(html.includes(`<title>${brand.name}</title>`));
 assert.ok(html.includes(`content="${brand.description}"`));
 assert.ok(html.includes(`name="apple-mobile-web-app-title" content="${brand.name}"`));
 assert.equal(manifest.start_url,"/");
 for(const n of [144,192,512]){
  const bytes=await fs.readFile(new URL(`../public/icons/icon-${n}x${n}.png`,import.meta.url));
  assert.equal(bytes.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
  assert.equal(bytes.readUInt32BE(16),n);
  assert.equal(bytes.readUInt32BE(20),n);
 }
 const wordmark=await fs.readFile(new URL("../src/assets/prepx-wordmark.webp",import.meta.url));
 assert.equal(wordmark.subarray(0,4).toString(),"RIFF");
 assert.equal(wordmark.subarray(8,12).toString(),"WEBP");
 const mark=await fs.readFile(new URL("../src/assets/prepx-mark.png",import.meta.url));
 assert.equal(mark.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
 assert.equal(mark.readUInt32BE(16),128);
 assert.equal(mark.readUInt32BE(20),128);
 const brandComponent=await read("src/components/BrandMark.jsx");
 assert.ok(brandComponent.includes("prepx-wordmark.webp"));
 assert.ok(brandComponent.includes("prepx-mark.png"));
 for(const n of [192,512])assert.ok(manifest.icons.some(icon=>icon.sizes===`${n}x${n}`&&icon.type==="image/png"));
});
test("rebrand recognizes legacy session key and uses the renamed API origin",async()=>{
 const session=await read("src/services/aspirantStudyApi.js"),proxy=await read("vite.config.js"),gateway=await read("functions/api/auth/[[path]].js");
 assert.ok(session.includes("prepx.aspirant.session"));
 assert.ok(session.includes("vidyaneer.student.session"));
 const {apiOrigin, railwayOrigin}=await import("../src/apiOrigin.js");
 assert.equal(railwayOrigin,"https://prepx-production-26467cec.up.railway.app");
 assert.equal(apiOrigin("https://prepx.onvoroa.com/"), railwayOrigin);
 assert.equal(apiOrigin("https://127.0.0.1:4174/"),"https://127.0.0.1:4174");
 assert.ok(proxy.includes("target: railwayOrigin"));
 assert.ok(gateway.includes("apiOrigin(env?.AUTH_API_ORIGIN)"));
 const headers=await read("public/_headers");
 assert.ok(headers.includes("connect-src 'self' "+railwayOrigin));
 assert.ok(!headers.includes("onvoroa.com"));
 for(const file of ["src/pages/AspirantHome.jsx","src/pages/ServerDataPage.jsx","src/pages/MockTestSetup.jsx","src/pages/SectionSetupPage.jsx"]){
  const source=await read(file);
  assert.ok(source.includes("railwayOrigin"),file);
  assert.ok(!source.includes("onvoroa.com"),file);
 }
});
