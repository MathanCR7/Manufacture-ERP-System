import { useState } from 'react';
import {
  X,
  Lock,
  Eye,
  EyeOff,
  Copy,
  Check,
  CreditCard,
  Banknote,
  Building2,
  AlertCircle
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import SearchableSelect from '@/components/ui/SearchableSelect';

const ALL_PAYMENT_MODES = ['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER'];

const PAYMENT_MODE_OPTIONS = [
  {
    id: 'CASHFREE_ONLINE',
    label: 'Online Payment (Cashfree)',
    desc: 'UPI, QR Code, Debit/Credit Card & Net Banking',
    icon: CreditCard,
    accent: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800'
  },
  {
    id: 'COD',
    label: 'Cash on Delivery (COD)',
    desc: 'Pay when shipment arrives',
    icon: Banknote,
    accent: 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800'
  },
  {
    id: 'BANK_TRANSFER',
    label: 'Bank Transfer (NEFT / RTGS / IMPS)',
    desc: 'Transfer directly to business bank account (.env)',
    icon: Building2,
    accent: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800'
  }
];

function normalizeModes(raw) {
  if (!Array.isArray(raw)) return [...ALL_PAYMENT_MODES];
  const valid = [...new Set(raw.map((m) => String(m || '').toUpperCase()).filter((m) => ALL_PAYMENT_MODES.includes(m)))];
  return valid.length > 0 ? valid : [...ALL_PAYMENT_MODES];
}

function buildInitialAccountForm(existingAccountRow) {
  if (existingAccountRow) {
    const safeName = String(existingAccountRow.name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 8);
    const savedPw = existingAccountRow.portalAccount?.password || '';
    return {
      mode: 'existing',
      customerId: existingAccountRow.customerId,
      username:
        existingAccountRow.portalAccount?.username ||
        (existingAccountRow.phone
          ? `cust_${String(existingAccountRow.phone).slice(-6)}`
          : `cust_${safeName}`),
      password: savedPw,
      allowedPaymentModes: normalizeModes(existingAccountRow.portalAccount?.allowedPaymentModes),
      regenerateLink: false,
      customerData: {
        name: existingAccountRow.name || '',
        contactPerson: existingAccountRow.contactPerson || '',
        phone: existingAccountRow.phone || '',
        email: existingAccountRow.email || '',
        address: existingAccountRow.address || '',
        gstin: existingAccountRow.gstin || '',
        customerType: existingAccountRow.customerType || 'RETAIL'
      }
    };
  }
  return {
    mode: 'existing',
    customerId: '',
    username: '',
    password: '',
    allowedPaymentModes: [...ALL_PAYMENT_MODES],
    regenerateLink: false,
    customerData: {
      name: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      gstin: '',
      customerType: 'RETAIL'
    }
  };
}

function PortalAccountModalInner({
  existingAccountRow,
  accounts,
  bankDetails,
  createOnly,
  isSaving,
  onClose,
  onSave
}) {
  const isEditingCreatedAccount = Boolean(existingAccountRow?.portalAccount);
  const hasSavedPassword = Boolean(existingAccountRow?.portalAccount?.hasSavedPassword);
  const savedPasswordExists = Boolean(existingAccountRow?.portalAccount?.password);

  const [accountForm, setAccountForm] = useState(() =>
    buildInitialAccountForm(existingAccountRow)
  );
  const [showPassword, setShowPassword] = useState(true);
  const [copiedField, setCopiedField] = useState('');
  const [modeError, setModeError] = useState('');

  const handleCopy = (key, text) => {
    if (!text) return;
    navigator.clipboard?.writeText(String(text));
    setCopiedField(key);
    setTimeout(() => setCopiedField(''), 1500);
  };

  const togglePaymentMode = (modeId) => {
    setAccountForm((prev) => {
      const exists = prev.allowedPaymentModes.includes(modeId);
      if (exists && prev.allowedPaymentModes.length === 1) {
        setModeError('At least one payment method must remain enabled for this customer.');
        return prev;
      }
      setModeError('');
      const next = exists
        ? prev.allowedPaymentModes.filter((m) => m !== modeId)
        : [...prev.allowedPaymentModes, modeId];
      return { ...prev, allowedPaymentModes: next };
    });
  };

  const applyPreset = (modes) => {
    setModeError('');
    setAccountForm((prev) => ({ ...prev, allowedPaymentModes: [...modes] }));
  };

  const bankChecked = accountForm.allowedPaymentModes.includes('BANK_TRANSFER');
  const bankConfigured = Boolean(
    bankDetails?.configured && (bankDetails?.accountNo || bankDetails?.upiVpa)
  );

  // When creating from header button, prevent selecting customers who already have a created portal login
  const lockCustomerPicker = isEditingCreatedAccount;
  const effectiveCreateOnly = createOnly && !isEditingCreatedAccount;

  const handleSubmit = () => {
    if (!accountForm.allowedPaymentModes.length) {
      setModeError('Please select at least one payment method.');
      return;
    }
    if (accountForm.mode === 'existing' && !isEditingCreatedAccount && !accountForm.customerId) {
      setModeError('Please select an existing customer from the dropdown.');
      return;
    }
    const trimmedPw = String(accountForm.password || '').trim();
    const isPasswordChanged =
      !isEditingCreatedAccount ||
      trimmedPw !== String(existingAccountRow?.portalAccount?.password || '').trim();

    onSave({
      createNewCustomer: !isEditingCreatedAccount && accountForm.mode === 'new',
      createOnly: effectiveCreateOnly,
      customerId: accountForm.customerId || undefined,
      customerData: accountForm.customerData,
      username: accountForm.username,
      password: isPasswordChanged ? trimmedPw : '',
      allowedPaymentModes: accountForm.allowedPaymentModes,
      regenerateLink: accountForm.regenerateLink
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-xl max-h-[92dvh] sm:max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-start sm:items-center justify-between gap-2 shrink-0 bg-gradient-to-r from-[#f3f5ff] to-white dark:from-slate-900 dark:to-slate-900">
          <div className="min-w-0">
            <h3 className="font-black text-sm sm:text-[15px] text-slate-900 dark:text-white flex items-center gap-1.5 leading-snug sm:truncate">
              {isEditingCreatedAccount && <Lock className="w-4 h-4 text-indigo-600 shrink-0" />}
              <span className="break-words">
                {isEditingCreatedAccount
                  ? 'Edit Customer Portal Login'
                  : 'Create Customer Portal Login & Auto-Link'}
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words sm:truncate mt-0.5">
              {isEditingCreatedAccount
                ? `${existingAccountRow.name} — view credentials & configure allowed payment methods`
                : 'Select an existing customer or create a new one, set password & payment access'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer portal access modal"
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-3.5 sm:p-5 overflow-y-auto overflow-x-hidden space-y-3.5 sm:space-y-4 flex-1 min-h-0">
          {/* Locked Banner when account already created */}
          {isEditingCreatedAccount ? (
            <div className="rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 px-3.5 py-2.5 flex items-start gap-2 text-[11.5px] text-indigo-900 dark:text-indigo-200">
              <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <div>
                <strong>Account Already Created (Creation Locked).</strong>{' '}
                <span>
                  Customer:{' '}
                  <strong className="text-slate-900 dark:text-white">{existingAccountRow.name}</strong>
                  {existingAccountRow.phone ? ` (${existingAccountRow.phone})` : ''}. You can update username, password, payment permissions, or use <strong>Disable</strong> on the table to pause access.
                </span>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setModeError('');
                  setAccountForm({ ...accountForm, mode: 'existing' });
                }}
                className={`flex-1 py-2 px-2 rounded-lg text-[11.5px] sm:text-xs font-bold border cursor-pointer transition-colors leading-tight ${
                  accountForm.mode === 'existing'
                    ? 'bg-[#4F46E5] text-white border-[#4F46E5] shadow-2xs'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                Existing Customer
              </button>
              <button
                type="button"
                onClick={() => {
                  setModeError('');
                  setAccountForm({ ...accountForm, mode: 'new', customerId: '' });
                }}
                className={`flex-1 py-2 px-2 rounded-lg text-[11.5px] sm:text-xs font-bold border cursor-pointer transition-colors leading-tight ${
                  accountForm.mode === 'new'
                    ? 'bg-[#4F46E5] text-white border-[#4F46E5] shadow-2xs'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                Create New Customer
              </button>
            </div>
          )}

          {/* Customer Selector (SearchableSelect) or New Customer Fields */}
          {!lockCustomerPicker && accountForm.mode === 'existing' && (
            <div>
              <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Select Customer *
              </Label>
              <SearchableSelect
                value={accountForm.customerId}
                onChange={(e) => {
                  const sel = accounts.find((a) => a.customerId === e.target.value);
                  if (!sel || (effectiveCreateOnly && sel.portalAccount)) return;
                  setModeError('');
                  const fallbackUser = sel.phone
                    ? `cust_${String(sel.phone).replace(/\D/g, '').slice(-6)}`
                    : `cust_${String(sel.name || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}`;
                  setAccountForm({
                    ...accountForm,
                    customerId: e.target.value,
                    username: sel.portalAccount?.username || fallbackUser,
                    allowedPaymentModes: normalizeModes(sel.portalAccount?.allowedPaymentModes)
                  });
                }}
                searchPlaceholder="Search customer name or phone..."
                className="w-full h-9 px-3 mt-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
              >
                <option value="">-- Choose customer --</option>
                {accounts.map((a) => {
                  const alreadyCreated = Boolean(a.portalAccount);
                  return (
                    <option
                      key={a.customerId}
                      value={a.customerId}
                      disabled={effectiveCreateOnly && alreadyCreated}
                    >
                      {a.name}
                      {a.phone ? ` (${a.phone})` : ''}
                      {alreadyCreated ? ' — Already created (locked)' : ''}
                    </option>
                  );
                })}
              </SearchableSelect>
              {effectiveCreateOnly && (
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1">
                  Customers who already have a portal login are locked here — use <strong>Edit</strong> or <strong>Disable</strong> in the table.
                </p>
              )}
            </div>
          )}

          {!lockCustomerPicker && accountForm.mode === 'new' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <Label className="text-[10.5px] font-bold">Customer / Business Name *</Label>
                <Input
                  value={accountForm.customerData.name}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, name: e.target.value }
                    })
                  }
                  className="h-9 mt-0.5 text-xs"
                />
              </div>
              <div>
                <Label className="text-[10.5px] font-bold">Phone</Label>
                <Input
                  value={accountForm.customerData.phone}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, phone: e.target.value }
                    })
                  }
                  className="h-9 mt-0.5 text-xs"
                />
              </div>
              <div>
                <Label className="text-[10.5px] font-bold">Email</Label>
                <Input
                  value={accountForm.customerData.email}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, email: e.target.value }
                    })
                  }
                  className="h-9 mt-0.5 text-xs"
                />
              </div>
              <div>
                <Label className="text-[10.5px] font-bold">GSTIN</Label>
                <Input
                  value={accountForm.customerData.gstin}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, gstin: e.target.value }
                    })
                  }
                  className="h-9 mt-0.5 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-[10.5px] font-bold">Delivery Address</Label>
                <Input
                  value={accountForm.customerData.address}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, address: e.target.value }
                    })
                  }
                  className="h-9 mt-0.5 text-xs"
                />
              </div>
            </div>
          )}

          {/* Username & Password (Visible in Edit Mode with Eye Toggle + Copy) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Portal Username *
              </Label>
              <div className="relative mt-1">
                <Input
                  value={accountForm.username}
                  onChange={(e) => setAccountForm({ ...accountForm, username: e.target.value })}
                  placeholder="e.g. royal_foods"
                  className="h-9 pr-9 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => handleCopy('user', accountForm.username)}
                  title="Copy username"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-indigo-600 cursor-pointer"
                >
                  {copiedField === 'user' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center flex-wrap justify-between gap-x-2 gap-y-0.5">
                <Label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  Portal Password{' '}
                  {isEditingCreatedAccount ? (
                    <span className="font-normal text-slate-400">
                      ({savedPasswordExists ? 'saved — shown below' : 'enter to set'})
                    </span>
                  ) : (
                    '*'
                  )}
                </Label>
                <button
                  type="button"
                  onClick={() => {
                    const rand = Math.floor(1000 + Math.random() * 9000);
                    const prefix = String(accountForm.username || 'Vitta')
                      .replace(/[^a-zA-Z0-9]/g, '')
                      .slice(0, 5) || 'Vitta';
                    const capPrefix = prefix.charAt(0).toUpperCase() + prefix.slice(1).toLowerCase();
                    setAccountForm((prev) => ({ ...prev, password: `${capPrefix}@${rand}` }));
                    setShowPassword(true);
                  }}
                  className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Generate
                </button>
              </div>
              <div className="relative mt-1">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={accountForm.password}
                  onChange={(e) => setAccountForm({ ...accountForm, password: e.target.value })}
                  placeholder={isEditingCreatedAccount ? 'Enter new password' : 'Set login password'}
                  className="h-9 pr-16 text-xs font-mono"
                />
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy('pw', accountForm.password)}
                    title="Copy password"
                    className="text-slate-400 hover:text-indigo-600 cursor-pointer"
                  >
                    {copiedField === 'pw' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {isEditingCreatedAccount && !hasSavedPassword && (
              <div className="sm:col-span-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  This login was created before encrypted password viewing was enabled. Enter a new password once and save — it will be securely stored and displayed whenever you open Edit.
                </span>
              </div>
            )}
          </div>

          {/* Per-Customer Allowed Payment Methods Checkboxes */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-[12px] font-extrabold text-slate-900 dark:text-white">
                  Allowed Payment Methods (User-Wise)
                </h4>
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  Customer storefront will only show and allow the checked payment options.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap gap-1.5 sm:gap-1 w-full sm:w-auto sm:shrink-0">
                {[
                  { label: 'All 3', modes: ALL_PAYMENT_MODES },
                  { label: 'Online only', modes: ['CASHFREE_ONLINE'] },
                  { label: 'COD only', modes: ['COD'] },
                  { label: 'Bank only', modes: ['BANK_TRANSFER'] }
                ].map((preset) => {
                  const isExact =
                    preset.modes.length === accountForm.allowedPaymentModes.length &&
                    preset.modes.every((m) => accountForm.allowedPaymentModes.includes(m));
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyPreset(preset.modes)}
                      className={`px-2 py-1.5 sm:py-1 rounded-md text-[10.5px] sm:text-[10px] font-bold border cursor-pointer transition-colors text-center ${
                        isExact
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {PAYMENT_MODE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const checked = accountForm.allowedPaymentModes.includes(opt.id);
                return (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-xl border-2 cursor-pointer transition-all ${
                      checked
                        ? 'border-indigo-500 bg-indigo-50/45 dark:bg-indigo-950/30 shadow-2xs'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePaymentMode(opt.id)}
                      className="mt-1 w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
                    />
                    <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${opt.accent}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-xs text-slate-900 dark:text-white">
                        {opt.label}
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        {opt.desc}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>

            {modeError && (
              <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{modeError}</span>
              </p>
            )}

            {/* Live Bank Account Details Preview from backend .env */}
            {bankChecked && (
              <div className="rounded-xl border border-indigo-200/90 dark:border-indigo-800 bg-[#F6F7FC] dark:bg-slate-950 p-3 space-y-2 text-[11px]">
                <div className="font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Bank Details Shown to Customer (from .env)</span>
                </div>
                {bankConfigured ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {bankDetails.accountName && (
                      <div className="min-w-0">
                        <div className="text-[9.5px] uppercase font-bold text-slate-400">Account Name</div>
                        <div className="font-bold text-slate-900 dark:text-white break-words">{bankDetails.accountName}</div>
                      </div>
                    )}
                    {bankDetails.bankName && (
                      <div className="min-w-0">
                        <div className="text-[9.5px] uppercase font-bold text-slate-400">Bank / Branch</div>
                        <div className="font-bold text-slate-900 dark:text-white break-words">
                          {bankDetails.bankName}{bankDetails.branch ? ` • ${bankDetails.branch}` : ''}
                        </div>
                      </div>
                    )}
                    {bankDetails.accountNo && (
                      <div className="min-w-0">
                        <div className="text-[9.5px] uppercase font-bold text-slate-400">Account No.</div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white break-all">{bankDetails.accountNo}</div>
                      </div>
                    )}
                    {bankDetails.ifsc && (
                      <div className="min-w-0">
                        <div className="text-[9.5px] uppercase font-bold text-slate-400">IFSC Code</div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white break-all">{bankDetails.ifsc}</div>
                      </div>
                    )}
                    {bankDetails.upiVpa && (
                      <div className="sm:col-span-2 min-w-0">
                        <div className="text-[9.5px] uppercase font-bold text-slate-400">UPI ID</div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white break-all">{bankDetails.upiVpa}</div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[10.5px] text-amber-800 dark:text-amber-300 leading-relaxed break-words">
                    Bank account details are not set in <code className="font-mono font-bold">apps/backend/.env</code> yet. Fill{' '}
                    <code className="font-mono">PAYMENT_BANK_ACCOUNT_NAME</code>,{' '}
                    <code className="font-mono">PAYMENT_BANK_NAME</code>,{' '}
                    <code className="font-mono">PAYMENT_BANK_ACCOUNT_NO</code>,{' '}
                    <code className="font-mono">PAYMENT_BANK_IFSC</code>,{' '}
                    <code className="font-mono">PAYMENT_BANK_BRANCH</code>, and{' '}
                    <code className="font-mono">PAYMENT_UPI_VPA</code>, then restart the backend to display them live here and on checkout.
                  </p>
                )}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer text-slate-700 dark:text-slate-200 pt-1">
            <input
              type="checkbox"
              checked={accountForm.regenerateLink}
              onChange={(e) => setAccountForm({ ...accountForm, regenerateLink: e.target.checked })}
              className="w-4 h-4 accent-indigo-600 cursor-pointer"
            />
            <span>Regenerate fresh auto-login token link</span>
          </label>
        </div>

        {/* Footer */}
        <div className="px-3.5 py-3 sm:px-5 sm:py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={onClose} className="h-10 sm:h-9 w-full sm:w-auto px-4 rounded-lg text-xs cursor-pointer justify-center">
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={isSaving}
            onClick={handleSubmit}
            className="h-10 sm:h-9 w-full sm:w-auto px-4 rounded-lg bg-[#4F46E5] hover:bg-indigo-700 text-white font-semibold text-xs shadow-2xs cursor-pointer justify-center"
          >
            {isEditingCreatedAccount ? 'Save Changes' : 'Save Credentials & Generate Link'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Shared Create / Edit Customer Portal Credentials & Auto-Link Modal.
 * Keyed per customer so state resets cleanly without effect setState.
 */
export default function PortalAccountModal({
  open,
  existingAccountRow = null,
  accounts = [],
  bankDetails = null,
  createOnly = false,
  isSaving = false,
  onClose,
  onSave
}) {
  if (!open) return null;
  const modalKey = existingAccountRow?.customerId
    ? `${existingAccountRow.customerId}-${existingAccountRow.portalAccount?.id || 'create'}-${existingAccountRow.portalAccount?.hasSavedPassword ? 'enc' : 'noenc'}-${existingAccountRow.portalAccount?.password ? '1' : '0'}`
    : 'new-customer-portal-account';
  return (
    <PortalAccountModalInner
      key={modalKey}
      existingAccountRow={existingAccountRow}
      accounts={accounts}
      bankDetails={bankDetails}
      createOnly={createOnly}
      isSaving={isSaving}
      onClose={onClose}
      onSave={onSave}
    />
  );
}
