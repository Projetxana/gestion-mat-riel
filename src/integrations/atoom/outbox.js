// Future dispatch state machine. This module never sends a request or updates a DB.
import {integrationScope,requiredText} from './contracts.js';
const transitions={
 blocked:{prepare:'ready'},
 ready:{claim:'sending'},
 sending:{acknowledge:'confirmed',definite_rejection:'failed',unknown_result:'uncertain'},
 uncertain:{verified_present:'confirmed',verified_absent:'failed'},
 failed:{review_retry:'ready'},
 confirmed:{correction_needed:'correction_required'},
 correction_required:{}
};
export function transmissionKey(scope,sessionId,revision=1){
 const c=integrationScope(scope);
 if(!Number.isSafeInteger(revision)||revision<1)throw new Error('Invalid revision');
 return JSON.stringify([c.companyId,c.instanceKey,c.externalCompanyId,c.environment,requiredText(String(sessionId??''),'session ID'),revision]);
}
export function simulateTransition(record,event,{verifiedAbsent=false,remoteId=null,contractVerified=false}={}){
 if(!record||!Object.hasOwn(transitions,record.state)||!Object.hasOwn(transitions[record.state],event))throw new Error('Invalid transmission transition');
 if(event==='prepare'&&!contractVerified)throw new Error('Remote contract not verified');
 if(event==='verified_absent'&&!verifiedAbsent)throw new Error('Absence not proven');
 if(['acknowledge','verified_present'].includes(event)&&(!Number.isSafeInteger(remoteId)||remoteId<=0))throw new Error('Missing confirmed remote ID');
 return {...record,state:transitions[record.state][event],...(remoteId===null?{}:{remoteId})};
}
