import React, { useState, useEffect, useRef } from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import useAuthStore, { getRedirectPathByRole } from '@/app/store/authStore';
import { 
  ShoppingCart, FlaskConical, Factory, 
  DollarSign, Settings, Moon, Sun, Clock, 
  User, LogOut, ChevronDown, ChevronRight,
  Menu, X, Users, Archive, Search, QrCode, ScanLine, XCircle, FileText, Info, CheckCircle2,
  AlertTriangle, Layers, Camera, Upload, Image, VideoOff, HardDrive,
  BarChart2, ShoppingBag, Wallet, UserCheck, Wrench, Mail,
  Building2, Maximize2, Minimize2
} from 'lucide-react';
import NotificationBell from './NotificationBell';
import SidebarNav from './SidebarNav';
import useLanguageStore from '@/app/store/languageStore';
import { Html5Qrcode } from 'html5-qrcode';
import { api } from '@/lib/axios';
import Swal from 'sweetalert2';
import { motion, AnimatePresence } from 'framer-motion';
import { isVisibleToRole } from '@/config/notifications.config';
import sseManager from '@/utils/sseManager';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';

const playNotificationChime = () => {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(880, now); // A5
    osc.frequency.exponentialRampToValueAtTime(1318.51, now + 0.12); // E6

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.15, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.55);
  } catch (e) {
    // AudioContext autoplay may be blocked before initial gesture
  }
};

const getToastConfigForNotification = (notif) => {
  const { type, metadata = {}, message, referenceId } = notif;

  if (type === 'QUOTATION_RECEIVED') {
    const isAsset = metadata?.is_asset || notif.referenceType === 'ASSET_PQ';
    const supplierName = metadata?.supplier_name || 'Vendor';
    const refDoc = metadata?.pq_number || metadata?.quotation_ref || referenceId || '';
    const grandTotal = metadata?.grand_total ? `₹${Number(metadata.grand_total).toLocaleString('en-IN')}` : '';

    return {
      title: '📄 New Quotation Received',
      message: `Quotation received from <strong>${supplierName}</strong>${refDoc ? ` for <strong>${refDoc}</strong>` : ''}.${grandTotal ? `<br/><span class="inline-block mt-1 font-extrabold text-emerald-600 dark:text-emerald-400">Total: ${grandTotal}</span>` : ''}`,
      icon: 'success',
      borderColorClass: 'border-emerald-200 dark:border-emerald-800/50 shadow-emerald-500/10',
      progressBarColorClass: 'bg-emerald-500',
      buttonColorClass: 'bg-emerald-600 text-white hover:bg-emerald-700',
      redirectPath: isAsset ? '/asset-management/quotations' : '/purchase-quotations'
    };
  }

  if (type === 'QUOTATION_RESUBMISSION_REQUESTED') {
    const isAsset = metadata?.is_asset || notif.referenceType === 'ASSET_PQ';
    return {
      title: '⚠️ Quotation Resubmission Requested',
      message: message || `Supplier requested pricing update / resubmission.`,
      icon: 'warning',
      borderColorClass: 'border-amber-200 dark:border-amber-800/50 shadow-amber-500/10',
      progressBarColorClass: 'bg-amber-500',
      buttonColorClass: 'bg-amber-600 text-white hover:bg-amber-700',
      redirectPath: isAsset ? '/asset-management/quotations' : '/purchase-quotations'
    };
  }

  if (type === 'EMAIL_SENT') {
    const recipient = metadata?.recipient || 'Recipient';
    const docType = metadata?.documentType || 'Document';
    const docNo = metadata?.documentNo || '';
    let redirect = '/asset-management/requests';
    if (docType === 'PO') redirect = docNo ? `/purchase-orders/${docNo}` : '/purchase-orders';
    if (docType === 'PR') redirect = '/asset-management/requests';
    if (docType === 'QUOTATION' || docType === 'RFQ' || docType === 'PQ') redirect = '/asset-management/quotations';

    return {
      title: '✉️ Email Dispatched Live',
      message: `Automated email for <strong>${docType} #${docNo}</strong> was successfully delivered to <strong>${recipient}</strong>.`,
      icon: 'mail',
      borderColorClass: 'border-sky-200 dark:border-sky-800/50 shadow-sky-500/10',
      progressBarColorClass: 'bg-sky-500',
      buttonColorClass: 'bg-sky-600 text-white hover:bg-sky-700',
      redirectPath: redirect
    };
  }

  if (type === 'EMAIL_FAILED') {
    return {
      title: '⚠️ Email Delivery Alert',
      message: `Failed to deliver email: <strong>${metadata?.errorMessage || message || 'Unknown issue'}</strong>`,
      icon: 'error',
      borderColorClass: 'border-rose-200 dark:border-rose-800/50 shadow-rose-500/10',
      progressBarColorClass: 'bg-rose-500',
      buttonColorClass: 'bg-rose-600 text-white hover:bg-rose-700',
      redirectPath: '/notifications'
    };
  }

  if (type.startsWith('ASSET_PR')) {
    return {
      title: '📋 Asset Purchase Request',
      message: message,
      icon: 'info',
      borderColorClass: 'border-violet-200 dark:border-violet-800/50 shadow-violet-500/10',
      progressBarColorClass: 'bg-violet-500',
      buttonColorClass: 'bg-violet-600 text-white hover:bg-violet-700',
      redirectPath: '/asset-management/requests'
    };
  }

  if (type.startsWith('ASSET_PQ')) {
    return {
      title: '📄 Asset Quotation Request',
      message: message,
      icon: 'info',
      borderColorClass: 'border-sky-200 dark:border-sky-800/50 shadow-sky-500/10',
      progressBarColorClass: 'bg-sky-500',
      buttonColorClass: 'bg-sky-600 text-white hover:bg-sky-700',
      redirectPath: '/asset-management/quotations'
    };
  }

  if (type.startsWith('PO_')) {
    return {
      title: '🛒 Purchase Order Alert',
      message: message,
      icon: 'info',
      borderColorClass: 'border-indigo-200 dark:border-indigo-800/50 shadow-indigo-500/10',
      progressBarColorClass: 'bg-indigo-500',
      buttonColorClass: 'bg-indigo-600 text-white hover:bg-indigo-700',
      redirectPath: metadata?.po_id ? `/purchase-orders/${metadata.po_id}` : '/purchase-orders'
    };
  }

  if (type.startsWith('GRN_')) {
    return {
      title: '📦 Material Arrival / GRN',
      message: message,
      icon: 'info',
      borderColorClass: 'border-cyan-200 dark:border-cyan-800/50 shadow-cyan-500/10',
      progressBarColorClass: 'bg-cyan-500',
      buttonColorClass: 'bg-cyan-600 text-white hover:bg-cyan-700',
      redirectPath: metadata?.grn_id ? `/grn/view/${metadata.grn_id}` : '/grn/list'
    };
  }

  if (type.includes('QC_PASSED')) {
    return {
      title: '✨ Production QC Passed',
      message: message,
      icon: 'success',
      borderColorClass: 'border-emerald-200 dark:border-emerald-800/50 shadow-emerald-500/10',
      progressBarColorClass: 'bg-emerald-500',
      buttonColorClass: 'bg-emerald-600 text-white hover:bg-emerald-700',
      redirectPath: '/production/qc-queue'
    };
  }

  if (type.includes('QC_FAILED')) {
    return {
      title: '❌ Production QC Failed',
      message: message,
      icon: 'error',
      borderColorClass: 'border-rose-200 dark:border-rose-800/50 shadow-rose-500/10',
      progressBarColorClass: 'bg-rose-500',
      buttonColorClass: 'bg-rose-600 text-white hover:bg-rose-700',
      redirectPath: '/production/qc-queue'
    };
  }

  return {
    title: type.replace(/_/g, ' '),
    message: message,
    icon: 'info',
    borderColorClass: 'border-indigo-200 dark:border-indigo-800/50 shadow-indigo-500/10',
    progressBarColorClass: 'bg-indigo-500',
    buttonColorClass: 'bg-indigo-600 text-white hover:bg-indigo-700',
    redirectPath: '/notifications'
  };
};

const ToastItem = ({ toast, onClose }) => {
  const [progress, setProgress] = useState(100);
  const navigate = useNavigate();
  const onCloseRef = useRef(onClose);

  // Keep the ref updated with the latest onClose callback
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, 100 - (elapsed / toast.duration) * 100);
      setProgress(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
        onCloseRef.current();
      }
    }, 30);

    return () => clearInterval(interval);
  }, [toast.id, toast.duration]);

  const renderIcon = () => {
    if (toast.icon === 'warning') return <AlertTriangle className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-amber-500 shrink-0 animate-bounce" />;
    if (toast.icon === 'error') return <XCircle className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-rose-500 shrink-0" />;
    if (toast.icon === 'success') return <CheckCircle2 className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-emerald-500 shrink-0" />;
    if (toast.icon === 'mail') return <Mail className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-sky-500 shrink-0 animate-pulse" />;
    if (toast.icon === 'quote') return <FileText className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-emerald-500 shrink-0" />;
    return <Info className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-indigo-500 shrink-0 animate-pulse" />;
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 20, scale: 0.95, filter: 'blur(4px)' }}
      animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, scale: 0.9, y: -20, filter: 'blur(4px)', transition: { duration: 0.25 } }}
      transition={{ type: 'spring', stiffness: 350, damping: 28 }}
      whileHover={{ scale: 1.015, y: -2 }}
      className={`pointer-events-auto w-full max-w-[280px] sm:max-w-sm overflow-hidden rounded-xl sm:rounded-2xl border ${toast.borderColorClass} bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl shadow-[0_10px_30px_rgba(0,0,0,0.08)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.3)] p-3 sm:p-4 flex flex-col relative transition-all group`}
    >
      <div className="flex gap-2.5 sm:gap-3">
        {renderIcon()}
        <div className="flex-1 min-w-0">
          <h4 className="font-extrabold text-xs sm:text-sm text-slate-800 dark:text-slate-100 tracking-tight">{toast.title}</h4>
          <div 
            className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 leading-relaxed" 
            dangerouslySetInnerHTML={{ __html: toast.message }} 
          />
          {toast.redirectPath && (
            <button 
              onClick={() => {
                navigate(toast.redirectPath);
                onClose();
              }}
              className={`mt-2 sm:mt-2.5 px-2.5 py-1 sm:px-3 sm:py-1.5 font-extrabold text-[9px] sm:text-[10px] rounded-xl transition-all w-fit pointer-events-auto flex items-center gap-1 active:scale-95 border border-transparent hover:shadow-sm ${toast.buttonColorClass}`}
            >
              <span>View Details</span>
              <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </button>
          )}
        </div>
        <button 
          onClick={onClose} 
          className="text-slate-400 hover:text-slate-655 dark:hover:text-slate-200 self-start p-0.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
        >
          <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
        </button>
      </div>
      
      {/* Progress Bar Container */}
      <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-slate-100/50 dark:bg-slate-800/20">
        <div 
          className={`h-full ${toast.progressBarColorClass} opacity-85 transition-all duration-75`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </motion.div>
  );
};

const GlobalSearch = ({ onClose }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    if (query.trim().length < 2) { setResults(null); return; }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.get(`/search?q=${encodeURIComponent(query)}`);
        setResults(res.data.results);
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    }, 400);
    return () => clearTimeout(timer);
  }, [query]);

  const handleSelect = (link) => {
    navigate(link);
    onClose();
  };

  // Search local navigation items matching user role & fuzzy query
  const matchedNavItems = [];
  if (query.trim().length >= 2) {
    MENU_GROUPS.forEach(group => {
      if (group.roles.includes(user?.role)) {
        group.items.forEach(item => {
          if (item.roles.includes(user?.role)) {
            if (fuzzyMatch([item.name, group.title, item.path], query)) {
              matchedNavItems.push({
                id: `nav-${item.path}`,
                label: item.name,
                subtitle: `Page in ${group.title}`,
                link: item.path
              });
            }
          }
        });
      }
    });
  }

  const categories = results 
    ? Object.entries({
        navigationPages: matchedNavItems,
        ...results
      }).filter(([_, items]) => items && items.length > 0)
    : (matchedNavItems.length > 0 ? [['navigationPages', matchedNavItems]] : []);

  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex justify-center items-start pt-20 px-4" onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]" onClick={e => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex items-center gap-3">
          <Search className="w-5 h-5 text-slate-400" />
          <input 
            type="text" autoFocus value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search POs, GRNs, Suppliers, Customers, Inventory..."
            className="flex-1 bg-transparent border-none outline-none text-slate-800 dark:text-slate-100 placeholder-slate-400 text-lg"
          />
          {loading && <div className="w-5 h-5 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />}
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-slate-200 dark:scrollbar-thumb-slate-700">
          {query.trim().length < 2 ? (
            <div className="p-8 text-center text-slate-400">Type at least 2 characters to search across the ERP</div>
          ) : categories.length === 0 && !loading && results ? (
            <div className="p-8 text-center text-slate-400">No results found for "{query}"</div>
          ) : (
            categories.map(([key, items]) => (
              <div key={key} className="mb-4">
                <div className="px-3 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  {key.replace(/([A-Z])/g, ' $1').trim()}
                </div>
                {items.map(item => (
                  <button key={item.id} onClick={() => handleSelect(item.link)} className="w-full text-left px-3 py-2 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 rounded-xl flex items-center gap-3 group transition-colors">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-700 flex items-center justify-center text-slate-505 group-hover:bg-indigo-100 dark:group-hover:bg-indigo-900 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-medium text-slate-800 dark:text-slate-200">{item.label}</p>
                      <p className="text-xs text-slate-505 dark:text-slate-400">{item.subtitle}</p>
                    </div>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

const QRScannerModal = ({ onClose, onScan }) => {
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const qrCodeInstance = useRef(null);

  useEffect(() => {
    const instance = new Html5Qrcode("reader");
    qrCodeInstance.current = instance;

    Html5Qrcode.getCameras()
      .then((devices) => {
        if (devices && devices.length > 0) {
          setCameras(devices);
          const backCam = devices.find(d => d.label.toLowerCase().includes('back') || d.label.toLowerCase().includes('rear'));
          const defaultCamId = backCam ? backCam.id : devices[0].id;
          setSelectedCameraId(defaultCamId);
        } else {
          setErrorMsg("No cameras found on this device.");
        }
      })
      .catch((err) => {
        console.error("Error getting cameras", err);
        setErrorMsg("Failed to list cameras. Please grant camera permission.");
      });

    return () => {
      if (instance && instance.isScanning) {
        instance.stop()
          .then(() => {
            try { instance.clear(); } catch (e) {}
          })
          .catch((err) => console.error("Error stopping instance on unmount", err));
      } else if (instance) {
        try {
          instance.clear();
        } catch (e) {
          console.error("Error clearing on unmount", e);
        }
      }
    };
  }, []);

  const startCamera = async (cameraId) => {
    if (!qrCodeInstance.current) return;
    try {
      setErrorMsg('');
      if (qrCodeInstance.current.isScanning) {
        await qrCodeInstance.current.stop();
      }

      await qrCodeInstance.current.start(
        cameraId,
        {
          fps: 10,
          qrbox: (width, height) => {
            const min = Math.min(width, height);
            const size = Math.floor(min * 0.65);
            return { width: size, height: size };
          }
        },
        (decodedText) => {
          handleSuccess(decodedText);
        },
        (errorMessage) => {}
      );
      setIsScanning(true);
    } catch (err) {
      console.error("Failed to start camera", err);
      setErrorMsg("Failed to access camera: " + (err.message || "Unknown error"));
      setIsScanning(false);
    }
  };

  const stopCamera = async () => {
    if (qrCodeInstance.current && qrCodeInstance.current.isScanning) {
      try {
        await qrCodeInstance.current.stop();
        setIsScanning(false);
      } catch (err) {
        console.error("Failed to stop camera", err);
      }
    }
  };

  useEffect(() => {
    if (selectedCameraId) {
      startCamera(selectedCameraId);
    }
  }, [selectedCameraId]);

  const handleSuccess = async (text) => {
    await stopCamera();
    onScan(text);
  };

  const handleFileUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setErrorMsg('');
    try {
      await stopCamera();
      const decodedText = await qrCodeInstance.current.scanFile(file, false);
      handleSuccess(decodedText);
    } catch (err) {
      console.error("Failed to scan file", err);
      setErrorMsg("No valid QR code found in this image. Please make sure the code is clear and well-lit.");
    }
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setErrorMsg('');
      try {
        await stopCamera();
        const decodedText = await qrCodeInstance.current.scanFile(file, false);
        handleSuccess(decodedText);
      } catch (err) {
        console.error("Failed to scan dropped file", err);
        setErrorMsg("No valid QR code found in the dropped image.");
      }
      return;
    }

    const text = e.dataTransfer.getData('text/plain');
    if (text) {
      handleSuccess(text);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/80 backdrop-blur-md flex justify-center items-center px-4" onClick={onClose}>
      <style>{`
        @keyframes scan-line {
          0% { top: 10%; }
          50% { top: 90%; }
          100% { top: 10%; }
        }
        .scanner-laser {
          position: absolute;
          left: 10%;
          right: 10%;
          height: 3px;
          background: linear-gradient(90deg, transparent, #6366f1, transparent);
          animation: scan-line 3s infinite linear;
          box-shadow: 0 0 10px #6366f1, 0 0 20px rgba(99, 102, 241, 0.5);
          z-index: 20;
        }
      `}</style>
      <div 
        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
        onDrop={handleDrop}
        className="bg-slate-900/95 dark:bg-slate-950/95 border border-slate-800 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden p-6 text-slate-100 flex flex-col" 
        onClick={e => e.stopPropagation()}
      >
        <div className="flex justify-between items-center mb-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 shadow-sm">
              <QrCode className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">Scan QR Code</h3>
              <p className="text-xs text-slate-400 mt-0.5">Real-time scan, drag & drop, or file upload</p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            className="p-1.5 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors border border-transparent hover:border-slate-800"
          >
            <XCircle className="w-6 h-6" />
          </button>
        </div>

        <div className="relative w-full aspect-video bg-slate-950 rounded-2xl overflow-hidden border border-slate-850 flex flex-col items-center justify-center text-center group ring-4 ring-indigo-500/5 mb-5 shadow-inner">
          {isScanning && <div className="scanner-laser"></div>}
          
          <div id="reader" className={`w-full h-full absolute inset-0 ${isScanning ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}></div>
          
          {!isScanning && (
            <div className="z-10 flex flex-col items-center space-y-3 p-4">
              <div className="w-12 h-12 rounded-2xl bg-slate-900 flex items-center justify-center text-slate-500 group-hover:text-indigo-400 group-hover:bg-indigo-950/30 border border-slate-800 group-hover:border-indigo-500/20 transition-all">
                <VideoOff className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-200">Camera is off</p>
                <p className="text-xs text-slate-500 mt-1">Activate the scanner or upload an image below</p>
              </div>
              {selectedCameraId && (
                <button 
                  onClick={() => startCamera(selectedCameraId)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-650 hover:bg-indigo-600 text-white text-xs font-semibold rounded-xl transition-all shadow-md hover:shadow-indigo-500/10"
                >
                  <Camera className="w-3.5 h-3.5" /> Start Scanning
                </button>
              )}
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="mb-5 bg-rose-500/10 border border-rose-500/20 rounded-xl p-3 flex gap-2.5 items-start text-xs text-rose-400">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMsg}</span>
          </div>
        )}

        <div className="space-y-4">
          {cameras.length > 0 && (
            <div className="w-full">
              <label className="block text-[11px] font-semibold text-slate-400 mb-1.5 text-left uppercase tracking-wider">Select Device</label>
              <div className="relative">
                <SearchableSelect
                  value={selectedCameraId}
                  onChange={(e) => setSelectedCameraId(e.target.value)}
                  className="w-full bg-slate-850 hover:bg-slate-800 text-slate-200 text-xs rounded-xl pl-4 pr-10 py-2.5 border border-slate-800/80 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 appearance-none cursor-pointer transition-colors"
                >
                  {cameras.map((cam) => (
                    <option key={cam.id} value={cam.id} className="bg-slate-900 text-slate-200">
                      {cam.label || `Camera ${cameras.indexOf(cam) + 1}`}
                    </option>
                  ))}
                </SearchableSelect>
                
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3.5 pt-1">
            {isScanning ? (
              <button
                onClick={stopCamera}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-750 text-slate-200 font-semibold py-2.5 px-4 rounded-xl shadow transition-colors text-xs"
              >
                <VideoOff className="w-4 h-4 text-slate-400" />
                Pause Camera
              </button>
            ) : (
              <button
                disabled={!selectedCameraId}
                onClick={() => selectedCameraId && startCamera(selectedCameraId)}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-750 disabled:opacity-50 disabled:hover:bg-slate-800 text-slate-200 font-semibold py-2.5 px-4 rounded-xl shadow transition-colors text-xs"
              >
                <Camera className="w-4 h-4 text-indigo-400" />
                Start Camera
              </button>
            )}

            <label className="w-full inline-flex items-center justify-center gap-1.5 bg-indigo-650 hover:bg-indigo-600 text-white font-semibold py-2.5 px-4 rounded-xl cursor-pointer shadow transition-all text-xs">
              <Upload className="w-4 h-4" />
              Upload Image
              <input
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
          <p className="text-center text-[10px] text-slate-500">
            Tip: Drag and drop a QR code image from your desktop or the page to scan it instantly!
          </p>
        </div>
      </div>
    </div>
  );
};

// --- Menu Configuration based on Permissions Matrix ---
const MENU_GROUPS = [
  {
    id: 'dashboards',
    title: 'Dashboards',
    icon: BarChart2,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'],
    items: [
      { name: '📊 Overall Dashboard',     path: '/dashboard',             roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🏢 Executive / CEO',        path: '/dashboard/executive',   roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🔬 Lab / Quality Control',  path: '/dashboard/lab',         roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🧾 Sales',                  path: '/dashboard/sales',       roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
      { name: '🏭 Production',             path: '/dashboard/production',  roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '📦 Inventory / Stock',      path: '/dashboard/inventory',   roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '💰 Finance',               path: '/dashboard/finance',     roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '🧑‍💼 HR / Workforce',       path: '/dashboard/hr',          roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🛠 Maintenance / Assets',   path: '/dashboard/maintenance', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
    ]
  },
  {
    id: 'purchases',
    title: 'Purchases',
    icon: ShoppingCart,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT'],
    items: [
      {
        id: 'rmOrder',
        name: '📦 RM Order',
        isNested: true,
        roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER'],
        children: [
          { name: '🛒 Direct Order', path: '/purchase-orders', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER'] },
          { name: '📝 RM Quotation', path: '/purchase-quotations', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
        ]
      },
      { name: '🚚 Upcoming Deliveries', path: '/grn/upcoming', roles: ['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT'], badgeKey: 'upcomingDeliveries' },
      { name: '📥 GRN Records', path: '/grn/list', roles: ['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT'] },
      { name: '🔄 Purchase Return', path: '/purchase-return/list', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
    ]
  },
  {
    id: 'assetManagement',
    title: 'Asset Management',
    icon: HardDrive,
    roles: ['MAIN_MASTER', 'SUPERVISOR'],
    items: [
      { name: '📨 Purchase Requests', path: '/asset-management/requests', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '💬 Purchase Quotations', path: '/asset-management/quotations', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '📄 Purchase Orders', path: '/asset-management/orders', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '📦 Goods Receipt PO', path: '/asset-management/grpo', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🧾 A/P Invoice', path: '/asset-management/invoice', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🗃️ Asset Register', path: '/asset-management/register', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '📈 Reports & Analytics', path: '/asset-management/reports', roles: ['MAIN_MASTER', 'SUPERVISOR'] }
    ]
  },
  {
    id: 'lab',
    title: 'Lab Testing',
    icon: FlaskConical,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT'],
    items: [
      { name: '🧪 Pending RM Lab Tests', path: '/lab/pending', roles: ['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT'], badgeKey: 'pendingRmLab' },
      { name: '🔬 RM Lab Results', path: '/lab/results', roles: ['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT'] },
      { name: '🏷️ RM Lab Category', path: '/lab/rm-lab-category', roles: ['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT'] },
      { name: '📦 Lab Inventory', path: '/lab-inventory/list', roles: ['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT'] },
      { name: '📝 Log Lab Usage', path: '/lab-inventory/use', roles: ['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT'] },
      { name: '⚖️ QC Queue', path: '/production/qc-queue', roles: ['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT'], badgeKey: 'qcPending' },
    ]
  },
  {
    id: 'rmStock',
    title: 'RM Stock',
    icon: Factory,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'],
    items: [
      { name: '🩺 Inventory Health Check', path: '/inventory/health-check', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
      { name: '🏬 RM Stock', path: '/rm/stock', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🔄 RM-IN-OUT Stock', path: '/rm/stock/in-out?period=all', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '⏳ Upcoming & Expired RM', path: '/rm/stock/expiry', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '⚠️ Low Stock', path: '/rm/stock/low', roles: ['MAIN_MASTER', 'SUPERVISOR'], badgeKey: 'rmLowStock' },
      { name: '🔄 Stock Adjustment', path: '/rm/stock-adjustment/list', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🗑️ RM Waste', path: '/waste/raw-material', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
    ]
  },
  {
    id: 'salesAndOrders',
    title: 'Sales & Order Management',
    icon: ShoppingBag,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'DELIVERY_STAFF'],
    items: [
      { name: '📄 Sales Order', path: '/sales/order', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
      { name: '🧾 Sales Records', path: '/sales/list', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'DELIVERY_STAFF'] },
      { name: '↩️ Returns & Replacements', path: '/sales/return', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
      { name: '🛒 Walk-in POS', path: '/sales/billing', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] }
    ]
  },
  {
    id: 'customerPortalSection',
    title: 'Customer Portal',
    icon: Users,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'DELIVERY_STAFF'],
    items: [
      { name: '🛍️ Customer Side Orders', path: '/customer-portal-admin', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'DELIVERY_STAFF'] },
      { name: '🔗 Customer Logins & Links', path: '/customer-portal-admin/accounts', roles: ['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM'] }
    ]
  },
  {
    id: 'hrm',
    title: 'HRM',
    icon: Users,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT', 'PRODUCTION_STAFF', 'SALES_TEAM', 'DELIVERY_STAFF'],
    items: [
      { name: 'My Space', path: '/hrm/my-space', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT', 'PRODUCTION_STAFF', 'SALES_TEAM', 'DELIVERY_STAFF'] },
      { name: 'Onboarding', path: '/hrm/onboarding', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: 'Leave Tracker', path: '/hrm/leave-tracker', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT', 'PRODUCTION_STAFF', 'SALES_TEAM', 'DELIVERY_STAFF'] },
      { name: 'Attendance', path: '/hrm/attendance', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT', 'PRODUCTION_STAFF', 'SALES_TEAM', 'DELIVERY_STAFF'] },
      { name: 'Time Logs & Timesheets', path: '/hrm/time-logs', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT', 'PRODUCTION_STAFF', 'SALES_TEAM', 'DELIVERY_STAFF'] },
      { name: 'Employee Engagement', path: '/hrm/engagement', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT', 'PRODUCTION_STAFF', 'SALES_TEAM', 'DELIVERY_STAFF'] },
      { name: 'HR Operations', path: '/hrm/operations', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT', 'PRODUCTION_STAFF', 'SALES_TEAM', 'DELIVERY_STAFF'] },
      { name: 'HR Reports', path: '/hrm/reports', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
    ]
  },
  {
    id: 'crm',
    title: 'CRM',
    icon: Users,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF', 'LAB_ASSISTANT', 'DELIVERY_STAFF'],
    items: [
      { name: 'CRM Dashboard', path: '/crm', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF', 'LAB_ASSISTANT', 'DELIVERY_STAFF'] },
      {
        id: 'crmPipeline',
        name: 'Sales',
        isNested: true,
        roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'],
        children: [
          { name: 'Leads', path: '/crm/leads', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
          { name: 'Contacts', path: '/crm/contacts', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
          { name: 'Accounts', path: '/crm/accounts', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
          { name: 'Deals', path: '/crm/deals', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
          { name: 'Documents', path: '/crm/documents', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
          { name: 'Campaigns', path: '/crm/activities', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
        ]
      },
      {
        id: 'crmActivities',
        name: 'Activities',
        isNested: true,
        roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF', 'LAB_ASSISTANT', 'DELIVERY_STAFF'],
        children: [
          { name: 'Tasks', path: '/crm/tasks', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF', 'LAB_ASSISTANT', 'DELIVERY_STAFF'] },
          { name: 'Meetings', path: '/crm/meetings', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF', 'LAB_ASSISTANT', 'DELIVERY_STAFF'] },
          { name: 'Calls', path: '/crm/calls', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF', 'LAB_ASSISTANT', 'DELIVERY_STAFF'] },
        ]
      },
      {
        id: 'crmCustomers',
        name: 'Customers',
        isNested: true,
        roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF'],
        children: [
          { name: 'Customers 360°', path: '/crm/customers', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
          { name: 'Enquiries / RFQs', path: '/crm/enquiries', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF'] },
        ]
      }
    ]
  },
  {
    id: 'production',
    title: 'Production',
    icon: Factory,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF'],
    items: [
      { name: '🏭 Standard Production', path: '/production/standard', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF'] },
      {
        id: 'productionTemplateSubmenu',
        name: '📑 Production Template',
        isNested: true,
        roles: ['MAIN_MASTER', 'SUPERVISOR'],
        children: [
          { name: '🥛 Base Master', path: '/production/masters/base', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
          { name: '📑 Production Template', path: '/production/templates', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
        ]
      },
      { name: '⚡ Production Requirements', path: '/production/requirements', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF'], badgeKey: 'productionRequirements' }
    ]
  },
  {
    id: 'products',
    title: 'Product Stock',
    icon: Layers,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'],
    items: [
      { name: '📦 Product Stock', path: '/products/stock', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'], badgeKey: 'lowStock' },
      { name: '🚨 Reproduction Alerts', path: '/products/low-stock', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'], badgeKey: 'lowStock' },
      { name: '🔄 Stock Adjustment', path: '/products/stock-adjustment/list', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
    ]
  },
  {
    id: 'finance',
    title: 'Finance & Accounts',
    icon: DollarSign,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'SALES_TEAM', 'ADMIN', 'OPERATOR'],
    items: [
      { name: '📊 Finance Dashboard', path: '/finance', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'SALES_TEAM', 'ADMIN', 'OPERATOR'] },
      { name: '📁 Financial Documents', path: '/finance/documents', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'SALES_TEAM', 'ADMIN', 'OPERATOR'] },
      { name: '👥 Party Ledger & Aging', path: '/finance/ledger', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'SALES_TEAM', 'ADMIN', 'OPERATOR'] },
      { name: '🏦 Bank Statement', path: '/finance/bank-statement', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'SALES_TEAM', 'ADMIN', 'OPERATOR'] },
      { name: '🏛️ GST & Filing', path: '/finance/gst', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'ADMIN'] },
      { name: '📒 GST Rate Ledger', path: '/finance/gst-ledger', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'ADMIN'] },
      { name: '🗄️ Bank Master', path: '/finance/bank-master', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'ADMIN'] },
    ]
  },
  {
    id: 'expense',
    title: 'Expenses',
    icon: Wallet,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'SALES_TEAM', 'ADMIN', 'OPERATOR'],
    items: [
      { name: '💸 Operating Expenses', path: '/finance/expenses', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'SALES_TEAM', 'ADMIN', 'OPERATOR'] },
      { name: '💳 Expense Master', path: '/setup/expense-master', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'SALES_TEAM', 'ADMIN', 'OPERATOR'] },
    ]
  },


  {
    id: 'companyDirectory',
    title: 'Company Directory',
    icon: Building2,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'],
    items: [
      { name: '📋 Display List', path: '/company-directory', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
      { name: '📝 Req Form', path: '/company-directory/req-form', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'] },
    ]
  },
  {
    id: 'parties',
    title: 'Parties',
    icon: Users,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'],
    items: [
      { name: '👥 Customer List', path: '/parties/customers', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '🤝 Supplier List', path: '/parties/suppliers', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '👥 User Management', path: '/admin/users', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
    ]
  },
  {
    id: 'itemSetup',
    title: 'Item Setup',
    icon: Settings,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT'],
    items: [
      { name: '🏷️ RM Category', path: '/setup/rm-category', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🌾 Raw Material', path: '/setup/raw-material', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🚫 Non Inventory', path: '/setup/non-inventory', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🗂️ Product Category', path: '/setup/product-category', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '📦 Product', path: '/setup/product', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🧊 Mould Master', path: '/setup/mould-master', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT'] },
      { name: '🛢️ Bulk Storage Unit', path: '/setup/bulk-storage-unit', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT'] }
    ]
  },
  {
    id: 'reports',
    title: 'Reports & Analytics',
    icon: FileText,
    roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'],
    items: [
      { name: '🌐 Overall Report', path: '/reports/overall', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '🌾 Raw Materials Reports', path: '/reports/rawmaterialsreports', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '🔬 Lab Reports', path: '/reports/lab-reports', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '⚙️ Production Reports', path: '/reports/production-reports', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '📦 Product Reports', path: '/reports/product-stock', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '💰 Sales Reports', path: '/reports/sales_reports', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '🧊 Mould & Bulk Report', path: '/reports/product-performance', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '🛒 Supplier / Vendor Reports', path: '/reports/purchase-vendor', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '⚠️ Wastage & Loss', path: '/reports/wastage-loss', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '⏳ Stock Aging', path: '/reports/stock-aging', roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'] },
      { name: '👷 Operator Productivity', path: '/reports/operator-productivity', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '📈 Profitability & Margin', path: '/reports/profitability', roles: ['MAIN_MASTER', 'PURCHASE_ACCOUNTANT'] },
    ]
  },
  {
    id: 'system',
    title: 'System Config',
    icon: Settings,
    roles: ['MAIN_MASTER', 'SUPERVISOR'],
    items: [
      { name: '💸 Tax Settings', path: '/setup/tax', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '📋 Audit Log', path: '/audit-logs', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '🔔 Notification Audit', path: '/admin/notifications-audit', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
      { name: '💾 Database Backups', path: '/admin/backups', roles: ['MAIN_MASTER', 'SUPERVISOR'] },
    ]
  }
];

const SIDEBAR_LAYOUT = [
  { type: 'link', id: 'productionDashboard' },
  { type: 'link', id: 'labDashboard' },
  { type: 'link', id: 'inventoryDashboard' },
  { type: 'group', id: 'dashboards' },
  { type: 'link', id: 'calendar' },
  { type: 'group', id: 'assetManagement' },
  { type: 'group', id: 'purchases' },
  { type: 'group', id: 'lab' },
  { type: 'group', id: 'salesAndOrders' },
  { type: 'group', id: 'customerPortalSection' },
  { type: 'group', id: 'hrm' },
  { type: 'group', id: 'crm' },
  { type: 'group', id: 'production' },
  { type: 'group', id: 'rmStock' },
  { type: 'group', id: 'products' },
  { type: 'group', id: 'finance' },
  { type: 'group', id: 'expense' },
  { type: 'group', id: 'reports' },
  { type: 'group', id: 'companyDirectory' },
  { type: 'group', id: 'itemSetup' },
  { type: 'group', id: 'parties' },
  { type: 'link', id: 'notifications' },
  { type: 'group', id: 'system' }
];

const AppShell = () => {
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const navigate = useNavigate();
  const location = useLocation();

  const [expandedGroups, setExpandedGroups] = useState({});
  const [expandedNestedItems, setExpandedNestedItems] = useState({});
  const [isDarkMode, setIsDarkMode] = useState(() => {
    return localStorage.getItem('darkMode') === 'true';
  });
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showLanguageMenu, setShowLanguageMenu] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showQRScanner, setShowQRScanner] = useState(false);
  const { language, setLanguage } = useLanguageStore();

  // Fullscreen state and browser event listeners
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const isCurrentlyFullscreen = Boolean(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement
      );
      setIsFullscreen(isCurrentlyFullscreen);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement && !document.mozFullScreenElement && !document.msFullscreenElement) {
        const elem = document.documentElement;
        if (elem.requestFullscreen) {
          await elem.requestFullscreen();
        } else if (elem.webkitRequestFullscreen) {
          await elem.webkitRequestFullscreen();
        } else if (elem.msRequestFullscreen) {
          await elem.msRequestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        } else if (document.msExitFullscreen) {
          await document.msExitFullscreen();
        }
      }
    } catch (err) {
      console.warn('Fullscreen toggle failed or blocked by browser policy:', err);
    }
  };

  const [lowStockCount, setLowStockCount] = useState(0);
  const [rmLowStockCount, setRmLowStockCount] = useState(0);
  const [qcPendingCount, setQcPendingCount] = useState(0);
  const [upcomingDeliveriesCount, setUpcomingDeliveriesCount] = useState(0);
  const [pendingRmLabCount, setPendingRmLabCount] = useState(0);
  const [inProgressBatchesCount, setInProgressBatchesCount] = useState(0);
  const [productionRequirementsCount, setProductionRequirementsCount] = useState(0);
  const [customToasts, setCustomToasts] = useState([]);
  const toastedPOsRef = useRef(new Set());
  const toastedLabTestsRef = useRef(new Set());
  const toastedRMStockRef = useRef(new Set());
  const toastedProductStockRef = useRef(new Set());
  const toastedInProgressRef = useRef(new Set());
  const liveToastedSetRef = useRef(new Set());
  const lastUserIdRef = useRef(null);
  const [attendanceStatus, setAttendanceStatus] = useState(null);
  const [headerElapsedSecs, setHeaderElapsedSecs] = useState(0);

  const TOAST_COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 hours cooldown for toast alerts

  // Clear toasted caches and initialize login cooldown timers when user logs in
  useEffect(() => {
    if (user?.id !== lastUserIdRef.current) {
      const oldId = lastUserIdRef.current;
      const isLogin = user?.id && !oldId;
      lastUserIdRef.current = user?.id || null;
      
      toastedPOsRef.current.clear();
      toastedLabTestsRef.current.clear();
      toastedRMStockRef.current.clear();
      toastedProductStockRef.current.clear();
      toastedInProgressRef.current.clear();
      liveToastedSetRef.current.clear();
      setCustomToasts([]);

      if (isLogin) {
        const now = Date.now();
        if (!localStorage.getItem(`login_time_${user.id}`)) {
          localStorage.setItem(`login_time_${user.id}`, String(now));
        }
        if (!localStorage.getItem(`last_toast_time_products_${user.id}`)) {
          localStorage.setItem(`last_toast_time_products_${user.id}`, '0');
        }
        if (!localStorage.getItem(`last_toast_time_rm_${user.id}`)) {
          localStorage.setItem(`last_toast_time_rm_${user.id}`, '0');
        }
        if (!localStorage.getItem(`last_toast_time_lab_${user.id}`)) {
          localStorage.setItem(`last_toast_time_lab_${user.id}`, '0');
        }
        if (!localStorage.getItem(`last_toast_time_deliveries_${user.id}`)) {
          localStorage.setItem(`last_toast_time_deliveries_${user.id}`, '0');
        }
        if (!localStorage.getItem(`last_toast_time_production_${user.id}`)) {
          localStorage.setItem(`last_toast_time_production_${user.id}`, '0');
        }
      } else if (!user?.id && oldId) {
        // User logged out! Clear their specific toast times so the next login starts fresh.
        localStorage.removeItem(`login_time_${oldId}`);
        localStorage.removeItem(`last_toast_time_products_${oldId}`);
        localStorage.removeItem(`last_toast_time_rm_${oldId}`);
        localStorage.removeItem(`last_toast_time_lab_${oldId}`);
        localStorage.removeItem(`last_toast_time_deliveries_${oldId}`);
        localStorage.removeItem(`last_toast_time_production_${oldId}`);
      }
    }
  }, [user?.id]);

  // Track last dashboard path for redirects
  useEffect(() => {
    if (location.pathname.startsWith('/dashboard')) {
      sessionStorage.setItem('lastDashboardPath', location.pathname);
    }
  }, [location.pathname]);

  // Collapsible and Search States for Sidebar
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    return localStorage.getItem('sidebarCollapsed') === 'true';
  });

  const languages = [
    { code: 'en', name: 'English' },
    { code: 'hi', name: 'हिन्दी' },
    { code: 'es', name: 'Español' },
    { code: 'ta', name: 'தமிழ்' }
  ];

  // Save Sidebar Collapsed State
  useEffect(() => {
    localStorage.setItem('sidebarCollapsed', isSidebarCollapsed);
  }, [isSidebarCollapsed]);

  const triggerToastAlert = ({ 
    title, 
    message, 
    icon = 'info', 
    key, 
    toastedSetRef,
    borderColorClass = 'border-indigo-100 dark:border-indigo-900/40',
    progressBarColorClass = 'bg-indigo-600',
    buttonColorClass = 'bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-400',
    redirectPath = '',
    duration = 6000,
    delayMs = 0
  }) => {
    if (toastedSetRef && toastedSetRef.current && toastedSetRef.current.has(key)) return;

    const addToast = () => {
      const newToast = {
        id: key,
        title,
        message,
        icon,
        borderColorClass,
        progressBarColorClass,
        buttonColorClass,
        redirectPath,
        duration: duration || 6000,
      };
      setCustomToasts(prev => {
        if (prev.some(t => t.id === key)) return prev;
        return [...prev, newToast];
      });
    };

    if (delayMs > 0) {
      setTimeout(addToast, delayMs);
    } else {
      addToast();
    }

    if (toastedSetRef && toastedSetRef.current) {
      toastedSetRef.current.add(key);
    }
  };

  // Real-time live SSE stream listener for instant toast notifications across the entire ERP without page refresh
  useEffect(() => {
    if (!token || !user?.id) return;

    const handleIncomingNotification = (notif) => {
      if (!notif || !notif.id) return;
      if (!isVisibleToRole(notif.type, user?.role)) return;

      const notifKey = `live_notif_${notif.id}`;
      if (liveToastedSetRef.current.has(notifKey)) return;
      liveToastedSetRef.current.add(notifKey);

      const toastConfig = getToastConfigForNotification(notif);
      playNotificationChime();

      triggerToastAlert({
        title: toastConfig.title,
        message: toastConfig.message,
        icon: toastConfig.icon,
        key: notifKey,
        toastedSetRef: liveToastedSetRef,
        borderColorClass: toastConfig.borderColorClass,
        progressBarColorClass: toastConfig.progressBarColorClass,
        buttonColorClass: toastConfig.buttonColorClass,
        redirectPath: toastConfig.redirectPath,
        duration: 7000,
        delayMs: 0
      });
    };

    // Subscribe to unified multi-tab SSE manager (BroadcastChannel leader election)
    const unsubscribeSSE = sseManager.subscribe((notif) => {
      handleIncomingNotification(notif);
    });

    const handleCustomEvent = (e) => {
      if (e?.detail) {
        handleIncomingNotification(e.detail);
      }
    };

    const handleForceLogoutEvent = (e) => {
      const detail = e?.detail || {};
      if (detail?.userId && user?.id && detail.userId !== user.id) return;
      try {
        sessionStorage.setItem(
          'leonex_logout_reason',
          detail?.message || 'Your password was updated. Please sign in again with your new password.'
        );
      } catch {}
      performLogoutCleanup(user?.id);
      sseManager.disconnect();
      clearAuth();
      navigate('/login', { replace: true });
    };

    const handleStorageSync = (e) => {
      if (e.key === 'leonex-auth') {
        try {
          const parsed = e.newValue ? JSON.parse(e.newValue) : null;
          const nextToken = parsed?.state?.token;
          if (!nextToken && useAuthStore.getState().token) {
            performLogoutCleanup(user?.id);
            sseManager.disconnect();
            clearAuth();
            navigate('/login', { replace: true });
          }
        } catch {}
      }
    };

    window.addEventListener('notification-received', handleCustomEvent);
    window.addEventListener('force-logout', handleForceLogoutEvent);
    window.addEventListener('storage', handleStorageSync);

    return () => {
      unsubscribeSSE();
      window.removeEventListener('notification-received', handleCustomEvent);
      window.removeEventListener('force-logout', handleForceLogoutEvent);
      window.removeEventListener('storage', handleStorageSync);
    };
  }, [token, user?.id, user?.role, clearAuth, navigate]);

  // Fetch badge stats & validate active session every 15s and on window focus
  useEffect(() => {
    const verifySession = async () => {
      if (!token || !user || !useAuthStore.getState().token) return;
      try {
        await api.get('/auth/session-check');
      } catch (e) {
        if (e?.response?.status === 401 || e?.response?.status === 403) return;
      }
    };

    const fetchBadges = async () => {
      if (!token || !user || !useAuthStore.getState().token) return;

      await verifySession();
      if (!useAuthStore.getState().token) return;

      // 1. Low Stock Stats (Product)
      if (['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF', 'SALES_TEAM'].includes(user.role)) {
        try {
          if (!useAuthStore.getState().token) return;
          const lowRes = await api.get('/products/low-stock');
          const products = lowRes.data || [];
          setLowStockCount(products.length);

          if (products.length > 0) {
            const mostRecent = products[0];
            const extraCount = products.length - 1;
            
            let message = `Product <strong>${mostRecent.name}</strong> (${mostRecent.code}) is below its reproduction trigger level! Current: <strong>${mostRecent.currentStock}</strong> ${mostRecent.unit || ''}.`;
            if (extraCount > 0) {
              message += `<div class="mt-1.5 pt-1.5 border-t border-rose-200/30 text-[10px] text-rose-600 dark:text-rose-400 font-extrabold flex items-center gap-1"><span>★</span><span>${extraCount} more products require reproduction</span></div>`;
            }

            const lastToastTime = localStorage.getItem(`last_toast_time_products_${user.id}`);
            const now = Date.now();
            const shouldToast = !lastToastTime || (now - Number(lastToastTime)) > TOAST_COOLDOWN_MS;

            if (shouldToast && !toastedProductStockRef.current.has(mostRecent.code)) {
              triggerToastAlert({
                title: 'Product Reproduction Required',
                message,
                icon: 'warning',
                key: mostRecent.code,
                toastedSetRef: toastedProductStockRef,
                borderColorClass: 'border-rose-100 dark:border-rose-900/40',
                progressBarColorClass: 'bg-rose-500',
                buttonColorClass: 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-455',
                redirectPath: '/products/low-stock',
                delayMs: 2000
              });

              localStorage.setItem(`last_toast_time_products_${user.id}`, String(now));
              // Mark all currently fetched as toasted to prevent multiple popups
              products.forEach(p => toastedProductStockRef.current.add(p.code));
            }
          }
        } catch (e) {
          if (e?.response?.status === 401 || e?.response?.status === 403) return;
          console.error('Failed to fetch low stock count badge', e);
        }
      }

      // 1b. RM Low Stock Stats
      if (['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER'].includes(user.role)) {
        try {
          if (!useAuthStore.getState().token) return;
          const rmStockRes = await api.get('/rm-stock');
          const rawMaterials = rmStockRes.data || [];
          const rmLowStockItems = rawMaterials.filter(item => Number(item.availableQuantity || 0) <= Number(item.alertLevel || 0));
          setRmLowStockCount(rmLowStockItems.length);

          if (rmLowStockItems.length > 0) {
            const mostRecent = rmLowStockItems[0];
            const extraCount = rmLowStockItems.length - 1;
            
            let message = `Raw Material <strong>${mostRecent.name}</strong> (${mostRecent.code}) is below its alert level! Current: <strong>${mostRecent.availableQuantity}</strong> ${mostRecent.unit || ''}.`;
            if (extraCount > 0) {
              message += `<div class="mt-1.5 pt-1.5 border-t border-rose-200/30 text-[10px] text-rose-600 dark:text-rose-400 font-extrabold flex items-center gap-1"><span>★</span><span>${extraCount} more raw materials low</span></div>`;
            }

            const lastToastTime = localStorage.getItem(`last_toast_time_rm_${user.id}`);
            const now = Date.now();
            const shouldToast = !lastToastTime || (now - Number(lastToastTime)) > TOAST_COOLDOWN_MS;

            if (shouldToast && !toastedRMStockRef.current.has(mostRecent.code)) {
              triggerToastAlert({
                title: 'Low RM Stock Alert',
                message,
                icon: 'warning',
                key: mostRecent.code,
                toastedSetRef: toastedRMStockRef,
                borderColorClass: 'border-rose-100 dark:border-rose-900/40',
                progressBarColorClass: 'bg-rose-500',
                buttonColorClass: 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-400',
                redirectPath: '/rm/stock/low',
                delayMs: 1500
              });

              localStorage.setItem(`last_toast_time_rm_${user.id}`, String(now));
              // Mark all currently fetched as toasted to prevent multiple popups
              rmLowStockItems.forEach(rm => toastedRMStockRef.current.add(rm.code));
            }
          }
        } catch (e) {
          if (e?.response?.status === 401 || e?.response?.status === 403) return;
          console.error('Failed to fetch RM low stock count badge', e);
        }
      }
      
      // 2. QC Queue Stats
      if (['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT', 'PRODUCTION_STAFF'].includes(user.role)) {
        try {
          if (!useAuthStore.getState().token) return;
          const qcRes = await api.get('/production/qc-queue');
          setQcPendingCount(qcRes.data?.length || 0);
        } catch (e) {
          if (e?.response?.status === 401 || e?.response?.status === 403) return;
          console.error('Failed to fetch QC queue badge', e);
        }
      }

      // 3. Pending Lab Tests Count (badges only, no toast spam on login)
      if (['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT', 'MATERIALS_RECEIVER'].includes(user.role)) {
        try {
          if (!useAuthStore.getState().token) return;
          const labRes = await api.get('/grn/lab-tests');
          const pendingTests = labRes.data || [];
          setPendingRmLabCount(pendingTests.length);
        } catch (e) {
          if (e?.response?.status === 401 || e?.response?.status === 403) return;
          console.error('Failed to fetch pending lab tests badge', e);
        }
      }

      // 4. Upcoming Deliveries Count (badges only, no toast spam on login)
      if (['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT'].includes(user.role)) {
        try {
          if (!useAuthStore.getState().token) return;
          const upRes = await api.get('/grn/upcoming');
          const awaitingPOs = upRes.data.filter(d => !d.hasGrn);
          setUpcomingDeliveriesCount(awaitingPOs.length);
        } catch (e) {
          if (e?.response?.status === 401 || e?.response?.status === 403) return;
          console.error('Failed to fetch upcoming deliveries badge', e);
        }
      }

      // 5. In Progress Production Batches Count (badges only, no toast spam on login)
      if (['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF'].includes(user.role)) {
        try {
          if (!useAuthStore.getState().token) return;
          const batchRes = await api.get('/production', { params: { status: 'In Progress' } });
          const activeBatches = batchRes.data?.batches || [];
          setInProgressBatchesCount(activeBatches.length);
        } catch (e) {
          if (e?.response?.status === 401 || e?.response?.status === 403) return;
          console.error('Failed to fetch in progress batches count', e);
        }
      }

      // 6. Production Requirements Deficits Count
      if (['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'].includes(user.role)) {
        try {
          if (!useAuthStore.getState().token) return;
          const reqRes = await api.get('/orders/production-requirements');
          const requirements = Array.isArray(reqRes.data) ? reqRes.data : [];
          setProductionRequirementsCount(requirements.length);
        } catch (e) {
          if (e?.response?.status === 401 || e?.response?.status === 403) return;
          console.error('Failed to fetch production requirements count', e);
        }
      }
    };
    
    fetchBadges();
    const sessionInterval = setInterval(verifySession, 15000);
    const handleFocus = () => {
      if (!document.hidden) fetchBadges();
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      clearInterval(sessionInterval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [token, user]);

  // Fetch live HRM attendance status (mount, focus, route change, and custom event after check-in/out)
  useEffect(() => {
    const fetchAttendanceStatus = async () => {
      if (!token) return;
      try {
        const res = await api.get('/hrm/attendance/status');
        setAttendanceStatus(res.data);
      } catch (e) {
        if (e?.response?.status === 401 || e?.response?.status === 403) return;
        console.error('Failed to fetch attendance status', e);
      }
    };

    fetchAttendanceStatus();
    const handleFocus = () => {
      if (!document.hidden) fetchAttendanceStatus();
    };
    const handleAttendanceUpdate = () => fetchAttendanceStatus();
    window.addEventListener('focus', handleFocus);
    window.addEventListener('hrm-attendance-updated', handleAttendanceUpdate);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('hrm-attendance-updated', handleAttendanceUpdate);
    };
  }, [token, location.pathname]);

  // Live ticking elapsed timer while checked in
  useEffect(() => {
    if (!attendanceStatus?.isCheckedIn || !attendanceStatus?.activeLog?.checkIn) {
      setHeaderElapsedSecs(0);
      return undefined;
    }
    const updateElapsed = () => {
      const started = new Date(attendanceStatus.activeLog.checkIn).getTime();
      setHeaderElapsedSecs(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    };
    updateElapsed();
    const id = setInterval(updateElapsed, 1000);
    return () => clearInterval(id);
  }, [attendanceStatus?.isCheckedIn, attendanceStatus?.activeLog?.checkIn]);

  // Initialize Dark Mode based on HTML class or local storage
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('darkMode', isDarkMode);
  }, [isDarkMode]);

  // Synchronize Dark Mode when triggered by child components like PosHeader
  useEffect(() => {
    const handleThemeToggle = (e) => {
      if (e.detail?.isDark !== undefined && e.detail.isDark !== isDarkMode) {
        setIsDarkMode(e.detail.isDark);
      }
    };
    window.addEventListener('app-theme-toggle', handleThemeToggle);
    return () => window.removeEventListener('app-theme-toggle', handleThemeToggle);
  }, [isDarkMode]);

  // Sync Google Translate with Zustand store
  useEffect(() => {
    const applyLanguage = () => {
      const select = document.querySelector('.goog-te-combo');
      if (select) {
        select.value = language;
        select.dispatchEvent(new Event('change'));
      }
    };
    
    setTimeout(applyLanguage, 500);
  }, [language]);

  const performLogoutCleanup = (userId) => {
    if (!userId) return;
    localStorage.removeItem(`login_time_${userId}`);
    localStorage.removeItem(`last_toast_time_products_${userId}`);
    localStorage.removeItem(`last_toast_time_rm_${userId}`);
    localStorage.removeItem(`last_toast_time_lab_${userId}`);
    localStorage.removeItem(`last_toast_time_deliveries_${userId}`);
    localStorage.removeItem(`last_toast_time_production_${userId}`);
  };

  // Session verification
  useEffect(() => {
    if (!token || !user) {
      clearAuth();
      navigate('/login');
      return;
    }

    try {
      const base64Url = token.split('.')[1];
      if (base64Url) {
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(
          atob(base64)
            .split('')
            .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
            .join('')
        );
        const { exp } = JSON.parse(jsonPayload);
        if (exp && Date.now() >= exp * 1000) {
          performLogoutCleanup(user?.id);
          clearAuth();
          navigate('/login');
        }
      }
    } catch {
      performLogoutCleanup(user?.id);
      clearAuth();
      navigate('/login');
    }
  }, [token, user, clearAuth, navigate]);

  // Global search shortcut
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setShowSearch(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const toggleTheme = () => {
    setIsDarkMode(!isDarkMode);
  };

  const handleLogout = () => {
    performLogoutCleanup(user?.id);
    clearAuth();
    navigate('/login');
  };

  const toggleGroup = (groupId) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId]
    }));
  };

  const getCleanPath = (p) => (p || '').split('?')[0].split('#')[0];

  const allLeafItems = MENU_GROUPS.flatMap(group => 
    group.items.flatMap(item => item.isNested ? item.children : item)
  );

  // Determine active item: exact pathname match takes priority, followed by longest prefix with boundary
  const activeItem = allLeafItems.reduce((best, current) => {
    if (!current?.path) return best;
    const currentClean = getCleanPath(current.path);
    const isExact = location.pathname === currentClean;
    const isPrefix = location.pathname.startsWith(currentClean.endsWith('/') ? currentClean : currentClean + '/');

    if (!isExact && !isPrefix) return best;
    if (!best) return current;

    const bestClean = getCleanPath(best.path);
    const bestIsExact = location.pathname === bestClean;

    if (isExact && !bestIsExact) return current;
    if (!isExact && bestIsExact) return best;

    // Both exact or both prefix: pick the more specific (longer) clean path
    return currentClean.length > bestClean.length ? current : best;
  }, null);

  const isItemActive = (path) => {
    if (!path || !activeItem) return false;
    return path === activeItem.path || getCleanPath(path) === getCleanPath(activeItem.path);
  };

  // Auto-expand group if it contains the active route (accordion mode)
  useEffect(() => {
    let bestGroup = null;
    let bestMatchLength = 0;
    let hasExactMatch = false;

    MENU_GROUPS.forEach(group => {
      group.items.forEach(item => {
        const subList = item.isNested ? item.children : [item];
        subList.forEach(sub => {
          if (!sub.path) return;
          const clean = getCleanPath(sub.path);
          const isExact = location.pathname === clean;
          const isPrefix = location.pathname.startsWith(clean.endsWith('/') ? clean : clean + '/');

          if (isExact) {
            if (!hasExactMatch || clean.length > bestMatchLength) {
              hasExactMatch = true;
              bestMatchLength = clean.length;
              bestGroup = group;
            }
          } else if (isPrefix && !hasExactMatch) {
            if (clean.length > bestMatchLength) {
              bestMatchLength = clean.length;
              bestGroup = group;
            }
          }
        });
      });
    });

    if (bestGroup) {
      setExpandedGroups({ [bestGroup.id]: true });
    }
  }, [location.pathname]);

  // Sidebar Filter Logic based on search input
  const isProductionStaffOnly = String(user?.role || '').toUpperCase() === 'PRODUCTION_STAFF';
  const isLabAssistantOnly = String(user?.role || '').toUpperCase() === 'LAB_ASSISTANT';
  const isMaterialsReceiverOnly = String(user?.role || '').toUpperCase() === 'MATERIALS_RECEIVER';
  const isDeliveryStaffOnly = String(user?.role || '').toUpperCase() === 'DELIVERY_STAFF';
  const showDashboard = !sidebarSearch.trim() || fuzzyMatch(['dashboard'], sidebarSearch);
  const showProductionDashboard =
    isProductionStaffOnly &&
    (!sidebarSearch.trim() || fuzzyMatch(['production dashboard'], sidebarSearch));
  const showLabDashboard =
    isLabAssistantOnly &&
    (!sidebarSearch.trim() || fuzzyMatch(['lab quality control'], sidebarSearch));
  const showInventoryDashboard =
    isMaterialsReceiverOnly &&
    (!sidebarSearch.trim() || fuzzyMatch(['inventory stock'], sidebarSearch));
  const showCalendar = !sidebarSearch.trim() || fuzzyMatch(['operations calendar'], sidebarSearch);
  const showNotifications = !sidebarSearch.trim() || fuzzyMatch(['notifications center'], sidebarSearch);

  const filteredMenuGroups = MENU_GROUPS.map((group) => {
    if (!group.roles.includes(user?.role)) return null;

    let visibleItems = group.items
      .filter(item => item.roles.includes(user?.role))
      .map(item => item.isNested
        ? { ...item, children: (item.children || []).filter(child => !child.roles || child.roles.includes(user?.role)) }
        : item
      )
      .filter(item => !item.isNested || (item.children && item.children.length > 0));

    if (isMaterialsReceiverOnly && group.id === 'purchases') {
      const flat = visibleItems.flatMap(item => (item.isNested ? item.children : [item]));
      const byPath = new Map(flat.map(it => [it.path, it]));
      visibleItems = ['/grn/upcoming', '/purchase-orders', '/grn/list']
        .map(p => byPath.get(p))
        .filter(Boolean);
    }

    if (visibleItems.length === 0) return null;

    if (!sidebarSearch.trim()) {
      return { ...group, filteredItems: visibleItems };
    }

    const groupMatches = fuzzyMatch([group.title], sidebarSearch);
    const matchedItems = visibleItems.filter(item => {
      if (item.isNested) {
        return fuzzyMatch([item.name], sidebarSearch) ||
          item.children?.some(child => fuzzyMatch([child.name], sidebarSearch));
      }
      return fuzzyMatch([item.name], sidebarSearch);
    });

    if (groupMatches) {
      return { ...group, filteredItems: visibleItems, forceExpand: true };
    } else if (matchedItems.length > 0) {
      return { ...group, filteredItems: matchedItems, forceExpand: true };
    }

    return null;
  }).filter(Boolean);

  const getGroupBadgeCount = (groupId) => {
    if (groupId === 'purchases') return upcomingDeliveriesCount;
    if (groupId === 'lab') return qcPendingCount + pendingRmLabCount;
    if (groupId === 'products') return lowStockCount;
    if (groupId === 'rmStock') return rmLowStockCount;
    if (groupId === 'production') return inProgressBatchesCount + productionRequirementsCount;
    return 0;
  };

  const getItemBadgeCount = (badgeKey) => {
    if (badgeKey === 'lowStock') return lowStockCount;
    if (badgeKey === 'rmLowStock') return rmLowStockCount;
    if (badgeKey === 'qcPending') return qcPendingCount;
    if (badgeKey === 'upcomingDeliveries') return upcomingDeliveriesCount;
    if (badgeKey === 'pendingRmLab') return pendingRmLabCount;
    if (badgeKey === 'inProgressBatches') return inProgressBatchesCount;
    if (badgeKey === 'productionRequirements') return productionRequirementsCount;
    return 0;
  };

  const getItemBadgeColor = (badgeKey) => {
    if (badgeKey === 'lowStock') return 'bg-rose-500 text-white dark:bg-rose-500/20 dark:text-rose-400';
    if (badgeKey === 'rmLowStock') return 'bg-rose-500 text-white dark:bg-rose-500/20 dark:text-rose-400';
    if (badgeKey === 'upcomingDeliveries') return 'bg-indigo-600 text-white dark:bg-indigo-500/20 dark:text-indigo-400';
    if (badgeKey === 'pendingRmLab') return 'bg-amber-500 text-white dark:bg-amber-500/20 dark:text-amber-400';
    if (badgeKey === 'inProgressBatches') return 'bg-amber-500 text-white dark:bg-amber-500/20 dark:text-amber-400 animate-pulse';
    if (badgeKey === 'productionRequirements') return 'bg-amber-500 text-slate-950 font-black dark:bg-amber-400 dark:text-slate-950 shadow-xs';
    return 'bg-amber-500 text-white dark:bg-amber-500/20 dark:text-amber-400';
  };

  return (
    <div className={`flex h-screen overflow-hidden ${isDarkMode ? 'dark bg-slate-900' : 'bg-slate-50'}`}>
      
      <SidebarNav
        location={location}
        sidebarSearch={sidebarSearch}
        setSidebarSearch={setSidebarSearch}
        isSidebarCollapsed={isSidebarCollapsed}
        setIsSidebarCollapsed={setIsSidebarCollapsed}
        isMobileMenuOpen={isMobileMenuOpen}
        setIsMobileMenuOpen={setIsMobileMenuOpen}
        sidebarLayout={SIDEBAR_LAYOUT}
        filteredMenuGroups={filteredMenuGroups}
        expandedGroups={expandedGroups}
        setExpandedGroups={setExpandedGroups}
        toggleGroup={toggleGroup}
        expandedNestedItems={expandedNestedItems}
        setExpandedNestedItems={setExpandedNestedItems}
        visibility={{
          showProductionDashboard,
          showLabDashboard,
          showInventoryDashboard,
          showDashboard,
          showCalendar,
          showNotifications,
        }}
        dashboardPath={getRedirectPathByRole(user?.role)}
        isItemActive={isItemActive}
        getCleanPath={getCleanPath}
        getGroupBadgeCount={getGroupBadgeCount}
        getItemBadgeCount={getItemBadgeCount}
        getItemBadgeColor={getItemBadgeColor}
      />

      {/* --- Main Content Wrapper --- */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        
        {/* --- Top Header --- */}
        <header className="h-16 flex items-center justify-between px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 z-40">
          
          <div className="flex items-center">
            <button 
              className="md:hidden mr-4 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              onClick={() => setIsMobileMenuOpen(true)}
              title="Open Navigation Menu"
            >
              <Menu className="w-6 h-6" />
            </button>
            <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-100 hidden sm:block">
              {/* Dynamic Page Title could go here */}
            </h2>
          </div>

          {/* Header Right Actions */}
          <div className="flex items-center space-x-2 sm:space-x-4">
            
            {/* Fullscreen Maximize / Minimize Button (Left side of Search anything) */}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg transition-colors border border-transparent hover:border-slate-200 dark:hover:border-slate-700 flex items-center justify-center group"
              title={isFullscreen ? "Minimize / Exit Fullscreen (Esc)" : "Maximize / Full Screen Browser"}
              aria-label={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4 sm:w-5 sm:h-5 group-hover:scale-110 transition-transform text-slate-600 dark:text-slate-300" />
              ) : (
                <Maximize2 className="w-4 h-4 sm:w-5 sm:h-5 group-hover:scale-110 transition-transform text-slate-600 dark:text-slate-300" />
              )}
            </button>

            {/* Global Search Button */}
            <button 
              onClick={() => setShowSearch(true)}
              className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-slate-100 hover:bg-slate-205 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 rounded-lg text-sm transition-colors w-64 border border-transparent focus:border-indigo-400"
            >
              <Search className="w-4 h-4" />
              <span className="flex-1 text-left">Search anything...</span>
              <kbd className="text-[10px] font-sans px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900">Ctrl+K</kbd>
            </button>

            {/* Mobile Global Search Button (Icon only) */}
            <button 
              type="button"
              onClick={() => setShowSearch(true)}
              className="md:hidden p-2 text-slate-500 hover:bg-slate-105 dark:hover:bg-slate-800 rounded-full transition-colors"
              title="Search anything..."
            >
              <Search className="w-5 h-5" />
            </button>

            {/* QR Scan Button / Drop Zone */}
            <button 
              onClick={() => setShowQRScanner(true)}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
              }}
              onDrop={(e) => {
                e.preventDefault();
                const text = e.dataTransfer.getData('text/plain');
                if (text) {
                  navigate(`/qr-lifecycle/${encodeURIComponent(text)}`);
                }
              }}
              className="p-2 text-slate-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 hover:text-indigo-650 dark:hover:text-indigo-400 rounded-full transition-colors relative group border border-transparent hover:border-indigo-100 dark:hover:border-indigo-900/30"
              title="Scan QR Code (or Drag & Drop QR code here to scan!)"
            >
              <ScanLine className="w-5 h-5 group-hover:scale-110 transition-transform text-slate-500 group-hover:text-indigo-600 dark:group-hover:text-indigo-400" />
              <span className="absolute bottom-1 right-1 flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-indigo-500"></span>
              </span>
            </button>

            {/* Check In/Out Button (synced live with HRM Attendance: green when Checked In, red dot when Checked Out) */}
            <Link
              to="/hrm/attendance"
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-[13px] font-semibold border transition-all relative whitespace-nowrap ${
                attendanceStatus?.isCheckedIn
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                  : attendanceStatus?.todayLogs?.length > 0
                  ? 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/40'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400'
              }`}
              title={
                attendanceStatus?.isCheckedIn
                  ? `Checked In (${attendanceStatus?.activeLog?.shiftName || attendanceStatus?.todayShift?.name || 'General'}) — Click to view or Check Out`
                  : attendanceStatus?.todayLogs?.length > 0
                  ? 'Checked Out — Click to view Attendance or Check In again'
                  : 'Click to Check In with location, time & shift'
              }
            >
              <Clock className={`w-4 h-4 shrink-0 ${
                attendanceStatus?.isCheckedIn
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : attendanceStatus?.todayLogs?.length > 0
                  ? 'text-rose-500 dark:text-rose-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`} />
              <span className="hidden sm:inline">
                {attendanceStatus?.isCheckedIn
                  ? `Checked In · ${String(Math.floor(headerElapsedSecs / 3600)).padStart(2, '0')}:${String(Math.floor((headerElapsedSecs % 3600) / 60)).padStart(2, '0')}:${String(headerElapsedSecs % 60).padStart(2, '0')}`
                  : attendanceStatus?.todayLogs?.length > 0
                  ? 'Checked Out'
                  : 'Check In/Out'}
              </span>
              {attendanceStatus?.isCheckedIn && (
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500 border border-white dark:border-slate-900"></span>
                </span>
              )}
              {!attendanceStatus?.isCheckedIn && attendanceStatus?.todayLogs?.length > 0 && (
                <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-rose-500 border border-white dark:border-slate-900" />
              )}
            </Link>

            {/* Language Selector */}
            <div className="relative">
              <button 
                onClick={() => setShowLanguageMenu(!showLanguageMenu)}
                className="hidden lg:flex items-center text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-2"
              >
                {languages.find(l => l.code === language)?.name || 'English'}
                <ChevronDown className="w-4 h-4 ml-1" />
              </button>
              {showLanguageMenu && (
                <div className="absolute right-0 mt-2 w-36 bg-white dark:bg-slate-800 rounded-md shadow-lg border border-slate-200 dark:border-slate-700 py-1 z-50">
                  {languages.map((lang) => (
                    <button
                      key={lang.code}
                      onClick={() => {
                        setLanguage(lang.code);
                        setShowLanguageMenu(false);
                      }}
                      className={`w-full text-left px-4 py-2 text-sm transition-colors ${
                        language === lang.code 
                          ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400 font-medium' 
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/50'
                      }`}
                    >
                      {lang.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block mx-1"></div>

            {/* Theme Toggle */}
            <button 
              onClick={toggleTheme}
              className="p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"
            >
              {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            {/* Notifications */}
            <NotificationBell />

            {/* User Profile Dropdown */}
            <div className="relative">
              <button 
                onClick={() => setShowProfileMenu(!showProfileMenu)}
                className="flex items-center space-x-2 p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900 text-indigo-650 dark:text-indigo-305 flex items-center justify-center font-bold text-sm overflow-hidden border border-indigo-200 dark:border-indigo-700">
                  {user?.profilePhoto ? (
                    <img 
                      src={user.profilePhoto} 
                      alt={user?.name} 
                      className="w-full h-full object-cover" 
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                        if (e.currentTarget.nextElementSibling) {
                          e.currentTarget.nextElementSibling.style.display = 'flex';
                        }
                      }}
                    />
                  ) : null}
                  <span 
                    className="w-full h-full flex items-center justify-center" 
                    style={{ display: user?.profilePhoto ? 'none' : 'flex' }}
                  >
                    {user?.name?.substring(0, 2).toUpperCase() || 'U'}
                  </span>
                </div>
              </button>

              {showProfileMenu && (
                <div className="absolute right-0 mt-2 w-48 bg-white dark:bg-slate-800 rounded-md shadow-lg border border-slate-200 dark:border-slate-700 py-1 z-50">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-700 mb-1">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{user?.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{user?.role?.replace(/_/g, ' ')}</p>
                  </div>
                  <Link
                    to="/profile"
                    onClick={() => setShowProfileMenu(false)}
                    className="w-full text-left px-4 py-2 text-sm text-slate-700 dark:text-slate-305 hover:bg-slate-50 dark:hover:bg-slate-700/50 flex items-center transition-colors"
                  >
                    <User className="w-4 h-4 mr-2" /> Change Profile
                  </Link>
                  <Link
                    to="/change-password"
                    onClick={() => setShowProfileMenu(false)}
                    className="w-full text-left px-4 py-2 text-sm text-slate-700 dark:text-slate-305 hover:bg-slate-50 dark:hover:bg-slate-700/50 flex items-center transition-colors"
                  >
                    <Settings className="w-4 h-4 mr-2" /> Change Password
                  </Link>
                  <button
                    onClick={handleLogout}
                    className="w-full text-left px-4 py-2 mt-1 text-sm text-red-650 dark:text-red-404 hover:bg-slate-50 dark:hover:bg-slate-700/50 flex items-center transition-colors border-t border-slate-100 dark:border-slate-700"
                  >
                    <LogOut className="w-4 h-4 mr-2" /> Sign out
                  </button>
                </div>
              )}
            </div>

          </div>
        </header>

        {/* --- Main Content Area --- */}
        <main className={`flex-1 min-w-0 ${
          location.pathname.startsWith('/calendar') || location.pathname.startsWith('/sales/order') || location.pathname.startsWith('/sales/sap-order')
            ? 'p-0 m-0 overflow-y-auto flex flex-col bg-[var(--sap-bg-window,#ece9d8)]' 
            : location.pathname.startsWith('/hrm') || location.pathname.startsWith('/production/') || location.pathname.startsWith('/rm/stock') || location.pathname.startsWith('/products/stock') || location.pathname.startsWith('/reports/overall') || location.pathname.startsWith('/reports/rawmaterialsreports') || location.pathname.startsWith('/reports/product-stock') || location.pathname === '/finance/gst' || location.pathname === '/finance/gst-filing'
            ? 'p-0 m-0 overflow-y-auto flex flex-col bg-slate-50 dark:bg-slate-950'
            : location.pathname === '/dashboard' || location.pathname === '/dashboard/production' || location.pathname === '/dashboard/lab' || location.pathname === '/dashboard/inventory'
            ? 'p-0 m-0 overflow-y-auto flex flex-col bg-[#F3F5F7] dark:bg-slate-950'
            : 'overflow-auto bg-slate-50 dark:bg-slate-900/50 p-4 sm:p-6 lg:p-8'
        }`}>
          <Outlet />
        </main>
      </div>
      

      {/* Global Search Modal */}
      {showSearch && <GlobalSearch onClose={() => setShowSearch(false)} />}

      {/* QR Scanner Modal */}
      {showQRScanner && (
        <QRScannerModal 
          onClose={() => setShowQRScanner(false)} 
          onScan={(text) => {
            setShowQRScanner(false);
            navigate(`/qr-lifecycle/${encodeURIComponent(text)}`);
          }} 
        />
      )}

      {/* Custom Stacked Toast Container */}
      <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-[9999] flex flex-col items-end gap-3.5 w-[280px] sm:w-full max-w-sm pointer-events-none">
        <AnimatePresence mode="popLayout">
          {customToasts.map(toast => (
            <ToastItem 
              key={toast.id} 
              toast={toast} 
              onClose={() => setCustomToasts(prev => prev.filter(t => t.id !== toast.id))} 
            />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
};

export default AppShell;
