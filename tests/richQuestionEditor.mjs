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
    <meta name="viewport" content="width=device-width"><div class="px-admin"><div class="px-editor"><div id="root"></div><div id="options">Answers</div></div></div>
    <script type="module">
     import React from "react";
     import "/src/admin/panel.css";
     import "/src/components/questionTables.css";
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
 const tool=async(group,action)=>{await click(group);await click(action);};
 const tools=page.locator(".rt-tools");
 assert.ok((await tools.boundingBox()).height<=54);
 for(const width of [320,390]){
  await page.setViewportSize({width,height:750});
  const before=await page.locator("#options").boundingBox();
  for(const name of ["Rows","Columns","Cells","Style","More"]){
   await click(name);
   assert.equal(await page.locator('.rt-popup input[type="range"]').count(),name==="More"?2:0);
   const popup=await page.locator(".rt-popup").boundingBox();
   assert.ok(popup.x>=0&&popup.x+popup.width<=width+1);
   assert.equal((await page.locator("#options").boundingBox()).y,before.y);
   await page.keyboard.press("Escape");
   assert.equal(await page.locator(".rt-popup").count(),0);
  }
 }
 await tool("Rows","Insert row below");await tool("Rows","Delete row");
 await tool("Columns","Insert column right");await tool("Columns","Delete column");
 const cells=box.locator("td");
 await cells.first().click();await tool("Cells","Select cells");await cells.last().click();
 await tool("Cells","Merge cells");
 assert.equal(await cells.count(),1);
 await tool("Cells","Split cell");
 assert.equal(await cells.count(),4);
 await tool("Style","Center");await click("Done");
 await click("More");
 for(const [label,value] of [["Row height","65"],["Column width","175"]]){
  const input=page.getByLabel(label,{exact:true});
  await input.fill(value);
  assert.equal(await input.inputValue(),value);
  assert.equal(await page.locator(".rt-more").count(),1);
  assert.ok((await page.evaluate(()=>window.draft)).includes(value+"px"));
 }
 const beforeDrag=await page.evaluate(()=>window.draft);
 const slider=await page.getByRole("slider",{name:"Row height"}).boundingBox();
 await page.mouse.move(slider.x+slider.width*.16,slider.y+slider.height/2);
 await page.mouse.down();
 await page.mouse.move(slider.x+slider.width*.45,slider.y+slider.height/2,{steps:5});
 assert.notEqual(await page.evaluate(()=>window.draft),beforeDrag);
 await page.mouse.up();
 await page.keyboard.press("Escape");
 await click("Undo");
 assert.equal(await page.evaluate(()=>window.draft),beforeDrag);
 const saved=await page.evaluate(()=>window.draft);
 assert.match(saved,/height: 65px/);
 assert.match(saved,/width: 175px/);
 assert.match(saved,/text-align: center/);
 assert.doesNotMatch(saved,/rt-selected|contenteditable/);
 await click("Undo");await click("Redo");
 assert.equal(await page.evaluate(()=>window.draft),saved);
 await box.locator("th").first().tap();
 await tool("Cells","Clear cell text");
 assert.equal((await box.locator("th").first().innerText()).trim(),"");
 await click("Undo");
 assert.equal(await box.locator("th").first().innerText(),"City");
 await box.locator("td").first().click();
 await click("More");
 assert.equal(await page.getByText("Done editing").count(),0);
 await page.locator("#options").click({position:{x:2,y:2}});
 assert.equal(await tools.count(),0);
}finally{
 await browser?.close();
 await vite.close();
}
