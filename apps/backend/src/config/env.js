const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

console.log("Checking DATABASE_URL:", process.env.DATABASE_URL ? "FOUND" : "NOT FOUND");
console.log("Checking JWT_SECRET:", process.env.JWT_SECRET ? "FOUND" : "NOT FOUND");

module.exports = {
  PORT: process.env.PORT || 5000,
  DATABASE_URL: process.env.DATABASE_URL,
  JWT_SECRET: process.env.JWT_SECRET, // <--- Add this line
  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:5173',
  CASHFREE_ENV: (process.env.CASHFREE_ENV || 'SANDBOX').toUpperCase(),
  CASHFREE_APP_ID: process.env.CASHFREE_APP_ID || '',
  CASHFREE_SECRET_KEY: process.env.CASHFREE_SECRET_KEY || '',
  CASHFREE_API_VERSION: process.env.CASHFREE_API_VERSION || '2023-08-01',
};