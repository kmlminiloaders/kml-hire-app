export const excessReviewScript=String.raw`
let excessReviewRequestId=0;

async function showExcessReview(jobId){
 const panel=document.getElementById('excessReviewPanel');
 const ticket=++excessReviewRequestId;
 panel.hidden=true;panel.replaceChildren();
 if(!staffScope.excessReview||!jobId)return;
 panel.hidden=false;
 const path='/api/hire-returns/'+encodeURIComponent(jobId)+'/excess-review';
 const title=document.createElement('h3');title.textContent='Excess-hour review';
 const status=document.createElement('p');status.setAttribute('role','status');status.textContent='Loading saved return…';
 panel.append(title,status);
 let data;
 try{data=await apiCall(path);}
 catch(error){status.textContent='Could not load the review. '+error.message;return;}
 if(ticket!==excessReviewRequestId)return;
 const {proposal,review}=data;
 if(!proposal){status.textContent='No saved excess charge to review.';return;}
 const evidence=document.createElement('p');
 evidence.textContent='Meter '+proposal.start+' to '+proposal.end+' · '+proposal.allowance+' hours allowed per day · '+
  proposal.excess+' excess hours at '+money(proposal.excessRate)+'/hour · '+money(proposal.amountCents/100)+' proposed.';
 panel.insertBefore(evidence,status);
 function finish(result){
  const savedAt=new Date(result.reviewedAt).toLocaleString('en-AU',{timeZone:'Australia/Perth'});
  status.textContent=(result.decision==='approved'?'Approved for billing review':'Waived')+' by '+result.reviewer+' · '+savedAt+
   (result.reason?' · '+result.reason:'')+'. Billing is a separate step.';
 }
 if(review){finish(review);return;}
 status.textContent='Review the saved amount before recording your decision.';
 const noteLabel=document.createElement('label');noteLabel.textContent='Review note. Required for a waiver.';
 const reason=document.createElement('textarea');reason.maxLength=400;reason.rows=2;noteLabel.append(reason);
 const actions=document.createElement('div');actions.className='actions';
 const buttons=[];
 for(const [decision,label] of [['approved','Approve excess hours'],['waived','Waive charge']]){
  const button=document.createElement('button');button.type='button';button.className='btn';button.textContent=label;
  buttons.push(button);actions.append(button);
  button.addEventListener('click',async()=>{
   const note=reason.value.trim();
   if(decision==='waived'&&!note){status.textContent='Enter a reason for waiving the charge.';reason.focus();return;}
   if(!confirm(label+' for the saved '+money(proposal.amountCents/100)+' proposal?'))return;
   buttons.forEach(control=>control.disabled=true);reason.disabled=true;status.textContent='Saving review…';
   try{
    const saved=await apiCall(path,{method:'POST',body:JSON.stringify({decision,reason:note})});
    if(ticket!==excessReviewRequestId)return;
    noteLabel.remove();actions.remove();finish(saved.review);
   }catch(error){status.textContent='Could not confirm the review was saved. '+error.message;}
   finally{buttons.forEach(control=>control.disabled=false);reason.disabled=false;}
  });
 }
 panel.append(noteLabel,actions);
}
`;
