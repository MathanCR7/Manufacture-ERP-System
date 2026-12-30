import { useState, useEffect } from 'react';
import {
  X, Truck, ExternalLink, Save, Loader2, CheckCircle2, Globe,
  Hash, Calendar, MapPin, Phone, FileText, Package, AlertCircle, Link2
} from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import SearchableSelect from '@/components/ui/SearchableSelect';

const DEFAULT_PRESETS = [
  { name: 'DTDC', trackingUrl: 'https://www.dtdc.in/tracking.asp' },
  { name: 'BlueDart', trackingUrl: 'https://www.bluedart.com/tracking' },
  { name: 'Delhivery', trackingUrl: 'https://www.delhivery.com/tracking' },
  { name: 'India Post', trackingUrl: 'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx' },
  { name: 'Professional Couriers', trackingUrl: 'https://www.tpcindia.com/' },
  { name: 'ST Courier', trackingUrl: 'https://stcourier.com/track/shipment' },
  { name: 'Trackon', trackingUrl: 'https://trackon.in/' },
  { name: 'VRL Logistics', trackingUrl: 'https://www.vrlgroup.in/track_consignment.aspx' },
  { name: 'TCI Express', trackingUrl: 'https://www.tciexpress.in/trackingdocket.aspx' },
  { name: 'Porter', trackingUrl: 'https://porter.in/' }
];

const SHIPPING_METHODS = [
  'Road Transport',
  'Rail Cargo',
  'Air Cargo',
  'Express Courier',
  'Customer Self-Pickup'
];

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isSafeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  const candidate = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const parsed = new URL(candidate);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export default function ShipmentTrackingModal({ isOpen, onClose, order, onSaved }) {
  const orderId = order?.id || null;
  const initialCustomerOrderNo =
    order?.portalOrderNumber ||
    order?.customerOrderNo ||
    order?.customerOrderNumber ||
    '';

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [presets, setPresets] = useState(DEFAULT_PRESETS);
  const [portalOrder, setPortalOrder] = useState(null);
  const [customerOrderNumber, setCustomerOrderNumber] = useState(initialCustomerOrderNo);
  const [markOutForDelivery, setMarkOutForDelivery] = useState(true);
  const [form, setForm] = useState({
    courierCompany: '',
    trackingUrl: '',
    awbNumber: '',
    consignmentId: '',
    referenceDocNo: '',
    shippingMethod: 'Road Transport',
    vehicleNo: '',
    ewayBillNo: '',
    dispatchDate: todayIso(),
    destinationPincode: '',
    customerMobile: '',
    expectedDeliveryDate: '',
    notes: ''
  });

  useEffect(() => {
    if (!isOpen || !orderId) return undefined;
    let active = true;
    const loadTracking = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await api.get(`/orders/${orderId}/shipment-tracking`);
        if (!active) return;
        const t = res.data?.shipmentTracking || null;
        const defaults = res.data?.defaults || {};
        const cpNo = res.data?.customerOrderNumber || res.data?.portalOrder?.orderNumber || initialCustomerOrderNo || '';
        setPresets(Array.isArray(res.data?.presets) && res.data.presets.length ? res.data.presets : DEFAULT_PRESETS);
        setPortalOrder(res.data?.portalOrder || null);
        setCustomerOrderNumber(cpNo);
        setForm({
          courierCompany: t?.courierCompany || defaults.courierCompany || '',
          trackingUrl: t?.trackingUrl || '',
          awbNumber: t?.awbNumber || defaults.awbNumber || '',
          consignmentId: t?.consignmentId || '',
          referenceDocNo: cpNo || t?.referenceDocNo || defaults.referenceDocNo || '',
          shippingMethod: defaults.shippingMethod || 'Road Transport',
          vehicleNo: defaults.vehicleNo || '',
          ewayBillNo: defaults.ewayBillNo || '',
          dispatchDate: t?.dispatchDate || todayIso(),
          destinationPincode: t?.destinationPincode || '',
          customerMobile: t?.customerMobile || defaults.customerMobile || '',
          expectedDeliveryDate: t?.expectedDeliveryDate || defaults.expectedDeliveryDate || '',
          notes: t?.notes || ''
        });
        const poStatus = res.data?.portalOrder?.status || '';
        setMarkOutForDelivery(!['DELIVERED', 'INVOICED', 'OUT_FOR_DELIVERY'].includes(poStatus));
      } catch (err) {
        if (active) setError(err?.response?.data?.error || err.message || 'Failed to load tracking details');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadTracking();
    return () => {
      active = false;
    };
  }, [isOpen, orderId, initialCustomerOrderNo]);

  if (!isOpen || !order) return null;

  const updateField = (key, val) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    if (error) setError('');
  };

  const applyPreset = (preset) => {
    setForm((prev) => ({
      ...prev,
      courierCompany: preset.name,
      trackingUrl: preset.trackingUrl
    }));
    if (error) setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.courierCompany.trim()) {
      setError('Courier / Transporter Company is required.');
      return;
    }
    if (!isSafeHttpUrl(form.trackingUrl)) {
      setError('Please enter a valid Tracking Website URL (e.g. https://www.dtdc.in/tracking.asp).');
      return;
    }
    if (!form.awbNumber.trim()) {
      setError('AWB / Docket / LR Number is required.');
      return;
    }
    const cleanPin = form.destinationPincode.replace(/\s+/g, '');
    if (cleanPin && !/^\d{6}$/.test(cleanPin)) {
      setError('Destination Pincode must be exactly 6 digits.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await api.put(`/orders/${orderId}/shipment-tracking`, {
        ...form,
        referenceDocNo: customerOrderNumber || form.referenceDocNo,
        destinationPincode: cleanPin,
        markOutForDelivery: Boolean(portalOrder && markOutForDelivery)
      });
      if (onSaved) {
        onSaved(
          orderId,
          res.data?.shipmentTracking || null,
          res.data?.portalUpdated,
          res.data?.syncedLogistics || {
            transporterName: form.courierCompany.trim(),
            lrNo: form.awbNumber.trim(),
            shippingMethod: form.shippingMethod,
            vehicleNo: form.vehicleNo.trim(),
            ewayBillNo: form.ewayBillNo.trim(),
            expectedDeliveryDate: form.expectedDeliveryDate
          }
        );
      }
      const displayRef = res.data?.customerOrderNumber || customerOrderNumber || 'Customer Order';
      const stageMsg =
        res.data?.portalStatus === 'COURIER_SCHEDULED'
          ? ' Scheduled for Delivery until expected delivery date.'
          : res.data?.portalStatus === 'OUT_FOR_DELIVERY'
            ? ' Marked Out for Delivery.'
            : '';
      Swal.fire({
        icon: 'success',
        title: 'Courier & Logistics Synced!',
        text: `${form.courierCompany} (${form.awbNumber}) saved for ${displayRef}.${stageMsg}`,
        timer: 2600,
        showConfirmButton: false
      });
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || err.message || 'Could not save tracking details');
    } finally {
      setSaving(false);
    }
  };

  const safePreviewUrl = isSafeHttpUrl(form.trackingUrl)
    ? (/^https?:\/\//i.test(form.trackingUrl.trim()) ? form.trackingUrl.trim() : `https://${form.trackingUrl.trim()}`)
    : null;

  const customerName = order.customer?.name || order.customerName || '';

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header — Shows Customer Order ID ONLY (Never internal SO / INV numbers) */}
        <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-cyan-600 via-sky-600 to-indigo-600 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black truncate">
                Courier &amp; Shipment Tracking
              </h3>
              <p className="text-[11px] text-sky-100 truncate font-mono">
                {customerOrderNumber ? `Customer Order: ${customerOrderNumber}` : 'Customer Order Tracking'}
                {customerName ? ` • ${customerName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer shrink-0"
            aria-label="Close tracking dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading courier &amp; logistics details...
            </div>
          ) : (
            <>
              {error && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2 text-[11px] font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Interlink Notice */}
              <div className="px-3 py-2 rounded-xl bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-[10.5px] text-sky-800 dark:text-sky-200 flex items-center gap-2">
                <Link2 className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                <span>
                  <strong>Interlinked with Transport &amp; Dispatch Logistics.</strong> Changes here automatically update Transporter, LR/AWB, Vehicle, e-Way Bill, Shipping Method, and Delivery Date.
                </span>
              </div>

              {/* Quick Courier Presets */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Quick Select Courier (auto-fills tracking website URL)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {presets.map((p) => {
                    const active = form.courierCompany.trim().toLowerCase() === p.name.toLowerCase();
                    return (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition-all cursor-pointer ${
                          active
                            ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Fields Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <Truck className="w-3 h-3 text-sky-600" />
                    Courier / Transporter Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    required
                    value={form.courierCompany}
                    onChange={(e) => updateField('courierCompany', e.target.value)}
                    placeholder="e.g. DTDC or SK BALU TRANSPORT"
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <Hash className="w-3 h-3 text-sky-600" />
                    AWB / Docket / LR Number <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    required
                    value={form.awbNumber}
                    onChange={(e) => updateField('awbNumber', e.target.value)}
                    placeholder="e.g. D123456789 / LR-000000"
                    className="h-9 text-xs font-mono font-bold"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-[11px] font-bold flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1">
                      <Globe className="w-3 h-3 text-sky-600" />
                      Tracking Website URL <span className="text-rose-500">*</span>
                    </span>
                    {safePreviewUrl && (
                      <a
                        href={safePreviewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10.5px] font-bold text-sky-600 hover:underline inline-flex items-center gap-0.5"
                      >
                        Test link <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </Label>
                  <Input
                    required
                    value={form.trackingUrl}
                    onChange={(e) => updateField('trackingUrl', e.target.value)}
                    placeholder="https://www.dtdc.in/tracking.asp"
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <Truck className="w-3 h-3 text-slate-400" />
                    Shipping Method
                  </Label>
                  <SearchableSelect
                    value={form.shippingMethod}
                    onChange={(e) => updateField('shippingMethod', e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                  >
                    {SHIPPING_METHODS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </SearchableSelect>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <FileText className="w-3 h-3 text-slate-400" />
                    Customer Order ID <span className="text-emerald-600 font-semibold">(Customer-safe)</span>
                  </Label>
                  <Input
                    readOnly
                    value={customerOrderNumber || 'Assigned automatically'}
                    className="h-9 text-xs font-mono font-bold bg-slate-50 dark:bg-slate-800/80 text-indigo-700 dark:text-indigo-300 cursor-default"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <Truck className="w-3 h-3 text-slate-400" />
                    Vehicle No
                  </Label>
                  <Input
                    value={form.vehicleNo}
                    onChange={(e) => updateField('vehicleNo', e.target.value.toUpperCase())}
                    placeholder="e.g. TN-01-AB-1234"
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <FileText className="w-3 h-3 text-slate-400" />
                    e-Way Bill No.
                  </Label>
                  <Input
                    value={form.ewayBillNo}
                    onChange={(e) => updateField('ewayBillNo', e.target.value)}
                    placeholder="12-digit e-way bill number"
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <Package className="w-3 h-3 text-slate-400" />
                    Shipment / Consignment ID <span className="text-slate-400 font-normal">(If available)</span>
                  </Label>
                  <Input
                    value={form.consignmentId}
                    onChange={(e) => updateField('consignmentId', e.target.value)}
                    placeholder="e.g. CN123456"
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-slate-400" />
                    Dispatch Date <span className="text-slate-400 font-normal">(Recommended)</span>
                  </Label>
                  <Input
                    type="date"
                    value={form.dispatchDate}
                    onChange={(e) => updateField('dispatchDate', e.target.value)}
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-slate-400" />
                    Destination Pincode <span className="text-slate-400 font-normal">(Recommended)</span>
                  </Label>
                  <Input
                    maxLength={6}
                    inputMode="numeric"
                    value={form.destinationPincode}
                    onChange={(e) => updateField('destinationPincode', e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                    placeholder="e.g. 600093"
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <Phone className="w-3 h-3 text-slate-400" />
                    Customer Mobile <span className="text-slate-400 font-normal">(Optional)</span>
                  </Label>
                  <Input
                    value={form.customerMobile}
                    onChange={(e) => updateField('customerMobile', e.target.value)}
                    placeholder="e.g. 9876543210"
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-slate-400" />
                    Expected Delivery Date <span className="text-slate-400 font-normal">(Auto-triggers Out for Delivery)</span>
                  </Label>
                  <Input
                    type="date"
                    value={form.expectedDeliveryDate}
                    onChange={(e) => updateField('expectedDeliveryDate', e.target.value)}
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-[11px] font-bold">Dispatch Notes (Optional)</Label>
                  <Input
                    value={form.notes}
                    onChange={(e) => updateField('notes', e.target.value)}
                    placeholder="Any packing or courier delivery note (never enter internal doc numbers)"
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              {portalOrder && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={markOutForDelivery}
                    onChange={(e) => setMarkOutForDelivery(e.target.checked)}
                    className="mt-0.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="text-[11px] leading-snug">
                    <div className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Sync to Customer Portal ({portalOrder.orderNumber})
                    </div>
                    <div className="text-emerald-700/80 dark:text-emerald-400/80 text-[10px] mt-0.5">
                      Shows &ldquo;Courier Assigned • Scheduled for Delivery&rdquo; until the expected delivery date arrives, then automatically flips to &ldquo;Out for Delivery&rdquo;. Internal ERP invoice numbers stay hidden.
                    </div>
                  </div>
                </label>
              )}
            </>
          )}

          {/* Footer */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving} className="h-9 px-4 text-xs cursor-pointer">
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={loading || saving}
              className="h-9 px-5 text-xs font-bold bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Saving...
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5 mr-1.5" /> Save Tracking &amp; Sync Logistics
                </>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
