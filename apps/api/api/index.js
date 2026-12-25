require('@prisma/client');
const handler = require('../dist/vercel.js').default;

module.exports = handler;
