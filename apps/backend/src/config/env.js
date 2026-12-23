const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

console.log("Checking DATABASE_URL:", process.env.DATABASE_URL ? "FOUND" : "NOT FOUND");
console.log("Checking JWT_SECRET:", process.env.JWT_SECRET ? "FOUND" : "NOT FOUND");

const GOOGLE_DRIVE_CLIENT_ID = String(process.env.GOOGLE_DRIVE_CLIENT_ID || process.env.CLIENT_ID || '').trim();
const GOOGLE_DRIVE_CLIENT_SECRET = String(process.env.GOOGLE_DRIVE_CLIENT_SECRET || process.env.CLIENT_SECRET || '').trim();
const GOOGLE_DRIVE_REFRESH_TOKEN = String(process.env.GOOGLE_DRIVE_REFRESH_TOKEN || process.env.REFRESH_TOKEN || '').trim();
const googleDriveConfigured = Boolean(GOOGLE_DRIVE_CLIENT_ID && GOOGLE_DRIVE_CLIENT_SECRET && GOOGLE_DRIVE_REFRESH_TOKEN);
console.log("Checking GOOGLE_DRIVE:", googleDriveConfigured ? "CONFIGURED" : "NOT SET");

module.exports = {
  PORT: process.env.PORT || 5000,
  DATABASE_URL: process.env.DATABASE_URL,
  JWT_SECRET: process.env.JWT_SECRET, // <--- Add this line
  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:5173',
  CASHFREE_ENV: (process.env.CASHFREE_ENV || 'SANDBOX').toUpperCase(),
  CASHFREE_APP_ID: process.env.CASHFREE_APP_ID || '',
  CASHFREE_SECRET_KEY: process.env.CASHFREE_SECRET_KEY || '',
  CASHFREE_API_VERSION: process.env.CASHFREE_API_VERSION || '2023-08-01',
  GOOGLE_DRIVE_CLIENT_ID,
  GOOGLE_DRIVE_CLIENT_SECRET,
  GOOGLE_DRIVE_REFRESH_TOKEN,
  GOOGLE_DRIVE_ROOT_FOLDER_ID: String(process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim(),
  GOOGLE_DRIVE_ROOT_FOLDER_NAME: String(process.env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || 'ERP Sales CRM').trim() || 'ERP Sales CRM',
};