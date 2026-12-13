import {runCycleDemo} from '../src/integrations/atoom/cycleDemo.js';
const {initial,followup}=await runCycleDemo();
for(const r of [initial,followup])console.log(JSON.stringify({mode:'simulation',runId:r.runId,summary:r.summary,scheduled:r.scheduled.map(s=>s.slot),projectAvailability:r.state.metadata.map(m=>({siteId:m.siteId,availability:m.availability})),outboundWrites:0},null,2));
