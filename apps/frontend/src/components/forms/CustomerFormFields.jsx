import { MapPin, MessageCircle, Phone } from 'lucide-react';
import DatePicker from '@/components/ui/DatePicker';
import {
  PhoneCountryInput,
  StrictEmailInput,
  StructuredAddressInput,
} from '@/components/forms/SupplierFormFields';
import { formatDateToLocalYmd } from '@/utils/customerFormUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * Reusable Customer Form Fields used across:
 * - Add / Edit Customer Page (/parties/customers/add & /parties/customers/edit/:id)
 * - Quick Add Customer Modal (/sales/order, /sales/billing, /production/orders/add)
 *
 * Reuses PhoneCountryInput, StrictEmailInput, and StructuredAddressInput from SupplierFormFields.
 * Opening Balance and Credit Limit are intentionally removed from the UI.
 */
export default function CustomerFormFields({
  form,
  setForm,
  errors = {},
  onClearError,
  variant = 'page', // 'page' (3-col) | 'modal' (2-col)
  autoFocusName = false,
}) {
  const isModal = variant === 'modal';
  const gridCls = isModal ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-3';
  const fullSpanCls = isModal ? 'md:col-span-2' : 'md:col-span-3';
  const labelCls = isModal
    ? 'text-[10.5px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wide'
    : 'text-[10px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wide';
  const inputCls =
    'w-full px-3 py-2 border border-slate-200 rounded-xl bg-white dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 h-9 font-semibold text-xs transition-all';

  const setField = (key, value) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (next.whatsappSameAsPhone && key === 'phone') {
        next.whatsappCountryIso = next.phoneCountryIso;
        next.whatsappCountryCode = next.phoneCountryCode;
        next.whatsappNumber = next.phone;
      }
      if (
        next.sameAsDeliveryAddress &&
        (key === 'addressLine1' || key === 'addressLine2' || key === 'addressLine3')
      ) {
        next.deliveryAddressLine1 = next.addressLine1;
        next.deliveryAddressLine2 = next.addressLine2;
        next.deliveryAddressLine3 = next.addressLine3;
      }
      return next;
    });
    if (onClearError) onClearError(key);
  };

  const handleToggleWhatsappSame = (checked) => {
    setForm((prev) => ({
      ...prev,
      whatsappSameAsPhone: checked,
      whatsappCountryIso: checked ? prev.phoneCountryIso : prev.whatsappCountryIso,
      whatsappCountryCode: checked ? prev.phoneCountryCode : prev.whatsappCountryCode,
      whatsappNumber: checked ? prev.phone : prev.whatsappNumber,
    }));
    onClearError?.('whatsappNumber');
  };

  const handleToggleSameAsDelivery = (checked) => {
    setForm((prev) => ({
      ...prev,
      sameAsDeliveryAddress: checked,
      deliveryAddressLine1: checked ? prev.addressLine1 : prev.deliveryAddressLine1,
      deliveryAddressLine2: checked ? prev.addressLine2 : prev.deliveryAddressLine2,
      deliveryAddressLine3: checked ? prev.addressLine3 : prev.deliveryAddressLine3,
    }));
    onClearError?.('deliveryAddress');
  };

  const nameInput = (
    <div className="space-y-1">
      <label className={labelCls}>
        {isModal ? 'Customer Name / Entity' : 'Name'} <span className="text-rose-500">*</span>
      </label>
      <input
        type="text"
        autoFocus={autoFocusName}
        value={form.name}
        onChange={(e) => setField('name', e.target.value)}
        className={`${inputCls} ${errors.name ? 'border-rose-400 ring-1 ring-rose-400/30' : ''}`}
        placeholder={isModal ? 'e.g. Ramesh Agencies / John Doe' : 'Customer Name'}
      />
      {errors.name && <p className="text-[10.5px] font-semibold text-rose-500">{errors.name}</p>}
    </div>
  );

  const customerTypeInput = (
    <div className="space-y-1">
      <label className={labelCls}>Customer Type</label>
      <SearchableSelect
        value={form.customerType}
        onChange={(e) => setField('customerType', e.target.value)}
        className={inputCls}
      >
        <option value="B2B">B2B (Business / Distributor / Wholesale)</option>
        <option value="RETAIL">Customer / Retail (Individual / Walk-In)</option>
        <option value="WHOLESALE">Wholesale Client</option>
        <option value="DISTRIBUTOR">Distributor</option>
      </SearchableSelect>
    </div>
  );

  const mobileInput = (
    <div className="space-y-1">
      <label className={`${labelCls} inline-flex items-center gap-1`}>
        <Phone className="w-3 h-3 text-indigo-500" />
        Mobile Number <span className="text-rose-500">*</span>
      </label>
      <PhoneCountryInput
        countryIso={form.phoneCountryIso}
        value={form.phone}
        compact
        error={errors.phone}
        onChangeCountry={(iso, dial, nextDigits) => {
          setForm((prev) => ({
            ...prev,
            phoneCountryIso: iso,
            phoneCountryCode: dial,
            phone: nextDigits,
            ...(prev.whatsappSameAsPhone
              ? {
                  whatsappCountryIso: iso,
                  whatsappCountryCode: dial,
                  whatsappNumber: nextDigits,
                }
              : {}),
          }));
          onClearError?.('phone');
          if (form.whatsappSameAsPhone) onClearError?.('whatsappNumber');
        }}
        onChangeNumber={(digits) => setField('phone', digits)}
      />
    </div>
  );

  const whatsappInput = (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className={`${labelCls} inline-flex items-center gap-1`}>
          <MessageCircle className="w-3 h-3 text-emerald-500" />
          WhatsApp Number
        </label>
        <label className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={Boolean(form.whatsappSameAsPhone)}
            onChange={(e) => handleToggleWhatsappSame(e.target.checked)}
            className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
          />
          WhatsApp number same as mobile number
        </label>
      </div>
      <fieldset
        disabled={Boolean(form.whatsappSameAsPhone)}
        className="min-w-0 border-0 p-0 m-0 disabled:opacity-65"
      >
        <PhoneCountryInput
          countryIso={form.whatsappSameAsPhone ? form.phoneCountryIso : form.whatsappCountryIso}
          value={form.whatsappSameAsPhone ? form.phone : form.whatsappNumber}
          compact
          error={form.whatsappSameAsPhone ? '' : errors.whatsappNumber}
          onChangeCountry={(iso, dial, nextDigits) => {
            setForm((prev) => ({
              ...prev,
              whatsappCountryIso: iso,
              whatsappCountryCode: dial,
              whatsappNumber: nextDigits,
            }));
            onClearError?.('whatsappNumber');
          }}
          onChangeNumber={(digits) => setField('whatsappNumber', digits)}
        />
      </fieldset>
    </div>
  );

  const emailInput = (
    <div className="space-y-1">
      <label className={labelCls}>Email (Optional)</label>
      <StrictEmailInput
        value={form.email}
        compact
        error={errors.email}
        onChange={(val) => setField('email', val)}
        placeholder="customer@domain.com"
      />
    </div>
  );

  const gstinInput = (
    <div className="space-y-1">
      <label className={labelCls}>GSTIN / GST Number</label>
      <input
        type="text"
        value={form.gstin}
        onChange={(e) => setField('gstin', e.target.value.toUpperCase().replace(/\s+/g, ''))}
        className={`${inputCls} font-mono uppercase font-bold ${
          errors.gstin ? 'border-rose-400 ring-1 ring-rose-400/30' : ''
        }`}
        placeholder="e.g. 33AABCL0702C1ZG"
        maxLength={15}
      />
      {errors.gstin && <p className="text-[10.5px] font-semibold text-rose-500">{errors.gstin}</p>}
    </div>
  );

  const discountInput = (
    <div className="space-y-1">
      <label className={labelCls}>Default Discount (%)</label>
      <input
        type="number"
        min="0"
        max="100"
        step="0.01"
        value={form.defaultDiscount}
        onChange={(e) => setField('defaultDiscount', e.target.value)}
        className={`${inputCls} font-mono font-bold ${
          errors.defaultDiscount ? 'border-rose-400 ring-1 ring-rose-400/30' : ''
        }`}
        placeholder="0.00"
      />
      {errors.defaultDiscount && (
        <p className="text-[10.5px] font-semibold text-rose-500">{errors.defaultDiscount}</p>
      )}
    </div>
  );

  const dobInput = (
    <div className="space-y-1">
      <label className={labelCls}>Date of Birth</label>
      <DatePicker
        value={form.dob || null}
        onChange={(date) => setField('dob', formatDateToLocalYmd(date))}
        modalTitle="Date of Birth"
        placeholder="dd-mm-yyyy"
        triggerClassName="h-9 text-xs rounded-xl font-semibold border-slate-200 bg-white dark:bg-slate-950"
      />
    </div>
  );

  const doaInput = (
    <div className="space-y-1">
      <label className={labelCls}>Date of Anniversary</label>
      <DatePicker
        value={form.doa || null}
        onChange={(date) => setField('doa', formatDateToLocalYmd(date))}
        modalTitle="Date of Anniversary"
        placeholder="dd-mm-yyyy"
        triggerClassName="h-9 text-xs rounded-xl font-semibold border-slate-200 bg-white dark:bg-slate-950"
      />
    </div>
  );

  return (
    <div className={`grid ${gridCls} gap-4`}>
      {isModal ? (
        <>
          {nameInput}
          {customerTypeInput}
          {mobileInput}
          {whatsappInput}
          {emailInput}
          {gstinInput}
          {doaInput}
          {discountInput}
        </>
      ) : (
        <>
          {nameInput}
          {mobileInput}
          {whatsappInput}
          {emailInput}
          {customerTypeInput}
          {gstinInput}
          {discountInput}
          {dobInput}
          {doaInput}
        </>
      )}

      {/* Structured 3-Line Primary Address + Delivery Address */}
      <div className={`${fullSpanCls} grid grid-cols-1 lg:grid-cols-2 gap-4`}>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className={`${labelCls} inline-flex items-center gap-1.5`}>
              <MapPin className="w-3.5 h-3.5 text-indigo-500" /> Address
            </label>
            <span className="text-[9.5px] font-medium text-slate-400">3-line format</span>
          </div>
          <StructuredAddressInput
            compact={isModal}
            line1={form.addressLine1}
            line2={form.addressLine2}
            line3={form.addressLine3}
            onChangeLine={(lineKey, val) => {
              const mapKey =
                lineKey === 'line1'
                  ? 'addressLine1'
                  : lineKey === 'line2'
                  ? 'addressLine2'
                  : 'addressLine3';
              setField(mapKey, val);
            }}
          />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className={`${labelCls} inline-flex items-center gap-1.5`}>
              <MapPin className="w-3.5 h-3.5 text-emerald-500" /> Delivery Address
            </label>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(form.sameAsDeliveryAddress)}
                onChange={(e) => handleToggleSameAsDelivery(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
              />
              Same as Delivery Address
            </label>
          </div>
          <StructuredAddressInput
            compact={isModal}
            disabled={Boolean(form.sameAsDeliveryAddress)}
            prefixLabel="Delivery "
            line1={form.sameAsDeliveryAddress ? form.addressLine1 : form.deliveryAddressLine1}
            line2={form.sameAsDeliveryAddress ? form.addressLine2 : form.deliveryAddressLine2}
            line3={form.sameAsDeliveryAddress ? form.addressLine3 : form.deliveryAddressLine3}
            onChangeLine={(lineKey, val) => {
              const mapKey =
                lineKey === 'line1'
                  ? 'deliveryAddressLine1'
                  : lineKey === 'line2'
                  ? 'deliveryAddressLine2'
                  : 'deliveryAddressLine3';
              setField(mapKey, val);
              onClearError?.('deliveryAddress');
            }}
          />
          {errors.deliveryAddress && (
            <p className="text-[10.5px] font-semibold text-rose-500">{errors.deliveryAddress}</p>
          )}
          <span className="block text-[10px] text-slate-400">
            {form.sameAsDeliveryAddress
              ? 'Auto-filled from primary address'
              : 'Enter delivery address or tick checkbox to auto-fill'}
          </span>
        </div>
      </div>

      {/* Note */}
      <div className={`${fullSpanCls} space-y-1`}>
        <label className={labelCls}>Note</label>
        <textarea
          rows={2}
          value={form.note}
          onChange={(e) => setField('note', e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-xs font-semibold resize-none"
          placeholder="Additional notes..."
        />
      </div>
    </div>
  );
}
