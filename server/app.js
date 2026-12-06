'use strict';
const express=require('express');
const path=require('path');
const {createSessionMiddleware,cookieWriteAllowed}=require('./middleware/session');
const createAuthorization=require('./middleware/authorization');
const registerAuthRoutes=require('./routes/auth');
const registerTaskRoutes=require('./routes/tasks');
const registerMyWorkRoutes=require('./routes/my-work');
const registerReportRoutes=require('./routes/reports');
const registerNotificationRoutes=require('./routes/notifications');
const registerWorkspaceRoutes=require('./routes/workspaces');
const registerProjectRoutes=require('./routes/projects');
const registerProjectManagementRoutes=require('./routes/project-management');
const registerImportRoutes=require('./routes/imports');
const registerIntegrationRoutes=require('./routes/integrations');
const registerAutomationRoutes=require('./routes/automations');
const registerLegacyRoutes=require('./routes/legacy');
const createPublicApiMiddleware=require('./middleware/public-api');
const {write}=require('./db/write');
const {createEmailService}=require('./services/email');
const {runWithRequestContext}=require('./services/request-context');
const registerAuditRoutes=require('./routes/audit');
function createApp(pool,options={}){
 const app=express();app.set('trust proxy',1);app.disable('x-powered-by');
 const emailService=options.emailService||createEmailService();
 app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");if(req.path.startsWith('/api/'))res.setHeader('Cache-Control','no-store');next();});
 app.use(express.json({limit:'64kb'}));app.use(createSessionMiddleware(pool));app.use(cookieWriteAllowed);
 app.use((req,res,next)=>runWithRequestContext({ipAddress:req.ip||null},next));
 const auth=createAuthorization(pool);
 app.get('/api/v1/openapi.json',(req,res)=>res.sendFile(path.join(__dirname,'public-api/openapi.json')));
 app.get('/api/v1/docs',(req,res)=>res.type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><title>Cortex Tracker API</title><h1>Cortex Tracker API v1</h1><p>All versioned endpoints require a scoped Bearer token.</p><p><a href="/api/v1/openapi.json">OpenAPI 3 specification</a></p></html>'));
 app.use(createPublicApiMiddleware(pool));
 registerIntegrationRoutes(app,{pool,requireUser:auth.requireUser,workspaceMembership:auth.workspaceMembership});
 registerAutomationRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole});
 registerAuditRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole});
 registerAuthRoutes(app,pool,{emailService});registerTaskRoutes(app,{pool,requireUser:auth.requireUser,workspaceMembership:auth.workspaceMembership});registerMyWorkRoutes(app,{pool,requireUser:auth.requireUser});registerReportRoutes(app,{pool,requireUser:auth.requireUser,workspaceMembership:auth.workspaceMembership});registerNotificationRoutes(app,{pool,requireUser:auth.requireUser});registerWorkspaceRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole,workspaceMembership:auth.workspaceMembership,emailService});registerProjectRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole});registerProjectManagementRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole});registerImportRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole});registerLegacyRoutes(app,{pool,requireUser:auth.requireUser,workspaceMembership:auth.workspaceMembership,write});
 app.use((error,req,res,next)=>{
  if(!req.originalUrl.startsWith('/api/v1/'))return next(error);
  console.error(error);
  res.status(500).json({code:'internal_error',message:'The API request could not be completed.',field:null});
 });
  app.use(express.static(path.join(__dirname, '../dist'), {
    setHeaders: (res, p) => {
      if (p.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      else if (/\.(woff2|js)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=604800');
    },
  }));

 return app;
}
module.exports={createApp};
