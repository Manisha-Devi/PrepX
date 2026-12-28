import test from "node:test";
import assert from "node:assert/strict";
import {brand} from "../server/brand.js";
import {createAspirantMailer} from "../server/aspirantMailer.js";

test("aspirant emails use PrepX branding and the configured existing app origin",async()=>{
 const oldFetch=globalThis.fetch, calls=[];
 globalThis.fetch=async (url,options)=>{
  calls.push({url,...JSON.parse(options.body)});
  return new Response(null,{status:200});
 };
 try{
  const send=createAspirantMailer({ASPIRANT_MAIL_API_KEY:"test",ASPIRANT_MAIL_FROM:"test@example.test",ASPIRANT_APP_URL:"https://existing.example.test"});
  await send({email:"aspirant@example.test",purpose:"verify",token:"test-token"});
  await send({email:"aspirant@example.test",purpose:"reset",token:"reset-token"});
  assert.equal(calls[0].subject,`Verify your ${brand.name} account`);
  assert.equal(calls[1].subject,`Reset your ${brand.name} password`);
  assert.match(calls[0].text,/https:\/\/existing\.example\.test\/verify-email#token=test-token/);
  assert.match(calls[1].text,/https:\/\/existing\.example\.test\/reset-password#token=reset-token/);
 }finally{globalThis.fetch=oldFetch;}
});
