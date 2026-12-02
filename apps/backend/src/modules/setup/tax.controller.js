const prisma = require('../../database/prisma');
const crypto = require('crypto');
const { emitModuleEvent } = require('../../utils/auditAndNotify');

const DEFAULT_SETTINGS = {
  companyName: 'Leonex',
  companyAddress: 'Factory / Registered Office Address',
  companyGstin: '33AAWCS2781F1ZZ',
  companyPan: 'AAWCS2781F',
  companyMobile: '+91 99404 54154',
  collectTax: 'Yes',
  taxRegNo: '33AAWCS2781F1ZZ',
  taxType: 'Exclusive Tax',
  stateCode: '33',
  taxes: [
    { name: 'CGST', rate: '9.00' },
    { name: 'SGST', rate: '9.00' },
    { name: 'IGST', rate: '18.00' }
  ]
};

const getTaxSettingsData = async () => {
  try {
    // 1. Try Prisma model if generated
    if (prisma.companyDetails) {
      try {
        const details = await prisma.companyDetails.findFirst({
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }]
        });
        if (details) {
          return {
            companyName: details.companyName || DEFAULT_SETTINGS.companyName,
            companyAddress: details.companyAddress || DEFAULT_SETTINGS.companyAddress,
            companyGstin: details.companyGstin || DEFAULT_SETTINGS.companyGstin,
            companyPan: details.companyPan || DEFAULT_SETTINGS.companyPan,
            companyMobile: details.companyMobile || DEFAULT_SETTINGS.companyMobile,
            stateCode: details.stateCode || DEFAULT_SETTINGS.stateCode,
            email: details.email || '',
            logoUrl: details.logoUrl || '',
            collectTax: 'Yes',
            taxRegNo: details.companyGstin || DEFAULT_SETTINGS.taxRegNo,
            taxType: 'Exclusive Tax',
            taxes: [
              { name: 'CGST', rate: '9.00' },
              { name: 'SGST', rate: '9.00' },
              { name: 'IGST', rate: '18.00' }
            ]
          };
        }
      } catch (err) {
        // Fall through to queryRaw
      }
    }

    // 2. Direct PostgreSQL query fallback
    const rows = await prisma.$queryRawUnsafe(
      'SELECT id, company_name, company_address, company_gstin, company_pan, company_mobile FROM company_details ORDER BY updated_at DESC, id DESC LIMIT 1'
    );
    if (rows && rows.length > 0) {
      const r = rows[0];
      return {
        companyName: r.company_name || DEFAULT_SETTINGS.companyName,
        companyAddress: r.company_address || DEFAULT_SETTINGS.companyAddress,
        companyGstin: r.company_gstin || DEFAULT_SETTINGS.companyGstin,
        companyPan: r.company_pan || DEFAULT_SETTINGS.companyPan,
        companyMobile: r.company_mobile || DEFAULT_SETTINGS.companyMobile,
        stateCode: DEFAULT_SETTINGS.stateCode,
        collectTax: 'Yes',
        taxRegNo: r.company_gstin || DEFAULT_SETTINGS.taxRegNo,
        taxType: 'Exclusive Tax',
        taxes: [
          { name: 'CGST', rate: '9.00' },
          { name: 'SGST', rate: '9.00' },
          { name: 'IGST', rate: '18.00' }
        ]
      };
    }
  } catch (err) {
    console.error('[Tax Controller] Error reading company details from Postgres:', err);
  }
  return DEFAULT_SETTINGS;
};

class TaxController {
  async getSettings(req, res, next) {
    try {
      const settings = await getTaxSettingsData();
      res.json(settings);
    } catch (error) {
      next(error);
    }
  }

  async saveSettings(req, res, next) {
    try {
      const { companyName, companyAddress, companyGstin, companyPan, companyMobile } = req.body;
      if (!companyName || !companyAddress || !companyGstin || !companyPan) {
        return res.status(400).json({ error: 'Company Name, Address, GSTIN, and PAN are required fields.' });
      }

      const mobile = companyMobile || '';
      const name = companyName.trim();
      const address = companyAddress.trim();
      const gstin = companyGstin.trim();
      const pan = companyPan.trim();

      let savedRecord = null;

      // 1. Try Prisma model if available
      if (prisma.companyDetails) {
        try {
          const existing = await prisma.companyDetails.findFirst({
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }]
          });
          if (existing) {
            savedRecord = await prisma.companyDetails.update({
              where: { id: existing.id },
              data: {
                companyName: name,
                companyAddress: address,
                companyGstin: gstin,
                companyPan: pan,
                companyMobile: mobile
              }
            });
          } else {
            savedRecord = await prisma.companyDetails.create({
              data: {
                companyName: name,
                companyAddress: address,
                companyGstin: gstin,
                companyPan: pan,
                companyMobile: mobile
              }
            });
          }
        } catch (pErr) {
          console.warn('[Tax Controller] Prisma model failed, using direct Postgres SQL:', pErr.message);
        }
      }

      // 2. Direct PostgreSQL query fallback
      if (!savedRecord) {
        const rows = await prisma.$queryRawUnsafe('SELECT id FROM company_details ORDER BY updated_at DESC, id DESC LIMIT 1');
        if (rows && rows.length > 0) {
          await prisma.$executeRawUnsafe(
            'UPDATE company_details SET company_name = $1, company_address = $2, company_gstin = $3, company_pan = $4, company_mobile = $5, updated_at = NOW() WHERE id = $6',
            name, address, gstin, pan, mobile, rows[0].id
          );
        } else {
          const newId = crypto.randomUUID();
          await prisma.$executeRawUnsafe(
            'INSERT INTO company_details (id, company_name, company_address, company_gstin, company_pan, company_mobile, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())',
            newId, name, address, gstin, pan, mobile
          );
        }
      }

      const settings = {
        companyName: name,
        companyAddress: address,
        companyGstin: gstin,
        companyPan: pan,
        companyMobile: mobile,
        collectTax: 'Yes',
        taxRegNo: gstin,
        taxType: 'Exclusive Tax',
        taxes: [
          { name: 'CGST', rate: '9.00' },
          { name: 'SGST', rate: '9.00' },
          { name: 'IGST', rate: '18.00' }
        ]
      };

      await emitModuleEvent({
        req,
        action: 'UPDATE',
        tableName: 'CompanyDetails',
        recordId: savedRecord?.id || 'TAX_SETTINGS',
        newValue: { companyName: name, companyGstin: gstin, companyPan: pan, companyMobile: mobile },
        notificationType: 'TAX_SETTINGS_UPDATED',
        referenceType: 'TAX_SETTINGS',
        referenceId: savedRecord?.id || 'TAX_SETTINGS',
        message: `Tax & Company settings updated (${name}, GSTIN: ${gstin}).`,
        metadata: { companyName: name, companyGstin: gstin },
      });

      res.json({ success: true, settings });
    } catch (error) {
      console.error('[Tax Controller] Error saving company details to Postgres:', error);
      next(error);
    }
  }
}

module.exports = {
  TaxController: new TaxController(),
  getTaxSettingsData
};
