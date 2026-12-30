const {
  normalizeSafeTrackingUrl,
  validateShipmentTrackingInput,
  sanitizeTrackingForCustomer,
  COURIER_PRESETS
} = require('../../src/database/migrations/ensure_shipment_tracking_schema');

describe('shipment tracking validation & customer sanitization', () => {
  test('validates required fields and accepts valid courier tracking payload', () => {
    const missing = validateShipmentTrackingInput({});
    expect(missing.valid).toBe(false);
    expect(missing.errors).toEqual(
      expect.arrayContaining([
        'Courier Company is required.',
        'Valid Tracking Website URL (http/https) is required.',
        'AWB / Tracking Number is required.'
      ])
    );

    const ok = validateShipmentTrackingInput({
      courierCompany: 'DTDC',
      trackingUrl: 'www.dtdc.in/tracking.asp',
      awbNumber: 'D123456789',
      consignmentId: 'CN123456',
      referenceDocNo: 'INV000123',
      dispatchDate: '2026-12-29',
      destinationPincode: '600093',
      customerMobile: '9876543210',
      expectedDeliveryDate: '2027-01-02'
    });
    expect(ok.valid).toBe(true);
    expect(ok.data.trackingUrl).toBe('https://www.dtdc.in/tracking.asp');
    expect(ok.data.awbNumber).toBe('D123456789');
    expect(ok.data.destinationPincode).toBe('600093');
  });

  test('rejects unsafe URL protocols and malformed pincodes', () => {
    expect(normalizeSafeTrackingUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeSafeTrackingUrl('data:text/html,hi')).toBeNull();
    expect(normalizeSafeTrackingUrl('https://www.dtdc.in/tracking.asp')).toBe('https://www.dtdc.in/tracking.asp');

    const badPin = validateShipmentTrackingInput({
      courierCompany: 'DTDC',
      trackingUrl: 'https://www.dtdc.in/tracking.asp',
      awbNumber: 'D123',
      destinationPincode: '6000'
    });
    expect(badPin.valid).toBe(false);
    expect(badPin.errors).toContain('Destination Pincode must be 6 digits.');
  });

  test('sanitizeTrackingForCustomer strips internal INV/SO references and staff metadata', () => {
    const safe = sanitizeTrackingForCustomer(
      {
        courierCompany: 'DTDC',
        trackingUrl: 'https://www.dtdc.in/tracking.asp',
        awbNumber: 'D123456789',
        consignmentId: 'CN123456',
        referenceDocNo: 'INV000123',
        dispatchDate: '2026-12-29',
        destinationPincode: '600093',
        customerMobile: '9876543210',
        expectedDeliveryDate: '2027-01-02',
        notes: 'Dispatched against INV000123 via DTDC',
        updatedBy: 'admin-user-id'
      },
      'CPGK2627120002'
    );

    expect(safe.orderNumber).toBe('CPGK2627120002');
    expect(safe.referenceDocNo).toBeUndefined();
    expect(safe.updatedBy).toBeUndefined();
    expect(safe.notes).not.toMatch(/INV000123/);
    expect(safe.courierCompany).toBe('DTDC');
    expect(safe.trackingUrl).toBe('https://www.dtdc.in/tracking.asp');
    expect(safe.awbNumber).toBe('D123456789');
  });

  test('COURIER_PRESETS contains valid https URLs including DTDC and BlueDart', () => {
    const names = COURIER_PRESETS.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['DTDC', 'BlueDart', 'Delhivery']));
    for (const preset of COURIER_PRESETS) {
      expect(normalizeSafeTrackingUrl(preset.trackingUrl)).toBeTruthy();
    }
  });

  test('passes through interlinked logistics fields (shippingMethod, vehicleNo, ewayBillNo)', () => {
    const res = validateShipmentTrackingInput({
      courierCompany: 'SK BALU TRANSPORT',
      trackingUrl: 'https://www.dtdc.in/tracking.asp',
      awbNumber: 'LR-000123',
      shippingMethod: 'Road Transport',
      vehicleNo: 'TN-01-AB-1234',
      ewayBillNo: '123456789012',
      referenceDocNo: 'CPBL2627120001'
    });
    expect(res.valid).toBe(true);
    expect(res.data.shippingMethod).toBe('Road Transport');
    expect(res.data.vehicleNo).toBe('TN-01-AB-1234');
    expect(res.data.ewayBillNo).toBe('123456789012');
    expect(res.data.referenceDocNo).toBe('CPBL2627120001');
  });
});
