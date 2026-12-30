import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import SearchableSelect from '@/components/ui/SearchableSelect';

function buildInitialAccountForm(existingAccountRow) {
  if (existingAccountRow) {
    const safeName = String(existingAccountRow.name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 8);
    return {
      mode: 'existing',
      customerId: existingAccountRow.customerId,
      username:
        existingAccountRow.portalAccount?.username ||
        (existingAccountRow.phone
          ? `cust_${String(existingAccountRow.phone).slice(-6)}`
          : `cust_${safeName}`),
      password: '',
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
    mode: 'new',
    customerId: '',
    username: '',
    password: '',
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
  isSaving,
  onClose,
  onSave
}) {
  const [accountForm, setAccountForm] = useState(() =>
    buildInitialAccountForm(existingAccountRow)
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-black text-sm text-slate-900 dark:text-white">
            Customer Portal Login &amp; Auto-Link
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer portal access modal"
            className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAccountForm({ ...accountForm, mode: 'existing' })}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                accountForm.mode === 'existing'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              Existing Customer
            </button>
            <button
              type="button"
              onClick={() => setAccountForm({ ...accountForm, mode: 'new', customerId: '' })}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                accountForm.mode === 'new'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              Create New Customer
            </button>
          </div>

          {accountForm.mode === 'existing' ? (
            <div>
              <Label className="text-[10px]">Select Customer</Label>
              <SearchableSelect
                value={accountForm.customerId}
                onChange={(e) => {
                  const sel = accounts.find((a) => a.customerId === e.target.value);
                  setAccountForm({
                    ...accountForm,
                    customerId: e.target.value,
                    username:
                      sel?.portalAccount?.username ||
                      (sel
                        ? `cust_${sel.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}`
                        : '')
                  });
                }}
                className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">-- Choose customer --</option>
                {accounts.map((a) => (
                  <option key={a.customerId} value={a.customerId}>
                    {a.name} {a.phone ? `(${a.phone})` : ''} {a.portalAccount ? '✓ Has Portal' : ''}
                  </option>
                ))}
              </SearchableSelect>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <Label className="text-[10px]">Customer / Business Name *</Label>
                <Input
                  value={accountForm.customerData.name}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, name: e.target.value }
                    })
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[10px]">Phone</Label>
                <Input
                  value={accountForm.customerData.phone}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, phone: e.target.value }
                    })
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[10px]">Email</Label>
                <Input
                  value={accountForm.customerData.email}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, email: e.target.value }
                    })
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[10px]">GSTIN</Label>
                <Input
                  value={accountForm.customerData.gstin}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, gstin: e.target.value }
                    })
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-[10px]">Delivery Address</Label>
                <Input
                  value={accountForm.customerData.address}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      customerData: { ...accountForm.customerData, address: e.target.value }
                    })
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
            <div>
              <Label className="text-[10px]">Portal Username *</Label>
              <Input
                value={accountForm.username}
                onChange={(e) => setAccountForm({ ...accountForm, username: e.target.value })}
                placeholder="e.g. royal_foods"
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label className="text-[10px]">
                Portal Password {accountForm.mode === 'existing' ? '(blank = keep existing)' : '*'}
              </Label>
              <Input
                type="text"
                value={accountForm.password}
                onChange={(e) => setAccountForm({ ...accountForm, password: e.target.value })}
                placeholder="Set login password"
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={accountForm.regenerateLink}
              onChange={(e) => setAccountForm({ ...accountForm, regenerateLink: e.target.checked })}
            />
            <span>Regenerate fresh auto-login token link</span>
          </label>
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose} className="cursor-pointer">
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={isSaving}
            onClick={() =>
              onSave({
                createNewCustomer: accountForm.mode === 'new',
                customerId: accountForm.customerId || undefined,
                customerData: accountForm.customerData,
                username: accountForm.username,
                password: accountForm.password,
                regenerateLink: accountForm.regenerateLink
              })
            }
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
          >
            Save Credentials &amp; Generate Link
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Shared Create / Edit Customer Portal Credentials & Auto-Link Modal.
 * Keyed per open state so switching between customers resets cleanly without effect setState.
 */
export default function PortalAccountModal({
  open,
  existingAccountRow = null,
  accounts = [],
  isSaving = false,
  onClose,
  onSave
}) {
  if (!open) return null;
  const modalKey = existingAccountRow?.customerId || 'new-customer-portal-account';
  return (
    <PortalAccountModalInner
      key={modalKey}
      existingAccountRow={existingAccountRow}
      accounts={accounts}
      isSaving={isSaving}
      onClose={onClose}
      onSave={onSave}
    />
  );
}
