import { useRef, useState } from 'react';
import {
  Paperclip, UploadCloud, FileText,
  Eye, Download, Trash2, Loader2, X
} from 'lucide-react';
import { api } from '@/lib/axios';
import Swal from 'sweetalert2';

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function isImageFile(att) {
  const type = String(att?.type || '').toLowerCase();
  const name = String(att?.name || att?.url || '').toLowerCase();
  return type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(name);
}

function resolveFileUrl(url) {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  const base = (api.defaults.baseURL || '').replace(/\/api\/?$/, '');
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
}

export default function AssetInvoiceAttachmentsSection({
  invoiceId = null,
  attachments = [],
  onChange,
  autoPersist = false,
  disabled = false,
  title = 'Vendor Invoice Attachments',
}) {
  const inputRef = useRef(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const list = Array.isArray(attachments) ? attachments : [];

  const persistIfNeeded = async (nextList) => {
    if (autoPersist && invoiceId) {
      const res = await api.patch(`/asset-management/ap-invoices/${invoiceId}/attachments`, {
        attachments: nextList,
      });
      if (onChange) onChange(res.data?.attachments || nextList, res.data);
    } else if (onChange) {
      onChange(nextList);
    }
  };

  const handleUploadFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0 || disabled) return;
    setIsUploading(true);
    try {
      const fd = new FormData();
      if (invoiceId) fd.append('invoiceId', invoiceId);
      files.forEach((f) => fd.append('files', f));
      const res = await api.post('/asset-management/ap-invoices/upload-attachments', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const uploaded = res.data?.files || [];
      const nextList = [...list, ...uploaded];
      await persistIfNeeded(nextList);
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: `${uploaded.length} file${uploaded.length === 1 ? '' : 's'} attached`,
        showConfirmButton: false,
        timer: 2200,
      });
    } catch (err) {
      Swal.fire({
        icon: 'error',
        title: 'Upload Failed',
        text: err.response?.data?.error || 'Could not upload attachments.',
        confirmButtonColor: '#4f46e5',
      });
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleRemove = async (att) => {
    if (disabled) return;
    const nextList = list.filter((x) => x.id !== att.id && x.url !== att.url);
    try {
      if (autoPersist && invoiceId) {
        await persistIfNeeded(nextList);
      } else {
        if (att.url) {
          await api.delete('/asset-management/ap-invoices/attachments', { data: { url: att.url } }).catch(() => {});
        }
        if (onChange) onChange(nextList);
      }
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'info',
        title: 'Attachment removed',
        showConfirmButton: false,
        timer: 1800,
      });
    } catch (err) {
      Swal.fire({
        icon: 'error',
        title: 'Remove Failed',
        text: err.response?.data?.error || 'Could not remove attachment.',
        confirmButtonColor: '#4f46e5',
      });
    }
  };

  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 bg-slate-50/30 dark:bg-slate-900/20 space-y-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
            {title}
          </h3>
          <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-extrabold font-mono">
            {list.length} file{list.length === 1 ? '' : 's'}
          </span>
        </div>

        {!disabled && (
          <button
            type="button"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
          >
            {isUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
            {isUploading ? 'Uploading...' : 'Add Files'}
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv"
        className="hidden"
        onChange={(e) => handleUploadFiles(e.target.files)}
      />

      {!disabled && (
        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleUploadFiles(e.dataTransfer?.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={`rounded-xl border-2 border-dashed px-4 py-4 text-center transition-all cursor-pointer ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/50 hover:border-indigo-400'
          }`}
        >
          <UploadCloud className="w-6 h-6 mx-auto text-indigo-500 mb-1" />
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Drop multiple vendor invoice PDFs or photos here, or <span className="text-indigo-600 dark:text-indigo-400 underline">browse</span>
          </p>
          <p className="text-[10.5px] text-slate-400 mt-0.5">
            Supports multiple PDF, JPG, PNG, WEBP, Excel/Word files (up to 25 MB each)
          </p>
        </div>
      )}

      {list.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {list.map((att) => {
            const fullUrl = resolveFileUrl(att.url);
            const img = isImageFile(att);
            return (
              <div
                key={att.id || att.url}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 flex items-center justify-between gap-2.5 hover:border-indigo-300 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {img ? (
                    <img
                      src={fullUrl}
                      alt={att.name}
                      onClick={() => setPreviewUrl(fullUrl)}
                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 cursor-pointer"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate" title={att.name}>
                      {att.name || att.originalName || 'Attachment'}
                    </p>
                    <p className="text-[10px] text-slate-400 font-mono">
                      {formatBytes(att.size)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {img ? (
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(fullUrl)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                      title="Preview"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <a
                      href={fullUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                      title="Open"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <a
                    href={fullUrl}
                    download={att.name || 'attachment'}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                    title="Download"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </a>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => handleRemove(att)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      title="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        disabled && (
          <p className="text-xs text-slate-400 italic py-2">No vendor invoice attachments uploaded yet.</p>
        )
      )}

      {previewUrl && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewUrl}
            alt="Invoice attachment preview"
            className="max-h-[90vh] max-w-[92vw] rounded-xl shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
