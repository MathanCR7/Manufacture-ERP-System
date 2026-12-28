/**
 * Safely removes all invoices (and dependent payments, credit notes,
 * dunning attempts, payment advices & plan change events) for a given
 * customer while preserving ALL users, user_access, roles, ERP instances,
 * discount rules, billing settings, and admin accounts.
 *
 * Usage:
 *   node scripts/reset-customer-invoices.js "VITTA INDUSTRIES"            # dry run
 *   node scripts/reset-customer-invoices.js "VITTA INDUSTRIES" --confirm  # execute
 */
require('dotenv').config({ quiet: true });
const prisma = require('../src/lib/prisma');
const { startOfDayUTC } = require('../src/lib/dates');

async function main() {
  const args = process.argv.slice(2);
  const confirm = args.includes('--confirm');
  const customerName = args.find((a) => !a.startsWith('--'));

  if (!customerName) {
    console.error('Usage: node scripts/reset-customer-invoices.js "<COMPANY_NAME>" [--confirm]');
    process.exit(1);
  }

  const customer = await prisma.customer.findFirst({
    where: {
      OR: [
        { name: { equals: customerName, mode: 'insensitive' } },
        { code: { equals: customerName, mode: 'insensitive' } },
      ],
    },
    include: {
      _count: {
        select: {
          users: true,
          invoices: true,
          payments: true,
          paymentAdvices: true,
          creditNotes: true,
          dunningAttempts: true,
          planChangeEvents: true,
        },
      },
    },
  });

  if (!customer) {
    console.error(`Company not found: "${customerName}"`);
    process.exit(1);
  }

  const invoiceIds = (
    await prisma.invoice.findMany({
      where: { customerId: customer.id },
      select: { id: true, invoiceNumber: true, status: true, totalPaise: true },
      orderBy: { invoiceNumber: 'asc' },
    })
  );

  console.log('Target company:', customer.name, `(${customer.code})`);
  console.log('Existing counts:', customer._count);
  console.log('Invoices to remove:', invoiceIds.map((i) => `${i.invoiceNumber} (${i.status})`));
  console.log('Preserved users count:', customer._count.users);

  if (!confirm) {
    console.log('\nDRY RUN ONLY — pass --confirm to delete the invoices above and reset billing dates.');
    return;
  }

  const resetDate = startOfDayUTC(customer.startDate || new Date());

  const summary = await prisma.$transaction(async (tx) => {
    const deletedDunning = await tx.dunningAttempt.deleteMany({ where: { customerId: customer.id } });
    const deletedCreditNotes = await tx.creditNote.deleteMany({ where: { customerId: customer.id } });
    const deletedPayments = await tx.payment.deleteMany({ where: { customerId: customer.id } });
    const deletedAdvices = await tx.paymentAdvice.deleteMany({ where: { customerId: customer.id } });
    const deletedPlanChanges = await tx.planChangeEvent.deleteMany({ where: { customerId: customer.id } });
    const deletedInvoices = await tx.invoice.deleteMany({ where: { customerId: customer.id } });

    const updatedCustomer = await tx.customer.update({
      where: { id: customer.id },
      data: {
        paidThroughDate: null,
        advanceBalancePaise: 0,
        setupFeeBilled: false,
        nextBillingDate: resetDate,
        baseFeePaise: 0,
        setupFeePaise: 0,
        hostingFeePaise: 0,
        storageAddonPaise: 0,
        minimumChargePaise: 0,
        lateFeePaise: 0,
        addonModulesJson: null,
      },
      select: {
        id: true,
        name: true,
        startDate: true,
        nextBillingDate: true,
        paidThroughDate: true,
        advanceBalancePaise: true,
        billingMethod: true,
        baseFeePaise: true,
      },
    });

    await tx.auditLog.create({
      data: {
        adminUsername: 'system-script',
        action: 'CUSTOMER_INVOICES_RESET',
        entityType: 'Customer',
        entityId: customer.id,
        details: {
          customerName: customer.name,
          removedInvoices: invoiceIds.map((i) => i.invoiceNumber),
          deletedCounts: {
            dunningAttempts: deletedDunning.count,
            creditNotes: deletedCreditNotes.count,
            payments: deletedPayments.count,
            paymentAdvices: deletedAdvices.count,
            planChangeEvents: deletedPlanChanges.count,
            invoices: deletedInvoices.count,
          },
          preservedUsers: customer._count.users,
          mode: 'USERS_AND_ROLES_ONLY',
        },
      },
    });

    return {
      deletedDunning: deletedDunning.count,
      deletedCreditNotes: deletedCreditNotes.count,
      deletedPayments: deletedPayments.count,
      deletedAdvices: deletedAdvices.count,
      deletedPlanChanges: deletedPlanChanges.count,
      deletedInvoices: deletedInvoices.count,
      updatedCustomer,
    };
  });

  console.log('\nRESET_COMPLETE:', JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error('RESET_FAILED:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
