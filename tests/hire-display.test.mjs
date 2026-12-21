import test from 'node:test';
import assert from 'node:assert/strict';
import {waDisplay,acceptanceSummary} from '../src/hire-display.js';

test('WA display preserves calendar days and rolls UTC instants into local time',()=>{
 assert.equal(waDisplay("2027-01-01"),"1 Jan 2027");
 assert.equal(waDisplay(null),"To be confirmed");
 assert.equal(waDisplay("2026-12-31T16:15:00Z"),waDisplay("2027-01-01T00:15"));
 assert.match(waDisplay("2027-01-01T00:15"),/1 Jan 2027.*12:15.*AWST/);
});
test('acceptance includes an explicit waiver and never invents an old or wet bond',()=>{
 const q={hire_type:'dry',total:350,job_date:"2027-01-01"};
 const items=[{bondDueCents:0}];
 const summary=(quote,lines)=>acceptanceSummary(quote,lines,"2026-12-31T16:15:00Z").join(" ");
 assert.match(summary(q,items),/Hire total: \$350.00.*separate\): \$0.00/);
 assert.doesNotMatch(summary(q,[]),/bond/);
 assert.doesNotMatch(summary({...q,hire_type:'wet'},items),/bond/);
});
