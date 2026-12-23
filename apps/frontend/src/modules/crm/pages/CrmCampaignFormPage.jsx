import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import { ArrowLeft, Loader2, Save } from 'lucide-react';
import { api } from '@/lib/axios';
import { CAMPAIGN_STATUS_OPTIONS, CAMPAIGN_TYPE_OPTIONS } from '../utils/crmOptions';
import SearchableSelect from '@/components/ui/SearchableSelect';

const EMPTY_FORM = {
  ownerId: '',
  campaignName: '',
  campaignType: '-None-',
  status: 'Planning',
  startDate: '',
  endDate: '',
  expectedRevenue: '',
  budgetedCost: '',
  actualCost: '',
  expectedResponse: '',
  numbersSent: '',
  parentCampaignId: '',
  description: '',
};

const toDateInput = (val) => {
  if (!val) return '';
  return String(val).slice(0, 10);
};

export default function CrmCampaignFormPage({ bootstrap }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [draft, setDraft] = useState(null);
  const [saveAndNewFlag, setSaveAndNewFlag] = useState(false);

  const users = bootstrap?.users || [];

  const { data: allCampaigns = [] } = useQuery({
    queryKey: ['crm-campaigns', { sort: 'name_asc' }],
    queryFn: async () => (await api.get('/crm/campaigns', { params: { sort: 'name_asc' } })).data,
  });

  const { data: existing, isLoading } = useQuery({
    queryKey: ['crm-campaign', id],
    queryFn: async () => (await api.get(`/crm/campaigns/${id}`)).data,
    enabled: isEdit,
  });

  const baseForm = useMemo(() => {
    if (isEdit && existing) {
      return {
        ownerId: existing.owner_id || '',
        campaignName: existing.campaign_name || '',
        campaignType: existing.campaign_type || '-None-',
        status: existing.status || '-None-',
        startDate: toDateInput(existing.start_date),
        endDate: toDateInput(existing.end_date),
        expectedRevenue: existing.expected_revenue !== null && existing.expected_revenue !== undefined ? String(existing.expected_revenue) : '',
        budgetedCost: existing.budgeted_cost !== null && existing.budgeted_cost !== undefined ? String(existing.budgeted_cost) : '',
        actualCost: existing.actual_cost !== null && existing.actual_cost !== undefined ? String(existing.actual_cost) : '',
        expectedResponse: existing.expected_response || '',
        numbersSent: existing.numbers_sent !== null && existing.numbers_sent !== undefined ? String(existing.numbers_sent) : '',
        parentCampaignId: existing.parent_campaign_id || '',
        description: existing.description || '',
      };
    }
    return {
      ...EMPTY_FORM,
      ownerId: bootstrap?.currentUser?.id || '',
      parentCampaignId: params.get('parentId') || '',
    };
  }, [isEdit, existing, bootstrap?.currentUser?.id, params]);

  const form = draft ?? baseForm;
  const setField = (k, v) => setDraft((p) => ({ ...(p ?? baseForm), [k]: v }));

  const saveMutation = useMutation({
    mutationFn: async (payload) => {
      if (isEdit) return (await api.put(`/crm/campaigns/${id}`, payload)).data;
      return (await api.post('/crm/campaigns', payload)).data;
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ['crm-campaigns'] });
      qc.invalidateQueries({ queryKey: ['crm-campaign', id] });
      qc.invalidateQueries({ queryKey: ['crm-record-detail', 'Campaign', id] });
      if (saveAndNewFlag) {
        setSaveAndNewFlag(false);
        setDraft({ ...EMPTY_FORM, ownerId: bootstrap?.currentUser?.id || '' });
        Swal.fire({ icon: 'success', title: `Saved ${saved.campaign_no}`, timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
        if (isEdit) navigate('/crm/activities/create');
      } else {
        Swal.fire({ icon: 'success', title: `Campaign ${saved.campaign_no} saved`, timer: 1200, toast: true, position: 'top-end', showConfirmButton: false });
        navigate(`/crm/activities/${saved.id}`);
      }
    },
    onError: (err) => {
      setSaveAndNewFlag(false);
      Swal.fire({ icon: 'error', title: 'Save Failed', text: err.response?.data?.message || err.message });
    },
  });

  const handleSubmit = (andNew = false) => {
    if (!form.campaignName.trim()) {
      Swal.fire({ icon: 'warning', title: 'Campaign Name is required' });
      return;
    }
    setSaveAndNewFlag(andNew);
    saveMutation.mutate({
      ownerId: form.ownerId || null,
      campaignName: form.campaignName.trim(),
      campaignType: form.campaignType === '-None-' ? null : form.campaignType,
      status: form.status === '-None-' ? null : form.status,
      startDate: form.startDate || null,
      endDate: form.endDate || null,
      expectedRevenue: form.expectedRevenue !== '' ? Number(form.expectedRevenue) : 0,
      budgetedCost: form.budgetedCost !== '' ? Number(form.budgetedCost) : 0,
      actualCost: form.actualCost !== '' ? Number(form.actualCost) : 0,
      expectedResponse: form.expectedResponse || null,
      numbersSent: form.numbersSent !== '' ? parseInt(form.numbersSent, 10) : null,
      parentCampaignId: form.parentCampaignId || null,
      description: form.description || null,
    });
  };

  if (isEdit && isLoading) {
    return (
      <div className="py-24 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading campaign...
      </div>
    );
  }

  const labelCls = 'text-xs font-medium text-slate-600 dark:text-slate-300 sm:w-40 sm:text-right sm:pr-3 shrink-0';
  const inputCls = 'w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500';
  const reqInputCls = 'w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 border-l-4 border-l-rose-500 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500';

  const parentOptions = allCampaigns.filter((c) => c.id !== id);

  return (
    <div className="pt-2 pb-10 space-y-3">
      {/* Top Action Header (matches Screenshot 2: Cancel | Save and New | Save) */}
      <div className="sticky top-0 z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate(isEdit ? `/crm/activities/${id}` : '/crm/activities')}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
              {isEdit ? 'Edit Campaign' : 'Create Campaign'}
            </h1>
            {existing?.campaign_no && (
              <p className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">{existing.campaign_no}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(isEdit ? `/crm/activities/${id}` : '/crm/activities')}
            className="h-8 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => handleSubmit(true)}
            className="h-8 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
          >
            Save and New
          </button>
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => handleSubmit(false)}
            className="h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saveMutation.isPending ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>

      {/* Campaign Information Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-5">
        <div>
          <h2 className="text-xs font-extrabold text-slate-800 dark:text-slate-100 uppercase tracking-wide mb-4">
            Campaign Information
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Campaign Owner</label>
              <div className="flex-1 min-w-0">
                <SearchableSelect value={form.ownerId} onChange={(e) => setField('ownerId', e.target.value)} className={inputCls}>
                  <option value="">Select owner</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </SearchableSelect>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Type</label>
              <div className="flex-1 min-w-0">
                <SearchableSelect value={form.campaignType} onChange={(e) => setField('campaignType', e.target.value)} className={reqInputCls}>
                  {CAMPAIGN_TYPE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                </SearchableSelect>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Campaign Name *</label>
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  value={form.campaignName}
                  onChange={(e) => setField('campaignName', e.target.value)}
                  placeholder="Enter campaign name"
                  className={reqInputCls}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Status</label>
              <div className="flex-1 min-w-0">
                <SearchableSelect value={form.status} onChange={(e) => setField('status', e.target.value)} className={inputCls}>
                  {CAMPAIGN_STATUS_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                </SearchableSelect>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Start Date</label>
              <div className="flex-1 min-w-0">
                <input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setField('startDate', e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>End Date</label>
              <div className="flex-1 min-w-0">
                <input
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setField('endDate', e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Expected Revenue (₹)</label>
              <div className="flex-1 min-w-0">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.expectedRevenue}
                  onChange={(e) => setField('expectedRevenue', e.target.value)}
                  placeholder="0.00"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Budgeted Cost (₹)</label>
              <div className="flex-1 min-w-0">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.budgetedCost}
                  onChange={(e) => setField('budgetedCost', e.target.value)}
                  placeholder="0.00"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Actual Cost (₹)</label>
              <div className="flex-1 min-w-0">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.actualCost}
                  onChange={(e) => setField('actualCost', e.target.value)}
                  placeholder="0.00"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Expected Response</label>
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  value={form.expectedResponse}
                  onChange={(e) => setField('expectedResponse', e.target.value)}
                  placeholder="e.g. 15%"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Numbers Sent</label>
              <div className="flex-1 min-w-0">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.numbersSent}
                  onChange={(e) => setField('numbersSent', e.target.value)}
                  placeholder="e.g. 500"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Parent Campaign</label>
              <div className="flex-1 min-w-0">
                <SearchableSelect value={form.parentCampaignId} onChange={(e) => setField('parentCampaignId', e.target.value)} className={inputCls}>
                  <option value="">-None-</option>
                  {parentOptions.map((c) => (
                    <option key={c.id} value={c.id}>{c.campaign_no} — {c.campaign_name}</option>
                  ))}
                </SearchableSelect>
              </div>
            </div>
          </div>
        </div>

        {/* Description Information */}
        <div className="border-t border-slate-100 dark:border-slate-800 pt-5">
          <h2 className="text-xs font-extrabold text-slate-800 dark:text-slate-100 uppercase tracking-wide mb-3">
            Description Information
          </h2>
          <div className="flex flex-col sm:flex-row sm:items-start gap-1">
            <label className={`${labelCls} sm:pt-2`}>Description</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              placeholder="Campaign goals, target audience, channels, remarks..."
              className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
