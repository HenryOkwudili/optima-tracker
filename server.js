'use strict';
const {createApp}=require('./server/app');
const {DATABASE_URL,makePool,migrate}=require('./server/db/core');
const {removePlaceholderTasks}=require('./server/db/cleanup');
const {emitDomainEvent,claimNextJob,recordAuditEvent}=require('./server/services/foundation');
async function main(){const PORT=Number(process.env.PORT)||3000;if(!DATABASE_URL){console.error('DATABASE_URL is not set.');process.exit(1);}const pool=makePool();pool.on('error',e=>console.error('pg pool error',e.message));await migrate(pool);const removed=await removePlaceholderTasks(pool);if(removed)console.log('Removed '+removed+' placeholder tasks.');createApp(pool).listen(PORT,'0.0.0.0',()=>console.log('Optima tracker listening on '+PORT+'.'));}
module.exports={createApp,migrate,removePlaceholderTasks,emitDomainEvent,claimNextJob,recordAuditEvent};
if(require.main===module)main().catch(e=>{console.error(e);process.exit(1);});
