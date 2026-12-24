import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Info,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import SearchableSelect from '@/components/ui/SearchableSelect';

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (!Number.isFinite(b) || b <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  const val = b / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? val.toFixed(0) : val.toFixed(val >= 10 ? 1 : 2)} ${units[exp]}`;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function getCategoryMeta(category, isFolder) {
  if (isFolder || category === 'folder') {
    return { Icon: Folder, label: 'Folder', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-50 dark:bg-emerald-950/40' };
  }
  switch (category) {
    case 'pdf':
      return { Icon: FileText, label: 'PDF Document', color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-50 dark:bg-rose-950/40' };
    case 'doc':
      return { Icon: FileText, label: 'Document', color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-50 dark:bg-blue-950/40' };
    case 'sheet':
      return { Icon: FileSpreadsheet, label: 'Spreadsheet', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-50 dark:bg-emerald-950/40' };
    case 'slide':
      return { Icon: FileText, label: 'Presentation', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-50 dark:bg-amber-950/40' };
    case 'image':
      return { Icon: FileImage, label: 'Image', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-50 dark:bg-violet-950/40' };
    case 'audio':
      return { Icon: FileAudio, label: 'Audio (MP3)', color: 'text-pink-600 dark:text-pink-400', bg: 'bg-pink-50 dark:bg-pink-950/40' };
    case 'video':
      return { Icon: FileVideo, label: 'Video', color: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-50 dark:bg-indigo-950/40' };
    case 'archive':
      return { Icon: FileArchive, label: 'Archive', color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-50 dark:bg-orange-950/40' };
    default:
      return { Icon: File, label: 'File', color: 'text-slate-500 dark:text-slate-400', bg: 'bg-slate-100 dark:bg-slate-800' };
  }
}

function getStorageColors(level = 'green') {
  if (level === 'red') {
    return {
      bar: 'bg-gradient-to-r from-rose-500 to-red-600',
      badge: 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-900',
      text: 'text-rose-600 dark:text-rose-400',
      label: 'Critical',
    };
  }
  if (level === 'amber') {
    return {
      bar: 'bg-gradient-to-r from-amber-400 to-orange-500',
      badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-900',
      text: 'text-amber-600 dark:text-amber-400',
      label: 'Moderate',
    };
  }
  return {
    bar: 'bg-gradient-to-r from-emerald-500 to-teal-500',
    badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900',
    text: 'text-emerald-600 dark:text-emerald-400',
    label: 'Healthy',
  };
}

function FolderTreeNode({ node, activeFolderId, onSelect, depth = 0 }) {
  const [expanded, setExpanded] = useState(depth < 1);
  const hasChildren = Array.isArray(node.children) && node.children.length > 0;
  const active = activeFolderId === node.id;
  return (
    <div>
      <div
        className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs cursor-pointer transition-colors ${
          active
            ? 'bg-blue-600/15 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 font-bold'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
        }`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        onClick={() => onSelect(node.id)}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) setExpanded((p) => !p);
          }}
          className={`p-0.5 rounded shrink-0 ${hasChildren ? 'text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer' : 'opacity-0 pointer-events-none'}`}
        >
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </button>
        {active ? (
          <FolderOpen className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
        ) : (
          <Folder className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        )}
        <span className="truncate flex-1">{node.name}</span>
      </div>
      {hasChildren && expanded && (
        <div className="space-y-0.5 mt-0.5">
          {node.children.map((child) => (
            <FolderTreeNode
              key={child.id}
              node={child}
              activeFolderId={activeFolderId}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function DriveSetupGuide({ missingKeys = [], errorMsg = '', onRetry, retrying }) {
  return (
    <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-6 sm:p-8 max-w-3xl mx-auto shadow-sm space-y-5">
      <div className="flex items-start gap-3">
        <div className="h-11 w-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center shrink-0">
          <HardDrive className="h-6 w-6 text-blue-600 dark:text-blue-400" />
        </div>
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white">Connect Google Drive</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Save CRM folders, PDFs, Word/Excel files, images, MP3 audio, videos &amp; more directly into your Google Drive with live storage monitoring.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300 font-medium">
          <strong>Connection Error:</strong> {errorMsg}
        </div>
      )}

      {missingKeys.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          Missing environment variable(s) in <code className="font-mono font-bold">apps/backend/.env</code>:{' '}
          <span className="font-mono font-bold">{missingKeys.join(', ')}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 dark:text-slate-300">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
          <p className="font-bold text-slate-900 dark:text-white">1. Google Cloud Console</p>
          <p>• Create project &amp; enable <strong>Google Drive API</strong>.</p>
          <p>• Configure OAuth consent screen (External) &amp; click <strong>Publish app</strong>.</p>
          <p>• Create Web Client with redirect URI:<br /><code className="text-[10.5px] font-mono break-all text-blue-600">https://developers.google.com/oauthplayground</code></p>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
          <p className="font-bold text-slate-900 dark:text-white">2. OAuth Playground &amp; .env</p>
          <p>• Scope: <code className="text-[10.5px] font-mono text-blue-600">https://www.googleapis.com/auth/drive.file</code></p>
          <p>• Exchange code to copy your <strong>Refresh token</strong>.</p>
          <p>• Add to <code className="font-mono">apps/backend/.env</code> (without quotes) and restart backend.</p>
        </div>
      </div>

      <pre className="rounded-xl bg-slate-950 text-emerald-300 p-3.5 text-[11px] font-mono overflow-x-auto">{`CLIENT_ID=your-client-id
CLIENT_SECRET=your-client-secret
REFRESH_TOKEN=your-refresh-token
# Optional: specify existing folder ID (otherwise auto-creates "ERP Sales CRM")
# GOOGLE_DRIVE_ROOT_FOLDER_ID=your-folder-id`}</pre>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          {retrying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Check Connection
        </button>
      </div>
    </div>
  );
}

function DrivePreviewModal({ item, onClose, onDownload }) {
  const [blobUrl, setBlobUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let createdUrl = null;
    api.get(`/crm/drive/items/${item.id}/download`, {
      params: { inline: 1 },
      responseType: 'blob',
    })
      .then((res) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(res.data);
        setBlobUrl(createdUrl);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.data?.message || 'Unable to load preview.');
        setLoading(false);
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [item.id]);

  return (
    <div className="fixed inset-0 z-[1500] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{item.name}</h3>
            <p className="text-[11px] text-slate-400">{formatBytes(item.sizeBytes)} · {item.mimeType}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onDownload(item)}
              className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Download
            </button>
            {item.webViewLink && (
              <a
                href={item.webViewLink}
                target="_blank"
                rel="noreferrer"
                className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open in Drive
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-[320px] bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-4 overflow-auto">
          {loading ? (
            <div className="inline-flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading preview from Google Drive...
            </div>
          ) : error ? (
            <p className="text-xs text-rose-600">{error}</p>
          ) : item.category === 'image' ? (
            <img src={blobUrl} alt={item.name} className="max-h-[70vh] max-w-full rounded-lg shadow-md object-contain" />
          ) : item.category === 'audio' ? (
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-center shadow-sm">
              <div className="h-14 w-14 mx-auto rounded-full bg-pink-100 dark:bg-pink-950/60 flex items-center justify-center">
                <FileAudio className="h-7 w-7 text-pink-600 dark:text-pink-400" />
              </div>
              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{item.name}</p>
              <audio controls autoPlay src={blobUrl} className="w-full" />
            </div>
          ) : item.category === 'video' ? (
            <video controls src={blobUrl} className="max-h-[70vh] max-w-full rounded-lg shadow-md bg-black" />
          ) : item.category === 'pdf' ? (
            <iframe title={item.name} src={blobUrl} className="w-full h-[70vh] rounded-lg border border-slate-200 dark:border-slate-800 bg-white" />
          ) : (
            <div className="text-center space-y-3">
              <p className="text-xs text-slate-500">Inline preview isn&apos;t available for this file type.</p>
              <button
                type="button"
                onClick={() => onDownload(item)}
                className="h-9 px-4 rounded-lg bg-blue-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> Download File
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { Skeleton } from '@/components/ui/skeleton';

function DriveWorkspaceSkeleton() {
  return (
    <div className="pt-2 pb-4 min-h-[580px] lg:h-[calc(100vh-88px)] flex flex-col">
      <div className="flex-1 min-h-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm flex flex-col lg:flex-row">
        <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/80 p-3 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-6 w-4/5 rounded-md" />
            <Skeleton className="h-6 w-3/4 rounded-md ml-3" />
            <Skeleton className="h-6 w-2/3 rounded-md ml-3" />
          </div>
          <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
            <Skeleton className="h-4 w-36 rounded" />
            <Skeleton className="h-2.5 w-full rounded-full" />
            <Skeleton className="h-3 w-28 rounded" />
            <Skeleton className="h-7 w-full rounded-lg" />
          </div>
        </aside>
        <main className="flex-1 min-w-0 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
            <Skeleton className="h-5 w-40 rounded" />
            <div className="flex gap-2">
              <Skeleton className="h-8 w-24 rounded-lg" />
              <Skeleton className="h-8 w-28 rounded-lg" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-8 w-56 rounded-lg" />
            <Skeleton className="h-8 w-28 rounded-lg" />
            <Skeleton className="h-8 w-36 rounded-lg" />
          </div>
          <div className="space-y-2 pt-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-lg" />
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}

export default function CrmDocumentsPage() {
  const qc = useQueryClient();
  const fileInputRef = useRef(null);

  const [activeFolderId, setActiveFolderId] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [sort, setSort] = useState('modified_desc');
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'grid'
  const [showDetails, setShowDetails] = useState(true);
  const [teamExpanded, setTeamExpanded] = useState(true);
  const [selectedItem, setSelectedItem] = useState(null);
  const [previewItem, setPreviewItem] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadPct, setUploadPct] = useState(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  // Debounce Drive search so typing doesn't spam Google Drive API on every keystroke
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  // Single fast initial request (status + storage + folder tree + root items fetched in parallel on server)
  const { data: initData, isLoading: initLoading, refetch: refetchInit, isFetching: initFetching } = useQuery({
    queryKey: ['crm-drive-init'],
    queryFn: async () => {
      const payload = (await api.get('/crm/drive/init')).data;
      if (payload?.configured) {
        if (payload.storage) qc.setQueryData(['crm-drive-storage'], payload.storage);
        if (payload.folderTree) qc.setQueryData(['crm-drive-folders'], payload.folderTree);
        if (payload.itemsData && payload.rootFolderId) {
          qc.setQueryData(
            ['crm-drive-items', payload.rootFolderId, '', 'all', 'modified_desc'],
            payload.itemsData
          );
        }
      }
      return payload;
    },
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const configured = Boolean(initData?.configured);
  const rootFolderId = initData?.rootFolderId || '';
  const effectiveFolderId = activeFolderId || rootFolderId;

  const { data: storageData, refetch: refetchStorage } = useQuery({
    queryKey: ['crm-drive-storage'],
    queryFn: async () => (await api.get('/crm/drive/storage')).data,
    enabled: configured,
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const { data: folderTreeData, refetch: refetchFolders } = useQuery({
    queryKey: ['crm-drive-folders'],
    queryFn: async () => (await api.get('/crm/drive/folders')).data,
    enabled: configured,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const { data: itemsData, isLoading: itemsLoading, isFetching: itemsFetching, refetch: refetchItems } = useQuery({
    queryKey: ['crm-drive-items', effectiveFolderId, debouncedSearch, typeFilter, sort],
    queryFn: async () =>
      (await api.get('/crm/drive/items', {
        params: {
          folderId: effectiveFolderId || undefined,
          search: debouncedSearch || undefined,
          type: typeFilter,
          sort,
        },
      })).data,
    enabled: configured && Boolean(effectiveFolderId),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });

  const handleManualRefresh = async () => {
    try {
      setIsManualRefreshing(true);
      const [freshStorage, freshFolders, freshItems] = await Promise.all([
        api.get('/crm/drive/storage', { params: { refresh: 1 } }).then((r) => r.data),
        api.get('/crm/drive/folders', { params: { refresh: 1 } }).then((r) => r.data),
        api.get('/crm/drive/items', {
          params: {
            folderId: effectiveFolderId || undefined,
            search: debouncedSearch || undefined,
            type: typeFilter,
            sort,
            refresh: 1,
          },
        }).then((r) => r.data),
      ]);
      qc.setQueryData(['crm-drive-storage'], freshStorage);
      qc.setQueryData(['crm-drive-folders'], freshFolders);
      qc.setQueryData(['crm-drive-items', effectiveFolderId, debouncedSearch, typeFilter, sort], freshItems);
    } catch {
      refetchItems();
      refetchFolders();
      refetchStorage();
    } finally {
      setIsManualRefreshing(false);
    }
  };

  const currentFolder = itemsData?.folder || initData?.itemsData?.folder || null;
  const breadcrumbs = useMemo(() => itemsData?.breadcrumbs || initData?.itemsData?.breadcrumbs || [], [itemsData, initData]);
  const items = itemsData?.items || [];
  const inspectedItem = selectedItem || currentFolder;

  const storage = storageData || initData?.storage || null;
  const storageColors = getStorageColors(storage?.level || 'green');

  const createFolderMutation = useMutation({
    mutationFn: async ({ name, parentId }) =>
      (await api.post('/crm/drive/folders', { name, parentId })).data,
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ['crm-drive-folders'] });
      qc.invalidateQueries({ queryKey: ['crm-drive-items'] });
      Swal.fire({
        icon: 'success',
        title: `Folder "${created.name}" created in Google Drive`,
        timer: 1400,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Folder Error', text: err.response?.data?.message || err.message }),
  });

  const uploadMutation = useMutation({
    mutationFn: async ({ files, folderId }) => {
      const fileList = Array.from(files || []);
      if (!fileList.length) {
        throw new Error('Please choose at least one file to upload.');
      }
      const fd = new FormData();
      fd.append('folderId', folderId || effectiveFolderId || '');
      fileList.forEach((f) => fd.append('files', f, f.name));
      return (await api.post('/crm/drive/upload', fd, {
        onUploadProgress: (evt) => {
          if (evt.total) setUploadPct(Math.round((evt.loaded / evt.total) * 100));
        },
      })).data;
    },
    onSuccess: (res) => {
      setUploadPct(null);
      qc.invalidateQueries({ queryKey: ['crm-drive-items'] });
      qc.invalidateQueries({ queryKey: ['crm-drive-folders'] });
      if (res?.storage) qc.setQueryData(['crm-drive-storage'], res.storage);
      else refetchStorage();
      Swal.fire({
        icon: 'success',
        title: `Uploaded ${res.uploaded?.length || 1} file(s) to Google Drive`,
        timer: 1600,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    },
    onError: (err) => {
      setUploadPct(null);
      Swal.fire({ icon: 'error', title: 'Upload Failed', text: err.response?.data?.message || err.message });
    },
  });

  const renameMutation = useMutation({
    mutationFn: async ({ id, name }) => (await api.patch(`/crm/drive/items/${id}`, { name })).data,
    onSuccess: (updated) => {
      setSelectedItem(updated);
      qc.invalidateQueries({ queryKey: ['crm-drive-items'] });
      qc.invalidateQueries({ queryKey: ['crm-drive-folders'] });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Rename Failed', text: err.response?.data?.message || err.message }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id) => (await api.delete(`/crm/drive/items/${id}`)).data,
    onSuccess: (res) => {
      setSelectedItem(null);
      qc.invalidateQueries({ queryKey: ['crm-drive-items'] });
      qc.invalidateQueries({ queryKey: ['crm-drive-folders'] });
      if (res?.storage) qc.setQueryData(['crm-drive-storage'], res.storage);
      else refetchStorage();
      Swal.fire({
        icon: 'success',
        title: 'Moved to Google Drive Trash',
        timer: 1400,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Delete Failed', text: err.response?.data?.message || err.message }),
  });

  const promptCreateFolder = async (parentId = effectiveFolderId) => {
    const res = await Swal.fire({
      title: 'Create New Folder',
      input: 'text',
      inputPlaceholder: 'Enter folder name (e.g. Invoices, Brochures, Audio)...',
      showCancelButton: true,
      confirmButtonText: 'Add Folder',
      confirmButtonColor: '#2563eb',
      inputValidator: (v) => (!String(v || '').trim() ? 'Please enter a folder name.' : undefined),
    });
    if (!res.isConfirmed) return;
    createFolderMutation.mutate({ name: res.value.trim(), parentId });
  };

  const promptRename = async (item) => {
    const res = await Swal.fire({
      title: 'Rename Item',
      input: 'text',
      inputValue: item.name,
      showCancelButton: true,
      confirmButtonText: 'Save',
      confirmButtonColor: '#2563eb',
      inputValidator: (v) => (!String(v || '').trim() ? 'Name cannot be empty.' : undefined),
    });
    if (!res.isConfirmed || res.value.trim() === item.name) return;
    renameMutation.mutate({ id: item.id, name: res.value.trim() });
  };

  const confirmDelete = async (item) => {
    const ok = await Swal.fire({
      icon: 'warning',
      title: `Move "${item.name}" to Trash?`,
      text: 'The item will be moved to Google Drive Trash and can be restored from Google Drive.',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Move to Trash',
    });
    if (!ok.isConfirmed) return;
    deleteMutation.mutate(item.id);
  };

  const handleDownload = async (item) => {
    try {
      const res = await api.get(`/crm/drive/items/${item.id}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Download Failed', text: err?.response?.data?.message || err.message });
    }
  };

  const handleCopyPermalink = (link) => {
    if (!link) return;
    navigator.clipboard?.writeText(link);
    Swal.fire({
      icon: 'success',
      title: 'Google Drive link copied!',
      timer: 1100,
      toast: true,
      position: 'top-end',
      showConfirmButton: false,
    });
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (!configured) return;
    // Snapshot FileList immediately before DataTransfer is cleared after the event handler
    const dropped = Array.from(e.dataTransfer?.files || []);
    if (dropped.length > 0) {
      uploadMutation.mutate({ files: dropped, folderId: effectiveFolderId });
    }
  };

  if (initLoading) {
    return <DriveWorkspaceSkeleton />;
  }

  if (!configured) {
    return (
      <div className="py-6 space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-black text-slate-900 dark:text-white inline-flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-blue-600" /> Documents (Google Drive)
          </h1>
        </div>
        <DriveSetupGuide
          missingKeys={initData?.missingKeys || []}
          errorMsg={initData?.error || ''}
          onRetry={() => refetchInit()}
          retrying={initFetching}
        />
      </div>
    );
  }

  const inspectedMeta = inspectedItem ? getCategoryMeta(inspectedItem.category, inspectedItem.isFolder) : null;
  const InspectedIcon = inspectedMeta?.Icon || Folder;

  return (
    <div className="pt-2 pb-4 min-h-[580px] lg:h-[calc(100vh-88px)] flex flex-col">
      <div className="flex-1 min-h-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm flex flex-col lg:flex-row">
        {/* LEFT SIDEBAR: Folder Tree + Live Color-Coded Google Drive Storage Widget */}
        <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/80 flex flex-col min-h-0">
          <div className="p-3 space-y-2 border-b border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => { setActiveFolderId(rootFolderId); setSelectedItem(null); }}
              className={`w-full px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors ${
                effectiveFolderId === rootFolderId
                  ? 'bg-slate-200/90 dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/50'
              }`}
            >
              <FolderOpen className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="truncate">My Folders</span>
            </button>
          </div>

          {/* Folder Tree */}
          <div className="flex-1 max-h-56 lg:max-h-none overflow-y-auto p-3 space-y-2">
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => setTeamExpanded((p) => !p)}
                className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 cursor-pointer"
              >
                {teamExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                <span>Drive Folders</span>
              </button>
              <button
                type="button"
                onClick={() => promptCreateFolder(rootFolderId)}
                className="p-1 rounded-md text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer"
                title="Create new folder in Google Drive"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {teamExpanded && (
              <div className="space-y-0.5">
                <FolderTreeNode
                  node={{
                    id: rootFolderId,
                    name: initData?.rootFolderName || 'ERP Sales CRM',
                    children: folderTreeData?.tree || initData?.folderTree?.tree || [],
                  }}
                  activeFolderId={effectiveFolderId}
                  onSelect={(fid) => { setActiveFolderId(fid); setSelectedItem(null); }}
                />
              </div>
            )}
          </div>

          {/* LEFT BOTTOM: Live Color-Coded Google Drive Storage Widget */}
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/95 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <HardDrive className={`h-4 w-4 shrink-0 ${storageColors.text}`} />
                <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">Google Drive Storage</span>
              </div>
              {storage && (
                <span className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border ${storageColors.badge}`}>
                  {storageColors.label}
                </span>
              )}
            </div>

            {storage ? (
              <>
                <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${storageColors.bar}`}
                    style={{ width: `${Math.max(2, storage.percentUsed || 0)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                    {formatBytes(storage.usage)} <span className="font-normal text-slate-400">of {storage.limit > 0 ? formatBytes(storage.limit) : '∞'}</span>
                  </span>
                  <span className={`font-bold tabular-nums ${storageColors.text}`}>
                    {storage.limit > 0 ? `${storage.percentUsed}%` : 'Live'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>Drive: {formatBytes(storage.usageInDrive)}</span>
                  <span>Trash: {formatBytes(storage.usageInDriveTrash)}</span>
                </div>
              </>
            ) : (
              <p className="text-[11px] text-slate-400">Fetching live quota...</p>
            )}

            <div className="flex items-center gap-1.5 pt-1">
              <a
                href={currentFolder?.webViewLink || 'https://drive.google.com/drive/my-drive'}
                target="_blank"
                rel="noreferrer"
                className="flex-1 h-7 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-between gap-1"
              >
                <span className="truncate">Open Google Drive</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
              <button
                type="button"
                onClick={() => refetchStorage()}
                title="Refresh storage quota"
                className="h-7 w-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            </div>
          </div>
        </aside>

        {/* CENTER MAIN WORKSPACE */}
        <main
          className="flex-1 min-w-0 flex flex-col relative bg-white dark:bg-slate-900"
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={(e) => { if (e.currentTarget === e.target) setIsDragging(false); }}
          onDrop={handleDrop}
        >
          {/* Drag Overlay */}
          {isDragging && (
            <div className="absolute inset-3 z-30 rounded-2xl border-2 border-dashed border-blue-500 bg-blue-50/90 dark:bg-blue-950/80 flex flex-col items-center justify-center gap-2 pointer-events-none">
              <Upload className="h-10 w-10 text-blue-600" />
              <p className="text-sm font-bold text-blue-700 dark:text-blue-200">Drop files here to upload to Google Drive</p>
              <p className="text-xs text-blue-500">Documents, PDFs, Images, MP3, Videos &amp; more</p>
            </div>
          )}

          {/* Top Breadcrumb + Toolbar */}
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            {/* Breadcrumbs */}
            <nav className="flex items-center gap-1 text-xs font-semibold min-w-0 overflow-x-auto">
              {breadcrumbs.map((bc, idx) => (
                <div key={bc.id} className="inline-flex items-center gap-1 shrink-0">
                  {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                  <button
                    type="button"
                    onClick={() => { setActiveFolderId(bc.id); setSelectedItem(null); setSearch(''); }}
                    className={`px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer ${
                      idx === breadcrumbs.length - 1
                        ? 'text-slate-900 dark:text-white font-bold'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {bc.name}
                  </button>
                </div>
              ))}
            </nav>

            {/* Primary Actions */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => promptCreateFolder(effectiveFolderId)}
                className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5 text-emerald-600" /> New Folder
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadMutation.isPending}
                className="h-8 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
              >
                {uploadMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                Upload Files
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  // Snapshot FileList into a plain array BEFORE resetting e.target.value (which empties live FileList!)
                  const selectedFiles = Array.from(e.target.files || []);
                  e.target.value = '';
                  if (selectedFiles.length > 0) {
                    uploadMutation.mutate({ files: selectedFiles, folderId: effectiveFolderId });
                  }
                }}
              />
            </div>
          </div>

          {/* Search / Filter / View Strip */}
          <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-[160px] max-w-xs">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search Drive files & folders..."
                  className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none focus:border-blue-500"
                />
                {search && (
                  <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer">
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <SearchableSelect
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
              >
                <option value="all">All Types</option>
                <option value="folder">Folders</option>
                <option value="documents">Documents (PDF/Doc/Sheet)</option>
                <option value="image">Images</option>
                <option value="audio">Audio (MP3)</option>
                <option value="video">Video</option>
                <option value="archive">Archives (ZIP)</option>
              </SearchableSelect>

              <SearchableSelect
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
              >
                <option value="modified_desc">Sort: Modified Newest</option>
                <option value="modified_asc">Sort: Modified Oldest</option>
                <option value="name_asc">Name A–Z</option>
                <option value="name_desc">Name Z–A</option>
                <option value="size_desc">Largest First</option>
              </SearchableSelect>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                title="List View"
                className={`h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer ${viewMode === 'list' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title="Grid View"
                className={`h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer ${viewMode === 'grid' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleManualRefresh}
                title="Refresh Google Drive"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${(itemsFetching || isManualRefreshing) ? 'animate-spin text-blue-600' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setShowDetails((p) => !p)}
                title="Toggle Details Panel"
                className={`h-8 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${showDetails ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
              >
                <Info className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Details</span>
              </button>
            </div>
          </div>

          {/* Upload Progress Banner */}
          {uploadPct !== null && (
            <div className="px-4 py-2 bg-blue-50 dark:bg-blue-950/60 border-b border-blue-200 dark:border-blue-900 flex items-center gap-3 text-xs text-blue-700 dark:text-blue-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span className="font-semibold">Uploading to Google Drive... {uploadPct}%</span>
              <div className="flex-1 h-1.5 rounded-full bg-blue-200 dark:bg-blue-900 overflow-hidden max-w-xs">
                <div className="h-full bg-blue-600 transition-all" style={{ width: `${uploadPct}%` }} />
              </div>
            </div>
          )}

          {/* File / Folder Content */}
          <div className="flex-1 overflow-y-auto p-4">
            {itemsLoading ? (
              <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading Google Drive items...
              </div>
            ) : items.length === 0 ? (
              <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center gap-3">
                <div className="h-16 w-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                  <FolderOpen className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No items available.</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Create a folder or drag &amp; drop PDFs, images, MP3 audio, videos, or any file to push straight to Google Drive.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => promptCreateFolder(effectiveFolderId)}
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FolderPlus className="h-3.5 w-3.5 text-emerald-600" /> Add Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-3.5 rounded-lg bg-blue-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" /> Upload Files
                  </button>
                </div>
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
                {items.map((item) => {
                  const meta = getCategoryMeta(item.category, item.isFolder);
                  const ItemIcon = meta.Icon;
                  const active = selectedItem?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedItem(item)}
                      onDoubleClick={() => {
                        if (item.isFolder) { setActiveFolderId(item.id); setSelectedItem(null); }
                        else setPreviewItem(item);
                      }}
                      className={`group rounded-xl border p-3 flex flex-col gap-2 cursor-pointer transition-all ${
                        active
                          ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30 ring-2 ring-blue-500/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 hover:border-blue-300'
                      }`}
                    >
                      <div className={`h-20 rounded-lg ${meta.bg} flex items-center justify-center overflow-hidden`}>
                        {item.thumbnailLink && item.category === 'image' ? (
                          <img src={item.thumbnailLink} alt={item.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                        ) : (
                          <ItemIcon className={`h-9 w-9 ${meta.color}`} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{item.name}</p>
                        <p className="text-[10.5px] text-slate-400">
                          {item.isFolder ? 'Folder' : formatBytes(item.sizeBytes)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-bold">Name</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Type</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Size</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Modified</th>
                      <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {items.map((item) => {
                      const meta = getCategoryMeta(item.category, item.isFolder);
                      const ItemIcon = meta.Icon;
                      const active = selectedItem?.id === item.id;
                      return (
                        <tr
                          key={item.id}
                          onClick={() => setSelectedItem(item)}
                          onDoubleClick={() => {
                            if (item.isFolder) { setActiveFolderId(item.id); setSelectedItem(null); }
                            else setPreviewItem(item);
                          }}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-blue-50/70 dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className={`h-7 w-7 rounded-lg ${meta.bg} flex items-center justify-center shrink-0`}>
                                <ItemIcon className={`h-4 w-4 ${meta.color}`} />
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (item.isFolder) { setActiveFolderId(item.id); setSelectedItem(null); }
                                  else setPreviewItem(item);
                                }}
                                className="font-semibold text-slate-800 dark:text-slate-100 hover:text-blue-600 truncate text-left cursor-pointer"
                              >
                                {item.name}
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">{meta.label}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {item.isFolder ? '—' : formatBytes(item.sizeBytes)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">{formatDateTime(item.modifiedTime)}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-1">
                              {!item.isFolder && (
                                <>
                                  <button type="button" onClick={(e) => { e.stopPropagation(); setPreviewItem(item); }} className="p-1.5 rounded hover:bg-blue-100 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-600 cursor-pointer" title="Preview">
                                    <Eye className="h-3.5 w-3.5" />
                                  </button>
                                  <button type="button" onClick={(e) => { e.stopPropagation(); handleDownload(item); }} className="p-1.5 rounded hover:bg-blue-100 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-600 cursor-pointer" title="Download">
                                    <Download className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                              <button type="button" onClick={(e) => { e.stopPropagation(); promptRename(item); }} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer" title="Rename">
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button type="button" onClick={(e) => { e.stopPropagation(); confirmDelete(item); }} className="p-1.5 rounded hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-500 cursor-pointer" title="Move to Trash">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </main>

        {/* RIGHT INSPECTOR: Details Drawer matching reference screenshot */}
        {showDetails && inspectedItem && (
          <aside className="w-full lg:w-72 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-y-auto">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Details</h3>
              <button
                type="button"
                onClick={() => setShowDetails(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-5 text-xs">
              <div className="flex items-start gap-2.5">
                <span className={`h-8 w-8 rounded-lg ${inspectedMeta.bg} flex items-center justify-center shrink-0`}>
                  <InspectedIcon className={`h-5 w-5 ${inspectedMeta.color}`} />
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-sm text-slate-900 dark:text-white break-words">{inspectedItem.name}</p>
                  <p className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    <CheckCircle2 className="h-3 w-3" /> Synced with Google Drive
                  </p>
                </div>
              </div>

              {inspectedItem.description && (
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{inspectedItem.description}</p>
              )}

              {/* Created By */}
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-bold text-xs flex items-center justify-center shrink-0 overflow-hidden">
                  {inspectedItem.ownerPhoto ? (
                    <img src={inspectedItem.ownerPhoto} alt={inspectedItem.ownerName} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    (inspectedItem.ownerName || 'GD').slice(0, 2).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[10.5px] text-slate-400">Created by</p>
                  <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{inspectedItem.ownerName}</p>
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-3">
                <div>
                  <p className="text-[10.5px] text-slate-400 mb-0.5">Shared with</p>
                  <p className="font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-slate-400" />
                    {inspectedItem.shared ? 'Shared on Drive' : 'Private'}
                  </p>
                </div>

                {inspectedItem.webViewLink && (
                  <div>
                    <p className="text-[10.5px] text-slate-400 mb-0.5">Permalink</p>
                    <div className="flex items-center gap-1.5">
                      <a
                        href={inspectedItem.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 dark:text-blue-400 hover:underline truncate flex-1 font-medium"
                      >
                        {inspectedItem.webViewLink}
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyPermalink(inspectedItem.webViewLink)}
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer shrink-0"
                        title="Copy link"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <p className="text-[10.5px] text-slate-400 mb-0.5">Location</p>
                  <p className="text-slate-700 dark:text-slate-200 font-medium break-words">
                    {breadcrumbs.map((b) => b.name).join(' > ')}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-[10.5px] text-slate-400">Type</p>
                    <p className="font-semibold text-slate-800 dark:text-slate-100">{inspectedMeta.label}</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-slate-400">Time Created</p>
                    <p className="font-semibold text-slate-800 dark:text-slate-100">{formatDateTime(inspectedItem.createdTime)}</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-slate-400">Modified by</p>
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      {inspectedItem.lastModifiedBy || inspectedItem.ownerName} · {formatDateTime(inspectedItem.modifiedTime)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-slate-400">Size</p>
                    <p className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                      {inspectedItem.isFolder ? '—' : formatBytes(inspectedItem.sizeBytes)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-slate-400">Storage Used</p>
                    <p className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                      {inspectedItem.isFolder ? '—' : formatBytes(inspectedItem.sizeBytes)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
                {!inspectedItem.isFolder && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPreviewItem(inspectedItem)}
                      className="flex-1 h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload(inspectedItem)}
                      className="flex-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" /> Download
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => promptRename(inspectedItem)}
                  className="flex-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" /> Rename
                </button>
                {inspectedItem.id !== rootFolderId && (
                  <button
                    type="button"
                    onClick={() => confirmDelete(inspectedItem)}
                    className="h-8 px-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>

      {previewItem && (
        <DrivePreviewModal
          item={previewItem}
          onClose={() => setPreviewItem(null)}
          onDownload={handleDownload}
        />
      )}
    </div>
  );
}
