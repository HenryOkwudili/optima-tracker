'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');

const requestContext = new AsyncLocalStorage();

function runWithRequestContext(context, next) {
  requestContext.run(context, next);
}

function getRequestContext() {
  return requestContext.getStore() || {};
}

module.exports = { runWithRequestContext, getRequestContext };
