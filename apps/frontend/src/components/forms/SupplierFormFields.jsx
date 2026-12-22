import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  MapPin,
  Plus,
  Search,
  Trash2,
  X,
  Phone,
  Mail,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { Button } from '@/components/ui/button';
import {
  COUNTRY_PHONE_CODES,
  DEFAULT_COUNTRY_CODE,
  getCountryByIsoCode,
  sanitizePhoneDigits,
  validatePhoneForCountry,
} from '@/constants/countryPhoneCodes';
import {
  blockEmailSpaceBeforeInput,
  blockEmailSpaceKeyDown,
  sanitizeStrictEmail,
  validateStrictEmail,
} from '@/utils/emailInputUtils';

/**
 * Searchable Country Code + Digit-Slot Mobile Number Input.
 * - Defaults to India (+91, 10 digits)
 * - Blocks spaces, letters, and symbols (only 0-9 allowed)
 * - Displays exact N underscore slots matching selected country's mobile digit count
 */
export function PhoneCountryInput({
  countryIso = DEFAULT_COUNTRY_CODE,
  value = '',
  onChangeCountry,
  onChangeNumber,
  error = '',
  compact = false,
  autoFocus = false,
  inputId,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const country = useMemo(() => getCountryByIsoCode(countryIso), [countryIso]);
  const digits = sanitizePhoneDigits(value, country);
  const slotCount = country.digits || 10;
  const maxLen = country.maxDigits || slotCount;
  const remaining = Math.max(0, slotCount - digits.length);
  const slotDisplay = digits + '_'.repeat(remaining);
  const check = validatePhoneForCountry(digits, country);

  const filteredCountries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return COUNTRY_PHONE_CODES;
    return COUNTRY_PHONE_CODES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.dialCode.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
    );
  }, [search]);

  useEffect(() => {
    if (!open) return undefined;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const handleKeyDown = (e) => {
    const ctrlKeys = ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End'];
    if (ctrlKeys.includes(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space' || !/^[0-9]$/.test(e.key)) {
      e.preventDefault();
    }
  };

  const handleBeforeInput = (e) => {
    if (e.data && /[^0-9]/.test(e.data)) {
      const cleaned = e.data.replace(/[^0-9]/g, '');
      if (!cleaned) e.preventDefault();
    }
  };

  const handleChange = (e) => {
    const cleaned = sanitizePhoneDigits(e.target.value, country);
    onChangeNumber?.(cleaned);
  };

  const handleSelectCountry = (c) => {
    const nextDigits = sanitizePhoneDigits(digits, c);
    onChangeCountry?.(c.code, c.dialCode, nextDigits);
    setOpen(false);
    setSearch('');
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const heightCls = compact ? 'h-9' : 'h-10';
  const showError = Boolean(error) || (digits.length > 0 && !check.valid && !focused);

  return (
    <div ref={containerRef} className="relative space-y-1">
      <div
        className={`flex items-stretch rounded-xl border bg-white dark:bg-slate-950 transition-all ${heightCls} ${
          showError
            ? 'border-rose-400 dark:border-rose-700 ring-1 ring-rose-400/30'
            : focused
            ? 'border-indigo-500 ring-2 ring-indigo-500/20'
            : 'border-slate-200 dark:border-slate-800 hover:border-indigo-400'
        }`}
      >
        {/* Country Code Selector */}
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex items-center gap-1 px-2.5 border-r border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 rounded-l-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-indigo-50/60 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
          title={`${country.name} (${country.dialCode}) — ${slotCount} digits`}
        >
          <span className="text-sm leading-none">{country.flag}</span>
          <span className="font-mono text-[11px]">{country.dialCode}</span>
          <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {/* Digit-Slot Masked Input */}
        <div
          className="relative flex-1 min-w-0 flex items-center cursor-text"
          onClick={() => inputRef.current?.focus()}
        >
          {/* Visual slot overlay matching typed digits + remaining underscores */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center px-2.5 font-mono text-xs font-bold tracking-[0.2em] overflow-hidden whitespace-nowrap select-none"
          >
            <span className="text-slate-900 dark:text-white">{digits}</span>
            <span className="text-slate-300 dark:text-slate-600">{'_'.repeat(remaining)}</span>
          </div>
          <input
            ref={inputRef}
            id={inputId}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            autoFocus={autoFocus}
            maxLength={maxLen}
            value={digits}
            onKeyDown={handleKeyDown}
            onBeforeInput={handleBeforeInput}
            onChange={handleChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            aria-label={`Mobile number (${country.name}, ${country.minDigits === country.maxDigits ? `${country.digits} digits` : `${country.minDigits} to ${country.maxDigits} digits`})`}
            className="relative z-10 w-full h-full px-2.5 bg-transparent font-mono text-xs font-bold tracking-[0.2em] text-transparent caret-indigo-600 dark:caret-indigo-400 focus:outline-none"
          />
        </div>

        {/* Live Digit Counter */}
        <span
          className={`flex items-center px-2 text-[10px] font-mono font-bold shrink-0 rounded-r-xl ${
            check.valid
              ? 'text-emerald-600 dark:text-emerald-400'
              : digits.length > 0
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-slate-400'
          }`}
          title={`Slot preview: ${country.dialCode} ${slotDisplay}`}
        >
          {digits.length}/{slotCount}
        </span>
      </div>

      {/* Country Search Dropdown */}
      {open && (
        <div className="absolute left-0 top-full mt-1 z-[1000010] w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 bg-slate-50/70 dark:bg-slate-950/60">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search country or +code..."
              className="w-full text-xs bg-transparent text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
            {filteredCountries.length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-400">No country found</div>
            ) : (
              filteredCountries.map((c) => {
                const selected = c.code === country.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => handleSelectCountry(c)}
                    className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                      selected
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-bold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-base leading-none shrink-0">{c.flag}</span>
                      <span className="truncate">{c.name}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0 font-mono text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">{c.dialCode}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[9.5px] font-bold text-slate-500 dark:text-slate-400">
                        {c.minDigits === c.maxDigits ? `${c.digits}d` : `${c.minDigits}-${c.maxDigits}d`}
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {showError && (
        <p className="text-[10.5px] font-semibold text-rose-500 leading-tight">
          {error || check.error}
        </p>
      )}
    </div>
  );
}

/**
 * Strict Email Input enforcing every rule live:
 * - Auto-lowercase a-z only
 * - 0-9 and . _ % + - allowed
 * - No spaces allowed (blocked on keypress & stripped on paste)
 * - Exactly one @, no consecutive dots (..), no leading/trailing dot in local part
 * - Valid domain and extension min 2 letters
 * Displays only a clean progress bar (no rule pill chips).
 */
export function StrictEmailInput({
  value = '',
  onChange,
  error = '',
  compact = false,
  placeholder = 'supplier@domain.com',
}) {
  const [focused, setFocused] = useState(false);
  const validation = useMemo(() => validateStrictEmail(value), [value]);

  const handleKeyDown = (e) => {
    blockEmailSpaceKeyDown(e);
    if (e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    const ch = e.key;
    if (!/^[a-zA-Z0-9._%+\-@]$/.test(ch)) {
      e.preventDefault();
      return;
    }
    if (ch === '@' && String(value || '').includes('@')) {
      e.preventDefault();
    }
  };

  const handleChange = (e) => {
    const cleaned = sanitizeStrictEmail(e.target.value);
    onChange?.(cleaned);
  };

  const heightCls = compact ? 'h-9' : 'h-10';
  const strVal = String(value || '');
  const passedCount = validation.rules.filter((r) => r.passed).length;
  const totalRules = validation.rules.length || 1;
  const progressPct = !strVal ? 0 : Math.round((passedCount / totalRules) * 100);
  const barColor = !strVal
    ? 'bg-transparent'
    : validation.valid
    ? 'bg-emerald-500'
    : progressPct >= 70
    ? 'bg-amber-500'
    : 'bg-rose-500';
  const showError = Boolean(error) && !validation.valid;

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <input
          type="text"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onKeyDown={handleKeyDown}
          onBeforeInput={blockEmailSpaceBeforeInput}
          onChange={handleChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          className={`w-full px-3 pr-8 rounded-xl border bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none transition-all ${heightCls} ${
            showError || (strVal && !validation.valid && !focused)
              ? 'border-rose-400 dark:border-rose-700 ring-1 ring-rose-400/30'
              : validation.valid
              ? 'border-emerald-400 dark:border-emerald-700 focus:ring-2 focus:ring-emerald-500/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-indigo-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20'
          }`}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
          {validation.valid ? (
            <Check className="w-3.5 h-3.5 text-emerald-500" />
          ) : (
            <Mail className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600" />
          )}
        </span>
      </div>

      {(focused || strVal.length > 0) && (
        <div
          className="h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          title={validation.valid ? 'Valid email address' : validation.error}
        >
          <div
            className={`h-full rounded-full transition-all duration-200 ${barColor}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {showError && (
        <p className="text-[10.5px] font-semibold text-rose-500 leading-tight">{error}</p>
      )}
    </div>
  );
}

/**
 * Structured 3-Line Address Input.
 */
export function StructuredAddressInput({
  line1 = '',
  line2 = '',
  line3 = '',
  onChangeLine,
  disabled = false,
  compact = false,
  prefixLabel = '',
}) {
  const heightCls = compact ? 'h-9' : 'h-9';
  const inputCls =
    'w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-65 disabled:bg-slate-50 dark:disabled:bg-slate-900 transition-all';

  return (
    <div className="space-y-2">
      <input
        type="text"
        disabled={disabled}
        value={line1}
        onChange={(e) => onChangeLine('line1', e.target.value)}
        placeholder={`${prefixLabel}1. Door / Flat No., Building / Apartment Name`}
        className={`${inputCls} ${heightCls}`}
      />
      <input
        type="text"
        disabled={disabled}
        value={line2}
        onChange={(e) => onChangeLine('line2', e.target.value)}
        placeholder={`${prefixLabel}2. Street Name, Area / Locality, Landmark`}
        className={`${inputCls} ${heightCls}`}
      />
      <input
        type="text"
        disabled={disabled}
        value={line3}
        onChange={(e) => onChangeLine('line3', e.target.value)}
        placeholder={`${prefixLabel}3. City, District, State, Country, PIN Code`}
        className={`${inputCls} ${heightCls}`}
      />
    </div>
  );
}

/**
 * Unified, reusable Supplier Form Fields used across:
 * - Add / Edit Supplier Page (/parties/suppliers/add & /edit/:id)
 * - Quick Add Supplier Modal (/purchase-orders/create, /purchase-orders/edit,
 *   /purchase-quotations, /finance/expenses, and all /asset-management/* pages)
 */
export default function SupplierFormFields({
  form,
  setForm,
  errors = {},
  onClearError,
  isEditMode = false,
  isVerifyingGstin = false,
  onVerifyGstin,
  variant = 'page', // 'page' (3-col) | 'modal' (2-col)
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

  const handleToggleSameAsDelivery = (checked) => {
    setForm((prev) => ({
      ...prev,
      sameAsDeliveryAddress: checked,
      deliveryAddressLine1: checked ? prev.addressLine1 : prev.deliveryAddressLine1,
      deliveryAddressLine2: checked ? prev.addressLine2 : prev.deliveryAddressLine2,
      deliveryAddressLine3: checked ? prev.addressLine3 : prev.deliveryAddressLine3,
    }));
    if (onClearError) onClearError('deliveryAddress');
  };

  const handleAddAlternatePhone = () => {
    setForm((prev) => {
      const existing = Array.isArray(prev.additionalPhones) ? prev.additionalPhones : [];
      if (existing.length >= 1) return prev;
      return {
        ...prev,
        additionalPhones: [
          ...existing,
          {
            id: `alt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            countryIso: DEFAULT_COUNTRY_CODE,
            countryCode: '+91',
            number: '',
          },
        ],
      };
    });
  };

  const handleUpdateAlternatePhone = (idx, patch) => {
    setForm((prev) => {
      const list = Array.isArray(prev.additionalPhones) ? [...prev.additionalPhones] : [];
      list[idx] = { ...list[idx], ...patch };
      return { ...prev, additionalPhones: list };
    });
    if (onClearError) onClearError(`additionalPhone_${idx}`);
  };

  const handleRemoveAlternatePhone = (idx) => {
    setForm((prev) => ({
      ...prev,
      additionalPhones: (prev.additionalPhones || []).filter((_, i) => i !== idx),
    }));
    if (onClearError) onClearError(`additionalPhone_${idx}`);
  };

  const handleAddDeliveryLocation = () => {
    setForm((prev) => {
      const existing = Array.isArray(prev.deliveryLocations) ? prev.deliveryLocations : [];
      // Primary Delivery Address (#1) + max 1 extra delivery address (#2) = 2 total per supplier
      if (existing.length >= 1) return prev;
      return {
        ...prev,
        deliveryLocations: [
          ...existing,
          {
            id: `loc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            label: 'Delivery Location 2',
            line1: '',
            line2: '',
            line3: '',
          },
        ],
      };
    });
  };

  const handleUpdateDeliveryLocation = (idx, key, val) => {
    setForm((prev) => {
      const list = Array.isArray(prev.deliveryLocations) ? [...prev.deliveryLocations] : [];
      list[idx] = { ...list[idx], [key]: val };
      return { ...prev, deliveryLocations: list };
    });
  };

  const handleRemoveDeliveryLocation = (idx) => {
    setForm((prev) => ({
      ...prev,
      deliveryLocations: (prev.deliveryLocations || []).filter((_, i) => i !== idx),
    }));
  };

  const handleFileChange = (e, fieldKey) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      Swal.fire({
        icon: 'error',
        title: 'File Too Large',
        text: 'Signature or Seal image must be smaller than 2MB.',
        confirmButtonColor: '#ef4444',
      });
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => setField(fieldKey, reader.result);
    reader.readAsDataURL(file);
  };

  const additionalPhones = Array.isArray(form.additionalPhones) ? form.additionalPhones.slice(0, 1) : [];
  const deliveryLocations = Array.isArray(form.deliveryLocations) ? form.deliveryLocations.slice(0, 1) : [];

  return (
    <div className={`grid ${gridCls} gap-4`}>
      {/* GSTIN / GST Number */}
      <div className="space-y-1">
        <label className={labelCls}>GSTIN / GST Number</label>
        <div className="flex gap-2">
          <input
            type="text"
            value={form.gstin}
            onChange={(e) => setField('gstin', e.target.value.toUpperCase().replace(/\s+/g, ''))}
            className={`${inputCls} flex-1 font-mono uppercase font-bold`}
            placeholder="e.g. 33AABCL0702C1ZG"
            maxLength={15}
          />
          {!isEditMode && typeof onVerifyGstin === 'function' && (
            <Button
              type="button"
              disabled={isVerifyingGstin}
              onClick={onVerifyGstin}
              className="px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors disabled:opacity-50 h-9 cursor-pointer shrink-0"
            >
              {isVerifyingGstin ? 'Fetching...' : 'Verify'}
            </Button>
          )}
        </div>
        {errors.gstin && <p className="text-[10.5px] font-semibold text-rose-500">{errors.gstin}</p>}
      </div>

      {/* Legal Name as per GST */}
      <div className="space-y-1">
        <label className={labelCls}>
          Legal Name as per GST <span className="text-rose-500">*</span>
        </label>
        <input
          type="text"
          value={form.name}
          onChange={(e) => setField('name', e.target.value)}
          className={`${inputCls} ${errors.name ? 'border-rose-400 ring-1 ring-rose-400/30' : ''}`}
          placeholder="Legal Name as per GST"
        />
        {errors.name && <p className="text-[10.5px] font-semibold text-rose-500">{errors.name}</p>}
      </div>

      {/* Contact Person */}
      <div className="space-y-1">
        <label className={labelCls}>Contact Person</label>
        <input
          type="text"
          value={form.contactPerson}
          onChange={(e) => setField('contactPerson', e.target.value)}
          className={inputCls}
          placeholder="Contact Person"
        />
      </div>

      {/* Primary Phone with Country Selector, Digit Slots & single Alternate No. button */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label className={`${labelCls} inline-flex items-center gap-1`}>
            <Phone className="w-3 h-3 text-indigo-500" />
            Phone <span className="text-rose-500">*</span>
          </label>
          {additionalPhones.length < 1 ? (
            <button
              type="button"
              onClick={handleAddAlternatePhone}
              className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <Plus className="w-3 h-3" /> Add Alt No.
            </button>
          ) : (
            <span className="text-[9.5px] font-semibold text-slate-400">1/1 alt added</span>
          )}
        </div>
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
            }));
            onClearError?.('phone');
          }}
          onChangeNumber={(digits) => setField('phone', digits)}
        />
      </div>

      {/* Email with strict live rules */}
      <div className="space-y-1">
        <label className={labelCls}>
          Email <span className="text-rose-500">*</span>
        </label>
        <StrictEmailInput
          value={form.email}
          compact
          error={errors.email}
          onChange={(val) => setField('email', val)}
          placeholder="supplier@domain.com"
        />
      </div>

      {/* PAN (Kept as explicitly requested) */}
      <div className="space-y-1">
        <label className={labelCls}>PAN</label>
        <input
          type="text"
          value={form.pan}
          onChange={(e) => setField('pan', e.target.value.toUpperCase().replace(/\s+/g, ''))}
          className={`${inputCls} font-mono uppercase font-bold`}
          placeholder="AAAAA0000A"
          maxLength={10}
        />
      </div>

      {/* Alternate Phone Number (Max 1 allowed) */}
      {additionalPhones.length > 0 && (
        <div className={`${fullSpanCls} rounded-xl border border-indigo-100 dark:border-indigo-900/60 bg-indigo-50/30 dark:bg-indigo-950/20 p-3 space-y-2`}>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              Alternate Phone Number (Max 1)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {additionalPhones.map((item, idx) => (
              <div key={item.id || idx} className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <PhoneCountryInput
                    countryIso={item.countryIso || DEFAULT_COUNTRY_CODE}
                    value={item.number || ''}
                    compact
                    error={errors[`additionalPhone_${idx}`]}
                    onChangeCountry={(iso, dial, nextDigits) =>
                      handleUpdateAlternatePhone(idx, {
                        countryIso: iso,
                        countryCode: dial,
                        number: nextDigits,
                      })
                    }
                    onChangeNumber={(digits) => handleUpdateAlternatePhone(idx, { number: digits })}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveAlternatePhone(idx)}
                  className="mt-1 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  title="Remove alternate number"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Structured 3-Line Primary Address + Delivery Address Section */}
      <div className={`${fullSpanCls} grid grid-cols-1 lg:grid-cols-2 gap-4`}>
        {/* Primary / Billing Address */}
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

        {/* Delivery Address with Same-As Checkbox & Delivery Location Button */}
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
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[10px] text-slate-400">
              {form.sameAsDeliveryAddress
                ? 'Auto-filled from primary address'
                : 'Enter delivery address or tick checkbox to auto-fill'}
            </span>
            {deliveryLocations.length < 1 ? (
              <button
                type="button"
                onClick={handleAddDeliveryLocation}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10.5px] font-bold hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-3 h-3" /> Add 2nd Delivery Address
              </button>
            ) : (
              <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                2 / 2 Delivery Addresses
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 2nd Delivery Address (Max 2 delivery addresses total per supplier) */}
      {deliveryLocations.length > 0 && (
        <div className={`${fullSpanCls} space-y-2`}>
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Delivery Address 2 (Max 2 Total)
          </p>
          <div className="grid grid-cols-1 gap-3">
            {deliveryLocations.map((loc, idx) => (
              <div
                key={loc.id || idx}
                className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/20 dark:bg-emerald-950/15 p-3 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={loc.label}
                    onChange={(e) => handleUpdateDeliveryLocation(idx, 'label', e.target.value)}
                    placeholder="Location Label (e.g. Warehouse 2)"
                    className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveDeliveryLocation(idx)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    title="Remove 2nd delivery address"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <StructuredAddressInput
                  compact
                  line1={loc.line1}
                  line2={loc.line2}
                  line3={loc.line3}
                  onChangeLine={(lineKey, val) => handleUpdateDeliveryLocation(idx, lineKey, val)}
                />
              </div>
            ))}
          </div>
        </div>
      )}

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

      {/* Signature Image */}
      <div className="space-y-1">
        <label className={labelCls}>Signature Image (.png/.jpg)</label>
        <input
          type="file"
          accept="image/png, image/jpeg"
          onChange={(e) => handleFileChange(e, 'signatureImage')}
          className="w-full text-xs text-slate-500 file:mr-4 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-[11px] file:font-bold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 dark:file:bg-slate-800 dark:file:text-indigo-400"
        />
        {form.signatureImage && (
          <div className="mt-2 p-2 border rounded-xl dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <img src={form.signatureImage} alt="Signature Preview" className="max-h-20 max-w-full object-contain mx-auto" />
            <button
              type="button"
              onClick={() => setField('signatureImage', null)}
              className="mt-1 text-[10.5px] text-rose-500 font-bold hover:underline block text-center w-full cursor-pointer"
            >
              Remove
            </button>
          </div>
        )}
      </div>

      {/* Company Seal Image */}
      <div className="space-y-1">
        <label className={labelCls}>Company Seal Image (.png/.jpg)</label>
        <input
          type="file"
          accept="image/png, image/jpeg"
          onChange={(e) => handleFileChange(e, 'companySealImage')}
          className="w-full text-xs text-slate-500 file:mr-4 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-[11px] file:font-bold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 dark:file:bg-slate-800 dark:file:text-indigo-400"
        />
        {form.companySealImage && (
          <div className="mt-2 p-2 border rounded-xl dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <img src={form.companySealImage} alt="Seal Preview" className="max-h-20 max-w-full object-contain mx-auto" />
            <button
              type="button"
              onClick={() => setField('companySealImage', null)}
              className="mt-1 text-[10.5px] text-rose-500 font-bold hover:underline block text-center w-full cursor-pointer"
            >
              Remove
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
