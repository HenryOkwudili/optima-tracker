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
const registerLegacyRoutes=require('./routes/legacy');
const {write}=require('./db/write');
const {createEmailService}=require('./services/email');
function createApp(pool,options={}){
 const app=express();app.set('trust proxy',1);app.disable('x-powered-by');
 const emailService=options.emailService||createEmailService();
 app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");if(req.path.startsWith('/api/'))res.setHeader('Cache-Control','no-store');next();});
 app.use(express.json({limit:'64kb'}));app.use(createSessionMiddleware(pool));app.use(cookieWriteAllowed);
 const auth=createAuthorization(pool);
 registerAuthRoutes(app,pool,{emailService});registerTaskRoutes(app,{pool,requireUser:auth.requireUser,workspaceMembership:auth.workspaceMembership});registerMyWorkRoutes(app,{pool,requireUser:auth.requireUser});registerReportRoutes(app,{pool,requireUser:auth.requireUser,workspaceMembership:auth.workspaceMembership});registerNotificationRoutes(app,{pool,requireUser:auth.requireUser});registerWorkspaceRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole,workspaceMembership:auth.workspaceMembership});registerProjectRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole});registerProjectManagementRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole});registerImportRoutes(app,{pool,requireUser:auth.requireUser,requireWorkspaceRole:auth.requireWorkspaceRole});registerLegacyRoutes(app,{pool,requireUser:auth.requireUser,workspaceMembership:auth.workspaceMembership,write});
  app.use(express.static(path.join(__dirname, '../dist'), {
    setHeaders: (res, p) => {
      if (p.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      else if (/\.(woff2|js)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=604800');
    },
  }));

 return app;
}
module.exports={createApp};
