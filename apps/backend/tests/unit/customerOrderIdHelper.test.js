const {
  getCustomerCodePrefix,
  buildPortalOrderPrefix,
  assignCustomerOrderNumbers
} = require('../../src/utils/customerOrderIdHelper');

describe('customerOrderIdHelper deterministic CP ID matching', () => {
  test('generates Indian FY & IST month prefix matching customer portal format', () => {
    expect(getCustomerCodePrefix('GK ASSOCIATES')).toBe('GK');
    expect(getCustomerCodePrefix('GURUKSHETRA VENDING')).toBe('GU');
    expect(getCustomerCodePrefix('A')).toBe('AX');
    // 2026-10-28T12:00:00Z -> Oct 2026 IST -> FY 26-27, Month 10
    expect(buildPortalOrderPrefix('GK ASSOCIATES', '2026-10-28T12:00:00Z')).toBe('CPGK262710');
    // 2026-12-29T10:00:00Z -> Dec 2026 IST -> FY 26-27, Month 12
    expect(buildPortalOrderPrefix('GK ASSOCIATES', '2026-12-29T10:00:00Z')).toBe('CPGK262712');
    // 2027-01-15T10:00:00Z -> Jan 2027 IST -> still FY 26-27, Month 01
    expect(buildPortalOrderPrefix('GK ASSOCIATES', '2027-01-15T10:00:00Z')).toBe('CPGK262701');
  });

  test('assigns exact same sequential CP IDs as customer portal and reserves portal order numbers', () => {
    const portalOrders = [
      { id: 'po-1', customerId: 'cust-gk', orderNumber: 'CPGK2627120001', status: 'ORDER_PLACED', paymentStatus: 'UNPAID', createdAt: '2026-12-29T09:00:00Z' },
      { id: 'po-2', customerId: 'cust-gk', orderNumber: 'CPGK2627120002', status: 'ORDER_PLACED', paymentStatus: 'UNPAID', createdAt: '2026-12-29T10:00:00Z' }
    ];
    const erpOrders = [
      // October legacy invoice #1 -> CPGK2627100001
      { id: 'inv-5', customerId: 'cust-gk', type: 'Invoice', customer: { name: 'GK ASSOCIATES' }, createdAt: '2026-10-24T12:00:00Z', paymentStatus: 'PENDING' },
      // October legacy invoice #2 -> CPGK2627100002
      { id: 'inv-6', customerId: 'cust-gk', type: 'Invoice', customer: { name: 'GK ASSOCIATES' }, createdAt: '2026-10-28T12:00:00Z', paymentStatus: 'PENDING' },
      // December legacy SO (after 2 unlinked portal orders 0001 & 0002) -> CPGK2627120003
      { id: 'so-8', customerId: 'cust-gk', type: 'Sales Order', customer: { name: 'GK ASSOCIATES' }, createdAt: '2026-12-28T12:00:00Z', paymentStatus: 'PENDING' },
      // Converted SO -> Invoice pair shares the invoice's ID
      { id: 'so-old', customerId: 'cust-gk', type: 'Sales Order', customer: { name: 'GK ASSOCIATES' }, createdAt: '2026-12-18T12:00:00Z', paymentStatus: 'PAID' },
      { id: 'inv-8', customerId: 'cust-gk', type: 'Invoice', sourceOrderId: 'so-old', customer: { name: 'GK ASSOCIATES' }, createdAt: '2026-12-19T12:00:00Z', paymentStatus: 'PAID' }
    ];

    const map = assignCustomerOrderNumbers({ erpOrders, portalOrders });

    expect(map.get('inv-5').orderNumber).toBe('CPGK2627100001');
    expect(map.get('inv-6').orderNumber).toBe('CPGK2627100002');
    // Dec order inv-8 (19 Dec) comes before so-8 (28 Dec); both after reserved 0001 & 0002
    expect(map.get('inv-8').orderNumber).toBe('CPGK2627120003');
    expect(map.get('so-old').orderNumber).toBe('CPGK2627120003');
    expect(map.get('so-8').orderNumber).toBe('CPGK2627120004');
  });

  test('keeps real linked portal orderNumber when linked to ERP order', () => {
    const map = assignCustomerOrderNumbers({
      portalOrders: [
        {
          id: 'po-linked',
          customerId: 'cust-gu',
          orderNumber: 'CPGU2627120001',
          erpSalesOrderId: 'so-gu-1',
          status: 'ON_PRODUCTION',
          paymentStatus: 'UNPAID',
          createdAt: '2026-12-29T08:00:00Z'
        }
      ],
      erpOrders: [
        { id: 'so-gu-1', customerId: 'cust-gu', type: 'Sales Order', customer: { name: 'GURUKSHETRA' }, createdAt: '2026-12-29T08:30:00Z' }
      ]
    });

    expect(map.get('so-gu-1').orderNumber).toBe('CPGU2627120001');
    expect(map.get('so-gu-1').source).toBe('PORTAL');
    expect(map.get('so-gu-1').portalOrderId).toBe('po-linked');
  });
});
