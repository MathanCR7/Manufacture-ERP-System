const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const core = require('./crm.core.controller');
const workflow = require('./crm.workflow.controller');
const ops = require('./crm.ops.controller');
const activities = require('./crm.activities.controller');
const campaigns = require('./crm.campaigns.controller');
const driveCtrl = require('./crm.drive.controller');

const router = express.Router();

const { resolveCrmModuleFolder, safePathSeg } = require('./crm.helpers');

// Store CRM images & attachments cleanly under uploads/crm/<module>/<recordNo|draft>/
const crmUploadDir = path.join(__dirname, '../../../uploads/crm');
fs.mkdirSync(crmUploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const rawModule = req.body?.module || req.query?.module || req.params?.entityType || 'misc';
    const moduleFolder = resolveCrmModuleFolder(rawModule);
    const rawRec = req.body?.recordNo || req.query?.recordNo || '';
    const subFolder = rawRec ? safePathSeg(rawRec, 'draft') : 'draft';
    const dest = path.join(crmUploadDir, moduleFolder, subFolder);
    fs.mkdirSync(dest, { recursive: true });
    cb(null, dest);
  },
  filename: (req, file, cb) => {
    const rawRec = req.body?.recordNo || req.query?.recordNo || '';
    const prefix = rawRec ? `${safePathSeg(rawRec)}-` : '';
    const orig = String(file.originalname || 'file');
    const ext = path.extname(orig).replace(/[^a-zA-Z0-9.]/g, '') || '';
    const base = path.basename(orig, path.extname(orig)).replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 60) || 'file';
    cb(null, `${prefix}${base}-${Date.now()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
});

const imageUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /^image\/(png|jpe?g|webp|gif)$/i.test(file.mimetype || '');
    if (!ok) return cb(new Error('Only PNG, JPG, WEBP, or GIF images are allowed.'));
    cb(null, true);
  },
});

// Temporary staging directory for Google Drive uploads (always unlinked after upload)
const driveTmpDir = path.join(__dirname, '../../../uploads/tmp-drive');
fs.mkdirSync(driveTmpDir, { recursive: true });
const driveUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(driveTmpDir, { recursive: true });
      cb(null, driveTmpDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(String(file.originalname || '')).replace(/[^a-zA-Z0-9.]/g, '') || '';
      cb(null, `drv-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB per file (docs, images, mp3, video, archives, etc.)
});

// Shared Lead / Contact Avatar Image Upload
router.post('/upload-image', imageUpload.single('file'), (req, res, next) => core.uploadImage(req, res, next));

// Bootstrap, Dashboard & Onboarding Tour Preference
router.get('/bootstrap', (req, res, next) => core.getBootstrap(req, res, next));
router.get('/dashboard', (req, res, next) => core.getDashboard(req, res, next));
router.get('/tour-status', (req, res, next) => ops.getTourStatus(req, res, next));
router.post('/tour-status', (req, res, next) => ops.markTourSeen(req, res, next));

// Leads
router.get('/leads', (req, res, next) => core.listLeads(req, res, next));
router.get('/leads/:id', (req, res, next) => core.getLeadById(req, res, next));
router.post('/leads', (req, res, next) => core.createLead(req, res, next));
router.post('/leads/import', (req, res, next) => core.importLeads(req, res, next));
router.put('/leads/:id', (req, res, next) => core.updateLead(req, res, next));
router.delete('/leads/:id', (req, res, next) => core.deactivateLead(req, res, next));
router.post('/leads/:id/convert', (req, res, next) => core.convertLead(req, res, next));

// Standalone Contacts (Zoho-style CRM Contacts linked to Customers & Vendors)
router.get('/contacts', (req, res, next) => core.listContacts(req, res, next));
router.get('/contacts/:id', (req, res, next) => core.getContactById(req, res, next));
router.post('/contacts', (req, res, next) => core.createContactStandalone(req, res, next));
router.put('/contacts/:id', (req, res, next) => core.updateContactStandalone(req, res, next));
router.delete('/contacts/:id', (req, res, next) => core.deactivateStandaloneContact(req, res, next));

// Standalone Accounts (Zoho-style CRM Accounts optionally linked to ERP Customers)
router.get('/accounts', (req, res, next) => core.listAccounts(req, res, next));
router.post('/accounts/sync-erp-customers', (req, res, next) => core.syncErpCustomersToAccounts(req, res, next));
router.get('/accounts/:id', (req, res, next) => core.getAccountById(req, res, next));
router.post('/accounts', (req, res, next) => core.createAccount(req, res, next));
router.put('/accounts/:id', (req, res, next) => core.updateAccount(req, res, next));
router.delete('/accounts/:id', (req, res, next) => core.deactivateAccount(req, res, next));

// Customers (List & 360° View)
router.get('/customers', (req, res, next) => core.listCustomers(req, res, next));
router.get('/customers/:id/360', (req, res, next) => core.getCustomer360(req, res, next));
router.put('/customers/:id/profile', (req, res, next) => core.upsertCustomerProfile(req, res, next));
router.post('/customers/:id/contacts', (req, res, next) => core.addContact(req, res, next));
router.delete('/customers/:id/contacts/:contactId', (req, res, next) => core.deactivateContact(req, res, next));
router.post('/customers/:id/addresses', (req, res, next) => core.addAddress(req, res, next));
router.delete('/customers/:id/addresses/:addressId', (req, res, next) => core.deactivateAddress(req, res, next));

// Deals (Opportunities — aliased cleanly under both /deals and /opportunities)
router.get('/opportunities', (req, res, next) => core.listOpportunities(req, res, next));
router.get('/opportunities/:id', (req, res, next) => core.getOpportunityById(req, res, next));
router.post('/opportunities', (req, res, next) => core.createOpportunity(req, res, next));
router.put('/opportunities/:id', (req, res, next) => core.updateOpportunity(req, res, next));
router.delete('/opportunities/:id', (req, res, next) => core.deleteOpportunity(req, res, next));
router.get('/deals', (req, res, next) => core.listOpportunities(req, res, next));
router.get('/deals/:id', (req, res, next) => core.getOpportunityById(req, res, next));
router.post('/deals', (req, res, next) => core.createOpportunity(req, res, next));
router.put('/deals/:id', (req, res, next) => core.updateOpportunity(req, res, next));
router.delete('/deals/:id', (req, res, next) => core.deleteOpportunity(req, res, next));

// Enquiries / RFQs
router.get('/enquiries', (req, res, next) => workflow.listEnquiries(req, res, next));
router.post('/enquiries', (req, res, next) => workflow.createEnquiry(req, res, next));
router.put('/enquiries/:id', (req, res, next) => workflow.updateEnquiry(req, res, next));
router.post('/enquiries/:id/send-feasibility', (req, res, next) => workflow.sendEnquiryForFeasibility(req, res, next));

// Feasibility & Costing
router.get('/costings', (req, res, next) => workflow.listCostings(req, res, next));
router.post('/costings', (req, res, next) => workflow.createCosting(req, res, next));
router.put('/costings/:id', (req, res, next) => workflow.updateCosting(req, res, next));

// Quotations
router.get('/quotations', (req, res, next) => workflow.listQuotations(req, res, next));
router.post('/quotations', (req, res, next) => workflow.createQuotation(req, res, next));
router.put('/quotations/:id/action', (req, res, next) => workflow.updateQuotationAction(req, res, next));

// Samples / Prototypes
router.get('/samples', (req, res, next) => workflow.listSamples(req, res, next));
router.post('/samples', (req, res, next) => workflow.createSample(req, res, next));
router.put('/samples/:id', (req, res, next) => workflow.updateSample(req, res, next));

// Sales Orders & Live Order Tracking
router.get('/orders', (req, res, next) => ops.listOrders(req, res, next));
router.post('/orders', (req, res, next) => ops.createOrder(req, res, next));
router.put('/orders/:id/action', (req, res, next) => ops.updateOrderAction(req, res, next));
router.get('/tracking', (req, res, next) => ops.getOrderTracking(req, res, next));

// Campaigns (accessible via /crm/activities and /crm/campaigns)
router.get('/campaigns', (req, res, next) => campaigns.listCampaigns(req, res, next));
router.get('/campaigns/:id', (req, res, next) => campaigns.getCampaignById(req, res, next));
router.post('/campaigns', (req, res, next) => campaigns.createCampaign(req, res, next));
router.put('/campaigns/:id', (req, res, next) => campaigns.updateCampaign(req, res, next));
router.delete('/campaigns/:id', (req, res, next) => campaigns.deactivateCampaign(req, res, next));

// Activities (legacy unified stream + full Zoho Tasks, Meetings, Calls suite)
router.get('/activities/related-lookup', (req, res, next) => activities.lookupRelatedRecords(req, res, next));
router.get('/activities', (req, res, next) => ops.listActivities(req, res, next));
router.post('/activities', (req, res, next) => ops.createActivity(req, res, next));
router.put('/activities/:id', (req, res, next) => ops.updateActivity(req, res, next));

// Tasks
router.get('/tasks', (req, res, next) => activities.listTasks(req, res, next));
router.get('/tasks/:id', (req, res, next) => activities.getTaskById(req, res, next));
router.post('/tasks', (req, res, next) => activities.createTask(req, res, next));
router.put('/tasks/:id', (req, res, next) => activities.updateTask(req, res, next));
router.delete('/tasks/:id', (req, res, next) => activities.deactivateTask(req, res, next));

// Meetings (with live overlap detection & email invites)
router.get('/meetings/check-overlap', (req, res, next) => activities.checkMeetingOverlap(req, res, next));
router.get('/meetings', (req, res, next) => activities.listMeetings(req, res, next));
router.get('/meetings/:id', (req, res, next) => activities.getMeetingById(req, res, next));
router.post('/meetings', (req, res, next) => activities.createMeeting(req, res, next));
router.put('/meetings/:id', (req, res, next) => activities.updateMeeting(req, res, next));
router.post('/meetings/:id/send-invites', (req, res, next) => activities.sendMeetingInvites(req, res, next));
router.delete('/meetings/:id', (req, res, next) => activities.deactivateMeeting(req, res, next));

// Calls (with live overlap detection)
router.get('/calls/check-overlap', (req, res, next) => activities.checkCallOverlap(req, res, next));
router.get('/calls', (req, res, next) => activities.listCalls(req, res, next));
router.get('/calls/:id', (req, res, next) => activities.getCallById(req, res, next));
router.post('/calls', (req, res, next) => activities.createCall(req, res, next));
router.put('/calls/:id', (req, res, next) => activities.updateCall(req, res, next));
router.delete('/calls/:id', (req, res, next) => activities.deactivateCall(req, res, next));

// Complaints & Returns
router.get('/complaints', (req, res, next) => ops.listComplaints(req, res, next));
router.post('/complaints', (req, res, next) => ops.createComplaint(req, res, next));
router.put('/complaints/:id', (req, res, next) => ops.updateComplaint(req, res, next));

// Reports & Settings
router.get('/reports', (req, res, next) => ops.getReports(req, res, next));
router.get('/settings', (req, res, next) => ops.getSettings(req, res, next));
router.put('/settings/:key', (req, res, next) => ops.updateSetting(req, res, next));
router.put('/settings/sequences/:prefix', (req, res, next) => ops.updateSequence(req, res, next));
router.post('/settings/price-lists', (req, res, next) => ops.savePriceList(req, res, next));

// Shared Record Detail (Overview + Timeline), Notes & Attachments on every CRM entity
router.get('/records/:entityType/:entityId/detail', (req, res, next) => core.getRecordDetail(req, res, next));
router.get('/records/:entityType/:entityId/meta', (req, res, next) => ops.listNotesAndAttachments(req, res, next));
router.post('/records/:entityType/:entityId/notes', (req, res, next) => ops.addNote(req, res, next));
router.put('/records/:entityType/:entityId/notes/:noteId', (req, res, next) => ops.updateNote(req, res, next));
router.delete('/records/:entityType/:entityId/notes/:noteId', (req, res, next) => ops.deleteNote(req, res, next));
router.post('/records/:entityType/:entityId/attachments', upload.single('file'), (req, res, next) => ops.uploadAttachment(req, res, next));
router.put('/records/:entityType/:entityId/attachments/:attachmentId', upload.single('file'), (req, res, next) => ops.updateAttachment(req, res, next));
router.delete('/records/:entityType/:entityId/attachments/:attachmentId', (req, res, next) => ops.deleteAttachment(req, res, next));

// Google Drive Documents (folders, multi-file uploads incl. images/PDF/MP3/video, live storage quota)
router.get('/drive/init', (req, res, next) => driveCtrl.getInit(req, res, next));
router.get('/drive/status', (req, res, next) => driveCtrl.getStatus(req, res, next));
router.get('/drive/storage', (req, res, next) => driveCtrl.getStorage(req, res, next));
router.get('/drive/folders', (req, res, next) => driveCtrl.listFolders(req, res, next));
router.get('/drive/items', (req, res, next) => driveCtrl.listItems(req, res, next));
router.post('/drive/folders', (req, res, next) => driveCtrl.createFolder(req, res, next));
router.post('/drive/upload', driveUpload.array('files', 20), (req, res, next) => driveCtrl.uploadFiles(req, res, next));
router.patch('/drive/items/:id', (req, res, next) => driveCtrl.updateItem(req, res, next));
router.delete('/drive/items/:id', (req, res, next) => driveCtrl.deleteItem(req, res, next));
router.get('/drive/items/:id/download', (req, res, next) => driveCtrl.downloadItem(req, res, next));

module.exports = router;
