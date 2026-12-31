// Run with Playwright installed: node tests/richQuestionEditor.mjs
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)("playwright");
import {createServer} from "vite";

const vite=await createServer({configFile:false,server:{host:"127.0.0.1",port:0},plugins:[{
 name:"editor-test",
 configureServer(server){
  server.middlewares.use(async(req,res,next)=>{
   if(req.url!=="/rich-test")return next();
   res.setHeader("Content-Type","text/html");
   res.end(await server.transformIndexHtml("/rich-test.html",`<!doctype html>
    <meta name="viewport" content="width=device-width"><div id="root"></div>
    <script type="module">
     import React from "react";
     import {createRoot} from "react-dom/client";
     import Rich from "/src/admin/Rich.jsx";
     createRoot(document.querySelector("#root")).render(React.createElement(Rich,{
      label:"Question",value:"Example",change:html=>{window.draft=html;}
     }));
    </script>`));
  });
 }
}]});
let browser;
try{
 await vite.listen();
 browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
 const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,isMobile:true});
 page.setDefaultTimeout(8000);
 await page.goto(vite.resolvedUrls.local[0]+"rich-test");
 const box=page.getByRole("textbox",{name:"Question"});
 const click=name=>page.getByRole("button",{name,exact:true}).click();
 await box.focus();
 await page.keyboard.press("Control+End");
 await click("Insert table");
 await click("3 rows by 2 columns");
 await page.locator("dialog").getByRole("button",{name:"Insert table"}).click();
 await page.keyboard.type("City");
 await page.keyboard.press("Tab");
 await page.keyboard.type("River");
 assert.equal(await box.locator("th").last().innerText(),"River");
 await click("Row below");await click("Delete row");
 await click("Column right");await click("Delete column");
 const cells=box.locator("td");
 await cells.first().click();await click("Select cells");await cells.last().click();
 await click("Merge");
 assert.equal(await cells.count(),1);
 await click("Split");
 assert.equal(await cells.count(),4);
 await click("Center");
 const saved=await page.evaluate(()=>window.draft);
 assert.match(saved,/text-align: center/);
 assert.doesNotMatch(saved,/rt-selected|contenteditable/);
 await click("Undo");await click("Redo");
 assert.equal(await page.evaluate(()=>window.draft),saved);
}finally{
 await browser?.close();
 await vite.close();
}
