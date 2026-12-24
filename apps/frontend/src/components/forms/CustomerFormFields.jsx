import { MapPin, MessageCircle, Phone } from 'lucide-react';
import {
  PhoneCountryInput,
  StrictEmailInput,
  StructuredAddressInput,
} from '@/components/forms/SupplierFormFields';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * Compact Customer Form Fields — displays only core required & operational fields:
 * Name, Customer Type, Mobile, WhatsApp (synced toggle), Email, GSTIN, Address (3-line),
 * Delivery Address (expands only when different), and Note.
 *
 * Opening Balance, Credit Limit, DOB, Anniversary, and Default Discount are excluded
 * from the visible form (existing DB values remain preserved during edits).
 */
export default function CustomerFormFields({
  form,
  setForm,
  errors = {},
  onClearError,
  variant = 'page', // 'page' | 'modal'
  autoFocusName = false,
}) {
  const isModal = variant === 'modal';
  const labelCls =
    'text-[9.5px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide leading-none';
  const inputCls =
    'w-full h-9 px-2.5 py-1 border border-slate-200 rounded-lg bg-white dark:bg-slate-950 dark:border-slate-700/80 dark:text-white focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/25 font-semibold text-[11px] transition-all';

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

  const syncedWaText = `${form.phoneCountryCode || '+91'} ${form.phone || '—'}`.trim();

  return (
    <div className="space-y-2.5 min-w-0">
      {/* Row 1: Core Identity & Contact */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${isModal ? 'lg:grid-cols-2' : 'lg:grid-cols-4'} gap-2`}>
        {/* Customer Name */}
        <div className="space-y-1 min-w-0">
          <label className={labelCls}>
            Customer Name <span className="text-rose-500">*</span>
          </label>
          <input
            type="text"
            autoFocus={autoFocusName}
            value={form.name}
            onChange={(e) => setField('name', e.target.value)}
            className={`${inputCls} ${errors.name ? 'border-rose-400 ring-1 ring-rose-400/30' : ''}`}
            placeholder="e.g. Ramesh Agencies"
          />
          {errors.name && <p className="text-[10px] font-semibold text-rose-500">{errors.name}</p>}
        </div>

        {/* Customer Type */}
        <div className="space-y-1 min-w-0">
          <label className={labelCls}>Customer Type</label>
          <SearchableSelect
            value={form.customerType}
            onChange={(e) => setField('customerType', e.target.value)}
            className={inputCls}
          >
            <option value="B2B">B2B / Business</option>
            <option value="RETAIL">Retail / Individual</option>
            <option value="WHOLESALE">Wholesale</option>
            <option value="DISTRIBUTOR">Distributor</option>
          </SearchableSelect>
        </div>

        {/* Mobile Number */}
        <div className="space-y-1 min-w-0">
          <label className={`${labelCls} inline-flex items-center gap-1`}>
            <Phone className="w-2.5 h-2.5 text-indigo-500 shrink-0" />
            <span>Mobile Number</span> <span className="text-rose-500">*</span>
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

        {/* WhatsApp Number */}
        <div className="space-y-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <label className={`${labelCls} inline-flex items-center gap-1 truncate`}>
              <MessageCircle className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
              <span>WhatsApp</span>
            </label>
            <label className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-400 cursor-pointer select-none whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                checked={Boolean(form.whatsappSameAsPhone)}
                onChange={(e) => handleToggleWhatsappSame(e.target.checked)}
                className="w-3 h-3 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              Same as mobile
            </label>
          </div>
          {form.whatsappSameAsPhone ? (
            <div className="h-9 px-2.5 rounded-lg border border-dashed border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20 flex items-center text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300 truncate">
              {syncedWaText}
            </div>
          ) : (
            <PhoneCountryInput
              countryIso={form.whatsappCountryIso}
              value={form.whatsappNumber}
              compact
              error={errors.whatsappNumber}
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
          )}
        </div>
      </div>

      {/* Row 2: Email, GSTIN & Note */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        <div className="space-y-1 min-w-0">
          <label className={labelCls}>Email (Optional)</label>
          <StrictEmailInput
            value={form.email}
            compact
            error={errors.email}
            onChange={(val) => setField('email', val)}
            placeholder="customer@domain.com"
          />
        </div>

        <div className="space-y-1 min-w-0">
          <label className={labelCls}>GSTIN / GST No.</label>
          <input
            type="text"
            value={form.gstin}
            onChange={(e) => setField('gstin', e.target.value.toUpperCase().replace(/\s+/g, ''))}
            className={`${inputCls} h-9 font-mono uppercase font-bold ${
              errors.gstin ? 'border-rose-400 ring-1 ring-rose-400/30' : ''
            }`}
            placeholder="33AABCL0702C1ZG"
            maxLength={15}
          />
          {errors.gstin && <p className="text-[10px] font-semibold text-rose-500">{errors.gstin}</p>}
        </div>

        <div className="space-y-1 min-w-0 sm:col-span-2 lg:col-span-1">
          <label className={labelCls}>Note (Optional)</label>
          <input
            type="text"
            value={form.note}
            onChange={(e) => setField('note', e.target.value)}
            className={`${inputCls} h-9 font-medium`}
            placeholder="Short remark..."
          />
        </div>
      </div>

      {/* Row 3: Primary Address (+ collapsible Delivery Address) */}
      <div className={`grid grid-cols-1 ${form.sameAsDeliveryAddress ? '' : 'lg:grid-cols-2'} gap-2`}>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30 p-2 sm:p-2.5 space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className={`${labelCls} inline-flex items-center gap-1`}>
              <MapPin className="w-3 h-3 text-indigo-500 shrink-0" />
              <span>Address</span>
            </label>
            <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={Boolean(form.sameAsDeliveryAddress)}
                onChange={(e) => handleToggleSameAsDelivery(e.target.checked)}
                className="w-3 h-3 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
              />
              Same for delivery
            </label>
          </div>
          <StructuredAddressInput
            compact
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

        {!form.sameAsDeliveryAddress && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30 p-2 sm:p-2.5 space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <label className={`${labelCls} inline-flex items-center gap-1`}>
                <MapPin className="w-3 h-3 text-emerald-500 shrink-0" />
                <span>Delivery Address</span>
              </label>
              <span className="text-[9px] font-medium text-slate-400">Different shipping location</span>
            </div>
            <StructuredAddressInput
              compact
              prefixLabel="Delivery "
              line1={form.deliveryAddressLine1}
              line2={form.deliveryAddressLine2}
              line3={form.deliveryAddressLine3}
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
              <p className="text-[10px] font-semibold text-rose-500">{errors.deliveryAddress}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
