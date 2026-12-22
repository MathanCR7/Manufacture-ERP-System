import { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Loader2,
  Phone,
  Search,
  User,
  X,
  CalendarClock,
} from 'lucide-react';
import { api } from '@/lib/axios';
import Swal from 'sweetalert2';
import { resolveMediaUrl } from '../utils/crmOptions';

/**
 * Zoho-style circular Lead / Contact image uploader posting to /api/crm/upload-image.
 */
export function CrmAvatarUploader({ value, onChange, label = 'Image', module = 'leads', recordNo = '' }) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [failedUrl, setFailedUrl] = useState(null);

  const imgSrc = resolveMediaUrl(value);
  const imgError = Boolean(imgSrc && failedUrl === imgSrc);

  const handleFile = async (file) => {
    if (!file) return;
    if (!/^image\//i.test(file.type)) {
      Swal.fire({ icon: 'warning', title: 'Invalid File', text: 'Please select a PNG, JPG, WEBP, or GIF image.' });
      return;
    }
    setUploading(true);
    setFailedUrl(null);
    try {
      const fd = new FormData();
      fd.append('module', module);
      if (recordNo) fd.append('recordNo', recordNo);
      fd.append('file', file);
      const res = await api.post('/crm/upload-image', fd);
      onChange?.(res.data?.url || '');
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Upload Failed', text: err.response?.data?.message || err.message });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="group relative h-16 w-16 rounded-full bg-slate-200/80 dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-700 flex items-center justify-center overflow-hidden cursor-pointer shrink-0 hover:border-blue-500 transition-colors shadow-xs"
        title={`Upload ${label}`}
      >
        {imgSrc && !imgError ? (
          <img
            src={imgSrc}
            alt={label}
            onError={() => setFailedUrl(imgSrc)}
            className="w-full h-full object-cover"
          />
        ) : (
          <User className="h-8 w-8 text-slate-400 dark:text-slate-500" strokeWidth={1.6} />
        )}
        <span className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
        </span>
      </button>
      <div className="flex flex-col gap-0.5">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline text-left cursor-pointer"
        >
          {uploading ? 'Uploading...' : imgSrc && !imgError ? 'Change Image' : 'Upload Image'}
        </button>
        {imgError && (
          <span className="text-[10.5px] text-amber-600">Image unavailable — please re-upload</span>
        )}
        {imgSrc && (
          <button
            type="button"
            onClick={() => { setFailedUrl(null); onChange?.(''); }}
            className="text-[11px] font-medium text-rose-500 hover:underline text-left cursor-pointer"
          >
            Remove
          </button>
        )}
        <span className="text-[10px] text-slate-400">
          Stored in <code className="font-mono">/uploads/crm/{module}/{recordNo || '<auto-no>'}/</code>
        </span>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/**
 * Zoho-style ribbon flag badge showing Today (amber), upcoming date (green), or overdue date (red)
 * with tooltip containing the activity subject.
 */
export function CrmActivityRibbon({ dueDate, subject, activityType }) {
  if (!dueDate) return null;
  const parsed = new Date(dueDate);
  if (Number.isNaN(parsed.getTime())) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(parsed);
  d.setHours(0, 0, 0, 0);
  const diffDays = Math.round((d.getTime() - today.getTime()) / 86400000);

  let label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  let cls = 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
  if (diffDays === 0) {
    label = 'Today';
    cls = 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300';
  } else if (diffDays < 0) {
    cls = 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300';
  }

  const tip = [activityType, subject || `Follow-up on ${label}`].filter(Boolean).join(': ');
  const Icon = String(activityType || '').toLowerCase() === 'call' ? Phone : CalendarClock;

  return (
    <span
      title={tip}
      className={`group relative inline-flex items-center gap-1 pl-1.5 pr-2.5 py-0.5 text-[10.5px] font-bold rounded-l-sm whitespace-nowrap ${cls}`}
      style={{ clipPath: 'polygon(0 0, calc(100% - 7px) 0, 100% 50%, calc(100% - 7px) 100%, 0 100%)' }}
    >
      <Icon className="h-3 w-3 shrink-0" />
      <span>{label}</span>
    </span>
  );
}

/**
 * Searchable lookup dialog for Customer Account, Supplier Vendor, or Reporting-To Contact.
 */
export function CrmLookupModal({
  title = 'Select Record',
  items = [],
  selectedId = '',
  getTitle = (item) => item.name,
  getSubtitle = () => '',
  onSelect,
  onClose,
}) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items.slice(0, 100);
    return items
      .filter((it) =>
        `${getTitle(it)} ${getSubtitle(it)}`.toLowerCase().includes(q)
      )
      .slice(0, 100);
  }, [items, search, getTitle, getSubtitle]);

  return (
    <div className="fixed inset-0 z-[1150] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-3 border-b border-slate-100 dark:border-slate-800">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              autoFocus
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, phone, email, or GSTIN..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          <button
            type="button"
            onClick={() => onSelect?.(null)}
            className="w-full text-left px-4 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-50/50 dark:hover:bg-rose-950/20 cursor-pointer"
          >
            — Clear selection —
          </button>
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-slate-400">No matching records.</p>
          ) : (
            filtered.map((item) => {
              const active = item.id === selectedId;
              const sub = getSubtitle(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect?.(item)}
                  className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-blue-50/70 dark:hover:bg-slate-800 cursor-pointer ${
                    active ? 'bg-blue-50/60 dark:bg-blue-950/30' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{getTitle(item)}</p>
                    {sub && <p className="text-[11px] text-slate-500 truncate">{sub}</p>}
                  </div>
                  {active && <Check className="h-4 w-4 text-blue-600 shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
