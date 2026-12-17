import test from "node:test";
import assert from "node:assert/strict";
import {openWorker,privateOrigin,quoteOrigin} from "./support/worker.mjs";

test("quote first blocks direct jobs and locks accepted terms and declaration",async t=>{
 const app=await openWorker({signedPilot:false,staffEnv:{KML_QUOTE_FIRST:"true"}});
 t.after(app.close);
 const post=(route,body)=>app.request(privateOrigin+route,{method:"POST",headers:{Origin:privateOrigin},body:JSON.stringify(body)});
 const data={customer:"Synthetic",hireType:"dry",days:1,items:[{description:"Hire",amount:300,bondDueCents:0}]};
 const original=await (await post("/api/quotes",data)).json();
 const job={id:original.id,customer:"Synthetic",type:"dry",total:300,bondDueCents:0,paid:false};
 const save=()=>post("/api/ledger",{revision:0,record:{jobs:[job],expenses:[],deletedJobQuoteIds:[]}});
 assert.equal((await save()).status,409);
 job.quoteId=original.id;
 assert.equal((await save()).status,409);
 const {acceptUrl}=await (await post("/api/quotes/"+original.id+"/share",{})).json();
 const accept=experience=>app.request(acceptUrl.replace("/q/","/api/accept/"),{session:"none",method:"POST",
  headers:{Origin:quoteOrigin},body:JSON.stringify({agree:true,name:"Synthetic",experience})});
 for(const invalid of [null,undefined,false,"maybe"])assert.equal((await accept(invalid)).status,400);
 assert.equal((await accept("no")).status,200);
 assert.equal((await accept("yes")).status,200);
 assert.equal((await post("/api/quotes",{...data,revises:original.id})).status,409);
 const {quotes}=await (await app.request(privateOrigin+"/api/quotes")).json();
 assert.equal(quotes.length,1);
 assert.equal(JSON.parse(quotes[0].items_json)[0].operatorExperience,"no");
 assert.equal((await save()).status,200);
});
