import { api } from '@/lib/axios';
import Swal from 'sweetalert2';

export const ROLE_OPTIONS = [
  { value: 'MAIN_MASTER', label: 'Main Master / Admin' },
  { value: 'SUPERVISOR', label: 'Supervisor' },
  { value: 'PRODUCTION_STAFF', label: 'Production Staff' },
  { value: 'PURCHASE_ACCOUNTANT', label: 'Purchase Accountant' },
  { value: 'MATERIALS_RECEIVER', label: 'Materials Receiver' },
  { value: 'LAB_ASSISTANT', label: 'Lab Assistant' },
  { value: 'SALES_TEAM', label: 'Sales Team' },
  { value: 'DELIVERY_STAFF', label: 'Delivery Staff' },
];

export const EMPLOYMENT_TYPES = [
  { value: 'FULL_TIME', label: 'Full Time' },
  { value: 'PART_TIME', label: 'Part Time' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'INTERN', label: 'Intern' },
  { value: 'PROBATION', label: 'Probation' },
  { value: 'DAILY_WAGE', label: 'Daily Wage' },
];

export const WORK_MODES = [
  { value: 'OFFICE', label: 'Office' },
  { value: 'PLANT', label: 'Main Plant' },
  { value: 'REMOTE', label: 'Remote / WFH' },
  { value: 'FIELD', label: 'Field Visit' },
];

export const ONBOARDING_STATUSES = [
  { value: 'PREBOARDING', label: 'Preboarding' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'ON_HOLD', label: 'On Hold' },
];

export const BGV_STATUSES = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'FLAGGED', label: 'Flagged' },
];

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const GENDERS = ['Male', 'Female', 'Other'];
export const MARITAL_STATUSES = ['Single', 'Married', 'Divorced', 'Widowed'];

export const getFileUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
  const apiBase = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
  const serverOrigin = apiBase.replace(/\/api\/?$/, '');
  return `${serverOrigin}${url.startsWith('/') ? url : `/${url}`}`;
};

export const formatRole = (role) =>
  String(role || 'Staff')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

export const todayIstStr = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export const monthStartIstStr = () => `${todayIstStr().slice(0, 7)}-01`;

export const addDaysStr = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const getWeekRange = (refDateStr = todayIstStr()) => {
  const d = new Date(`${refDateStr}T00:00:00Z`);
  const dow = d.getUTCDay();
  const sun = new Date(d);
  sun.setUTCDate(d.getUTCDate() - dow);
  const sat = new Date(sun);
  sat.setUTCDate(sun.getUTCDate() + 6);
  return {
    startDate: sun.toISOString().slice(0, 10),
    endDate: sat.toISOString().slice(0, 10),
  };
};

export const fmtDateDisplay = (val) => {
  if (!val) return '—';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(val)) ? new Date(`${val}T00:00:00Z`) : new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const fmtDateShort = (val) => {
  if (!val) return '—';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(val)) ? new Date(`${val}T00:00:00Z`) : new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
};

export const fmtDateInput = (val) => {
  if (!val) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(val))) return val;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

export const fmtTime12 = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
};

export const fmtTime24 = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
};

export const fmtHHMMTo12 = (hhmm = '09:00') => {
  const [hRaw, mRaw] = String(hhmm || '09:00').split(':').map((n) => Number(n) || 0);
  const ampm = hRaw >= 12 ? 'PM' : 'AM';
  const h = hRaw % 12 === 0 ? 12 : hRaw % 12;
  return `${h}:${String(mRaw).padStart(2, '0')} ${ampm}`;
};

export const fmtSecondsHMS = (totalSeconds) => {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')} : ${String(m).padStart(2, '0')} : ${String(sec).padStart(2, '0')}`;
};

export const fmtMinutesHM = (mins) => {
  if (mins === null || mins === undefined) return '00:00';
  const m = Math.max(0, Math.floor(Number(mins) || 0));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${String(h).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
};

export const getInitials = (name = '') => {
  const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(parts[0] || 'U').slice(0, 2).toUpperCase();
};

export const generateInitialsPhoto = (name = 'Staff', bg = '#4F46E5') => {
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 240, 240);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 92px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(getInitials(name), 120, 126);
  return canvas.toDataURL('image/png');
};

export const fileToDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

/**
 * Captures current GPS position and optionally resolves readable address via Nominatim.
 * Always resolves cleanly even if user denies location or is offline.
 */
export async function captureGeoLocation() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return { lat: null, lng: null, accuracy: null, location: '', error: 'Geolocation not supported by this browser.' };
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const accuracy = Math.round(pos.coords.accuracy || 0);
        let location = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 3500);
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=17&addressdetails=1`,
            { signal: ctrl.signal, headers: { Accept: 'application/json' } }
          );
          clearTimeout(timer);
          if (resp.ok) {
            const json = await resp.json();
            if (json?.display_name) {
              location = json.display_name;
            }
          }
        } catch {
          // Keep numeric coordinate label cleanly on timeout/offline
        }
        resolve({ lat, lng, accuracy, location, error: null });
      },
      (err) => {
        resolve({
          lat: null,
          lng: null,
          accuracy: null,
          location: '',
          error: err?.message || 'Location permission denied.',
        });
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  });
}

/**
 * Downloads a styled Excel (.xlsx) report generated by the backend ExcelJS engine.
 */
export async function downloadHrmExcelReport(reportKey, params = {}) {
  try {
    const res = await api.get(`/hrm/reports/${reportKey}/export`, {
      params,
      responseType: 'blob',
    });
    const disposition = res.headers?.['content-disposition'] || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || `HRM_${reportKey}_${todayIstStr()}.xlsx`;

    const blob = new Blob([res.data], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    return filename;
  } catch (err) {
    let msg = err?.response?.data?.error || err?.message || 'Excel export failed.';
    if (err?.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text();
        const parsed = JSON.parse(text);
        if (parsed?.error) msg = parsed.error;
      } catch {}
    }
    Swal.fire({ icon: 'error', title: 'Export Failed', text: msg });
    throw err;
  }
}

export const toastSuccess = (title) =>
  Swal.fire({
    toast: true,
    position: 'top-end',
    icon: 'success',
    title,
    showConfirmButton: false,
    timer: 2600,
    timerProgressBar: true,
  });

export const toastError = (title, text = '') =>
  Swal.fire({
    toast: true,
    position: 'top-end',
    icon: 'error',
    title,
    text,
    showConfirmButton: false,
    timer: 3800,
  });

export const extractErrMsg = (err, fallback = 'Operation failed.') =>
  err?.response?.data?.error || err?.response?.data?.message || err?.message || fallback;
