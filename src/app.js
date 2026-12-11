import { pamphletSpecs, renderProductPamphlet, downloadProductPamphlet } from './product-pamphlet.js';
import { downloadProductCatalog } from './product-catalog-pdf.js';
import { hasBackendConfig, supabase } from './supabase.js';
import { mountGuardian } from './guardian.js';
import { clearCashierCache } from './guardian-cache.js';
import { verifyExistingMfa, setupGuardianMfa } from './guardian-mfa.js';
import './style.css';

const root = document.querySelector('#app');
const state = { user: null, profile: null, organization: null, branches: [], branchId: '', financeBranch: 'all', page: 'dashboard', products: [], cart: [], realtimeChannel: null, refreshTimer: null, qcWizardBatch: '', qcWorkflowTab: 'qc_new' };
const qcWizardStorageKey = () => `digi-qc-wizard-batch:${state.organization?.id || ''}:${state.profile?.id || ''}`;
function setQcWizardBatch(batchId = '') {
  state.qcWizardBatch = batchId;
  if (!state.organization || !state.profile) return;
  if (batchId) localStorage.setItem(qcWizardStorageKey(), batchId);
  else localStorage.removeItem(qcWizardStorageKey());
}
const money = (value) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
const productImageUrl = (path) => path ? supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl : '';
const esc = (value = '') => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
const initials = (name = '') => name.split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'DL';
const branchName = (id) => state.branches.find((branch) => branch.id === id)?.name || 'Cabang';
const resolveManagedBranch = (organizationId, branches, current = '') => {
  const valid = (id) => branches.some((branch) => branch.id === id);
  const saved = localStorage.getItem(managedBranchStorageKey(organizationId)) || '';
  return valid(current) ? current : valid(saved) ? saved : branches.find((branch) => branch.is_central)?.id || branches[0]?.id || '';
};
const canManage = () => state.profile?.role === 'owner';
const isManualExpenseHiddenFromRole = (row) => !canManage() && row?.direction === 'expense' && row?.source_type === 'manual';
const centralBranch = () => state.branches.find((branch) => branch.is_central);
const atCentral = () => centralBranch()?.id === state.branchId;
const isCentralAdmin = () => state.profile?.role === 'central_admin';
const canSelectBranches = () => canManage() || isCentralAdmin();
const managedBranchStorageKey = (orgId) => `digi-selected-branch:${orgId}${isCentralAdmin() ? `:${state.profile.id}` : ''}`;
const canManageOpeningStock = () => canManage() || (isCentralAdmin() && atCentral());
const canIntake = () => atCentral() && (canManage() || isCentralAdmin());
const canStockQc = () => atCentral() && ['owner','central_admin'].includes(state.profile?.role);
const canAdminQc = () => atCentral() && (canManage() || isCentralAdmin());
const canEditProducts = () => canManage() || isCentralAdmin();
const readyStockLabel = () => atCentral() ? 'Siap didistribusikan' : 'Siap jual';
const rolePages = () => {
  const role = state.profile?.role;
  if (role === 'central_admin') return ['dashboard', 'orders', 'inventory', 'transfers', 'service', 'reports', 'return_reports', ...(atCentral() ? ['receiving', 'qc_workflow', 'parts_stock', 'scrap_warehouse'] : [])];
  if (role === 'investor') return ['inventory','reports'];
  if (role === 'technician') return ['service'];
  if (role === 'owner') return ['dashboard','orders','inventory','transfers','service','warranty','contacts','finance','employees','reports','return_reports','branches', ...(atCentral() ? ['receiving','qc_workflow','parts_stock','scrap_warehouse'] : [])];
  if (role === 'operator' && atCentral()) return ['dashboard','inventory','service','warranty','contacts','reports'];
  return ['dashboard','inventory','transfers', ...(role === 'operator' ? ['orders','cashier'] : []), 'service','warranty', ...(role === 'operator' ? ['contacts'] : []), 'reports', ...(atCentral() ? ['receiving'] : [])];
};
const canTechnician = () => state.profile?.role === 'technician';
const statusText = { received: 'Diterima', diagnosing: 'Diagnosa', waiting_approval: 'Menunggu persetujuan', waiting_parts: 'Menunggu sparepart', repairing: 'Sedang dikerjakan', ready: 'Siap diambil', handed_over: 'Diserahkan', cancelled: 'Dibatalkan' };
const stockStatusText = { awaiting_qc_handover: 'Menunggu cek akhir Admin Pusat', reserved_online: 'Dipesan online', withdrawn: 'Dikeluarkan lewat koreksi', pending_qc: 'Menunggu QC', repair_needed: 'Perlu repair', repairing: 'Sedang repair', waiting_parts: 'Menunggu sparepart', available: 'Tersedia', not_sellable: 'Karantina / retur', scrap: 'Scrap / kanibal', sold: 'Terjual', used_for_service: 'Terpakai servis', transferred: 'Dipindahkan' };
const pages = { orders: ['Pesanan online', '▣'], dashboard: ['Dashboard', '▦'], receiving: ['Penerimaan & barcode', '▤'], qc_workflow: ['Proses laptop', '⌁'], qc_service: ['Perbaikan unit', '⌁'], quality: ['Riwayat pemeriksaan', '⌁'], qc_handover: ['Cek unit lama', '▣'], qc_new: ['Cek unit masuk', '▤'], qc_archive: ['Arsip uji coba', '▤'], qc_parts: ['Unit perlu part', '▧'], qc_repair: ['Perbaikan unit', '⌁'], qc_scrap: ['Scrap / kanibal', '▣'], scrap_warehouse: ['Gudang Scrap Laptop', '▣'], qc_dispatch: ['Unit perlu cek akhir', '⇄'], parts_stock: ['Sparepart Pusat', '▧'], inventory: ['Produk & stok', '▧'], transfers: ['Mutasi stok', '⇄'], cashier: ['Kasir', '▣'], service: ['Servis pelanggan', '⌁'], warranty: ['Garansi', '◈'], contacts: ['Pelanggan & supplier', '♙'], finance: ['Keuangan', 'Rp'], employees: ['Data karyawan', '♙'], reports: ['Laporan', '▥'], return_reports: ['Laporan Return', '↩'], branches: ['Pengaturan Aplikasi', '⌂'] };

function toast(message, error = false) {
  const old = document.querySelector('.toast');
  old?.remove();
  const element = document.createElement('div');
  element.className = `toast${error ? ' error' : ''}`;
  element.textContent = message;
  document.body.append(element);
  setTimeout(() => element.remove(), 4200);
}

function loading(message = 'Memuat data…') {
  root.innerHTML = `<div class="loading-screen"><img class="brand-mark" src="/store-logo-transparent.png" alt="Logo DIGITAL LAPTOP JOMBANG" /><p>${esc(message)}</p></div>`;
}

function configurationScreen() {
  root.innerHTML = `<main class="login-page"><section class="login-art"><div class="login-art-inner"><img class="brand-mark" src="/store-logo-transparent.png" alt="Logo DIGITAL LAPTOP JOMBANG" /><h1>MANAJEMEN STOK &amp; OPERASIONAL TOKO<br />DIGITAL LAPTOP</h1><p class="login-contact">Jl. Raya Ceweng (timur SPBU Ceweng), Ceweng, Diwek, Jombang, Jawa Timur<br /><span>Tlp/WA: 082226666166</span></p></div></section><section class="login-box-wrap"><div class="login-box"><div class="brand"><img class="brand-mark" src="/store-logo-transparent.png" alt="Logo DIGITAL LAPTOP JOMBANG" /><span class="brand-text"><b>DIGI<span>-</span>LAPTOP</b><small>DIGITAL LAPTOP JOMBANG</small></span></div><h2>Hubungkan database toko</h2><p>Project Supabase belum terpasang di konfigurasi lokal.</p><div class="notice">Salin .env.example menjadi .env.local lalu isi URL dan publishable key project Digi-Laptop. Setelah itu jalankan kembali aplikasi.</div><p class="field-hint">Kunci publishable boleh dipakai di aplikasi web. Jangan masukkan secret key atau service_role ke sini.</p></div></section></main>`;
}

let installPrompt;
let installDismissed = false;
const installStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function isAppleMobile() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function showMobileInstall() {
  const apple = isAppleMobile();
  const androidChrome = /Android.*Chrome\//.test(navigator.userAgent);
  if ((!apple && !androidChrome) || installStandalone() || installDismissed || document.querySelector('#mobile-install')) return;
  const banner = document.createElement('aside');
  banner.id = 'mobile-install';
  banner.className = 'mobile-install';
  banner.setAttribute('aria-label', 'Instal Digi-Laptop');
  banner.innerHTML = `<img src="/icon-192.png" width="40" height="40" alt="" />
    <div><strong>Instal Digi-Laptop</strong><p>Buka langsung dari layar utama.</p>
    <button type="button" class="btn primary" data-install>Instal aplikasi</button>
    <p data-install-help hidden>${apple ? 'Ketuk Bagikan → Tambahkan ke Layar Utama → Tambah. Jika pilihan belum muncul, buka halaman ini di Safari.' : 'Buka menu Chrome ⋮ → Instal aplikasi atau Tambahkan ke layar utama.'}</p></div>
    <button type="button" class="small-btn" data-install-close aria-label="Tutup ajakan instal">×</button>`;
  const install = banner.querySelector('[data-install]');
  const help = banner.querySelector('[data-install-help]');
  install.addEventListener('click', async () => {
    if (!installPrompt) { help.hidden = false; return; }
    const prompt = installPrompt;
    installPrompt = null;
    install.disabled = true;
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === 'accepted') banner.remove();
    } catch { help.hidden = false; }
    finally { install.disabled = false; }
  });
  banner.querySelector('[data-install-close]').addEventListener('click', () => {
    installDismissed = true;
    banner.remove();
  });
  document.body.append(banner);
}

window.addEventListener('beforeinstallprompt', event => {
  if (!/Android.*Chrome\//.test(navigator.userAgent)) return;
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  installDismissed = true;
  document.querySelector('#mobile-install')?.remove();
});

function showLoginError(error) {
  const dialog = document.createElement('dialog');
  dialog.className = 'login-error-dialog';
  dialog.setAttribute('aria-labelledby', 'login-error-title');
  dialog.setAttribute('aria-describedby', 'login-error-message');
  dialog.innerHTML = '<h2 id="login-error-title">Gagal masuk</h2><p id="login-error-message"></p><form method="dialog"><button class="modal-close" type="submit" aria-label="Tutup" autofocus>×</button></form>';
  dialog.querySelector('p').textContent = error.code === 'invalid_credentials' || error.message === 'Invalid login credentials'
    ? 'Email atau password salah. Periksa kembali lalu coba lagi.'
    : 'Login belum berhasil. Periksa koneksi atau coba lagi nanti.';
  dialog.addEventListener('cancel', event => event.preventDefault());
  dialog.addEventListener('close', () => {
    dialog.remove();
    root.querySelector('#auth-form [name="password"]')?.focus();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

function authScreen(message = '') {
  root.innerHTML = `<main class="login-page"><section class="login-art"><img class="login-hero-photo" src="/login-laptops.webp" alt="Tiga laptop bisnis untuk DIGITAL LAPTOP JOMBANG" /><div class="login-art-inner"><div class="login-brand"><img class="brand-mark" src="/store-logo-transparent.png" alt="" /><span class="brand-text"><b class="login-brand-name">DIGITAL LAPTOP JOMBANG</b></span></div><h1>MANAJEMEN STOK &amp; OPERASIONAL TOKO<br />DIGITAL LAPTOP</h1><p class="login-contact">Jl. Raya Ceweng (timur SPBU Ceweng), Ceweng, Diwek, Jombang, Jawa Timur<br /><span>Tlp/WA: 082226666166</span></p></div></section><section class="login-box-wrap"><form class="login-box" id="auth-form"><div class="brand"><img class="brand-mark" src="/store-logo-transparent.png" alt="Logo DIGITAL LAPTOP JOMBANG" /><span class="brand-text"><b class="login-brand-name">DIGITAL LAPTOP JOMBANG</b></span></div>${message ? `<div class="notice error">${esc(message)}</div>` : ''}<div class="field"><label>Email</label><input name="email" type="email" autocomplete="email" required /></div><div class="field"><label>Password</label><input name="password" type="password" autocomplete="current-password" minlength="8" required /></div><button class="btn primary" type="submit">Masuk</button><div class="login-switch"><a href="/catalog">Katalog produk</a> · <a href="/lacak-servis">Lacak servis</a></div></form></section></main>`;
  document.querySelector('#auth-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email')).trim().toLowerCase();
    const password = String(form.get('password'));
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      state.user = data.user;
      state.branchId = '';
      state.page = 'dashboard';
      await afterAuth({ preferCentral: true });
    } catch (error) {
      if (button.isConnected) {
        button.closest('form').querySelector('[name=password]').value = '';
      } else authScreen();
      showLoginError(error);
    } finally { button.disabled = false; }
  });
}

function ownerSetupScreen(message = '') {
  root.innerHTML = `<main class="login-page"><section class="login-art"><div class="login-art-inner"><img class="brand-mark" src="/store-logo-transparent.png" alt="Logo DIGITAL LAPTOP JOMBANG" /><h1>Mulai kelola toko.</h1><p>Buat ruang kerja untuk DIGITAL LAPTOP JOMBANG dan tambahkan cabang yang akan lo kelola.</p></div></section><section class="login-box-wrap"><form class="login-box" id="setup-form"><div class="brand"><img class="brand-mark" src="/store-logo-transparent.png" alt="Logo DIGITAL LAPTOP JOMBANG" /><span class="brand-text"><b>DIGI<span>-</span>LAPTOP</b><small>DIGITAL LAPTOP JOMBANG</small></span></div><h2>Siapkan toko</h2><p>Akun pertama menjadi pemilik. Nama cabang bisa diedit lagi nanti.</p>${message ? `<div class="notice error">${esc(message)}</div>` : ''}<div class="field"><label>Nama toko</label><input name="store" value="DIGITAL LAPTOP JOMBANG" required /></div><div class="field"><label>Nama cabang 1</label><input name="branch1" placeholder="Contoh: Jombang" required /></div><div class="field"><label>Nama cabang 2</label><input name="branch2" placeholder="Nama cabang" /></div><div class="field"><label>Nama cabang 3</label><input name="branch3" placeholder="Nama cabang" /></div><div class="field"><label>Nama cabang 4</label><input name="branch4" placeholder="Nama cabang" /></div><button class="btn primary" type="submit">Buat ruang kerja</button></form></section></main>`;
  document.querySelector('#setup-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const branches = [1, 2, 3, 4].map((n) => String(form.get(`branch${n}`)).trim()).filter(Boolean);
    const button = event.currentTarget.querySelector('button'); button.disabled = true;
    const { error } = await supabase.rpc('bootstrap_owner', { _store_name: String(form.get('store')).trim(), _branch_names: branches });
    if (error) { ownerSetupScreen(error.message); return; }
    await afterAuth();
  });
}

async function afterAuth({ preferCentral = false } = {}) {
  loading();
  if (navigator.onLine) await verifyExistingMfa(supabase);
  const sessionCacheKey=`digi-offline-session:${state.user.id}`;
  const deadline = AbortSignal.timeout(10000);
  const [{ data: profile, error }, { data: branches, error: branchError }] = await Promise.all([
    supabase.from('profiles').select('*, organizations(*)').eq('id', state.user.id).abortSignal(deadline).maybeSingle(),
    supabase.from('branches').select('*').eq('is_active', true).order('name').abortSignal(deadline),
  ]);
  if(error){
    if(!navigator.onLine){const cached=JSON.parse(localStorage.getItem(sessionCacheKey)||'null');if(cached?.profile&&cached?.branches){state.profile=cached.profile;state.organization=cached.profile.organizations;state.branches=cached.branches;state.branchId=canSelectBranches()?resolveManagedBranch(state.organization.id,state.branches,state.branchId):state.profile.branch_id;if(state.profile.role==='operator'&&localStorage.getItem(`digi-offline-cashier:${state.organization.id}:${state.branchId}`))state.page='cashier';subscribeOperationalUpdates();showShell();await showPage(state.page);return}}
    authScreen(error.message);return;
  }
  if (!profile) { authScreen('Akses akun belum dapat dibaca. Masuk kembali memakai akun toko yang sudah ada. Hubungi pengelola jika kendala berlanjut.'); return; }
  state.profile=profile;state.organization=profile.organizations;
  if(branchError){
    if(!navigator.onLine){const cached=JSON.parse(localStorage.getItem(sessionCacheKey)||'null');if(cached?.branches){state.branches=cached.branches;state.branchId=canSelectBranches()?resolveManagedBranch(state.organization.id,state.branches,state.branchId):profile.branch_id;if(profile.role==='operator'&&localStorage.getItem(`digi-offline-cashier:${state.organization.id}:${state.branchId}`))state.page='cashier';subscribeOperationalUpdates();showShell();await showPage(state.page);return}}
    authScreen(branchError.message);return;
  }
  state.branches=branches||[];

  const initialBranch = preferCentral ? state.branches.find((branch) => branch.is_central)?.id : state.branchId;
  state.branchId=canSelectBranches()?resolveManagedBranch(state.organization.id,state.branches,initialBranch):profile.branch_id;
  if (preferCentral && canSelectBranches() && state.branchId) localStorage.setItem(managedBranchStorageKey(state.organization.id), state.branchId);
  if(!state.branchId){authScreen('Akun ini belum terhubung ke cabang. Minta pemilik toko mengatur cabangnya di Pengaturan Aplikasi.');return;}
  localStorage.setItem(sessionCacheKey,JSON.stringify({profile,branches:state.branches,cachedAt:new Date().toISOString()}));
  if (!rolePages().includes(state.page)) state.page = rolePages()[0];
  subscribeOperationalUpdates();showShell();await showPage(state.page);syncPendingOfflineSales();
}

const pageLabel = (key) => key === 'contacts' && !canManage() ? 'Pelanggan' : pages[key]?.[0] || 'Dashboard';

const staffRoleLabels = {
  owner: 'Pemilik',
  central_admin: 'Admin Pusat',
  operator: 'Operator · kasir + servis',
  technician: 'Teknisi',
  investor: 'Investor · baca saja',
};
const staffRoleLabel = (role) => staffRoleLabels[role] || 'Role belum dikenali';

function showShell() {
  const permittedPages = Object.entries(pages).filter(([key]) => rolePages().includes(key));
  const ownerNavGroups = [
    ['Ringkasan', '▦', ['dashboard']],
    ['Laptop masuk', '⌁', ['receiving','qc_workflow']],
    ['Stok', '▧', ['inventory','parts_stock','transfers','scrap_warehouse']],
    ['Penjualan & layanan', '▣', ['orders','service','warranty','contacts']],
    ['Keuangan & laporan', 'Rp', ['finance','employees','reports','return_reports']],
    ['Pengaturan', '⚙', ['branches']],
  ];
  const centralAdminNavGroups = [
    ['Ringkasan', '▦', ['dashboard']],
    ['Laptop masuk', '⌁', ['receiving','qc_workflow']],
    ['Servis pelanggan', '⌁', ['service']],
    ['Stok & distribusi', '▧', ['inventory','parts_stock','transfers','scrap_warehouse']],
    ['Penjualan & laporan', '▣', ['orders','reports','return_reports']],
  ];
  const navButton = ([key, [, icon]]) => `<button class="nav-button${state.page === key ? ' active' : ''}" data-page="${key}"><span class="nav-icon">${icon}</span>${pageLabel(key)}</button>`;
  const roleNavGroups = isCentralAdmin() ? centralAdminNavGroups : ownerNavGroups;
  const navHtml = canManage() || isCentralAdmin()
    ? roleNavGroups.map(([label, icon, keys]) => {
      const groupPages = permittedPages.filter(([key]) => keys.includes(key));
      if (!groupPages.length) return '';
      const expanded = groupPages.some(([key]) => key === state.page);
      return `<details class="nav-group"${expanded ? ' open' : ''}><summary class="nav-group-toggle"><span class="nav-group-icon" aria-hidden="true">${icon}</span><span>${label}</span><span class="nav-group-chevron" aria-hidden="true">⌄</span></summary><div class="nav-group-items">${groupPages.map(navButton).join('')}</div></details>`;
    }).join('')
    : permittedPages.map(navButton).join('');
  const mobilePages = {
    central_admin: atCentral() ? [['dashboard', 'Beranda'], ['receiving', 'Terima'], ['qc_workflow', 'Proses'], ['inventory', 'Stok']] : [['dashboard', 'Beranda'], ['inventory', 'Stok'], ['transfers', 'Mutasi'], ['reports', 'Laporan']],
    owner: [['dashboard', 'Beranda'], ['inventory', 'Stok'], ['reports', 'Laporan'], ['finance', 'Keuangan']],
    operator: [['dashboard', 'Beranda'], ['cashier', 'Kasir'], ['inventory', 'Stok'], ['service', 'Servis'], ['contacts', 'Pelanggan']],
    technician: canStockQc() ? [['qc_parts', 'Sparepart'], ['qc_repair', 'Repair'], ['quality', 'Progres QC']] : [['service', 'Servis']],
  }[state.profile.role] || [];
  const mobileNav = mobilePages.length ? `<nav class="staff-bottom-nav" aria-label="Navigasi cepat petugas">
    ${mobilePages.filter(([key]) => rolePages().includes(key)).map(([key, label]) => `<button type="button" data-page="${key}" ${state.page === key ? 'aria-current="page"' : ''}><span aria-hidden="true">${pages[key][1]}</span>${label}</button>`).join('')}
    ${isCentralAdmin() && atCentral() ? '<button type="button" class="mobile-scan-action" id="central-admin-scan"><span aria-hidden="true">⌕</span>Scan</button>' : '<button type="button" id="staff-more" aria-controls="sidebar"><span aria-hidden="true">☰</span>Menu</button>'}
  </nav>` : '';
  const branchOptions = canSelectBranches() ? state.branches.map((branch) => `<option value="${branch.id}"${state.branchId === branch.id ? ' selected' : ''}>${esc(branch.name)}</option>`).join('') : `<option value="${state.profile.branch_id}">${esc(branchName(state.profile.branch_id))}</option>`;
  const roleLabel = canManage() ? 'Pemilik toko' : staffRoleLabel(state.profile.role);
  root.innerHTML = `<div class="app${mobileNav ? ' staff-mobile-tabs' : ''}" data-role="${esc(state.profile.role)}" data-branch-theme="${selectedBranchTheme()}"><aside class="sidebar" id="sidebar"><a class="brand" href="#dashboard"><img class="brand-mark" src="/store-logo-transparent.png" alt="Logo DIGITAL LAPTOP JOMBANG" /><span class="brand-text"><b>Digital Laptop</b><small>Jombang</small></span></a><nav class="nav">${navHtml}</nav><div class="side-spacer"></div><div class="side-bottom"><div class="profile"><span class="avatar">${esc(initials(state.profile.full_name))}</span><span class="profile-meta"><b>${esc(state.profile.full_name || 'Pengguna')}</b><span>${roleLabel}</span></span><button class="logout" type="button" data-logout>Keluar</button></div></div></aside><button class="sidebar-backdrop" type="button" id="sidebar-backdrop" aria-label="Tutup menu" tabindex="-1"></button><main class="main"><header class="topbar"><button class="mobile-menu" id="mobile-menu" aria-label="Buka menu" aria-controls="sidebar" aria-expanded="false">☰</button><div class="crumb"><b id="crumb-label">${pageLabel(state.page)}</b></div><div class="top-tools"><span class="online-label"><i></i><span id="connect-label">Online</span></span><select class="branch-select" id="branch-select" aria-label="Pilih cabang">${branchOptions}</select><button class="logout top-logout" type="button" id="print-settings">Printer</button></div></header><section class="page" id="page"></section><footer class="footer"><span>© ${new Date().getFullYear()} Digital Laptop</span><span>Operasional DIGITAL LAPTOP JOMBANG</span></footer></main>${mobileNav}<div id="modal-root"></div></div>`;
  const nav = document.querySelector('.nav');
  nav.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-qc-view]');
    if (!tab) return;
    state.qcView = tab.dataset.qcView;
    showPage('quality');
    window.scrollTo(0, 0);
  });
  document.querySelectorAll('[data-page]').forEach((button) => button.addEventListener('click', async () => { state.page = button.dataset.page; if (button.closest('.staff-bottom-nav')) window.scrollTo(0, 0); if (state.page === 'quality') { state.qcView = 'results'; window.scrollTo(0, 0); } await showPage(state.page); }));
  root.querySelector('#staff-more')?.addEventListener('click', () => root.querySelector('#mobile-menu').click());
  root.querySelector('#print-settings').addEventListener('click', printerSettings);
  const logoutButtons = root.querySelectorAll('[data-logout]');
  const logout = async () => {
    const userId = state.user?.id;
    const organizationId = state.organization?.id;
    logoutButtons.forEach((button) => { button.disabled = true; });
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) {
      logoutButtons.forEach((button) => { button.disabled = false; });
      throw new Error(error.message || 'Gagal keluar. Coba lagi.');
    }
    clearCashierCache(localStorage, userId, organizationId);
    clearTimeout(state.refreshTimer);
    const channel = state.realtimeChannel;
    state.realtimeChannel = null;
    state.profile = null;
    state.user = null;
    state.page = 'dashboard';
    authScreen();
    if (channel) await supabase.removeChannel(channel);
  };
  logoutButtons.forEach((button) => button.addEventListener('click', () => {
    openModal('Keluar dari aplikasi?', 'Anda perlu masuk kembali untuk melanjutkan.',
      '', logout, 'Ya, keluar');
  }));
  const sidebar = document.querySelector('#sidebar');
  const menuButton = document.querySelector('#mobile-menu');
  const closeSidebar = () => { sidebar.classList.remove('open'); menuButton.setAttribute('aria-expanded', 'false'); };
  menuButton.addEventListener('click', () => { const open = sidebar.classList.toggle('open'); menuButton.setAttribute('aria-expanded', String(open)); });
  document.querySelector('#sidebar-backdrop').addEventListener('click', closeSidebar);
  sidebar.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', closeSidebar));
  root.querySelector('#central-admin-scan')?.addEventListener('click', async () => {
    state.qcWorkflowTab = 'qc_new';
    await showPage('qc_workflow');
    const input = document.querySelector('#page #tech-unit-search');
    const scanButton = input?.nextElementSibling;
    if (scanButton?.matches('button')) scanButton.click();
    else toast('Tombol scan belum siap. Buka Proses laptop lalu coba lagi.', true);
  });
  document.querySelector('#branch-select').addEventListener('change', async (event) => {
    const selected = event.target.value;
    const allowed = canSelectBranches()
      ? state.branches.some((branch) => branch.id === selected)
      : selected === state.profile.branch_id;
    if (!allowed) {
      event.target.value = state.branchId;
      toast('Cabang ini tidak tersedia untuk akun lo.', true);
      return;
    }
    await openBranchPage(selected, state.page);
  });
  updateConnection();
}

async function openBranchPage(branchId, page, inventoryFilters = null) {
  state.branchId = branchId;
  state.inventoryFilters = inventoryFilters;
  state.inventoryUnitPage = inventoryFilters ? { filter: 'available' } : null;
  state.inventorySearchQuery = '';
  if (canSelectBranches()) localStorage.setItem(managedBranchStorageKey(state.organization.id), branchId);
  if (isCentralAdmin()) {
    state.reportBranch = branchId;
    if (page === 'reports') history.replaceState(null, '', `#reports?range=${new URLSearchParams(location.hash.split('?')[1]).get('range') || 'daily'}&branch=${branchId}`);
  }
  const allowedPages = rolePages();
  state.page = allowedPages.includes(page) ? page : allowedPages[0];
  showShell();
  subscribeOperationalUpdates();
  await showPage(state.page);
}

function selectedBranchTheme() {
  const name = String(state.branches.find((branch) => branch.id === state.branchId)?.name || '').toLowerCase().replace(/[_-]+/g, ' ');
  if (/\bmalang\b/.test(name)) return 'purple';
  if (/\bac\b|\bcabang\s+c\b/.test(name)) return 'amber';
  if (/\bab\b|\bcabang\s+b\b/.test(name)) return 'blue';
  return 'green';
}
function updateConnection() { const label=document.querySelector('#connect-label');if(label)label.textContent=navigator.onLine?'Online':'Offline · antrean kasir tersimpan di perangkat'; }
function refreshOwnerOverview() {
  if (!canSelectBranches() || !['dashboard', 'service', 'reports', 'finance', 'qc_workflow'].includes(state.page)) return;
  if (!navigator.onLine || document.hidden || !document.querySelector('#page')) return;
  if (document.querySelector('.modal-backdrop, .report-detail-panel') ||
      document.activeElement?.closest('#page input, #page select, #page textarea')) return;
  if (state.ownerRefreshInProgress) return;
  state.ownerRefreshInProgress = true;
  showPage(state.page, { background: true }).finally(() => { state.ownerRefreshInProgress = false; });
}

document.addEventListener('visibilitychange', refreshOwnerOverview);
window.addEventListener('online', refreshOwnerOverview);
window.addEventListener('online', () => {
  updateConnection();
  syncPendingOfflineSales();
});
window.addEventListener('offline', updateConnection);
setInterval(refreshOwnerOverview, 45000);

let operationalSubscriptionRequest = 0;
async function subscribeOperationalUpdates() {
  const request = ++operationalSubscriptionRequest;
  const previous = state.realtimeChannel;
  state.realtimeChannel = null;
  clearTimeout(state.refreshTimer);
  if (previous) await supabase.removeChannel(previous);
  if (request !== operationalSubscriptionRequest || !state.branchId || !state.profile) return;
  const refresh = () => {
    if (request !== operationalSubscriptionRequest || state.realtimeChannel !== channel) return;
    clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(() => {
      if (canSelectBranches() && ['dashboard', 'service', 'reports', 'finance', 'qc_workflow'].includes(state.page)) refreshOwnerOverview();
      else if (state.page !== 'cashier' && document.querySelector('#page') && !document.querySelector('.modal-backdrop') && !document.activeElement?.closest('#page input, #page select, #page textarea')) showPage(state.page, { background: true });
    }, 350);
  };
  const channel = supabase.channel(`digi-branch-${state.branchId}-${request}`);
  for (const table of ['stock_items','stock_repairs','intake_batches','sales','service_tickets']) {
    const subscription = { event: '*', schema: 'public', table };
    if (!canSelectBranches()) subscription.filter = `branch_id=eq.${state.branchId}`;
    channel.on('postgres_changes', subscription, refresh);
  }
  for (const table of ['stock_repair_parts','qc_handovers','qc_handover_notes','stock_transfers','stock_transfer_items']) channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh);
  for (const table of ['products','suppliers','customers']) channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `organization_id=eq.${state.organization.id}` }, refresh);
  if (canSelectBranches()) channel.on('postgres_changes', { event: '*', schema: 'public', table: 'cash_transactions' }, refresh);
  else channel.on('postgres_changes', { event: '*', schema: 'public', table: 'cash_transactions', filter: `branch_id=eq.${state.branchId}` }, refresh);
  state.realtimeChannel = channel.subscribe();
}
function header(title, subtitle, actions = '') { return `<div class="page-head"><div><div class="eyebrow">DIGITAL LAPTOP JOMBANG</div><h1>${title}</h1><p>${subtitle}</p></div><div class="head-actions">${actions}</div></div>`; }
function openModal(title, subtitle, body, onSubmit, submitLabel = 'Simpan') {
  const host = document.querySelector('#modal-root');
  host.innerHTML = `<div class="modal-backdrop"><form class="modal" id="active-modal"><div class="modal-head"><div><h2>${title}</h2><p>${subtitle}</p></div><button class="modal-close" type="button" data-close-modal aria-label="Tutup">×</button></div>${body}${onSubmit ? `<div class="modal-actions"><button class="btn primary" type="submit">${submitLabel}</button></div>` : ''}</form></div>`;
  host.querySelectorAll('[data-close-modal]').forEach((button) => button.addEventListener('click', () => { host.innerHTML = ''; }));
  const modalForm = host.querySelector('#active-modal');
  modalForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!onSubmit) return;
    const button = modalForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      await onSubmit(new FormData(modalForm));
      if (host.contains(modalForm)) host.innerHTML = '';
    } catch (error) {
      if (!host.contains(modalForm)) return;
      button.disabled = false;
      let notice = modalForm.querySelector('[data-modal-error]');
      if (!notice) {
        notice = document.createElement('div');
        notice.className = 'notice error';
        notice.setAttribute('data-modal-error', '');
        notice.setAttribute('role', 'alert');
        modalForm.insertBefore(notice, modalForm.querySelector('.modal-actions'));
      }
      notice.textContent = error.message || 'Tidak bisa menyimpan data.';
    }
  });
  bindPageBarcodeSearch(host);
  compactMobileControls(host);
  return host;
}
function branchField(name = 'branch_id', value = state.branchId, centralOnly = false) {
  const branches = state.profile.role === 'owner' ? state.branches : state.branches.filter((branch) => branch.id === state.profile.branch_id);
  return `<div class="field"><label>Cabang</label><select name="${name}" required>${branches.filter((branch) => !centralOnly || branch.is_central).map((branch) => `<option value="${branch.id}" ${branch.id === value ? 'selected' : ''}>${esc(branch.name)}</option>`).join('')}</select></div>`;
}
function checkError(result) { if (result.error) throw result.error; return result.data; }

function productPhotoPicker(existingPath = '', required = true) {
  const url = productImageUrl(existingPath);
  return `<div class="field full"><label>Foto produk <span class="required-note">${required ? 'wajib untuk produk baru' : 'opsional'}</span></label><div class="photo-picker"><div class="photo-preview" data-photo-preview>${url ? `<img src="${esc(url)}" alt="Foto produk" />` : '<span>Pilih foto dari perangkat atau ambil langsung dari kamera</span>'}</div><div class="photo-actions"><label class="btn">Pilih file / galeri<input class="photo-input" name="product_photo_file" type="file" accept="image/*" /></label><label class="btn">Foto pakai kamera<input class="photo-input camera-input" name="product_photo_camera" type="file" accept="image/*" capture="environment" /></label><small>Foto disimpan untuk katalog dan semua cabang.</small></div></div></div>`;
}

function bindProductPhotoPicker(form) {
  const preview = form.querySelector('[data-photo-preview]');
  form.querySelectorAll('[name="product_photo_file"],[name="product_photo_camera"]').forEach((input) => input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    form.querySelectorAll('[name="product_photo_file"],[name="product_photo_camera"]').forEach((other) => { if (other !== input) other.value = ''; });
    preview.innerHTML = `<img src="${URL.createObjectURL(file)}" alt="Pratinjau foto produk" />`;
  }));
}

function selectedProductPhoto(formData) { return formData.get('product_photo_file')?.size ? formData.get('product_photo_file') : formData.get('product_photo_camera')?.size ? formData.get('product_photo_camera') : null; }

async function loadCashierProducts() {
  const columns = 'id,name,sku,brand,model,category,retail_price,reseller_price,image_path,is_public';
  const query = (fields) => fetchAllRows(supabase.from('products').select(fields).order('name'));
  try {
    return await query(`${columns},catalog_discount`);
  } catch (error) {
    if (error.code !== '42703' && error.code !== 'PGRST204') throw error;
    return query(columns);
  }
}

function publicRetailPrice(product) {
  return Number(product.retail_price) - (product.is_public === false ? 0 : Number(product.catalog_discount || 0));
}

function publicPriceMarkup(product) {
  const price = publicRetailPrice(product);
  const discount = Number(product.retail_price) - price;
  return `<span class="public-price-block${discount > 0 ? ' has-promo' : ''}">
    ${discount > 0 ? `<span class="public-price-savings"><del aria-label="Harga asli ${money(product.retail_price)}">${money(product.retail_price)}</del>
      <span>Hemat ${money(discount)}</span></span>` : ''}
    <strong${discount > 0 ? ` aria-label="Harga promo ${money(price)}"` : ''}>${money(price)}</strong></span>`;
}

function productPromoField(product) {
  if (!canManage() && !(isCentralAdmin() && product)) return '';
  return `<div class="field"><label for="catalog-discount">Potongan harga (Rp)</label>
    <input id="catalog-discount" name="catalog_discount" type="number" min="0" step="1" value="${esc(product?.catalog_discount ?? 0)}" />
    <small class="field-hint">Berlaku untuk pembeli umum selama produk ditampilkan di katalog. Isi 0 untuk menonaktifkan.</small></div>`;
}

function productPromoValues(form, product, retailPrice) {
  if (!form.has('catalog_discount')) return {};
  const discount = Number(form.get('catalog_discount') || 0);
  if (!Number.isSafeInteger(discount) || discount < 0 || (discount > 0 && discount >= retailPrice)) {
    throw new Error('Potongan harus lebih kecil dari harga end user.');
  }
  if (discount === Number(product?.catalog_discount ?? 0)) return {};
  return { catalog_discount: discount };
}

function productCopyFields(product) {
  return `<div class="field full"><label for="product-description">Deskripsi produk</label>
    <textarea id="product-description" name="description" rows="4" maxlength="4000" placeholder="Kondisi fisik, kelengkapan, dan catatan produk">${esc(product?.description || '')}</textarea></div>
    ${pamphletSpecs.map(([key, label]) => `<div class="field"><label for="spec-${key}">${label}</label>
    <input id="spec-${key}" name="spec_${key}" maxlength="100" value="${esc(product?.specifications?.[key] || '')}" /></div>`).join('')}`;
}

function productCopyValues(form) {
  return {
    description: String(form.get('description') || '').trim(),
    specifications: Object.fromEntries(pamphletSpecs.map(([key]) => [key, String(form.get(`spec_${key}`) || '').trim()])),
  };
}

const MAX_PRODUCT_GALLERY_PHOTOS = 9;

function galleryFields(product) {
  const photos = product?.gallery_paths || [];
  const existing = photos.map((path, i) => `<div class="product-gallery-edit-item">
    <img class="product-gallery-thumb" src="${esc(productImageUrl(path))}" alt="Foto tambahan ${i + 1}" />
    <label><input type="checkbox" name="remove_gallery_${i}" /> Hapus foto</label>
  </div>`).join('');
  const pickerId = `gallery-photos-${product?.id || 'new'}`;
  return `<div class="field full product-gallery-fields">
    <label for="${esc(pickerId)}">Foto tambahan (bisa pilih beberapa sekaligus)</label>
    ${existing ? `<div class="product-gallery-edit-list">${existing}</div>` : ''}
    <input id="${esc(pickerId)}" type="file" name="gallery_files" accept="image/jpeg,image/png,image/webp" multiple />
    <small class="field-hint">Maksimal 10 foto per produk, termasuk foto utama. Pilih sampai ${Math.max(0, MAX_PRODUCT_GALLERY_PHOTOS - photos.length)} foto tambahan.</small>
  </div>`;
}

async function readGallery(form, existing = []) {
  const kept = existing.filter((_, i) => !form.has(`remove_gallery_${i}`));
  const files = form.getAll('gallery_files').filter((file) => file?.size > 0);
  if (kept.length + files.length > MAX_PRODUCT_GALLERY_PHOTOS) {
    throw new Error(`Maksimal ${MAX_PRODUCT_GALLERY_PHOTOS + 1} foto per produk. Hapus foto lama atau kurangi pilihan foto baru.`);
  }
  if (files.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
    throw new Error('Gunakan foto berformat JPG, PNG, atau WebP.');
  }
  const paths = [...kept];
  for (const file of files) paths.push(await uploadProductPhoto(file, crypto.randomUUID()));
  return paths;
}

async function uploadProductPhoto(file, key) {
  const path = `${state.organization.id}/products/${key}.jpg`;
  const compressed = await compressPhoto(file);
  const { error } = await supabase.storage.from('product-images').upload(path, compressed, { contentType: 'image/jpeg', upsert: !isCentralAdmin(), cacheControl: '3600' });
  if (error) throw error;
  return path;
}

function productPhotoModal(product) {
  const host = openModal('Foto produk', `${product.name} · fotonya dipakai katalog dan daftar stok.`, `<div class="form-grid">${productPhotoPicker(product.image_path, false)}${galleryFields(product)}</div>`, async (form) => {
    const file = selectedProductPhoto(form);
    if (!file && !product.image_path) throw new Error('Pilih foto sampul terlebih dahulu.');
    const imagePath = file ? await uploadProductPhoto(file, crypto.randomUUID()) : product.image_path;
    const previousGallery = product.gallery_paths || [];
    const gallery = await readGallery(form, previousGallery);
    const { error } = await supabase.rpc('set_product_gallery', {
      _product_id: product.id, _cover: imagePath, _gallery: gallery,
      _previous_cover: product.image_path, _previous_gallery: previousGallery,
    });
    if (error) throw error;
    toast('Foto produk tersimpan.'); await showPage('inventory');
  }, 'Simpan foto');
  bindProductPhotoPicker(host.querySelector('#active-modal'));
}

const adminLaptopWorkflowAliases = {
  qc_new: 'qc_new', qc_parts: 'qc_service', qc_repair: 'qc_service', qc_service: 'qc_service',
  qc_handover: 'qc_new', qc_dispatch: 'qc_new', quality: 'qc_new', qc_archive: 'qc_archive',
};
const adminLaptopWorkflowTabs = [
  ['qc_new', 'Cek unit masuk'],
  ['qc_service', 'Perbaikan unit'],
  ['qc_archive', 'Arsip uji coba'],
];

async function adminLaptopWorkflowPage(page) {
  const tab = adminLaptopWorkflowTabs.some(([key]) => key === state.qcWorkflowTab) ? state.qcWorkflowTab : 'qc_new';
  state.qcWorkflowTab = tab;
  const tabCounts = tab === 'qc_archive'
    ? await qcArchivePage(page)
    : await adminStockWorkflowPage(page, tab === 'qc_new' ? 'qc_new' : 'qc_service');
  if (!page.isConnected) return;
  page.querySelector('.page-head')?.classList.add('admin-workflow-page-head');
  page.querySelector('.cards')?.classList.add('admin-workflow-count-cards');
  page.insertAdjacentHTML('afterbegin', `<nav class="admin-workflow-tabs" aria-label="Tahapan laptop">${adminLaptopWorkflowTabs.map(([key, label]) => { const count = Number(tabCounts?.[key] || 0); return `<button type="button" class="small-btn${tab === key ? ' primary' : ''}" data-admin-workflow-tab="${key}" aria-current="${tab === key ? 'page' : 'false'}"><span>${label}</span><span class="workflow-tab-count" aria-label="${count} unit, total semua tanggal" title="Total antrean semua tanggal">${count}</span></button>`; }).join('')}</nav>`);
  page.querySelectorAll('[data-admin-workflow-tab]').forEach(button => button.addEventListener('click', () => {
    state.qcWorkflowTab = button.dataset.adminWorkflowTab;
    showPage('qc_workflow');
  }));
}

async function showPage(name, { background = false } = {}) {
  if (canAdminQc() && adminLaptopWorkflowAliases[name]) {
    state.qcWorkflowTab = adminLaptopWorkflowAliases[name];
    name = 'qc_workflow';
  }
  if (!rolePages().includes(name)) name = rolePages()[0];
  state.page = name;
  if (name !== 'quality') document.querySelectorAll('[data-qc-view]').forEach((tab) => { tab.classList.remove('active'); tab.removeAttribute('aria-current'); });
  if (!root.querySelector('.app')) showShell();
  document.querySelectorAll('.nav-button[data-page]').forEach((button) => button.classList.toggle('active', button.dataset.page === name));
  document.querySelector(`.nav-group-items .nav-button[data-page="${name}"]`)?.closest('.nav-group')?.setAttribute('open', '');
  root.querySelectorAll('.staff-bottom-nav [data-page]').forEach(button => {
    if (button.dataset.page === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  document.querySelector('#crumb-label').textContent = pageLabel(name);
  if (!background) {
    document.querySelector('#sidebar').classList.remove('open');
    document.querySelector('#mobile-menu')?.setAttribute('aria-expanded', 'false');
  }
  let page = document.querySelector('#page');
  if (background) {
    if (page.dataset.refreshing) return;
    page.dataset.refreshing = 'true';
  } else {
    const nextPage = page.cloneNode(false);
    delete nextPage.dataset.refreshing;
    nextPage.innerHTML = '<div class="empty">Memuat data.</div>';
    page.replaceWith(nextPage);
    page = nextPage;
  }
  const loadTimer = background ? null : setTimeout(() => {
    if (!page.isConnected || page.firstElementChild?.className !== 'empty') return;
    const retryPage = page.cloneNode(false);
    retryPage.innerHTML = '<div class="notice error" role="alert">Data halaman belum merespons. Menu lain tetap bisa dibuka.</div><button type="button" class="btn">Coba muat data lagi</button>';
    page.replaceWith(retryPage);
    retryPage.querySelector('button').addEventListener('click', () => showPage(name));
  }, 12000);
  try {
    if (name === 'dashboard') await dashboardPage(page);
    else if (name === 'receiving') await receivingPage(page);
    else if (name === 'qc_workflow') await adminLaptopWorkflowPage(page);
    else if (name === 'scrap_warehouse') await scrapWarehousePage(page);
    else if (name === 'quality') await qualityPage(page);
    else if (name === 'qc_handover') await qcHandoverPage(page);
    else if (name === 'qc_archive') await qcArchivePage(page);
    else if (['qc_new','qc_parts','qc_repair','qc_scrap','qc_dispatch'].includes(name)) await adminStockWorkflowPage(page, name);
    else if (name === 'parts_stock') await partsStockPage(page);
    else if (name === 'inventory') await inventoryPage(page);
    else if (name === 'transfers') await transfersPage(page);
    else if (name === 'cashier') await cashierPage(page);
    else if (name === 'orders') await catalogOrdersPage(page);
    else if (name === 'service') await servicePage(page);
    else if (name === 'warranty') await warrantyPage(page);
    else if (name === 'contacts') await contactsPage(page, canManage() ? state.contactTab || 'suppliers' : 'customers');
    else if (name === 'finance') await financePage(page);
    else if (name === 'employees') await employeesPage(page);
    else if (name === 'branches') await branchesPage(page);
    else if (name === 'reports') await reportsPage(page);
    else if (name === 'return_reports') await returnReportsPage(page);
    if (page.isConnected) bindPageBarcodeSearch(page);
    if (page.isConnected) compactMobileControls(page);
    const longTables = {
      dashboard: 'section .table-wrap',
      receiving: '[data-intake-history] .table-wrap',
      inventory: '[data-component-lots] .table-wrap',
      warranty: '.warranty-history .table-wrap',
      branches: '.table-panel .table-wrap',
      reports: '.table-panel .table-wrap',
    }[name];
    if (page.isConnected && longTables) {
      page.querySelectorAll(longTables).forEach((wrap) => {
        bindRecordPages(wrap, [...wrap.querySelectorAll('tbody > tr')]);
      });
    }
  } catch (error) { if (!background) page.innerHTML = `<div class="notice error">${esc(error.message || 'Gagal memuat data.')}</div>`; }
  finally { clearTimeout(loadTimer); if (background) delete page.dataset.refreshing; }
}

const branchStockSection = '<section class="owner-chart-panel owner-branch-stock" data-owner-branch-stock><h2>Stok laptop siap jual per cabang</h2><p role="status">Memuat stok cabang.</p></section>';

async function showOwnerBranchStock(panel, stockRows = null) {
  if (!panel || !canSelectBranches()) return;
  const branches = state.branches.filter(branch => branch.is_active).sort((a, b) =>
    Number(Boolean(b.is_central)) - Number(Boolean(a.is_central)) || a.name.localeCompare(b.name, 'id'));
  if (!branches.length) {
    panel.querySelector('p').textContent = 'Belum ada cabang aktif.';
    return;
  }
  try {
    const stock = stockRows || await fetchAllRows(supabase.from('stock_items').select('branch_id,quantity,products!inner(category)')
      .in('branch_id', branches.map(({ id }) => id)).eq('products.category', 'Laptop').eq('status', 'available').gt('quantity', 0)
      .abortSignal(AbortSignal.timeout(10000)));
    if (!panel.isConnected || !canSelectBranches()) return;
    const totals = new Map();
    for (const {branch_id, quantity} of stock) {
      totals.set(branch_id, (totals.get(branch_id) || 0) + Number(quantity));
    }
    panel.querySelector('p').remove();
    const colors = ['green', 'blue', 'amber', 'purple', 'teal', 'rose'];
    panel.insertAdjacentHTML('beforeend', `<div class="cards branch-stock-cards">${branches.map((branch, index) =>
      `<button type="button" class="card unit-summary-button branch-stock-card" data-stock-color="${colors[index % colors.length]}" data-stock-branch="${esc(branch.id)}">
        <span class="card-label">${esc(branch.name)}</span>
        <span class="card-value">${(totals.get(branch.id) || 0).toLocaleString('id-ID')} <small>unit</small></span>
        <span class="card-sub">${branch.is_central ? 'Siap dikirim' : 'Siap jual'} · Lihat detail &rarr;</span>
      </button>`).join('')}</div>`);
    panel.querySelectorAll('[data-stock-branch]').forEach((button) => button.addEventListener('click', () => {
      const branchId = button.dataset.stockBranch;
      if (!canSelectBranches() || !state.branches.some((branch) => branch.id === branchId)) return;
      window.scrollTo(0, 0);
      openBranchPage(branchId, 'inventory', { 'inventory-stock': 'available' });
    }));
  } catch {
    if (panel.isConnected) panel.querySelector('p').textContent = 'Stok cabang belum bisa dimuat.';
  }
}

const saleReferralLabels = new Map([
  ['recommendation', 'Rekomendasi teman / keluarga'], ['walk_in', 'Lewat depan toko'],
  ['google_maps', 'Google Maps'], ['instagram', 'Instagram'], ['facebook', 'Facebook'],
  ['tiktok', 'TikTok'], ['other', 'Lainnya'],
]);

function normalizeCustomerPhone(phone) {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) return digits.slice(2);
  return digits.startsWith('0') ? '62' + digits.slice(1) : digits;
}

function saleReferralSummary(sales, title, subtitle, dashboard = false) {
  const totals = new Map(dashboard
    ? [...saleReferralLabels.keys(), 'unrecorded'].map(source => [source, { count: 0, revenue: 0 }]) : []);
  for (const sale of sales) {
    const source = sale.referral_source || (dashboard ? 'unrecorded' : '');
    if (dashboard && !saleReferralLabels.has(source) && source !== 'unrecorded') continue;
    const entry = totals.get(source) || { count: 0, revenue: 0 };
    entry.count++;
    entry.revenue += Number(sale.report_total ?? sale.total);
    totals.set(source, entry);
  }
  const rows = [...totals].sort((a, b) => b[1].count - a[1].count || b[1].revenue - a[1].revenue);
  if (dashboard) {
    const symbols = { facebook: 'f', tiktok: '♪', recommendation: '★', walk_in: '⌂', other: '…' };
    const visibleRows = rows.filter(([, entry]) => entry.count > 0);
    const maxCount = Math.max(1, ...visibleRows.map(([, entry]) => entry.count));
    return `<section class="panel referral-dashboard"><div class="panel-head"><div><div class="panel-title">${title}</div>
      <div class="panel-sub">${subtitle}</div></div></div>
      <ol class="referral-bars">${visibleRows.map(([source, entry], index) => `<li class="referral-bar-row${index < 3 ? ' referral-card-top' : ''}">
        <span class="referral-icon" data-referral-icon="${esc(saleReferralLabels.has(source) ? source : 'other')}" aria-hidden="true"><i>${symbols[source] || '?'}</i></span>
        <div class="referral-bar-main"><div><strong>${esc(saleReferralLabels.get(source) || 'Belum dicatat')}</strong><small>${entry.count} transaksi · ${money(entry.revenue)}</small></div>
          <i class="referral-bar-track" role="img" aria-label="${entry.count} transaksi"><em style="width:${Math.max(2, entry.count / maxCount * 100)}%"></em></i></div>
      </li>`).join('') || '<li class="empty">Belum ada transaksi pada periode ini.</li>'}</ol></section>`;
  }
  return `<section class="panel table-panel"><div class="panel-head"><div><div class="panel-title">${title}</div>
    <div class="panel-sub">${subtitle}</div></div></div><div class="table-wrap"><table>
    <thead><tr><th>SUMBER REFERENSI</th><th>TRANSAKSI</th><th>OMZET</th></tr></thead><tbody>
    ${rows.map(([source, entry]) => `<tr><td>${esc(saleReferralLabels.get(source) || 'Belum dicatat')}</td>
      <td>${entry.count}</td><td>${money(entry.revenue)}</td></tr>`).join('') ||
      '<tr><td colspan="3" class="empty">Belum ada referensi penjualan pada periode ini.</td></tr>'}
    </tbody></table></div></section>`;
}

const ownerReferralSection = '<div data-owner-referrals><p class="field-hint" role="status">Memuat referensi penjualan.</p></div>';

async function showOwnerReferrals(panel) {
  if (!panel || !canManage()) return;
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  try {
    const sales = await fetchAllRows(supabase.from('sales').select('referral_source,total')
      .eq('organization_id', state.organization.id)
      .gte('created_at', start.toISOString()).abortSignal(AbortSignal.timeout(10000)));
    if (!panel.isConnected || !canManage()) return;
    panel.innerHTML = saleReferralSummary(sales, 'Asal pembeli',
      `Semua cabang · transaksi sejak ${start.toLocaleDateString('id-ID', { day: 'numeric', month: 'long' })}`, true);
  } catch {
    if (panel.isConnected) panel.querySelector('[role="status"]').textContent = 'Referensi penjualan belum bisa dimuat.';
  }
}

const bestSellingSection = `<section class="panel insight-panel" data-best-selling>
  <div class="panel-head"><div><div class="panel-title">Produk terlaris</div>
    <div class="panel-sub">Laptop paling banyak terjual bulan ini</div></div><span class="insight-tag">TOP 5</span></div>
  <div class="rank-list" aria-live="polite">Memuat produk terlaris.</div>
</section>`;

async function showBestSellingProducts(panel) {
  if (!panel) return;
  const list = panel.querySelector('.rank-list');
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  let bestSellingQuery = supabase.from('sale_items').select('product_name,quantity,line_total,products(category),sales!inner(branch_id,created_at)').gte('sales.created_at', monthStart.toISOString());
  if (!canManage()) bestSellingQuery = bestSellingQuery.eq('sales.branch_id', state.branchId);
  try {
    const bestSelling = await fetchAllRows(bestSellingQuery.abortSignal(AbortSignal.timeout(10000)));
    if (!panel.isConnected) return;
    const topProductsMap = new Map();
    for (const line of bestSelling) {
      if (line.products?.category !== 'Laptop') continue;
      const row = topProductsMap.get(line.product_name) || { name: line.product_name, quantity: 0, revenue: 0 };
      row.quantity += Number(line.quantity || 0);
      row.revenue += Number(line.line_total || 0);
      topProductsMap.set(line.product_name, row);
    }
    const topProducts = [...topProductsMap.values()].sort((a,b) => b.quantity-a.quantity || b.revenue-a.revenue).slice(0,5);
    const topMax = Math.max(1, ...topProducts.map((item) => item.quantity));
    const topProductRows = topProducts.map((item,index) => `<div class="rank-row"><span class="rank-number">${String(index+1).padStart(2,'0')}</span><div class="rank-body"><div class="rank-label"><b>${esc(item.name)}</b><span>${item.quantity} unit</span></div><div class="rank-track"><i style="width:${Math.max(4,item.quantity/topMax*100)}%"></i></div></div><strong>${money(item.revenue)}</strong></div>`).join('');
    list.innerHTML = topProductRows || '<div class="empty"><b>Belum ada penjualan laptop bulan ini</b></div>';
  } catch {
    if (panel.isConnected) list.textContent = 'Produk terlaris belum bisa dimuat.';
  }
}

function ownerSalesTrendSvg(days, dailySales) {
  const width = 1000, height = 260, padX = 46, padY = 22;
  const max = Math.max(1, ...dailySales.map(row => row.total));
  const points = dailySales.map((row, index) => ({
    ...row,
    x: padX + index * (width - padX * 2) / Math.max(1, dailySales.length - 1),
    y: height - padY - row.total / max * (height - padY * 2),
  }));
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const area = `${line} L${points.at(-1)?.x || padX},${height - padY} L${points[0]?.x || padX},${height - padY} Z`;
  const ticks = [0, .5, 1].map(fraction => {
    const y = height - padY - fraction * (height - padY * 2);
    return `<line x1="${padX}" x2="${width-padX}" y1="${y}" y2="${y}" class="owner-chart-grid"/><text x="${padX-8}" y="${y+4}" text-anchor="end" class="owner-chart-axis">${esc(money(max*fraction).replace('Rp ','Rp').replace('Rp ',''))}</text>`;
  }).join('');
  const labels = [0, Math.floor((days-1)/3), Math.floor((days-1)*2/3), days-1]
    .filter((value,index,array)=>array.indexOf(value)===index)
    .map(index=>`<text x="${points[index]?.x || padX}" y="${height-2}" text-anchor="middle" class="owner-chart-axis">${new Date(`${dailySales[index]?.key}T00:00:00`).toLocaleDateString('id-ID',{day:'numeric',month:'short'})}</text>`).join('');
  const dots = points.map((point,index)=>`<circle cx="${point.x}" cy="${point.y}" r="4" class="owner-chart-dot"><title>${esc(new Date(`${point.key}T00:00:00`).toLocaleDateString('id-ID'))}: ${esc(money(point.total))} · ${point.count} transaksi</title></circle>`).join('');
  return `<svg class="owner-sales-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Grafik omzet penjualan ${days} hari terakhir"><defs><linearGradient id="owner-chart-gradient" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#16774e"/><stop offset="100%" stop-color="#16774e" stop-opacity="0"/></linearGradient></defs>${ticks}<path d="${area}" class="owner-chart-area"/><path d="${line}" class="owner-chart-line"/>${dots}${labels}</svg>`;
}

function ownerBrandDonut(rows) {
  const total = rows.reduce((sum,row)=>sum+row.quantity,0);
  if (!total) return '<div class="empty"><b>Belum ada penjualan</b>Data merek akan muncul setelah transaksi tercatat.</div>';
  const palette = ['#126b47','#cf9b37','#3375b7','#8758b2','#d4774a'];
  const circumference = 2 * Math.PI * 42;
  let offset = 0;
  const circles = rows.map((row,index)=>{
    const length = row.quantity / total * circumference;
    const circle = `<circle cx="60" cy="60" r="42" fill="none" stroke="${palette[index%palette.length]}" stroke-width="15" stroke-dasharray="${length} ${circumference-length}" stroke-dashoffset="${-offset}"/>`;
    offset += length;
    return circle;
  }).join('');
  return `<div class="owner-brand-donut-wrap"><svg viewBox="0 0 120 120" class="owner-brand-donut" role="img" aria-label="Proporsi unit terjual berdasarkan merek"><g transform="rotate(-90 60 60)">${circles}</g><text x="60" y="56" text-anchor="middle" class="owner-donut-total">${total}</text><text x="60" y="72" text-anchor="middle" class="owner-donut-caption">unit</text></svg><ul class="owner-brand-legend">${rows.map((row,index)=>`<li><i style="--legend-color:${palette[index%palette.length]}"></i><span>${esc(row.name)}</span><b>${row.quantity}</b></li>`).join('')}</ul></div>`;
}

async function ownerPremiumDashboard(page, days = 30) {
  const requestId = state.ownerDashboardRequestId = (state.ownerDashboardRequestId || 0) + 1;
  const selectedDays = [14,30,90].includes(Number(days)) ? Number(days) : 30;
  const today = new Date(); today.setHours(0,0,0,0);
  const start = new Date(today); start.setDate(start.getDate()-selectedDays+1);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const activeBranchIds = state.branches.filter(branch=>branch.is_active).map(branch=>branch.id);
  const salesQueryStart = start < monthStart ? start : monthStart;
  const [sales, stock, cash] = await Promise.all([
    fetchAllRows(supabase.from('sales').select('total,branch_id,created_at,referral_source,branches(name),sale_items(product_name,quantity,line_total,products(category,brand))').gte('created_at',salesQueryStart.toISOString()).order('created_at')),
    fetchAllRows(supabase.from('stock_items').select('branch_id,status,quantity,products!inner(category,brand)').in('status',['available','reserved_online']).eq('products.category','Laptop')),
    fetchAllRows(supabase.from('cash_transactions').select('direction,amount,created_at').gte('created_at',monthStart.toISOString())),
  ]);
  if (!page.isConnected || state.page !== 'dashboard' || state.profile.role !== 'owner' || state.ownerDashboardRequestId !== requestId) return;
  const byDay = new Map();
  const dailySales = Array.from({length:selectedDays},(_,index)=>{
    const date = new Date(start); date.setDate(start.getDate()+index);
    const key = date.toLocaleDateString('sv-SE');
    const row = {key,total:0,count:0,units:0}; byDay.set(key,row); return row;
  });
  const models = new Map(), brands = new Map(), branchSales = new Map();
  let todayTotal=0, todayCount=0, monthUnits=0;
  for (const sale of sales) {
    const key = new Date(sale.created_at).toLocaleDateString('sv-SE');
    const daily = byDay.get(key);
    if (daily) { daily.total+=Number(sale.total||0); daily.count++; }
    if (new Date(sale.created_at)>=today) { todayTotal+=Number(sale.total||0); todayCount++; }
    if (new Date(sale.created_at)>=monthStart) {
      for (const line of sale.sale_items||[]) if (line.products?.category==='Laptop') monthUnits+=Number(line.quantity||0);
    }
    if (new Date(sale.created_at)>=today) {
      const branchId=sale.branch_id, branch=branchSales.get(branchId)||{name:sale.branches?.name||branchName(branchId),total:0,count:0};
      branch.total+=Number(sale.total||0);branch.count++;branchSales.set(branchId,branch);
    }
    if (new Date(sale.created_at)<start) continue;
    for (const line of sale.sale_items||[]) {
      if (line.products?.category!=='Laptop') continue;
      const quantity=Number(line.quantity||0);
      const model=models.get(line.product_name)||{name:line.product_name||'Laptop',quantity:0,revenue:0};
      model.quantity+=quantity;model.revenue+=Number(line.line_total||0);models.set(line.product_name||'Laptop',model);
      const brandName=line.products?.brand||'Merek lain';
      const brand=brands.get(brandName)||{name:brandName,quantity:0};brand.quantity+=quantity;brands.set(brandName,brand);
    }
  }
  const topModels=[...models.values()].sort((a,b)=>b.quantity-a.quantity||b.revenue-a.revenue).slice(0,5);
  const topMax=Math.max(1,...topModels.map(row=>row.quantity));
  const topModelMarkup=topModels.map((row,index)=>`<li class="owner-model-row"><span class="owner-model-rank">${String(index+1).padStart(2,'0')}</span><div class="owner-model-main"><div><b>${esc(row.name)}</b><span>${row.quantity} unit</span></div><i><em style="width:${Math.max(3,row.quantity/topMax*100)}%"></em></i></div><strong>${money(row.revenue)}</strong></li>`).join('')||'<div class="empty">Belum ada penjualan pada periode ini.</div>';
  const brandRows=[...brands.values()].sort((a,b)=>b.quantity-a.quantity).slice(0,4);
  const brandOther=[...brands.values()].sort((a,b)=>b.quantity-a.quantity).slice(4).reduce((sum,row)=>sum+row.quantity,0);
  if (brandOther) brandRows.push({name:'Merek lainnya',quantity:brandOther});
  const brandStock=new Map();
  for (const item of stock) {
    const row=brandStock.get(item.branch_id)||{ready:0,reserved:0};
    row[item.status==='available'?'ready':'reserved']+=Number(item.quantity||0);brandStock.set(item.branch_id,row);
  }
  const readyTotal=[...brandStock.values()].reduce((sum,row)=>sum+row.ready,0);
  const reservedTotal=[...brandStock.values()].reduce((sum,row)=>sum+row.reserved,0);
  const stockMax=Math.max(1,...activeBranchIds.map(id=>{const row=brandStock.get(id)||{ready:0,reserved:0};return row.ready+row.reserved;}));
  const stockBars=state.branches.filter(branch=>branch.is_active).map(branch=>{
    const row=brandStock.get(branch.id)||{ready:0,reserved:0};
    const readyWidth=row.ready/stockMax*100,reservedWidth=row.reserved/stockMax*100;
    return `<li class="owner-stock-row"><span title="${esc(branch.name)}">${esc(branch.name)}</span><div class="owner-stock-track" role="img" aria-label="${esc(branch.name)}: ${row.ready} siap jual, ${row.reserved} dipesan"><i style="width:${readyWidth}%"></i><em style="width:${reservedWidth}%"></em></div><b>${row.ready+row.reserved}</b></li>`;
  }).join('');
  const cashIn=cash.filter(row=>row.direction==='income').reduce((sum,row)=>sum+Number(row.amount||0),0);
  const cashOut=cash.filter(row=>row.direction==='expense').reduce((sum,row)=>sum+Number(row.amount||0),0);
  const salesTotal=dailySales.reduce((sum,row)=>sum+row.total,0);
  const branchSalesTotal=[...branchSales.values()].reduce((sum,row)=>sum+row.total,0);
  const referralSales=sales.filter(sale=>new Date(sale.created_at)>=start);
  const referralMarkup=saleReferralSummary(referralSales,'Asal pembeli',`Semua cabang · ${selectedDays} hari terakhir`,true);
  const branchRows=state.branches.filter(branch=>branch.is_active).map(branch=>{const row=branchSales.get(branch.id)||{total:0,count:0};return `<tr><td>${esc(branch.name)}</td><td>${row.count}</td><td><b>${money(row.total)}</b></td><td><div class="owner-branch-meter"><i style="width:${branchSalesTotal?row.total/branchSalesTotal*100:0}%"></i></div></td></tr>`;}).join('');
  page.innerHTML=`<section class="owner-dashboard">
    <header class="owner-dashboard-hero"><div><span class="owner-dashboard-kicker">DIGITAL LAPTOP JOMBANG · EXECUTIVE OVERVIEW</span><h1>Ringkasan bisnis</h1><p>Pantau penjualan, persediaan, dan arus kas seluruh cabang dari satu tempat.</p></div><div class="owner-dashboard-date"><span>PERIODE DATA</span><b>${start.toLocaleDateString('id-ID',{day:'numeric',month:'short'})} – ${today.toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'})}</b></div></header>
    <div class="owner-kpi-grid"><article class="owner-kpi owner-kpi-primary"><span>Omzet penjualan hari ini</span><b>${money(todayTotal)}</b><small>${todayCount} transaksi · semua cabang</small><i aria-hidden="true">↗</i></article><article class="owner-kpi"><span>Unit terjual bulan ini</span><b>${monthUnits.toLocaleString('id-ID')} <small>unit</small></b><small>Laptop · seluruh cabang</small><i aria-hidden="true">▣</i></article><article class="owner-kpi"><span>Arus kas bersih bulan ini</span><b>${money(cashIn-cashOut)}</b><small>Masuk ${money(cashIn)} · keluar ${money(cashOut)} · termasuk belanja stok & refund</small><i aria-hidden="true">Rp</i></article><article class="owner-kpi"><span>Stok siap jual</span><b>${readyTotal.toLocaleString('id-ID')} <small>unit</small></b><small>${state.branches.filter(branch=>branch.is_active).length} cabang aktif</small><i aria-hidden="true">▤</i></article></div>
    ${referralMarkup}
    <section class="owner-dashboard-grid owner-dashboard-primary-grid"><article class="owner-chart-panel owner-sales-trend"><div class="owner-panel-heading"><div><span class="owner-panel-eyebrow">KINERJA PENJUALAN</span><h2>Tren omzet</h2><p>Nilai transaksi penjualan sebelum penyesuaian retur.</p></div><div class="owner-range-tabs" role="group" aria-label="Periode tren penjualan">${[14,30,90].map(value=>`<button type="button" data-owner-range="${value}" aria-pressed="${selectedDays===value}">${value} hari</button>`).join('')}</div></div><div class="owner-chart-total"><b>${money(salesTotal)}</b><span>${dailySales.reduce((sum,row)=>sum+row.count,0)} transaksi dalam ${selectedDays} hari</span></div>${ownerSalesTrendSvg(selectedDays,dailySales)}</article><article class="owner-chart-panel owner-top-models"><div class="owner-panel-heading"><div><span class="owner-panel-eyebrow">PRODUK UNGGULAN</span><h2>Model terlaris</h2><p>Berdasarkan unit laptop terjual pada periode ini.</p></div><span class="owner-chart-badge">TOP 5</span></div><ol class="owner-model-list">${topModelMarkup}</ol></article></section>
    <section class="owner-dashboard-grid owner-dashboard-secondary-grid"><article class="owner-chart-panel"><div class="owner-panel-heading"><div><span class="owner-panel-eyebrow">KOMPOSISI PENJUALAN</span><h2>Unit terjual per merek</h2><p>Distribusi unit laptop per merek pada periode ini.</p></div></div>${ownerBrandDonut(brandRows)}</article><article class="owner-chart-panel"><div class="owner-panel-heading"><div><span class="owner-panel-eyebrow">PERSEDIAAN CABANG</span><h2>Stok laptop per cabang</h2><p>Siap jual dibanding unit yang dipesan online.</p></div><span class="owner-chart-badge">${(readyTotal+reservedTotal).toLocaleString('id-ID')} UNIT</span></div><div class="owner-stock-legend"><span><i></i>Siap jual</span><span><i></i>Dipesan</span></div><ul class="owner-stock-list">${stockBars||'<li class="empty">Belum ada stok laptop.</li>'}</ul><div class="owner-stock-totals"><span>Siap jual <b>${readyTotal}</b></span><span>Dipesan <b>${reservedTotal}</b></span></div></article></section>
    <section class="owner-dashboard-grid owner-dashboard-bottom-grid"><article class="owner-chart-panel owner-branch-sales"><div class="owner-panel-heading"><div><span class="owner-panel-eyebrow">PERFORMA CABANG</span><h2>Penjualan hari ini</h2><p>Bandingkan transaksi dan omzet antar cabang.</p></div><button class="link-button" type="button" data-owner-reports>Lihat laporan →</button></div><div class="table-wrap"><table><thead><tr><th>CABANG</th><th>TRANSAKSI</th><th>OMZET HARI INI</th><th>PROPORSI</th></tr></thead><tbody>${branchRows}</tbody></table></div></article><article class="owner-dashboard-quick"><span class="owner-panel-eyebrow">AKSES CEPAT</span><h2>Kelola operasional</h2>${[['inventory','▤','Produk & stok'],['transfers','⇄','Mutasi stok'],['finance','Rp','Keuangan'],['reports','▥','Laporan']].filter(([key])=>rolePages().includes(key)).map(([key,icon,label])=>`<button type="button" data-go="${key}"><i>${icon}</i><b>${label}</b><span>→</span></button>`).join('')}</article></section>
    <div class="owner-dashboard-note">Arus kas bersih = kas masuk − kas keluar. Kas keluar termasuk pembelian stok dan refund, jadi angka ini bukan keuntungan bersih. Dampak keuntungan retur tetap mengikuti laporan retur dan keuangan.</div>
  </section>`;
  page.querySelectorAll('[data-owner-range]').forEach(button=>button.addEventListener('click',()=>ownerPremiumDashboard(page,Number(button.dataset.ownerRange))));
  page.querySelectorAll('[data-go]').forEach(button=>button.addEventListener('click',()=>showPage(button.dataset.go)));
  page.querySelector('[data-owner-reports]')?.addEventListener('click',()=>showPage('reports'));
}

async function centralDashboardPage(page, days = 14) {
  const requestId = state.centralAdminDashboardRequestId = (state.centralAdminDashboardRequestId || 0) + 1;
  const selectedDays = [14, 30, 90].includes(Number(days)) ? Number(days) : 14;
  const branchId = state.branchId;
  const centralId = centralBranch()?.id || branchId;
  const activeBranches = state.branches.filter(branch => branch.is_active);
  const branchIds = activeBranches.map(branch => branch.id);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  const start = new Date(today); start.setDate(start.getDate() - selectedDays + 1);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const abort = AbortSignal.timeout(15000);
  const salesPromise = branchIds.length ? fetchAllRows(supabase.from('sales')
    .select('total,branch_id,created_at')
    .in('branch_id', branchIds).gte('created_at', start.toISOString()).lt('created_at', tomorrow.toISOString())
    .order('created_at').abortSignal(abort)) : Promise.resolve([]);
  const cashPromise = branchIds.length ? fetchAllRows(supabase.from('cash_transactions')
    .select('branch_id,direction,amount,source_type,created_at').in('branch_id', branchIds)
    .gte('created_at', monthStart.toISOString()).lt('created_at', tomorrow.toISOString()).abortSignal(abort)) : Promise.resolve([]);
  const stockPromise = branchIds.length ? fetchAllRows(supabase.from('stock_items')
    .select('branch_id,status,quantity,qc_stage,products!inner(category)').in('branch_id', branchIds)
    .eq('products.category', 'Laptop')
    .in('status', ['pending_qc','repair_needed','repairing','waiting_parts','available','awaiting_qc_handover'])
    .abortSignal(abort)) : Promise.resolve([]);
  const intakePromise = fetchAllRows(supabase.from('intake_batches').select('unit_count,products!inner(category)')
    .eq('branch_id', centralId).eq('products.category', 'Laptop').gte('created_at', dayStart())
    .lt('created_at', tomorrow.toISOString()).abortSignal(abort));
  const [sales, cash, stock, intake] = await Promise.all([salesPromise, cashPromise, stockPromise, intakePromise]);
  if (!page.isConnected || state.page !== 'dashboard' || state.branchId !== branchId || state.centralAdminDashboardRequestId !== requestId) return;

  const dailySales = Array.from({ length: selectedDays }, (_, index) => {
    const date = new Date(start); date.setDate(start.getDate() + index);
    return { key: date.toLocaleDateString('sv-SE'), total: 0, count: 0 };
  });
  const dailyByKey = new Map(dailySales.map(row => [row.key, row]));
  const salesByBranch = new Map(activeBranches.map(branch => [branch.id, { name: branch.name, total: 0, count: 0 }]));
  let salesToday = 0, transactionsToday = 0;
  for (const sale of sales) {
    const created = new Date(sale.created_at);
    const day = dailyByKey.get(created.toLocaleDateString('sv-SE'));
    const total = Number(sale.total || 0);
    if (day) { day.total += total; day.count += 1; }
    if (created >= today && created < tomorrow) {
      salesToday += total; transactionsToday += 1;
      const branch = salesByBranch.get(sale.branch_id);
      if (branch) { branch.total += total; branch.count += 1; }
    }
  }
  const visibleCash = cash.filter(row => !isManualExpenseHiddenFromRole(row));
  const cashIn = visibleCash.filter(row => row.direction === 'income').reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const cashOut = visibleCash.filter(row => row.direction === 'expense').reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const qty = rows => rows.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const centralStock = stock.filter(row => row.branch_id === centralId);
  const firstCheck = qty(centralStock.filter(row => row.status === 'pending_qc' && row.qc_stage !== 'final'));
  const inRepair = qty(centralStock.filter(row => ['repair_needed','repairing','waiting_parts'].includes(row.status)));
  const finalCheck = qty(centralStock.filter(row => row.status === 'awaiting_qc_handover' || (row.status === 'pending_qc' && row.qc_stage === 'final')));
  const centralReady = qty(centralStock.filter(row => row.status === 'available'));
  const readyTotal = qty(stock.filter(row => row.status === 'available'));
  const processRows = [
    ['Cek unit masuk', firstCheck, 'qc_workflow'],
    ['Perbaikan / tambah part', inRepair, 'qc_workflow'],
    ['Perlu cek akhir', finalCheck, 'qc_workflow'],
    ['Siap didistribusikan dari Pusat', centralReady, 'inventory'],
  ];
  const processMax = Math.max(1, ...processRows.map(([, value]) => value));
  const processMarkup = processRows.map(([label, value, target]) => `<button class="central-process-row" type="button" data-central-go="${target}"><span>${esc(label)}</span><i><em style="width:${Math.max(value ? 3 : 0, value / processMax * 100)}%"></em></i><b>${value.toLocaleString('id-ID')}</b></button>`).join('');
  const sortedBranches = [...salesByBranch.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'id')).slice(0, 6);
  const branchMax = Math.max(1, ...sortedBranches.map(row => row.total));
  const branchSalesMarkup = sortedBranches.map((row, index) => `<div class="central-sales-branch-row"><span class="central-sales-rank">${String(index + 1).padStart(2, '0')}</span><div class="central-sales-branch-main"><div><b>${esc(row.name)}</b><small>${row.count} transaksi</small></div><i><em style="width:${Math.max(row.total ? 3 : 0, row.total / branchMax * 100)}%"></em></i></div><strong>${money(row.total)}</strong></div>`).join('');
  const periodTotal = dailySales.reduce((sum, row) => sum + row.total, 0);
  const rangeLabel = `${start.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} – ${today.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}`;

  page.innerHTML = `<section class="owner-dashboard central-admin-dashboard">
    <header class="owner-dashboard-hero"><div><span class="owner-dashboard-kicker">DIGITAL LAPTOP JOMBANG · PUSAT</span><h1>Ringkasan Admin Pusat</h1><p>Angka penjualan dan kas seluruh cabang, serta antrean unit yang perlu ditangani di Pusat.</p></div><div class="owner-dashboard-date"><span>PERIODE GRAFIK</span><b>${rangeLabel}</b></div></header>
    <div class="owner-kpi-grid"><article class="owner-kpi owner-kpi-primary"><span>Omzet semua cabang hari ini</span><b>${money(salesToday)}</b><small>${transactionsToday} transaksi · sesuai nilai nota</small><i aria-hidden="true">↗</i></article><article class="owner-kpi"><span>Unit laptop masuk hari ini</span><b>${intake.reduce((sum, row) => sum + Number(row.unit_count || 0), 0).toLocaleString('id-ID')} <small>unit</small></b><small>Penerimaan di Cabang Pusat</small><i aria-hidden="true">↓</i></article><article class="owner-kpi"><span>Arus kas bersih bulan ini</span><b>${money(cashIn - cashOut)}</b><small>Masuk ${money(cashIn)} · keluar ${money(cashOut)} · termasuk belanja stok & refund</small><i aria-hidden="true">Rp</i></article><article class="owner-kpi"><span>Stok laptop siap jual</span><b>${readyTotal.toLocaleString('id-ID')} <small>unit</small></b><small>Seluruh cabang aktif</small><i aria-hidden="true">▤</i></article></div>
    <section class="owner-dashboard-grid owner-dashboard-primary-grid"><article class="owner-chart-panel owner-sales-trend"><div class="owner-panel-heading"><div><span class="owner-panel-eyebrow">PENJUALAN SEMUA CABANG</span><h2>Tren omzet</h2><p>Nilai nota penjualan; laba retur dicatat pada laporan retur.</p></div><div class="owner-range-tabs" role="group" aria-label="Periode grafik penjualan">${[14,30,90].map(value => `<button type="button" data-central-range="${value}" aria-pressed="${selectedDays === value}">${value} hari</button>`).join('')}</div></div><div class="owner-chart-total"><b>${money(periodTotal)}</b><span>${dailySales.reduce((sum, row) => sum + row.count, 0)} transaksi</span></div>${ownerSalesTrendSvg(selectedDays, dailySales)}</article><article class="owner-chart-panel central-admin-branch-sales"><div class="owner-panel-heading"><div><span class="owner-panel-eyebrow">PERBANDINGAN CABANG</span><h2>Penjualan hari ini</h2><p>Cabang dengan omzet tertinggi hari ini.</p></div><button type="button" class="link-button" data-central-reports>Laporan →</button></div><div class="central-sales-branch-list">${branchSalesMarkup || '<div class="empty">Belum ada transaksi hari ini.</div>'}</div></article></section>
    <section class="owner-dashboard-grid owner-dashboard-secondary-grid"><article class="owner-chart-panel central-process-panel"><div class="owner-panel-heading"><div><span class="owner-panel-eyebrow">ANTREAN CABANG PUSAT</span><h2>Proses laptop</h2><p>Jumlah unit per tahap, tidak termasuk sparepart.</p></div><button type="button" class="link-button" data-central-process>Kelola unit →</button></div><div class="central-process-list">${processMarkup}</div></article>${branchStockSection}</section>
    <div class="owner-dashboard-note">Ringkasan kas Admin Pusat mencakup penjualan, pembayaran stok, dan refund yang tercatat. Gaji, bonus, dan pengeluaran manual dikelola Pemilik serta diringkas untuk Investor.</div>
    <div class="central-dashboard-actions"><button type="button" class="btn primary" data-central-transfer>Kirim mutasi ke cabang</button><button type="button" class="btn" data-central-return>Lihat laporan return</button></div>
  </section>`;
  const allReadyStock = stock.filter(row => row.status === 'available' && Number(row.quantity || 0) > 0);
  showOwnerBranchStock(page.querySelector('[data-owner-branch-stock]'), allReadyStock);
  page.querySelectorAll('[data-central-range]').forEach(button => button.addEventListener('click', () => centralDashboardPage(page, Number(button.dataset.centralRange))));
  page.querySelectorAll('[data-central-go]').forEach(button => button.addEventListener('click', () => showPage(button.dataset.centralGo)));
  page.querySelector('[data-central-reports]')?.addEventListener('click', () => showPage('reports'));
  page.querySelector('[data-central-process]')?.addEventListener('click', () => showPage('qc_workflow'));
  page.querySelector('[data-central-transfer]')?.addEventListener('click', transferModal);
  page.querySelector('[data-central-return]')?.addEventListener('click', () => showPage('return_reports'));
}

async function dashboardPage(page) {
  if (state.profile.role === 'owner') return ownerPremiumDashboard(page);
  if (canIntake()) return centralDashboardPage(page);
  let stockQuery = supabase.from('stock_items').select('quantity').eq('branch_id', state.branchId).eq('status', 'available');
  let laptopStockQuery = supabase.from('stock_items').select('quantity,products!inner(brand,category)').eq('branch_id', state.branchId).eq('status', 'available').eq('products.category', 'Laptop');
  let serviceQuery = supabase.from('service_tickets').select('id,status,ticket_number,device_name').eq('branch_id', state.branchId).not('status', 'in', '(handed_over,cancelled)');
  const ownerView = state.profile.role === 'owner';
  let salesQuery = supabase.from('sales').select('total,branch_id,receipt_number,branches(name)').gte('created_at', dayStart());
  if (!ownerView) salesQuery = salesQuery.eq('branch_id', state.branchId);
  let recentSalesQuery = supabase.from('sales').select('receipt_number,customer_name,total,created_at,branch_id,branches(name)').order('created_at', { ascending: false }).limit(ownerView ? 12 : 4);
  if (!ownerView) recentSalesQuery = recentSalesQuery.eq('branch_id', state.branchId);
  const dashboardMonthStart=new Date();dashboardMonthStart.setDate(1);dashboardMonthStart.setHours(0,0,0,0);
  let ownerCashQuery=supabase.from('cash_transactions').select('branch_id,direction,amount,branches(name)').gte('created_at',dashboardMonthStart.toISOString());
  if(!ownerView)ownerCashQuery=ownerCashQuery.eq('branch_id',state.branchId);
  const [stock, laptopStock, services, sales, recentServices, recentSales, inventoryData, ownerCash] = await Promise.all([
    fetchAllRows(stockQuery), fetchAllRows(laptopStockQuery), fetchAllRows(serviceQuery), fetchAllRows(salesQuery),
    supabase.from('service_tickets').select('ticket_number,customer_name,device_name,status,created_at').eq('branch_id', state.branchId).order('created_at', { ascending: false }).limit(4),
    recentSalesQuery,
    fetchInventory(),
    ownerView?fetchAllRows(ownerCashQuery):Promise.resolve([]),
  ]);
  const unitCount = stock.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const activeServices = services.length;
  const salesTotal = sales.reduce((sum, row) => sum + Number(row.total || 0), 0);
  const branchSales = new Map();
  sales.forEach((row) => { const id = row.branch_id; const item = branchSales.get(id) || { name: row.branches?.name || branchName(id), total: 0, count: 0 }; item.total += Number(row.total || 0); item.count += 1; branchSales.set(id, item); });
  const ownerFinanceTotals=new Map(state.branches.map(branch=>[branch.id,{name:branch.name,income:0,expense:0,count:0}]));
  ownerCash.forEach(entry=>{const row=ownerFinanceTotals.get(entry.branch_id)||{name:entry.branches?.name||branchName(entry.branch_id),income:0,expense:0,count:0};row[entry.direction]+=Number(entry.amount||0);row.count++;ownerFinanceTotals.set(entry.branch_id,row);});
  const ownerFinanceIncome=[...ownerFinanceTotals.values()].reduce((sum,row)=>sum+row.income,0),ownerFinanceExpense=[...ownerFinanceTotals.values()].reduce((sum,row)=>sum+row.expense,0);
  const readyCount = services.filter((row) => row.status === 'ready').length || 0;
  const laptopBrandCounts = new Map();
  laptopStock.forEach((row) => { const brand = row.products?.brand || 'Lainnya'; laptopBrandCounts.set(brand, (laptopBrandCounts.get(brand) || 0) + Number(row.quantity || 0)); });
  const laptopUnitCount = [...laptopBrandCounts.values()].reduce((sum,value) => sum+value,0);
  const finderStock = new Map();
  inventoryData.stock.forEach((item) => { const rows = finderStock.get(item.product_id) || []; rows.push(item); finderStock.set(item.product_id, rows); });
  const finderProducts = inventoryData.products.filter((product) => !product.archived_at).map((product) => {
    const rows = finderStock.get(product.id) || [];
    const available = rows.filter((item) => item.status === 'available').reduce((sum,item) => sum + Number(item.quantity || 0), 0);
    const searchableCodes = rows.flatMap((item) => [item.barcode, item.supplier_barcode, item.serial_number]).filter(Boolean).join(' ');
    return { ...product, available, searchableCodes };
  });
  const laptopBrandRows = [...laptopBrandCounts.entries()].sort((a,b) => b[1]-a[1]).slice(0,6).map(([brand,count]) => `<div class="brand-stock-row"><span>${esc(brand)}</span><b>${count}<small> unit</small></b></div>`).join('');
  const recent = [
    ...(recentSales.data || []).map((row) => ({ date: row.created_at, icon: '▣', title: `Penjualan · ${row.receipt_number}${ownerView ? ` · ${row.branches?.name || branchName(row.branch_id)}` : ''}`, detail: `${row.customer_name || 'Pelanggan'} · ${money(row.total)}` })),
    ...(recentServices.data || []).map((row) => ({ date: row.created_at, icon: '⌁', title: `Servis · ${row.ticket_number}`, detail: `${row.customer_name} · ${statusText[row.status]}` })),
  ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 6);
  const ownerBranchSales = ownerView ? `<section class="panel table-panel owner-branch-sales"><div class="panel-head"><div><div class="panel-title">Penjualan hari ini per cabang</div><div class="panel-sub">Omzet dan jumlah transaksi semua cabang · ${new Date().toLocaleDateString('id-ID')}</div></div><span class="insight-tag">${state.branches.length} CABANG</span></div><div class="table-wrap"><table><thead><tr><th>CABANG</th><th>TRANSAKSI</th><th>PENJUALAN HARI INI</th></tr></thead><tbody>${state.branches.map((branch) => { const item = branchSales.get(branch.id) || { total: 0, count: 0 }; return `<tr><td class="product-name">${esc(branch.name)}</td><td>${item.count}</td><td><b>${money(item.total)}</b></td></tr>`; }).join('')}<tr class="owner-sales-total"><td class="product-name">TOTAL SEMUA CABANG</td><td>${sales.length}</td><td><b>${money(salesTotal)}</b></td></tr></tbody></table></div></section>` : '';
  const ownerFinanceSection=ownerView?`<section class="panel table-panel owner-finance-overview"><div class="panel-head"><div><div class="panel-title">Keuangan bulan ini · semua cabang</div><div class="panel-sub">Kas yang benar-benar masuk dan keluar pada ${dashboardMonthStart.toLocaleDateString('id-ID',{month:'long',year:'numeric'})}.</div></div><button type="button" class="btn" data-owner-finance-open="all">Lihat rincian keuangan</button></div><div class="owner-finance-totals"><div><span>Kas masuk</span><b>${money(ownerFinanceIncome)}</b></div><div><span>Kas keluar</span><b>${money(ownerFinanceExpense)}</b></div><div><span>Kas bersih</span><b>${money(ownerFinanceIncome-ownerFinanceExpense)}</b></div></div><div class="table-wrap"><table><thead><tr><th>CABANG</th><th>JUMLAH TRANSAKSI</th><th>KAS MASUK</th><th>KAS KELUAR</th><th>BERSIH</th><th>DETAIL</th></tr></thead><tbody>${[...ownerFinanceTotals.entries()].map(([id,row])=>`<tr><td class="product-name">${esc(row.name)}</td><td>${row.count}</td><td>${money(row.income)}</td><td>${money(row.expense)}</td><td><b>${money(row.income-row.expense)}</b></td><td><button type="button" class="small-btn" data-owner-finance-open="${id}">Lihat transaksi</button></td></tr>`).join('')}<tr class="owner-sales-total"><td class="product-name">TOTAL SEMUA CABANG</td><td>${ownerCash.length}</td><td>${money(ownerFinanceIncome)}</td><td>${money(ownerFinanceExpense)}</td><td><b>${money(ownerFinanceIncome-ownerFinanceExpense)}</b></td><td><button type="button" class="small-btn" data-owner-finance-open="all">Semua transaksi</button></td></tr></tbody></table></div></section>`:'';
  page.innerHTML = `<div class="page-head dashboard-slogan"><div><h1>Laptop pilihan untuk <em>kerja, belajar,</em> dan berkarya setiap hari.</h1></div>${state.profile.role === 'operator' ? '<button class="btn primary" data-go="cashier">＋ Transaksi baru</button>' : ''}</div>
    <section class="panel dashboard-finder"><div class="finder-controls"><input id="finder-search" type="search" placeholder="Cari produk, merek, SKU, barcode, atau nomor seri…" aria-label="Cari produk, merek, SKU, barcode, atau nomor seri" /></div><div id="finder-results" aria-live="polite"></div></section>
        <div class="cards"><button type="button" class="card dashboard-summary-button" data-dashboard-card="sales"><span class="card-label">${ownerView ? 'Penjualan semua cabang' : 'Penjualan hari ini'}<span class="card-icon">↗</span></span><span class="card-value">${money(salesTotal)}</span><span class="card-sub">${ownerView ? 'Akumulasi cabang hari ini' : 'Data transaksi tersimpan'}</span></button><button type="button" class="card dashboard-summary-button" data-dashboard-card="stock"><span class="card-label">Total unit siap jual<span class="card-icon">▤</span></span><span class="card-value">${unitCount} <small style="font-size:11px;font-weight:500">unit</small></span><span class="card-sub">${laptopUnitCount} laptop · ${esc(branchName(state.branchId))}</span></button><button type="button" class="card dashboard-summary-button" data-dashboard-card="service"><span class="card-label">Servis berjalan<span class="card-icon">⌁</span></span><span class="card-value">${activeServices}</span><span class="card-sub">${readyCount} siap diserahkan</span></button><button type="button" class="card dashboard-summary-button" data-dashboard-card="branches"><span class="card-label">Jumlah cabang<span class="card-icon">⌂</span></span><span class="card-value">${state.branches.length}</span><span class="card-sub">Terhubung ke database pusat</span></button></div>
    ${canSelectBranches() ? branchStockSection : ''}
    ${ownerBranchSales}
    ${ownerFinanceSection}
    <div class="dashboard-insights">${bestSellingSection}<section class="panel insight-panel"><div class="panel-head"><div><div class="panel-title">Stok laptop</div><div class="panel-sub">Unit siap dijual di ${esc(branchName(state.branchId))}</div></div><button class="link-button" data-go="inventory">Lihat stok →</button></div><div class="laptop-stock-total"><strong>${laptopUnitCount.toLocaleString('id-ID')}</strong><span>unit tersedia</span></div><div class="brand-stock-list">${laptopBrandRows || '<div class="empty"><b>Belum ada laptop siap jual</b>Unit laptop akan dihitung setelah lolos QC.</div>'}</div></section></div>
    <div class="grid"><section class="panel"><div class="panel-head"><div><div class="panel-title">Aktivitas terbaru</div><div class="panel-sub">Transaksi dan tiket servis cabang ini</div></div></div>${recent.length ? `<div class="table-wrap"><table><thead><tr><th>AKTIVITAS</th><th>DETAIL</th><th>WAKTU</th></tr></thead><tbody>${recent.map((row) => `<tr><td class="product-name">${esc(row.title)}</td><td>${esc(row.detail)}</td><td>${new Date(row.date).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><b>Belum ada aktivitas</b>Transaksi dan servis baru akan muncul di sini.</div>'}</section><section class="panel"><div class="panel-head"><div><div class="panel-title">Akses cepat</div><div class="panel-sub">${state.profile.role === 'owner' ? 'Pemantauan dan pengelolaan toko' : 'Pekerjaan sehari-hari'}</div></div></div><div class="quick-links">${(state.profile.role === 'owner' ? [['receiving','▤','Penerimaan & barcode','Buat batch dan cetak label unit'],['inventory','▧','Produk & stok','Pantau stok semua cabang'],['finance','Rp','Keuangan','Lihat pemasukan dan pengeluaran']] : [['receiving','▤','Penerimaan & barcode','Buat batch dan cetak label unit'],['inventory','▧','Produk & stok','Kelola stok cabang'],['cashier','▣','Buka kasir','Catat penjualan dan pembayaran'],['service','⌁','Servis pelanggan','Buat tiket dan foto kondisi']]).filter(([key]) => rolePages().includes(key)).map(([key,icon,label,description]) => `<button class="quick-link" data-go="${key}"><span>${icon}</span><div><b>${label}</b><small>${description}</small></div><span>→</span></button>`).join('')}</div></section></div>`;
  if (canManage()) page.insertAdjacentHTML('beforeend', ownerReferralSection);
  showOwnerBranchStock(page.querySelector('[data-owner-branch-stock]'));
  showOwnerReferrals(page.querySelector('[data-owner-referrals]'));
  showBestSellingProducts(page.querySelector('[data-best-selling]'));
  page.querySelector('[data-dashboard-card="sales"]').addEventListener('click', () => {
    if (ownerView) {
      page.querySelector('.owner-branch-sales').scrollIntoView({ block: 'start' });
      return;
    }
    openDashboardDetails('Penjualan hari ini', sales, (row) => `${esc(row.receipt_number)} · ${money(row.total)}`);
  });
  page.querySelectorAll('[data-owner-finance-open]').forEach(button=>button.addEventListener('click',()=>{
    state.financeBranch=button.dataset.ownerFinanceOpen;state.financeView={name:'cash',direction:'all'};showPage('finance');
  }));
  page.querySelector('[data-dashboard-card="stock"]').addEventListener('click', () => {
    state.inventorySearchQuery = '';
    state.inventoryFilters = { 'inventory-stock': 'available' };
    showPage('inventory');
  });
  page.querySelector('[data-dashboard-card="service"]').addEventListener('click', () =>
    openDashboardDetails('Servis berjalan', services, (row) =>
      `${esc(row.ticket_number)} · ${esc(row.device_name)} · ${esc(statusText[row.status] || row.status)}`));
  page.querySelector('[data-dashboard-card="branches"]').addEventListener('click', () => {
    if (ownerView) return showPage('branches');
    openDashboardDetails('Cabang yang dapat diakses', state.branches, (branch) => esc(branch.name));
  });

  function openDashboardDetails(title, rows, label) {
    const body = rows.length
      ? `<ul class="dashboard-detail-list">${rows.map((row) => `<li>${label(row)}</li>`).join('')}</ul>`
      : '<div class="empty">Belum ada data.</div>';
    openModal(title, esc(branchName(state.branchId)), body, null);
  }
  const finderSearch = page.querySelector('#finder-search');
  const finderResults = page.querySelector('#finder-results');
  finderSearch.addEventListener('input', () => {
    const query = finderSearch.value.trim().toLocaleLowerCase('id');
    if (!query) {
      finderResults.replaceChildren();
      return;
    }
    const matches = finderProducts.filter((product) =>
      [product.name, product.brand, product.model, product.sku, product.searchableCodes].join(' ').toLocaleLowerCase('id').includes(query)
    );
    finderResults.innerHTML = matches.slice(0, 5).map((product) => `<button class="finder-result" type="button" data-finder-product="${esc(product.id)}"><span class="finder-photo">${product.image_path ? `<img loading="lazy" src="${esc(productImageUrl(product.image_path))}" alt="" />` : 'DL'}</span><span class="finder-product"><b>${esc(product.name)}</b><small>${esc(product.sku)}</small></span><span class="finder-availability"><b>${product.available}</b><small>unit tersedia</small></span><span class="finder-price">${money(product.retail_price)}</span><span class="finder-open">Buka →</span></button>`).join('') || '<div class="empty">Produk tidak ditemukan.</div>';
    if (matches.length > 5) finderResults.insertAdjacentHTML('beforeend', '<div class="finder-footer"><button class="link-button" type="button" data-finder-all>Lihat semua hasil →</button></div>');
  });
  finderResults.addEventListener('click', (event) => {
    const button = event.target.closest('[data-finder-product], [data-finder-all]');
    if (!button) return;
    const product = finderProducts.find((item) => item.id === button.dataset.finderProduct);
    state.inventorySearchQuery = product?.sku || finderSearch.value.trim();
    state.inventoryFilters = { 'inventory-stock': 'all' };
    showPage('inventory');
  });
  page.querySelectorAll('[data-go]').forEach((button) => button.addEventListener('click', () => showPage(button.dataset.go)));
}

function qcTrackingStatus(item) {
  if (item.status === 'pending_qc') {
    if (item.qc_started_at && (!item.qc_at || new Date(item.qc_started_at) > new Date(item.qc_at))) return 'checking';
    return item.qc_stage === 'final' ? 'pending_final_qc' : 'pending_qc';
  }
  return item.status;
}
const qcTrackingLabels = {
  awaiting_qc_handover: 'Menunggu cek akhir Admin Pusat',
  pending_qc: 'Belum diperiksa', checking: 'Sedang diperiksa', pending_final_qc: 'Menunggu QC akhir',
  available: 'Lolos QC / tersedia', repair_needed: 'Perlu perbaikan', repairing: 'Sedang diperbaiki',
  waiting_parts: 'Menunggu sparepart', not_sellable: 'Karantina / retur', scrap: 'Rusak parah / scrap',
  sold: 'Terjual', transferred: 'Dalam mutasi', withdrawn: 'Dikeluarkan lewat koreksi',
  reserved_online: 'Dipesan online', used_for_service: 'Terpakai servis',
};

async function beginStockQc(item) {
  if (!item) return;
  const pageName = state.page, branchId = state.branchId;
  try {
    if (!canAdminQc()) checkError(await supabase.rpc('start_stock_qc', {_stock_item_id: item.id}));
    if (state.page !== pageName || state.branchId !== branchId) return;
    if (!canAdminQc()) await showPage(pageName);
    if (state.page === pageName && state.branchId === branchId) await stockQcModal(await fetchQcUnit(item.id));
  } catch (error) { toast(error.message || 'Pemeriksaan belum bisa dimulai.', true); }
}

async function fetchQcUnit(id) {
  return checkError(await supabase.from('stock_items').select('*,products(name,sku,category,specifications),intake_batches(invoice_number,product_id,products(sku)),stock_repairs(id,status,issue,resolution,labor_cost,updated_at,stock_repair_parts(id,product_name,quantity,cost,external_supplier,paid_at))')
    .eq('organization_id', state.organization.id).eq('id', id).single());
}

async function openQcUnitDetail(id) {
  try {
    const item = await fetchQcUnit(id);
    const repairs = item.stock_repairs || [];
    const extra = repairs.reduce((sum, job) => sum + Number(job.labor_cost || 0) + (job.stock_repair_parts || []).reduce((n, part) => n + Number(part.cost || 0),0),0);
    openModal('Detail unit Â· ' + esc(item.barcode), esc(item.products?.name || 'Barang'),
      `<dl class="finance-detail-totals"><div><dt>Barcode</dt><dd>${esc(item.barcode)}</dd></div><div><dt>Serial</dt><dd>${esc(item.serial_number || '-')}</dd></div>
      <div><dt>Kode penerimaan</dt><dd>${esc(item.intake_batch_id?.slice(0,8).toUpperCase() || '-')}</dd></div><div><dt>Lokasi</dt><dd>${esc(branchName(item.branch_id))}</dd></div>
      <div><dt>Status</dt><dd>${esc(qcTrackingLabels[qcTrackingStatus(item)] || stockStatusText[item.status] || item.status)}</dd></div>
      <div><dt>Modal beli</dt><dd>${money(item.acquisition_cost)}</dd></div><div><dt>Sparepart / jasa melekat</dt><dd>${money(extra)}</dd></div>
      <div><dt>Total modal unit</dt><dd>${money(Number(item.acquisition_cost || 0) + extra)}</dd></div></dl>
      <p>Catatan QC: ${esc(item.qc_notes || 'Belum ada hasil pemeriksaan.')}</p>
      ${repairs.map(job => `<section class="notice"><b>${esc(job.issue || 'Pekerjaan repair')}</b><p>${esc(job.resolution || '-')}</p><div>Status pekerjaan: ${esc(job.status)}</div>
      ${(job.stock_repair_parts || []).map(part => `<div>${esc(part.product_name)} Ã— ${Number(part.quantity)} Â· ${money(part.cost)} Â· ${esc(part.external_supplier || 'Stok Pusat')}${part.external_supplier ? part.paid_at ? ' Â· Sudah dibayar' : ' Â· Belum dibayar' : ''}</div>`).join('')}<div>Jasa: ${money(job.labor_cost)}</div></section>`).join('')}`, null);
  } catch (error) { toast(error.message || 'Detail unit belum dapat dimuat.',true); }
}

function bindQcUnitDetails(page) {
  page.querySelectorAll('[data-qc-unit-detail]').forEach(button => button.addEventListener('click', () => openQcUnitDetail(button.dataset.qcUnitDetail)));
}

function scrapQcUnitModal(id) {
  openModal('Pindahkan laptop ke gudang scrap', 'Unit tidak lagi tersedia untuk penjualan atau mutasi. Data unit, modal, dan riwayat perbaikan tetap tersimpan.',
    '<div class="field"><label>Alasan dan kondisi unit</label><textarea name="reason" required minlength="5" maxlength="2000"></textarea></div>', async form => {
      checkError(await supabase.rpc('scrap_qc_unit', {_unit_id: id,_reason: String(form.get('reason') || '').trim()}));
      toast('Laptop dipindahkan ke Gudang Scrap.'); await showPage('scrap_warehouse');
    }, 'Pindahkan ke gudang scrap');
}

async function adminStockWorkflowPage(page, stage) {
  if (!canAdminQc()) throw new Error('Penerimaan, pemeriksaan, dan repair stok hanya untuk Admin Pusat dan Pemilik di Cabang Pusat.');
  if (stage === 'qc_new') state.qcWizardBatch = localStorage.getItem(qcWizardStorageKey()) || '';
  const branchId = state.branchId;
  const [units, jobs, archivedUnits] = await Promise.all([
    fetchAllRows(supabase.from('stock_items').select('id,barcode,serial_number,supplier,supplier_barcode,created_at,intake_batch_id,status,qc_stage,qc_at,qc_started_at,qc_notes,acquisition_cost,test_archived_at,products(name,sku,category)').eq('branch_id',branchId).order('created_at')),
    fetchAllRows(supabase.from('stock_repairs').select('id,stock_item_id,issue,status,resolution,labor_cost,updated_at,stock_repair_parts(id,product_name,quantity,cost,external_supplier,paid_at,labor_recorded_at)').eq('branch_id',branchId).order('updated_at',{ascending:false})),
    fetchAllRows(supabase.from('qc_test_archive_log').select('id').eq('branch_id',branchId)),
  ]);
  if (!page.isConnected || state.branchId !== branchId) return;
  const stages = {qc_new:['Periksa laptop masuk',['pending_qc','awaiting_qc_handover']],qc_parts:['Unit perlu part',['waiting_parts','repair_needed','repairing']],qc_repair:['Perbaikan unit',['repairing']],qc_service:['Perbaikan unit',['waiting_parts','repair_needed','repairing']],qc_scrap:['Scrap / kanibal',['scrap','not_sellable']],qc_dispatch:['Unit perlu cek akhir',['awaiting_qc_handover']]};
  const [title,statuses] = stages[stage];
  const hasRepairInput = unit => jobs.filter(job=>job.stock_item_id===unit.id).some(job=>(job.stock_repair_parts||[]).some(part=>Boolean(part.labor_recorded_at) || Number(part.labor_cost||0)>0 || Number(job.labor_cost||0)>0));
  const wizardUnits = stage==='qc_new' && state.qcWizardBatch ? units.filter(unit=>unit.intake_batch_id===state.qcWizardBatch && !unit.test_archived_at) : [];
  const wizardCounts = wizardUnits.reduce((counts,unit)=>{counts[unit.status]=(counts[unit.status]||0)+1;return counts;},{});
  const wizardWaitingAdmin = (wizardCounts.awaiting_qc_handover||0)+(wizardUnits.filter(unit=>unit.status==='pending_qc'&&unit.qc_stage==='final').length);
  const wizardFinalQc = wizardUnits.filter(unit=>unit.status==='pending_qc'&&unit.qc_stage==='final').length;
  const wizardWaitingService = (wizardCounts.waiting_parts||0)+(wizardCounts.repair_needed||0)+(wizardCounts.repairing||0);
  const wizardWaitingQc = wizardUnits.filter(unit=>unit.status==='pending_qc'&&unit.qc_stage!=='final').length;
  const wizardReady = wizardCounts.available||0;
  const wizardComplete = wizardUnits.length>0 && wizardWaitingQc===0 && wizardWaitingService===0 && wizardWaitingAdmin===0;
  const rows = units.filter(unit => String(unit.products?.category || '').toLowerCase()==='laptop' && statuses.includes(unit.status) && !unit.test_archived_at && (stage==='qc_new'&&state.qcWizardBatch ? unit.intake_batch_id===state.qcWizardBatch : true) && (stage==='qc_parts' ? !hasRepairInput(unit) : stage==='qc_repair' ? hasRepairInput(unit) : true));
  const activeLaptopUnits = units.filter(unit => String(unit.products?.category || '').toLowerCase() === 'laptop' && !unit.test_archived_at);
  const tabCounts = {
    qc_new: activeLaptopUnits.filter(unit => ['pending_qc', 'awaiting_qc_handover'].includes(unit.status)).length,
    qc_service: activeLaptopUnits.filter(unit => ['waiting_parts', 'repair_needed', 'repairing'].includes(unit.status)).length,
    qc_archive: archivedUnits.length,
  };
  const jobFor = unit => jobs.find(job => job.stock_item_id===unit.id && ['repair_needed','repairing','waiting_parts','pending_final_qc'].includes(job.status));
  const messages = {
    qc_new:'Periksa setiap barcode, pilih model laptop, catat kondisi dan modal beli. Unit normal langsung masuk stok siap jual/mutasi; unit bermasalah lanjut ke Perbaikan unit.',
    qc_parts:'Unit yang memerlukan sparepart atau tindakan perbaikan. Admin Pusat mencatat part dan biaya di sini, lalu menyelesaikan pekerjaannya.',
    qc_repair:'Selesaikan perbaikan dan uji fungsi akhir. Unit yang lolos langsung masuk stok siap jual atau siap mutasi.',
    qc_service:'Admin Pusat menangani semua unit bermasalah di sini. Catat part dan biaya jasa, kerjakan perbaikan, lalu masukkan unit yang lolos uji fungsi ke stok.',
    qc_scrap:'Unit ini tidak dapat dijual atau dimutasi. Riwayat dan modal dipertahankan. Pembongkaran part menjadi stok baru belum dilakukan otomatis.',
    qc_dispatch:'Unit dari alur sebelumnya masih menunggu keputusan Admin. Periksa unit dan barcode sebelum memasukkannya ke stok.',
  };
  const workflowActions = `${['qc_parts','qc_repair','qc_service'].includes(stage) ? '<button type="button" class="btn" id="tech-parts-stock">Lihat stok sparepart Pusat</button>' : ''}${['qc_parts','qc_repair','qc_service'].includes(stage) ? '<button type="button" class="btn" id="open-scrap-warehouse">Gudang Scrap Laptop</button>' : ''}`;
  page.innerHTML = `${header(title,messages[stage],workflowActions)}
    ${stage==='qc_new'&&state.qcWizardBatch ? `<section class="notice" style="margin:0 0 14px"><b>Alur penerimaan ${esc(state.qcWizardBatch.slice(0,8).toUpperCase())}</b><div class="field-hint">Perlu dicek: ${wizardWaitingQc} · Perlu perbaikan: ${wizardWaitingService} · Perlu cek akhir: ${wizardWaitingAdmin} · Siap jual/mutasi: ${wizardReady}</div><div class="field-hint">${wizardComplete?'Semua unit pada batch ini sudah selesai diproses.':'Admin Pusat memeriksa setiap unit, mengerjakan perbaikan bila diperlukan, lalu menentukan unit yang masuk stok.'}</div><div class="actions-cell" style="margin-top:8px">${wizardFinalQc?'<button type="button" class="small-btn" data-wizard-final-qc>Periksa unit tersisa</button>':''}${wizardCounts.awaiting_qc_handover?'<button type="button" class="small-btn" data-wizard-handover>Periksa unit dari alur lama</button>':''}<button type="button" class="small-btn" data-wizard-close>Tutup ringkasan</button></div></section>` : ''}
    <div class="cards"><article class="card"><div class="card-label">Unit pada tahap ini</div><div class="card-value" data-tech-stage-count>${rows.length}</div><div class="card-sub">${esc(branchName(branchId))}</div></article></div>
    ${['qc_new','qc_parts','qc_repair','qc_service'].includes(stage) ? activityDateFilterMarkup() : ''}
    <section class="panel table-panel admin-unit-table-panel"><div class="panel-head"><div><div class="panel-title">Daftar unit</div><div class="panel-sub">Pilih satu unit untuk memeriksa atau mengerjakannya.</div></div><input type="search" class="search" id="tech-unit-search" placeholder="Cari barcode atau model" aria-label="Cari unit berdasarkan barcode atau model" /></div>
    <div class="table-wrap"><table><thead><tr><th class="admin-unit-index-heading">NO.</th><th>BARCODE / DETAIL</th><th>STATUS / CATATAN</th><th>MODAL UNIT</th><th>AKSI</th></tr></thead><tbody>
    ${rows.map((unit,index) => {
      const job = jobFor(unit), parts=(job?.stock_repair_parts || []), cost=jobs.filter(j=>j.stock_item_id===unit.id).reduce((n,j)=>n+Number(j.labor_cost || 0)+(j.stock_repair_parts || []).reduce((m,p)=>m+Number(p.cost || 0),0),0);
      const receivedDate = unit.created_at ? new Date(unit.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : 'Tanggal tidak tersedia';
      const activityDate = stage==='qc_new' ? unit.created_at : job?.updated_at || unit.created_at;
      const intakeDetails = stage === 'qc_new' ? `<div class="field-hint">Supplier: ${esc(unit.supplier || 'Tidak tercatat')}</div><div class="field-hint">Diterima: ${esc(receivedDate)}</div>` : '';
      const serviceActions = job ? `<button type="button" class="small-btn primary" data-tech-work="${job.id}">Kerjakan Unit</button><button type="button" class="small-btn danger" data-tech-scrap="${unit.id}">Pindahkan ke gudang scrap</button>` : 'Pekerjaan perbaikan tidak ditemukan. Buka detail unit untuk memeriksa riwayat.';
      const actions = stage==='qc_new' && unit.status==='awaiting_qc_handover' ? `<button type="button" class="small-btn primary" data-legacy-qc-accept="${unit.id}">Cek akhir & masukkan stok</button><button type="button" class="small-btn danger" data-archive-test="${unit.id}">Arsip uji coba</button>`
        : stage==='qc_new' ? `<button type="button" class="small-btn primary" data-tech-check="${unit.id}">Periksa unit</button><button type="button" class="small-btn danger" data-archive-test="${unit.id}">Arsip uji coba</button>`
        : stage==='qc_service' ? serviceActions
        : ['qc_parts','qc_repair'].includes(stage) && job ? serviceActions
        : ['qc_parts','qc_repair'].includes(stage) ? 'Pekerjaan repair tidak ditemukan. Buka detail unit untuk memeriksa riwayat.' : stage==='qc_dispatch' ? 'Menunggu scan penerimaan fisik Admin Pusat' : 'Tidak dapat dijual';
      return `<tr data-tech-date="${esc(activityDate)}" data-tech-search="${esc([unit.barcode,unit.intake_batch_id,unit.serial_number,unit.supplier,unit.products?.name,unit.products?.sku].join(' ').toLowerCase())}"><td class="admin-unit-index" data-label="No.">${String(index+1).padStart(2,'0')}</td><td data-label="Barcode / unit"><button type="button" class="link-button" data-qc-unit-detail="${unit.id}">${esc(unit.barcode)} · Detail</button><div>${esc(unit.products?.name || 'Laptop')}</div><small>Penerimaan ${esc(unit.intake_batch_id?.slice(0,8).toUpperCase() || '-')} · ${esc(unit.serial_number || 'Tanpa serial')}</small>${intakeDetails}</td>
      <td data-label="Status / catatan"><span class="pill">${esc(qcTrackingLabels[qcTrackingStatus(unit)] || unit.status)}</span><div>${esc(job?.issue || unit.qc_notes || '-')}</div>${parts.map(part=>`<div class="field-hint">${esc(part.product_name)} × ${Number(part.quantity)} · ${money(part.cost)}</div>`).join('')}</td><td data-label="Modal unit">${money(Number(unit.acquisition_cost || 0)+cost)}<div class="field-hint">Beli ${money(unit.acquisition_cost)} · part/jasa ${money(cost)}</div></td><td data-label="Tindakan"><div class="actions-cell">${actions}</div></td></tr>`;
    }).join('')}<tr data-tech-empty><td colspan="5">Tidak ada unit pada pencarian ini.</td></tr></tbody></table></div></section>`;
  const search=page.querySelector('#tech-unit-search'), body=page.querySelector('tbody'), tableRows=[...body.querySelectorAll('[data-tech-search]')];
  let dateMatches=value=>activityDateMatches('today',value);
  const render=()=>{const matches=row=>(!['qc_new','qc_parts','qc_repair','qc_service'].includes(stage)||dateMatches(row.dataset.techDate)) && row.dataset.techSearch.includes(search.value.trim().toLowerCase());let number=0;tableRows.forEach(row=>{if(matches(row))row.querySelector('.admin-unit-index').textContent=String(++number).padStart(2,'0')});filterPagedRows(body,tableRows,matches,body.querySelector('[data-tech-empty]'));const count=page.querySelector('[data-tech-stage-count]');if(count)count.textContent=tableRows.filter(matches).length;};
  if(['qc_new','qc_parts','qc_repair','qc_service'].includes(stage))bindActivityDateFilter(page,predicate=>{dateMatches=predicate;render();});
  search.addEventListener('input',render); render(); bindQcUnitDetails(page);
  page.querySelector('#tech-parts-stock')?.addEventListener('click',()=>showPage('parts_stock'));
  page.querySelector('#open-scrap-warehouse')?.addEventListener('click',()=>showPage('scrap_warehouse'));
  page.querySelector('[data-wizard-final-qc]')?.addEventListener('click',()=>showPage('quality'));
  page.querySelector('[data-wizard-handover]')?.addEventListener('click',()=>showPage('qc_new'));
  page.querySelector('[data-wizard-close]')?.addEventListener('click',()=>{setQcWizardBatch('');showPage('qc_new');});
  page.querySelectorAll('[data-tech-check]').forEach(button=>button.addEventListener('click',()=>beginStockQc(rows.find(unit=>unit.id===button.dataset.techCheck))));
  page.querySelectorAll('[data-legacy-qc-accept]').forEach(button=>button.addEventListener('click',()=>{
    const unit=rows.find(item=>item.id===button.dataset.legacyQcAccept);
    if(!unit)return;
    const cost=jobs.filter(job=>job.stock_item_id===unit.id).reduce((sum,job)=>sum+Number(job.labor_cost||0)+(job.stock_repair_parts||[]).reduce((partSum,part)=>partSum+Number(part.cost||0),0),0);
    openModal('Cek akhir & masukkan stok', 'Unit ini berasal dari alur lama dan masih menunggu keputusan Admin Pusat. Pastikan laptop fisik dan barcode sesuai sebelum diloloskan.', `<div class="notice"><b>${esc(unit.barcode)}</b><p>${esc(unit.products?.name||'Laptop')}</p><p>Supplier: ${esc(unit.supplier||'Tidak tercatat')} · Modal beli ${money(unit.acquisition_cost)} · Part/jasa ${money(cost)}</p><p>Catatan pemeriksaan: ${esc(unit.qc_notes||'—')}</p></div><div class="field"><label>Catatan Admin (opsional)</label><textarea name="note" maxlength="1000"></textarea></div><label><input type="checkbox" name="confirmed" required /> Saya sudah memeriksa laptop dan meloloskannya ke stok siap jual / mutasi.</label>`, async form=>{
      checkError(await supabase.rpc('accept_qc_handover',{_barcode:unit.barcode,_confirmed:form.get('confirmed')==='on',_note:String(form.get('note')||'')}));
      toast('Pemeriksaan akhir tersimpan. Unit masuk stok siap jual / mutasi.');
      await showPage('qc_new');
    },'Loloskan ke stok');
  }));
  page.querySelectorAll('[data-archive-test]').forEach(button=>button.addEventListener('click',()=>archiveTestLaptopModal(rows.find(unit=>unit.id===button.dataset.archiveTest))));
  page.querySelectorAll('[data-tech-work]').forEach(button=>button.addEventListener('click',()=>{
    const unit=rows.find(item=>jobFor(item)?.id===button.dataset.techWork);
    const job=unit&&jobFor(unit);
    if(unit&&job)workQcUnitModal(unit,job,stage);
  }));
  page.querySelectorAll('[data-tech-scrap]').forEach(button=>button.addEventListener('click',()=>scrapQcUnitModal(button.dataset.techScrap)));
  return tabCounts;
}

async function scrapWarehousePage(page) {
  if (!canAdminQc()) throw new Error('Gudang scrap hanya untuk Pemilik/Admin Pusat di Cabang Pusat.');
  const branchId = state.branchId;
  const [units, repairs] = await Promise.all([
    fetchAllRows(supabase.from('stock_items').select('id,barcode,serial_number,supplier,intake_batch_id,created_at,qc_at,qc_notes,acquisition_cost,products!inner(name,sku,category)')
      .eq('branch_id', branchId).eq('status', 'scrap').eq('products.category', 'Laptop').order('qc_at', {ascending:false})),
    fetchAllRows(supabase.from('stock_repairs').select('stock_item_id,labor_cost,stock_repair_parts(product_name,quantity,cost)')
      .eq('branch_id', branchId).order('updated_at', {ascending:false})),
  ]);
  if (!page.isConnected || state.branchId !== branchId) return;
  const repairCosts = new Map();
  for (const job of repairs) {
    const amount = Number(job.labor_cost || 0) + (job.stock_repair_parts || []).reduce((sum, part) => sum + Number(part.cost || 0), 0);
    repairCosts.set(job.stock_item_id, (repairCosts.get(job.stock_item_id) || 0) + amount);
  }
  const scrapValue = units.reduce((sum, unit) => sum + Number(unit.acquisition_cost || 0) + (repairCosts.get(unit.id) || 0), 0);
  const rows = units.map(unit => {
    const repairCost = repairCosts.get(unit.id) || 0;
    return `<tr data-scrap-search="${esc([unit.barcode,unit.products?.name,unit.products?.sku,unit.supplier,unit.qc_notes,unit.intake_batch_id].join(' ').toLowerCase())}">
      <td class="product-name"><button type="button" class="link-button" data-qc-unit-detail="${esc(unit.id)}">${esc(unit.barcode)} · Detail</button><div>${esc(unit.products?.name || 'Laptop')}</div><small>${esc(unit.serial_number || 'Tanpa serial')}</small></td>
      <td>${esc(unit.supplier || 'Supplier tidak tercatat')}<div class="field-hint">Penerimaan ${esc(unit.intake_batch_id?.slice(0,8).toUpperCase() || '-')}</div></td>
      <td>${new Date(unit.qc_at || unit.created_at).toLocaleString('id-ID')}<div class="field-hint">Alasan: ${esc(unit.qc_notes || 'Tidak dicatat')}</div></td>
      <td>${money(unit.acquisition_cost)}<div class="field-hint">Part/jasa ${money(repairCost)}</div></td><td><b>${money(Number(unit.acquisition_cost || 0) + repairCost)}</b></td></tr>`;
  }).join('');
  page.innerHTML = `${header('Gudang Scrap Laptop', 'Daftar laptop yang sudah diputuskan scrap. Unit tidak tersedia untuk penjualan atau mutasi; modal dan riwayatnya tetap bisa diperiksa.', '<button type="button" class="btn" data-scrap-back>Kembali ke perbaikan unit</button>')}
    <div class="cards"><article class="card"><div class="card-label">Laptop di gudang scrap</div><div class="card-value">${units.length} <small>unit</small></div><div class="card-sub">Cabang ${esc(branchName(branchId))}</div></article><article class="card"><div class="card-label">Total modal tercatat</div><div class="card-value">${money(scrapValue)}</div><div class="card-sub">Modal beli, part, dan jasa repair</div></article></div>
    <section class="panel table-panel scrap-warehouse-list"><div class="panel-head"><div><div class="panel-title">Laptop tersimpan di gudang scrap</div><div class="panel-sub">Perubahan status tercatat di riwayat unit; tidak ada data yang dihapus.</div></div><input class="search" type="search" id="scrap-search" placeholder="Cari barcode, nama, supplier, atau alasan" /></div>
      <div class="table-wrap"><table><thead><tr><th>BARCODE / PRODUK</th><th>SUPPLIER / PENERIMAAN</th><th>TANGGAL / ALASAN SCRAP</th><th>MODAL BELI / REPAIR</th><th>TOTAL MODAL</th></tr></thead><tbody>${rows}<tr data-scrap-empty><td colspan="5">Belum ada laptop di gudang scrap.</td></tr></tbody></table></div></section>`;
  const body = page.querySelector('tbody');
  const tableRows = [...body.querySelectorAll('[data-scrap-search]')];
  const search = page.querySelector('#scrap-search');
  const render = () => filterPagedRows(body, tableRows, row => row.dataset.scrapSearch.includes(search.value.trim().toLowerCase()), body.querySelector('[data-scrap-empty]'));
  search.addEventListener('input', render);
  render();
  bindQcUnitDetails(page);
  page.querySelector('[data-scrap-back]').addEventListener('click', () => { state.qcWorkflowTab = 'qc_service'; showPage('qc_workflow'); });
}

async function partsStockPage(page) {
  if (!atCentral() || !(canManage() || isCentralAdmin())) throw new Error('Stok sparepart hanya untuk Pemilik/Admin Pusat di Cabang Pusat.');
  const branchId=state.branchId;
  const stock=await fetchAllRows(supabase.from('stock_items').select('id,product_id,barcode,quantity,acquisition_cost,products(name,sku,category)').eq('branch_id',branchId).eq('status','available').gt('quantity',0).order('created_at'));
  if(!page.isConnected || state.branchId!==branchId)return;
  const parts=stock.filter(item=>String(item.products?.category || '').toLowerCase()!=='laptop');
  const unitTotal=parts.reduce((sum,item)=>sum+Number(item.quantity||0),0);
  const valueTotal=parts.reduce((sum,item)=>sum+Number(item.quantity||0)*Number(item.acquisition_cost||0),0);
  page.innerHTML=`${header('Sparepart Pusat','Daftar stok untuk kebutuhan toko dan perbaikan laptop. Stok berkurang saat sparepart dicatat pemakaiannya.',canIntake()?'<button class="btn primary" id="parts-intake">Catat sparepart masuk</button>':'')}
    <section class="panel table-panel parts-inventory-panel"><div class="panel-head"><div><div class="panel-title">Daftar stok sparepart</div><div class="panel-sub"><span data-parts-count>${parts.length} lot · ${unitTotal} unit</span> <span aria-hidden="true">·</span> Total modal ${money(valueTotal)}</div></div><input type="search" class="search" id="parts-stock-search" placeholder="Cari nama, SKU, atau barcode" aria-label="Cari sparepart" /></div><div class="parts-sheet-hint">Geser tabel ke samping untuk melihat semua kolom.</div><div class="table-wrap parts-sheet-wrap"><table class="parts-sheet-table"><thead><tr><th class="parts-row-number">#</th><th>NAMA SPAREPART</th><th>BARCODE LOT</th><th>JUMLAH</th><th>MODAL / UNIT</th><th>TOTAL MODAL</th></tr></thead><tbody>${parts.map((item,index)=>`<tr data-part-search="${esc([item.barcode,item.products?.name,item.products?.sku].join(' ').toLowerCase())}"><td class="parts-row-number">${index+1}</td><td><button type="button" class="link-button" data-qc-unit-detail="${item.id}">${esc(item.products?.name || 'Sparepart')}</button><div>${esc(item.products?.sku || '')}</div></td><td>${esc(item.barcode)}</td><td class="parts-number">${Number(item.quantity)}</td><td class="parts-money">${money(item.acquisition_cost)}</td><td class="parts-money">${money(Number(item.quantity||0)*Number(item.acquisition_cost||0))}</td></tr>`).join('')}<tr data-parts-empty><td colspan="6">Belum ada stok sparepart yang cocok. Pemilik/Admin Pusat mencatat barang kategori Sparepart melalui penerimaan.</td></tr></tbody></table></div></section>`;
  const search=page.querySelector('#parts-stock-search'),body=page.querySelector('tbody'),rows=[...body.querySelectorAll('[data-part-search]')];
  const render=()=>filterPagedRows(body,rows,row=>row.dataset.partSearch.includes(search.value.trim().toLowerCase()),body.querySelector('[data-parts-empty]'));
  search.addEventListener('input',render);render();bindQcUnitDetails(page);
  page.querySelector('#parts-intake')?.addEventListener('click',async()=>{
    try {
      const products=await fetchAllRows(supabase.from('products').select('*').order('name'));
      intakeBatchModal(products,[],'Sparepart');
    }catch(error){toast(error.message,true);}
  });
}

function sparepartEditModal(product) {
  if(!canIntake() || product.category!=='Sparepart')return;
  const branchId=state.branchId,organizationId=state.organization.id;
  openModal('Edit sparepart','Sparepart hanya untuk kebutuhan toko dan teknisi, bukan untuk dijual. Perubahan nama tidak mengubah modal stok yang sudah diterima.',`<div class="form-grid">${[['name','Nama sparepart'],['brand','Merek'],['model','Spesifikasi / kompatibilitas']].map(([key,label])=>`<div class="field ${key==='model'?'full':''}"><label>${label}</label><input name="${key}" value="${esc(product[key] || '')}" ${key==='name'?'required':''} /></div>`).join('')}</div>`,async form=>{
    if(!canIntake() || state.branchId!==branchId || state.organization.id!==organizationId)throw new Error('Akses edit sparepart berubah. Buka kembali halaman sparepart.');
    const changes={name:String(form.get('name')).trim(),brand:String(form.get('brand')).trim(),model:String(form.get('model')).trim(),retail_price:0,reseller_price:0,is_public:false};
    if(!changes.name)throw new Error('Nama sparepart wajib diisi.');
    checkError(await supabase.from('products').update(changes).eq('id',product.id).eq('organization_id',organizationId).eq('category','Sparepart').select('id').single());
    toast('Data sparepart diperbarui.');await showPage('parts_stock');
  },'Simpan perubahan');
}

async function qcHandoverPage(page) {
  if (!atCentral() || !(canManage() || isCentralAdmin())) throw new Error('Serah terima hanya untuk Pemilik dan Admin Pusat di Cabang Pusat.');
  const branchId = state.branchId;
  const [pending, receivedRows, notes, people, archivedItems, repairJobs] = await Promise.all([
    fetchAllRows(supabase.from('stock_items').select('id,barcode,serial_number,intake_batch_id,qc_at,qc_by,qc_notes,acquisition_cost,products(name)').eq('branch_id', branchId).eq('status', 'awaiting_qc_handover').order('qc_at')),
    fetchAllRows(supabase.from('qc_handovers').select('id,stock_item_id,intake_batch_id,barcode,product_name,technician_name,accepted_by_name,accepted_at,qc_at,note').eq('organization_id', state.organization.id).eq('branch_id', branchId).order('accepted_at', {ascending: false})),
    fetchAllRows(supabase.from('qc_handover_notes').select('id,stock_item_id,barcode,qc_at,note,created_by_name,created_at').eq('organization_id', state.organization.id).eq('branch_id', branchId).order('created_at', {ascending: false})),
    fetchAllRows(supabase.from('profiles').select('id,full_name').eq('organization_id', state.organization.id)),
    fetchAllRows(supabase.from('stock_items').select('id').eq('branch_id',branchId).not('test_archive_id','is',null)),
    fetchAllRows(supabase.from('stock_repairs').select('stock_item_id,labor_cost,stock_repair_parts(product_name,quantity,cost,external_supplier)').eq('branch_id',branchId)),
  ]);
  if (!page.isConnected || state.branchId !== branchId) return;
  const archivedIds=new Set(archivedItems.map(item=>item.id));
  const received=receivedRows.filter(item=>!archivedIds.has(item.stock_item_id));
  const repairCosts=new Map();
  for(const job of repairJobs){const cost=repairCosts.get(job.stock_item_id)||{labor:0,parts:0,items:[]};cost.labor+=Number(job.labor_cost||0);for(const part of job.stock_repair_parts||[]){cost.parts+=Number(part.cost||0);cost.items.push(part);}repairCosts.set(job.stock_item_id,cost);}
  const technicianNames = new Map(people.map(person => [person.id,person.full_name]));
  const relevantNotes = item => notes.filter(note => note.stock_item_id === item.id && note.qc_at === item.qc_at);
  const summary = (label, key) => `<article class="card"><div class="card-label">${label}</div><div class="card-value" data-handover-count="${key}">0</div><div class="card-sub">Sesuai pencarian / kode penerimaan</div></article>`;
  const searchText = item => [item.barcode,item.intake_batch_id,item.product_name,item.products?.name,item.serial_number].join(' ').toLowerCase();
  page.innerHTML = `${header('Serah terima hasil QC', 'Pindai barcode pada laptop fisik. Hanya unit yang dikonfirmasi diterima yang menjadi stok siap mutasi.')}
    <div class="cards">${summary('Lolos QC dalam daftar','total')}${summary('Sudah diterima fisik','received')}${summary('Belum diterima fisik','pending')}${summary('Perlu ditelusuri','issues')}</div>
    <section class="panel scan-panel"><form id="handover-scan" class="scan-form"><input name="barcode" autocomplete="off" required aria-label="Barcode laptop fisik" placeholder="Scan / ketik barcode laptop fisik" /><button type="button" class="btn" id="handover-camera">Kamera</button><button class="btn primary" type="submit">Cocokkan unit</button></form><div id="handover-scanner"></div></section>
    <p class="notice">Periksa laptop dan barcode pada setiap baris, lalu pilih <b>Cek fisik & loloskan ke stok</b>. Unit baru siap dijual atau dimutasi setelah Admin Pusat mengonfirmasi penerimaan fisiknya. Catatan selisih tidak otomatis menghapus aset.</p>
    ${activityDateFilterMarkup()}
    <div class="field"><label for="handover-search">Cari kode penerimaan, barcode, produk, atau serial</label><input type="search" id="handover-search" /></div>
    <section class="panel table-panel" data-handover-pending><div class="panel-head"><div class="panel-title">Belum diterima fisik</div></div><div class="table-wrap"><table><thead><tr><th>BARCODE / UNIT</th><th>PENERIMAAN / QC</th><th>RINCIAN MODAL UNIT</th><th>CATATAN SELISIH</th><th>AKSI</th></tr></thead><tbody>
    ${pending.map(item => {const cost=repairCosts.get(item.id)||{labor:0,parts:0,items:[]};const base=Number(item.acquisition_cost||0);return `<tr data-handover-date="${esc(item.qc_at)}" data-handover-search="${esc(searchText(item))}" data-handover-issue="${relevantNotes(item).length ? 'yes' : 'no'}"><td><b>${esc(item.barcode)}</b><div>${esc(item.products?.name || 'Laptop')}</div><small>${esc(item.serial_number || 'Tanpa serial')}</small></td><td>${esc(item.intake_batch_id?.slice(0,8).toUpperCase() || '-')}<div>${new Date(item.qc_at).toLocaleString('id-ID')}</div><div>${esc(technicianNames.get(item.qc_by) || 'Teknisi tidak tercatat')}</div><small>${esc(item.qc_notes || '')}</small></td><td><div>Modal beli: <b>${money(base)}</b></div><div>Sparepart: ${money(cost.parts)}</div>${cost.items.map(part=>`<div class="field-hint">${esc(part.product_name)} × ${Number(part.quantity)}${part.external_supplier?` · ${esc(part.external_supplier)}`:''}</div>`).join('')}<div>Ongkos jasa: ${money(cost.labor)}</div><div class="field-hint"><b>Total modal unit: ${money(base+cost.parts+cost.labor)}</b></div></td><td>${relevantNotes(item).map(note => `<div>${esc(note.note)}<small> · ${esc(note.created_by_name)} · ${new Date(note.created_at).toLocaleString('id-ID')}</small></div>`).join('') || 'Belum ada catatan'}</td><td><button class="small-btn primary" type="button" data-handover-accept="${item.id}">Cek fisik & loloskan ke stok</button><button class="small-btn" type="button" data-handover-issue-unit="${item.id}">Catat selisih</button> <button type="button" class="small-btn danger" data-archive-test="${item.id}">Arsip uji coba</button></td></tr>`;})}
    <tr data-handover-empty><td colspan="5">Tidak ada unit yang cocok.</td></tr></tbody></table></div></section>
    <section class="panel table-panel" data-handover-received style="margin-top:14px"><div class="panel-head"><div class="panel-title">Riwayat penerimaan fisik</div></div><div class="table-wrap"><table><thead><tr><th>BARCODE / PRODUK</th><th>PENERIMAAN / TEKNISI</th><th>DITERIMA OLEH</th><th>WAKTU / CATATAN</th></tr></thead><tbody>
    ${received.map(item => `<tr data-handover-date="${esc(item.accepted_at)}" data-handover-search="${esc(searchText(item))}"><td><b>${esc(item.barcode)}</b><div>${esc(item.product_name)}</div></td><td>${esc(item.intake_batch_id?.slice(0,8).toUpperCase() || '-')}<div>${esc(item.technician_name)}</div></td><td>${esc(item.accepted_by_name)}</td><td>${new Date(item.accepted_at).toLocaleString('id-ID')}<div>${esc(item.note || '-')}</div>${notes.filter(note => note.stock_item_id === item.stock_item_id && note.qc_at === item.qc_at).map(note => `<div class="field-hint">Riwayat selisih: ${esc(note.note)} · ${esc(note.created_by_name)}</div>`).join('')}</td></tr>`).join('')}
    <tr data-handover-empty><td colspan="4">Tidak ada penerimaan yang cocok.</td></tr></tbody></table></div></section>`;
  const search = page.querySelector('#handover-search');
  let dateMatches=value=>activityDateMatches('today',value);
  const filterRows = () => {
    const query = search.value.trim().toLowerCase();
    let pendingCount = 0, receivedCount = 0, issues = 0;
    for (const selector of ['[data-handover-pending]','[data-handover-received]']) {
      const section = page.querySelector(selector), rows = [...section.querySelectorAll('[data-handover-search]')];
      const matches = rows.filter(row => dateMatches(row.dataset.handoverDate) && row.dataset.handoverSearch.includes(query));
      if (selector === '[data-handover-pending]') { pendingCount = matches.length; issues = matches.filter(row => row.dataset.handoverIssue === 'yes').length; } else receivedCount = matches.length;
      filterPagedRows(section.querySelector('tbody'), rows, row => dateMatches(row.dataset.handoverDate) && row.dataset.handoverSearch.includes(query), section.querySelector('[data-handover-empty]'));
    }
    for (const [key,value] of Object.entries({total: pendingCount+receivedCount, pending: pendingCount, received: receivedCount, issues})) page.querySelector(`[data-handover-count="${key}"]`).textContent = value;
  };
  search.addEventListener('input', filterRows);
  bindActivityDateFilter(page,predicate=>{dateMatches=predicate;filterRows();});
  filterRows();
  const confirmHandover = item => {const cost=repairCosts.get(item.id)||{labor:0,parts:0};const base=Number(item.acquisition_cost||0);return openModal('Cek fisik & loloskan ke stok', 'Cocokkan barcode pada laptop fisik dengan data unit. Setelah dikonfirmasi, status menjadi siap didistribusikan untuk dijual atau dimutasi.',
    `<div class="notice"><b>${esc(item.barcode)}</b><p>${esc(item.products?.name || item.product_name || 'Laptop')} · Serial ${esc(item.serial_number || '-')}</p><p>Penerimaan ${esc(item.intake_batch_id?.slice(0,8).toUpperCase() || '-')}</p><p>Catatan QC: ${esc(item.qc_notes || '—')}</p><p>Modal beli ${money(base)} + sparepart ${money(cost.parts)} + jasa ${money(cost.labor)} = <b>${money(base+cost.parts+cost.labor)}</b></p></div><div class="field"><label>Catatan penerimaan (opsional)</label><textarea name="note" maxlength="1000"></textarea></div><label><input type="checkbox" name="confirmed" required /> Saya sudah mencocokkan barcode dan menerima laptop fisik ini.</label>`, async form=>{
      if(state.branchId!==branchId)throw new Error('Cabang berubah. Buka kembali halaman serah terima di Cabang Pusat.');
      const result=checkError(await supabase.rpc('accept_qc_handover',{_barcode:item.barcode,_confirmed:form.get('confirmed')==='on',_note:String(form.get('note')||'')}));
      toast(result.already_received?'Unit ini sudah diterima sebelumnya.':`${item.barcode} lolos serah terima dan masuk stok siap didistribusikan.`);
      await showPage(state.qcWizardBatch && item.intake_batch_id===state.qcWizardBatch ? 'qc_new' : 'qc_handover');
    },'Konfirmasi & masukkan ke stok');};
  const openScan = () => {
    const input = page.querySelector('#handover-scan [name="barcode"]');
    const code = input.value.trim().toUpperCase();
    const item = pending.find(row => row.barcode === code);
    if (!item) { toast(received.some(row => row.barcode === code) ? 'Barcode sudah diterima. Periksa riwayat penerimaan fisik.' : 'Barcode tidak ada di daftar menunggu serah terima. Cocokkan label laptop.', true); input.select(); return; }
    confirmHandover(item);
  };
  page.querySelector('#handover-scan').addEventListener('submit', event => { event.preventDefault(); openScan(); });
  page.querySelector('#handover-camera').addEventListener('click', () => startScanner(page.querySelector('#handover-scanner'), page.querySelector('#handover-scan [name="barcode"]'), ['code_128'], openScan));
  page.querySelectorAll('[data-handover-accept]').forEach(button=>button.addEventListener('click',()=>{
    const item=pending.find(row=>row.id===button.dataset.handoverAccept);
    if(item)confirmHandover(item);
  }));
  page.querySelectorAll('[data-handover-issue-unit]').forEach(button => button.addEventListener('click', () => {
    const item = pending.find(row => row.id === button.dataset.handoverIssueUnit);
    openModal('Catat selisih serah terima', esc(item.barcode) + ' · Tetap belum diterima fisik dan tidak siap mutasi.',
      '<div class="field"><label>Catatan penelusuran</label><textarea name="note" required minlength="5" maxlength="1000" placeholder="Contoh: laptop belum ditemukan, konfirmasi ke teknisi."></textarea></div>', async form => {
        checkError(await supabase.rpc('note_qc_handover_issue', {_unit_id: item.id, _note: String(form.get('note') || '')}));
        toast('Catatan selisih tersimpan. Aset dan modal tidak dihapus.'); await showPage('qc_handover');
      });
  }));
  page.querySelectorAll('[data-archive-test]').forEach(button=>button.addEventListener('click',()=>archiveTestLaptopModal(pending.find(item=>item.id===button.dataset.archiveTest))));
}

function archiveTestLaptopModal(item) {
  if (!item) return;
  openModal('Arsipkan laptop uji coba?', `${esc(item.barcode || 'Unit ini')} akan dikeluarkan dari antrean operasional dan stok aktif. Riwayat QC, repair, sparepart, penerimaan fisik, dan biaya tetap disimpan sebagai audit.`,
    '<div class="field"><label>Alasan arsip</label><textarea name="reason" required minlength="10" maxlength="500" placeholder="Contoh: unit/barcode ini hanya data uji coba aplikasi."></textarea></div><label class="full"><input type="checkbox" name="test_only" required /> Saya memastikan laptop ini hanya data uji coba, bukan unit pembelian aktif.</label>',
    async form => {
      checkError(await supabase.rpc('archive_test_laptop',{_stock_item_id:item.id,_reason:String(form.get('reason') || '').trim(),_confirmed:form.get('test_only')==='on'}));
      toast('Unit uji coba masuk Arsip uji coba. Riwayat biaya dan sparepart tetap tercatat.');
      await showPage(state.page);
    }, 'Arsipkan unit');
}

async function qcArchivePage(page) {
  if (!canAdminQc()) throw new Error('Arsip uji coba hanya untuk Admin Pusat dan Pemilik.');
  const branchId=state.branchId;
  const [units,activeUnits]=await Promise.all([
    fetchAllRows(supabase.from('qc_test_archive_log').select('*').eq('branch_id',branchId).order('archived_at',{ascending:false})),
    fetchAllRows(supabase.from('stock_items').select('status,products!inner(category)').eq('branch_id',branchId).eq('products.category','Laptop').is('test_archived_at',null)),
  ]);
  if(!page.isConnected || state.branchId!==branchId)return;
  page.innerHTML=`${header('Arsip uji coba','Unit yang diarsipkan keluar dari antrean dan stok aktif. Riwayat pembelian, sparepart, QC, dan keputusan Admin tetap tersimpan.', '<button type="button" class="btn" id="archive-back-quality">Kembali ke proses laptop</button>')}
    <div class="notice">Pulihkan hanya jika unit ternyata bukan data uji coba. Pemulihan selalu mengembalikan unit ke antrean QC akhir Admin Pusat, bukan langsung ke stok jual.</div>
    <section class="panel table-panel"><div class="panel-head"><div class="panel-title">Unit diarsipkan</div><input type="search" id="archive-search" class="search" placeholder="Cari barcode, batch, atau produk" /></div><div class="table-wrap"><table><thead><tr><th>BARCODE / PRODUK</th><th>STATUS SEBELUM ARSIP</th><th>ALASAN</th><th>DIARSIPKAN</th><th>AKSI</th></tr></thead><tbody>
    ${units.map(item=>`<tr data-archive-row data-archive-search="${esc([item.barcode,item.intake_batch_id,item.product_name].join(' ').toLowerCase())}"><td><b>${esc(item.barcode)}</b><div>${esc(item.product_name || 'Laptop')}</div><small>Penerimaan ${esc(item.intake_batch_id?.slice(0,8).toUpperCase() || '-')}</small></td><td>${esc(qcTrackingLabels[item.status_before] || stockStatusText[item.status_before] || item.status_before || '—')}</td><td>${esc(item.reason || '—')}</td><td>${new Date(item.archived_at).toLocaleString('id-ID')}<div class="field-hint">${esc(item.archived_by_name || 'Admin/Pemilik')}${item.restored_at ? ` · Dipulihkan ${new Date(item.restored_at).toLocaleString('id-ID')}` : ''}</div></td><td>${item.restored_at ? 'Sudah dipulihkan' : `<button type="button" class="small-btn" data-restore-test="${item.id}">Pulihkan ke antrean QC</button>`}</td></tr>`).join('') || '<tr><td colspan="5">Belum ada unit uji coba yang diarsipkan.</td></tr>'}
    <tr id="archive-empty" hidden><td colspan="5">Tidak ada unit yang cocok.</td></tr></tbody></table></div></section>`;
  page.querySelector('#archive-back-quality').addEventListener('click',()=>showPage('quality'));
  const search=page.querySelector('#archive-search'),rows=[...page.querySelectorAll('[data-archive-row]')],empty=page.querySelector('#archive-empty');
  search.addEventListener('input',()=>filterPagedRows(empty.closest('tbody'),rows,row=>row.dataset.archiveSearch.includes(search.value.trim().toLowerCase()),empty));
  page.querySelectorAll('[data-restore-test]').forEach(button=>button.addEventListener('click',()=>{
    openModal('Pulihkan unit ke QC akhir?', 'Unit akan kembali ke antrean Admin Pusat untuk pemeriksaan ulang. Riwayat arsip dan transaksi sebelumnya tetap tersimpan.',
      '<div class="field"><label>Alasan pemulihan</label><textarea name="reason" required minlength="5" maxlength="500"></textarea></div>',async form=>{
        checkError(await supabase.rpc('restore_test_laptop',{_archive_id:button.dataset.restoreTest,_reason:String(form.get('reason') || '').trim()}));
        toast('Unit dipulihkan ke antrean QC akhir Admin Pusat.'); await showPage('qc_archive');
      },'Pulihkan ke antrean QC');
  }));
  return {
    qc_new: activeUnits.filter(item=>['pending_qc','awaiting_qc_handover'].includes(item.status)).length,
    qc_service: activeUnits.filter(item=>['waiting_parts','repair_needed','repairing'].includes(item.status)).length,
    qc_archive: units.length,
  };
}

async function qcResultsPanel() {
  const rows = await fetchAllRows(supabase.from('stock_items')
    .select('id,barcode,serial_number,branch_id,status,intake_batch_id,created_at,qc_stage,qc_at,qc_by,qc_notes,qc_started_at,qc_started_by,test_archived_at,products(name,sku,category),intake_batches(branch_id)')
    .order('created_at', { ascending: false }));
  const results = rows.filter(item => !item.test_archived_at && (item.intake_batch_id || item.qc_at || item.status === 'pending_qc') && (item.products?.category === 'Laptop' || item.qc_at) && (item.intake_batches?.branch_id === state.branchId || (!item.intake_batches && item.branch_id === state.branchId)));
  const labels = qcTrackingLabels;
  const repairCosts = new Map();
  const latestRepairActivity = new Map();
  const jobs = await fetchAllRows(supabase.from('stock_repairs')
    .select('id,stock_item_id,labor_cost,updated_at,stock_repair_parts(id,product_name,quantity,cost,labor_cost,labor_recorded_at,external_supplier,purchased_on,invoice_number,paid_at)')
    .eq('branch_id', state.branchId));
  for (const job of jobs) {
    if (job.updated_at) {
      const previous = latestRepairActivity.get(job.stock_item_id);
      if (!previous || new Date(job.updated_at) > new Date(previous)) latestRepairActivity.set(job.stock_item_id, job.updated_at);
    }
    if (canManage() || isCentralAdmin()) {
      const costs = repairCosts.get(job.stock_item_id) || { total: 0, parts: [] };
      costs.total += Number(job.labor_cost || 0);
      for (const part of job.stock_repair_parts || []) {
        costs.total += Number(part.cost || 0);
        costs.parts.push({ ...part, repairId: job.id });
      }
      repairCosts.set(job.stock_item_id, costs);
    }
  }
  const reportActivityDate = item => [item.created_at, item.qc_at, item.qc_started_at, latestRepairActivity.get(item.id)]
    .filter(Boolean).reduce((latest, value) => !latest || new Date(value) > new Date(latest) ? value : latest, '');
  const reportStatus = item => {
    const status = qcTrackingStatus(item);
    const repairInputExists = jobs.some(job => job.stock_item_id === item.id && (job.stock_repair_parts || []).some(part => Boolean(part.labor_recorded_at) || Number(part.labor_cost || 0) > 0 || Number(job.labor_cost || 0) > 0));
    return status === 'repairing' && !repairInputExists ? 'waiting_parts' : status;
  };
  const showRepairCosts = canManage() || isCentralAdmin();
  const names = new Map();
  if (canManage() || canTechnician() || isCentralAdmin()) {
    const profiles = await fetchAllRows(supabase.from('profiles').select('id,full_name'));
    profiles.forEach((profile) => names.set(profile.id, profile.full_name));
  }
  return `<section class="panel table-panel" style="margin-top:14px">
    <div class="panel-head"><div><div class="panel-title">Progres penerimaan & hasil QC</div><div class="panel-sub">Semua unit sejak diterima, termasuk yang belum diperiksa. Hasil QC tetap tercatat setelah status berubah.</div></div>
    <input class="search" id="qc-result-search" type="search" placeholder="Cari kode penerimaan, barcode, produk, atau serial" aria-label="Cari unit dan kode penerimaan" />
    <label>Status <select id="qc-result-status" class="status-select"><option value="">Semua status</option>${Object.entries(labels).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select></label></div>
    ${activityDateFilterMarkup()}
    <div class="table-wrap"><table><thead><tr><th>UNIT / PRODUK</th><th>STATUS</th><th>CATATAN QC</th>${showRepairCosts ? '<th>BIAYA REPAIR</th>' : ''}<th>PEMERIKSAAN / AKTIVITAS TERAKHIR</th></tr></thead><tbody>
    ${results.map((item) => { const status = reportStatus(item); return `<tr data-qc-result="${esc(status)}" data-qc-date="${esc(reportActivityDate(item))}" data-qc-search="${esc([item.intake_batch_id, item.barcode, item.serial_number, item.products?.name, item.products?.sku].join(' ').toLowerCase())}"><td><button type="button" class="link-button" data-qc-unit-detail="${esc(item.id)}">${esc(item.barcode)} · Detail</button><div class="field-hint">${esc(item.products?.name || 'Laptop')} · ${esc(item.serial_number || 'Tanpa serial')}</div><div class="field-hint">Penerimaan ${esc(item.intake_batch_id?.slice(0,8).toUpperCase() || '-')} · Diterima ${new Date(item.created_at).toLocaleDateString('id-ID')}</div><div class="field-hint">Lokasi sekarang: ${esc(branchName(item.branch_id))}</div></td><td><span class="pill">${esc(labels[status] || item.status)}</span></td><td>${esc(item.qc_notes || '—')}</td>${showRepairCosts ? `<td><b>${money(repairCosts.get(item.id)?.total || 0)}</b>${(repairCosts.get(item.id)?.parts || []).map((part) => `<div class="field-hint">${esc(part.product_name)} × ${part.quantity} · ${money(part.cost)} · ${esc(part.external_supplier || 'Stok Pusat')}${part.external_supplier ? ` · ${esc(part.purchased_on)}${part.invoice_number ? ' · Nota ' + esc(part.invoice_number) : ''} · ${part.paid_at ? 'Dibayar' : 'Belum dibayar'}${!part.paid_at && canManage() ? ` <button type="button" class="small-btn" data-pay-external="${part.id}" data-pay-repair="${part.repairId}">Catat pembayaran</button>` : ''}` : ''}</div>`).join('')}</td>` : ''}<td>${item.qc_at ? new Date(item.qc_at).toLocaleString('id-ID') : 'Belum diperiksa Admin Pusat'}${qcTrackingStatus(item) === 'checking' ? `<div class="field-hint">Mulai ${new Date(item.qc_started_at).toLocaleString('id-ID')}</div>` : ''}<div class="field-hint">Aktivitas terakhir: ${new Date(reportActivityDate(item)).toLocaleString('id-ID')}</div><div class="field-hint">${esc(names.get(qcTrackingStatus(item) === 'checking' ? item.qc_started_by : item.qc_by) || '-')}</div>${canAdminQc() && item.status === 'pending_qc' && item.branch_id === state.branchId ? `<button type="button" class="small-btn" data-qc="${item.id}">${item.qc_stage === 'final' ? 'QC akhir' : 'Mulai QC'}</button>` : ''}${canAdminQc() && item.intake_batch_id && item.branch_id === state.branchId ? ` <button type="button" class="small-btn danger" data-archive-test="${item.id}">Arsip uji coba</button>` : ''}</td></tr>`; }).join('')}
    <tr id="qc-result-empty" ${results.length ? 'hidden' : ''}><td colspan="${showRepairCosts ? 5 : 4}"><div class="empty">Tidak ada unit yang cocok dengan pencarian atau status ini.</div></td></tr></tbody></table></div>
  </section>`;
}

function bindQcResultFilter(page) {
  const filter = page.querySelector('#qc-result-status');
  const search = page.querySelector('#qc-result-search');
  search.value = state.qcSearchQuery || '';
  const rows = [...page.querySelectorAll('[data-qc-result]')];
  const empty = page.querySelector('#qc-result-empty');
  let dateMatches=value=>activityDateMatches('today',value);
  const render = () => filterPagedRows(empty.closest('tbody'), rows,
    (row) => dateMatches(row.dataset.qcDate) && (!filter.value || row.dataset.qcResult === filter.value) && (row.dataset.qcSearch || '').includes(search.value.trim().toLowerCase()), empty);
  bindActivityDateFilter(page,predicate=>{dateMatches=predicate;render();});
  filter.addEventListener('change', render);
  search.addEventListener('input', () => { state.qcSearchQuery = search.value; render(); });
  render();
}

async function qualityPage(page) {
  if (!canStockQc()) throw new Error('QC stok hanya tersedia di Cabang Pusat.');
  const resultsPanel = await qcResultsPanel();
  page.innerHTML = `${header('Riwayat pemeriksaan laptop', 'Pantau catatan pemeriksaan, kondisi unit, dan keputusan Admin Pusat.', canAdminQc() ? '<button type="button" class="btn" id="open-qc-archive">Arsip uji coba</button>' : '')}${resultsPanel}`;
  page.querySelector('#open-qc-archive')?.addEventListener('click',()=>showPage('qc_archive'));
  bindQcResultFilter(page);
  page.querySelectorAll('[data-qc]').forEach(button => button.addEventListener('click', async () => {
    try { await beginStockQc(await fetchQcUnit(button.dataset.qc)); } catch (error) { toast(error.message,true); }
  }));
  page.querySelectorAll('[data-archive-test]').forEach(button => button.addEventListener('click',()=>archiveTestLaptopModal({id:button.dataset.archiveTest,barcode:button.closest('tr')?.querySelector('[data-qc-unit-detail]')?.textContent?.replace(' · Detail','') || ''})));
  bindQcUnitDetails(page);
  if (canManage()) bindExternalPartPayments(page);
}

function bindExternalPartPayments(page) {
  page.querySelectorAll('[data-pay-external]').forEach((button) => button.addEventListener('click', () => {
    openModal('Catat pembayaran sparepart?', 'Konfirmasi hanya jika pembayaran sudah dilakukan.', '', async () => {
      checkError(await supabase.rpc('record_external_repair_part', {
        _id: button.dataset.payExternal, _repair: button.dataset.payRepair, _name: null, _quantity: null,
        _unit_cost: null, _supplier: null, _date: null, _invoice: null, _paid: true
      }));
      await showPage('quality');
    });
  }));
}

async function stockQcModal(item) {
  if (!item) return;
  const finalQc = item.qc_stage === 'final';
  const isBulkIntake = item.intake_batches?.products?.sku === 'DL-BORONGAN-UNASSIGNED';
  const products = isBulkIntake && !finalQc
    ? (await fetchAllRows(supabase.from('products').select('id,name,sku,brand,model,cost_price,retail_price,reseller_price,warranty_months,specifications,image_path,archived_at').eq('organization_id',state.organization.id).eq('category','Laptop').order('name'))).filter(product => !product.archived_at && product.sku !== 'DL-BORONGAN-UNASSIGNED')
    : [];
  const productOptions = products.map(product => `<option value="${product.id}">${esc(product.name)} · ${esc(product.sku)}</option>`).join('');
  const newFields = isBulkIntake && !finalQc ? `<div class="qc-new-product form-grid full" hidden><div class="field"><label>Merek</label><input name="new_brand" /></div><div class="field"><label>Model / tipe</label><input name="new_model" /></div>${productCopyFields(null)}${productPhotoPicker('',true)}</div>` : '';
  const modelField = isBulkIntake && !finalQc
    ? `<div class="field full"><label>Produk / model laptop</label><select name="product_pick"><option value="__new__">＋ Catat model baru</option>${productOptions}</select></div>${newFields}`
    : `<div class="notice full">${esc(item.products?.name || 'Laptop')} · modal beli ${money(item.acquisition_cost)}</div>`;
  const host = openModal(isBulkIntake ? (finalQc ? 'QC akhir laptop' : 'QC laptop borongan') : (finalQc ? 'Pemeriksaan QC akhir' : 'Pemeriksaan laptop masuk'), isBulkIntake && !finalQc
    ? 'Periksa barcode satu per satu. Catat model, spesifikasi, modal tunai, dan kondisi unit. Unit normal langsung masuk stok; unit bermasalah dikerjakan Admin Pusat di tab Perbaikan unit.'
    : finalQc ? 'Tentukan hasil pemeriksaan Admin: masukkan unit yang lolos ke stok atau arahkan kembali ke Perbaikan unit.' : 'Pilih hasil sortir dan catat kondisi unit.',
    `<div class="form-grid"><div class="notice full"><b>Barcode unit (sudah ditempel): ${esc(item.barcode)}</b> · Supplier: ${esc(item.supplier || '—')}</div>${modelField}${isBulkIntake && !finalQc ? '<div class="field"><label>Modal beli tunai per unit</label><input name="unit_cost" type="number" min="1" step="1" required /></div>' : ''}<div class="field full"><label>Hasil pemeriksaan</label><select name="decision"><option value="available">Lolos · masuk stok siap jual / mutasi</option><option value="repair_needed">Perlu perbaikan · lanjut ke Perbaikan unit Admin Pusat</option><option value="not_sellable">Karantina / retur supplier</option><option value="scrap">Scrap / kanibal part · pindahkan ke gudang scrap</option></select></div>${isBulkIntake && !finalQc ? '<div class="field full qc-issue-type-field" hidden><label>Jenis kendala (pilih bila perlu perbaikan)</label><select name="issue_type"><option value="">Pilih kendala</option><option>Butuh sparepart / upgrade komponen</option><option>Perbaikan engsel</option><option>Perbaikan body / casing</option><option>Perbaikan speaker / audio</option><option>Perbaikan keyboard</option><option>Perbaikan layar</option><option>Perbaikan port / pengisian daya</option><option>Perbaikan motherboard</option><option>Kendala lain</option></select></div>' : ''}<div class="field full"><label>Kondisi / minus unit</label><textarea name="notes" rows="4" required placeholder="Contoh: hidup normal, baterai drop; atau mati, casing retak berat. Tulis 'Normal' bila tidak ada minus."></textarea></div></div>`, async (form) => {
      let productId = item.product_id;
      let newProduct = null;
      let unitCost = Number(item.acquisition_cost || 0);
      if (isBulkIntake) {
        if (!finalQc) {
          const pick = String(form.get('product_pick') || '__new__');
          unitCost = Number(form.get('unit_cost'));
          if (pick === '__new__') {
            const brand = String(form.get('new_brand') || '').trim();
            const model = String(form.get('new_model') || '').trim();
            const image = selectedProductPhoto(form);
            if (!brand || !model) throw new Error('Merek dan model wajib diisi untuk model baru.');
            if (!image) throw new Error('Tambahkan foto model baru dari kamera atau galeri.');
            const imagePath = await uploadProductPhoto(image, crypto.randomUUID());
            newProduct = {name:`${brand} ${model}`.trim(),brand,model,specifications:productCopyValues(form).specifications,image_path:imagePath,warranty_months:1};
            productId = null;
          } else {
            productId = pick;
          }
        }
        const decision = String(form.get('decision') || '');
        let notes = String(form.get('notes') || '').trim();
        if (!finalQc && decision === 'repair_needed') {
          const issueType = String(form.get('issue_type') || '').trim();
          if (!issueType) throw new Error('Pilih jenis kendala agar Admin Pusat tahu tindakan yang perlu dilakukan.');
          notes = `[Kendala: ${issueType}] ${notes}`;
        }
        const { error } = await supabase.rpc('record_bulk_laptop_qc', {
          _stock_item_id:item.id,_product_id:productId,_new_product:newProduct,_unit_cost:unitCost,
          _decision:decision,_notes:notes,
          _serial_number:String(item.serial_number || '').trim(),_supplier_barcode:String(form.get('supplier_barcode') || item.supplier_barcode || '').trim(),
        });
        if (error) throw error;
      } else {
        const { error } = await supabase.rpc('decide_stock_qc', { _stock_item_id: item.id, _decision: form.get('decision'), _notes: String(form.get('notes')).trim(), _serial_number: String(item.serial_number || '').trim(), _supplier_barcode: String(item.supplier_barcode || '').trim() });
        if (error) throw error;
      }
      const decision = form.get('decision');
      toast(decision === 'available' ? 'Pemeriksaan lolos. Unit langsung masuk stok siap jual / mutasi.' : ['repair_needed','waiting_parts'].includes(decision) ? 'Pemeriksaan tersimpan. Unit masuk antrean Perbaikan unit Admin Pusat.' : 'Hasil pemeriksaan tersimpan.');
      await showPage(['repair_needed','waiting_parts'].includes(decision) ? 'qc_service' : 'qc_new');
    }, 'Simpan hasil QC');
  if (isBulkIntake && !finalQc) {
    const form = host.querySelector('#active-modal');
    const pick = form.querySelector('[name="product_pick"]');
    const newProductFields = form.querySelector('.qc-new-product');
    const syncProductPick = () => {
      const isNew = pick.value === '__new__';
      newProductFields.hidden = !isNew;
      form.new_brand.required = isNew;
      form.new_model.required = isNew;
    };
    pick.addEventListener('change', syncProductPick);
    const decisionField = form.querySelector('[name="decision"]');
    const issueField = form.querySelector('.qc-issue-type-field');
    const issueSelect = form.querySelector('[name="issue_type"]');
    const syncIssueField = () => {
      const needsIssue = decisionField.value === 'repair_needed';
      issueField.hidden = !needsIssue;
      issueSelect.required = needsIssue;
      if (!needsIssue) issueSelect.value = '';
    };
    decisionField.addEventListener('change', syncIssueField);
    syncIssueField();
    bindProductPhotoPicker(form);
    syncProductPick();
  }
}

async function workQcUnitModal(unit, job) {
  const requestId = crypto.randomUUID();
  const result = await supabase.from('stock_items').select('id,barcode,quantity,products(name,sku,category)').eq('branch_id', state.branchId).eq('status', 'available').gt('quantity', 0);
  if (result.error) return toast(result.error.message, true);
  const parts = (result.data || []).filter((item) => String(item.products?.category || '').toLowerCase() !== 'laptop');
  const existingParts = job.stock_repair_parts || [];
  const partRequired = job.status === 'waiting_parts' && !existingParts.length;
  const partOptions = parts.map((item) => `<option data-barcode="${esc(item.barcode)}" value="${item.id}">${esc(item.products?.name || 'Sparepart')} · tersedia ${item.quantity} · ${esc(item.barcode)}</option>`).join('');
  const priorParts = existingParts.length ? `<div class="notice full"><b>Part yang sudah tercatat</b>${existingParts.map((part) => `<div>${esc(part.product_name)} × ${Number(part.quantity)} · ${money(part.cost)}</div>`).join('')}</div>` : '';
  const host = openModal(`Kerjakan Unit · ${esc(unit.barcode)}`, `${esc(unit.products?.name || 'Laptop')} · pilih part internal bila diperlukan, isi hasil kerja, lalu loloskan setelah uji fungsi.`, `<div class="form-grid">
    ${priorParts}
    <div class="field full"><label>Part dari stok toko ${partRequired ? '(wajib untuk unit menunggu sparepart)' : '(opsional)'}</label><select name="part_stock_item_id" data-stock-picker ${partRequired ? 'required' : ''}><option value="">${partRequired ? 'Pilih sparepart internal' : 'Tidak ada sparepart tambahan'}</option>${partOptions}</select>${!parts.length ? '<small>Belum ada sparepart tersedia di stok Pusat.</small>' : ''}</div>
    <div class="field"><label>Jumlah part terpakai</label><input name="quantity" type="number" min="1" max="500" value="1" ${parts.length ? '' : 'disabled'} /></div>
    <div class="field"><label>Ongkos jasa tambahan (Rp)</label><input name="labor" type="number" min="0" max="1000000000" value="0" required /><small>Isi 0 bila tidak ada biaya jasa tambahan.</small></div>
    <div class="field full"><label>Jenis pekerjaan</label><select name="repair_category" required><option value="">Pilih tindakan</option><option>Penggantian / pemasangan sparepart</option><option>Perbaikan engsel</option><option>Perbaikan body / casing</option><option>Perbaikan speaker / audio</option><option>Perbaikan keyboard</option><option>Perbaikan layar</option><option>Perbaikan port / pengisian daya</option><option>Perbaikan motherboard</option><option>Perbaikan lain</option></select></div>
    <div class="field full"><label>Hasil pengerjaan dan uji fungsi</label><textarea name="resolution" required minlength="5" maxlength="1800" placeholder="Catat pekerjaan dan hasil uji fungsi laptop."></textarea></div>
    <label class="full"><input type="checkbox" name="final_check" required /> Saya sudah menguji fungsi akhir dan memastikan unit layak masuk stok.</label>
    <p class="field-hint full">Biaya sparepart mengurangi stok toko. Part dan jasa tersimpan pada riwayat perbaikan; unit hanya masuk stok siap jual/mutasi setelah tombol simpan ditekan.</p>
  </div>`, async (form) => {
    const partStockId = String(form.get('part_stock_item_id') || '');
    const labor = Number(form.get('labor'));
    const category = String(form.get('repair_category') || '').trim();
    const resolution = `[Tindakan Admin Pusat: ${category}] ${String(form.get('resolution') || '').trim()}`;
    if (partStockId) {
      checkError(await supabase.rpc('take_qc_sparepart', { _request_id: requestId, _repair_id: job.id, _stock_id: partStockId, _quantity: Number(form.get('quantity')) }));
      checkError(await supabase.rpc('record_qc_repair_labor',{_request_id:requestId,_repair_id:job.id,_labor_cost:labor}));
    }
    checkError(await supabase.rpc('complete_qc_repair', {_repair_id: job.id,_resolution: resolution,_labor_cost: partStockId ? 0 : labor,_final_check: form.get('final_check') === 'on'}));
    toast('Unit selesai dikerjakan dan masuk stok siap jual / mutasi.');
    await showPage('qc_service');
  }, 'Simpan laptop ke Stok Siap Jual/Mutasi');
  const partPicker = host.querySelector('[name="part_stock_item_id"]');
  const quantityInput = host.querySelector('[name="quantity"]');
  const syncPartQuantity = () => {
    const hasPart = Boolean(partPicker.value);
    quantityInput.disabled = !hasPart;
    quantityInput.required = hasPart;
  };
  partPicker.addEventListener('change', syncPartQuantity);
  syncPartQuantity();
}

async function fetchInventory(catalogOnly = false) {
  const productFields = catalogOnly ? 'id,name,sku,category,brand,model,specifications,image_path,retail_price,archived_at' : '*';
  const stockFields = catalogOnly ? 'product_id,branch_id,quantity,status' : 'id,product_id,branch_id,barcode,supplier_barcode,serial_number,supplier,quantity,status,acquisition_cost,warranty_until,warranty_code,opening_batch_id,intake_batch_id,created_at,qc_stage';
  const [products, stock] = await Promise.all([
    fetchAllRows(supabase.from('products').select(productFields).order('name')),
    fetchAllRows(supabase.from('stock_items').select(stockFields).eq('branch_id', state.branchId).neq('status', 'awaiting_qc_handover').order('created_at', { ascending: false })),
  ]);
  state.products = products;
  return { products: state.products, stock };
}

function activeIntakeBatchItems(batch) {
  return (batch.stock_items || []).filter((item) =>
    item.status !== 'withdrawn' && !item.test_archived_at && !item.test_archive_id
  );
}

function activeIntakeBatchQuantity(batch) {
  const laptop = String(batch.products?.category || '').toLowerCase() === 'laptop';
  return activeIntakeBatchItems(batch).reduce((sum, item) =>
    sum + (laptop ? 1 : Number(item.quantity || batch.unit_count || 1)), 0);
}

function intakeBatchStatusSummary(batch) {
  const counts = new Map();
  const laptop = String(batch.products?.category || '').toLowerCase() === 'laptop';
  for (const item of activeIntakeBatchItems(batch)) {
    const key = qcTrackingStatus(item);
    const quantity = laptop ? 1 : Number(item.quantity || batch.unit_count || 1);
    counts.set(key, (counts.get(key) || 0) + quantity);
  }
  const sorted = [...counts].sort((a,b) => b[1]-a[1]);
  return `<div class="intake-batch-status-summary">${sorted.slice(0,2).map(([key,count]) => `<span class="pill">${count} ${esc(qcTrackingLabels[key] || stockStatusText[key] || key)}</span>`).join('') || '<span class="field-hint">Unit tidak tersedia</span>'}${sorted.length > 2 ? `<span class="field-hint">+${sorted.slice(2).reduce((sum,row)=>sum+row[1],0)} unit dengan status lainnya</span>` : ''}</div>`;
}

async function openIntakeBatchUnits(batch, trigger) {
  trigger.disabled = true;
  try {
    const units = await fetchAllRows(supabase.from('stock_items').select('id,barcode,serial_number,quantity,branch_id,status,qc_stage,qc_at,qc_started_at,test_archived_at,test_archive_id,products(name,category)')
      .eq('organization_id', state.organization.id).eq('intake_batch_id', batch.id).neq('status', 'withdrawn').is('test_archived_at', null).is('test_archive_id', null).order('created_at'));
    if (!trigger.isConnected) return;
    const host = openModal('Detail unit penerimaan ' + batch.id.slice(0,8).toUpperCase(), `${batch.products?.name || 'Barang'} · ${Number(batch.unit_count)} unit diterima`,
      `<div class="form-grid"><div class="field"><label>Cari barcode, serial, atau produk</label><input type="search" id="batch-unit-search" /></div><div class="field"><label>Status</label><select id="batch-unit-status"><option value="">Semua status</option>${[...new Set(units.map(qcTrackingStatus))].map(key=>`<option value="${esc(key)}">${esc(qcTrackingLabels[key] || stockStatusText[key] || key)}</option>`).join('')}</select></div></div>
      <div class="table-wrap"><table><thead><tr><th>BARCODE / UNIT</th><th>STATUS</th><th>LOKASI SEKARANG</th></tr></thead><tbody>${units.map(item=>`<tr data-batch-unit-status="${esc(qcTrackingStatus(item))}" data-batch-unit-search="${esc([item.barcode,item.serial_number,item.products?.name].join(' ').toLowerCase())}"><td><button type="button" class="link-button" data-qc-unit-detail="${item.id}">${esc(item.barcode)} · Detail</button><div>${esc(item.products?.name || 'Barang')}</div><small>${esc(item.serial_number || 'Tanpa serial')}</small></td><td>${esc(qcTrackingLabels[qcTrackingStatus(item)] || stockStatusText[item.status] || item.status)}</td><td>${esc(branchName(item.branch_id))}</td></tr>`).join('')}<tr data-batch-units-empty><td colspan="3">Tidak ada unit yang cocok.</td></tr></tbody></table></div>`,null);
    const body = host.querySelector('tbody'), rows = [...host.querySelectorAll('[data-batch-unit-status]')], search = host.querySelector('#batch-unit-search'), status = host.querySelector('#batch-unit-status');
    const render = () => filterPagedRows(body,rows,row => (!status.value || row.dataset.batchUnitStatus === status.value) && row.dataset.batchUnitSearch.includes(search.value.trim().toLowerCase()),body.querySelector('[data-batch-units-empty]'));
    search.addEventListener('input',render); status.addEventListener('change',render); render(); bindQcUnitDetails(host);
  } catch(error) { toast(error.message || 'Detail batch belum bisa dimuat.',true); }
  finally { trigger.disabled = false; }
}

function laptopWorkflowGuide() {
  const host = openModal('Panduan alur laptop', 'Pilih jalur yang sesuai supaya unit tidak salah masuk ke katalog atau stok.', `<div class="laptop-workflow-guide">
    <div class="notice laptop-workflow-reminder"><b>Laptop baru datang atau borongan?</b><br />Jangan pilih Tambah Produk dulu. Catat unitnya dan periksa setiap barcode sebelum masuk stok.</div>
    <ol class="laptop-workflow-steps">
      <li><span>1</span><div><b>Input laptop baru masuk</b><small>Buka Penerimaan &amp; barcode → Input Laptop Baru Masuk. Isi supplier dan jumlah; aplikasi membuat satu barcode untuk setiap laptop.</small></div></li>
      <li><span>2</span><div><b>Periksa satu per satu</b><small>Buka Proses laptop → Cek unit masuk. Scan barcode, pilih atau catat model, isi modal beli, lalu tulis kondisi unit.</small></div></li>
      <li><span>3</span><div><b>Tentukan hasilnya</b><small>Normal: lolos ke stok siap jual/mutasi. Bermasalah: masuk Perbaikan unit, catat part/tindakan dan biaya, perbaiki lalu uji fungsi. Rusak berat: pindahkan ke Gudang Scrap.</small></div></li>
    </ol>
    <div class="laptop-workflow-product-note"><b>Kapan pakai Tambah Produk?</b><br />Untuk mendaftarkan data model/katalog yang normal dan siap dijual. Tombol ini tidak membuat unit, barcode, atau menambah jumlah stok.</div>
    <div class="laptop-workflow-guide-actions"><button type="button" class="btn" data-guide-intake>Unit baru / borongan</button><button type="button" class="btn primary" data-guide-product>Daftarkan produk normal</button></div>
  </div>`, null);
  host.querySelector('[data-guide-intake]')?.addEventListener('click', () => {
    host.innerHTML = '';
    showPage('receiving');
  });
  host.querySelector('[data-guide-product]')?.addEventListener('click', () => {
    host.innerHTML = '';
    productModal();
  });
}

async function receivingPage(page) {
  if (!canIntake()) throw new Error('Halaman ini hanya untuk pemilik dan operator penerimaan.');
  const [products, batches, queue, suppliers] = await Promise.all([
    fetchAllRows(supabase.from('products').select('*').order('name')).then((rows) => rows.filter((product) => !product.archived_at)),
    supabase.from('intake_batches').select('id,product_id,supplier,supplier_id,invoice_number,total_amount,amount_paid,due_date,unit_count,created_at,products(name,sku,category),suppliers(name,initials),stock_items!inner(status,barcode,quantity,qc_stage,qc_at,qc_started_at,test_archived_at,test_archive_id)').eq('branch_id', state.branchId).not('stock_items.status', 'eq', 'withdrawn').is('stock_items.test_archived_at', null).is('stock_items.test_archive_id', null).order('created_at', { ascending: false }).limit(20),
    fetchAllRows(supabase.from('stock_items').select('id,barcode,serial_number,supplier_barcode,product_id,intake_batch_id,created_at,test_archived_at,test_archive_id,products(name)').eq('branch_id', state.branchId).eq('status', 'pending_qc').is('test_archived_at', null).is('test_archive_id', null).order('created_at', { ascending: false })),
    fetchAllRows(supabase.from('suppliers').select('id,name,initials,phone').order('name')),
  ]);
  if (batches.error) throw batches.error;
  const pending = queue.filter((item) => !item.test_archived_at && !item.test_archive_id);
  const activeBatches = (batches.data || []).filter((batch) => activeIntakeBatchQuantity(batch) > 0);
  const batchRows = activeBatches.map((batch) => { const isBulkLaptop = batch.products?.sku === 'DL-BORONGAN-UNASSIGNED'; return `<tr><td class="product-name">${esc(batch.id.slice(0, 8).toUpperCase())}<div class="field-hint">${new Date(batch.created_at).toLocaleString('id-ID')}</div></td><td>${esc(batch.suppliers?.name || batch.supplier || '—')} ${batch.suppliers?.initials ? `<span class="pill blue">${esc(batch.suppliers.initials)}</span>` : ''}</td><td>${activeIntakeBatchQuantity(batch)} unit</td><td><b>${money(batch.total_amount)}</b><div class="field-hint">Modal unit hasil QC</div></td><td>${intakeBatchStatusSummary(batch)}<div class="intake-batch-status-actions"><button type="button" class="small-btn" data-intake-units="${batch.id}">Detail barcode & status</button></div></td><td><button class="small-btn" data-print-batch="${batch.id}">Cetak barcode</button>${canManage() ? `${isBulkLaptop ? '' : ` <button class="small-btn" data-edit-intake="${batch.id}">Edit</button>`} <button class="small-btn" data-delete-intake="${batch.id}">Hapus</button>${isBulkLaptop ? '' : ` <button type="button" class="small-btn" data-cancel-wrong-intake="${batch.id}">Batalkan salah input</button>`}` : ''}</td></tr>`; }).join('');
  page.innerHTML = `${header('Penerimaan & barcode', 'Input laptop baru dari supplier. Barcode dibuat per unit; model, kondisi, dan modal dicatat saat pemeriksaan Admin Pusat.', `<button class="btn" id="open-laptop-guide">Panduan alur laptop</button><button class="btn primary" id="new-intake">＋ Input Laptop Baru Masuk</button>`)}
    <div class="cards"><article class="card"><div class="card-label">Unit menunggu pemeriksaan Admin Pusat<span class="card-icon">▤</span></div><div class="card-value">${pending.length}</div><div class="card-sub">Cabang ${esc(branchName(state.branchId))}</div></article><article class="card"><div class="card-label">Penerimaan aktif terbaru<span class="card-icon">▦</span></div><div class="card-value">${activeBatches.length}</div><div class="card-sub">Maksimal 20 penerimaan aktif terakhir</div></article><article class="card"><div class="card-label">Alur berikutnya<span class="card-icon">→</span></div><div class="card-value" style="font-size:18px">Cek per barcode</div><div class="card-sub">Unit bermasalah ditangani di Perbaikan unit Admin Pusat</div></article></div>
    <section class="panel table-panel" data-intake-history><div class="panel-head"><div><div class="panel-title">Riwayat penerimaan laptop</div><div class="panel-sub">Unit uji coba, diarsipkan, atau dikeluarkan disembunyikan dari daftar ini. Satu penerimaan dapat berisi berbagai model.</div></div></div><div class="table-wrap"><table><thead><tr><th>KODE / WAKTU</th><th>SUPPLIER</th><th>JUMLAH</th><th>TOTAL BELANJA</th><th>STATUS UNIT</th><th>AKSI</th></tr></thead><tbody>${batchRows || '<tr><td colspan="6"><div class="empty"><b>Tidak ada penerimaan aktif</b>Unit uji coba, diarsipkan, atau dikeluarkan tidak ditampilkan di daftar utama.</div></td></tr>'}</tbody></table></div></section>
    <section class="panel table-panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">Unit menunggu pemeriksaan</div><div class="panel-sub">Cetak ulang label satuan jika ada yang rusak atau hilang.</div></div><input class="search" id="intake-search" placeholder="Cari kode unit / barcode atau produk" /></div><div class="table-wrap"><table><thead><tr><th>BARCODE</th><th>PRODUK</th><th>BATCH</th><th>DITERIMA</th><th>AKSI</th></tr></thead><tbody id="intake-rows">${pending.map((item) => `<tr><td class="product-name">${esc(item.barcode)}</td><td>${esc(item.products?.name || 'Produk')}</td><td>${esc(item.intake_batch_id?.slice(0,8).toUpperCase() || '—')}</td><td>${new Date(item.created_at).toLocaleString('id-ID')}</td><td><button class="small-btn" data-print-one="${item.id}">Cetak label</button>${canManage() ? ` <button type="button" class="small-btn" data-edit-intake-unit="${item.id}">Edit</button> <button type="button" class="small-btn" data-delete-intake-unit="${item.id}">Hapus</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">Tidak ada unit yang menunggu QC.</div></td></tr>'}</tbody></table></div></section>`;
  page.querySelector('#new-intake').textContent = 'Input Laptop Baru Masuk';
  page.querySelector('#open-laptop-guide')?.addEventListener('click', laptopWorkflowGuide);
  page.querySelector('#new-intake').insertAdjacentHTML('afterend',`${canAdminQc() ? '<button class="btn" id="open-bulk-qc">Terima Laptop Borongan</button> ' : ''}<button class="btn" id="new-parts-intake">Terima sparepart</button>`);
  if (page.querySelector('#open-bulk-qc')) page.querySelector('#open-bulk-qc').textContent = 'Periksa laptop masuk';
  page.querySelector('#open-bulk-qc')?.addEventListener('click', () => showPage('qc_new'));
  page.querySelector('#new-parts-intake').addEventListener('click', () => intakeBatchModal(products, suppliers, 'Sparepart'));
  page.querySelector('#new-intake').addEventListener('click', () => chooseBulkLaptopIntakeMode(suppliers));
  page.querySelectorAll('[data-intake-units]').forEach(button => button.addEventListener('click', () => { const batch = batches.data.find(row => row.id === button.dataset.intakeUnits); if (batch) openIntakeBatchUnits(batch,button); }));
  if (canManage()) {
    const history = document.createElement('button');
    history.type = 'button'; history.className = 'btn'; history.textContent = 'Riwayat pembatalan';
    page.querySelector('.head-actions').append(history);
    history.addEventListener('click', async () => {
      history.disabled = true;
      try {
        const rows = await fetchAllRows(supabase.from('intake_cancellations')
          .select('id,intake_batch_id,reason,cancelled_by_name,created_at,snapshot')
          .eq('organization_id', state.organization.id).eq('branch_id', state.branchId).order('created_at', {ascending: false}));
        const host = openModal('Riwayat pembatalan penerimaan', 'Koreksi salah input; bukan bukti pengembalian uang supplier.',
          `<div class="table-wrap"><table><thead><tr><th>WAKTU / PEMILIK</th><th>PENERIMAAN / BARCODE</th><th>KOREKSI</th><th>ALASAN</th></tr></thead><tbody>${rows.map(row => {
            const batch = row.snapshot?.batch || {};
            return `<tr><td>${new Date(row.created_at).toLocaleString('id-ID')}<div>${esc(row.cancelled_by_name)}</div></td>
              <td>${esc(row.snapshot?.product?.name || 'Produk')}<div>${esc(row.intake_batch_id.slice(0,8).toUpperCase())}</div>
              ${(row.snapshot?.stock_items || []).map(item => `<div>${esc(item.barcode)}</div>`).join('')}</td>
              <td>${Number(batch.unit_count || 0)} unit<div>Pembayaran salah input: ${money(batch.amount_paid)}</div>
              <div>Hutang dibatalkan: ${money(Math.max(0, Number(batch.total_amount || 0) - Number(batch.amount_paid || 0)))}</div></td><td>${esc(row.reason)}</td></tr>`;
          }).join('') || '<tr><td colspan="4">Belum ada pembatalan.</td></tr>'}</tbody></table></div>`, null);
        bindRecordPages(host.querySelector('.table-wrap'), [...host.querySelectorAll('tbody tr')]);
      } catch (error) { toast(error.message || 'Riwayat belum dapat dimuat. Pastikan migrasi pembatalan sudah dipasang.', true); }
      finally { history.disabled = false; }
    });
    page.querySelectorAll('[data-cancel-wrong-intake]').forEach(button => button.addEventListener('click', () => {
      const batch = batches.data.find(item => item.id === button.dataset.cancelWrongIntake);
      if (!batch) return;
      openModal('Batalkan penerimaan salah input', 'Khusus Pemilik. Seluruh batch dibatalkan sekaligus; produk katalog tetap tersimpan.',
        `<div class="notice"><b>${esc(batch.products?.name || 'Produk')}</b><p>${Number(batch.unit_count)} unit · ${esc(batch.supplier || '-')}</p>
        <p>Total pembelian ${money(batch.total_amount)} · Pembayaran tercatat ${money(batch.amount_paid)}</p>
        <p>Barcode: ${(batch.stock_items || []).map(item => esc(item.barcode || '-')).join(', ') || '-'}</p></div>
        <p>Unit dan barcode batch ini akan dihapus dari stok aktif. Catatan kas pembayaran yang salah akan dikoreksi dan hutang batch dihapus. Riwayat pembatalan disimpan.</p>
        <p>Ditolak jika unit sudah dijual, dimutasi, dipakai, diperbaiki, atau jumlahnya berubah. Jika uang benar-benar sudah dibayar, jangan gunakan fitur ini.</p>
        <div class="field"><label for="cancel-intake-reason">Alasan pembatalan</label><textarea id="cancel-intake-reason" name="reason" minlength="10" maxlength="1000" required placeholder="Contoh: penerimaan tercatat dua kali, termasuk pembayaran yang tidak terjadi."></textarea></div>
        <label><input type="checkbox" name="payment_was_input_error" required /> Saya memastikan tidak ada uang yang benar-benar keluar ke supplier untuk catatan ini; pembayaran yang tercatat hanya salah input.</label>`,
        async form => {
          checkError(await supabase.rpc('cancel_wrong_intake', {_id: batch.id, _reason: String(form.get('reason') || '').trim(), _payment_was_input_error: form.get('payment_was_input_error') === 'on'}));
          toast('Penerimaan dibatalkan. Stok, hutang, dan catatan kas terkait telah dikoreksi.');
          await showPage('receiving');
        }, 'Batalkan penerimaan');
    }));
  }

  page.querySelectorAll('[data-edit-intake]').forEach((button) => button.addEventListener('click', () => {
    const batch = batches.data.find((item) => item.id === button.dataset.editIntake);
    const due = Number(batch.amount_paid) < Number(batch.total_amount);
    openModal('Edit penerimaan', 'Ubah nomor nota dan tanggal jatuh tempo.', `<div class="form-grid"><div class="field"><label>Nomor nota</label><input name="invoice" value="${esc(batch.invoice_number || '')}" /></div>${due ? `<div class="field"><label>Jatuh tempo</label><input name="due" type="date" value="${esc(batch.due_date || '')}" required /></div>` : ''}</div>`, async (form) => {
      checkError(await supabase.rpc('manage_intake', { _id: batch.id, _delete: false, _invoice: form.get('invoice'), _due: form.get('due') || null }));
      toast('Penerimaan diperbarui.');
      await showPage('receiving');
    });
  }));
  page.querySelectorAll('[data-delete-intake]').forEach((button) => button.addEventListener('click', () => {
    openModal('Hapus penerimaan?', 'Unit dan barcode ikut dihapus. Penerimaan harus belum dibayar dan unitnya belum dipakai, dijual, atau dimutasi.', '', async () => {
      checkError(await supabase.rpc('manage_intake', { _id: button.dataset.deleteIntake, _delete: true, _invoice: null, _due: null }));
      toast('Penerimaan dihapus.');
      await showPage('receiving');
    }, 'Hapus penerimaan');
  }));
  page.querySelectorAll('[data-print-batch]').forEach((button) => button.addEventListener('click', async () => {
    const printWindow = window.open('', '_blank', 'width=760,height=720');
    if (!printWindow) return toast('Izinkan pop-up untuk mencetak label.', true);
    try { const { data, error } = await supabase.from('stock_items').select('barcode,supplier,quantity,status,test_archived_at,test_archive_id,suppliers(initials),products(name,sku,category)').eq('intake_batch_id', button.dataset.printBatch).order('created_at'); if (error) throw error; const labels=(data||[]).filter(item=>item.status!=='withdrawn'&&!item.test_archived_at&&!item.test_archive_id);if(!labels.length){printWindow.close();return toast('Semua barcode pada penerimaan ini sudah diarsipkan atau dikeluarkan.',true)}await printBarcodeLabels(labels[0]?.products?.category==='Laptop'?labels:labels.slice(0,1), printWindow); } catch (error) { printWindow.close(); toast(error.message, true); }
  }));
  page.querySelectorAll('[data-edit-intake-unit], [data-delete-intake-unit]').forEach((button) => button.addEventListener('click', () => {
    const remove = Boolean(button.dataset.deleteIntakeUnit);
    const item = pending.find((row) => row.id === (button.dataset.editIntakeUnit || button.dataset.deleteIntakeUnit));
    if (!item) return;
    const fields = `<div class="form-grid"><div class="field"><label for="intake-unit-serial">Nomor seri</label><input id="intake-unit-serial" name="serial" maxlength="160" value="${esc(item.serial_number || '')}" /></div><div class="field"><label for="intake-unit-supplier-barcode">Barcode supplier</label><input id="intake-unit-supplier-barcode" name="supplier_barcode" maxlength="160" value="${esc(item.supplier_barcode || '')}" /></div></div>`;
    openModal(remove ? 'Hapus unit penerimaan?' : 'Edit unit penerimaan',
      remove ? `Unit ${esc(item.barcode)} akan dikeluarkan dari antrean QC dan jumlah penerimaan.` : `Barcode internal ${esc(item.barcode)}`,
      remove ? '' : fields, async (form) => {
        checkError(await supabase.rpc('manage_pending_intake_unit', {
          _id: item.id, _remove: remove, _serial: form.get('serial'), _supplier_barcode: form.get('supplier_barcode')
        }));
        await showPage('receiving');
        toast(remove ? 'Unit penerimaan dihapus.' : 'Unit penerimaan diperbarui.');
      }, remove ? 'Hapus unit' : 'Simpan unit');
  }));
  page.querySelectorAll('[data-print-one]').forEach((button) => button.addEventListener('click', async () => {
    const printWindow = window.open('', '_blank', 'width=500,height=400');
    if (!printWindow) return toast('Izinkan pop-up untuk mencetak label.', true);
    try { const { data, error } = await supabase.from('stock_items').select('barcode,supplier,suppliers(initials),products(name,sku,category)').eq('id', button.dataset.printOne).single(); if (error) throw error; await printBarcodeLabels([data], printWindow); } catch (error) { printWindow.close(); toast(error.message, true); }
  }));
  const intakeBody = page.querySelector('#intake-rows');
  const intakeRows = [...intakeBody.querySelectorAll('tr')];
  const intakeSearch = page.querySelector('#intake-search');
  const filterIntake = () => {
    const query = intakeSearch.value.trim().toLowerCase();
    filterPagedRows(intakeBody, intakeRows, (row) => row.textContent.toLowerCase().includes(query));
  };
  intakeSearch.addEventListener('input', filterIntake);
  filterIntake();
}

function setupSparepartFields(form) {
  const types = {
    SSD: ['Kapasitas (contoh: 256GB)', 'Antarmuka (SATA / NVMe)', 'Ukuran (2.5 inci / M.2 2280)'],
    'Hard disk': ['Kapasitas (contoh: 1TB)', 'Antarmuka (SATA)', 'Ukuran / RPM'],
    RAM: ['Kapasitas (contoh: 8GB)', 'Generasi (DDR3 / DDR4 / DDR5)', 'Kecepatan / SODIMM'],
    LCD: ['Ukuran layar (inci)', 'Resolusi', 'Konektor / jumlah pin'],
    Keyboard: ['Model laptop yang cocok', 'Layout keyboard', 'Backlight / konektor'],
    Baterai: ['Kode / part number baterai', 'Kapasitas / tegangan', 'Model laptop yang cocok'],
    'Charger / adaptor': ['Daya / tegangan / arus', 'Ukuran konektor', 'Model laptop yang cocok'],
    'Kipas / heatsink': ['Model laptop yang cocok', 'Kode sparepart', 'Spesifikasi tambahan'],
    'Casing / engsel': ['Model laptop yang cocok', 'Bagian / posisi', 'Spesifikasi tambahan'],
    'Kabel / flex': ['Model laptop yang cocok', 'Kode / konektor', 'Spesifikasi tambahan'],
    Lainnya: ['Nama / jenis sparepart', 'Spesifikasi', 'Kompatibilitas']
  };
  const container = form.querySelector('.new-product-fields');
  container.insertAdjacentHTML('afterbegin', `<div class="field full"><label>Jenis sparepart</label><select name="part_type">${Object.keys(types).map(type=>`<option>${esc(type)}</option>`).join('')}</select></div>${[0,1,2].map(index=>`<div class="field"><label data-part-spec-label="${index}"></label><input name="part_spec_${index}" /></div>`).join('')}`);
  form.new_model.type = 'hidden'; form.new_model.closest('.field').hidden = true;
  form.new_category.closest('.field').hidden = true;
  let manualName = false;
  const sync = () => {
    types[form.part_type.value].forEach((label,index)=>{
      form.querySelector(`[data-part-spec-label="${index}"]`).textContent=label;
    });
    const specs=[0,1,2].map(index=>form.elements.namedItem(`part_spec_${index}`).value.trim());
    form.new_model.value=[form.part_type.value,...specs].filter(Boolean).join(' | ');
    if(!manualName)form.new_name.value=[form.part_type.value,form.new_brand.value.trim(),...specs].filter(Boolean).join(' ');
  };
  form.part_type.addEventListener('change',()=>{[0,1,2].forEach(index=>form.elements.namedItem(`part_spec_${index}`).value='');sync();});
  [form.new_brand,...[0,1,2].map(index=>form.elements.namedItem(`part_spec_${index}`))].forEach(input=>input.addEventListener('input',sync));
  form.new_name.addEventListener('input',()=>{manualName=Boolean(form.new_name.value.trim());sync();});
  sync();
}

function intakeBatchModal(products, suppliers, kind = 'Laptop') {
  if (kind === 'Laptop') return bulkLaptopIntakeModal(suppliers);
  if (kind === 'Sparepart') return cashSparepartIntakeModal(products, suppliers);
  products = products.filter(product => !product.archived_at && (kind === 'Sparepart' ? product.category === 'Sparepart' : String(product.category).toLowerCase() === 'laptop'));
  const options = products.map((p) => `<option value="${p.id}" data-cost="${Number(p.cost_price || 0)}" data-image="${esc(p.image_path || '')}">${esc(p.name)} · ${esc(p.sku)}</option>`).join('');
  const supplierOptions = suppliers.map((supplier,index) => `<option value="${supplier.id}" data-name="${esc(supplier.name)}" data-phone="${esc(supplier.phone || '')}" ${index === 0 ? 'selected' : ''}>${esc(supplier.name)} · ${esc(supplier.initials)}</option>`).join('');
  const host = openModal('Catat sparepart masuk', 'Satu penerimaan mengelompokkan barang dari supplier/nota yang sama, menghitung modal dan hutangnya, serta menautkan barcode lot.', `<div class="intake-layout"><div class="form-grid">${branchField('branch_id', state.branchId, true)}<div class="field"><label>Produk / barang</label><select name="product_id" required>${options}<option value="__new__">＋ Barang baru, belum ada di produk</option></select></div><div class="field"><label>Jumlah unit masuk</label><input name="quantity" type="number" min="1" max="500" value="1" required /><small class="field-hint">Sparepart: satu stok lot sesuai jumlah.</small></div><div class="new-product-fields form-grid full" hidden><div class="field"><label>Nama barang baru</label><input name="new_name" placeholder="Contoh: SSD Samsung 256GB" /></div><div class="field"><label>SKU (opsional)</label><input name="new_sku" placeholder="Dibuat otomatis kalau kosong" /></div><div class="field"><label>Brand</label><input name="new_brand" /></div><div class="field"><label>Tipe</label><input name="new_model" /></div><div class="field"><label>Kategori</label><select name="new_category"><option>Sparepart</option><option>Aksesori</option><option>Lainnya</option></select></div><div class="field intake-sale-price" hidden><label>Harga end user</label><input name="new_retail" ${isCentralAdmin() ? 'readonly' : ''} type="number" min="0" value="0" /></div><div class="field intake-sale-price" hidden><label>Harga reseller (opsional)</label><input name="new_reseller" ${isCentralAdmin() ? 'readonly' : ''} type="number" min="0" value="0" /></div></div>${productPhotoPicker(products[0]?.image_path || '', false)}</div><div class="form-grid"><div class="field full"><label>Supplier</label><select name="supplier_pick"><option value="__new__">＋ Supplier baru</option>${supplierOptions}</select></div><div class="new-supplier-fields form-grid full"><div class="field"><label>Nama supplier baru</label><input name="supplier_name" placeholder="Contoh: Asep" required /></div><div class="field"><label>Telepon supplier</label><input name="supplier_phone" placeholder="Opsional" /></div></div><div class="field"><label>No. invoice / nota</label><input name="invoice_number" placeholder="Opsional" /></div><div class="field"><label>Modal beli per unit</label><small class="field-hint">Dipakai untuk menghitung tagihan supplier dan modal stok.</small><input name="unit_cost" type="number" min="0" value="0" required /></div><div class="field"><label>Total tagihan supplier · jumlah × modal/unit</label><input name="total_amount" type="text" value="Rp 0" readonly /></div><div class="field"><label>Dibayar sekarang</label><input name="amount_paid" type="number" min="0" value="0" step="1" required /><small class="field-hint" data-intake-balance aria-live="polite"></small><button type="button" class="small-btn" data-pay-in-full>Bayar lunas</button></div><div class="field debt-date" hidden><label>Jatuh tempo hutang</label><input name="due_date" type="date" /></div></div></div><div class="notice" style="margin-top:12px">Sisa tagihan otomatis dihitung dari total penerimaan dikurangi pembayaran awal. Sparepart langsung masuk stok lot. Harga jual dan reseller diatur di Produk & stok.</div>`, async (form) => {
    const printWindow = window.open('', '_blank', 'width=760,height=720');
    const isNew = form.get('product_id') === '__new__';
    const existingProduct = products.find((product) => product.id === form.get('product_id'));
    if (isNew && !String(form.get('new_name')).trim()) { printWindow?.close(); throw new Error('Nama barang baru wajib diisi.'); }
    const photoFile = selectedProductPhoto(form);
    let imagePath = existingProduct?.image_path || '';

    if (photoFile) { imagePath = await uploadProductPhoto(photoFile, crypto.randomUUID()); if (!isNew) { const photoResult = await supabase.rpc('set_product_image', { _product_id: existingProduct.id, _image_path: imagePath }); if (photoResult.error) { printWindow?.close(); throw photoResult.error; } } }
    const { data: batchId, error } = await supabase.rpc('receive_stock_batch_financial', {
      _branch_id: form.get('branch_id'), _product_id: isNew ? null : form.get('product_id'),
      _new_product: isNew ? { name: String(form.get('new_name')).trim(), sku: String(form.get('new_sku')).trim(), brand: String(form.get('new_brand')).trim(), model: String(form.get('new_model')).trim(), category: kind, warranty_months: kind === 'Sparepart' ? 0 : 1, cost_price: Number(form.get('unit_cost') || 0), retail_price: isCentralAdmin() || kind === 'Laptop' ? 0 : Number(form.get('new_retail') || 0), reseller_price: isCentralAdmin() || kind === 'Laptop' ? 0 : Number(form.get('new_reseller') || 0), image_path: imagePath } : null,
      _supplier_name: form.get('supplier_pick') === '__new__' ? String(form.get('supplier_name')).trim() : host.querySelector(`select[name="supplier_pick"] option[value="${CSS.escape(form.get('supplier_pick'))}"]`)?.dataset.name || '', _supplier_phone: form.get('supplier_pick') === '__new__' ? String(form.get('supplier_phone')).trim() : host.querySelector(`select[name="supplier_pick"] option[value="${CSS.escape(form.get('supplier_pick'))}"]`)?.dataset.phone || '', _invoice_number: String(form.get('invoice_number')).trim(),
      _quantity: Number(form.get('quantity')), _total_amount: Number(form.get('unit_cost')), _amount_paid: Number(form.get('amount_paid')), _due_date: form.get('due_date') || null,
    });
    if (error) { printWindow?.close(); throw error; }
    const { data, error: itemError } = await supabase.from('stock_items').select('barcode,supplier,quantity,suppliers(initials),products(name,sku,category)').eq('intake_batch_id', batchId).order('created_at');
    if (itemError) { printWindow?.close(); throw itemError; }
    const labels=data||[],serialized=labels[0]?.products?.category==='Laptop',toPrint=serialized?labels:labels.slice(0,1);
    if (printWindow) await printBarcodeLabels(toPrint, printWindow); else toast('Stok tersimpan. Izinkan pop-up, lalu cetak label dari daftar batch.');
    const supplierLabel = form.get('supplier_pick') === '__new__' ? String(form.get('supplier_name') || '').trim() : host.querySelector(`select[name="supplier_pick"] option[value="${CSS.escape(form.get('supplier_pick'))}"]`)?.dataset.name;
    toast(serialized?`${labels.length} barcode unik laptop dibuat. Label supplier ${supplierLabel||'SUP'} siap dicetak.`:`${Number(labels[0]?.quantity||0)} unit sparepart masuk sebagai stok lot. Satu barcode lot dibuat; supplier ${supplierLabel||'SUP'}.`);
    await showPage(kind === 'Sparepart' ? 'parts_stock' : 'receiving');
  }, 'Simpan penerimaan & cetak label');
  const form = host.querySelector('#active-modal');
  const sparepart = kind === 'Sparepart';
  host.querySelector('h2').textContent = sparepart ? 'Catat sparepart masuk' : 'Terima unit laptop';
  form.new_category.innerHTML = `<option>${kind}</option>`;
  form.querySelector('.notice').textContent = sparepart ? 'Sparepart langsung masuk stok Pusat, satu barcode lot untuk jumlah yang diterima. Tidak melalui QC laptop. Pemakaian teknisi mengurangi stok lot dan melekatkan modal ke unit laptop.' : 'Setiap laptop mendapat barcode unik. Admin Pusat memeriksa dan meloloskan tiap unit ke stok siap jual / mutasi.';
  form.quantity.closest('.field').querySelector('.field-hint').textContent = sparepart ? 'Jumlah keping / buah. Satu barcode lot untuk penerimaan ini.' : 'Satu barcode unik untuk setiap unit laptop.';
  form.new_name.placeholder = sparepart ? 'Contoh: SSD Samsung 256GB SATA' : 'Contoh: Lenovo ThinkPad T14';
  if (sparepart) setupSparepartFields(form);
  form.classList.add('intake-modal');
  const syncTotal = () => { const total=Math.max(0,Number(form.quantity.value||0))*Math.max(0,Number(form.unit_cost.value||0));form.querySelector('[name="total_amount"]').value=money(total); };
  const syncSalePriceFields = () => {
    form.querySelectorAll('.intake-sale-price').forEach((field) => { field.hidden = form.new_category.value === 'Laptop'; });
  };
  form.new_category.addEventListener('change', syncSalePriceFields);
  syncSalePriceFields();
  const syncProductFields = () => { const isNew = form.product_id.value === '__new__'; const option = form.querySelector('select[name="product_id"] option:checked'); form.querySelector('.new-product-fields').hidden = !isNew; form.new_name.required = isNew; if (sparepart) form.elements.namedItem('part_spec_0').required = isNew; if (!isNew) form.unit_cost.value = option?.dataset.cost || 0; else form.unit_cost.value = 0; const hasFile = form.product_photo_file.files.length || form.product_photo_camera.files.length; if (!hasFile) { const imagePath = isNew ? '' : option?.dataset.image || ''; const preview = form.querySelector('[data-photo-preview]'); const url = productImageUrl(imagePath); preview.innerHTML = url ? `<img src="${url}" alt="Foto produk" />` : '<span>Foto belum tersedia · opsional</span>'; } syncTotal(); };
  const syncSupplierFields = () => { const fresh = form.supplier_pick.value === '__new__'; form.querySelector('.new-supplier-fields').hidden = !fresh; form.supplier_name.required = fresh; };
  const syncDebtFields = () => {
    const total = Number(form.quantity.value || 0) * Number(form.unit_cost.value || 0);
    const paid = Number(form.amount_paid.value || 0);
    const balance = total - paid;
    const due = form.querySelector('.debt-date');
    due.hidden = balance <= 0;
    due.querySelector('input').required = balance > 0;
    form.amount_paid.setCustomValidity(balance < 0 ? 'Pembayaran melebihi total tagihan.' : '');
    form.querySelector('[data-intake-balance]').textContent = balance < 0
      ? 'Pembayaran melebihi total tagihan.'
      : 'Dibayar ' + money(paid) + ' · Sisa tagihan ' + money(balance);
  };
  form.querySelector('[data-pay-in-full]').addEventListener('click', () => {
    form.amount_paid.value = Number(form.quantity.value || 0) * Number(form.unit_cost.value || 0);
    syncDebtFields();
  });
  bindProductPhotoPicker(form);
  form.product_id.addEventListener('change', () => { syncProductFields(); syncDebtFields(); });
  form.supplier_pick.addEventListener('change', syncSupplierFields);
  form.quantity.addEventListener('input', () => { syncTotal(); syncDebtFields(); });
  form.unit_cost.addEventListener('input', () => { syncTotal(); syncDebtFields(); });
  form.amount_paid.addEventListener('input', syncDebtFields);
  syncProductFields(); syncSupplierFields(); syncTotal(); syncDebtFields();
}

function cashSparepartIntakeModal(products, suppliers) {
  products = products.filter(product => !product.archived_at && product.category === 'Sparepart');
  const options = products.map(product => `<option value="${product.id}" data-cost="${Number(product.cost_price || 0)}" data-image="${esc(product.image_path || '')}">${esc(product.name)} · ${esc(product.sku)}</option>`).join('');
  const host = openModal('Catat sparepart masuk', 'Untuk stok kebutuhan toko dan teknisi. Sparepart tidak dijual.', `<input type="hidden" name="branch_id" value="${esc(state.branchId)}" /><div class="form-grid"><div class="field full"><label>Nama barang</label><select name="product_id" required>${options}<option value="__new__">＋ Nama barang baru</option></select></div><div class="field full new-part-name" hidden><label>Nama barang</label><input name="new_name" placeholder="Contoh: SSD 128GB NVMe" /></div><div class="field"><label>Jumlah barang</label><input name="quantity" type="number" min="1" max="500" value="1" required /></div><div class="field"><label>Harga produk per unit</label><input name="unit_price" type="number" min="1" step="1" value="0" required /></div><div class="field full"><label>TOTAL</label><input name="total_amount" type="text" value="Rp 0" readonly /></div></div>`, async form => {
    const isNew = form.get('product_id') === '__new__';
    const name = String(isNew ? form.get('new_name') : products.find(product => product.id === form.get('product_id'))?.name || '').trim();
    const quantity = Number(form.get('quantity'));
    const unitPrice = Number(form.get('unit_price'));
    if (!name) throw new Error('Nama barang wajib diisi.');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) throw new Error('Jumlah barang harus antara 1 dan 500.');
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) throw new Error('Harga produk per unit harus lebih dari nol.');
    const { error } = await supabase.rpc('receive_internal_sparepart', {
      _branch_id: form.get('branch_id'), _product_id: isNew ? null : form.get('product_id'),
      _new_product_name: isNew ? name : null, _quantity: quantity, _unit_price: unitPrice,
    });
    if (error) throw error;
    toast(`${quantity} ${name} masuk ke stok sparepart. Total ${money(quantity * unitPrice)} tercatat di arus kas.`);
    await showPage('parts_stock');
  }, 'Simpan sparepart');
  const form = host.querySelector('#active-modal');
  const product = form.querySelector('[name="product_id"]');
  const newName = form.querySelector('.new-part-name');
  const price = form.querySelector('[name="unit_price"]');
  const syncProduct = () => {
    const isNew = product.value === '__new__';
    const selected = product.selectedOptions[0];
    newName.hidden = !isNew;
    form.new_name.required = isNew;
    if (!isNew) price.value = selected?.dataset.cost || '0';
    syncTotal();
  };
  const syncTotal = () => { form.total_amount.value = money(Math.max(0, Number(form.quantity.value || 0)) * Math.max(0, Number(price.value || 0))); };
  product.addEventListener('change', syncProduct);
  form.quantity.addEventListener('input', syncTotal);
  price.addEventListener('input', syncTotal);
  syncProduct();
}

function chooseBulkLaptopIntakeMode(suppliers) {
  const host = openModal('Pilih cara input laptop baru', 'Gunakan cara manual seperti biasa, atau ikuti panduan langkah demi langkah.', `<div class="form-grid">
    <button type="button" class="panel" data-bulk-mode="manual" style="text-align:left;cursor:pointer"><b>Input manual</b><div class="field-hint">Langsung isi supplier dan jumlah, lalu proses QC dari halaman yang tersedia.</div></button>
    <button type="button" class="panel" data-bulk-mode="wizard" style="text-align:left;cursor:pointer"><b>Wizard terpandu</b><div class="field-hint">Aplikasi membantu dari input, pemeriksaan tiap barcode, perbaikan Admin bila diperlukan, sampai stok siap jual / mutasi.</div></button>
  </div>`, null);
  host.querySelectorAll('[data-bulk-mode]').forEach(button => button.addEventListener('click', () => {
    host.innerHTML = '';
    bulkLaptopIntakeModal(suppliers, button.dataset.bulkMode === 'wizard');
  }));
}

function bulkLaptopIntakeModal(suppliers, wizard = false) {
  const supplierOptions = suppliers.map((supplier, index) => `<option value="${supplier.id}" data-name="${esc(supplier.name)}" data-phone="${esc(supplier.phone || '')}" ${index === 0 ? 'selected' : ''}>${esc(supplier.name)}${supplier.initials ? ` · ${esc(supplier.initials)}` : ''}</option>`).join('');
  const host = openModal(wizard ? 'Wizard · Input Laptop Baru Masuk' : 'Input Laptop Baru Masuk', wizard ? 'Langkah 1 dari 3 · Masukkan supplier dan jumlah. Setelah barcode dicetak, periksa setiap laptop satu per satu.' : 'Masukkan supplier dan jumlah laptop. Barcode unik dibuat untuk setiap unit; merek, spesifikasi, modal, dan kondisi dicatat Admin Pusat saat pemeriksaan.', `<input type="hidden" name="branch_id" value="${esc(centralBranch()?.id || state.branchId)}" />${wizard ? '<div class="notice full"><b>Alur wizard:</b> Input & cetak barcode → Admin memeriksa tiap unit → Jika ada kendala, Admin melakukan perbaikan dan meloloskan unit ke stok siap jual / mutasi.</div>' : ''}<div class="form-grid"><div class="field full"><label>Supplier</label><select name="supplier_pick"><option value="__new__">＋ Supplier baru</option>${supplierOptions}</select></div><div class="new-supplier-fields form-grid full"><div class="field"><label>Nama supplier</label><input name="supplier_name" placeholder="Nama supplier" required /></div><div class="field"><label>Nomor telepon</label><input name="supplier_phone" placeholder="Opsional" /></div></div><div class="field"><label>Jumlah laptop</label><input name="quantity" type="number" min="1" max="500" value="1" required /><small class="field-hint">Satu barcode unik untuk setiap laptop, termasuk jika merek dan modelnya berbeda.</small></div></div><div class="notice" style="margin-top:12px">Pembelian dicatat sebagai tunai. Tidak ada hutang supplier. Modal tiap unit dicatat Admin Pusat pada pemeriksaan.</div>`, async (form) => {
    const printWindow = window.open('', '_blank', 'width=760,height=720');
    if (printWindow) writeBarcodeWindowMessage(printWindow, 'Menyiapkan barcode', 'Penerimaan sedang disimpan. Barcode per laptop akan tampil sebentar lagi.');
    const selected = form.get('supplier_pick');
    const supplier = selected === '__new__' ? String(form.get('supplier_name') || '').trim() : host.querySelector(`select[name="supplier_pick"] option[value="${CSS.escape(selected)}"]`)?.dataset.name || '';
    const phone = selected === '__new__' ? String(form.get('supplier_phone') || '').trim() : host.querySelector(`select[name="supplier_pick"] option[value="${CSS.escape(selected)}"]`)?.dataset.phone || '';
    if (!supplier) { printWindow?.close(); throw new Error('Supplier wajib dipilih atau dibuat.'); }
    const expectedQuantity = Number(form.get('quantity'));
    const { data: batchId, error } = await supabase.rpc('receive_bulk_laptop_batch', {
      _branch_id: form.get('branch_id'), _supplier_name: supplier, _supplier_phone: phone, _quantity: expectedQuantity,
    });
    if (error) { printWindow?.close(); throw error; }
    const { data, error: itemError } = await supabase.from('stock_items').select('barcode,supplier,quantity,suppliers(initials),products(name,sku,category)').eq('intake_batch_id', batchId).order('created_at');
    if (itemError) {
      writeBarcodeWindowMessage(printWindow, 'Barcode belum dapat dimuat', 'Penerimaan sudah tersimpan. Tutup jendela ini, lalu buka riwayat penerimaan dan pilih Cetak barcode untuk mencoba lagi.', true);
      toast(`Penerimaan ${expectedQuantity} unit tersimpan, tetapi daftar barcode gagal dimuat. Jangan input ulang; cetak ulang dari riwayat penerimaan.`, true);
    } else if (!printWindow) {
      toast(`Penerimaan ${expectedQuantity} unit tersimpan. Pop-up diblokir; cetak barcode dari riwayat penerimaan.`, true);
    } else {
      const labels = data || [];
      const printed = await printBarcodeLabels(labels, printWindow);
      if (printed && labels.length !== expectedQuantity) {
        toast(`Penerimaan ${expectedQuantity} unit tersimpan; ${labels.length} dari ${expectedQuantity} label termuat. Cetak ulang dari riwayat untuk memastikan semua barcode tercetak.`, true);
      } else if (printed) {
        toast(`${labels.length} barcode unik laptop dibuat untuk supplier ${supplier}.`);
      }
    }
    setQcWizardBatch(wizard ? batchId : '');
    await showPage(wizard ? 'qc_new' : 'receiving');
  }, 'Simpan & cetak barcode');
  const form = host.querySelector('#active-modal');
  const syncSupplier = () => {
    const fresh = form.supplier_pick.value === '__new__';
    form.querySelector('.new-supplier-fields').hidden = !fresh;
    form.supplier_name.required = fresh;
  };
  form.supplier_pick.addEventListener('change', syncSupplier);
  syncSupplier();
}

function writeBarcodeWindowMessage(printable, title, message, error = false) {
  if (!printable) return;
  try {
    printable.document.open();
    printable.document.write(`<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1f6f2;color:#173b2b;font:15px Arial,sans-serif}.message{max-width:520px;margin:24px;padding:28px;border:1px solid #d6e6da;border-radius:16px;background:#fff;box-shadow:0 12px 35px #173b2b12}.message h1{margin:0 0 10px;font-size:20px}.message p{margin:0;color:#65766b;line-height:1.6}.message.error{border-top:4px solid #b84b36}</style><main class="message${error ? ' error' : ''}"><h1>${esc(title)}</h1><p>${esc(message)}</p></main></html>`);
    printable.document.close();
  } catch {}
}

async function printBarcodeLabels(items, printable = null) {
  if (!printable) printable = window.open('', '_blank', 'width=980,height=820');
  if (!printable) { toast('Izinkan pop-up untuk membuka pratinjau barcode.', true); return false; }
  if (!items?.length) {
    writeBarcodeWindowMessage(printable, 'Barcode belum ditemukan', 'Data penerimaan tersimpan, tetapi daftar barcode belum berhasil dimuat. Tutup jendela ini lalu cetak ulang dari riwayat penerimaan.', true);
    toast('Data barcode belum berhasil dimuat. Cetak ulang dari riwayat penerimaan.', true);
    return false;
  }
  writeBarcodeWindowMessage(printable, 'Menyiapkan barcode', `Sedang membuat ${items.length} label barcode. Jendela ini akan menampilkan pratinjau setelah selesai.`);
  let JsBarcode, QRCode;
  try { [{ default: JsBarcode }, { default: QRCode }] = await Promise.all([import('jsbarcode'), import('qrcode')]); }
  catch (error) {
    writeBarcodeWindowMessage(printable, 'Pratinjau barcode gagal', error.message || 'Modul cetak barcode gagal dimuat. Cetak ulang dari riwayat penerimaan.', true);
    toast('Modul cetak barcode gagal dimuat. Penerimaan tetap tersimpan; cetak ulang dari riwayat.', true);
    return false;
  }
  let labels;
  try {
    labels = (await Promise.all(items.map(async (item) => {
      if (!item.barcode) throw new Error('Ada unit penerimaan tanpa kode barcode.');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      JsBarcode(svg, item.barcode, { format: 'CODE128', displayValue: false, font: 'Arial', fontSize: 9, height: 64, margin: 12, lineColor: '#000000', background: '#ffffff' });
      const supplier = barcodeSupplierInitials(item);
      const qr = await QRCode.toString(item.barcode, { type: 'svg', errorCorrectionLevel: 'M', margin: 4 });
      const codeLines = String(item.barcode).match(/.{1,9}/g) || [];
      return `<article class="label"><div class="linear-label"><strong>DL${supplier ? ` · ${esc(supplier)}` : ''}</strong>${svg.outerHTML}<small class="barcode-value">${esc(item.barcode)}</small></div><div class="qr-label"><div class="unit-qr">${qr}</div><div class="qr-label-text"><strong>DL${supplier ? ` · ${esc(supplier)}` : ''}</strong><small class="barcode-value" aria-label="${esc(item.barcode)}">${codeLines.map(line=>`<span>${esc(line)}</span>`).join('')}</small></div></div></article>`;
    }))).join('');
  } catch (error) {
    writeBarcodeWindowMessage(printable, 'Pratinjau barcode gagal', error.message || 'Label barcode gagal dibuat. Cetak ulang dari riwayat penerimaan.', true);
    toast('Label barcode gagal dibuat. Penerimaan tetap tersimpan; cetak ulang dari riwayat.', true);
    return false;
  }
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem('digi-label-settings')) || {}; } catch {}
  const isLaptopBatch=items.every((item)=>item.products?.category==='Laptop');
  try {
    printable.document.open();
    printable.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Pratinjau barcode Digi-Laptop</title><style>
    *{box-sizing:border-box}body{font:14px Arial;color:#17201b;margin:0;background:#eef2ee}.toolbar{position:sticky;top:0;z-index:2;background:#fff;border-bottom:1px solid #ccd5cd;padding:14px 20px;display:flex;gap:12px;align-items:end;flex-wrap:wrap}.toolbar label{display:grid;gap:5px;font-size:12px}.toolbar input,.toolbar select,.toolbar button{height:36px;border:1px solid #aebcaf;border-radius:0;padding:0 9px;background:white}.toolbar button{background:#075c37;color:white;font-weight:bold;padding:0 16px;cursor:pointer}.toolbar .count{margin-right:auto;font-weight:bold}.sheets{padding:18px;overflow-x:auto;display:grid;justify-items:center;gap:18px}.sheet{background:white;box-shadow:0 3px 16px #0002;padding:8mm;display:grid;grid-template-columns:repeat(var(--cols),var(--lw));grid-auto-rows:var(--lh);gap:3mm;align-content:start;justify-content:start;overflow:hidden}.label{border:1px solid #59655d;padding:1mm;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;text-align:center;break-inside:avoid;overflow:hidden}.label strong{font-size:8px;line-height:1;letter-spacing:.04em}.label span{font-size:8px;margin-top:2px}.label svg{width:100%;height:var(--barcode-h);max-height:75%;margin:0}.label small{font-size:7px}.label .barcode-value{font-size:8px;line-height:1.1;font-weight:700;letter-spacing:.03em;white-space:nowrap}.status{font-size:12px;color:#66756a}@media screen and (max-width:760px){.sheets{justify-items:start}}@media print{body{background:#fff}.toolbar,.status{display:none!important}.sheets{padding:0;gap:0;overflow:visible}.sheet{box-shadow:none;margin:0;break-after:page;page-break-after:always}.sheet:last-child{break-after:auto;page-break-after:auto}}
      .toolbar [hidden]{display:none}.roll-settings{display:flex;gap:8px;flex-wrap:wrap}.roll-settings input{width:76px}
    .sheet.roll{padding:var(--roll-top) 0 0 var(--roll-left);gap:0 var(--roll-gap)}
    .roll .label{border:0;padding:0 1mm;justify-content:flex-start;color:#000}
    .roll .label strong{display:none}.roll .label svg{height:8mm;max-height:none;flex:none}
    .roll .barcode-value{margin-top:1mm;font-size:7pt;letter-spacing:0}
    .linear-label{display:flex;flex-direction:column;align-items:center;width:100%;height:100%;justify-content:center}
    .qr-label{display:none;width:100%;height:100%;align-items:center;justify-content:center;gap:1mm}
    body.unit-qr-mode .linear-label{display:none}body.unit-qr-mode .qr-label{display:flex}
    .unit-qr{width:var(--qr-size,11mm);height:var(--qr-size,11mm);flex:none;background:#fff}
    .label .unit-qr svg,.roll .label .unit-qr svg{display:block;width:100%;height:100%;max-height:none;aspect-ratio:1}
    .qr-label-text{min-width:0;flex:1;text-align:left;display:flex;flex-direction:column;justify-content:center;gap:.7mm;align-self:center}
    .qr-label-text .barcode-value,.roll .qr-label-text .barcode-value{white-space:normal;font:600 6.2pt/1.2 monospace;letter-spacing:0;margin:0;display:block;overflow-wrap:normal}.qr-label-text .barcode-value span{display:block;white-space:nowrap;font:inherit;margin:0}
    .qr-label-text strong{font:700 6pt/1.1 Arial;letter-spacing:0;white-space:nowrap}.roll .qr-label-text strong{display:block}
    .qr-label-text small{font-size:5pt}
    #label-warning{width:100%;color:#8c3d00;font-size:12px}
  </style></head><body><div class="toolbar"><strong class="count">${isLaptopBatch?`${items.length} barcode unik laptop`:`${items.length} barcode lot · ${Number(items[0]?.quantity||1)} unit stok`}</strong><label>Jenis label<select id="label-kind"><option value="barcode">Barcode garis (lama)</option><option value="qr">QR unit — disarankan untuk HP</option></select></label><label>Ukuran kertas<select id="paper"><option>A4</option><option>A5</option><option>Letter</option><option value="custom">Kustom</option><option value="roll33">Roll 33 × 15 mm · 3 kolom</option></select></label><label>Lebar label (mm)<input id="lw" type="number" min="20" max="200" value="50"></label><label>Tinggi label (mm)<input id="lh" type="number" min="15" max="100" value="24"></label><label>Kolom per baris<input id="cols" type="number" min="1" max="8" value="3"></label><div class="roll-settings" id="roll-settings" hidden>
    <label>Lebar roll (mm)<input id="roll-width" type="number" min="99" max="120" step="0.1" value="104"></label>
    <label>Jarak kolom (mm)<input id="roll-gap" type="number" min="0" max="5" step="0.1" value="0"></label>
    <label>Margin kiri (mm)<input id="roll-left" type="number" min="0" max="10" step="0.1" value="2.5"></label>
    <label>Margin atas (mm)<input id="roll-top" type="number" min="0" max="4" step="0.1" value="1"></label>
    </div><button id="print">Cetak label</button><p id="label-warning"></p></div><div class="status" style="padding:0 20px 8px"><span id="layout-hint">Atur dimensi label dan kertas.</span> Printer dipilih melalui dialog cetak perangkat. ${mobilePrintHint()}</div><main class="sheets" id="sheets">${labels}</main><script>
  const $ = id => document.getElementById(id);
  const presets = { A4: [210,297], A5: [148,210], Letter: [216,279] };
  const saved = ${JSON.stringify(prefs).replaceAll('<', '\\u003c')};
  const labels = [...document.querySelectorAll('.label')];
  $('label-kind').value = saved.kind === 'qr' ? 'qr' : 'barcode';
  const rollFields = ['roll-width','roll-gap','roll-left','roll-top'];
  for (const [id, key] of [['paper','paper'],['lw','width'],['lh','height'],['cols','cols']]) {
    if (saved[key]) $(id).value = saved[key];
  }
  for (const id of rollFields) {
    if (Number.isFinite(saved[id])) $(id).value = saved[id];
  }
  const number = (id, fallback) => {
    const input = $(id);
    return input.value === '' ? fallback : Math.min(Number(input.max), Math.max(Number(input.min), Number(input.value)));
  };
  function layout() {
    const paper = $('paper').value;
    const qr = $('label-kind').value === 'qr';
    document.body.classList.toggle('unit-qr-mode', qr);
    const roll = paper === 'roll33';
    const width = number('lw', 50), height = number('lh', 24), cols = Math.floor(number('cols', 3));
    const rollWidth = number('roll-width', 104), gap = number('roll-gap', 0), left = number('roll-left', 2.5), top = number('roll-top', 1);
    const fits = left + 99 + 2 * gap <= rollWidth + 0.001;
    $('label-warning').textContent = qr ? 'QR berisi kode unit yang sama. Tidak mengubah data barang, QC, mutasi, atau transaksi. Ini QR stok, bukan QR garansi.' : roll || width < 50 ? 'Barcode garis panjang pada label kecil berisiko terlalu rapat. Untuk kamera HP, pilih QR unit dengan kode yang sama. Label bergaris putus perlu dicetak ulang.' : '';
    $('roll-settings').hidden = !roll;
    for (const id of ['lw','lh','cols']) $(id).closest('label').hidden = roll;
    $('layout-hint').textContent = roll
      ? fits ? 'Pakai ukuran roll × 15 mm di driver, skala 100%, margin kosong, dan matikan header/footer.'
        : 'Lebar roll terlalu kecil untuk tiga label dengan jarak dan margin ini.'
      : 'Atur dimensi label dan kertas.';
    $('print').disabled = roll && !fits;
    const [presetWidth, presetHeight] = presets[paper] || [210,297];
    const pageWidth = roll ? rollWidth : paper === 'custom' ? width * cols + 16 : presetWidth;
    const pageHeight = roll ? 15 : presetHeight;
    const perPage = roll ? 3 : Math.max(1, Math.floor((pageHeight - 13) / (height + 3))) * cols;
    const wrap = $('sheets');
    wrap.replaceChildren();
    for (const label of labels) {
      const barcode = label.querySelector('.linear-label svg');
      if (roll) barcode.setAttribute('preserveAspectRatio', 'none');
      else barcode.removeAttribute('preserveAspectRatio');
    }
    for (let i = 0; i < labels.length; i += perPage) {
      const sheet = document.createElement('section');
      sheet.className = roll ? 'sheet roll' : 'sheet';
      const dimensions = {
        '--cols': roll ? 3 : cols, '--lw': (roll ? 33 : width) + 'mm', '--lh': (roll ? 15 - top : height) + 'mm',
        '--barcode-h': Math.max(9, height * .70) + 'mm',
        '--qr-size': (roll ? Math.max(8, Math.min(12, 15-top-1)) : Math.max(8, Math.min(height-3,width*.45))) + 'mm',
        '--roll-gap': gap + 'mm', '--roll-left': left + 'mm', '--roll-top': top + 'mm',
      };
      for (const [key, value] of Object.entries(dimensions)) sheet.style.setProperty(key, value);
      sheet.style.width = pageWidth + 'mm';
      sheet.style.minHeight = pageHeight + 'mm';
      sheet.append(...labels.slice(i, i + perPage));
      wrap.append(sheet);
    }
    const style = $('dynamic') || document.head.appendChild(Object.assign(document.createElement('style'), {id:'dynamic'}));
    style.textContent = '@page{size:' + (roll || paper === 'custom' ? pageWidth + 'mm ' + pageHeight + 'mm' : paper) + ';margin:0}';
    localStorage.setItem('digi-label-settings', JSON.stringify({
      paper, width, height, cols, kind: $('label-kind').value, 'roll-width': rollWidth, 'roll-gap': gap, 'roll-left': left, 'roll-top': top,
    }));
  }
  ['label-kind','paper','lw','lh','cols',...rollFields].forEach(id => $(id).addEventListener('input', layout));
  $('print').onclick = () => window.print();
  layout();</script></body></html>`);
    printable.document.close();
    return true;
  } catch (error) {
    writeBarcodeWindowMessage(printable, 'Pratinjau barcode gagal', error.message || 'Jendela pratinjau tidak dapat ditampilkan. Cetak ulang dari riwayat penerimaan.', true);
    toast('Jendela pratinjau barcode gagal ditampilkan. Penerimaan tetap tersimpan.', true);
    return false;
  }
}

function barcodeSupplierInitials(item) {
  const registered = String(item.suppliers?.initials || '').trim();
  if (registered) return registered.toUpperCase();
  const supplier = String(item.supplier || '').trim();
  if (!supplier || supplier === '—' || /^stok awal$/i.test(supplier)) return '';
  const words = supplier.split(/\s+/).filter(Boolean);
  return (words.length > 1 ? `${words[0][0]}${words[1][0]}` : words[0].slice(0, 2)).toUpperCase();
}

async function fetchAllRows(query, primaryKey = 'id') { const all=[],ordered=query.order(primaryKey);for(let from=0;;from+=1000){const {data,error}=await ordered.range(from,from+999);if(error)throw error;all.push(...(data||[]));if(!data||data.length<1000)break}return all;}
function downloadCsv(filename, rows) { const keys=Object.keys(rows[0]||{name:'',sku:'',category:''}); const cell=(v)=>`"${String(v??'').replaceAll('"','""')}"`; const csv=[keys.map(cell).join(','),...rows.map(row=>keys.map((key)=>cell(row[key])).join(','))].join('\r\n'); const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download=filename;a.click();URL.revokeObjectURL(a.href); }
function parseCsv(text) { const rows=[];let row=[],value='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){value+='"';i++}else if(c==='"')quoted=false;else value+=c}else if(c==='"')quoted=true;else if(c===','){row.push(value);value=''}else if(c==='\n'){row.push(value.replace(/\r$/,''));rows.push(row);row=[];value=''}else value+=c}if(value||row.length){row.push(value.replace(/\r$/,''));rows.push(row)}const headers=(rows.shift()||[]).map((h)=>h.trim().replace(/^\ufeff/,''));return rows.filter((r)=>r.some((v)=>v.trim())).map((r)=>Object.fromEntries(headers.map((h,i)=>[h,r[i]||''])));}

function branchCatalogUrl(branchNameValue) {
  const url = new URL('/catalog', location.origin);
  url.searchParams.set('cabang', branchNameValue);
  return url.toString();
}

function openBranchCatalogLinks() {
  const branches = state.branches.filter(branch => !branch.is_central && branch.is_active !== false);
  if (!branches.length) return toast('Belum ada cabang aktif selain Pusat.', true);
  const rows = branches.map(branch => {
    const url = branchCatalogUrl(branch.name);
    return `<article class="branch-catalog-link-row"><div><b>${esc(branch.name)}</b><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a></div><button type="button" class="small-btn" data-copy-branch-catalog="${esc(url)}">Salin link</button></article>`;
  }).join('');
  const host = openModal('Link katalog publik per cabang', 'Setiap tautan hanya menampilkan laptop siap jual yang tersedia di cabang tersebut.', `<div class="branch-catalog-link-list">${rows}</div>`, null);
  host.querySelectorAll('[data-copy-branch-catalog]').forEach(button => button.addEventListener('click', async () => {
    const url = button.dataset.copyBranchCatalog;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
      else { window.prompt('Salin link katalog cabang ini:', url); return; }
      toast('Link katalog berhasil disalin.');
    } catch { window.prompt('Salin link katalog cabang ini:', url); }
  }));
}

function openInventoryCatalogPicker({ page, products, totals, branchId }) {
  const eligible = products.filter((product) => product.category === 'Laptop' && !product.archived_at && (totals.get(product.id) || 0) > 0)
    .sort((a, b) => Number(a.retail_price || 0) - Number(b.retail_price || 0));
  if (!eligible.length) return toast(`Belum ada laptop siap jual di ${branchName(branchId)}.`);
  const host = openModal('Pilih produk katalog', `Hanya laptop siap jual di ${branchName(branchId)} yang bisa dipilih. Katalog memakai template premium, hingga 16 produk per halaman.`, `
    <div class="catalog-pick-tools"><input type="search" data-catalog-pick-search placeholder="Cari nama, merek, model, atau SKU" aria-label="Cari produk untuk katalog" /><label><input type="checkbox" data-catalog-pick-all /> Pilih semua hasil</label></div>
    <div class="catalog-pick-list">${eligible.map((product) => `<label class="catalog-pick-item" data-catalog-pick-row data-search="${esc(`${product.name} ${product.brand || ''} ${product.model || ''} ${product.sku || ''}`.toLocaleLowerCase('id'))}"><input type="checkbox" name="catalog_product" value="${esc(product.id)}" /><span class="catalog-pick-photo">${product.image_path ? `<img loading="lazy" src="${esc(productImageUrl(product.image_path))}" alt="" />` : 'Foto belum ada'}</span><span class="catalog-pick-info"><b>${esc(product.name)}</b><small>${esc([product.brand, product.model].filter(Boolean).join(' · ') || product.sku)}</small><small>${esc(product.sku)} · ${totals.get(product.id) || 0} unit siap jual</small><strong>${money(product.retail_price)}</strong></span></label>`).join('')}</div>
    <p class="field-hint">Foto, spesifikasi, dan harga jual akan dimasukkan ke katalog. Produk tanpa stok siap jual tidak akan ditampilkan.</p>`, async (form) => {
    const chosenIds = [...new Set(form.getAll('catalog_product').map(String))];
    if (!chosenIds.length) throw new Error('Pilih setidaknya satu produk untuk dibuatkan katalog.');
    if (state.branchId !== branchId || !page.isConnected) throw new Error('Cabang berubah. Buka kembali pemilihan katalog dari cabang yang aktif.');
    const availableRows = [];
    for (let index = 0; index < chosenIds.length; index += 100) {
      availableRows.push(...await fetchAllRows(supabase.from('stock_items').select('id,product_id,quantity')
        .eq('branch_id', branchId).eq('status', 'available').gt('quantity', 0).in('product_id', chosenIds.slice(index, index + 100))));
    }
    const stillReadyIds = new Set(availableRows.filter((item) => Number(item.quantity) > 0).map((item) => item.product_id));
    if (chosenIds.some((id) => !stillReadyIds.has(id))) throw new Error('Stok beberapa produk berubah sejak daftar dibuka. Tutup lalu buka kembali katalog agar pilihan diperbarui.');
    const selectedProducts = eligible.filter((product) => chosenIds.includes(product.id))
      .map((product) => ({ ...product, image_url: productImageUrl(product.image_path) }));
    await downloadProductCatalog({ store: state.organization.name || 'DIGITAL LAPTOP JOMBANG', branch: branchName(branchId), products: selectedProducts });
    toast(`Katalog ${selectedProducts.length} produk berhasil diunduh.`);
  }, 'Download PDF');
  const searchInput = host.querySelector('[data-catalog-pick-search]');
  const selectAll = host.querySelector('[data-catalog-pick-all]');
  const rows = [...host.querySelectorAll('[data-catalog-pick-row]')];
  searchInput.addEventListener('input', () => {
    const query = searchInput.value.trim().toLocaleLowerCase('id');
    rows.forEach((row) => { row.hidden = !row.dataset.search.includes(query); });
  });
  selectAll.addEventListener('change', () => rows.filter((row) => !row.hidden).forEach((row) => { row.querySelector('input').checked = selectAll.checked; }));
}

function withdrawSelectedStockModal(units, branchId, organizationId) {
  if (!canEditProducts() || !units.length) return;
  if (units.length > 100) return toast('Pilih maksimal 100 unit dalam satu kali koreksi.', true);
  const preview = units.slice(0, 12).map((unit) => `<li><b>${esc(unit.barcode)}</b> · ${esc(unit.product_name)}</li>`).join('');
  const host = openModal('Keluarkan unit terpilih dari stok?',
    'Unit akan hilang dari stok siap jual, tetapi produk, barcode, dan riwayat tetap tersimpan.',
    `<div class="notice"><b>${units.length} unit</b> dari cabang ${esc(branchName(branchId))} akan dikeluarkan. Ini bukan penghapusan permanen.</div>
      <details class="product-form-photos"><summary>Lihat unit yang ditandai</summary><ul class="inventory-withdraw-preview">${preview}</ul>${units.length > 12 ? `<small>dan ${units.length - 12} unit lainnya.</small>` : ''}</details>
      <div class="field"><label for="inventory-withdraw-reason">Alasan koreksi</label><textarea id="inventory-withdraw-reason" name="reason" rows="3" minlength="3" maxlength="300" required placeholder="Contoh: barang rusak, salah input, atau dikeluarkan dari penjualan"></textarea></div>`,
    async (form) => {
      if (!canEditProducts() || state.branchId !== branchId || state.organization?.id !== organizationId) throw new Error('Cabang atau akses berubah. Muat ulang halaman sebelum mencoba lagi.');
      const reason = String(form.get('reason') || '').trim();
      if (reason.length < 3 || reason.length > 300) throw new Error('Isi alasan koreksi sepanjang 3 sampai 300 karakter.');
      const { data, error } = await supabase.rpc('withdraw_stock_units', {
        _unit_ids: units.map((unit) => unit.id),
        _branch_id: branchId,
        _reason: reason,
      });
      if (error) throw error;
      toast(`${Number(data || units.length)} unit dikeluarkan dari stok. Riwayat tetap tersimpan.`);
      if (state.page === 'inventory' && state.branchId === branchId) await showPage('inventory');
    }, `Keluarkan ${units.length} unit`);
}

async function inventoryPage(page) {
  if (canManage() && state.inventoryArchiveOpen) return inventoryArchivePage(page);
  const branchId = state.branchId;
  const catalogOnly = ['technician','investor'].includes(state.profile.role);
  const [{ products, stock }, openingBatches] = await Promise.all([
    fetchInventory(catalogOnly),
    canEditProducts()
      ? fetchAllRows(supabase.from('stock_opening_batches')
        .select('id,branch_id,product_id,unit_count,unit_cost,notes,created_at,products(name,sku,category,brand,model),stock_items(barcode)')
        .eq('branch_id', branchId).order('created_at', { ascending: false }))
      : Promise.resolve([]),
  ]);
  if (!page.isConnected || state.branchId !== branchId) return;
  const totals = new Map(); stock.forEach((item) => totals.set(item.product_id, (totals.get(item.product_id) || 0) + (item.status === 'available' ? Number(item.quantity) : 0)));
  if (catalogOnly) {
    const eligible = products.filter((product) => product.category === 'Laptop' && !product.archived_at && (totals.get(product.id) || 0) > 0)
      .sort((a, b) => Number(a.retail_price || 0) - Number(b.retail_price || 0));
    page.innerHTML = `${header('Katalog Produk', `Laptop siap jual di ${esc(branchName(branchId))}. Pilih beberapa produk untuk mengunduh katalog premium.`, '<button class="btn primary" id="download-product-catalog">Download katalog produk</button>')}
      <section class="panel inventory-catalog-panel" style="margin-top:13px"><div class="panel-head"><div><div class="panel-title">${eligible.length} laptop siap jual</div><div class="panel-sub">Harga termurah ditampilkan lebih dulu. Katalog memuat hingga 16 produk per halaman.</div></div></div>
      <div class="inventory-product-grid">${eligible.map((product) => `<article class="inventory-product-card"><div class="inventory-product-image">${product.image_path ? `<img loading="lazy" src="${esc(productImageUrl(product.image_path))}" alt="${esc(product.name)}" />` : '<span>Foto belum ada</span>'}</div><div class="inventory-product-body"><div class="field-hint">${esc([product.brand,product.model].filter(Boolean).join(' · ') || product.sku)}</div><h3>${esc(product.name)}</h3><strong class="inventory-product-price">${money(product.retail_price)}</strong><span class="pill">${Number(totals.get(product.id) || 0)} unit siap jual</span></div></article>`).join('') || '<div class="empty"><b>Belum ada laptop siap jual</b>Unit akan muncul setelah lolos pemeriksaan dan tersedia untuk dijual.</div>'}</div></section>`;
    page.querySelector('#download-product-catalog')?.addEventListener('click', () => openInventoryCatalogPicker({ page, products, totals, branchId }));
    return;
  }
  const branchProductIds = new Set(stock.map((item) => item.product_id));
  const branchProducts = products.filter((product) => branchProductIds.has(product.id));
  const stockByProduct = new Map();
  for (const item of stock) {
    const rows = stockByProduct.get(item.product_id) || [];
    rows.push(item);
    stockByProduct.set(item.product_id, rows);
  }
  const inventoryBranchName = esc(branchName(state.branchId));
  const branchPicker = canManage() ? `<label class="inventory-branch-picker">Cabang
    <select id="inventory-branch-picker" class="branch-select">${state.branches.map((branch) =>
      `<option value="${esc(branch.id)}"${branch.id === state.branchId ? ' selected' : ''}>${esc(branch.name)}</option>`
    ).join('')}</select></label>` : '';
  const normalizeBrand = (brand) => String(brand || '').trim().toLocaleLowerCase('id');
  const brandsByKey = new Map(products.filter((product) => normalizeBrand(product.brand)).map((product) => [normalizeBrand(product.brand), product.brand.trim()]));
  const productBrands = [...brandsByKey.values()].sort((a,b) => a.localeCompare(b, 'id'));
  const selectedWithdrawProducts = new Set();
  const readyUnitsForProduct = (productId) => (stockByProduct.get(productId) || [])
    .filter((item) => item.branch_id === branchId && item.status === 'available' && Number(item.quantity) === 1);
  const selectedWithdrawUnits = () => [...selectedWithdrawProducts].flatMap((productId) => readyUnitsForProduct(productId));
  const renderProductCards = (items) => items.map((product) => {
    const readyUnits = readyUnitsForProduct(product.id);
    return `
    <article class="inventory-product-card" data-product-card="${esc(product.id)}">
      <div class="inventory-product-image">${product.image_path ? `<img loading="lazy" src="${esc(productImageUrl(product.image_path))}" alt="${esc(product.name)}" />` : '<span>Foto belum ada</span>'}</div>
      <div class="inventory-product-body">
        <div class="field-hint">${esc(product.category)} · ${esc(product.sku)}</div>
        <h3>${esc(product.name)}</h3>
        <div class="field-hint">${esc([product.brand, product.model].filter(Boolean).join(' '))}</div>
        <div class="inventory-price-row">
          <strong class="inventory-product-price">${money(product.retail_price)}</strong>
          <span class="pill ${totals.get(product.id) > 0 ? '' : 'gray'}">${readyStockLabel()} <b>${totals.get(product.id) || 0} unit</b></span>
        </div>
        <div class="field-hint">Reseller ${money(product.reseller_price)}</div>
        <div class="field-hint">Menunggu QC: ${(stockByProduct.get(product.id) || []).filter((item) => item.status === 'pending_qc').length} · Repair: ${(stockByProduct.get(product.id) || []).filter((item) => repairStatuses.has(item.status)).length} · Terjual: ${(stockByProduct.get(product.id) || []).filter((item) => item.status === 'sold').length}</div>
        ${canEditProducts() && readyUnits.length ? `<label class="inventory-stock-select"><input type="checkbox" data-withdraw-product="${esc(product.id)}" ${selectedWithdrawProducts.has(product.id) ? 'checked' : ''} /><span>Tandai semua unit siap jual · ${readyUnits.length} unit</span></label>` : ''}
        <div class="inventory-product-actions">
          <button class="small-btn" data-view-product="${product.id}">Detail</button>
          ${(canEditProducts() || (state.profile.role === 'operator' && branchProductIds.has(product.id))) ? `<button class="small-btn" data-product-photo="${product.id}">${product.image_path ? 'Ganti foto' : '＋ Foto'}</button>` : ''}
          ${canEditProducts() ? `<button class="small-btn" data-edit-product="${product.id}">Edit produk</button>` : ''}${canManage() ? `<button class="small-btn" data-delete-product="${product.id}">Hapus</button>` : ''}
        </div>
      </div>
    </article>`;
  }).join('');
  const action = `${canEditProducts() ? '<button class="btn primary" id="add-product">＋ Tambah produk</button>' : ''}<button class="btn" id="download-product-catalog">Download katalog produk</button>${canSelectBranches() ? '<button class="btn" id="branch-public-catalog-links">Link katalog tiap cabang</button>' : ''}${canManage() ? '<button class="btn" id="export-products">Ekspor CSV</button><label class="btn">Impor CSV<input id="import-products" type="file" accept=".csv,text/csv" hidden /></label>' : ''}`;
  const laptopUnits = stock.filter((item) => products.find((product) => product.id === item.product_id)?.category === 'Laptop');
  const componentLots = stock.filter((item) => products.find((product) => product.id === item.product_id)?.category !== 'Laptop');
  const unitCountFor = (status) => laptopUnits.filter((item) => item.status === status).reduce((sum, item) => sum + Number(item.quantity || 1), 0);
  const repairStatuses = new Set(['repair_needed','repairing','waiting_parts']);
  const renderLaptopUnits = (items) => items.map((item) => {
    const product = products.find((row) => row.id === item.product_id);
    const badge = item.status === 'available' ? '' : ['pending_qc','repair_needed','repairing','waiting_parts'].includes(item.status) ? 'warn' : 'gray';
    return `<tr data-unit-status="${esc(item.status)}" data-unit-batch="${esc(item.intake_batch_id || '')}"><td data-label="Barcode / unit" class="product-name"><label class="unit-barcode-choice"><input type="checkbox" data-unit-label-id="${esc(item.id)}" aria-label="Pilih barcode ${esc(item.barcode)} untuk dicetak" /><span>${esc(item.barcode)}<span class="field-hint">${esc(product?.name || 'Laptop')}</span>${item.intake_batch_id ? `<span class="field-hint">Penerimaan ${esc(item.intake_batch_id.slice(0,8).toUpperCase())}</span>` : ''}</span></label></td><td data-label="Serial / supplier">${esc(item.serial_number || '—')}<div class="field-hint">Sumber: ${item.opening_batch_id ? 'Stok awal' : esc(item.supplier || 'Supplier tidak dicatat')}</div></td><td data-label="Status unit"><span class="pill ${badge}">${stockStatusText[item.status] || item.status}</span></td><td data-label="Modal per unit">${money(item.acquisition_cost)}</td><td data-label="Garansi">${item.warranty_until ? new Date(`${item.warranty_until}T00:00:00`).toLocaleDateString('id-ID') : 'Mulai setelah terjual'}</td><td><div class="actions-cell"><button class="small-btn" data-print-barcode="${esc(item.barcode)}">Cetak barcode stok</button>${item.warranty_code ? `<button class="small-btn" data-print-warranty-unit="${item.id}">Cetak QR garansi</button>` : ''}${canEditProducts() && item.status === 'available' && Number(item.quantity) === 1
      ? `<button type="button" class="small-btn danger" data-withdraw-stock-unit="${esc(item.id)}">Keluarkan unit</button>` : ''}
      ${canManage() && item.status === 'withdrawn' && !item.test_archive_id ? restoreUnitButton(item.id) : ''}</div></td></tr>`;
  }).join('');
  const renderComponentLots = (items) => items.map((item) => {
    const product = products.find((row) => row.id === item.product_id);
    const badge = item.status === 'available' ? '' : ['pending_qc','repair_needed','repairing','waiting_parts'].includes(item.status) ? 'warn' : 'gray';
    return `<tr><td class="product-name">${esc(product?.name || 'Barang')}<div class="field-hint">${esc(product?.sku || '')} · ${esc(item.barcode)}</div></td><td>${item.opening_batch_id ? 'Stok awal' : esc(item.supplier || '—')}</td><td><b>${Number(item.quantity || 0)}</b> unit</td><td><span class="pill ${badge}">${stockStatusText[item.status] || item.status}</span></td><td>${money(item.acquisition_cost)}</td><td><button class="small-btn" data-print-barcode="${esc(item.barcode)}">Cetak barcode lot</button></td></tr>`;
  }).join('');
  const catalogSection = `<section class="panel inventory-catalog-panel" style="margin-top:13px"><div class="panel-head inventory-panel-head"><div><div class="panel-title">Produk · ${inventoryBranchName}</div><div class="panel-sub"><strong id="inventory-match-count" aria-live="polite"></strong> · ${products.length} model di katalog · ${branchProducts.length} model memiliki catatan stok di ${esc(branchName(state.branchId))} · stok siap jual mengikuti cabang yang dipilih.</div></div><div class="inventory-controls"><select id="inventory-category" aria-label="Filter kategori"><option value="all">Semua kategori</option><option value="Laptop">Laptop</option><option value="Sparepart">Sparepart</option><option value="Aksesori">Aksesori</option><option value="Lainnya">Lainnya</option></select><select id="inventory-brand" aria-label="Filter merek"><option value="all">Semua merek</option>${productBrands.map((brand) => `<option value="${esc(brand)}">${esc(brand)}</option>`).join('')}</select><select id="inventory-stock" aria-label="Filter status stok"><option value="branch" selected>Produk di cabang ini</option>${canEditProducts() ? '<option value="all">Katalog toko (semua model)</option>' : ''}<option value="available">Ada stok siap jual</option><option value="empty">Stok kosong</option><option value="pending_qc">Menunggu QC</option><option value="repair">Dalam repair</option><option value="sold">Pernah terjual</option></select><input class="price-filter" id="inventory-min-price" type="number" min="0" placeholder="Harga min" aria-label="Harga minimum" /><input class="price-filter" id="inventory-max-price" type="number" min="0" placeholder="Harga max" aria-label="Harga maksimum" /><select id="inventory-sort" aria-label="Urutkan harga"><option value="default">Urutkan harga</option><option value="asc">Harga terendah</option><option value="desc">Harga tertinggi</option></select><input class="search" id="inventory-search" value="${esc(state.inventorySearchQuery || '')}" placeholder="Cari produk, SKU, atau kode unit" /></div></div><div class="inventory-product-grid" id="inventory-rows"></div><nav id="inventory-pagination" class="inventory-pagination" aria-label="Halaman katalog" hidden><button type="button" class="btn" id="inventory-previous">Sebelumnya</button><span id="inventory-page-status" aria-live="polite"></span><button type="button" class="btn" id="inventory-next">Berikutnya</button></nav></section>`;
  const withdrawToolbar = canEditProducts() ? '<div class="inventory-bulk-withdraw" id="inventory-bulk-withdraw"><label><input type="checkbox" id="inventory-withdraw-page-select" /> Tandai semua stok siap jual di halaman ini</label><span id="inventory-withdraw-count" role="status">Belum ada unit ditandai</span><button type="button" class="btn danger" id="inventory-withdraw-selected" disabled>Keluarkan unit terpilih</button></div>' : '';
  const catalogSectionWithToolbar = catalogSection.replace('<div class="inventory-product-grid" id="inventory-rows"></div>', withdrawToolbar + '<div class="inventory-product-grid" id="inventory-rows"></div>');

  page.innerHTML = `${header('Produk & stok', 'Pantau unit laptop per barcode dan stok sparepart per lot. Stok siap jual mencakup stok awal dan unit yang sudah tersedia setelah QC.', action)}
    <div class="notice" style="margin-top:12px"><b>Catatan penting:</b> tombol Tambah produk hanya untuk mendaftarkan laptop yang normal, tanpa kendala, dan siap dijual; tombol ini tidak menambah unit stok. Laptop baru/borongan atau yang perlu perbaikan dicatat dari Laptop masuk → Penerimaan &amp; barcode. Penambahan sparepart juga melalui halaman Penerimaan &amp; barcode.</div>
    <section class="panel inventory-branch-summary"><div><div class="panel-title">${inventoryBranchName}</div><div class="panel-sub">${branchProducts.length} model tercatat · ${[...totals.values()].reduce((sum, quantity) => sum + quantity, 0)} unit ${readyStockLabel().toLowerCase()}</div></div>${branchPicker}</section>
    <section class="cards laptop-unit-summary">
      <button type="button" class="card unit-summary-button" aria-controls="laptop-unit-rows" aria-pressed="false" data-unit-filter="pending_qc"><span class="card-label">Laptop menunggu QC<span aria-hidden="true">↗</span></span><span class="card-value">${unitCountFor('pending_qc')} <small>unit</small></span><span class="card-sub">Belum masuk stok jual</span></button>
      <button type="button" class="card unit-summary-button" aria-controls="laptop-unit-rows" aria-pressed="false" data-unit-filter="available"><span class="card-label">Laptop ${readyStockLabel().toLowerCase()}<span aria-hidden="true">↗</span></span><span class="card-value">${unitCountFor('available')} <small>unit</small></span><span class="card-sub">Stok awal dan unit siap dijual</span></button>
      <button type="button" class="card unit-summary-button" aria-controls="laptop-unit-rows" aria-pressed="false" data-unit-filter="repair"><span class="card-label">Laptop dalam repair<span aria-hidden="true">↗</span></span><span class="card-value">${[...repairStatuses].reduce((sum,status)=>sum+unitCountFor(status),0)} <small>unit</small></span><span class="card-sub">Repair atau menunggu sparepart</span></button>
      <button type="button" class="card unit-summary-button" aria-controls="laptop-unit-rows" aria-pressed="false" data-unit-filter="sold"><span class="card-label">Laptop terjual<span aria-hidden="true">↗</span></span><span class="card-value">${unitCountFor('sold')} <small>unit</small></span><span class="card-sub">QR garansi muncul bila unit bergaransi</span></button>
    </section>
    ${catalogSectionWithToolbar}
    <section class="panel table-panel stock-unit-panel"><div class="panel-head inventory-panel-head"><div><div class="panel-title">Unit laptop · ${inventoryBranchName}</div><div class="panel-sub">Setiap laptop tercatat sendiri berdasarkan barcode, mulai dari diterima sampai terjual.</div></div><div class="inventory-controls"><select id="unit-status-filter" aria-label="Filter status unit"><option value="all">Semua status</option><option value="pending_qc">Menunggu QC</option><option value="available">${readyStockLabel()}</option><option value="repair">Semua repair</option><option value="repair_needed">Perlu repair</option><option value="repairing">Sedang repair</option><option value="waiting_parts">Menunggu sparepart</option><option value="sold">Terjual</option><option value="withdrawn">Dikeluarkan lewat koreksi</option><option value="other">Scrap / retur / lainnya</option></select><input class="search" id="unit-search" aria-label="Cari kode penerimaan, barcode, nomor seri, supplier, atau model" placeholder="Cari kode penerimaan / barcode" /></div></div><div class="unit-label-tools"><label><input type="checkbox" id="unit-label-page" /> Pilih semua di halaman ini</label><span id="unit-label-count" role="status"></span><button type="button" class="small-btn" id="unit-label-clear" disabled>Hapus pilihan</button><button type="button" class="btn primary" id="unit-label-print" disabled>Cetak barcode terpilih</button></div><div class="table-wrap"><table class="laptop-unit-table" role="table"><thead><tr><th>BARCODE / UNIT</th><th>SERIAL / SUPPLIER</th><th>STATUS UNIT</th><th>MODAL PER UNIT</th><th>GARANSI</th><th>AKSI</th></tr></thead><tbody id="laptop-unit-rows">${renderLaptopUnits(laptopUnits)}<tr id="unit-filter-empty" hidden><td colspan="6"><div class="empty">Tidak ada unit laptop yang cocok dengan filter ini.</div></td></tr></tbody></table></div><nav class="inventory-pagination" id="unit-pagination" aria-label="Halaman unit laptop" hidden><button type="button" class="btn" id="unit-previous">Sebelumnya</button><span id="unit-page-status" aria-live="polite"></span><button type="button" class="btn" id="unit-next">Berikutnya</button></nav></section>
    <section class="panel table-panel" data-component-lots style="margin-top:13px"><div class="panel-head"><div><div class="panel-title">Stok sparepart & barang lot</div><div class="panel-sub">Kuantitas sparepart dicatat per lot dan berkurang saat dipakai servis atau dijual. ${componentLots.length} lot di cabang ini.</div></div></div><div class="table-wrap"><table><thead><tr><th>BARANG / BARCODE LOT</th><th>SUPPLIER</th><th>JUMLAH</th><th>STATUS</th><th>MODAL / UNIT</th><th>AKSI</th></tr></thead><tbody>${renderComponentLots(componentLots)||'<tr><td colspan="6"><div class="empty">Belum ada stok sparepart atau barang lot di cabang ini.</div></td></tr>'}</tbody></table></div></section>
    ${canEditProducts() ? `<section class="panel table-panel" id="opening-stock-history" style="margin-top:13px"><div class="panel-head"><div><div class="panel-title">Riwayat stok awal</div><div class="panel-sub">Cabang ${esc(branchName(branchId))}</div></div></div>
      <div class="panel-head opening-history-tools">
        <div class="notice" data-opening-product-filter hidden>Produk: <span></span> <button class="small-btn" type="button">Hapus filter produk</button></div>
        <div class="form-grid">
          <div class="field"><label for="opening-brand">Merek laptop</label><select id="opening-brand"></select></div>
          <div class="field"><label for="opening-model">Tipe laptop</label><select id="opening-model"></select></div>
          <div class="field full">
            <label for="opening-unit-search">Kode unit</label>
            <div class="opening-scan-controls"><input type="search" id="opening-unit-search" placeholder="Cari kode unit / barcode" autocomplete="off" spellcheck="false" /><button type="button" class="btn" id="opening-scan-button">Scan barcode</button></div>
            <div id="opening-scanner"></div>
          </div>
        </div>
        <button type="button" class="btn danger" id="cancel-opening-group" hidden>Batalkan semua batch tipe ini</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>TANGGAL / KODE</th><th>PRODUK</th><th>JUMLAH</th><th>MODAL / UNIT</th><th>CATATAN</th><th></th></tr></thead><tbody>${openingBatches.map((batch) => `<tr data-opening-row="${batch.id}"><td class="product-name">${new Date(batch.created_at).toLocaleString('id-ID')}<div class="field-hint">${esc(batch.id.slice(0,8).toUpperCase())}</div></td><td>${esc(batch.products?.name || 'Produk')}<div class="field-hint">${esc(batch.products?.sku || '')}</div></td><td>${Number(batch.unit_count)} unit</td><td>${money(batch.unit_cost)}</td><td>${esc(batch.notes || '—')}</td><td><button class="small-btn" data-print-opening="${batch.id}">Cetak barcode</button> ${batch.products?.category === 'Laptop' ? `<button type="button" class="small-btn" data-opening-pamphlet="${batch.id}">Pamflet</button>` : ''} ${canManageOpeningStock() ? `<button class="small-btn" data-correct-opening="${batch.id}">Koreksi stok awal</button>` : ''} ${canManage() ? `<button class="small-btn" data-cancel-opening="${batch.id}">Batalkan stok awal</button>` : ''}</td></tr>`).join('')}<tr data-opening-empty hidden><td colspan="6"><div class="empty">Tidak ada batch yang cocok.</div></td></tr></tbody></table></div>
      <div class="panel-head"><span data-opening-count role="status"></span><button type="button" class="btn" data-opening-more hidden>Tampilkan lagi</button></div></section>` : ''}
    <section class="panel table-panel" style="margin-top:13px"><div class="panel-head"><div><div class="panel-title">QR garansi unit terjual</div><div class="panel-sub">QR dibuat setelah laptop bergaransi terjual; cetak dari kolom aksi unit atau halaman Garansi.</div></div><button class="small-btn" id="open-warranty-qr">Buka halaman Garansi →</button></div></section>`;
  if (canManage() || isCentralAdmin()) {
    const unitPanel = page.querySelector('.stock-unit-panel');
    if (unitPanel) {
      const unitDetails = document.createElement('details');
      unitDetails.className = 'inventory-unit-details';
      unitDetails.id = 'inventory-unit-details';
      const summary = document.createElement('summary');
      summary.className = 'inventory-unit-summary';
      summary.innerHTML = '<span><strong>Rincian laptop per barcode</strong><small>Satu baris untuk satu laptop. Buka untuk cetak label atau koreksi unit.</small></span><span class="inventory-unit-count">Per unit</span>';
      unitPanel.before(unitDetails);
      unitDetails.append(summary, unitPanel);
      if (window.matchMedia('(min-width: 741px)').matches) unitDetails.open = true;
    }
  }
  const unitSearch = page.querySelector('#unit-search');
  if (canManage()) {
    const archive = document.createElement('button');
    archive.className = 'btn';
    archive.type = 'button';
    archive.textContent = 'Arsip produk & unit';
    archive.addEventListener('click', () => { state.inventoryArchiveOpen = true; showPage('inventory'); });
    page.querySelector('.head-actions').append(archive);
    bindRestoreUnitButtons(page, laptopUnits, products);
  }
  const unitStatus = page.querySelector('#unit-status-filter');
  const unitRows = [...page.querySelectorAll('#laptop-unit-rows tr[data-unit-status]')];
  const unitLabelChecks = unitRows.map(row => row.querySelector('[data-unit-label-id]'));
  const unitLabelPage = page.querySelector('#unit-label-page');
  const unitLabelCount = page.querySelector('#unit-label-count');
  const unitLabelClear = page.querySelector('#unit-label-clear');
  const unitLabelPrint = page.querySelector('#unit-label-print');
  const previousSelection = state.inventoryLabelSelection;
  const selectedLabels = new Set(unitLabelChecks.map(input => input.dataset.unitLabelId)
    .filter(id => previousSelection?.branchId === branchId && previousSelection.ids.has(id)));
  state.inventoryLabelSelection = { branchId, ids: selectedLabels };
  let visibleLabelChecks = [];
  let loadingLabels = false;
  const updateLabelSelection = () => {
    unitLabelChecks.forEach(input => { input.checked = selectedLabels.has(input.dataset.unitLabelId); });
    const visibleSelected = visibleLabelChecks.filter(input => input.checked).length;
    unitLabelPage.checked = Boolean(visibleLabelChecks.length && visibleSelected === visibleLabelChecks.length);
    unitLabelPage.indeterminate = visibleSelected > 0 && !unitLabelPage.checked;
    unitLabelPage.disabled = !visibleLabelChecks.length;
    unitLabelClear.disabled = !selectedLabels.size;
    unitLabelPrint.disabled = loadingLabels || !selectedLabels.size;
    unitLabelCount.textContent = `${selectedLabels.size} unit dipilih`;
  };
  const setLabelSelected = (input, selected) => {
    if (selected) selectedLabels.add(input.dataset.unitLabelId);
    else selectedLabels.delete(input.dataset.unitLabelId);
  };
  unitLabelChecks.forEach(input => input.addEventListener('change', () => {
    setLabelSelected(input, input.checked);
    updateLabelSelection();
  }));
  unitLabelPage.addEventListener('change', () => {
    visibleLabelChecks.forEach(input => setLabelSelected(input, unitLabelPage.checked));
    updateLabelSelection();
  });
  unitLabelClear.addEventListener('click', () => {
    selectedLabels.clear();
    updateLabelSelection();
  });
  unitLabelPrint.addEventListener('click', async () => {
    if (loadingLabels || !selectedLabels.size || state.branchId !== branchId) return;
    const printable = window.open('', '_blank', 'width=980,height=820');
    if (!printable) return toast('Izinkan pop-up untuk membuka pratinjau barcode.', true);
    const ids = unitLabelChecks.map(input => input.dataset.unitLabelId).filter(id => selectedLabels.has(id));
    loadingLabels = true;
    updateLabelSelection();
    try {
      const byId = new Map();
      for (let i = 0; i < ids.length; i += 100) {
        const rows = checkError(await supabase.from('stock_items')
          .select('id,barcode,supplier,suppliers(initials),quantity,products(name,sku,category)')
          .eq('branch_id', branchId).in('id', ids.slice(i, i + 100)));
        rows.forEach(row => byId.set(row.id, row));
      }
      if (state.branchId !== branchId || !page.isConnected) throw new Error('Halaman berubah. Pilih unit lagi untuk mencetak.');
      if (byId.size !== ids.length) throw new Error('Sebagian unit sudah tidak ada di cabang ini. Muat ulang daftar unit.');
      await printBarcodeLabels(ids.map(id => byId.get(id)), printable);
    } catch (error) {
      printable.close();
      toast(error.message || 'Barcode terpilih gagal dimuat.', true);
    } finally {
      loadingLabels = false;
      updateLabelSelection();
    }
  });
  const unitSummaryButtons = [...page.querySelectorAll('[data-unit-filter]')];
  const unitPagination = page.querySelector('#unit-pagination');
  const unitPrevious = page.querySelector('#unit-previous');
  const unitNext = page.querySelector('#unit-next');
  const unitPageStatus = page.querySelector('#unit-page-status');
  const unitsPerPage = 10;
  const savedUnits = state.inventoryUnitPage;
  let unitPage = savedUnits?.number || 1;
  unitSearch.value = savedUnits?.search || '';
  unitStatus.value = savedUnits?.filter || (atCentral() ? 'available' : 'all');
  const filterUnits = () => {
    const query = unitSearch.value.trim().toLocaleLowerCase('id');
    const filter = unitStatus.value;
    const matches = unitRows.filter((row) => {
      const status = row.dataset.unitStatus;
      const matchesStatus = filter === 'all' || status === filter ||
        (filter === 'repair' && repairStatuses.has(status)) ||
        (filter === 'other' && !repairStatuses.has(status) && !['pending_qc', 'available', 'sold', 'withdrawn'].includes(status));
      return matchesStatus && (row.textContent + ' ' + row.dataset.unitBatch).toLocaleLowerCase('id').includes(query);
    });
    const pageCount = Math.max(1, Math.ceil(matches.length / unitsPerPage));
    unitPage = Math.max(1, Math.min(unitPage, pageCount));
    const start = (unitPage - 1) * unitsPerPage;
    const visible = new Set(matches.slice(start, start + unitsPerPage));
    unitRows.forEach(row => row.classList.toggle('hidden', !visible.has(row)));
    visibleLabelChecks = [...visible].map(row => row.querySelector('[data-unit-label-id]'));
    updateLabelSelection();
    page.querySelector('#unit-filter-empty').hidden = matches.length > 0;
    unitPagination.hidden = pageCount === 1;
    unitPrevious.disabled = unitPage === 1;
    unitNext.disabled = unitPage === pageCount;
    unitPageStatus.textContent = `Halaman ${unitPage} / ${pageCount} · ${matches.length} unit`;
    state.inventoryUnitPage = { number: unitPage, search: unitSearch.value, filter };
    unitSummaryButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.unitFilter === filter)));
  };
  const resetUnitPage = () => { unitPage = 1; filterUnits(); };
  unitSearch.addEventListener('input', resetUnitPage);
  unitStatus.addEventListener('change', resetUnitPage);
  [[unitPrevious, -1], [unitNext, 1]].forEach(([button, direction]) => {
    button.addEventListener('click', () => {
      unitPage += direction;
      filterUnits();
      unitPagination.closest('.stock-unit-panel').scrollIntoView({ block: 'start' });
    });
  });
  unitSummaryButtons.forEach((button) => button.addEventListener('click', () => {
    unitSearch.value = '';
    unitStatus.value = button.dataset.unitFilter;
    resetUnitPage();
    const unitDetails = page.querySelector('#inventory-unit-details');
    if (unitDetails) unitDetails.open = true;
    unitStatus.focus({ preventScroll: true });
    page.querySelector('.stock-unit-panel').scrollIntoView({ block: 'start' });
  }));
  filterUnits();
  if (atCentral() && (canManage() || isCentralAdmin())) {
    const partsButton = document.createElement('button'); partsButton.type = 'button'; partsButton.className = 'btn'; partsButton.textContent = 'Stok sparepart Pusat';
    partsButton.addEventListener('click', () => showPage('parts_stock')); page.querySelector('.head-actions').append(partsButton);
  }

  page.querySelector('#add-product')?.addEventListener('click', laptopWorkflowGuide);
  page.querySelector('#download-product-catalog')?.addEventListener('click', () => openInventoryCatalogPicker({ page, products, totals, branchId }));
  page.querySelector('#branch-public-catalog-links')?.addEventListener('click', openBranchCatalogLinks);

  page.querySelector('#export-products')?.addEventListener('click', () => downloadCsv('digi-laptop-produk.csv', products.map(({name,sku,brand,model,category,cost_price,retail_price,reseller_price,warranty_months,image_path}) => ({name,sku,brand,model,category,cost_price,retail_price,reseller_price,warranty_months,image_path}))));
  page.querySelector('#import-products')?.addEventListener('change', async (event) => { const file=event.target.files?.[0]; if(!file)return; try { const rows=parseCsv(await file.text()); const required=['name','sku','category']; if(!rows.length||required.some((key)=>!(key in rows[0]))) throw new Error('CSV wajib punya kolom name, sku, category. Gunakan Ekspor CSV sebagai contoh format.'); const seen=new Set();const productsToImport=rows.map((row)=>{const sku=String(row.sku||'').trim()||`DL-${crypto.randomUUID().slice(0,8).toUpperCase()}`;if(seen.has(sku))throw new Error(`SKU ${sku} muncul lebih dari sekali di file.`);seen.add(sku);return {id:products.find(p=>p.sku===sku)?.id||crypto.randomUUID(),organization_id:state.organization.id,name:String(row.name||'').trim(),sku,brand:row.brand||'',model:row.model||'',category:row.category||'Lainnya',cost_price:Number(row.cost_price||0),retail_price:Number(row.retail_price||0),reseller_price:Number(row.reseller_price||0),warranty_months:Number(row.warranty_months||0),image_path:row.image_path||products.find(p=>p.sku===sku)?.image_path||''}}); if(productsToImport.some((x)=>!x.name||![x.cost_price,x.retail_price,x.reseller_price,x.warranty_months].every(Number.isFinite)||[x.cost_price,x.retail_price,x.reseller_price,x.warranty_months].some(v=>v<0))) throw new Error('Nama produk atau nominal di CSV tidak valid.'); const result=await supabase.from('products').upsert(productsToImport,{onConflict:'id'}); if(result.error)throw result.error; toast(`${productsToImport.length} produk berhasil diimpor.`); await showPage('inventory'); } catch(error){toast(error.message||'CSV gagal diimpor.',true)} finally{event.target.value=''} });
  const productsPerPage = 8;
  let productPage = 1;
  const pagination = page.querySelector('#inventory-pagination');
  const previousPage = page.querySelector('#inventory-previous');
  const nextPage = page.querySelector('#inventory-next');
  const pageStatus = page.querySelector('#inventory-page-status');
  const withdrawGrid = page.querySelector('#inventory-rows');
  const withdrawPageSelect = page.querySelector('#inventory-withdraw-page-select');
  const withdrawCount = page.querySelector('#inventory-withdraw-count');
  const withdrawButton = page.querySelector('#inventory-withdraw-selected');
  const refreshWithdrawSelection = () => {
    if (!withdrawGrid || !withdrawPageSelect || !withdrawCount || !withdrawButton) return;
    const units = selectedWithdrawUnits();
    const selectedModels = [...selectedWithdrawProducts].filter((id) => readyUnitsForProduct(id).length).length;
    withdrawCount.textContent = units.length > 100
      ? `${selectedModels} produk · ${units.length} unit ditandai (maksimal 100 per koreksi)`
      : units.length ? `${selectedModels} produk · ${units.length} unit ditandai` : 'Belum ada unit ditandai';
    withdrawButton.disabled = !units.length || units.length > 100;
    withdrawButton.textContent = units.length ? `Keluarkan ${units.length} unit terpilih` : 'Keluarkan unit terpilih';
    const visible = [...withdrawGrid.querySelectorAll('[data-withdraw-product]')];
    const marked = visible.filter((input) => input.checked).length;
    withdrawPageSelect.checked = Boolean(visible.length && marked === visible.length);
    withdrawPageSelect.indeterminate = marked > 0 && marked < visible.length;
    withdrawPageSelect.disabled = !visible.length;
  };
  const applyProductFilters = () => {
    const category = page.querySelector('#inventory-category').value; const brand = page.querySelector('#inventory-brand').value; const stockFilter = page.querySelector('#inventory-stock').value; const sort = page.querySelector('#inventory-sort').value; const query = page.querySelector('#inventory-search').value.trim().toLowerCase(); const minPrice = Number(page.querySelector('#inventory-min-price').value || 0); const maxInput = page.querySelector('#inventory-max-price').value; const maxPrice = maxInput === '' ? Infinity : Number(maxInput);
    let filtered = (canEditProducts() ? products : branchProducts).filter((product) => {
      if (product.archived_at) return false;
      const items = stockByProduct.get(product.id) || [];
      const availableCount = totals.get(product.id) || 0;
      const hasStatus = (status) => items.some((item) => item.status === status);
      const statusMatch = (stockFilter === 'branch' && items.some((item) => item.status !== 'withdrawn')) || stockFilter === 'all' || (stockFilter === 'available' && availableCount > 0) || (stockFilter === 'empty' && availableCount === 0) || (stockFilter === 'pending_qc' && hasStatus('pending_qc')) || (stockFilter === 'repair' && items.some((item) => repairStatuses.has(item.status))) || (stockFilter === 'sold' && hasStatus('sold'));
      const price = Number(product.retail_price || 0);
      return (category === 'all' || product.category === category) && (brand === 'all' || normalizeBrand(product.brand) === normalizeBrand(brand)) && statusMatch && (!minPrice || price >= minPrice) && price <= maxPrice && (`${product.name} ${product.brand} ${product.model} ${product.sku}`.toLowerCase().includes(query)
          || items.some(item => [item.barcode, item.intake_batch_id, item.serial_number].some(value => value?.toLowerCase().includes(query))));
    });
    if (sort !== 'default') filtered = filtered.sort((a,b) => (Number(a.retail_price)-Number(b.retail_price)) * (sort === 'asc' ? 1 : -1));
    page.querySelector('#inventory-match-count').textContent = filtered.length + ' hasil';
    const pageCount = Math.max(1, Math.ceil(filtered.length / productsPerPage));
    productPage = Math.min(productPage, pageCount);
    const start = (productPage - 1) * productsPerPage;
    page.querySelector('#inventory-rows').innerHTML = renderProductCards(filtered.slice(start, start + productsPerPage)) || '<div class="empty"><b>Tidak ada produk yang cocok</b>Ubah filter merek, kategori, harga, atau kata pencarian.</div>';
    pagination.hidden = pageCount === 1;
    previousPage.disabled = productPage === 1;
    nextPage.disabled = productPage === pageCount;
    pageStatus.textContent = `Halaman ${productPage} / ${pageCount} · ${filtered.length} produk`;
    refreshWithdrawSelection();
  };
  withdrawGrid.addEventListener('change', (event) => {
    const input = event.target.closest('[data-withdraw-product]');
    if (!input) return;
    if (input.checked) selectedWithdrawProducts.add(input.dataset.withdrawProduct);
    else selectedWithdrawProducts.delete(input.dataset.withdrawProduct);
    refreshWithdrawSelection();
  });
  withdrawPageSelect?.addEventListener('change', () => {
    withdrawGrid.querySelectorAll('[data-withdraw-product]').forEach((input) => {
      input.checked = withdrawPageSelect.checked;
      if (input.checked) selectedWithdrawProducts.add(input.dataset.withdrawProduct);
      else selectedWithdrawProducts.delete(input.dataset.withdrawProduct);
    });
    refreshWithdrawSelection();
  });
  withdrawButton?.addEventListener('click', () => {
    const units = selectedWithdrawUnits();
    if (!units.length) return toast('Tandai stok siap jual yang ingin dikeluarkan.', true);
    if (units.length > 100) return toast('Pilih maksimal 100 unit dalam satu kali koreksi.', true);
    const unitsWithNames = units.map((unit) => ({ ...unit, product_name: products.find((product) => product.id === unit.product_id)?.name || 'Laptop' }));
    withdrawSelectedStockModal(unitsWithNames, branchId, state.organization.id);
  });
  ['#inventory-search','#inventory-category','#inventory-brand','#inventory-stock','#inventory-min-price','#inventory-max-price','#inventory-sort'].forEach((selector) => {
    page.querySelector(selector).addEventListener(selector === '#inventory-search' || selector.includes('price') ? 'input' : 'change', () => {
      productPage = 1;
      state.inventoryFilters = Object.fromEntries([...page.querySelectorAll('.inventory-catalog-panel .inventory-controls select, .inventory-catalog-panel .inventory-controls input')].map((field) => [field.id, field.value]));
      applyProductFilters();
    });
  });
  [[previousPage, -1], [nextPage, 1]].forEach(([button, direction]) => {
    button.addEventListener('click', () => {
      productPage += direction;
      applyProductFilters();
      pagination.closest('.inventory-catalog-panel').scrollIntoView({ block: 'start' });
    });
  });
  if (atCentral() && !state.inventoryFilters) page.querySelector('#inventory-stock').value = 'available';
  for (const [id, value] of Object.entries(state.inventoryFilters || {})) {
    const field = page.querySelector('#' + id);
    if (field && (field.tagName !== 'SELECT' || [...field.options].some((option) => option.value === value))) field.value = value;
  }
  page.querySelector('#inventory-branch-picker')?.addEventListener('change', (event) => {
    const selector = document.querySelector('#branch-select');
    selector.value = event.target.value;
    selector.dispatchEvent(new Event('change'));
  });
  applyProductFilters();
  page.querySelector('#inventory-rows').addEventListener('click', (event) => {
    const detailButton = event.target.closest('[data-view-product]');
    if (detailButton) {
      const id = detailButton.dataset.viewProduct;
      return productDetailModal(products.find((item) => item.id === id), totals.get(id) || 0, stockByProduct.get(id) || []);
    }
    const editButton = event.target.closest('[data-edit-product]');
    if (editButton) return productModal(products.find((item) => item.id === editButton.dataset.editProduct), totals.get(editButton.dataset.editProduct) || 0);
    const deleteButton = event.target.closest('[data-delete-product]');
    if (deleteButton && canManage()) {
      const product = products.find((item) => item.id === deleteButton.dataset.deleteProduct);
      if (!product) return;
      const organizationId = state.organization.id;
      const host = openModal('Hapus produk?', 'Tinjau unit dan riwayat sebelum menghapus produk.', `<div class="notice"><strong>${esc(product.name)}</strong><br />Produk hanya bisa dihapus jika belum terhubung dengan stok atau riwayat transaksi.</div>
        <div data-product-unit-history aria-live="polite"></div>
        <details class="product-form-photos">
          <summary>Jika produk sudah punya riwayat</summary>
          <p>Jika unit tes berasal dari stok awal dan batch masih utuh, buka <strong>Riwayat stok awal</strong> di cabang tempat batch dicatat. Pilih batch produk ini, klik <strong>Batalkan stok awal</strong>, lalu coba hapus produk lagi.</p>
          <p>Jika produk sudah punya riwayat dan tidak ada stok tersisa atau mutasi berjalan, pilih <strong>Arsipkan produk</strong> untuk menyembunyikannya dari daftar aktif sambil menyimpan riwayat.</p>
          <button type="button" class="btn" data-archive-product>Arsipkan produk</button>
          <button type="button" class="btn" data-view-opening-history>Lihat riwayat stok awal</button>
          <button type="button" class="btn" data-edit-from-delete>Edit produk</button>
        </details>`, async () => {
        if (!canManage() || state.organization?.id !== organizationId) throw new Error('Hanya pemilik toko yang dapat menghapus produk.');
        const { data, error } = await supabase.from('products').delete()
          .eq('id', product.id).eq('organization_id', organizationId).select('id');
        if (error?.code === '23503') {
          host.querySelector('details').open = true;
          throw new Error('Produk masih terhubung dengan riwayat stok atau transaksi. Gunakan Arsipkan produk jika stok sudah kosong.');
        }
        if (error) throw error;
        if (!data?.length) throw new Error('Produk tidak ditemukan atau akses hapus ditolak.');
        toast('Produk berhasil dihapus.');
        if (state.page === 'inventory') await showPage('inventory');
      }, 'Hapus produk');
      loadProductUnitHistory(host.querySelector('[data-product-unit-history]'), product);
      host.querySelector('[data-archive-product]').addEventListener('click', () => {
        archiveProductModal(product);
      });
      host.querySelector('[data-view-opening-history]').addEventListener('click', () => {
        host.querySelector('[data-close-modal]').click();
        showProductOpeningHistory(product);
      });
      host.querySelector('[data-edit-from-delete]').addEventListener('click', () => productModal(product, totals.get(product.id) || 0));
      return;
    }
    const photoButton = event.target.closest('[data-product-photo]');
    if (photoButton) productPhotoModal(products.find((item) => item.id === photoButton.dataset.productPhoto));
  });
  page.querySelector('#open-warranty-qr')?.addEventListener('click', () => showPage('warranty'));
  page.querySelectorAll('[data-print-barcode]').forEach((button) => button.addEventListener('click', () => {
    const printWindow = window.open('', '_blank', 'width=980,height=820');
    if (!printWindow) return toast('Izinkan pop-up untuk membuka pratinjau barcode.', true);
    printBarcode(button.dataset.printBarcode, printWindow);
  }));
  const openingHistory = page.querySelector('#opening-stock-history');
  if (openingHistory) bindOpeningHistory(openingHistory, openingBatches, branchId, (batch, matchesBarcode) => {
    const product = products.find((item) => item.id === batch.product_id);
    if (!product) return;
    const units = (stockByProduct.get(product.id) || []).filter((unit) =>
      unit.opening_batch_id === batch.id && unit.status === 'available' && unit.quantity > 0 && matchesBarcode(unit.barcode));
    if (!units.length) return toast('Tidak ada unit siap jual yang cocok di batch ini pada cabang yang dipilih.', true);
    productDetailModal(product, totals.get(product.id) || 0, units);
    document.querySelector('#pamphlet-unit')?.focus();
  });
  page.querySelectorAll('[data-correct-opening]').forEach((button) => button.addEventListener('click', async () => {
    const batch = openingBatches.find((item) => item.id === button.dataset.correctOpening);
    const product = products.find((item) => item.id === batch?.product_id);
    if (!product || !canEditProducts()) return;
    try {
      const items = checkError(await supabase.from('stock_items')
        .select('serial_number,quantity,status,branch_id').eq('opening_batch_id', batch.id).order('created_at').order('id'));
      if (items.some((item) => item.status !== 'available' || item.branch_id !== batch.branch_id)
        || items.reduce((total, item) => total + Number(item.quantity), 0) !== Number(batch.unit_count)) {
        throw new Error('Koreksi hanya tersedia untuk batch stok awal yang masih utuh dan belum dipakai.');
      }
      if (page.isConnected && state.branchId === batch.branch_id) openingStockModal([product], { ...batch, items });
    } catch (error) { toast(error.message || 'Data stok awal gagal dimuat.', true); }
  }));
  page.querySelectorAll('[data-cancel-opening]').forEach((button) => button.addEventListener('click', () => {
    if (!canManage()) return;
    const batch = openingBatches.find((item) => item.id === button.dataset.cancelOpening);
    if (!batch) return;
    openModal('Batalkan stok awal?', 'Unit dan barcode dari batch salah input ini akan dihapus.', `<div class="notice"><strong>${esc(batch.products?.name || 'Produk')}</strong> · ${Number(batch.unit_count)} unit · ${esc(branchName(state.branchId))}<br />Batch harus masih utuh dan belum pernah dipakai.</div>`, async () => {
      checkError(await supabase.rpc('cancel_unused_opening_stock', { _batch_id: batch.id }));
      toast('Stok awal berhasil dibatalkan.');
      if (state.page === 'inventory') await showPage('inventory');
    }, 'Batalkan stok awal');
  }));
  page.querySelectorAll('[data-print-opening]').forEach((button) => button.addEventListener('click', async () => {
    const printWindow = window.open('', '_blank', 'width=980,height=820');
    if (!printWindow) return toast('Izinkan pop-up untuk membuka pratinjau barcode.', true);
    try {
      const { data, error } = await supabase.from('stock_items').select('barcode,supplier,quantity,serial_number,products(name,sku,category)').eq('opening_batch_id', button.dataset.printOpening).order('created_at');
      if (error) throw error;
      if (!data?.length) throw new Error('Unit untuk batch stok awal ini tidak ditemukan.');
      await printBarcodeLabels(data.map((item) => ({ ...item, supplier: item.supplier || 'Stok awal' })), printWindow);
    } catch (error) { printWindow.close(); toast(error.message || 'Label stok awal gagal dimuat.', true); }
  }));
  page.querySelectorAll('[data-withdraw-stock-unit]').forEach((button) => button.addEventListener('click', () => {
    if (!canEditProducts() || state.branchId !== branchId) return;
    const unit = laptopUnits.find((item) => item.id === button.dataset.withdrawStockUnit);
    if (!unit) return;
    const product = products.find((item) => item.id === unit.product_id);
    openModal('Koreksi stok — Keluarkan unit', 'Unit akan dikeluarkan dari stok tersedia. Riwayat barcode dan mutasi tetap tersimpan.', `
      <div class="notice"><strong>${esc(product?.name || 'Laptop')}</strong><br />${esc(unit.barcode)} · ${esc(branchName(branchId))}</div>
      <div class="field"><label for="withdraw-stock-reason">Alasan koreksi</label>
        <textarea id="withdraw-stock-reason" name="reason" rows="3" minlength="3" maxlength="300" required placeholder="Contoh: Unit ini dicatat untuk uji coba"></textarea>
      </div>`, async (form) => {
      if (!canEditProducts() || state.branchId !== branchId) throw new Error('Cabang aktif berubah. Buka kembali daftar unit.');
      const reason = String(form.get('reason') || '').trim();
      if (reason.length < 3) throw new Error('Isi alasan koreksi minimal 3 karakter.');
      checkError(await supabase.rpc('withdraw_stock_unit', { _unit_id: unit.id, _branch_id: branchId, _reason: reason }));
      toast(`Unit ${unit.barcode} sudah dikeluarkan dari stok.`);
      if (state.page === 'inventory' && state.branchId === branchId) await showPage('inventory');
    }, 'Keluarkan unit');
  }));
  page.querySelectorAll('[data-print-warranty-unit]').forEach((button) => button.addEventListener('click', () => { const unit=stock.find((item) => item.id===button.dataset.printWarrantyUnit); if (unit) printWarrantyQr({...unit,products:products.find((product) => product.id===unit.product_id)}); }));
}

function restoreUnitButton(id) {
  return `<button type="button" class="small-btn" data-restore-stock-unit="${esc(id)}">Kembalikan ke stok</button>`;
}

function bindRestoreUnitButtons(page, units, products) {
  page.querySelectorAll('[data-restore-stock-unit]').forEach(button => button.addEventListener('click', async () => {
    if (!canManage() || button.disabled) return;
    const unit = units.find(item => item.id === button.dataset.restoreStockUnit);
    const product = products.find(item => item.id === unit?.product_id);
    if (!unit || !product) return;
    button.disabled = true;
    try {
      const current = checkError(await supabase.from('stock_items')
        .select('withdrawn_from_status').eq('id', unit.id).eq('status', 'withdrawn').single());
      if (!button.isConnected || !canManage()) return;
      const prior = current.withdrawn_from_status;
      const central = state.branches.some(branch => branch.id === unit.branch_id && branch.is_central);
      openModal('Kembalikan unit ke stok?', 'Satu unit akan dikembalikan dengan kode dan modal yang sama.',
        `<div class="notice"><strong>${esc(product.name)}</strong><br>${esc(unit.barcode)} · ${esc(branchName(unit.branch_id))} · ${money(unit.acquisition_cost)}
        ${product.archived_at ? '<br>Produk juga akan diaktifkan kembali di inventaris.' : ''}</div>
        ${prior ? `<p>Status setelah dipulihkan <strong>${esc(stockStatusText[prior] || prior)}</strong></p>` : `
          <div class="field"><label for="restore-legacy-status">Status unit untuk koreksi lama</label>
          <select id="restore-legacy-status" name="legacy" required><option value="">Pilih setelah memeriksa unit</option>
          ${central ? '<option value="pending_qc">Menunggu QC</option>' : ''}<option value="available">Tersedia · sudah diperiksa</option></select></div>`}
        <div class="field"><label for="restore-stock-reason">Alasan pemulihan</label>
        <textarea id="restore-stock-reason" name="reason" minlength="3" maxlength="300" rows="3" required></textarea></div>
        <label><input type="checkbox" required /> Barang fisik ada di cabang ini dan statusnya sudah saya periksa.</label>`,
        async form => {
          const status = checkError(await supabase.rpc('restore_withdrawn_stock', {
            _unit_id: unit.id, _legacy_status: form.get('legacy'), _reason: form.get('reason'),
          }));
          toast(`Unit ${unit.barcode} dikembalikan · ${stockStatusText[status] || status}.`);
          if (state.page === 'inventory') await showPage('inventory');
        }, 'Kembalikan ke stok');
    } catch (error) {
      toast(error.message || 'Status unit tidak dapat dimuat.', true);
    } finally {
      button.disabled = false;
    }
  }));
}

async function inventoryArchivePage(page) {
  const organizationId = state.organization.id;
  const [products, archiveStock] = await Promise.all([
    fetchAllRows(supabase.from('products').select('id,name,sku,category,archived_at').eq('organization_id', organizationId).order('name')),
    fetchAllRows(supabase.from('stock_items').select('id,product_id,branch_id,barcode,acquisition_cost,status')
      .eq('organization_id', organizationId).order('barcode')),
  ]);
  if (!page.isConnected || !canManage() || !state.inventoryArchiveOpen) return;
  const archived = products.filter(product => product.archived_at);
  const productById = new Map(products.map(product => [product.id, product]));
  const units = archiveStock.filter(unit => unit.status==='withdrawn' && productById.get(unit.product_id)?.category?.trim().toLowerCase() === 'laptop');
  page.innerHTML = `${header('Arsip produk & unit', 'Semua cabang · produk yang diarsipkan dan unit yang dikeluarkan lewat koreksi.',
    '<button type="button" class="btn" data-inventory-back>Kembali ke Produk & stok</button>')}
    <div class="field"><label for="inventory-archive-search">Cari produk atau barcode</label><input type="search" id="inventory-archive-search" placeholder="Nama, SKU, atau barcode" /></div>
    <section class="panel table-panel"><div class="panel-head"><div class="panel-title">Produk diarsipkan</div></div>
      <div class="table-wrap"><table><thead><tr><th>Produk / SKU</th><th>Diarsipkan</th><th>Aksi</th></tr></thead><tbody>
      ${archived.map(product => `<tr data-archive-row data-archive-search="${esc([product.name,product.sku,...archiveStock.filter(unit=>unit.product_id===product.id).map(unit=>unit.barcode)].join(' ').toLowerCase())}"><td><b>${esc(product.name)}</b><div class="field-hint">${esc(product.sku || '')}</div></td>
      <td>${new Date(product.archived_at).toLocaleDateString('id-ID')}</td><td><button type="button" class="small-btn" data-unarchive-product="${esc(product.id)}">Aktifkan produk</button></td></tr>`).join('')}
      <tr data-archive-empty><td colspan="3">Tidak ada produk arsip yang cocok.</td></tr></tbody></table></div></section>
    <section class="panel table-panel"><div class="panel-head"><div class="panel-title">Unit yang dikeluarkan</div></div>
      <div class="table-wrap"><table><thead><tr><th>Barcode / produk</th><th>Cabang</th><th>Modal</th><th>Aksi</th></tr></thead><tbody>
      ${units.map(unit => `<tr data-archive-row><td><b>${esc(unit.barcode)}</b><div class="field-hint">${esc(productById.get(unit.product_id)?.name || 'Laptop')}</div></td>
      <td>${esc(branchName(unit.branch_id))}</td><td>${money(unit.acquisition_cost)}</td><td>${restoreUnitButton(unit.id)}</td></tr>`).join('')}
      <tr data-archive-empty><td colspan="4">Tidak ada unit keluaran yang cocok.</td></tr></tbody></table></div></section>`;
  page.querySelector('[data-inventory-back]').addEventListener('click', () => {
    state.inventoryArchiveOpen = false;
    showPage('inventory');
  });
  const search = page.querySelector('#inventory-archive-search');
  const tables = [...page.querySelectorAll('tbody')].map(table => ({
    table, rows: [...table.querySelectorAll('[data-archive-row]')], empty: table.querySelector('[data-archive-empty]'),
  }));
  const filter = () => {
    const query = search.value.trim().toLowerCase();
    tables.forEach(({ table, rows, empty }) => filterPagedRows(table, rows,
      row => (row.dataset.archiveSearch || row.textContent.toLowerCase()).includes(query), empty));
  };
  search.addEventListener('input', filter);
  filter();
  bindRestoreUnitButtons(page, units, products);
  page.querySelectorAll('[data-unarchive-product]').forEach(button => button.addEventListener('click', () => {
    const product = productById.get(button.dataset.unarchiveProduct);
    if (!product || !canManage()) return;
    openModal('Aktifkan produk?', 'Produk kembali ke daftar inventaris dengan jumlah stok yang tercatat saat ini.',
      `<div class="notice">${esc(product.name)}</div>`, async () => {
        if (!canManage()) throw new Error('Hanya Pemilik dapat membuka arsip produk.');
        checkError(await supabase.from('products').update({ archived_at: null })
          .eq('organization_id', organizationId).eq('id', product.id).select('id').single());
        toast('Produk kembali aktif di inventaris.');
        if (state.page === 'inventory') await showPage('inventory');
      }, 'Aktifkan produk');
  }));
}

function bindOpeningHistory(panel, batches, branchId, openPamphlet) {
  let activeProductId = '';
  const productFilter = panel.querySelector('[data-opening-product-filter]');
  const unitSearch = panel.querySelector('#opening-unit-search');
  const scanButton = panel.querySelector('#opening-scan-button');
  const scanner = panel.querySelector('#opening-scanner');
  const brand = panel.querySelector('#opening-brand');
  const model = panel.querySelector('#opening-model');
  const bulk = panel.querySelector('#cancel-opening-group');
  const more = panel.querySelector('[data-opening-more]');
  const rows = [...panel.querySelectorAll('[data-opening-row]')];
  const key = (value) => (value || '').trim().toLowerCase();
  const options = (select, choices, placeholder) => {
    const labels = new Map(choices.filter(key).map((value) => [key(value), value.trim()]));
    select.replaceChildren(new Option(placeholder, ''), ...[...labels]
      .sort((a, b) => a[1].localeCompare(b[1], 'id')).map(([value, label]) => new Option(label, value)));
  };
  const laptops = batches.filter((batch) => key(batch.products?.category) === 'laptop');
  options(brand, laptops.map((batch) => batch.products.brand), 'Semua merek');
  const brandMatches = () => laptops.filter((batch) => !brand.value || key(batch.products.brand) === brand.value);
  let exactBarcode = false;
  const matchesBarcode = (barcode) => {
    const query = key(unitSearch.value);
    return !query || (exactBarcode ? key(barcode) === query : key(barcode).includes(query));
  };
  const matching = () => {
    const candidates = !brand.value && !model.value ? batches : brandMatches()
      .filter((batch) => !model.value || key(batch.products.model) === model.value);
    return candidates.filter((batch) => (!activeProductId || batch.product_id === activeProductId)
      && (!key(unitSearch.value) || batch.stock_items?.some((unit) => matchesBarcode(unit.barcode))));
  };
  let limit = 20;
  const render = () => {
    const matches = matching();
    const visible = new Set(matches.slice(0, limit).map((batch) => batch.id));
    rows.forEach((row) => { row.hidden = !visible.has(row.dataset.openingRow); });
    panel.querySelector('[data-opening-empty]').hidden = matches.length > 0;
    panel.querySelector('[data-opening-count]').textContent = `${visible.size} dari ${matches.length} batch`;
    more.hidden = visible.size === matches.length;
    bulk.hidden = !(canManageOpeningStock() && brand.value && model.value && matches.length && !key(unitSearch.value) && !activeProductId);
  };
  const updateModels = () => {
    options(model, brandMatches().map((batch) => batch.products.model), 'Semua tipe');
    limit = 20;
    render();
  };
  brand.addEventListener('change', updateModels);
  panel.addEventListener('filter-opening-product', (event) => {
    activeProductId = event.detail.id;
    productFilter.hidden = false;
    productFilter.querySelector('span').textContent = event.detail.name;
    unitSearch.value = '';
    exactBarcode = false;
    brand.value = '';
    updateModels();
  });
  productFilter.querySelector('button').addEventListener('click', () => {
    activeProductId = '';
    productFilter.hidden = true;
    limit = 20;
    render();
  });
  const searchBarcode = () => {
    if (!key(unitSearch.value)) return;
    exactBarcode = true;
    brand.value = '';
    updateModels();
  };
  unitSearch.addEventListener('input', () => { exactBarcode = false; limit = 20; render(); });
  unitSearch.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    searchBarcode();
  });
  scanButton.addEventListener('click', async () => {
    if (scanner.querySelector('video')) return;
    scanButton.disabled = true;
    try {
      await startScanner(scanner, unitSearch, ['code_128'], searchBarcode);
    } finally {
      scanButton.disabled = false;
    }
  });
  panel.querySelectorAll('[data-opening-pamphlet]').forEach((button) => button.addEventListener('click', () => {
    if (state.branchId !== branchId) return;
    const batch = batches.find((item) => item.id === button.dataset.openingPamphlet);
    if (batch) openPamphlet(batch, matchesBarcode);
  }));
  model.addEventListener('change', () => { limit = 20; render(); });
  more.addEventListener('click', () => { limit += 20; render(); });
  bulk.addEventListener('click', () => {
    if (!canManageOpeningStock() || state.branchId !== branchId || !brand.value || !model.value || key(unitSearch.value) || activeProductId) return;
    const matches = matching();
    const units = matches.reduce((sum, batch) => sum + Number(batch.unit_count), 0);
    const brandKey = brand.value;
    const modelKey = model.value;
    const label = `${brand.selectedOptions[0].text} ${model.selectedOptions[0].text}`;
    openModal('Batalkan stok awal tipe ini?', 'Unit dan barcode dari batch yang masih utuh akan dihapus.',
      `<div class="notice"><strong>${esc(label)}</strong><br />${esc(branchName(branchId))} · ${matches.length} batch · ${units} unit.
      Batch yang sudah dijual, dimutasi, atau dipakai akan dilewati.</div>`, async () => {
        const result = checkError(await supabase.rpc('bulk_cancel_opening_stock', {
          _branch_id: branchId, _brand: brandKey, _model: modelKey, _batch_ids: matches.map((batch) => batch.id),
        }));
        toast(`${result.cancelled_batches} batch (${result.cancelled_units} unit) dibatalkan. ${result.skipped_batches} batch dilewati.`);
        if (state.page === 'inventory') await showPage('inventory');
      }, 'Batalkan batch yang masih utuh');
  });
  updateModels();
}

async function transfersPage(page) {
  const branchId = state.branchId;
  const query = supabase.from('stock_transfers').select('*').order('created_at', { ascending: false }).limit(200);
  const { data: transfers, error } = await query;
  if (error) throw error;
  const rows = transfers || [];
  const items = rows.length
    ? await fetchAllRows(supabase.from('stock_transfer_items').select('id,transfer_id,product_id,source_stock_item_id,received_stock_item_id,source_barcode,target_barcode,quantity,unit_cost,split_lot,products(name,sku,category)').in('transfer_id', rows.map((row) => row.id)).order('created_at'))
    : [];
  const itemsByTransfer = new Map();
  items.forEach((item) => itemsByTransfer.set(item.transfer_id, [...(itemsByTransfer.get(item.transfer_id) || []), item]));
  const inTransit = rows.filter((row) => row.status === 'in_transit');
  const incoming = inTransit.filter((row) => row.destination_branch_id === branchId).length;
  const incomingCount = isCentralAdmin() ? inTransit.length : incoming;
  const incomingLabel = isCentralAdmin() ? 'Menunggu diterima · semua cabang' : `Perlu diterima · ${esc(branchName(branchId))}`;
  const outgoing = inTransit.filter((row) => row.source_branch_id === branchId).length;
  const completed = rows.filter((row) => row.status === 'received' && (row.source_branch_id === branchId || row.destination_branch_id === branchId)).length;
  if (!page.isConnected || state.branchId !== branchId) return;
  page.innerHTML = `${header('Mutasi stok antar cabang', 'Alur: cabang asal mengirim → cabang tujuan menerima → stok dan pamflet tersedia di cabang tujuan.', canManage() || isCentralAdmin() ? '<button class="btn primary" id="new-stock-transfer">+ Kirim mutasi</button>' : '')}
    <div class="notice"><b>Catatan:</b> saat masih dalam perjalanan, stok belum bisa dijual atau dicetak pamflet dari cabang tujuan. Setelah barang fisik diterima dan mutasi dikonfirmasi, unit muncul di Produk &amp; stok cabang tujuan.</div>
    <div class="cards"><article class="card"><div class="card-label">${incomingLabel}</div><div class="card-value">${incomingCount}</div><div class="card-sub">Terima setelah barang fisik dan barcode cocok</div></article><article class="card"><div class="card-label">Sedang dikirim dari cabang ini</div><div class="card-value">${outgoing}</div><div class="card-sub">Stok asal sudah dikunci selama perjalanan</div></article><article class="card"><div class="card-label">Mutasi selesai di cabang ini</div><div class="card-value">${completed}</div><div class="card-sub">Riwayat terbaru: ${rows.length} mutasi di toko</div></article></div>
    <section class="panel table-panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">Riwayat mutasi barang</div><div class="panel-sub">Laptop mempertahankan barcode. Mutasi sebagian lot sparepart membuat barcode lot baru di cabang tujuan.</div></div><input class="search" type="search" id="transfer-unit-search" aria-label="Cari kode unit, produk, atau nomor mutasi" placeholder="Cari kode unit atau mutasi" /></div><div class="table-wrap"><table><thead><tr><th>NO. / WAKTU</th><th>ASAL → TUJUAN</th><th>BARANG</th><th>STATUS</th><th>CATATAN</th><th>AKSI</th></tr></thead><tbody>${rows.map((transfer) => {
      const transferItems = itemsByTransfer.get(transfer.id) || [];
      const canReceive = transfer.status === 'in_transit' && (canManage() || isCentralAdmin() || state.profile.branch_id === transfer.destination_branch_id);
      const cancelled = transfer.status === 'cancelled';
      const status = cancelled ? 'Dibatalkan' : transfer.status === 'received' ? 'Diterima' : `Menunggu diterima · ${branchName(transfer.destination_branch_id)}`;
      const cancelAction = canSelectBranches() && !cancelled
        ? `<button type="button" class="small-btn danger" data-cancel-transfer="${transfer.id}">Batalkan mutasi</button>` : '';
      const cancellation = cancelled ? `<div class="field-hint">Alasan batal: ${esc(transfer.cancellation_reason || '—')}</div>` : '';
      return `<tr data-transfer-row="${esc(transfer.id)}"><td class="product-name">${esc(transfer.transfer_number)}<div class="field-hint">${new Date(transfer.created_at).toLocaleString('id-ID')}</div></td><td>${esc(branchName(transfer.source_branch_id))}<div class="field-hint">→ ${esc(branchName(transfer.destination_branch_id))}</div></td><td>${transferItems.map((item) => `<div class="transfer-item-line"><b>${esc(item.products?.name || 'Barang')}</b> · ${Number(item.quantity)} unit<div class="field-hint">${esc(item.source_barcode)}${item.target_barcode && item.target_barcode !== item.source_barcode ? ` → ${esc(item.target_barcode)}` : ''}</div></div>`).join('') || '—'}</td><td><span class="pill ${transfer.status === 'received' ? '' : 'warn'}">${esc(status)}</span></td><td>${esc(transfer.note || '—')}${cancellation}</td><td>${cancelled ? '<span class="field-hint">Sudah dibatalkan</span>' : canReceive ? `<button class="small-btn" data-receive-transfer="${transfer.id}">Terima & aktifkan stok</button>` : transfer.status === 'in_transit' ? `<span class="field-hint">Menunggu cabang tujuan menerima barang</span>` : `<span class="field-hint">${transfer.received_at ? new Date(transfer.received_at).toLocaleString('id-ID') : ''}</span>`}${cancelAction ? `<div>${cancelAction}</div>` : ''}</td></tr>`;
    }).join('') || '<tr><td colspan="6"><div class="empty"><b>Belum ada mutasi stok</b>Buat mutasi untuk memindahkan barang antar cabang.</div></td></tr>'}<tr data-transfer-search-empty hidden><td colspan="6"><div class="empty">Tidak ada mutasi yang cocok.</div></td></tr></tbody></table></div>
    <nav class="inventory-pagination" id="transfer-pagination" aria-label="Halaman riwayat mutasi" hidden>
      <button type="button" class="btn" data-transfer-prev>Sebelumnya</button>
      <span data-transfer-page role="status"></span>
      <button type="button" class="btn" data-transfer-next>Berikutnya</button>
    </nav></section>`;
  const transferRows = [...page.querySelectorAll('[data-transfer-row]')];
  const transferSearch = page.querySelector('#transfer-unit-search');
  const pagination = page.querySelector('#transfer-pagination');
  const previous = pagination.querySelector('[data-transfer-prev]');
  const next = pagination.querySelector('[data-transfer-next]');
  const pageLabel = pagination.querySelector('[data-transfer-page]');
  const pageSize = 10;
  let currentPage = 1;
  const renderTransfers = () => {
    const query = transferSearch.value.trim().toLowerCase();
    const matches = transferRows.filter((row) => row.textContent.toLowerCase().includes(query));
    const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
    currentPage = Math.min(currentPage, totalPages);
    const offset = (currentPage - 1) * pageSize;
    const visible = new Set(matches.slice(offset, offset + pageSize));
    transferRows.forEach((row) => { row.hidden = !visible.has(row); });
    page.querySelector('[data-transfer-search-empty]').hidden = matches.length > 0 || !query || !transferRows.length;
    previous.disabled = currentPage === 1;
    next.disabled = currentPage === totalPages;
    pagination.hidden = totalPages === 1;
    pageLabel.textContent = `Halaman ${currentPage} dari ${totalPages} · ${matches.length} mutasi`;
  };
  transferSearch.addEventListener('input', () => {
    currentPage = 1;
    renderTransfers();
  });
  [[previous, -1], [next, 1]].forEach(([button, step]) => button.addEventListener('click', () => {
    currentPage += step;
    renderTransfers();
    transferSearch.closest('.panel-head').scrollIntoView({ block: 'start' });
  }));
  renderTransfers();
  page.querySelector('#new-stock-transfer')?.addEventListener('click', transferModal);
  page.querySelectorAll('[data-cancel-transfer]').forEach((button) => button.addEventListener('click', () => {
    const transfer = rows.find((row) => row.id === button.dataset.cancelTransfer);
    if (!transfer || !canSelectBranches()) return;
    const message = transfer.status === 'received'
      ? 'Pastikan barang fisik sudah kembali ke cabang asal. Pembatalan hanya bisa dilakukan jika stok tujuan masih utuh dan belum dipakai.'
      : 'Pastikan barang fisik ada di cabang asal sebelum stok dikembalikan.';
    openModal(`Batalkan mutasi ${esc(transfer.transfer_number)}?`, message,
      `<div class="notice">Stok akan dikembalikan ke <strong>${esc(branchName(transfer.source_branch_id))}</strong>. Pembatalan tercatat di riwayat.</div>
      <div class="field"><label for="transfer-cancellation-reason">Alasan pembatalan</label><textarea id="transfer-cancellation-reason" name="reason" required minlength="3" maxlength="500" rows="3"></textarea></div>
      <label><input type="checkbox" required /> Barang fisik sudah ada di cabang asal.</label>`,
      async (form) => {
        checkError(await supabase.rpc('cancel_stock_transfer', { _transfer_id: transfer.id, _reason: form.get('reason') }));
        toast('Mutasi dibatalkan dan stok dikembalikan ke cabang asal.');
        if (state.page === 'transfers') await showPage('transfers');
      }, 'Batalkan mutasi');
  }));
  page.querySelectorAll('[data-receive-transfer]').forEach((button) => button.addEventListener('click', () => {
    const transfer = rows.find((row) => row.id === button.dataset.receiveTransfer);
    receiveStockTransferModal(transfer, itemsByTransfer.get(transfer?.id) || []);
  }));
}

async function transferModal() {
  const owner = canManage();
  const sourceId = state.branches.some((branch) => branch.id === state.branchId && branch.is_active) ? state.branchId : centralBranch()?.id;
  const allowed = owner || isCentralAdmin();
  const activeBranches = state.branches.filter((branch) => branch.is_active);
  if (!allowed || !sourceId || activeBranches.length < 2) return toast('Mutasi lintas cabang hanya untuk Pemilik/Admin Pusat dan memerlukan dua cabang aktif.', true);
  const sourceField = `<div class="field"><label>Cabang asal</label><select name="source_branch_id" id="transfer-source" required>${activeBranches.map((branch) => `<option value="${branch.id}" ${branch.id === sourceId ? 'selected' : ''}>${esc(branch.name)}</option>`).join('')}</select></div>`;
  const host = openModal('Kirim mutasi stok', 'Pilih cabang asal dan tujuan. Stok keluar dari asal saat dikirim dan baru tersedia di tujuan setelah dikonfirmasi diterima.', `<div class="form-grid">${sourceField}<div class="field"><label>Cabang tujuan</label><select name="destination_branch_id" id="transfer-destination" required></select></div><div class="field full"><label>Catatan (opsional)</label><input name="note" maxlength="1000" placeholder="Contoh: pengiriman unit ke cabang Malang" /></div><div class="field full"><label for="transfer-barcode">Scan barcode stok</label><div class="transfer-scan-controls"><input id="transfer-barcode" type="text" autocomplete="off" spellcheck="false" placeholder="Scan barcode, atau ketik lalu tekan Enter" /><button class="btn" type="button" id="transfer-scan-add">Tambah barcode</button><button class="btn" type="button" id="transfer-camera">Kamera</button></div><div id="transfer-camera-preview"></div><small class="field-hint" id="transfer-scan-status" role="status">Gunakan barcode internal pada label stok cabang asal.</small></div><div class="field full"><label>Daftar barang</label><div class="transfer-lines" id="transfer-lines"></div><button class="btn" type="button" id="add-transfer-line">＋ Tambah barang</button><small class="field-hint">Laptop dipindah per unit/barcode. Sparepart dapat dipindah sebagian dari satu lot.</small></div></div>`, async (form) => {
    const sourceBranchId = String(form.get('source_branch_id') || sourceId);
    const destinationBranchId = String(form.get('destination_branch_id') || '');
    if (!destinationBranchId || destinationBranchId === sourceBranchId) throw new Error('Cabang asal dan tujuan harus berbeda.');
    const stockIds = form.getAll('stock_item_id').map(String);
    const quantities = form.getAll('quantity').map(Number);
    const transferItems = stockIds.map((stock_item_id, index) => ({ stock_item_id, quantity: quantities[index] })).filter((item) => item.stock_item_id);
    if (!transferItems.length) throw new Error('Pilih setidaknya satu barang untuk dimutasi.');
    if (new Set(transferItems.map((item) => item.stock_item_id)).size !== transferItems.length) throw new Error('Barang yang sama hanya boleh muncul satu kali dalam satu mutasi.');
    if (transferItems.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1)) throw new Error('Jumlah mutasi harus berupa bilangan bulat minimal satu.');
    const result = checkError(await supabase.rpc('create_stock_transfer', {
      _source_branch_id: sourceBranchId,
      _destination_branch_id: destinationBranchId,
      _items: transferItems,
      _note: String(form.get('note') || '').trim(),
    }));
    toast(`Mutasi ${result.transfer_number} dikirim. Stok tujuan bertambah setelah diterima.`);
    await showPage('transfers');
  }, 'Kirim mutasi');

  const form = host.querySelector('#active-modal');
  const destinationSelect = form.querySelector('#transfer-destination');
  const linesHost = form.querySelector('#transfer-lines');
  const barcodeInput = form.querySelector('#transfer-barcode');
  const scanStatus = form.querySelector('#transfer-scan-status');
  const cameraPreview = form.querySelector('#transfer-camera-preview');
  const cameraButton = form.querySelector('#transfer-camera');
  let stockRows = [];
  let stockLoading = true;
  let lineValues = [{ stock_item_id: '', quantity: 1 }];
  const getSource = () => String(form.elements.namedItem('source_branch_id').value);
  const refreshDestinations = () => {
    const previous = destinationSelect.value;
    const options = state.branches.filter((branch) => branch.is_active && branch.id !== getSource());
    destinationSelect.innerHTML = options.map((branch) => `<option value="${branch.id}" ${branch.id === previous ? 'selected' : ''}>${esc(branch.name)}</option>`).join('');
    if (!options.some((branch) => branch.id === previous)) destinationSelect.value = options[0]?.id || '';
  };
  const loadStock = async () => {
    stockLoading = true;
    try {
      stockRows = await fetchAllRows(supabase.from('stock_items').select('id,barcode,quantity,products(name,category)')
        .eq('branch_id', getSource()).eq('status', 'available').gt('quantity', 0).order('created_at', { ascending: false }));
    } finally {
      stockLoading = false;
    }
  };
  const renderLines = () => {
    linesHost.innerHTML = lineValues.map((line, index) => {
      const options = stockRows.map((item) => `<option value="${item.id}" data-quantity="${Number(item.quantity)}" data-category="${esc(item.products?.category || '')}" ${item.id === line.stock_item_id ? 'selected' : ''}>${esc(item.products?.name || 'Barang')} · ${esc(item.barcode)} · stok ${Number(item.quantity)}</option>`).join('');
      return `<div class="transfer-line-row"><select name="stock_item_id" data-transfer-index="${index}" aria-label="Pilih barang" required><option value="">${stockRows.length ? 'Pilih barang / barcode' : 'Tidak ada stok siap dimutasi'}</option>${options}</select><input name="quantity" data-quantity-index="${index}" aria-label="Jumlah mutasi" type="number" min="1" value="${Number(line.quantity) || 1}" required /><button class="small-btn" type="button" data-remove-transfer-line="${index}">Hapus</button></div>`;
    }).join('');
    linesHost.querySelectorAll('[data-transfer-index]').forEach((select) => select.addEventListener('change', () => {
      const index = Number(select.dataset.transferIndex), selected = select.selectedOptions[0];
      lineValues[index].stock_item_id = select.value;
      const input = linesHost.querySelector(`[data-quantity-index="${index}"]`);
      const laptop = selected?.dataset.category?.toLowerCase() === 'laptop';
      input.max = laptop ? '1' : selected?.dataset.quantity || '';
      input.value = laptop ? '1' : String(Math.min(Number(input.value) || 1, Number(input.max) || 1));
      lineValues[index].quantity = Number(input.value);
    }));
    linesHost.querySelectorAll('[data-quantity-index]').forEach((input) => input.addEventListener('input', () => { lineValues[Number(input.dataset.quantityIndex)].quantity = Number(input.value); }));
    linesHost.querySelectorAll('[data-remove-transfer-line]').forEach((button) => button.addEventListener('click', () => { lineValues.splice(Number(button.dataset.removeTransferLine), 1); renderLines(); }));
  };
  const addScannedUnit = () => {
    if (form.querySelector('[type="submit"]').disabled) return;
    const code = barcodeInput.value.trim().toUpperCase();
    if (!code) return;
    const item = stockRows.find(row => row.barcode.toUpperCase() === code);
    if (stockLoading) scanStatus.textContent = 'Daftar stok sedang dimuat. Coba lagi sebentar.';
    else if (!item) scanStatus.textContent = 'Barcode tidak ditemukan di stok cabang asal yang siap dikirim.';
    else if (lineValues.some(line => line.stock_item_id === item.id)) scanStatus.textContent = 'Barcode ini sudah masuk daftar kirim.';
    else if (lineValues.filter(line => line.stock_item_id).length >= 100) scanStatus.textContent = 'Satu mutasi maksimal 100 baris barang.';
    else {
      const empty = lineValues.find(line => !line.stock_item_id);
      const picked = { stock_item_id: item.id, quantity: 1 };
      if (empty) Object.assign(empty, picked);
      else lineValues.push(picked);
      renderLines();
      barcodeInput.value = '';
      scanStatus.textContent = `${item.products?.name || 'Barang'} · ${item.barcode} ditambahkan.`;
    }
    barcodeInput.focus();
    barcodeInput.select();
  };
  barcodeInput.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    addScannedUnit();
  });
  form.querySelector('#transfer-scan-add').addEventListener('click', addScannedUnit);
  cameraButton.addEventListener('click', async () => {
    if (cameraPreview.querySelector('video')) return;
    cameraButton.disabled = true;
    await startScanner(cameraPreview, barcodeInput, ['code_128'], addScannedUnit);
    cameraButton.disabled = false;
  });
  form.querySelector('#add-transfer-line').addEventListener('click', () => { lineValues.push({ stock_item_id: '', quantity: 1 }); renderLines(); });
  form.elements.namedItem('source_branch_id').addEventListener('change', async () => {
    refreshDestinations();
    try { await loadStock(); lineValues = [{ stock_item_id: '', quantity: 1 }]; renderLines(); }
    catch (error) { toast(error.message, true); }
  });
  refreshDestinations();
  try { await loadStock(); renderLines(); if (form.isConnected) barcodeInput.focus(); }
  catch (error) { host.innerHTML = ''; toast(error.message, true); }
}

function receiveStockTransferModal(transfer, items) {
  if (!transfer) return;
  const detail = items.map((item) => `<div class="notice">${esc(item.products?.name || 'Barang')} · ${Number(item.quantity)} unit<br/>Barcode: ${esc(item.source_barcode)}${item.split_lot ? ' · lot sebagian, barcode lot tujuan dibuat saat diterima' : ''}</div>`).join('');
  openModal(`Terima mutasi ${esc(transfer.transfer_number)}`, `Langkah terakhir · ${branchName(transfer.source_branch_id)} → ${branchName(transfer.destination_branch_id)}. Cocokkan barang fisik dan barcode. Setelah diterima, stok serta pamflet produk tersedia di cabang tujuan.`, `${detail}<div class="field"><label><input type="checkbox" name="confirm_received" required /> Barang fisik, jumlah, dan barcode sudah saya cocokkan.</label></div>`, async () => {
    const result = checkError(await supabase.rpc('receive_stock_transfer', { _transfer_id: transfer.id }));
    const newLotBarcodes = (result.items || []).filter((item) => item.source_barcode !== item.target_barcode).map((item) => item.target_barcode);
    toast(newLotBarcodes.length ? `Mutasi diterima. Barcode lot baru: ${newLotBarcodes.join(', ')}. Stok dan pamflet tersedia di cabang ini.` : 'Mutasi diterima. Stok dan pamflet sekarang tersedia di cabang ini.');
    await showPage('transfers');
  }, 'Konfirmasi serah terima');
}

function openingStockModal(products, batch = null) {
  if (!canManageOpeningStock()) return toast('Akses pencatatan stok awal ditolak.', true);
  const productOptions = products.map((product) => `<option value="${product.id}" data-category="${esc(product.category)}" data-cost="${Number(product.cost_price || 0)}">${esc(product.name)} · ${esc(product.sku)} · ${esc(product.category)}</option>`).join('');
  const host = openModal(batch ? 'Koreksi stok awal' : 'Catat stok awal', batch ? 'Barcode batch lama akan diganti. Cetak ulang label setelah menyimpan.' : 'Catat barang lama yang sudah siap jual. Jika produknya belum ada, buat dari form ini dan otomatis masuk ke katalog produk.', `<div class="form-grid">${batch ? `<div class="field"><label>Cabang</label><input value="${esc(branchName(batch.branch_id))}" readonly /></div>` : branchField('branch_id', centralBranch()?.id, true)}<div class="field"><label>Produk</label><select name="product_id" required>${productOptions}${batch ? '' : `<option value="__new__" ${products.length ? '' : 'selected'}>＋ Produk belum ada · buat produk baru</option>`}</select></div><div class="opening-new-product-fields form-grid full" hidden><div class="field"><label>Merek</label><input name="new_brand" placeholder="Dell, Lenovo, HP..." /></div><div class="field"><label>Tipe</label><input name="new_model" /></div><div class="field"><label>Kategori</label><select name="new_category"><option>Laptop</option><option>Sparepart</option><option>Aksesori</option><option>Lainnya</option></select></div><div class="field"><label>Garansi produk (bulan)</label><input name="new_warranty" type="number" min="0" value="1" /></div><div class="field"><label>Harga end user</label><input name="new_retail" type="number" min="0" value="0" /></div><div class="field"><label>Harga reseller</label><input name="new_reseller" type="number" min="0" value="0" /><label class="product-public-toggle"><input type="checkbox" name="new_is_public" /> Tampilkan di katalog publik jika stok tersedia</label>${productPromoField()}${productCopyFields()}</div><div class="opening-product-photo form-grid full" hidden>${productPhotoPicker('')}${galleryFields()}</div><div class="field"><label>Jumlah stok awal</label><input name="quantity" type="number" min="1" max="500" value="${Number(batch?.unit_count ?? 1)}" required /><small class="field-hint">Laptop mendapat barcode unik per unit. Sparepart dicatat sebagai satu lot.</small></div><div class="field"><label>Modal per unit</label><input name="unit_cost" type="number" min="0" step="0.01" value="${Number(batch?.unit_cost ?? products[0]?.cost_price ?? 0)}" required /><small class="field-hint">Isi 0 jika nilai modal lama tidak diketahui.</small></div><div class="field full opening-serial-field"><label>Nomor seri laptop (opsional, satu per baris)</label><textarea name="serial_numbers" rows="4" placeholder="SN pertama&#10;SN kedua&#10;SN ketiga">${esc(batch?.items.map((item) => item.serial_number).filter(Boolean).join('\n') || '')}</textarea><small class="field-hint">Jika diisi, jumlah nomor seri harus sama dengan jumlah unit.</small></div><div class="field full"><label>Catatan pembukaan stok (opsional)</label><textarea name="notes" rows="2" maxlength="1000" placeholder="Contoh: stok display awal CABANG A">${esc(batch?.notes || '')}</textarea></div></div><div class="notice" style="margin-top:12px">Stok awal langsung berstatus siap dijual. Pakai fitur ini hanya untuk unit yang sudah lolos pemeriksaan. Laptop baru datang dan belum QC harus dicatat lewat Penerimaan & barcode.</div>`, async (form) => {
    const isNewProduct = form.get('product_id') === '__new__';
    let product = products.find((item) => item.id === String(form.get('product_id')));
    const category = String(isNewProduct ? form.get('new_category') : product?.category || '').toLowerCase();
    const quantity = Number(form.get('quantity'));
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) throw new Error('Jumlah stok awal harus 1 sampai 500.');
    const serials = String(form.get('serial_numbers') || '').split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    if (category === 'laptop' && serials.length && serials.length !== quantity) throw new Error(`Masukkan ${quantity} nomor seri atau kosongkan semuanya.`);
    if (category !== 'laptop' && serials.length) throw new Error('Nomor seri per unit hanya tersedia untuk laptop.');
    if (new Set(serials.map((value) => value.toLowerCase())).size !== serials.length) throw new Error('Ada nomor seri yang tercatat lebih dari sekali.');
    if (isNewProduct) {
      const { name, sku, brand, model } = productIdentity(form, null, 'new_');
      const photo = selectedProductPhoto(form);
      if (!photo) throw new Error('Foto wajib dipilih untuk produk baru.');
      const retailPrice = Number(form.get('new_retail') || 0);
      const promo = productPromoValues(form, null, retailPrice);
      const imagePath = await uploadProductPhoto(photo, crypto.randomUUID());
      const values = { id: crypto.randomUUID(), organization_id: state.organization.id, name, sku, brand, model, category: String(form.get('new_category')), cost_price: Number(form.get('unit_cost') || 0), retail_price: retailPrice, ...promo, reseller_price: Number(form.get('new_reseller') || 0), warranty_months: Number(form.get('new_warranty') || 0), image_path: imagePath, is_public: productPublicValue(form, form.get('new_category'), 'new_is_public'), ...productCopyValues(form), gallery_paths: await readGallery(form) };
      if ([values.cost_price, values.retail_price, values.reseller_price, values.warranty_months].some((value) => !Number.isFinite(value) || value < 0)) throw new Error('Harga dan masa garansi harus berupa angka nol atau lebih.');
      const { data, error } = await supabase.from('products').insert(values).select('*').single();
      if (error) throw error;
      product = data;
      products.push(product);
      const option = document.createElement('option');
      option.value = product.id;
      option.dataset.category = product.category;
      option.dataset.cost = String(product.cost_price || 0);
      option.textContent = `${product.name} · ${product.sku} · ${product.category}`;
      const productSelect = host.querySelector('#active-modal [name="product_id"]');
      if (productSelect) {
        productSelect.add(option);
        productSelect.value = product.id;
        productSelect.dispatchEvent(new Event('change'));
      }
    }
    if (!product) throw new Error('Pilih produk yang valid.');
    const printWindow = window.open('', '_blank', 'width=980,height=820');
    const stockTarget = batch ? { _batch_id: batch.id } : { _branch_id: String(form.get('branch_id')), _product_id: product.id };
    const { data, error } = await supabase.rpc(batch ? 'correct_unused_opening_stock' : 'record_opening_stock', {
      ...stockTarget,
      _quantity: quantity,
      _unit_cost: Number(form.get('unit_cost')),
      _unit_details: serials.length ? serials.map((serial_number) => ({ serial_number })) : [],
      _notes: String(form.get('notes') || '').trim(),
    });
    if (error) { printWindow?.close(); throw new Error(isNewProduct ? `Produk berhasil ditambahkan ke katalog, tetapi pencatatan stok awal gagal: ${error.message}` : error.message); }
    const labels = (data?.items || []).map((item) => ({ ...item, supplier: 'Stok awal', products: product }));
    const previewReady = printWindow ? await printBarcodeLabels(labels, printWindow) : false;
    if (batch) toast('Koreksi stok awal tersimpan. Gunakan barcode baru untuk batch ini.');
    else toast(product.category.toLowerCase() === 'laptop'
      ? `${labels.length} unit stok awal tercatat siap jual${previewReady ? ' · pratinjau barcode dibuka' : ' · barcode bisa dicetak dari tabel stok'}.`
      : `${quantity} unit stok awal tercatat siap dijual${previewReady ? ' · pratinjau barcode lot dibuka' : ' · barcode bisa dicetak dari tabel stok'}.`);
    if (isNewProduct) toast('Produk baru otomatis tersimpan di katalog Produk & stok.');
    await showPage('inventory');
  }, 'Simpan stok awal & cetak barcode');
  const form = host.querySelector('#active-modal');
  const syncNewProduct = () => {
    const isNew = form.product_id.value === '__new__';
    form.querySelector('.opening-new-product-fields').hidden = !isNew;
    form.querySelector('.opening-product-photo').hidden = !isNew;
    if (!isNew && !batch) form.unit_cost.value = form.product_id.selectedOptions[0]?.dataset.cost || 0;
  };
  const syncProduct = () => {
    const isNew = form.product_id.value === '__new__';
    const selected = form.querySelector('[name="product_id"] option:checked');
    const category = isNew ? form.new_category.value : selected?.dataset.category;
    form.querySelector('.opening-serial-field').hidden = category?.toLowerCase() !== 'laptop';
    syncProductPublicToggle(form, category, 'new_is_public');
    syncNewProduct();
  };
  form.product_id.addEventListener('change', syncProduct);
  form.new_category.addEventListener('change', syncProduct);
  bindProductPhotoPicker(form);
  syncProduct();
}

function showProductOpeningHistory(product) {
  const panel = document.querySelector('#opening-stock-history');
  if (!panel) return toast('Riwayat stok awal tidak tersedia di cabang ini.', true);
  panel.dispatchEvent(new CustomEvent('filter-opening-product', { detail: product }));
  panel.scrollIntoView({ block: 'start' });
}

function archiveProductModal(product) {
  openModal('Arsipkan produk?', 'Produk akan hilang dari daftar aktif semua cabang. Riwayatnya tetap tersimpan.',
    `<div class="notice"><strong>${esc(product.name)}</strong><br />${esc(product.sku || '-')}</div>`, async () => {
      if (!canManage()) throw new Error('Akses arsip ditolak.');
      checkError(await supabase.rpc('archive_inactive_product', { _product_id: product.id }));
      toast('Produk diarsipkan.');
      if (state.page === 'inventory') await showPage('inventory');
    }, 'Arsipkan produk');
}

async function loadProductUnitHistory(container, product) {
  container.textContent = 'Memuat barcode dan status unit…';
  const query = supabase.from('stock_items')
    .select('id,barcode,branch_id,status,quantity,qc_at,opening_batch_id,intake_batch_id,intake_batches(amount_paid)')
    .eq('product_id', product.id).order('quantity', { ascending: false }).order('created_at', { ascending: false });
  if (!canSelectBranches()) query.eq('branch_id', state.branchId);
  try {
    const units = await fetchAllRows(query);
    if (!container.isConnected) return;
    container.innerHTML = units.length ? `<div class="product-unit-history"><ul>${units.map(unit => {
      const origin = unit.intake_batch_id ? 'Penerimaan' : unit.opening_batch_id ? 'Stok awal' : 'Inventaris';
      const pending = unit.status === 'pending_qc';
      const paid = Number(unit.intake_batches?.amount_paid) > 0;
      return `<li><div><strong>${esc(unit.barcode)}</strong> · ${esc(stockStatusText[unit.status] || unit.status)}
        <div class="field-hint">${esc(branchName(unit.branch_id))} · ${origin} · ${Number(unit.quantity)} unit
        ${paid ? ` · Penerimaan sudah dibayar ${money(unit.intake_batches.amount_paid)}` : ''}${pending && unit.qc_at ? ' · Ada riwayat QC' : ''}</div></div>
        <div class="actions-cell">
          ${pending && canStockQc() && unit.branch_id === state.branchId ? `<button type="button" class="small-btn" data-product-qc="${esc(unit.barcode)}">Buka antrean QC</button>` : ''}
          ${canManage() && product.category === 'Laptop' && Number(unit.quantity) === 1 && ['available','pending_qc','not_sellable','scrap'].includes(unit.status)
            ? `<button type="button" class="small-btn danger" data-product-withdraw="${esc(unit.id)}">Keluarkan dari stok</button>` : ''}
        </div>
      </li>`;
    }).join('')}</ul></div>` : '<p class="field-hint">Tidak ada barcode unit yang tercatat untuk produk ini.</p>';
    container.querySelectorAll('[data-product-qc]').forEach(button => button.addEventListener('click', async () => {
      const barcode = button.dataset.productQc;
      button.closest('.modal')?.querySelector('[data-close-modal], [data-detail-close]')?.click();
      await showPage('quality');
      const search = document.querySelector('#qc-search');
      if (!search || state.page !== 'quality') return;
      search.value = barcode;
      search.dispatchEvent(new Event('input'));
      search.scrollIntoView({ block: 'center' });
    }));
    container.querySelectorAll('[data-product-withdraw]').forEach(button => button.addEventListener('click', () => {
      const unit = units.find(item => item.id === button.dataset.productWithdraw);
      if (!unit || !canManage()) return;
      openModal('Keluarkan unit dari stok?', 'QC untuk unit ini dihentikan. Pembelian, pembayaran supplier, dan riwayat unit tetap tercatat.',
        `<div class="notice"><strong>${esc(product.name)}</strong><br>${esc(unit.barcode)} · ${esc(branchName(unit.branch_id))}</div>
         <div class="field"><label for="product-withdraw-reason">Alasan pengeluaran</label>
         <textarea id="product-withdraw-reason" name="reason" minlength="3" maxlength="300" rows="3" required></textarea></div>
         <label><input type="checkbox" required /> Saya sudah memastikan unit ini memang harus dikeluarkan dari stok.</label>`,
        async form => {
          checkError(await supabase.rpc('withdraw_stock_unit', { _unit_id: unit.id, _branch_id: unit.branch_id, _reason: form.get('reason') }));
          toast(`Unit ${unit.barcode} sudah dikeluarkan dari stok.`);
          if (state.page === 'inventory') {
            await showPage('inventory');
            archiveProductModal(product);
          }
        }, 'Keluarkan unit');
    }));
  } catch (error) {
    if (container.isConnected) container.textContent = error.message || 'Barcode unit gagal dimuat.';
  }
}

function productDetailModal(product, available = 0, stock = []) {
  if (!product) return;
  const host=document.querySelector('#modal-root');
  host.innerHTML=`<div class="modal-backdrop"><section class="modal product-detail-modal"><div class="modal-head"><div><h2>${esc(product.name)}</h2><p>Detail produk dan harga saat ini</p></div><button class="modal-close" type="button" data-detail-close aria-label="Tutup">×</button></div><div class="product-detail-content"><div class="product-detail-photo">${product.image_path?`<img src="${esc(productImageUrl(product.image_path))}" alt="${esc(product.name)}" />`:'Foto belum tersedia'}</div><dl><dt>SKU</dt><dd>${esc(product.sku)}</dd><dt>Merek / model</dt><dd>${esc([product.brand,product.model].filter(Boolean).join(' · ')||'—')}</dd><dt>Kategori</dt><dd>${esc(product.category)}</dd><dt>Stok tersedia di cabang</dt><dd>${Number(available).toLocaleString('id-ID')} unit</dd><dt>Harga modal / unit</dt><dd>${money(product.cost_price)}</dd><dt>Harga end user</dt><dd>${money(product.retail_price)}</dd><dt>Harga reseller</dt><dd>${money(product.reseller_price)}</dd><dt>Garansi produk</dt><dd>${Number(product.warranty_months||0)} bulan</dd></dl></div><div class="modal-actions">${canManage()?'<button class="btn primary" type="button" data-detail-edit>Edit detail</button>':''}</div></section></div>`;
  host.querySelectorAll('[data-detail-close]').forEach(button=>button.addEventListener('click',()=>{host.innerHTML=''}));
  host.querySelector('[data-detail-edit]')?.addEventListener('click',()=>{host.innerHTML='';productModal(product, available)});
  const branchId = state.branchId;
  const units = product.category === 'Laptop'
    ? stock.filter((unit) => unit.branch_id === branchId && unit.status === 'available' && unit.quantity > 0 && unit.barcode)
    : [];
  const photos = (product.gallery_paths || []).filter(Boolean);
  const specs = pamphletSpecs.filter(([key]) => product.specifications?.[key]);
  const actions = host.querySelector('.modal-actions');
  actions.insertAdjacentHTML('beforebegin', `
    <section class="product-extra-details"><h3>Barcode dan status unit</h3>
      <div data-product-unit-history aria-live="polite"></div>
      ${canEditProducts() ? '<button class="small-btn" type="button" data-detail-opening-history>Lihat riwayat stok awal produk</button>' : ''}
    </section>
    ${photos.length ? `<div class="product-gallery">${photos.map((photo, i) => `<a href="${esc(productImageUrl(photo))}" target="_blank" rel="noopener noreferrer"><img class="product-gallery-thumb" src="${esc(productImageUrl(photo))}" alt="Foto produk ${i + 2}" /></a>`).join('')}</div>` : ''}
    <section class="product-extra-details"><h3>Deskripsi produk</h3><p>${esc(product.description || 'Deskripsi belum diisi.')}</p>
      ${specs.length ? `<dl>${specs.map(([key, label]) => `<div><dt>${esc(label)}</dt><dd>${esc(product.specifications[key])}</dd></div>`).join('')}</dl>` : ''}
    </section>
    ${product.category === 'Laptop' ? `<section class="product-extra-details"><h3>Pamflet Katalog Modern</h3>
      ${units.length ? `<div class="field"><label for="pamphlet-unit">Kode unit siap jual · ${esc(branchName(branchId))}</label>
        <select id="pamphlet-unit">${units.map(unit => `<option value="${esc(unit.id)}">${esc(unit.barcode)}${unit.serial_number ? ` · SN ${esc(unit.serial_number)}` : ''}</option>`).join('')}</select></div>
        <div class="pamphlet-actions"><button type="button" class="btn" id="copy-pamphlet-unit">Salin kode unit</button><button type="button" class="btn" data-pamphlet="preview">Pratinjau</button>
        <button type="button" class="btn" data-pamphlet="print">Cetak pamflet</button>
        <button type="button" class="btn primary" data-pamphlet="download">Unduh PDF</button></div>
        <input id="pamphlet-unit-copy" aria-label="Kode unit untuk disalin" readonly hidden />
        <img class="pamphlet-preview" alt="Pratinjau pamflet produk" hidden />` : '<p>Belum ada unit siap jual di cabang ini.</p>'}
    </section>` : ''}`);
  loadProductUnitHistory(host.querySelector('[data-product-unit-history]'), product);
  host.querySelector('[data-detail-opening-history]')?.addEventListener('click', () => {
    host.innerHTML = '';
    showProductOpeningHistory(product);
  });
  const picker = host.querySelector('#pamphlet-unit');
  const preview = host.querySelector('.pamphlet-preview');
  const manualCopy = host.querySelector('#pamphlet-unit-copy');
  picker?.addEventListener('change', () => {
    preview.hidden = true;
    manualCopy.hidden = true;
  });
  host.querySelector('#copy-pamphlet-unit')?.addEventListener('click', async () => {
    const barcode = units.find((unit) => unit.id === picker.value)?.barcode;
    if (!barcode) return;
    try {
      await navigator.clipboard.writeText(barcode);
      toast('Kode unit disalin.');
    } catch {
      if (!manualCopy.isConnected) return;
      manualCopy.value = barcode;
      manualCopy.hidden = false;
      manualCopy.focus();
      manualCopy.select();
      toast('Salin kode unit dari kolom yang sudah dipilih.');
    }
  });
  const pamphletButtons = [...host.querySelectorAll('[data-pamphlet]')];
  pamphletButtons.forEach((button) => button.addEventListener('click', async () => {
    const action = button.dataset.pamphlet;
    const unitId = picker.value;
    const printable = action === 'print' ? window.open('', '_blank', 'width=850,height=650') : null;
    if (action === 'print' && !printable) return toast('Izinkan pop-up untuk membuka pamflet.', true);
    pamphletButtons.forEach(control => { control.disabled = true; });
    picker.disabled = true;
    try {
      const unit = checkError(await supabase.from('stock_items')
        .select('barcode,products!inner(name,retail_price,specifications,warranty_months)')
        .eq('id', unitId).eq('product_id', product.id).eq('branch_id', branchId)
        .eq('status', 'available').gt('quantity', 0).maybeSingle());
      if (!unit?.barcode) throw new Error('Unit sudah tidak siap jual. Muat ulang daftar produk.');
      const current = unit.products;
      const image = await renderProductPamphlet({
        store: state.organization.name, name: current.name, price: money(current.retail_price),
        specifications: current.specifications, warranty: current.warranty_months, barcode: unit.barcode,
      });
      if (state.branchId !== branchId || !picker.isConnected) throw new Error('Detail produk sudah berubah. Buka kembali dari cabang yang dipilih.');
      if (action === 'download') {
        await downloadProductPamphlet(image, `Pamflet-${unit.barcode.replace(/[^\w-]/g, '-')}.pdf`);
      } else if (printable) {
        printable.document.write(`<!doctype html><html lang="id"><meta charset="utf-8"><title>Pamflet produk</title>
          <style>@page{size:A5 landscape;margin:0}body{margin:12px;font:14px Arial}img{display:block;width:min(100%,210mm);margin:10px auto}@media print{body{margin:0}button{display:none}img{width:210mm;margin:0}}</style>
          <button type="button" onclick="window.print()">Cetak pamflet</button><img src="${image}" alt="Pamflet produk"></html>`);
        printable.document.close();
      } else {
        preview.src = image;
        preview.hidden = false;
        preview.scrollIntoView({ block: 'nearest' });
      }
    } catch (error) {
      printable?.close();
      toast(error.message || 'Pamflet gagal dibuat.', true);
    } finally {
      picker.disabled = false;
      pamphletButtons.forEach(control => { control.disabled = false; });
    }
  }));
}

function productIdentity(form, product = null, prefix = '') {
  const brand = String(form.get(`${prefix}brand`) || '').trim();
  const model = String(form.get(`${prefix}model`) || '').trim();
  const renamed = !product || brand !== (product.brand || '').trim() || model !== (product.model || '').trim();
  const name = renamed ? [brand, model].filter(Boolean).join(' ') : product.name;
  if (!name) throw new Error('Isi Merek atau Tipe untuk membuat nama produk.');
  return { name, brand, model, sku: product?.sku || `DL-${crypto.randomUUID().slice(0, 8).toUpperCase()}` };
}

function productPublicValue(form, category, checkboxName = 'is_public', currentValue = false) {
  if (isCentralAdmin() && String(category || '').trim().toLowerCase() === 'sparepart') return Boolean(currentValue);
  return form.has(checkboxName);
}

function syncProductPublicToggle(form, category, checkboxName = 'is_public', currentValue = false) {
  const checkbox = form.querySelector('[name="' + checkboxName + '"]');
  if (!checkbox) return;
  const internalSparepart = isCentralAdmin() && String(category || '').trim().toLowerCase() === 'sparepart';
  checkbox.disabled = internalSparepart;
  if (internalSparepart) checkbox.checked = Boolean(currentValue);
}

function productModal(product = null, available = 0) {
  const v=(key,fallback='')=>esc(product?.[key]??fallback);
  const host = openModal(product?'Edit produk':'Tambah produk', product?'Perbarui harga, spesifikasi, kategori, garansi, dan foto produk.':'Setiap produk dilengkapi foto dari file, galeri, atau kamera.', `${product ? `<div class="notice product-form-stock"><strong>${readyStockLabel()} di ${esc(branchName(state.branchId))}: ${Number(available).toLocaleString('id-ID')} unit</strong></div>` : ''}<div class="form-grid"><div class="field"><label>Merek</label><input name="brand" value="${v('brand')}" /></div><div class="field"><label>Tipe</label><input name="model" value="${v('model')}" /></div><div class="field"><label>Kategori</label><select name="category" ${isCentralAdmin() && product ? 'disabled' : ''}>${['Laptop','Sparepart','Aksesori','Lainnya'].map(x=>`<option ${product?.category===x?'selected':''}>${x}</option>`).join('')}</select></div><div class="field"><label>Garansi (bulan)</label><input name="warranty_months" type="number" min="0" value="${v('warranty_months',1)}" required /></div><div class="field"><label>Modal beli per unit</label><input name="cost_price" type="number" min="0" value="${v('cost_price',0)}" required /></div><div class="field"><label>Harga end user</label><input name="retail_price" type="number" min="0" value="${v('retail_price',0)}" required /></div><div class="field"><label>Harga reseller</label><input name="reseller_price" type="number" min="0" value="${v('reseller_price',0)}" required /></div><label class="product-public-toggle"><input type="checkbox" name="is_public" ${product?.is_public ? 'checked' : ''} /> Tampilkan di katalog publik jika stok tersedia</label>${productPromoField(product)}${productCopyFields(product)}</div><details class="product-form-photos" ${product ? '' : 'open'}><summary>Foto produk (maksimal 10)</summary><div class="form-grid">${productPhotoPicker(product?.image_path||'')}${galleryFields(product)}</div></details>`, async (form) => {
    if (!canEditProducts()) throw new Error('Akses perubahan produk ditolak.');
    const { name, sku, brand, model } = productIdentity(form, product);
    const promo = productPromoValues(form, product, Number(form.get('retail_price')));
    const file=selectedProductPhoto(form);if(!product&&!file)throw new Error('Foto produk wajib dipilih.');
    const imagePath=file?await uploadProductPhoto(file,crypto.randomUUID()):product?.image_path||'';
    const values={name,sku,brand,model,category:form.get('category') || product?.category,cost_price:Number(form.get('cost_price')),retail_price:Number(form.get('retail_price')),reseller_price:Number(form.get('reseller_price')),warranty_months:Number(form.get('warranty_months')),image_path:imagePath,is_public:productPublicValue(form, form.get('category') || product?.category, 'is_public', product?.is_public),...productCopyValues(form), ...promo};
    if(Object.values(values).some(value=>typeof value==='number'&&(!Number.isFinite(value)||value<0)))throw new Error('Harga dan masa garansi harus berupa angka nol atau lebih.');
    if (product) {
      const previousGallery = product.gallery_paths || [];
      const gallery = await readGallery(form, previousGallery);
      const { error: photoError } = await supabase.rpc('set_product_gallery', {
        _product_id: product.id, _cover: imagePath, _gallery: gallery,
        _previous_cover: product.image_path, _previous_gallery: previousGallery,
      });
      if (photoError) throw photoError;
      const { image_path: _updatedImagePath, ...productValues } = values;
      const changes = isCentralAdmin()
        ? { name, brand, model, warranty_months: values.warranty_months,
          ...(product.is_public !== values.is_public ? { is_public: values.is_public } : {}),
          ...Object.fromEntries(['cost_price', 'retail_price', 'reseller_price']
            .filter((key) => Number(product[key]) !== values[key]).map((key) => [key, values[key]])),
          ...productCopyValues(form), ...promo }
        : productValues;
      checkError(await supabase.from('products').update(changes).eq('id', product.id).select('id').single());
      toast('Detail produk diperbarui.');
    } else {
      checkError(await supabase.from('products').insert({
        id: crypto.randomUUID(), organization_id: state.organization.id,
        ...values, gallery_paths: await readGallery(form),
      }).select('id').single());
      state.inventoryFilters = { 'inventory-stock': 'all', 'inventory-search': sku };
      toast('Produk tersimpan di katalog toko. Tambahkan stok agar unit bisa dijual.');
    }
    await showPage('inventory');
  },product?'Simpan perubahan':'Simpan produk');
  host.querySelector('#active-modal').classList.add('compact-product-modal');

  const productForm = host.querySelector('#active-modal');
  const categoryField = productForm.querySelector('[name="category"]');
  const syncPublicToggle = () => syncProductPublicToggle(productForm, categoryField?.value || product?.category, 'is_public', product?.is_public);
  categoryField?.addEventListener('change', syncPublicToggle);
  syncPublicToggle();
  bindProductPhotoPicker(productForm);
}

async function printBarcode(value, printable) {
  try {
    const { data, error } = await supabase.from('stock_items').select('barcode,supplier,suppliers(initials),quantity,products(name,sku,category)').eq('barcode', value).single();
    if (error) throw error;
    await printBarcodeLabels([data], printable);
  } catch (error) { printable?.close(); toast(error.message || 'Data barcode gagal dimuat.', true); }
}

const printFormats = {
  report: { A4: 'A4', A5: 'A5', Letter: 'Letter' },
  receipt: { '58': '58 mm', '80': '80 mm', A5: 'A5', A4: 'A4' },
};

function printPreferences() {
  const key = `digi-print:${state.organization.id}:${state.branchId}`;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  return {
    key,
    report: Object.hasOwn(printFormats.report, saved.report) ? saved.report : 'A4',
    receipt: Object.hasOwn(printFormats.receipt, saved.receipt) ? saved.receipt : '80',
  };
}

function printerPlatform() {
  if (isAppleMobile()) return 'ios';
  if (/Android/i.test(navigator.userAgent)) return 'android';
  return 'desktop';
}

const printerSetup = {
  android: '<strong>Wi-Fi.</strong> Sambungkan HP dan printer ke Wi-Fi yang sama. Di Pengaturan HP, cari “Pencetakan”, lalu aktifkan Layanan cetak default atau pasang layanan cetak merek printer. <strong>Bluetooth.</strong> Pasangkan printer di Pengaturan Bluetooth. Jika printer thermal tetap tidak muncul saat uji cetak, periksa apakah produsennya menyediakan aplikasi atau layanan cetak untuk model itu.',
  ios: '<strong>Wi-Fi.</strong> Sambungkan iPhone dan printer yang mendukung AirPrint ke Wi-Fi yang sama. Pilih printer saat uji cetak. <strong>Bluetooth.</strong> Untuk printer thermal Bluetooth, periksa dukungan aplikasi resmi untuk model printer tersebut.',
  desktop: 'Tambahkan printer melalui pengaturan sistem komputer. Di Windows, buka Pengaturan, lalu Bluetooth & perangkat, Printer & pemindai, dan Tambahkan perangkat.',
};

function mobilePrintHint(platform = printerPlatform()) {
  if (platform === 'android') return 'Jika menu cetak tidak terbuka, gunakan menu browser ⋮ lalu pilih Cetak.';
  if (platform === 'ios') return 'Jika menu cetak tidak terbuka, pilih Bagikan di browser lalu Cetak.';
  return '';
}

function printDocument(title, body, kind, documentStyles = '', size = printPreferences()[kind]) {
  const thermal = size === '58' || size === '80';
  const paper = thermal ? 'auto' : kind === 'report' ? `${size} landscape` : size;
  const paperWidth = thermal ? `${Number(size) - 8}mm`
    : size === 'A4' ? (kind === 'report' ? '277mm' : '190mm')
      : size === 'A5' ? (kind === 'report' ? '190mm' : '128mm')
        : kind === 'report' ? '259mm' : '196mm';
  const root = document.createElement('div');
  root.id = 'print-preview-root';
  root.className = 'print-preview-root';
  root.innerHTML = `<div class="print-preview-backdrop"><section class="print-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="print-preview-title">
    <header class="print-preview-toolbar"><div><h2 id="print-preview-title">Pratinjau cetak</h2><p>${esc(title)} · kertas ${esc(printFormats[kind]?.[size] || size)}</p></div>
      <div class="print-preview-actions"><button type="button" class="btn primary" data-print-preview-now>Cetak sekarang</button><button type="button" class="btn" data-print-preview-close>Tutup</button></div>
    </header><div class="print-preview-canvas"><div class="print-preview-paper">${body}</div></div>
    ${mobilePrintHint() ? `<p class="print-preview-hint">${mobilePrintHint()}</p>` : ''}
  </section></div>`;
  document.querySelector('#print-preview-root')?.remove();
  document.head.querySelector('#print-preview-style')?.remove();
  const styles = document.createElement('style');
  styles.id = 'print-preview-style';
  styles.textContent = `@page{size:${paper};margin:${thermal ? 4 : 10}mm}
    .print-preview-paper{width:${paperWidth};max-width:100%;margin:0 auto;padding:12px;color:#111;background:#fff;font:12px/1.4 Arial,sans-serif}
    .print-preview-paper table{width:100%;border-collapse:collapse}.print-preview-paper th,.print-preview-paper td{text-align:left;padding:4px;border-bottom:1px solid #ddd;overflow-wrap:anywhere}
    .print-preview-paper thead{display:table-header-group}.print-preview-paper tr{break-inside:avoid}
    ${documentStyles}
    @media print{html,body{width:100%!important;min-width:0!important;min-height:0!important;margin:0!important;padding:0!important;background:#fff!important}
      body.print-preview-open{overflow:visible!important}body.print-preview-open #app{display:none!important}
      body.print-preview-open #print-preview-root{position:static!important;display:block!important;overflow:visible!important;background:#fff!important}
      body.print-preview-open .print-preview-backdrop{position:static!important;inset:auto!important;display:block!important;padding:0!important;background:#fff!important}
      body.print-preview-open .print-preview-dialog{width:auto!important;max-width:none!important;height:auto!important;max-height:none!important;margin:0!important;padding:0!important;overflow:visible!important;border:0!important;box-shadow:none!important;background:#fff!important}
      body.print-preview-open .print-preview-toolbar,body.print-preview-open .print-preview-hint{display:none!important}
      body.print-preview-open .print-preview-canvas{max-height:none!important;padding:0!important;overflow:visible!important;background:#fff!important}
      body.print-preview-open .print-preview-paper{width:${paperWidth}!important;max-width:none!important;margin:0 auto!important;padding:0!important;box-shadow:none!important;background:#fff!important}
      body.print-preview-open .print-preview-paper button{display:none!important}}
  `;
  document.head.append(styles);
  document.body.append(root);
  document.body.classList.add('print-preview-open');
  const close = () => {
    root.remove();
    styles.remove();
    document.body.classList.remove('print-preview-open');
    document.removeEventListener('keydown', onKeyDown);
  };
  const onKeyDown = event => { if (event.key === 'Escape') close(); };
  root.querySelector('[data-print-preview-now]').addEventListener('click', () => window.print());
  root.querySelector('[data-print-preview-close]').addEventListener('click', close);
  root.querySelector('.print-preview-backdrop').addEventListener('click', event => {
    if (event.target === event.currentTarget) close();
  });
  document.addEventListener('keydown', onKeyDown);
  root.querySelector('[data-print-preview-close]').focus();
}

function printerSettings() {
  const prefs = printPreferences();
  const options = (kind) => Object.entries(printFormats[kind]).map(([value, label]) =>
    `<option value="${value}" ${prefs[kind] === value ? 'selected' : ''}>${label}</option>`).join('');
  const host = openModal('Pengaturan printer', `${esc(branchName(state.branchId))} · tersimpan di browser ini`, `
    <div class="form-grid">
      <div class="field"><label for="report-paper">Kertas laporan</label><select id="report-paper" name="report">${options('report')}</select></div>
      <div class="field"><label for="receipt-paper">Kertas struk / nota</label><select id="receipt-paper" name="receipt">${options('receipt')}</select></div>
    </div>
    <p class="field-hint">Printer yang tersedia muncul di dialog cetak perangkat. Untuk struk thermal, sesuaikan ukuran kertas dengan rol printer.</p>
    <button type="button" class="btn" id="add-printer-help" aria-controls="printer-help" aria-expanded="false">Cara hubungkan printer</button>
    <button type="button" class="btn" id="choose-printer">Uji cetak struk</button>
    <p class="notice" id="printer-help" hidden>${printerSetup[printerPlatform()]}</p>`, (form) => {
    localStorage.setItem(prefs.key, JSON.stringify({ report: form.get('report'), receipt: form.get('receipt') }));
    toast('Ukuran kertas tersimpan untuk cabang ini.');
  }, 'Simpan ukuran kertas');
  host.querySelector('#add-printer-help').addEventListener('click', (event) => {
    const help = host.querySelector('#printer-help');
    help.hidden = !help.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!help.hidden));
  });
  host.querySelector('#choose-printer').addEventListener('click', () => {
    const size = host.querySelector('#receipt-paper').value;
    printDocument('Uji cetak', `<h1>${esc(state.organization.name)}</h1><p>Uji cetak • ${esc(branchName(state.branchId))}</p>
      <p>Ukuran struk ${esc(printFormats.receipt[size])}</p>`, 'receipt', '', size);
  });
}

const receiptSaleFields = '*,branches(name),customers(phone),sale_items(*,products(specifications),stock_items(barcode))';
const saleReceiptThanks = 'Terima kasih telah berbelanja di Digital Laptop Jombang. Semoga perangkat Anda bermanfaat. Jika membutuhkan bantuan, silakan hubungi kami.';

async function prepareSaleUnitBarcodes(details) {
  if (!details.lines.some(line => line.barcode)) return;
  const { default: JsBarcode } = await import('jsbarcode');
  for (const line of details.lines) {
    if (!line.barcode) continue;
    const canvas = document.createElement('canvas');
    try {
      JsBarcode(canvas, line.barcode, { format: 'CODE128', width: 2, height: 48, margin: 12, displayValue: true, fontSize: 15, background: '#ffffff', lineColor: '#000000' });
      line.barcodeImage = canvas.toDataURL('image/png');
    } catch {
      // Keep the stored identity readable even for unsupported legacy codes.
      line.barcodeImage = null;
    }
  }
}

async function saleReceiptCashier(sale) {
  if (!sale.cashier_id) return 'Tidak tersedia';
  const {data, error} = await supabase.from('profiles').select('full_name')
    .eq('organization_id', sale.organization_id).eq('id', sale.cashier_id).maybeSingle();
  if (error) return 'Tidak tersedia';
  return data?.full_name?.trim() || 'Tidak tersedia';
}

function saleReceiptDetails(sale) {
  const phone = sale.customer_phone ?? sale.customers?.phone ?? '';
  const branch = sale.branches?.name || branchName(sale.branch_id);
  const paid = Number(sale.paid_amount || 0);
  const total = Number(sale.total || 0);
  const discount = Number(sale.discount_amount || 0);
  const method = { cash: 'Tunai', transfer: 'Transfer', qris: 'QRIS', debit: 'Kartu debit', other: 'Lainnya' };
  return {
    phone,
    branch,
    balance: Math.max(0, total - paid),
    customer: [
      ['Waktu transaksi', new Date(sale.created_at).toLocaleString('id-ID')],
      ['Kasir', sale.receipt_cashier_name || 'Tidak tersedia'],
      ['Pembeli', sale.customer_name || 'Pembeli umum'],
      ['Telepon pembeli', phone || '—'],
    ],
    lines: (sale.sale_items || []).map((line) => {
      const specs = line.specifications ?? line.products?.specifications;
      const details = pamphletSpecs.flatMap(([key, label]) => {
        const value = String(specs?.[key] ?? '').trim();
        return value ? [`${label} ${value}`] : [];
      });
      const barcode = line.unit_barcode ?? line.stock_items?.barcode;
      return {
        barcode: barcode || '',
        name: `${line.product_name || 'Barang'} × ${Number(line.quantity)}`,
        price: money(discount ? Number(line.unit_price) * Number(line.quantity) : line.line_total ?? Number(line.unit_price) * Number(line.quantity)),
        detail: [barcode ? `Barcode ${barcode}` : '', details.length
          ? `${line.specifications == null ? 'Spek katalog saat ini · ' : ''}${details.join(' · ')}` : ''].filter(Boolean),
      };
    }),
    totals: [
      ...(discount ? [['Subtotal', money(total + discount)], ['Potongan harga', '-' + money(discount)]] : []),
      ['Total', money(total)], ['Dibayar', money(paid)],
      ...(paid < total ? [['Sisa piutang', money(total - paid)]] : []),
      ['Metode', method[sale.payment_method] || sale.payment_method || '—'],
    ],
  };
}

function saleReceiptMarkup(sale, details) {
  return `<article class="sale-note">
    <header class="sale-note-header"><h2>${esc(state.organization.name)}</h2><p>${esc(state.organization.address || '')}</p>
      <p>${esc(state.organization.phone || '')}</p><p>${esc(details.branch)} · Nota ${esc(sale.receipt_number)}</p></header>
    <div class="sale-note-meta">${details.customer.map(([label, value]) => `<div><b>${label}</b> ${esc(value)}</div>`).join('')}</div>
    ${sale.purchase_note?.trim() ? `<div class="sale-note-purchase-note"><b>Catatan pembelian</b><div>${esc(sale.purchase_note.trim())}</div></div>` : ''}
    ${details.lines.map(line => `<div class="sale-note-line"><div class="sale-note-line-title"><b>${esc(line.name)}</b><span>${esc(line.price)}</span></div>
      ${line.detail.map(text => `<div class="sale-note-line-detail">${esc(text)}</div>`).join('')}
      ${line.barcodeImage ? `<div class="sale-unit-barcode"><img src="${line.barcodeImage}" alt="Barcode unit ${esc(line.barcode)}" /></div>` : ''}</div>`).join('') || '<p>Detail barang tidak tersedia.</p>'}
    <div class="sale-note-meta">${details.totals.map(([label, value]) => `<div><b>${label}</b> ${esc(value)}</div>`).join('')}</div>
    <p class="sale-note-thanks">${saleReceiptThanks}</p>
  </article>`;
}

async function prepareSaleReceiptWhatsApp(host, sale, details) {
  const status = host.querySelector('[data-sale-share-status]');
  const phone = details.phone.replace(/\D/g, '').replace(/^0/, '62');
  const validPhone = /^[1-9]\d{7,14}$/.test(phone);
  if (validPhone) {
    const chat = host.querySelector('[data-sale-chat]');
    chat.href = `https://wa.me/${phone}?text=${encodeURIComponent(`Halo, berikut nota pembelian ${sale.receipt_number}. ${saleReceiptThanks}`)}`;
    chat.hidden = false;
  }
  status.textContent = 'Menyiapkan PDF nota…';
  try {
    const { createServiceReceiptPdf } = await import('./service-receipt-pdf.js');
    const bytes = await createServiceReceiptPdf({
      title: 'Nota penjualan', referenceLabel: 'No. nota', ticketNumber: sale.receipt_number,
      organization: state.organization.name, branch: details.branch, logo: '/store-logo-transparent.png',
      barcodes: details.lines.filter(line => line.barcodeImage).map(line => ({ label: line.name, image: line.barcodeImage })),
      details: [...details.customer, ...(sale.purchase_note?.trim() ? [['Catatan pembelian', sale.purchase_note.trim()]] : []), ...details.lines.map(line => [line.name, [line.price, ...line.detail].join('\n')]),
        ...details.totals, ['Terima kasih', saleReceiptThanks]],
    });
    if (!status.isConnected) return;
    const file = new File([bytes], `Nota-${sale.receipt_number.replace(/[^\w-]/g, '-')}.pdf`, { type: 'application/pdf' });
    const download = host.querySelector('[data-sale-download]');
    const share = host.querySelector('[data-sale-share]');
    download.hidden = false;
    download.onclick = () => {
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
    const canShare = Boolean(navigator.share && navigator.canShare?.({ files: [file] }));
    share.hidden = !canShare;
    share.onclick = async () => {
      try { await navigator.share({ files: [file] }); }
      catch (error) { if (error.name !== 'AbortError') status.textContent = 'Berbagi gagal. Unduh PDF dan lampirkan di WhatsApp.'; }
    };
    status.textContent = validPhone ? 'Buka chat pelanggan dan lampirkan PDF, atau pilih WhatsApp dari menu berbagi.'
      : 'Nomor WhatsApp belum tersedia atau tidak valid. Pilih kontak sendiri saat membagikan PDF.';
  } catch {
    if (status.isConnected) status.textContent = 'PDF gagal dibuat. Coba lagi atau simpan PDF lewat dialog cetak.';
  }
}

async function openSaleReceipt(id, trigger, saved = false) {
  if (!id || trigger.disabled) return;
  trigger.disabled = true;
  try {
    const sale = checkError(await supabase.from('sales').select(receiptSaleFields)
      .eq('organization_id', state.organization.id).eq('id', id).single());
    sale.receipt_cashier_name = await saleReceiptCashier(sale);
    if (!trigger.isConnected) return;
    const details = saleReceiptDetails(sale);
    await prepareSaleUnitBarcodes(details);
    if (!trigger.isConnected) return;
    const note = saleReceiptMarkup(sale, details);
    const format = printPreferences().receipt;
    const returnLines = sale.sale_items.filter(line => line.stock_item_id && Number(line.quantity) === 1);
    const returnActions = isCentralAdmin() && returnLines.length ? `<section class="notice sale-return-actions"><b>Retur / tukar barang</b><div class="field-hint">Hanya Admin Pusat yang dapat memproses. Nota asli tetap tersimpan.</div>${returnLines.map(line => `<button class="small-btn" type="button" data-sale-return="${line.id}">Retur / tukar ${esc(line.product_name)}</button>`).join('')}</section>` : '';
    const host = openModal(saved ? 'Transaksi tersimpan' : 'Detail transaksi penjualan', esc(sale.receipt_number),
      `${saved ? '<p class="field-hint">Cocokkan barcode pada nota dengan unit fisik sebelum diserahkan kepada pembeli.</p>' : ''}
      <div class="sale-note-actions"><label for="sale-note-format">Ukuran kertas</label>
      <select id="sale-note-format">${Object.entries(printFormats.receipt).map(([value, label]) =>
        `<option value="${value}" ${value === format ? 'selected' : ''}>${label}</option>`).join('')}</select>
      <button class="btn primary" type="button" data-sale-print>${saved ? 'Simpan & cetak' : 'Pratinjau cetak'}</button>
      <button class="btn" type="button" data-sale-whatsapp>Kirim nota via WhatsApp</button></div>${returnActions}
      <div data-sale-share-panel hidden><p role="status" data-sale-share-status></p><div class="sale-note-actions">
      <a class="btn" target="_blank" rel="noopener noreferrer" data-sale-chat hidden>Buka chat pelanggan</a>
      <button class="btn" type="button" data-sale-download hidden>Unduh PDF</button>
      <button class="btn" type="button" data-sale-share hidden>Bagikan PDF</button></div></div>
      ${note}`, null);
    host.querySelector('[data-sale-print]').addEventListener('click', () => {
      const size = host.querySelector('#sale-note-format').value;
      printDocument(`Nota ${sale.receipt_number}`, note, 'receipt', saleNotePrintStyles(size), size);
    });
    host.querySelector('[data-sale-whatsapp]').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      host.querySelector('[data-sale-share-panel]').hidden = false;
      await prepareSaleReceiptWhatsApp(host, sale, details);
      button.disabled = false;
    });
    host.querySelectorAll('[data-sale-return]').forEach(button => button.addEventListener('click', () => {
      const line = sale.sale_items.find(item => item.id === button.dataset.saleReturn);
      if (line) openSaleReturnModal(sale,line,button);
    }));
  } catch (error) {
    toast(error.message || 'Nota belum bisa dimuat. Coba buka kembali dari riwayat transaksi.', true);
  } finally {
    trigger.disabled = false;
  }
}

async function openSaleReturnModal(sale,line,trigger) {
  if (!isCentralAdmin()) return toast('Retur atau tukar barang hanya dapat diproses Admin Pusat.',true);
  if (Number(sale.paid_amount||0)<Number(sale.total||0)) return toast('Nota masih memiliki sisa piutang. Selesaikan piutang sebelum retur.',true);
  trigger.disabled=true;
  try {
    const existing=checkError(await supabase.from('sale_returns').select('return_number,mode,disposition,reason,replacement_product_name,replacement_barcode,replacement_price,original_amount,created_at').eq('sale_item_id',line.id).maybeSingle());
    if(existing){
      toast(`Unit ini sudah diproses ${existing.mode==='refund'?'retur':'tukar'} dengan nomor ${existing.return_number}.`);
      return;
    }
    const available=await fetchAllRows(supabase.from('stock_items').select('id,barcode,serial_number,acquisition_cost,products(name,sku,category,retail_price,reseller_price)').eq('branch_id',sale.branch_id).eq('status','available').eq('quantity',1).order('created_at',{ascending:false}));
    const replacements=available.filter(item=>item.id!==line.stock_item_id && String(item.products?.category||'').toLowerCase()==='laptop' && Number(sale.customer_type==='reseller'?item.products?.reseller_price:item.products?.retail_price)>0);
    const originalAmount=Number(line.line_total||line.unit_price||0);
    const methodOptions=[['cash','Tunai'],['transfer','Transfer'],['qris','QRIS'],['debit','Kartu debit'],['other','Lainnya']].map(([value,label])=>`<option value="${value}" ${value===sale.payment_method?'selected':''}>${label}</option>`).join('');
    const host=openModal('Proses retur / tukar barang',`Nota ${esc(sale.receipt_number)} · ${esc(line.product_name)} · barcode ${esc(line.stock_items?.barcode||line.unit_barcode||'—')}`,
      `<div class="form-grid"><div class="notice full">Nota sudah lunas · ${money(originalAmount)} · dibayar ${esc(sale.payment_method||'—')}. Proses ini menjaga nota asli dan mencatat transaksi koreksi baru.</div>
      <div class="field"><label>Proses</label><select name="mode"><option value="refund">Retur dan kembalikan uang</option><option value="exchange" ${replacements.length?'':'disabled'}>Tukar dengan laptop lain ${replacements.length?'':'· stok kosong'}</option></select></div>
      <div class="field"><label>Kondisi laptop yang dikembalikan</label><select name="disposition"><option value="available">Layak dijual kembali</option><option value="repair_needed">Perlu diperbaiki · kirim ke teknisi</option><option value="not_sellable">Tidak layak jual · karantina</option></select></div>
      <div class="field full" data-replacement-field hidden><label for="return-replacement-search">Cari unit pengganti</label><div class="replacement-picker"><input id="return-replacement-search" type="search" data-replacement-search autocomplete="off" placeholder="Cari nama laptop, barcode, SKU, nomor seri, atau harga…"><input type="hidden" name="replacement_stock_item_id"><small class="field-hint">Hanya menampilkan laptop yang tersedia di cabang transaksi ini.</small><div class="replacement-results" data-replacement-results role="listbox" aria-label="Hasil pencarian unit pengganti" hidden></div><div class="replacement-selected" data-replacement-selected hidden></div></div><small data-exchange-difference class="field-hint"></small></div>
      <div class="field"><label>Metode refund / selisih uang</label><select name="payment_method" required>${methodOptions}</select></div>
      <div class="field full"><label>Alasan retur / tukar</label><textarea name="reason" minlength="5" maxlength="700" required placeholder="Contoh: unit mati setelah diterima, laptop tidak sesuai, atau kendala fungsi."></textarea></div>
      <div class="field full"><label>Catatan Admin untuk histori (opsional)</label><textarea name="admin_history_note" maxlength="250" placeholder="Catatan pemeriksaan atau tindak lanjut unit."></textarea></div>
      <label class="full"><input type="checkbox" name="physical_received" required /> Saya sudah menerima dan mencocokkan laptop yang dikembalikan dengan barcode nota.</label>
      <label class="full"><input type="checkbox" name="money_confirmed" required /> Nominal refund atau selisih tukar sudah dikonfirmasi dengan pembeli.</label></div>`,async form=>{
        const mode=String(form.get('mode')||'');
        const replacement=String(form.get('replacement_stock_item_id')||'');
        if(mode==='exchange'&&!replacement)throw new Error('Pilih unit pengganti untuk proses tukar.');
        const reason=String(form.get('reason')||'').trim();
        const adminNote=String(form.get('admin_history_note')||'').trim();
        const fullReason=`Alasan: ${reason}${adminNote?`\nCatatan Admin: ${adminNote}`:''}`;
        checkError(await supabase.rpc('process_sale_return',{_request_id:crypto.randomUUID(),_sale_item_id:line.id,_mode:mode,_disposition:String(form.get('disposition')||''),_reason:fullReason,_replacement_stock_item_id:mode==='exchange'?replacement:null,_payment_method:String(form.get('payment_method')||'')}));
        toast(mode==='refund'?'Retur tersimpan. Uang keluar dan stok barang sudah dicatat.':'Tukar barang tersimpan. Stok unit lama, unit pengganti, dan selisih uang tercatat.');
        await showPage(state.page);
      },'Konfirmasi retur / tukar');
    const form=host.querySelector('#active-modal'), mode=form.elements.mode, replacement=form.elements.replacement_stock_item_id;
    const replacementField=host.querySelector('[data-replacement-field]'),difference=host.querySelector('[data-exchange-difference]');
    const replacementSearch=host.querySelector('[data-replacement-search]'),replacementResults=host.querySelector('[data-replacement-results]'),replacementSelected=host.querySelector('[data-replacement-selected]');
    const priceFor=item=>Number(sale.customer_type==='reseller'?item.products?.reseller_price:item.products?.retail_price)||0;
    const normalizeSearch=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
    const renderReplacementResults=()=>{
      const query=normalizeSearch(replacementSearch.value);
      const matches=replacements.filter(item=>normalizeSearch([item.products?.name,item.products?.sku,item.barcode,item.serial_number,priceFor(item),money(priceFor(item))].join(' ')).includes(query)).slice(0,30);
      replacementResults.innerHTML=matches.length?matches.map(item=>`<button type="button" class="replacement-option" role="option" data-replacement-id="${esc(item.id)}"><span><b>${esc(item.products?.name||'Laptop')}</b><small>${esc(item.barcode||'Tanpa barcode')}${item.products?.sku?` · SKU ${esc(item.products.sku)}`:''}${item.serial_number?` · SN ${esc(item.serial_number)}`:''}</small></span><strong>${money(priceFor(item))}</strong></button>`).join(''):`<div class="replacement-empty">${query?'Unit tidak ditemukan. Coba nama, barcode, SKU, nomor seri, atau harga lain.':'Tidak ada unit pengganti yang tersedia.'}</div>`;
      if(matches.length===30&&replacements.length>matches.length)replacementResults.insertAdjacentHTML('beforeend','<div class="replacement-more">Menampilkan 30 hasil. Ketik lagi agar pencarian lebih spesifik.</div>');
    };
    replacementResults.addEventListener('click',event=>{
      const option=event.target.closest('[data-replacement-id]');if(!option)return;
      const chosen=replacements.find(item=>item.id===option.dataset.replacementId);if(!chosen)return;
      replacement.value=chosen.id;replacementSearch.value='';replacementResults.hidden=true;
      replacementSelected.innerHTML=`<div><span><b>${esc(chosen.products?.name||'Laptop')}</b><small>${esc(chosen.barcode||'Tanpa barcode')}${chosen.products?.sku?` · SKU ${esc(chosen.products.sku)}`:''}${chosen.serial_number?` · SN ${esc(chosen.serial_number)}`:''}</small></span><strong>${money(priceFor(chosen))}</strong><button type="button" class="small-btn" data-replacement-clear>Ganti</button></div>`;
      replacementSelected.hidden=false;sync();
    });
    replacementSelected.addEventListener('click',event=>{
      if(!event.target.closest('[data-replacement-clear]'))return;
      replacement.value='';replacementSelected.hidden=true;replacementSearch.focus();replacementResults.hidden=false;renderReplacementResults();sync();
    });
    replacementSearch.addEventListener('focus',()=>{if(mode.value==='exchange'&&!replacement.value){replacementResults.hidden=false;renderReplacementResults();}});
    replacementSearch.addEventListener('input',()=>{replacement.value='';replacementSelected.hidden=true;replacementResults.hidden=false;renderReplacementResults();sync();});
    const sync=()=>{
      const exchanging=mode.value==='exchange';replacementField.hidden=!exchanging;replacementResults.hidden=!exchanging||Boolean(replacement.value);
      const chosen=replacements.find(item=>item.id===replacement.value),price=chosen?priceFor(chosen):0,delta=price-originalAmount;
      difference.textContent=!exchanging?'':delta>0?`Pembeli menambah ${money(delta)}.`:delta<0?`Kembalikan selisih ${money(Math.abs(delta))} kepada pembeli.`:'Tidak ada selisih pembayaran.';
    };
    mode.addEventListener('change',()=>{if(mode.value==='exchange'&&!replacement.value){replacementResults.hidden=false;renderReplacementResults();}sync();});sync();
  } catch(error){toast(error.message||'Data retur belum dapat dimuat.',true);}
  finally{trigger.disabled=false;}
}

function saleNotePrintStyles(size) {
  const fontSize = size === '58' ? '11.5px' : '12px';
  return `
    .sale-note{color:#000;font-family:Arial,sans-serif;line-height:1.45}
    .sale-note-header,.sale-note-thanks,.sale-unit-barcode{text-align:center}
    .sale-note-header h2,.sale-note-header p{margin:2px 0}
    .sale-note-meta,.sale-note-line{padding:5px 0;border-top:1px dashed #666;break-inside:avoid;overflow-wrap:anywhere}
    .sale-note-meta{font-size:${fontSize};color:#000}
    .sale-note-line-title{display:flex;justify-content:space-between;gap:6px}
    .sale-note-line-title span{flex:none}
    .sale-note-line-detail{font-size:${fontSize};font-weight:600;line-height:1.45;color:#000}
    .sale-note-thanks{font-size:${fontSize};color:#000}
    .sale-unit-barcode{break-inside:avoid}.sale-unit-barcode img{display:block;width:100%;max-width:70mm;height:auto;margin:5px auto;image-rendering:crisp-edges}
  `;
}

let offlineSyncInProgress = false;

async function syncPendingOfflineSales() {
  if (!navigator.onLine || state.profile?.role !== 'operator' || !state.organization || offlineSyncInProgress) return;
  const organizationId = state.organization.id;
  const branchId = state.profile.branch_id;
  const userId = state.user?.id;
  const prefix = `digi-sale-outbox:${organizationId}:`;
  const sameAccount = () => state.user?.id === userId && state.organization?.id === organizationId
    && state.profile?.branch_id === branchId;
  const synchronize = async () => {
    const keys = Array.from({length: localStorage.length}, (_, index) => localStorage.key(index))
      .filter(key => key?.startsWith(prefix));
    let submitted = 0;
    let changed = false;
    for (const key of keys) {
      let rows;
      try { rows = JSON.parse(localStorage.getItem(key) || '[]'); } catch { continue; }
      if (!Array.isArray(rows)) continue;
      for (const queued of rows) {
        if (!sameAccount()) return;
        const latest = JSON.parse(localStorage.getItem(key) || '[]');
        const row = latest.find(item => item.request_id === queued.request_id);
        if (!row || row.status !== 'queued' || row.organization_id !== organizationId || row.branch_id !== branchId) continue;
        try {
          const {data, error} = await supabase.rpc('create_cashier_sale_with_note', {
            _customer_phone: row.customer_phone || null, _request_id: row.request_id, _branch_id: row.branch_id,
            _customer_name: row.customer_name, _customer_type: row.customer_type, _payment_method: row.payment_method,
            _lines: row.lines, _customer_id: row.customer_id, _paid_amount: row.paid_amount, _due_date: row.due_date,
            _discount: row.discount_amount ?? 0, _commission: row.commission ?? null,
            _customer_address: row.customer_address ?? null, _referral_source: row.referral_source ?? null,
            _referral_note: row.referral_note ?? null, _purchase_note: row.purchase_note ?? '',
          });
          if (error) throw error;
          row.sale_id = data;
          const sale = checkError(await supabase.from('sales').select('receipt_number').eq('id', data).single());
          Object.assign(row, {status: 'synced', receipt_number: sale.receipt_number, synced_at: new Date().toISOString(), error: ''});
          submitted++;
        } catch (error) {
          const transient = !navigator.onLine || /fetch|network|failed to connect|connection/i.test(error.message || '');
          row.status = transient ? 'queued' : 'attention';
          row.error = transient ? 'Koneksi terputus saat sinkron.' : error.message || 'Transaksi perlu diperiksa.';
        }
        // Merge against the current queue so sales appended during network requests survive.
        const current = JSON.parse(localStorage.getItem(key) || '[]');
        const index = current.findIndex(item => item.request_id === row.request_id);
        if (index >= 0) {
          current[index] = row;
          localStorage.setItem(key, JSON.stringify(current));
          changed = true;
        }
        if (!navigator.onLine) break;
      }
    }
    if (!sameAccount()) return;
    if (submitted) toast(`${submitted} transaksi offline berhasil disinkronkan.`);
    if (changed && state.page === 'cashier') await showPage('cashier');
  };
  offlineSyncInProgress = true;
  try {
    if (navigator.locks) {
      await navigator.locks.request(`digi-sale-sync:${organizationId}`, {ifAvailable: true}, lock => lock ? synchronize() : undefined);
    } else await synchronize();
  } finally {
    offlineSyncInProgress = false;
  }
}

async function cashierPage(page) {
  if (atCentral()) throw new Error('Cabang Pusat tidak melayani penjualan.');
  const branchId = state.branchId;
  const cacheKey=`digi-offline-cashier:${state.organization.id}:${branchId}`;let products,customers,stock,sales=[];
  try { const [productRows,customerRows,stockRows,ar]=await Promise.all([loadCashierProducts(),fetchAllRows(supabase.from('customers').select('id,name,phone,address,customer_type').order('name')),fetchAllRows(supabase.from('stock_items').select('product_id,quantity,barcode,serial_number').eq('branch_id',branchId).eq('status','available')),supabase.from('sales').select('id,receipt_number,customer_name,purchase_note,total,paid_amount,created_at').eq('branch_id',branchId).order('created_at',{ascending:false}).limit(8)]);if(ar.error)throw ar.error;products=productRows;customers=customerRows;stock=stockRows;sales=ar.data||[];localStorage.setItem(cacheKey,JSON.stringify({products,customers,stock,cachedAt:new Date().toISOString()})); }
  catch(error){if(navigator.onLine)throw error;const cached=JSON.parse(localStorage.getItem(cacheKey)||'null');if(!cached)throw new Error('Data kasir belum tersimpan di perangkat ini. Buka halaman kasir saat online dahulu.');({products,customers,stock}=cached);sales=[];}
  if (state.branchId !== branchId || state.page !== 'cashier') return;
  const available=new Map();stock.forEach(item=>available.set(item.product_id,(available.get(item.product_id)||0)+Number(item.quantity)));
  const availableProducts=products.filter(product=>String(product.category||'').toLowerCase()!=='sparepart'&&(available.get(product.id)||0)>0);
  const queueKey=`digi-sale-outbox:${state.organization.id}:${branchId}`,readQueue=()=>JSON.parse(localStorage.getItem(queueKey)||'[]'),saveQueue=(q)=>localStorage.setItem(queueKey,JSON.stringify(q));
  let cart=[];
  page.innerHTML=`${header('Kasir',`Transaksi ${branchName(branchId)} · beberapa produk per struk${navigator.onLine?'':' · mode offline'}`)}<div class="cashier-pos"><section class="panel cashier-catalog"><div class="panel-head"><div><div class="panel-title">Produk siap jual · ${esc(branchName(branchId))}</div><div class="panel-sub">Klik produk untuk menambahkannya ke keranjang.</div></div><span class="pill" id="cashier-catalog-count" aria-live="polite"></span></div><div class="cashier-search"><input id="sale-product-search" aria-label="Cari produk, SKU, barcode, atau serial" placeholder="Cari nama, SKU, barcode, atau serial…" autocomplete="off" maxlength="160" /></div><div class="cashier-products" id="cashier-catalog-items"></div></section><section class="panel cashier-checkout"><div class="panel-head"><div><div class="panel-title">Transaksi baru</div></div><span class="pill ${navigator.onLine?'':'gray'}">${navigator.onLine?'Online':'Offline'}</span></div><form id="sale-form">
    <section class="panel table-panel cashier-cart"><div class="panel-head"><div><div class="panel-title">Keranjang</div><div class="panel-sub" id="cart-count">Belum ada barang</div></div><b id="cart-total">${money(0)}</b></div><ul class="cashier-cart-lines" id="cart-lines"></ul></section>
    <section class="cashier-payment" aria-label="Pembayaran">
      <div class="form-grid cashier-fields">
        <div class="field"><label for="sale-payment-method">Metode</label><select id="sale-payment-method" name="payment_method"><option value="cash">Tunai</option><option value="transfer">Transfer</option><option value="qris">QRIS</option><option value="debit">Kartu debit</option><option value="other">Lainnya</option></select></div>
        <div class="field"><label for="sale-payment-mode">Pelunasan</label><select id="sale-payment-mode" name="payment_mode"><option value="full">Lunas sekarang</option><option value="credit">Tempo / piutang</option></select></div></div>
      <div class="credit-fields form-grid full" hidden>
        <div class="field"><label for="sale-paid-amount">Dibayar sekarang</label><input id="sale-paid-amount" name="paid_amount" type="number" min="0" value="0" /></div>
        <div class="field"><label for="sale-due-date">Jatuh tempo</label><input id="sale-due-date" name="due_date" type="date" /></div></div>
    </section>
    <div class="cashier-options">
      <details id="cashier-customer">
        <summary><span>Pelanggan</span><small id="cashier-customer-summary">Pembeli umum</small></summary>
        <div class="form-grid cashier-fields">
        <div class="field"><label for="sale-customer-id">Pelanggan terdaftar</label><select id="sale-customer-id" name="customer_id"><option value="">Pembeli umum</option>${customers.map(customer=>`<option value="${customer.id}">${esc(customer.name)} · ${customer.customer_type==='reseller'?'Reseller':'End user'} · ${esc(customer.phone||'tanpa telepon')}</option>`).join('')}</select></div>
        <div class="field"><label for="sale-customer-name">Nama pembeli</label><input id="sale-customer-name" name="customer_name" maxlength="120" autocomplete="name" placeholder="Pembeli umum" /></div>
        <div class="field"><label for="sale-customer-phone">No. telepon / WhatsApp</label><input id="sale-customer-phone" name="customer_phone" type="tel" autocomplete="tel" maxlength="32" /></div>
        <div class="field"><label for="sale-customer-type">Harga pelanggan</label><select id="sale-customer-type" name="customer_type"><option value="end_user">End user</option><option value="reseller">Reseller</option></select></div>
          <div class="full" id="sale-customer-match" hidden><button type="button" class="small-btn" id="sale-use-customer"></button></div>
          <div class="field full"><label for="sale-customer-address">Alamat pembeli</label><input id="sale-customer-address" name="customer_address" maxlength="300" autocomplete="street-address" /></div>
        </div>
      </details>
      <details id="cashier-adjustments">
        <summary><span>Potongan &amp; komisi</span><small id="cashier-adjustment-summary">Opsional</small></summary>
        <div class="form-grid cashier-fields">
        <div class="field"><label for="cashier-discount">Potongan harga (Rp)</label><input id="cashier-discount" name="discount_amount" type="number" min="0" step="1" placeholder="0" aria-describedby="cashier-discount-hint" /><div id="cashier-discount-hint" class="field-hint" aria-live="polite"></div></div>
        <div class="field"><label for="commission-mode">Komisi mediator</label><select id="commission-mode" name="commission_method"><option value="">Tanpa mediator</option><option value="cashier">Kasir langsung bayar komisi</option><option value="retained">Mediator potong dari setoran</option><option value="pending">Komisi dibayar nanti</option></select></div><fieldset class="commission-fields form-grid full" hidden disabled><legend>Rincian mediator</legend>
        <div class="field"><label for="mediator-name">Nama mediator</label><input id="mediator-name" name="mediator_name" maxlength="120" required /></div>
        <div class="field"><label for="commission-amount">Komisi (Rp)</label><input id="commission-amount" name="commission_amount" type="number" min="1" step="1" required /></div><div class="field-hint full" id="commission-cash" aria-live="polite"></div></fieldset></div>
      </details>
      <details id="cashier-purchase-note">
        <summary><span>Catatan pembelian</span><small>Opsional</small></summary>
        <div class="field full"><label for="sale-purchase-note">Catatan untuk transaksi</label><textarea id="sale-purchase-note" name="purchase_note" maxlength="500" rows="3" placeholder="Contoh: kelengkapan charger, kesepakatan tambahan, atau catatan lain."></textarea><small>Catatan tersimpan di histori transaksi dan tampil pada nota.</small></div>
      </details>
    </div>
    <div class="form-grid cashier-fields cashier-payment">
      <div class="field full"><label for="sale-referral-source">Tahu toko dari mana? <small>(opsional)</small></label>
      <select id="sale-referral-source" name="referral_source"><option value="">Pilih referensi</option>
        ${[...saleReferralLabels].map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
      </select></div>
      <div class="full" id="sale-referral-note-field" hidden><div class="field"><label for="sale-referral-note">Sumber lainnya</label>
      <input id="sale-referral-note" name="referral_note" maxlength="120" placeholder="Tulis sumber referensi" /></div></div>
    </div>
    <div class="cashier-submit"><span>Total bayar <b id="checkout-total">${money(0)}</b></span><button class="btn primary" type="submit" disabled>Simpan transaksi</button></div>
  </form><div id="sale-receipt"></div><section id="offline-queue"></section></section><section class="panel cashier-recent"><div class="panel-head"><div><div class="panel-title">Transaksi terbaru</div><div class="panel-sub">Cetak ulang struk dari transaksi tersimpan</div></div></div>${sales.length?`<div class="table-wrap"><table><thead><tr><th>NO. STRUK</th><th>TOTAL</th><th>AKSI</th></tr></thead><tbody>${sales.map(sale=>`<tr><td class="product-name">${esc(sale.receipt_number)}<div class="field-hint">${esc(sale.customer_name||'Pembeli umum')} · ${new Date(sale.created_at).toLocaleString('id-ID')}</div>${sale.purchase_note?.trim()?`<div class="field-hint">Catatan: ${esc(sale.purchase_note.trim())}</div>`:''}</td><td>${money(sale.total)}<div class="field-hint">Dibayar ${money(sale.paid_amount)}</div></td><td><button class="small-btn" type="button" data-print-sale="${sale.id}">Buka nota</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty"><b>Belum ada transaksi</b>Transaksi tersimpan di cabang ini akan tampil di sini.</div>'}</section></div>`;
  const form = page.querySelector('#sale-form');
  const productSearch = page.querySelector('#sale-product-search');
  const priceFor = product => form.customer_type.value === 'reseller' ? Number(product.reseller_price) : publicRetailPrice(product);
  let saving = false;
  const catalog = page.querySelector('#cashier-catalog-items');
  const catalogCount = page.querySelector('#cashier-catalog-count');
  const remainingFor = (product) => Math.max(0, (available.get(product.id) || 0) -
    cart.reduce((total, line) => total + (line.product.id === product.id ? line.quantity : 0), 0));
  const matchesCatalog = (product, query) =>
    [product.name, product.sku, product.brand, product.model].join(' ').toLocaleLowerCase('id').includes(query) ||
    stock.some((row) => row.quantity > 0 && row.product_id === product.id && [row.barcode, row.serial_number].join(' ').toLocaleLowerCase('id').includes(query));
  const catalogPagination = document.createElement('nav');
  catalogPagination.className = 'finance-table-pages';
  catalogPagination.setAttribute('aria-label', 'Halaman katalog kasir');
  catalogPagination.innerHTML = '<button type="button" class="small-btn">Sebelumnya</button><span role="status"></span><button type="button" class="small-btn">Berikutnya</button>';
  catalog.after(catalogPagination);
  const [catalogPrevious, catalogNext] = catalogPagination.querySelectorAll('button');
  const catalogPageSize = 12;
  let catalogPage = 0;
  let catalogQuery = '';
  const renderCatalog = () => {
    const query = productSearch.value.trim().toLocaleLowerCase('id');
    const matches = availableProducts.filter((product) => available.get(product.id) > 0 && matchesCatalog(product, query));
    if (catalogQuery !== query) catalogPage = 0;
    catalogQuery = query;
    const pages = Math.max(1, Math.ceil(matches.length / catalogPageSize));
    catalogPage = Math.min(catalogPage, pages - 1);
    catalogPagination.hidden = pages === 1;
    catalogPagination.querySelector('span').textContent = `Halaman ${catalogPage + 1} dari ${pages}`;
    catalogPrevious.disabled = catalogPage === 0;
    catalogNext.disabled = catalogPage === pages - 1;
    catalogCount.textContent = matches.length + ' produk';
    const first = catalogPage * catalogPageSize;
    catalog.innerHTML = matches.slice(first, first + catalogPageSize).map((product) => {
      const price = priceFor(product);
      return `<button type="button" class="cashier-product-card" data-cashier-product="${esc(product.id)}" ${price > 0 && remainingFor(product) > 0 && !saving ? '' : 'disabled'}>
        <span class="cashier-product-image">${product.image_path ? `<img loading="lazy" src="${esc(productImageUrl(product.image_path))}" alt="" />` : 'Foto belum tersedia'}</span>
        <span class="cashier-product-info"><strong>${esc(product.name)}</strong><small>${esc(product.sku)} · ${remainingFor(product)} unit tersisa</small><b>${price > 0 ? money(price) : 'Harga belum diatur'}</b></span>
      </button>`;
    }).join('') || '<div class="empty">Tidak ada produk siap jual yang cocok.</div>';
  };
  catalogPrevious.addEventListener('click', () => { catalogPage--; renderCatalog(); });
  catalogNext.addEventListener('click', () => { catalogPage++; renderCatalog(); });
  const cartLines = page.querySelector('#cart-lines');
  const checkoutAmounts = () => {
    const subtotal = Math.round(cart.reduce((sum, item) => sum + priceFor(item.product) * item.quantity, 0) * 100) / 100;
    const discount = Number(form.discount_amount.value || 0);
    const validDiscount = !form.discount_amount.validity.badInput && Number.isSafeInteger(discount)
      && discount >= 0 && (discount === 0 || discount < subtotal);
    return { subtotal, discount, validDiscount, total: Math.round((subtotal - discount) * 100) / 100 };
  };
  const renderCart = () => {
    const { subtotal, total, validDiscount } = checkoutAmounts();
    const units = cart.reduce((sum, item) => sum + item.quantity, 0);
    page.querySelector('#cart-count').textContent = units ? units + ' unit' : 'Belum ada barang';
    page.querySelector('#cart-total').textContent = money(subtotal);
    page.querySelector('#checkout-total').textContent = validDiscount ? money(total) : '-';
    page.querySelector('#cashier-discount-hint').textContent = validDiscount
      ? '' : 'Masukkan rupiah bulat yang lebih kecil dari subtotal.';
    form.querySelector('[type="submit"]').disabled = saving || !units || !validDiscount
      || cart.some(item => !(priceFor(item.product) > 0));
    if (validDiscount) {
      form.paid_amount.max = String(total);
      if (Number(form.paid_amount.value) > total) form.paid_amount.value = String(total);
    }
    cartLines.innerHTML = cart.map(({product, quantity}, index) => `
      <li class="cashier-cart-line">
        <div class="cashier-cart-product">
          ${product.image_path ? `<img src="${esc(productImageUrl(product.image_path))}" alt="" />` : ''}
          <div><strong>${esc(product.name)}</strong><small>${priceFor(product) > 0 ? money(priceFor(product)) + ' / unit' : 'Harga belum diatur'}</small></div>
        </div>
        <b class="cashier-line-total">${money(priceFor(product) * quantity)}</b>
        <div class="cashier-quantity" data-index="${index}">
          <button class="small-btn" type="button" data-action="minus" aria-label="Kurangi ${esc(product.name)}" ${saving ? 'disabled' : ''}>−</button>
          <span>${quantity}</span>
          <button class="small-btn" type="button" data-action="plus" aria-label="Tambah ${esc(product.name)}" ${saving || !remainingFor(product) || !(priceFor(product) > 0) ? 'disabled' : ''}>+</button>
          <button class="small-btn" type="button" data-action="remove" ${saving ? 'disabled' : ''}>Hapus</button>
        </div>
      </li>`).join('') || '<li class="empty">Klik produk untuk menambahkannya ke keranjang.</li>';
    renderCatalog();
    renderCommissionCash();
  };
  const addProduct = (product) => {
    if (saving || !product || !remainingFor(product) || !(priceFor(product) > 0)) return;
    const line = cart.find(item => item.product.id === product.id);
    if (line) line.quantity += 1;
    else cart.push({ product, quantity: 1 });
    renderCart();
  };
  catalog.addEventListener('click', event => {
    const card = event.target.closest('[data-cashier-product]');
    if (!card || card.disabled) return;
    addProduct(availableProducts.find(product => product.id === card.dataset.cashierProduct));
    const updated = catalog.querySelector(`[data-cashier-product="${CSS.escape(card.dataset.cashierProduct)}"]:enabled`);
    (updated || productSearch).focus({preventScroll: true});
  });
  cartLines.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled || saving) return;
    const index = Number(button.closest('[data-index]').dataset.index);
    const line = cart[index];
    if (button.dataset.action === 'plus') addProduct(line.product);
    else {
      if (button.dataset.action === 'remove' || line.quantity === 1) cart.splice(index, 1);
      else line.quantity -= 1;
      renderCart();
    }
    const row = cartLines.querySelector(`[data-index="${index}"]`);
    (row?.querySelector(`[data-action="${button.dataset.action}"]:enabled`) || row?.querySelector('button:enabled') || productSearch).focus({preventScroll: true});
  });
  productSearch.addEventListener('input', renderCatalog);
  form.customer_id.addEventListener('change', () => {
    const customer = customers.find(item => item.id === form.customer_id.value);
    form.customer_name.value = customer?.name || '';
    form.customer_name.readOnly = Boolean(customer);
    form.customer_phone.value = customer?.phone || '';
    form.customer_phone.readOnly = Boolean(customer?.phone);
    form.customer_address.value = customer?.address || '';
    form.customer_type.value = customer?.customer_type === 'reseller' ? 'reseller' : 'end_user';
    form.customer_type.disabled = Boolean(customer);
    renderCart();
  });
  const customerMatch = form.querySelector('#sale-customer-match');
  const useCustomer = form.querySelector('#sale-use-customer');
  const updatePhoneMatch = () => {
    const phone = normalizeCustomerPhone(form.customer_phone.value);
    const matches = !form.customer_id.value && phone.length >= 8
      ? customers.filter(customer => normalizeCustomerPhone(customer.phone) === phone) : [];
    const match = matches.length === 1 ? matches[0] : null;
    customerMatch.hidden = !match;
    useCustomer.textContent = match ? `Pakai kontak ${match.name}` : '';
    useCustomer.dataset.customerId = match?.id || '';
  };
  form.customer_phone.addEventListener('input', updatePhoneMatch);
  form.customer_id.addEventListener('change', updatePhoneMatch);
  useCustomer.addEventListener('click', () => {
    form.customer_id.value = useCustomer.dataset.customerId;
    form.customer_id.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const referralNoteField = form.querySelector('#sale-referral-note-field');
  form.referral_source.addEventListener('change', () => {
    referralNoteField.hidden = form.referral_source.value !== 'other';
  });
  form.customer_type.addEventListener('change', renderCart);
  form.discount_amount.addEventListener('input', renderCart);
  form.payment_mode.addEventListener('change', () => {
    const credit = form.payment_mode.value === 'credit';
    form.querySelector('.credit-fields').hidden = !credit;
    form.paid_amount.required = credit;
    form.due_date.required = credit;
    if (credit && !form.customer_name.value.trim()) form.querySelector('#cashier-customer').open = true;
  });
  const customerDetails = form.querySelector('#cashier-customer');
  const adjustmentDetails = form.querySelector('#cashier-adjustments');
  const purchaseNoteDetails = form.querySelector('#cashier-purchase-note');
  const updateCustomerSummary = () => {
    const name = form.customer_name.value.trim() || 'Pembeli umum';
    const priceType = form.customer_type.value === 'reseller' ? ' · Reseller' : '';
    form.querySelector('#cashier-customer-summary').textContent = name + priceType;
  };
  form.addEventListener('input', updateCustomerSummary);
  form.addEventListener('change', updateCustomerSummary);
  form.addEventListener('invalid', (event) => {
    const details = event.target.closest('details');
    if (details) details.open = true;
  }, true);
  const commissionFields = form.querySelector('.commission-fields');
  const renderCommissionCash = () => {
    const { total, discount, validDiscount } = checkoutAmounts();
    const paid = form.payment_mode.value === 'full' ? total : Number(form.paid_amount.value);
    const amount = Number(form.commission_amount.value);
    const method = form.commission_method.value;
    const summary = [
      validDiscount && discount > 0 ? `Potongan ${money(discount)}` : '',
      method ? 'Mediator' : '',
    ].filter(Boolean);
    form.querySelector('#cashier-adjustment-summary').textContent = summary.join(' · ') || 'Opsional';
    page.querySelector('#commission-cash').textContent = validDiscount && amount > 0
      ? method === 'pending' ? `Kas masuk ${money(paid)} · Komisi terutang ${money(amount)}`
        : `Kas bersih transaksi ${money(paid - amount)}` : '';
  };
  form.commission_method.addEventListener('change', () => {
    commissionFields.hidden = commissionFields.disabled = !form.commission_method.value;
    renderCommissionCash();
  });
  form.addEventListener('input', renderCommissionCash);
  form.addEventListener('change', renderCommissionCash);
  page.querySelectorAll('[data-print-sale]').forEach(button => button.addEventListener('click', () => {
    openSaleReceipt(button.dataset.printSale, button);
  }));
  const resetCheckout = () => {
    cart = [];
    form.discount_amount.value = '';
    form.commission_method.value = '';
    form.mediator_name.value = '';
    form.commission_amount.value = '';
    commissionFields.hidden = commissionFields.disabled = true;
    adjustmentDetails.open = false;
    form.purchase_note.value = '';
    purchaseNoteDetails.open = false;
    form.customer_id.value = '';
    form.customer_id.dispatchEvent(new Event('change', {bubbles: true}));
    customerDetails.open = false;
    form.referral_source.value = '';
    form.referral_note.value = '';
    referralNoteField.hidden = true;
    form.payment_mode.value = 'full';
    form.payment_mode.dispatchEvent(new Event('change'));
    form.paid_amount.value = '0';
    form.due_date.value = '';
    renderCart();
  };
  renderCart();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    if (state.branchId !== branchId) return toast('Cabang telah berubah. Buka ulang kasir.', true);
    if (!cart.length) return toast('Keranjang masih kosong.', true);
    if (cart.some((item) => !(priceFor(item.product) > 0))) return toast('Ada produk yang belum memiliki harga untuk tipe pelanggan ini.', true);
    const { total, discount, validDiscount } = checkoutAmounts();
    if (!validDiscount) return toast('Potongan harus lebih kecil dari subtotal dan dalam rupiah bulat.', true);
    const paid = form.payment_mode.value === 'full' ? total : Number(form.paid_amount.value);
    if (!Number.isFinite(paid) || paid < 0 || paid > total) return toast('Nominal pembayaran tidak valid.', true);
    if (paid < total && !form.customer_name.value.trim()) {
      customerDetails.open = true;
      form.customer_name.focus();
      return toast('Nama pembeli wajib diisi untuk transaksi piutang.', true);
    }
    if (paid < total && !form.due_date.value) return toast('Tanggal jatuh tempo wajib untuk piutang.', true);
    const method = form.commission_method.value;
    const commission = method ? {
      method, name: form.mediator_name.value.trim(), amount: Number(form.commission_amount.value)
    } : null;
    if (commission && (!commission.name || !Number.isSafeInteger(commission.amount)
      || commission.amount <= 0 || commission.amount >= total)) {
      return toast('Isi nama mediator dan komisi dalam rupiah bulat yang lebih kecil dari total nota.', true);
    }
    if (method === 'retained' && commission.amount > paid) return toast('Komisi melebihi pembayaran pelanggan.', true);
    const payload = {
      request_id: crypto.randomUUID(), organization_id: state.organization.id, branch_id: branchId,
      customer_name: customers.find(customer=>customer.id===form.customer_id.value)?.name || String(form.customer_name.value).trim(), customer_id: form.customer_id.value || null,
      customer_phone: form.customer_phone.value.trim(),
      customer_address: form.customer_address.value.trim(),
      referral_source: form.referral_source.value || null,
      referral_note: form.referral_source.value === 'other' ? form.referral_note.value.trim() : null,
      purchase_note: form.purchase_note.value.trim(),
      customer_type: form.customer_type.value, payment_method: form.payment_method.value,
      lines: cart.map(item=>({product_id:item.product.id,quantity:item.quantity,expected_price:priceFor(item.product)})),
      discount_amount: discount, commission, paid_amount: paid, due_date: paid < total ? form.due_date.value : null,
      created_at: new Date().toISOString(), status: 'queued'
    };
    saving = true;
    let committed = false;
    renderCart();
    try {
      if (!navigator.onLine) {
        const q=readQueue(); q.push(payload);saveQueue(q);cart.forEach(line=>{let left=line.quantity;for(const item of stock){if(item.product_id!==line.product.id||left<=0)continue;const take=Math.min(Number(item.quantity),left);item.quantity=Number(item.quantity)-take;left-=take}available.set(line.product.id,Math.max(0,(available.get(line.product.id)||0)-line.quantity))});localStorage.setItem(cacheKey,JSON.stringify({products,customers,stock:stock.filter(item=>item.quantity>0),cachedAt:new Date().toISOString()}));resetCheckout();
        toast('Transaksi disimpan di antrean perangkat. Belum tercatat di database pusat.'); renderOfflineQueue(); return;
      }
      const {data,error}=await supabase.rpc('create_cashier_sale_with_note',{
        _customer_phone:payload.customer_phone || null, _request_id:payload.request_id,_branch_id:payload.branch_id,_customer_name:payload.customer_name,
        _customer_type:payload.customer_type,_payment_method:payload.payment_method,_lines:payload.lines,
        _customer_id:payload.customer_id,_paid_amount:payload.paid_amount,_due_date:payload.due_date,_discount:payload.discount_amount,_commission:payload.commission,
        _customer_address:payload.customer_address,_referral_source:payload.referral_source,_referral_note:payload.referral_note,_purchase_note:payload.purchase_note
      });
      if(error) throw error;
      committed = true;
      cart = [];
      const cashReceived = method === 'retained' ? paid - commission.amount : paid;
      toast(`Transaksi tersimpan. ${money(cashReceived)} masuk ke kas.`);
      if (state.branchId !== branchId || state.page !== 'cashier') return;
      await showPage('cashier');
      if (state.branchId !== branchId || state.page !== 'cashier') return;
      const receipt = document.querySelector('#sale-receipt');
      if (receipt) {
        receipt.innerHTML = '<button class="btn" type="button">Buka nota transaksi tersimpan</button>';
        const button = receipt.querySelector('button');
        button.addEventListener('click', () => openSaleReceipt(data, button));
        openSaleReceipt(data, button, true);
      }
    } catch(error) {
      if (committed) {
        toast('Transaksi sudah tersimpan. Buka nota dari riwayat transaksi.', true);
      } else if(!navigator.onLine||/fetch|network|failed to connect|connection/i.test(error.message||'')){
        const q=readQueue();q.push(payload);saveQueue(q);cart.forEach(line=>{let left=line.quantity;for(const item of stock){if(item.product_id!==line.product.id||left<=0)continue;const take=Math.min(Number(item.quantity),left);item.quantity=Number(item.quantity)-take;left-=take}available.set(line.product.id,Math.max(0,(available.get(line.product.id)||0)-line.quantity))});localStorage.setItem(cacheKey,JSON.stringify({products,customers,stock:stock.filter(item=>item.quantity>0),cachedAt:new Date().toISOString()}));resetCheckout();
        toast('Jaringan terputus. Transaksi masuk antrean untuk dikirim ulang.',true);renderOfflineQueue();
      } else toast(error.message||'Transaksi gagal.',true);
    } finally {
      saving = false;
      if (form.isConnected) renderCart();
    }
  });
  function renderOfflineQueue() {
    const q=readQueue().filter(x=>x.status!=='cancelled'),host=form.parentElement?.querySelector('#offline-queue');
    if (!host || !form.isConnected) return;
    if(!q.length){host.innerHTML='';return;}
    host.innerHTML=`<section class="panel table-panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">Antrean perangkat</div><div class="panel-sub">${q.filter(x=>x.status==='queued').length} menunggu sinkron · ${q.filter(x=>x.status==='attention').length} perlu diperiksa</div></div>${navigator.onLine?'<button class="small-btn" id="sync-queue">Sinkronkan sekarang</button>':''}</div><div class="table-wrap"><table><thead><tr><th>WAKTU</th><th>ITEM</th><th>TOTAL PERKIRAAN</th><th>STATUS</th><th></th></tr></thead><tbody>${q.slice().reverse().map(x=>`<tr><td>${new Date(x.created_at).toLocaleString('id-ID')}</td><td>${x.lines.length} produk · ${x.lines.reduce((n,l)=>n+l.quantity,0)} unit</td><td>${money(x.lines.reduce((sum,line)=>sum+Number(line.expected_price)*line.quantity,0) - Number(x.discount_amount || 0))}</td><td><span class="pill ${x.status==='attention'?'warn':x.status==='synced'?'':'gray'}">${x.status==='synced'?`Tersinkron · ${esc(x.receipt_number||'')}`:x.status==='attention'?`Perlu ditinjau · ${esc(x.error||'')}`:'Menunggu jaringan'}</span></td><td>${x.status==='attention'?`<button class="small-btn" data-retry-offline="${x.request_id}">Coba lagi</button>`:''}${x.status!=='synced'?` <button class="small-btn" data-discard-offline="${x.request_id}">Batalkan antrean</button>`:''}</td></tr>`).join('')}</tbody></table></div></section>`;
    host.querySelector('#sync-queue')?.addEventListener('click',syncPendingOfflineSales);
    host.querySelectorAll('[data-discard-offline]').forEach(btn=>btn.addEventListener('click',()=>{if(!confirm('Batalkan transaksi yang belum tersinkron?'))return;const rows=readQueue(),item=rows.find(x=>x.request_id===btn.dataset.discardOffline);if(item){item.status='cancelled';saveQueue(rows);const cached=JSON.parse(localStorage.getItem(cacheKey)||'null');if(cached){for(const line of item.lines){const stockRow=cached.stock.find(x=>x.product_id===line.product_id);if(stockRow)stockRow.quantity=Number(stockRow.quantity)+Number(line.quantity);else cached.stock.push({product_id:line.product_id,quantity:Number(line.quantity)});available.set(line.product_id,(available.get(line.product_id)||0)+Number(line.quantity))}localStorage.setItem(cacheKey,JSON.stringify(cached))}renderOfflineQueue();toast('Antrean dibatalkan dan estimasi stok lokal dipulihkan.')}}));
    host.querySelectorAll('[data-retry-offline]').forEach(btn=>btn.addEventListener('click',()=>{
      const rows=readQueue(),item=rows.find(x=>x.request_id===btn.dataset.retryOffline);
      if(item){item.status='queued';item.error='';saveQueue(rows);renderOfflineQueue();syncPendingOfflineSales();}
    }));
  }

  renderOfflineQueue();
}

async function servicePage(page) {
  const isTechnician = canTechnician();
  const branchId = state.branchId;
  let query = supabase.from('service_tickets').select('*,customers(id,name,phone)').eq('branch_id', state.branchId).order('created_at', { ascending: false }).limit(100);
  if (isTechnician) query = query.not('status', 'in', '(ready,handed_over,cancelled)').or(`assigned_technician_id.is.null,assigned_technician_id.eq.${state.user.id}`);
  const result = await query;
  if (result.error) throw result.error;
  if (state.page !== 'service' || state.branchId !== branchId) return;
  const tickets = result.data || [];
  if (!isTechnician) tickets.sort((a, b) => Number(b.status === 'ready') - Number(a.status === 'ready'));
  const headerActions = !isTechnician ? '<button class="btn primary" id="new-service">＋ Terima laptop</button>' : '';
  const summaryStatuses = isTechnician ? ['received', 'diagnosing', 'repairing', 'waiting_parts'] : ['received', 'repairing', 'ready', 'handed_over'];
  const summary = `<div class="cards service-summary">${summaryStatuses.map(status => `<article class="card" data-service-status="${status}"><div class="card-label">${statusText[status]}</div><div class="card-value">${tickets.filter(ticket => ticket.status === status).length}</div></article>`).join('')}</div>`;
  page.innerHTML = `${header(isTechnician ? 'Servis pelanggan' : 'Servis pelanggan', isTechnician ? `Antrean tiket lama untuk ${branchName(state.branchId)}.` : `Terima, periksa, catat biaya, dan serahkan laptop servis pelanggan di ${branchName(state.branchId)}. Admin Pusat dan Kasir cabang bisa mengelola alurnya.`, headerActions)}${summary}<section class="panel table-panel service-table"><div class="panel-head"><div><div class="panel-title">${isTechnician ? 'Antrean teknisi' : 'Tiket servis'}</div><div class="panel-sub">${tickets.length} tiket · ${branchName(state.branchId)}${isTechnician ? ' · tiket lama yang pernah ditugaskan' : ''}</div></div><div class="service-filters"><input class="search" id="service-search" aria-label="Cari tiket servis" placeholder="Cari tiket, nama, nomor seri" /><select class="branch-select" id="service-status" aria-label="Filter status servis"><option value="">Semua status</option>${Object.entries(statusText).filter(([status]) => !isTechnician || !['ready', 'handed_over', 'cancelled'].includes(status)).map(([status,label]) => `<option value="${status}">${esc(label)}</option>`).join('')}</select></div></div><div class="table-wrap"><table><thead><tr><th>NO. TIKET</th><th>PELANGGAN / UNIT</th><th>KELUHAN / CATATAN</th><th>STATUS</th><th>BIAYA / TERBAYAR</th><th>AKSI</th></tr></thead><tbody id="service-rows">${tickets.map((ticket) => {
    const techName = ticket.technician_name || 'Admin/Kasir toko';
    const photoButtons = `${ticket.intake_photo_path ? `<button class="small-btn" data-photo="${esc(ticket.intake_photo_path)}">Foto awal</button>` : ''}${ticket.handover_photo_path ? `<button class="small-btn" data-photo="${esc(ticket.handover_photo_path)}">Foto serah terima</button>` : ''}`;
    const actions = isTechnician
      ? `${!['handed_over','cancelled'].includes(ticket.status) ? `<button class="small-btn" data-work-ticket="${ticket.id}">Perbarui progres</button>` : ''}${ticket.status === 'repairing' ? `<button class="small-btn" data-parts="${ticket.id}">＋ Sparepart</button>` : ''}${photoButtons}`
      : `<button class="small-btn" data-service-receipt="${ticket.id}">Nota laptop masuk</button>${!['handed_over','cancelled'].includes(ticket.status) ? `<button class="small-btn" data-work-ticket="${ticket.id}">Periksa / update</button>` : ''}${ticket.status === 'repairing' ? `<button class="small-btn" data-parts="${ticket.id}">＋ Sparepart</button>` : ''}${ticket.status === 'handed_over' ? `<button class="small-btn" data-service-receipt="${ticket.id}" data-receipt-kind="handover">Nota selesai</button>` : ''}${ticket.status === 'ready' ? `<button class="small-btn" data-handover="${ticket.id}">Serah terima & bayar</button>` : ''}${!['handed_over','cancelled','ready'].includes(ticket.status) ? `<button class="small-btn" data-cancel-ticket="${ticket.id}">Batalkan</button>` : ''}${photoButtons}`;
    return `<tr data-service-status="${esc(ticket.status)}"><td class="product-name">${esc(ticket.ticket_number)}<div class="field-hint">${new Date(ticket.created_at).toLocaleDateString('id-ID')}</div></td><td>${esc(ticket.customer_name)}<div class="field-hint">${esc(ticket.device_name)} · ${esc(ticket.serial_number || 'tanpa serial')}<br/>Petugas: ${esc(techName)}</div></td><td>${esc(ticket.complaint)}${ticket.technician_note ? `<div class="field-hint"><b>Catatan servis:</b> ${esc(ticket.technician_note)}</div>` : ''}</td><td><span class="pill ${ticket.status === 'ready' ? 'blue' : ticket.status === 'handed_over' ? '' : 'warn'}">${esc(statusText[ticket.status] || ticket.status)}</span></td><td>${money(ticket.final_cost || ticket.estimated_cost)}<div class="field-hint">Dibayar ${money(ticket.paid_amount || 0)}</div></td><td><div class="actions-cell">${actions}</div></td></tr>`;
  }).join('') || `<tr><td colspan="6"><div class="empty"><b>${isTechnician ? 'Belum ada tiket di antrean teknisi' : 'Belum ada tiket servis'}</b>${isTechnician ? 'Tiket baru dari operator cabang ini akan muncul di sini.' : 'Buat tiket saat laptop diterima di toko.'}</div></td></tr>`}</tbody></table></div></section>`;
  page.querySelector('#new-service')?.addEventListener('click', () => serviceIntakeModal());
  page.querySelectorAll('[data-work-ticket]').forEach((button) => button.addEventListener('click', () => technicianServiceModal(tickets.find((ticket) => ticket.id === button.dataset.workTicket))));
  page.querySelectorAll('[data-handover]').forEach((button) => button.addEventListener('click', () => {
    finishService(tickets.find((ticket) => ticket.id === button.dataset.handover));
  }));
  page.querySelectorAll('[data-service-receipt]').forEach((button) => button.addEventListener('click', async () => {
    try {
      const ticket = tickets.find((row) => row.id === button.dataset.serviceReceipt);
      await showServiceReceipt(ticket, button.dataset.receiptKind, ticket.technician_name);
    } catch (error) { toast(error.message, true); }
  }));
  page.querySelectorAll('[data-cancel-ticket]').forEach((button) => button.addEventListener('click', async () => { if (!confirm('Batalkan tiket servis ini?')) return; try { checkError(await supabase.rpc('update_customer_service', { _ticket_id: button.dataset.cancelTicket, _status: 'cancelled', _technician_note: '', _estimated_cost: 0 })); toast('Tiket servis dibatalkan.'); await showPage('service'); } catch (error) { toast(error.message, true); } }));
  page.querySelectorAll('[data-photo]').forEach((button) => button.addEventListener('click', async () => { const { data, error } = await supabase.storage.from('service-evidence').createSignedUrl(button.dataset.photo, 300); if (error) return toast(error.message, true); window.open(data.signedUrl, '_blank', 'noopener'); }));
  page.querySelectorAll('[data-parts]').forEach((button) => button.addEventListener('click', () => partsModal(button.dataset.parts)));
  const search = page.querySelector('#service-search');
  const status = page.querySelector('#service-status');
  const serviceBody = page.querySelector('#service-rows');
  const serviceRows = [...serviceBody.querySelectorAll('[data-service-status]')];
  const filterTickets = () => {
    const query = search.value.trim().toLowerCase();
    filterPagedRows(serviceBody, serviceRows, (row) => row.textContent.toLowerCase().includes(query)
      && (!status.value || row.dataset.serviceStatus === status.value));
  };
  search.addEventListener('input', filterTickets);
  status.addEventListener('change', filterTickets);
  filterTickets();
}

function technicianServiceModal(ticket) {
  if (!ticket) return;
  const nextStatuses = ['diagnosing', 'waiting_approval', 'waiting_parts', 'repairing', 'ready'];
  openModal('Periksa dan update servis', `${ticket.ticket_number} · ${ticket.customer_name} · ${ticket.device_name}`, `<div class="notice">Keluhan pelanggan: ${esc(ticket.complaint)}</div><div class="form-grid"><div class="field"><label>Status servis</label><select name="status" required>${nextStatuses.map((status) => `<option value="${status}" ${ticket.status === status ? 'selected' : ''}>${statusText[status]}</option>`).join('')}</select></div><div class="field"><label>Estimasi biaya servis</label><input name="estimated_cost" type="number" min="0" step="1000" value="${Number(ticket.estimated_cost || 0)}" required /></div><div class="field full"><label>Catatan pemeriksaan / progres</label><textarea name="technician_note" rows="4" required>${esc(ticket.technician_note || '')}</textarea></div></div>`, async (form) => {
    checkError(await supabase.rpc('update_customer_service', { _ticket_id: ticket.id, _status: String(form.get('status')), _technician_note: String(form.get('technician_note')).trim(), _estimated_cost: Number(form.get('estimated_cost')) }));
    toast(form.get('status') === 'ready' ? 'Servis selesai. Tiket masuk antrean serah terima dan pembayaran.' : 'Pemeriksaan dan progres servis tersimpan.'); await showPage('service');
  }, 'Simpan progres');
}

async function serviceIntakeModal() {
  const customerResult = await supabase.from('customers').select('id,name,phone,customer_type').eq('organization_id', state.organization.id).order('name');
  if (customerResult.error) return toast(customerResult.error.message, true);
  const customerRows = customerResult.data || [];
  const ticketId = crypto.randomUUID();
  const ticketNumber = 'pending';
  const host = openModal('Terima laptop servis', 'Catat kondisi awal; Admin Pusat atau Kasir cabang menangani pemeriksaan dan tindak lanjut.', `<input type="hidden" name="branch_id" value="${esc(state.branchId)}" /><div class="form-grid"><div class="field full"><label>Pelanggan</label><select name="customer_id" required><option value="__new__">＋ Pelanggan baru · otomatis ditambahkan ke data pelanggan</option>${customerRows.map((customer) => `<option value="${customer.id}">${esc(customer.name)} · ${esc(customer.phone || 'tanpa telepon')} · ${customer.customer_type === 'reseller' ? 'Reseller' : 'End user'}</option>`).join('')}</select></div><div class="field"><label>Nama pelanggan</label><input name="customer_name" required /></div><div class="field"><label>No. telepon / WhatsApp</label><input name="customer_phone" /></div><div class="field"><label>Unit / model</label><input name="device_name" required placeholder="Contoh: Lenovo IdeaPad Slim 3" /></div><div class="field"><label>Nomor seri</label><input name="serial_number" /></div><div class="field full"><label>Keluhan pelanggan</label><textarea name="complaint" required></textarea></div><div class="field"><label>Estimasi awal (Rp)</label><input name="estimated_cost" type="number" min="0" value="0" /></div><div class="field"><label>Foto kondisi awal <span class="required">wajib</span></label><input name="intake_photo" type="file" accept="image/*" capture="environment" required /></div></div>`, async (form) => {
    const file = form.get('intake_photo');
    if (!(file instanceof File) || !file.size) throw new Error('Foto kondisi awal wajib dilampirkan.');
    const compressed = await compressPhoto(file);
    const branchId = String(form.get('branch_id'));
    const path = `${state.organization.id}/${branchId}/${ticketId}/intake.jpg`;
    const upload = await supabase.storage.from('service-evidence').upload(path, compressed, { contentType: 'image/jpeg', upsert: true });
    if (upload.error) throw upload.error;
    try {
      checkError(await supabase.rpc('create_customer_service_ticket', {
        _ticket_id: ticketId,
        _branch_id: branchId,
        _ticket_number: ticketNumber,
        _customer_id: String(form.get('customer_id')) === '__new__' ? null : String(form.get('customer_id')),
        _customer_name: String(form.get('customer_name')).trim(),
        _customer_phone: String(form.get('customer_phone')).trim(),
        _device_name: String(form.get('device_name')).trim(),
        _serial_number: String(form.get('serial_number') || '').trim(),
        _complaint: String(form.get('complaint')).trim(),
        _estimated_cost: Number(form.get('estimated_cost') || 0),
        _assigned_technician_id: null,
        _intake_photo_path: path,
      }));
    }
    catch (error) { await supabase.storage.from('service-evidence').remove([path]); throw error; }
    if (state.page !== 'service' || state.branchId !== branchId) return;
    try {
      const ticket = checkError(await supabase.from('service_tickets').select('*,customers(id,name,phone)')
        .eq('id', ticketId).eq('branch_id', branchId).single());
      toast(`Tiket ${ticket.ticket_number} tersimpan dan terhubung ke data pelanggan.`);
      await showPage('service');
      if (!host.contains(modalForm) || state.page !== 'service' || state.branchId !== branchId) return;
      await showServiceReceipt(ticket, 'intake');
    } catch {
      toast('Tiket sudah tersimpan. Buka Nota laptop masuk dari daftar servis untuk menyiapkan PDF.', true);
    }
  }, 'Simpan tiket');
  const modalForm = host.querySelector('#active-modal');
  const form = modalForm;
  const syncCustomer = () => {
    const customer = customerRows.find((row) => row.id === form.customer_id.value);
    const isNew = form.customer_id.value === '__new__';
    form.customer_name.value = customer?.name || '';
    form.customer_phone.value = customer?.phone || '';
    form.customer_name.readOnly = !isNew;
    form.customer_phone.readOnly = !isNew;
  };
  form.customer_id.addEventListener('change', syncCustomer);
  syncCustomer();
}

async function compressPhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Gunakan foto JPG, PNG, atau WebP.');
  const bitmap = await createImageBitmap(file); const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .82));
}

function serviceCustomerWhatsApp(ticket) {
  const phone = [ticket.customer_phone, ticket.customers?.phone].map((value) => {
    const digits = String(value || '').replace(/\D/g, '');
    return digits.replace(/^0/, '62').replace(/^8/, '628');
  }).find((number) => /^[1-9]\d{7,14}$/.test(number));
  return phone ? `https://wa.me/${phone}` : '';
}

function finishService(ticket) {
  if (!ticket || ticket.status !== 'ready') return;
  const estimate = Number(ticket.estimated_cost || 0);
  const path = `${ticket.organization_id}/${ticket.branch_id}/${ticket.id}/handover-${crypto.randomUUID()}.jpg`;
  let uploadedFile;
  const host = openModal('Serah terima dan pembayaran servis', 'Pembayaran masuk ke kas cabang. Sisa tagihan dicatat sebagai piutang.', `
    <div class="notice"><strong>${esc(ticket.ticket_number)}</strong> · ${esc(ticket.customer_name)} · ${esc(ticket.device_name)}</div>
    <div class="form-grid">
      <div class="field full"><label for="handover-evidence">Foto bukti penyerahan (wajib)</label><input id="handover-evidence" name="handover_photo" type="file" accept="image/jpeg,image/png,image/webp" required /></div>
      <div class="field"><label>Total biaya servis</label><input name="final_cost" type="number" min="0" value="${estimate}" required /></div>
      <div class="field"><label>Dibayar sekarang</label><input name="paid_amount" type="number" min="0" max="${estimate}" value="${estimate}" required /></div>
      <div class="field service-due" hidden><label>Jatuh tempo piutang</label><input name="due_date" type="date" /></div>
    </div>`, async (form) => {
    const file = form.get('handover_photo');
    if (!(file instanceof File) || !file.size) throw new Error('Foto bukti penyerahan wajib dilampirkan.');
    const fileKey = JSON.stringify([file.name, file.size, file.lastModified]);
    if (uploadedFile !== fileKey) {
      const compressed = await compressPhoto(file);
      if (!compressed) throw new Error('Foto bukti penyerahan gagal diproses.');
      checkError(await supabase.storage.from('service-evidence').upload(path, compressed, { contentType: 'image/jpeg', upsert: true }));
      uploadedFile = fileKey;
    }
    checkError(await supabase.rpc('complete_service_handover', {
      _ticket_id: ticket.id,
      _final_cost: Number(form.get('final_cost')),
      _paid_amount: Number(form.get('paid_amount')),
      _due_date: form.get('due_date') || null,
      _handover_photo_path: path
    }));
    toast('Serah terima tersimpan dan masuk laporan cabang.');
    const completedTicket = {
      ...ticket,
      status: 'handed_over',
      final_cost: Number(form.get('final_cost')),
      paid_amount: Number(form.get('paid_amount')),
      due_date: form.get('due_date') || null,
      handover_photo_path: path,
      handed_over_at: new Date().toISOString(),
    };
    const refreshed = await supabase.from('service_tickets').select('*,customers(id,name,phone)').eq('id', ticket.id).maybeSingle();
    const receiptTicket = refreshed.data || completedTicket;
    if (state.page === 'service' && state.branchId === ticket.branch_id) await showPage('service');
    await showServiceReceipt(receiptTicket, 'handover', receiptTicket.technician_name);
  }, 'Simpan serah terima');
  const form = host.querySelector('#active-modal');
  const updateDue = () => {
    form.paid_amount.max = form.final_cost.value;
    const outstanding = Number(form.final_cost.value) > Number(form.paid_amount.value);
    form.querySelector('.service-due').hidden = !outstanding;
    form.due_date.required = outstanding;
  };
  form.final_cost.addEventListener('input', updateDue);
  form.paid_amount.addEventListener('input', updateDue);
  updateDue();
}

async function partsModal(ticketId) {
  const stock = checkError(await supabase.from('stock_items').select('id,product_id,barcode,quantity,products(name,sku,cost_price)').eq('branch_id', state.branchId).eq('status', 'available').gt('quantity', 0));
  const available = stock || [];
  if (!available.length) return toast('Tidak ada stok sparepart tersedia di cabang ini.', true);
  openModal('Pakai sparepart', 'Penggunaan sparepart akan mengurangi stok dan tercatat di tiket servis.', `<div class="form-grid"><div class="field full"><label>Sparepart</label><select name="stock_item_id" data-stock-picker required>${available.map((item) => `<option data-barcode="${esc(item.barcode)}" value="${item.id}">${esc(item.products?.name || 'Produk')} · ${item.quantity} unit · ${esc(item.barcode)}</option>`).join('')}</select></div><div class="field"><label>Jumlah</label><input name="quantity" type="number" value="1" min="1" required /></div></div>`, async (form) => {
    const { error } = await supabase.rpc('use_service_part', { _ticket_id: ticketId, _stock_item_id: form.get('stock_item_id'), _quantity: Number(form.get('quantity')) });
    if (error) throw error; toast('Sparepart dicatat dan stok diperbarui.'); await showPage('service');
  }, 'Catat sparepart');
}

async function printWarrantyQr(item) {
  const printable = window.open('', '_blank', 'width=540,height=650');
  if (!printable) return toast('Izinkan pop-up untuk mencetak QR garansi.', true);
  try {
    const { default: QRCode } = await import('qrcode');
    const svg = await QRCode.toString(item.warranty_code, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, width: 220 });
    const sold = item.sale_items?.[0]?.sales;
    printable.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>QR Garansi ${esc(item.warranty_code)}</title><style>*{box-sizing:border-box}body{margin:0;padding:24px;font:14px Arial;color:#17271e}.card{width:340px;margin:0 auto;padding:22px;border:1px solid #b8c9b9;text-align:center}.card h1{margin:0 0 5px;font-size:18px}.card p{margin:5px 0;color:#53665a}.qr{width:190px;height:190px;margin:14px auto}.qr svg{width:100%;height:100%}.code{margin:10px 0;font:bold 18px monospace;letter-spacing:1px}.note{font-size:11px;color:#68786c}button{border:1px solid #175b39;border-radius:0;padding:10px 16px;background:#0d5a37;color:white;font-weight:bold;cursor:pointer}@media print{body{padding:0}.card{border:0}button{display:none}}</style></head><body><article class="card"><h1>DIGITAL LAPTOP JOMBANG</h1><p>Kartu garansi internal toko</p><div class="qr">${svg}</div><div class="code">${esc(item.warranty_code)}</div><p><b>${esc(item.products?.name || 'Laptop')}</b></p><p>${esc([item.products?.brand,item.products?.model].filter(Boolean).join(' · '))}</p><p>Serial: ${esc(item.serial_number || '—')}</p><p>Garansi sampai: ${item.warranty_until ? new Date(`${item.warranty_until}T00:00:00`).toLocaleDateString('id-ID') : '—'}</p>${sold ? `<p>No. nota: ${esc(sold.receipt_number || '—')}</p>` : ''}<p class="note">QR hanya untuk dipindai staf melalui menu Garansi Digi-Laptop.</p><button onclick="window.print()">Cetak QR garansi</button></article></body></html>`);
    printable.document.close();
  } catch (error) { printable.close(); toast(error.message || 'QR garansi gagal dibuat.', true); }
}

async function warrantyPage(page) {
  const [claims, units] = await Promise.all([
    fetchAllRows(supabase.from('warranty_claims').select('id,claim_number,customer_name,customer_phone,customer_email,issue,status,staff_note,created_at,stock_items(barcode,serial_number,products(name))').order('created_at',{ascending:false})),
    fetchAllRows(supabase.from('stock_items').select('id,warranty_code,barcode,supplier_barcode,serial_number,status,warranty_until,products(name,brand,model,category),sale_items(quantity,sales(receipt_number,customer_name,created_at))').eq('branch_id',state.branchId).eq('status','sold').not('warranty_code','is',null).order('warranty_until',{ascending:false})),
  ]);
  if (!page.isConnected) return;
  page.innerHTML=`${header('Garansi QR unit terjual','Garansi dicek staf toko memakai QR khusus yang dibuat setelah unit bergaransi terjual. Barcode stok tidak berlaku untuk pengecekan garansi.')}<div class="warranty-overview"><section class="panel"><div class="panel-head"><div><div class="panel-title">Cek garansi dengan QR</div><div class="panel-sub">Pindai QR garansi atau masukkan kode DLW. Barcode stok dan serial hanya identitas inventaris.</div></div></div><form id="warranty-form"><div class="field"><label>Kode QR garansi</label><input name="code" autocomplete="off" placeholder="DLW-…" required /></div><div class="modal-actions"><button class="btn" type="button" id="scan-code">▧ Pindai QR garansi</button><button class="btn primary" type="submit">Cek garansi</button></div></form><div id="warranty-result"></div><div id="scanner"></div></section>
    <section class="panel warranty-claim-action"><div class="panel-title">Klaim pelanggan</div>
      <p class="panel-sub">Catat keluhan untuk unit yang masih bergaransi.</p>
      <button type="button" class="btn primary" id="open-warranty-claim">+ Klaim garansi</button>
    </section></div><div class="warranty-side warranty-history"><section class="panel table-panel"><div class="panel-head"><div><div class="panel-title">QR garansi unit terjual</div><div class="panel-sub">${units.length} unit bergaransi tercatat di ${esc(branchName(state.branchId))}. QR berbeda dari barcode stok.</div></div></div><div class="table-wrap"><table class="warranty-history-table" role="table"><thead><tr><th>UNIT / KODE QR</th><th>PELANGGAN / NOTA</th><th>BERLAKU SAMPAI</th><th>STATUS</th><th></th></tr></thead><tbody>${units.map(item=>{const sale=item.sale_items?.[0]?.sales,expired=item.warranty_until&&new Date(`${item.warranty_until}T23:59:59`)<new Date();return `<tr><td data-label="Unit / kode QR" class="product-name">${esc(item.products?.name||'Laptop')}<div class="field-hint">QR ${esc(item.warranty_code)} · serial ${esc(item.serial_number||'—')}</div></td><td data-label="Pelanggan / nota">${esc(sale?.customer_name||'—')}<div class="field-hint">${esc(sale?.receipt_number||'')}</div></td><td data-label="Berlaku sampai">${item.warranty_until?new Date(`${item.warranty_until}T00:00:00`).toLocaleDateString('id-ID'):'—'}</td><td data-label="Status"><span class="pill ${expired?'warn':''}">${expired?'Berakhir':'Aktif'}</span></td><td data-label="Aksi"><button class="small-btn" data-print-warranty-qr="${esc(item.id)}">Cetak QR</button></td></tr>`}).join('')||'<tr class="warranty-empty"><td colspan="5"><div class="empty"><b>Belum ada QR garansi</b>Kode dan QR dibuat otomatis ketika laptop bergaransi berhasil terjual.</div></td></tr>'}</tbody></table></div></section><section class="panel table-panel"><div class="panel-head"><div><div class="panel-title">Klaim garansi</div><div class="panel-sub">Kelola status dan catatan klaim yang dicatat staf toko.</div></div></div><div class="table-wrap"><table class="warranty-history-table" role="table"><thead><tr><th>KLAIM / UNIT</th><th>PELANGGAN</th><th>KELUHAN</th><th>STATUS</th><th></th></tr></thead><tbody>${claims.map(claim=>`<tr><td data-label="Klaim / unit" class="product-name">${esc(claim.claim_number)}<div class="field-hint">${esc(claim.stock_items?.products?.name||'')}</div></td><td data-label="Pelanggan">${esc(claim.customer_name)}<div class="field-hint">${esc(claim.customer_phone)}</div></td><td data-label="Keluhan">${esc(claim.issue)}</td><td data-label="Status"><span class="pill ${claim.status==='rejected'?'warn':claim.status==='resolved'?'':'gray'}">${({submitted:'Diajukan',reviewing:'Ditinjau',approved:'Disetujui',rejected:'Ditolak',resolved:'Selesai'})[claim.status]||claim.status}</span></td><td data-label="Aksi"><button class="small-btn" data-claim-detail="${claim.id}">Kelola</button></td></tr>`).join('')||'<tr class="warranty-empty"><td colspan="5"><div class="empty">Belum ada klaim garansi.</div></td></tr>'}</tbody></table></div></section></div>`;
  const lookupForm = page.querySelector('#warranty-form');
  const openClaim = (item) => {
    const code = lookupForm.elements.code.value.trim().toUpperCase();
    const customer = item?.warranty_code === code ? item.sale_items?.[0]?.sales?.customer_name : '';
    openModal('Klaim garansi', 'Catat keluhan untuk unit yang masih bergaransi.', `
      <div class="form-grid">
        <div class="field full"><label for="claim-code">Kode QR garansi</label><input id="claim-code" name="code" value="${esc(code)}" placeholder="DLW-..." required /></div>
        <div class="field"><label for="claim-name">Nama pelanggan</label><input id="claim-name" name="customer_name" value="${esc(customer || '')}" required /></div>
        <div class="field"><label for="claim-phone">Nomor telepon</label><input id="claim-phone" name="customer_phone" type="tel" required /></div>
        <div class="field"><label for="claim-email">Email (opsional)</label><input id="claim-email" name="customer_email" type="email" /></div>
        <div class="field full"><label for="claim-issue">Keluhan</label><textarea id="claim-issue" name="issue" rows="3" minlength="10" maxlength="1200" required></textarea></div>
      </div>`, async (form) => {
        const claim = checkError(await supabase.rpc('submit_warranty_claim', {
          _code: String(form.get('code')).trim().toUpperCase(),
          _customer_name: String(form.get('customer_name')).trim(),
          _customer_phone: String(form.get('customer_phone')).trim(),
          _customer_email: String(form.get('customer_email')).trim(),
          _issue: String(form.get('issue')).trim(),
        }));
        toast(`Klaim garansi tersimpan · ${claim}`);
        if (state.page === 'warranty') await showPage('warranty');
      }, 'Simpan klaim');
  };
  let checkedUnit = null;
  page.querySelector('#open-warranty-claim').addEventListener('click', () => openClaim(checkedUnit));
  const findWarrantyUnit = async (rawCode, target) => {
    const code=String(rawCode||'').trim().toUpperCase();
    target.innerHTML='<div class="empty">Mencari data garansi…</div>';
    if(!/^DLW-[a-zA-Z0-9_-]{8,80}$/.test(code)){target.innerHTML='<div class="notice error">Kode tidak valid. Gunakan QR garansi/kode yang diawali DLW-; barcode stok tidak bisa dipakai untuk cek garansi.</div>';return null}
    const result=await supabase.from('stock_items').select('id,warranty_code,barcode,supplier_barcode,serial_number,status,warranty_until,products(name,brand,model),sale_items(quantity,sales(receipt_number,customer_name,created_at))').eq('organization_id',state.organization.id).eq('warranty_code',code).maybeSingle();
    if(result.error){target.innerHTML=`<div class="notice error">${esc(result.error.message)}</div>`;return null}
    const item=result.data;
    if(!item){target.innerHTML='<div class="notice error">Unit dengan kode tersebut tidak ditemukan.</div>';return null}
    const sale=item.sale_items?.[0]?.sales, expired=item.warranty_until&&new Date(`${item.warranty_until}T23:59:59`)<new Date(), covered=item.status==='sold'&&item.warranty_until&&!expired;
    target.innerHTML=`<div class="warranty-result"><span class="pill ${covered?'':item.status==='sold'?'warn':'gray'}">${item.status!=='sold'?'Belum terjual':!item.warranty_until?'Tidak ada garansi':expired?'Garansi berakhir':'Garansi aktif'}</span><h3>${esc(item.products?.name||'Produk')}</h3><p>${esc([item.products?.brand,item.products?.model].filter(Boolean).join(' · '))}</p><dl><dt>Kode QR garansi</dt><dd>${esc(item.warranty_code||'Belum dibuat')}</dd><dt>Nomor seri unit</dt><dd>${esc(item.serial_number||'—')}</dd><dt>Garansi sampai</dt><dd>${item.warranty_until?new Date(`${item.warranty_until}T00:00:00`).toLocaleDateString('id-ID'):'Tidak ada garansi'}</dd>${sale?`<dt>Pelanggan / nota</dt><dd>${esc(sale.customer_name||'—')} · ${esc(sale.receipt_number||'')}</dd><dt>Tanggal penjualan</dt><dd>${new Date(sale.created_at).toLocaleDateString('id-ID')}</dd>`:''}</dl>${item.warranty_code?'<button class="small-btn" type="button" data-print-lookup-qr>Cetak QR garansi</button>':''}</div>`;
    target.querySelector('[data-print-lookup-qr]')?.addEventListener('click',()=>printWarrantyQr(item));
    return item;
  };
  lookupForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = lookupForm.elements.code.value;
    checkedUnit = await findWarrantyUnit(code, page.querySelector('#warranty-result'));
  });
  page.querySelector('#scan-code').addEventListener('click',()=>startScanner(page.querySelector('#scanner'),page.querySelector('#warranty-form [name="code"]'),['qr_code']));
  page.querySelectorAll('[data-print-warranty-qr]').forEach(btn=>btn.addEventListener('click',()=>{const item=units.find(row=>row.id===btn.dataset.printWarrantyQr);if(item)printWarrantyQr(item)}));
  page.querySelectorAll('[data-claim-detail]').forEach(btn=>btn.addEventListener('click',()=>{const claim=claims.find(c=>c.id===btn.dataset.claimDetail);openModal(`Kelola klaim ${claim.claim_number}`,'Catatan dan status hanya terlihat oleh tim toko.',`<div class="notice">${esc(claim.customer_name)} · ${esc(claim.customer_phone)}<br/>${esc(claim.issue)}</div><div class="form-grid"><div class="field"><label>Status klaim</label><select name="status">${[['submitted','Diajukan'],['reviewing','Ditinjau'],['approved','Disetujui'],['rejected','Ditolak'],['resolved','Selesai']].map(([v,l])=>`<option value="${v}" ${claim.status===v?'selected':''}>${l}</option>`).join('')}</select></div><div class="field full"><label>Catatan tim</label><textarea name="staff_note" rows="3">${esc(claim.staff_note||'')}</textarea></div></div>`,async form=>{checkError(await supabase.from('warranty_claims').update({status:form.get('status'),staff_note:String(form.get('staff_note')).trim(),updated_at:new Date().toISOString()}).eq('id',claim.id));await showPage('warranty')},'Simpan status')}));
}

async function startScanner(host, input, formats = ['code_128', 'ean_13', 'ean_8', 'code_39', 'upc_a', 'upc_e', 'qr_code'], onDetected = () => input.form?.requestSubmit()) {
  try {
    const { startCameraScanner } = await import('./barcode-scanner.js');
    await startCameraScanner(host, input, formats, onDetected, toast);
  } catch (error) { toast(error.message || 'Pemindai belum bisa dimuat. Coba lagi atau ketik kode manual.', true); }
}

async function openStockByBarcode(code) {
  const branchId=state.branchId,organizationId=state.organization.id;
  try {
    const unit=checkError(await supabase.from('stock_items').select('id').eq('organization_id',organizationId).eq('branch_id',branchId).eq('barcode',code).maybeSingle());
    if(state.branchId!==branchId || state.organization.id!==organizationId)return;
    if(!unit)return toast('Unit tidak ditemukan di cabang yang sedang dibuka. Periksa kode pada label.',true);
    await openQcUnitDetail(unit.id);
  } catch(error){toast(error.message || 'Unit belum dapat dicari. Coba lagi.',true);}
}

function compactMobileControls(page) {
  if (!window.matchMedia('(max-width: 740px)').matches) return;
  page.querySelectorAll('.inventory-controls').forEach(controls=>{
    if(controls.querySelector('.mobile-filter-drawer'))return;
    const filters=[...controls.children].filter(element=>element.matches('select,input[type="number"]'));
    if(filters.length<4)return;
    const drawer=document.createElement('details');drawer.className='mobile-filter-drawer';
    const summary=document.createElement('summary');summary.textContent='Filter produk';
    const fields=document.createElement('div');fields.className='mobile-filter-fields';
    const defaults=new Map(filters.map(field=>[field,field.tagName==='SELECT' ? [...field.options].find(option=>option.defaultSelected)?.value || field.options[0]?.value : field.defaultValue]));
    filters.forEach(field=>{
      const label=document.createElement('label');
      const text=document.createElement('span');text.textContent=field.getAttribute('aria-label') || field.placeholder || field.options?.[0]?.textContent || 'Filter';
      label.append(text,field);fields.append(label);
    });
    const update=()=>{const count=filters.filter(field=>field.value!==String(defaults.get(field) ?? '')).length;summary.textContent='Filter produk'+(count?' · '+count+' aktif':'');};
    drawer.append(summary,fields);controls.append(drawer);drawer.addEventListener('input',update);drawer.addEventListener('change',update);update();
  });
  page.querySelectorAll('input[data-camera-bound="1"]').forEach(input=>{
    const button=input.nextElementSibling;
    if(!button?.matches('button') || input.closest('.mobile-scan-controls'))return;
    const row=document.createElement('div');row.className='mobile-scan-controls';
    input.before(row);row.append(input,button);
  });
}

function bindPageBarcodeSearch(page) {
  const picker=page.querySelector('select[data-stock-picker]');
  if(picker && !page.querySelector('#part-picker-search')){
    picker.closest('.field').insertAdjacentHTML('beforebegin','<div class="field full"><label>Scan barcode / QR sparepart</label><input type="search" id="part-picker-search" placeholder="Kode barcode lot sparepart" autocomplete="off" /><small class="field-hint" data-part-picker-status>Scan hanya memilih lot. Stok berkurang setelah Catat pemakaian.</small></div>');
    const search=page.querySelector('#part-picker-search'),hint=page.querySelector('[data-part-picker-status]');
    search.addEventListener('input',()=>{
      const code=search.value.trim().toUpperCase();if(!code)return;
      const option=[...picker.options].find(item=>item.dataset.barcode?.toUpperCase()===code);
      picker.value=option?.value || '';
      hint.textContent=option ? 'Dipilih: '+option.textContent : 'Kode tidak ditemukan di daftar sparepart tersedia pada cabang ini.';
      picker.dispatchEvent(new Event('change',{bubbles:true}));
    });
  }
  for (const id of ['finder-search','central-unit-search','tech-unit-search','qc-result-search','parts-stock-search','inventory-search','sale-product-search','transfer-unit-search','unit-search','intake-search','handover-search','batch-unit-search','inventory-archive-search','part-picker-search','part-master-search']) {
    const input = page.querySelector('#' + id);
    if (!input || input.dataset.cameraBound) continue;
    input.dataset.cameraBound = '1';
    const button = document.createElement('button');button.type = 'button';button.className = 'btn';button.textContent = 'Scan barcode';
    button.setAttribute('aria-label', 'Cari barang dengan kamera barcode');
    input.insertAdjacentElement('afterend', button);
    const host = document.createElement('div');host.className='barcode-search-preview';
    const panel = input.closest('.panel');
    (panel?.querySelector('.panel-head') || input.parentElement).insertAdjacentElement('afterend',host);
    button.addEventListener('click',()=>startScanner(host,input,['code_128'],async()=>{
      const filters = id==='inventory-search' ? {'inventory-category':'all','inventory-brand':'all','inventory-stock':'branch','inventory-min-price':'','inventory-max-price':''}
        : id==='unit-search' ? {'unit-status-filter':'all'}
        : id==='qc-result-search' ? {'qc-result-status':''}
        : id==='batch-unit-search' ? {'batch-unit-status':''} : {};
      for(const [filterId,value] of Object.entries(filters)){
        const filter=page.querySelector('#'+filterId);
        if(filter){filter.value=value;filter.dispatchEvent(new Event(filter.tagName==='SELECT'?'change':'input',{bubbles:true}));}
      }
      input.dispatchEvent(new Event('input',{bubbles:true}));
      if(id==='central-unit-search')return openStockByBarcode(input.value.trim());
      if(id==='tech-unit-search'){
        const branchId=state.branchId,pageName=state.page,code=input.value.trim();
        const unit=checkError(await supabase.from('stock_items').select('id,branch_id,status').eq('organization_id',state.organization.id).eq('branch_id',branchId).eq('barcode',code).maybeSingle());
        if(!input.isConnected || state.branchId!==branchId || state.page!==pageName)return;
        if(!unit)return toast('Unit tidak ditemukan di cabang yang sedang dibuka. Periksa kode pada label.',true);
        const tab = ['waiting_parts','repair_needed','repairing'].includes(unit.status) ? 'qc_service' : 'qc_new';
        const next = canAdminQc() && ['pending_qc','waiting_parts','repair_needed','repairing','awaiting_qc_handover'].includes(unit.status) ? 'qc_workflow' : null;
        if(next && rolePages().includes(next)){
          if(next!==pageName || state.qcWorkflowTab!==tab){
            state.qcWorkflowTab=tab;
            await showPage(next);
            if(state.branchId!==branchId || state.page!==next)return;
          }
          const search=document.querySelector('#tech-unit-search');
          if(search){search.value=code;search.dispatchEvent(new Event('input',{bubbles:true}));}
          toast('Unit ditemukan di halaman '+pageLabel(next)+'.');
        } else await openQcUnitDetail(unit.id);
      }
    }));
  }
}

function bindRecordPages(table, rows, pageSize = 8) {
  if (rows.length <= pageSize) return;
  let current = 0;
  const pages = Math.ceil(rows.length / pageSize);
  const controls = document.createElement('nav');
  controls.className = 'finance-table-pages';
  controls.setAttribute('aria-label', 'Halaman rincian');
  controls.innerHTML = '<button type="button" class="small-btn">Sebelumnya</button><span role="status"></span><button type="button" class="small-btn">Berikutnya</button>';
  const [previous, next] = controls.querySelectorAll('button');
  const render = () => {
    rows.forEach((row, index) => { row.hidden = Math.floor(index / pageSize) !== current; });
    controls.querySelector('span').textContent = `Halaman ${current + 1} dari ${pages}`;
    previous.disabled = current === 0;
    next.disabled = current === pages - 1;
  };
  previous.addEventListener('click', () => { current--; render(); });
  next.addEventListener('click', () => { current++; render(); });
  table.after(controls);
  render();
}

function financeSummaryCard(key, label, amount, detail) {
  return `<button type="button" class="card unit-summary-button finance-summary-card" data-finance-metric="${key}">
    <span class="card-label">${label}<span aria-hidden="true">&rarr;</span></span>
    <span class="card-value">${amount}</span><span class="card-sub">${detail}</span>
  </button>`;
}

function activityDateFilterMarkup() {
  return `<div class="activity-date-filter" data-activity-filter>
    <span class="activity-date-filter-label">Lihat proses:</span>
    <div class="activity-date-presets" role="group" aria-label="Filter tanggal proses">
      <button type="button" class="small-btn primary" data-activity-range="today">Hari ini</button>
      <button type="button" class="small-btn" data-activity-range="yesterday">Kemarin</button>
      <button type="button" class="small-btn" data-activity-range="week">Minggu ini</button>
      <button type="button" class="small-btn" data-activity-range="month">Bulan ini</button>
      <button type="button" class="small-btn" data-activity-range="custom">Pilih tanggal</button>
    </div>
    <div class="activity-date-custom" data-activity-custom hidden>
      <label>Dari <input type="date" data-activity-from /></label>
      <label>Sampai <input type="date" data-activity-to /></label>
    </div>
    <span class="field-hint" data-activity-range-label>Hari ini</span>
  </div>`;
}

function jakartaDateKey(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Jakarta'}).format(date);
}

function shiftDateKey(key, days) {
  const [year,month,day]=key.split('-').map(Number);
  const date=new Date(Date.UTC(year,month-1,day+days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;
}

function activityDateMatches(range, value, from, to) {
  const key=jakartaDateKey(value);
  if(!key)return false;
  const today=jakartaDateKey(new Date());
  if(range==='today')return key===today;
  if(range==='yesterday')return key===shiftDateKey(today,-1);
  if(range==='week'){
    const [year,month,day]=today.split('-').map(Number), weekday=new Date(Date.UTC(year,month-1,day)).getUTCDay();
    const mondayOffset=weekday===0?-6:1-weekday;
    return key>=shiftDateKey(today,mondayOffset) && key<=today;
  }
  if(range==='month')return key>=`${today.slice(0,7)}-01` && key<=today;
  const start=from || to, end=to || from;
  return Boolean(start && end && key>=start && key<=end);
}

function bindActivityDateFilter(page, onChange) {
  const filter=page.querySelector('[data-activity-filter]');
  if(!filter)return;
  const buttons=[...filter.querySelectorAll('[data-activity-range]')];
  const custom=filter.querySelector('[data-activity-custom]');
  const from=filter.querySelector('[data-activity-from]'),to=filter.querySelector('[data-activity-to]');
  const label=filter.querySelector('[data-activity-range-label]');
  const today=jakartaDateKey(new Date());
  from.value=today;to.value=today;
  let range='today';
  const render=()=>{
    buttons.forEach(button=>button.classList.toggle('primary',button.dataset.activityRange===range));
    custom.hidden=range!=='custom';
    label.textContent=range==='today'?'Hari ini':range==='yesterday'?'Kemarin':range==='week'?'Minggu ini':range==='month'?'Bulan ini':`${from.value || '…'} – ${to.value || from.value || '…'}`;
    onChange(value=>activityDateMatches(range,value,from.value,to.value));
  };
  buttons.forEach(button=>button.addEventListener('click',()=>{range=button.dataset.activityRange;render();}));
  from.addEventListener('change',()=>{range='custom';render();});
  to.addEventListener('change',()=>{range='custom';render();});
  render();
}

function filterPagedRows(body, rows, predicate, emptyRow) {
  const wrap = body.closest('.table-wrap');
  const previousControls = wrap.nextElementSibling;
  if (previousControls?.matches('.finance-table-pages')) previousControls.remove();
  const matches = rows.filter(predicate);
  const visible = new Set(matches);
  rows.forEach((row) => { row.hidden = !visible.has(row); });
  if (emptyRow) emptyRow.hidden = matches.length > 0;
  bindRecordPages(wrap, matches);
}

async function fetchReportStockValue(organizationId, branchId) {
  return checkError(await supabase.rpc('report_stock_value', {
    _organization_id: organizationId, _branch_id: branchId === 'all' ? null : branchId,
  }));
}

function stockValueReportEntries(value) {
  return [
    ['Total stok tersisa', `${value.units.toLocaleString('id-ID')} unit`, `${value.readyUnits.toLocaleString('id-ID')} siap jual/kirim · ${(value.units - value.readyUnits - value.transitUnits).toLocaleString('id-ID')} belum siap jual · ${value.transitUnits.toLocaleString('id-ID')} dalam mutasi`],
    ['Total modal tercatat', money(value.cost), value.missingCost ? `${value.missingCost.toLocaleString('id-ID')} unit tanpa data modal` : `Modal beli ${money(value.purchaseCost ?? value.cost)} · repair melekat ${money(value.repairCost || 0)}`],
    ['Estimasi nilai jual stok', money(value.retail), `${value.readyUnits.toLocaleString('id-ID')} unit siap jual atau siap kirim${value.missingPrice ? ` · ${value.missingPrice.toLocaleString('id-ID')} unit tanpa harga jual` : ''}`],
  ];
}

const stockValueReportNote = 'Total fisik dan modal mencakup unit yang masih QC/repair; stok siap jual hanya unit yang lolos QC dan sudah diterima fisik oleh Admin Pusat. Modal mencakup harga perolehan serta sparepart/jasa repair yang melekat pada unit, tanpa menghitung ulang biaya kas. Estimasi memakai harga eceran setelah promo untuk unit siap jual atau siap kirim. Unit dalam perjalanan dihitung di cabang asal.';

function monthKeyInJakarta(value = new Date()) {
  return jakartaDateKey(value).slice(0, 7);
}

function investmentSummaryMarkup(month, branchLabel, investor = false) {
  return `<section class="panel investment-summary-panel" aria-labelledby="investment-summary-title">
    <div class="investment-summary-heading"><div><span class="eyebrow">RINGKASAN KEUANGAN</span><h2 id="investment-summary-title">Penjualan, aset &amp; keuntungan</h2>
      <p>${investor ? `Ringkasan khusus ${esc(branchLabel)}. Data bersifat baca saja.` : `Pantau kinerja cabang dan aset laptop untuk ${esc(branchLabel)}.`} Aset menunjukkan posisi stok saat ini; hasil jual mengikuti bulan yang dipilih.</p></div>
      <label class="investment-month-filter">Bulan laporan <input type="month" data-investment-month value="${esc(month)}" /></label></div>
    <div data-investment-report-content aria-live="polite"><div class="empty">Memuat ringkasan laporan…</div></div>
  </section>`;
}

async function fetchInvestmentSummary(month, branchId) {
  const [year, monthNumber] = month.split('-').map(Number);
  if (!year || monthNumber < 1 || monthNumber > 12) throw new Error('Pilih bulan laporan yang valid.');
  return checkError(await supabase.rpc('investor_owner_financial_summary', {
    _organization_id: state.organization.id,
    _branch_id: branchId === 'all' ? null : branchId,
    _month: `${month}-01`,
  }));
}

function renderInvestmentSummary(container, summary, branchLabel) {
  const value = summary.stock;
  const costDetail = value.missingCost ? `${value.missingCost.toLocaleString('id-ID')} unit belum memiliki modal` : `Modal beli + biaya repair melekat · ${value.units.toLocaleString('id-ID')} unit tersisa`;
  const priceDetail = `${value.readyUnits.toLocaleString('id-ID')} unit siap jual/mutasi${value.missingPrice ? ` · ${value.missingPrice.toLocaleString('id-ID')} tanpa harga jual` : ''}`;
  const period = new Date(`${summary.month}-01T00:00:00+07:00`).toLocaleDateString('id-ID', { month:'long', year:'numeric', timeZone:'Asia/Jakarta' });
  container.innerHTML = `<div class="investment-period-caption">${esc(period)} · ${esc(branchLabel)} · ${summary.returns} retur/tukar pada bulan ini</div>
    <div class="investment-metrics-grid">
      <article class="investment-stat investment-stat-assets"><span>Aset harga dasar laptop</span><b>${money(value.cost)}</b><small>${esc(costDetail)}</small></article>
      <article class="investment-stat investment-stat-retail"><span>Aset harga jual laptop</span><b>${money(value.retail)}</b><small>${esc(priceDetail)}</small></article>
      <article class="investment-stat investment-stat-units"><span>Laptop terjual</span><b>${summary.soldUnits.toLocaleString('id-ID')} <small>unit</small></b><small>Jumlah unit pada nota penjualan bulan ini</small></article>
      <article class="investment-stat investment-stat-profit"><span>Keuntungan jual laptop</span><b>${money(summary.laptopProfit)}</b><small>Omzet − modal unit + dampak retur/tukar</small></article>
    </div>
    <div class="investment-net-row"><div class="investment-expenses"><h3>Pengeluaran bulan ini</h3>
      <div><span>Gaji pokok karyawan</span><b>${money(summary.salary)}</b></div>
      <div><span>Bonus penjualan</span><b>${money(summary.bonus)}</b></div>
      <div><span>Pengeluaran lainnya</span><b>${money(summary.otherExpenses)}</b></div>
    </div><div class="investment-net-card"><span>Keuntungan bersih</span><b>${money(summary.netProfit)}</b><small>Keuntungan jual laptop − seluruh pengeluaran di atas</small></div></div>
    <details class="investment-calculation"><summary>Cara membaca angka</summary><p>Modal laptop mencakup harga beli dan biaya sparepart/jasa repair yang melekat pada unit. Pembelian stok tidak dihitung lagi sebagai pengeluaran, supaya modal tidak terpotong dua kali. Keuntungan laptop dihitung dari omzet dikurangi HPP, lalu disesuaikan retur/tukar. Saat refund, yang mengurangi keuntungan hanya margin laptop pada bulan refund, bukan harga jual penuh. Bonus mencakup bonus manual dan komisi penjualan yang tercatat pada nota.</p></details>`;
}

async function investorReportsPage(page) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : monthKeyInJakarta();
  const branchId = state.profile.branch_id;
  const branchLabel = branchId ? branchName(branchId) : 'Cabang belum ditentukan';
  page.innerHTML = `${header('Laporan Investor', 'Ringkasan aset, laptop terjual, dan keuntungan untuk cabang yang ditetapkan. Tampilan baca saja.', '')}
    ${investmentSummaryMarkup(month, branchLabel, true)}`;
  page.querySelector('[data-investment-month]').addEventListener('change', event => {
    const pickedMonth = event.target.value || monthKeyInJakarta();
    location.hash = `reports?month=${encodeURIComponent(pickedMonth)}`;
    showPage('reports');
  });
  const content = page.querySelector('[data-investment-report-content]');
  if (!branchId) { content.innerHTML = '<div class="empty">Akun Investor belum ditetapkan ke cabang. Minta Pemilik mengatur cabang akun ini.</div>'; return; }
  try {
    const summary = await fetchInvestmentSummary(month, branchId);
    if (content.isConnected && state.profile.role === 'investor' && state.profile.branch_id === branchId) renderInvestmentSummary(content, summary, branchLabel);
  } catch (error) {
    if (content.isConnected) content.innerHTML = `<div class="empty">Ringkasan belum dapat dimuat. ${esc(error.message || 'Periksa koneksi dan akses laporan.')}</div>`;
  }
}

async function reportsPage(page) {
  if (state.profile.role === 'investor') return investorReportsPage(page);
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const summaryMonth = /^\d{4}-\d{2}$/.test(params.get('summaryMonth') || '') ? params.get('summaryMonth') : monthKeyInJakarta();
  const range = state.profile.role === 'operator' ? 'daily' : params.get('range') || 'daily';
  const requestedBranch = params.get('branch') || state.reportBranch || (isCentralAdmin() ? state.branchId : 'all');
  state.reportBranch = canSelectBranches() && state.branches.some((branch) => branch.id === requestedBranch) ? requestedBranch : 'all';
  const reportBranchId = state.reportBranch;
  const start = new Date();
  if (range === 'daily') { start.setDate(start.getDate() - 6); start.setHours(0,0,0,0); }
  else if (range === 'weekly') { start.setDate(start.getDate() - 55); start.setHours(0,0,0,0); }
  else if (range === 'monthly') { start.setMonth(start.getMonth() - 11, 1); start.setHours(0,0,0,0); }
  else { start.setFullYear(start.getFullYear() - 4, 0, 1); start.setHours(0,0,0,0); }

  let salesQuery = supabase.from('sales').select('id,branch_id,receipt_number,customer_name,purchase_note,total,discount_amount,referral_source,referral_note,paid_amount,payment_method,created_at,branches(name),sale_commissions(mediator_name,amount,settlement_method),sale_items(quantity,unit_price,line_total,product_name,products(name,cost_price),stock_items(barcode,acquisition_cost,stock_repairs(status,labor_cost,stock_repair_parts(cost))))').gte('created_at', start.toISOString()).order('created_at', { ascending: false });
  let cashQuery = supabase.from('cash_transactions').select('id,branch_id,direction,category,amount,description,source_type,created_at,branches(name)').gte('created_at', start.toISOString()).order('created_at', { ascending: false });
  let returnsQuery = supabase.from('sale_returns').select('id,branch_id,sale_id,sale_item_id,return_number,mode,disposition,reason,original_amount,original_cost,replacement_product_name,replacement_barcode,replacement_price,replacement_cost,created_at,branches(name),sales!inner(receipt_number,referral_source,referral_note,created_at),sale_items(product_name,stock_items(barcode))').gte('created_at', start.toISOString()).order('created_at', { ascending: false });
  let serviceQuery = supabase.from('service_tickets').select('id,branch_id,ticket_number,customer_name,final_cost,handed_over_at,branches(name),service_parts(cost)').eq('status','handed_over').gte('handed_over_at', start.toISOString()).order('handed_over_at', { ascending: false });
  if (canSelectBranches() && state.reportBranch && state.reportBranch !== 'all') {
    salesQuery = salesQuery.eq('branch_id', state.reportBranch); cashQuery = cashQuery.eq('branch_id', state.reportBranch); serviceQuery = serviceQuery.eq('branch_id', state.reportBranch); returnsQuery = returnsQuery.eq('branch_id', state.reportBranch);
  } else if (!canSelectBranches()) {
    salesQuery = salesQuery.eq('branch_id', state.profile.branch_id); cashQuery = cashQuery.eq('branch_id', state.profile.branch_id); serviceQuery = serviceQuery.eq('branch_id', state.profile.branch_id); returnsQuery = returnsQuery.eq('branch_id', state.profile.branch_id);
  }
  const [sales, cash, services, saleReturns] = await Promise.all([fetchAllRows(salesQuery), fetchAllRows(cashQuery), fetchAllRows(serviceQuery), fetchAllRows(returnsQuery)]);
  if (!page.isConnected || state.reportBranch !== reportBranchId) return;
  let estimatedCostLines = 0, missingCostLines = 0;
  const saleRows = sales.map((sale) => {
    let cost = 0;
    for (const line of sale.sale_items || []) {
      const stock = line.stock_items;
      const unitCost = Number(stock?.acquisition_cost || 0) || Number(line.products?.cost_price || 0);
      if (Number(stock?.acquisition_cost || 0) <= 0 && unitCost > 0) estimatedCostLines++;
      if (unitCost <= 0) missingCostLines++;
      const repairCost = (stock?.stock_repairs || []).filter(repair => repair.status === 'completed').reduce((sum,repair) => sum + Number(repair.labor_cost || 0) + (repair.stock_repair_parts || []).reduce((partSum,part) => partSum + Number(part.cost || 0),0),0);
      cost += unitCost * Number(line.quantity || 0) + repairCost;
    }
    const commission = sale.sale_commissions;
    const commissionAmount = Number(commission?.amount || 0);
    return { commission, commissionAmount, referralSource:sale.referral_source, referralNote:sale.referral_note, id:sale.id, branch_id:sale.branch_id, branch:sale.branches?.name, date:sale.created_at, kind:'Penjualan produk', label:sale.receipt_number, value:Number(sale.total), discount:Number(sale.discount_amount || 0), cost, profitImpact:Number(sale.total)-cost-commissionAmount, direction:'income' };
  });
  const serviceRows = services.map((ticket) => {
    const cost = (ticket.service_parts || []).reduce((sum,part) => sum + Number(part.cost || 0),0);
    return { id:ticket.id, branch_id:ticket.branch_id, branch:ticket.branches?.name, date:ticket.handed_over_at, kind:'Servis selesai', label:ticket.ticket_number, value:Number(ticket.final_cost || 0), cost, profitImpact:Number(ticket.final_cost || 0)-cost, direction:'income' };
  });
  const returnRows = saleReturns.map((item) => {
    const refund=item.mode==='refund';
    const value = refund ? 0 : Number(item.replacement_price) - Number(item.original_amount);
    const cost = item.disposition === 'not_sellable' ? Number(item.replacement_cost||0) : Number(item.replacement_cost || 0) - Number(item.original_cost || 0);
    const receipt = item.sales?.receipt_number || item.sale_id;
    const actualReturnDate=new Date(item.created_at).toLocaleString('id-ID');
    const unitName=item.sale_items?.product_name||'Laptop';
    const unitBarcode=item.sale_items?.stock_items?.barcode||'barcode tidak tersedia';
    const marginImpact=refund?Number(item.original_amount||0)-Number(item.original_cost||0):null;
    return { id:item.id, branch_id:item.branch_id, branch:item.branches?.name, date:item.created_at, actualReturnDate:item.created_at, kind:refund?'Retur penjualan · koreksi laba':'Tukar barang', label:`${item.return_number} · ${unitName} · ${unitBarcode} · retur ${actualReturnDate} · nota ${receipt}${refund?` · dampak laba ${money(marginImpact)}`:` · pengganti ${item.replacement_product_name} (${item.replacement_barcode})`}${item.reason?` · ${item.reason}`:''}`, value:refund?0:value, cost:refund?0:cost, refundMargin:marginImpact, profitImpact:refund?-marginImpact:value-cost, direction:'adjustment', sale_id:item.sale_id, referralSource:item.sales?.referral_source, referralNote:item.sales?.referral_note };
  });
  const returnAdjustments = new Map();
  for (const row of returnRows) if (row.kind === 'Tukar barang') returnAdjustments.set(row.sale_id, (returnAdjustments.get(row.sale_id) || 0) + row.value);
  const referralSales = sales.map(sale => ({ ...sale, report_total:Number(sale.total) + (returnAdjustments.get(sale.id) || 0) }));
  const otherIncomeCategory = 'Pemasukan lain';
  const excludedPurchasePayments = new Set(['Pembayaran pembelian','Pembayaran hutang supplier','Pembelian laptop tunai','Pembelian sparepart internal']);
  const cashRows = cash.filter(entry => !isManualExpenseHiddenFromRole(entry)).map((entry) => {
    const purchasePayment = entry.direction === 'expense' && (excludedPurchasePayments.has(entry.category) || ['stock_repair_external_part','stock_repair','stock_repair_labor'].includes(entry.source_type));
    const otherIncome = entry.direction === 'income' && entry.category === otherIncomeCategory;
    const commissionPayment = entry.source_type === 'sale_commission';
    const saleReturnPayment = entry.source_type === 'sale_return' && entry.category === 'Retur penjualan';
    const exchangePayment = entry.source_type === 'sale_return' && entry.category === 'Selisih tukar barang';
    const operatingExpense = entry.direction === 'expense' && !purchasePayment && !commissionPayment && !exchangePayment && !saleReturnPayment;
    return { id:entry.id, branch_id:entry.branch_id, branch:entry.branches?.name, date:entry.created_at, kind:entry.category, label:entry.description || entry.category, value:Number(entry.amount), cost:0, profitImpact:otherIncome ? Number(entry.amount) : operatingExpense ? -Number(entry.amount) : 0, direction:entry.direction, purchasePayment, commissionPayment, exchangePayment, saleReturnPayment };
  });
  const allRows = [...saleRows, ...returnRows, ...serviceRows, ...cashRows];
  const periodKey = (dateValue) => {
    const date = new Date(dateValue);
    if (range === 'daily') return date.toLocaleDateString('sv-SE');
    if (range === 'weekly') {
      const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
      utc.setUTCDate(utc.getUTCDate() + 4 - (utc.getUTCDay() || 7));
      const yearStart = new Date(Date.UTC(utc.getUTCFullYear(),0,1));
      return `${utc.getUTCFullYear()}-W${String(Math.ceil((((utc-yearStart)/86400000)+1)/7)).padStart(2,'0')}`;
    }
    if (range === 'monthly') return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
    return `${date.getFullYear()}`;
  };
  const buckets = new Map();
  for (const row of allRows) {
    const key = periodKey(row.date), bucket = buckets.get(key) || {key, sales:0, services:0, hpp:0, serviceCost:0, otherIncome:0, operatingExpense:0, cashIn:0, cashOut:0, count:0, rows:[]};
    if (row.kind === 'Penjualan produk') { bucket.sales += row.value; bucket.hpp += row.cost; bucket.operatingExpense += row.commissionAmount; }
    else if (row.kind === 'Retur penjualan · koreksi laba') { bucket.operatingExpense += row.refundMargin; }
    else if (row.kind === 'Tukar barang') { bucket.sales += row.value; bucket.hpp += row.cost; }
    else if (row.kind === 'Servis selesai') { bucket.services += row.value; bucket.serviceCost += row.cost; }
    else if (row.direction === 'income') { bucket.cashIn += row.value; if (row.kind === otherIncomeCategory) bucket.otherIncome += row.value; }
    else { bucket.cashOut += row.value; if (!row.purchasePayment && !row.commissionPayment && !row.exchangePayment && !row.saleReturnPayment) bucket.operatingExpense += row.value; }
    bucket.count++; bucket.rows.push(row); buckets.set(key,bucket);
  }
  const sum = (key) => [...buckets.values()].reduce((total,bucket) => total + bucket[key],0);
  const salesTotal=sum('sales'), serviceTotal=sum('services'), hppTotal=sum('hpp')+sum('serviceCost'), expenseTotal=sum('operatingExpense'), otherIncomeTotal=sum('otherIncome');
  const grossProfit=salesTotal+serviceTotal-hppTotal, netProfit=grossProfit+otherIncomeTotal-expenseTotal;
  const rangeLabel = range === 'daily' ? '7 hari terakhir' : range === 'weekly' ? '8 minggu terakhir' : range === 'monthly' ? '12 bulan terakhir' : '5 tahun terakhir';
  const branchOptions = canSelectBranches() ? `<select id="report-branch" class="branch-select"><option value="all" ${state.reportBranch==='all'?'selected':''}>Semua cabang</option>${state.branches.map(branch=>`<option value="${branch.id}" ${state.reportBranch===branch.id?'selected':''}>${esc(branch.name)}</option>`).join('')}</select>` : '';
  page.innerHTML = `${header('Laporan laba & arus kas',`Rekap ${rangeLabel}. Pembelian laptop tunai muncul di arus kas; laba memakai modal unit ketika laptop terjual.`,`<select id="report-range" class="branch-select"><option value="daily" ${range==='daily'?'selected':''}>Harian</option><option value="weekly" ${range==='weekly'?'selected':''}>Mingguan</option><option value="monthly" ${range==='monthly'?'selected':''}>Bulanan</option><option value="yearly" ${range==='yearly'?'selected':''}>Tahunan</option></select>${branchOptions}`)}
    ${canManage() ? investmentSummaryMarkup(summaryMonth, reportBranchId === 'all' ? 'Semua cabang' : branchName(reportBranchId)) : ''}
    ${saleReferralSummary(referralSales, 'Referensi penjualan', rangeLabel + ' · omzet bersih setelah retur / tukar')}
    <div class="cards report-summary">
      ${financeSummaryCard('sales', 'Omzet produk', money(salesTotal), `${sales.length} penjualan · retur mengurangi laba pada bulan pengembalian`)}
      ${financeSummaryCard('service', 'Omzet servis', money(serviceTotal), 'Servis yang sudah diserahkan')}
      ${financeSummaryCard('hpp', 'HPP terjual', money(hppTotal), 'Modal barang dan sparepart servis')}
      ${financeSummaryCard('net', 'Laba operasional (estimasi)', money(netProfit), `Biaya operasional ${money(expenseTotal)}`)}
    </div>
    <section class="panel report-sales-list"><div class="panel-head"><div><div class="panel-title">Penjualan per transaksi</div><div class="panel-sub">Cari langsung dengan nomor nota, nama pembeli, atau nama laptop. Pilih tanggal untuk melihat transaksi pada hari tertentu.</div></div><div class="report-sales-filters"><input type="search" id="report-sales-search" class="search" placeholder="Cari no. nota, nama pembeli, laptop…" aria-label="Cari transaksi penjualan" /><label>Tanggal <input type="date" id="report-sales-date" /></label></div></div><div class="table-wrap"><table><thead><tr><th>TANGGAL / JAM</th><th>NO. NOTA</th><th>NAMA PEMBELI</th><th>BARANG</th><th>CABANG</th><th>PEMBAYARAN</th><th>TOTAL</th><th>DETAIL</th></tr></thead><tbody id="report-sales-body"></tbody></table></div><div class="report-sales-pagination"><span role="status" id="report-sales-count"></span><nav class="finance-table-pages" aria-label="Halaman transaksi penjualan"><button type="button" class="small-btn" id="report-sales-prev">Sebelumnya</button><span role="status" id="report-sales-page"></span><button type="button" class="small-btn" id="report-sales-next">Berikutnya</button></nav></div></section>
    <div class="cards cash-summary report-summary">
      ${financeSummaryCard('in', 'Kas masuk', money(sum('cashIn')), 'Uang diterima pada periode ini')}
      ${financeSummaryCard('out', 'Kas keluar', money(sum('cashOut')), 'Termasuk pembayaran pembelian stok')}
      ${financeSummaryCard('balance', 'Saldo kas bersih', money(sum('cashIn') - sum('cashOut')), 'Kas masuk dikurangi kas keluar')}
      ${financeSummaryCard('gross', 'Laba kotor', money(grossProfit), 'Sebelum biaya operasional')}
    </div>
    <details class="panel profit-note finance-profit-note"><summary>Perhitungan laba ${estimatedCostLines || missingCostLines ? '<span class="profit-warning">· Ada modal estimasi atau kosong</span>' : ''}</summary>
      <span>Laba kotor = omzet produk + omzet servis − HPP. Laba operasional = laba kotor + pemasukan lain − biaya operasional (termasuk komisi mediator). Refund pelanggan mengurangi laba pada bulan uang dikembalikan. HPP unit yang kembali ke stok dibalik pada bulan nota asal agar modal unit tidak dihitung dua kali saat dijual lagi.</span>
      ${estimatedCostLines || missingCostLines ? `<span class="profit-warning">${estimatedCostLines} baris memakai perkiraan modal katalog. ${missingCostLines} baris belum memiliki data modal.</span>` : '<span class="profit-ok">Seluruh barang terjual memiliki modal tercatat.</span>'}
    </details>
    <section class="panel table-panel"><div class="panel-head"><div><div class="panel-title">Rekap ${range==='daily'?'per hari':range==='weekly'?'per minggu':range==='monthly'?'per bulan':'per tahun'}</div><div class="panel-sub">Pilih periode untuk membuka transaksi, HPP, dan dampak labanya.</div></div></div><div class="table-wrap"><table><thead><tr><th>PERIODE</th><th>CATATAN</th><th>OMZET PRODUK</th><th>OMZET SERVIS</th><th>HPP</th><th>BIAYA OPERASIONAL</th><th>LABA OPERASIONAL</th><th>DETAIL</th></tr></thead><tbody>${[...buckets.values()].sort((a,b)=>b.key.localeCompare(a.key)).map(bucket=>`<tr><td class="product-name">${esc(bucket.key)}</td><td>${bucket.count}</td><td>${money(bucket.sales)}</td><td>${money(bucket.services)}</td><td>${money(bucket.hpp+bucket.serviceCost)}</td><td>${money(bucket.operatingExpense)}</td><td><b>${money(bucket.sales+bucket.services-bucket.hpp-bucket.serviceCost+bucket.otherIncome-bucket.operatingExpense)}</b></td><td><button class="small-btn" data-report-detail="${esc(bucket.key)}">Lihat detail</button></td></tr>`).join('')||'<tr><td colspan="8"><div class="empty">Belum ada transaksi pada periode ini.</div></td></tr>'}</tbody></table></div></section>`;
  let selectedPeriod = null;
  let currentStockValue;
  const investmentContent = page.querySelector('[data-investment-report-content]');
  const investmentMonth = page.querySelector('[data-investment-month]');
  investmentMonth?.addEventListener('change', event => {
    const pickedMonth = event.target.value || monthKeyInJakarta();
    location.hash = `reports?range=${range}&branch=${reportBranchId}&summaryMonth=${encodeURIComponent(pickedMonth)}`;
    showPage('reports');
  });
  if (investmentContent && canManage()) {
    fetchInvestmentSummary(summaryMonth, reportBranchId).then(summary => {
      if (!investmentContent.isConnected || !canManage() || state.reportBranch !== reportBranchId) return;
      currentStockValue = summary.stock;
      renderInvestmentSummary(investmentContent, summary, reportBranchId === 'all' ? 'Semua cabang' : branchName(reportBranchId));
    }).catch(error => {
      if (investmentContent.isConnected) investmentContent.innerHTML = `<div class="empty">Ringkasan belum dapat dimuat. ${esc(error.message || 'Periksa koneksi dan akses laporan.')}</div>`;
    });
  }
  const stockValuePanel = page.querySelector('[data-report-stock-value]');
  if (stockValuePanel) {
    fetchReportStockValue(state.organization.id, reportBranchId).then((value) => {
      if (!stockValuePanel.isConnected || !canManage() || state.reportBranch !== reportBranchId) return;
      currentStockValue = value;
      stockValuePanel.innerHTML = `<div class="cards report-summary">${stockValueReportEntries(value).map(([label, amount, detail]) =>
        `<article class="card"><span class="card-label">${label}</span><b class="card-value">${amount}</b><span class="card-sub">${detail}</span></article>`).join('')}</div>
        <p class="field-hint">${stockValueReportNote}</p>`;
    }).catch(() => {
      stockValuePanel.textContent = 'Nilai stok gagal dimuat. Muat ulang laporan untuk mencoba lagi.';
    });
  }
  const printReport = document.createElement('button');
  printReport.type = 'button';
  printReport.className = 'btn';
  printReport.textContent = 'Cetak laporan';
  page.querySelector('.head-actions').append(printReport);
  printReport.addEventListener('click', () => {
    const branch = canSelectBranches() && state.reportBranch === 'all' ? 'Semua cabang' : branchName(canSelectBranches() ? state.reportBranch : state.profile.branch_id);
    const amounts = [salesTotal, serviceTotal, hppTotal, expenseTotal, netProfit];
    const tables = [...page.querySelectorAll('.table-panel')].map((panel, index) => {
      const copy = panel.querySelector('table').cloneNode(true);
      copy.querySelectorAll('tr[hidden]').forEach((row) => { row.hidden = false; });
      if (index === 0) {
        for (const row of copy.rows) {
          if (row.cells.length === 1) row.cells[0].colSpan = 7;
          else row.deleteCell(-1);
        }
        copy.classList.add('print-recap');
        if (buckets.size) {
          copy.createTFoot().innerHTML = `<tr><th scope="row">Total</th><td>${sum('count')}</td>${amounts.map(amount => `<td>${money(amount)}</td>`).join('')}</tr>`;
        }
      } else {
        copy.classList.add('print-detail');
      }
      return `<section><h3>${esc(panel.querySelector('.panel-title').textContent)}</h3>${copy.outerHTML}</section>`;
    }).join('') + (selectedPeriod ? `<section><h3>Rincian ${esc(selectedPeriod.key)}</h3>${reportFinanceTable(selectedPeriod.rows, 'detail', 'print-detail')}</section>` : '');
    const summary = [
      ['Kas masuk', sum('cashIn')],
      ['Kas keluar', sum('cashOut')],
      ['Saldo kas bersih', sum('cashIn') - sum('cashOut')],
      ['Laba operasional (estimasi)', netProfit],
    ];
    const costNote = estimatedCostLines || missingCostLines
      ? `<p class="print-note">${estimatedCostLines} baris memakai perkiraan modal katalog. ${missingCostLines} baris terjual belum memiliki data modal sehingga laba dapat terlihat lebih tinggi.</p>`
      : '';
    printDocument('Laporan laba & arus kas', `<main class="print-report">
      <header><img src="${esc(new URL('/store-logo-transparent.png', location.origin).href)}" width="48" height="48" alt="" />
        <div><strong>${esc(state.organization.name)}</strong><h1>Laporan laba &amp; arus kas</h1>
        <p>${esc(branch)} · ${esc(rangeLabel)} · Dicetak ${esc(new Date().toLocaleDateString('id-ID'))}</p></div>
      </header>
      <dl>${summary.map(([label, amount]) => `<div><dt>${label}</dt><dd>${money(amount)}</dd></div>`).join('')}</dl>
      ${canManage() && currentStockValue ? `<section><h3>Ringkasan nilai stok saat ini</h3>
        <dl>${stockValueReportEntries(currentStockValue).map(([label, amount, detail]) =>
          `<div><dt>${label}</dt><dd>${amount}</dd><small>${detail}</small></div>`).join('')}</dl>
        <p class="print-note">${stockValueReportNote}</p></section>` : ''}
      ${tables}${costNote}
    </main>`, 'report', `
      .print-report{max-width:1100px;margin:14px auto}
      .print-report header{display:flex;align-items:center;gap:12px;border-bottom:2px solid #214e3a;padding:0 0 9px}
      .print-report header img{flex:none;object-fit:contain}
      .print-report h1{font-size:20px;margin:0}
      .print-report header p,.print-note{margin:3px 0;color:#39463f}
      .print-report dl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:12px 0}
      .print-report dl div{border:1px solid #aebdb2;padding:6px 8px;overflow-wrap:anywhere}
      .print-report dl div+div{border-left:0}
      .print-report dd{margin:2px 0 0;font-weight:700;font-variant-numeric:tabular-nums}
      .print-report h3{margin:12px 0 4px;font-size:13px;break-after:avoid}
      .print-report th,.print-report td{border:1px solid #aebdb2;padding:5px 6px}
      .print-report thead th{background:#e0ebe3;color:#183a2b;font-size:10px}
      .print-report tbody tr:nth-child(even){background:#f1f5f2}
      .print-recap :is(th,td):nth-child(n+2),.print-detail :is(th,td):nth-child(n+5){text-align:right;font-variant-numeric:tabular-nums}
      .print-recap tfoot{display:table-row-group;background:#e0ebe3;font-weight:700}
      .print-recap td[colspan]{text-align:center;padding:14px}
      .print-report header,.print-report dl{break-inside:avoid}
      .print-note{margin-top:8px;font-size:10px}
      @media print{.print-report{margin:0;max-width:none;font-size:10px;print-color-adjust:exact}.print-report th,.print-report td{padding:4px}}
    `);
  });
  if (state.profile.role === 'operator') page.querySelector('#report-range').disabled = true;
  page.querySelector('#report-range').addEventListener('change',event=>{location.hash=`reports?range=${event.target.value}&branch=${state.reportBranch||'all'}&summaryMonth=${encodeURIComponent(summaryMonth)}`;showPage('reports')});
  page.querySelector('#report-branch')?.addEventListener('change',event=>{state.reportBranch=event.target.value;location.hash=`reports?range=${range}&branch=${state.reportBranch}&summaryMonth=${encodeURIComponent(summaryMonth)}`;showPage('reports')});
  const salesBody=page.querySelector('#report-sales-body'),salesSearch=page.querySelector('#report-sales-search'),salesDate=page.querySelector('#report-sales-date');
  const salesCount=page.querySelector('#report-sales-count'),salesPage=page.querySelector('#report-sales-page'),salesPrev=page.querySelector('#report-sales-prev'),salesNext=page.querySelector('#report-sales-next');
  const paymentNames={cash:'Tunai',transfer:'Transfer',qris:'QRIS',debit:'Kartu debit',other:'Lainnya'};
  let reportSalesPage=0,reportSalesRows=sales;
  const renderReportSales=()=>{
    const term=String(salesSearch.value||'').trim().toLocaleLowerCase('id-ID'),pickedDate=salesDate.value;
    const matches=reportSalesRows.filter(sale=>{
      const products=(sale.sale_items||[]).map(line=>`${line.product_name||''} ${line.products?.name||''} ${line.stock_items?.barcode||''}`).join(' ');
      const haystack=`${sale.receipt_number||''} ${sale.customer_name||''} ${sale.purchase_note||''} ${sale.branches?.name||''} ${sale.payment_method||''} ${products}`.toLocaleLowerCase('id-ID');
      return (!term||haystack.includes(term))&&(!pickedDate||new Date(sale.created_at).toLocaleDateString('sv-SE')===pickedDate);
    });
    const pageSize=10,totalPages=Math.max(1,Math.ceil(matches.length/pageSize));reportSalesPage=Math.min(reportSalesPage,totalPages-1);
    const first=reportSalesPage*pageSize,visible=matches.slice(first,first+pageSize);
    salesBody.innerHTML=visible.map(sale=>`<tr><td>${new Date(sale.created_at).toLocaleString('id-ID')}</td><td class="product-name">${esc(sale.receipt_number)}</td><td>${esc(sale.customer_name||'Pembeli umum')}${sale.purchase_note?.trim()?`<div class="field-hint">Catatan: ${esc(sale.purchase_note.trim())}</div>`:''}</td><td>${esc((sale.sale_items||[]).map(line=>`${line.product_name||line.products?.name||'Barang'} × ${line.quantity}`).join(', ')||'—')}</td><td>${esc(sale.branches?.name||branchName(sale.branch_id))}</td><td>${esc(paymentNames[sale.payment_method]||sale.payment_method||'—')}<div class="field-hint">${Number(sale.paid_amount||0)>=Number(sale.total||0)?'Lunas':`Terbayar ${money(sale.paid_amount)} · sisa ${money(Number(sale.total)-Number(sale.paid_amount))}`}</div></td><td><b>${money(sale.total)}</b></td><td><button type="button" class="small-btn" data-report-transaction="${sale.id}">Lihat nota</button></td></tr>`).join('')||`<tr><td colspan="8"><div class="empty">${term||pickedDate?'Transaksi tidak ditemukan. Coba kata kunci atau tanggal lain.':'Belum ada penjualan pada periode ini.'}</div></td></tr>`;
    salesCount.textContent=`${matches.length} transaksi${term||pickedDate?` ditemukan · dari ${reportSalesRows.length}`:''}`;
    salesPage.textContent=matches.length?`Halaman ${reportSalesPage+1} dari ${totalPages}`:'';
    salesPrev.disabled=reportSalesPage===0;salesNext.disabled=reportSalesPage>=totalPages-1;
    salesBody.querySelectorAll('[data-report-transaction]').forEach(button=>button.addEventListener('click',()=>openSaleReceipt(button.dataset.reportTransaction,button)));
  };
  salesSearch.addEventListener('input',()=>{reportSalesPage=0;renderReportSales();});
  salesDate.addEventListener('change',async()=>{
    reportSalesPage=0;
    const day=salesDate.value;
    if(!day){reportSalesRows=sales;renderReportSales();return;}
    const from=new Date(`${day}T00:00:00`);from.setHours(0,0,0,0);
    const until=new Date(from);until.setDate(until.getDate()+1);
    let dayQuery=supabase.from('sales').select('id,branch_id,receipt_number,customer_name,purchase_note,total,discount_amount,referral_source,referral_note,paid_amount,payment_method,created_at,branches(name),sale_commissions(mediator_name,amount,settlement_method),sale_items(quantity,unit_price,line_total,product_name,products(name,cost_price),stock_items(barcode,acquisition_cost,stock_repairs(status,labor_cost,stock_repair_parts(cost))))').gte('created_at',from.toISOString()).lt('created_at',until.toISOString()).order('created_at',{ascending:false});
    if(canSelectBranches()&&state.reportBranch&&state.reportBranch!=='all')dayQuery=dayQuery.eq('branch_id',state.reportBranch);
    else if(!canSelectBranches())dayQuery=dayQuery.eq('branch_id',state.profile.branch_id);
    salesDate.disabled=true;
    try{reportSalesRows=await fetchAllRows(dayQuery);renderReportSales();}
    catch(error){toast(`Transaksi tanggal ${day} gagal dimuat: ${error.message}`,true);}
    finally{salesDate.disabled=false;}
  });
  salesPrev.addEventListener('click',()=>{reportSalesPage--;renderReportSales();});
  salesNext.addEventListener('click',()=>{reportSalesPage++;renderReportSales();});
  renderReportSales();
  const cashIn = cashRows.filter((row) => row.direction === 'income');
  const cashOut = cashRows.filter((row) => row.direction === 'expense');
  const productRows = [...saleRows, ...returnRows];
  const turnoverRows = [...productRows, ...serviceRows];
  const metrics = {
    sales: ['Omzet produk setelah retur / tukar', productRows, 'turnover', [['Omzet produk bersih', salesTotal]]],
    service: ['Omzet servis', serviceRows, 'turnover', [['Omzet servis', serviceTotal]]],
    hpp: ['HPP terjual', turnoverRows, 'cost', [['HPP produk', sum('hpp')], ['Biaya sparepart servis', sum('serviceCost')], ['Total HPP', hppTotal]]],
    net: ['Laba operasional (estimasi)', [...turnoverRows, ...returnRows.filter(row => row.kind === 'Retur penjualan · koreksi laba'), ...cashRows.filter((row) => row.profitImpact !== 0)], 'detail',
      [['Laba kotor', grossProfit], ['Pemasukan lain', otherIncomeTotal], ['Biaya operasional', expenseTotal], ['Laba operasional', netProfit]]],
    in: ['Kas masuk', cashIn, 'cash', [['Total kas masuk', sum('cashIn')]]],
    out: ['Kas keluar', cashOut, 'cash', [['Total kas keluar', sum('cashOut')]]],
    balance: ['Saldo kas bersih', cashRows, 'cash', [['Kas masuk', sum('cashIn')], ['Kas keluar', sum('cashOut')], ['Saldo kas bersih', sum('cashIn') - sum('cashOut')]]],
    gross: ['Laba kotor', turnoverRows, 'detail', [['Omzet produk', salesTotal], ['Omzet servis', serviceTotal], ['HPP', hppTotal], ['Laba kotor', grossProfit]]],
  };
  const reportBranch = canSelectBranches() && state.reportBranch === 'all' ? 'Semua cabang' : branchName(canSelectBranches() ? state.reportBranch : state.profile.branch_id);
  page.querySelectorAll('[data-finance-metric]').forEach((button) => button.addEventListener('click', () => {
    const [title, rows, mode, totals] = metrics[button.dataset.financeMetric];
    openReportFinanceDetail(title, `${reportBranch} · ${rangeLabel}`, rows, mode, totals);
  }));
  page.querySelectorAll('[data-report-detail]').forEach((button) => button.addEventListener('click', () => {
    selectedPeriod = buckets.get(button.dataset.reportDetail);
    openReportFinanceDetail(`Rincian ${selectedPeriod.key}`, reportBranch, selectedPeriod.rows, 'detail');
  }));
}

async function returnReportsPage(page) {
  if (!canManage() && !isCentralAdmin()) throw new Error('Laporan Return hanya tersedia untuk Pemilik toko dan Admin Pusat.');
  const filters = state.returnReportFilters ||= { branch:'all', range:'month', from:'', to:'', search:'' };
  const branches = state.branches;
  const branchOptions = `<option value="all" ${filters.branch==='all'?'selected':''}>Semua cabang</option>${branches.map(branch=>`<option value="${branch.id}" ${filters.branch===branch.id?'selected':''}>${esc(branch.name)}</option>`).join('')}`;
  const returnReportActions = `${canManage()?'<button type="button" class="btn" data-return-open-finance>Keuangan</button>':''}<button type="button" class="btn" data-return-open-profit>Laporan laba</button><select id="return-report-branch" class="branch-select" aria-label="Filter cabang">${branchOptions}</select>`;
  page.innerHTML = `${header('Laporan Return','Semua retur dan tukar laptop yang diproses Admin Pusat, dari seluruh cabang. Cocokkan uang refund, modal unit, dan dampak ke laba.',returnReportActions)}
    <section class="notice return-report-explainer"><b>Cara membaca laporan:</b> uang refund penuh dicatat sebagai kas keluar. Dampak laba hanya sebesar selisih harga jual dan modal unit, pada bulan retur. Transaksi penjualan asal tetap berada pada bulan saat penjualan dilakukan.</section>
    <div class="cards report-summary return-report-summary" aria-live="polite">
      <div class="card"><span class="card-label">Unit retur / tukar</span><span class="card-value" id="return-report-count">0</span><span class="card-sub" id="return-report-range-caption">Semua cabang</span></div>
      <div class="card"><span class="card-label">Uang refund · kas keluar</span><span class="card-value" id="return-report-refund">Rp 0</span><span class="card-sub">Nominal yang dikembalikan kepada pembeli</span></div>
      <div class="card"><span class="card-label">Pengurangan laba</span><span class="card-value" id="return-report-profit">Rp 0</span><span class="card-sub">Hanya margin transaksi laptop yang diretur</span></div>
      <div class="card"><span class="card-label">Kas refund cocok</span><span class="card-value" id="return-report-reconciled">0 / 0</span><span class="card-sub">Nilai kas dicek dengan catatan retur</span></div>
    </div>
    <section class="panel table-panel return-report-panel"><div class="panel-head"><div><div class="panel-title">Histori retur per laptop</div><div class="panel-sub" id="return-report-result-count">Memuat histori retur…</div></div>
      <div class="return-report-filters"><input type="search" class="search" id="return-report-search" value="${esc(filters.search)}" placeholder="Cari barcode, laptop, no. nota, pembeli…" aria-label="Cari histori retur" />
        <select id="return-report-range" class="branch-select" aria-label="Periode histori"><option value="month" ${filters.range==='month'?'selected':''}>Bulan ini</option><option value="all" ${filters.range==='all'?'selected':''}>Semua waktu</option><option value="custom" ${filters.range==='custom'?'selected':''}>Pilih tanggal</option></select>
        <div class="return-report-dates" id="return-report-dates" ${filters.range==='custom'?'':'hidden'}><label>Dari <input type="date" id="return-report-from" value="${esc(filters.from)}" /></label><label>Sampai <input type="date" id="return-report-to" value="${esc(filters.to)}" /></label></div>
      </div></div>
      <div class="table-wrap"><table class="return-report-table"><thead><tr><th>WAKTU RETURN</th><th>LAPTOP / BARCODE</th><th>NOTA ASAL / PEMBELI</th><th>CABANG</th><th>PROSES / KONDISI UNIT</th><th>NILAI RETURN</th><th>MODAL DASAR</th><th>DAMPAK LABA</th><th>CATATAN ADMIN</th>${isCentralAdmin()?'<th>AKSI</th>':''}</tr></thead><tbody id="return-report-body"><tr><td colspan="${isCentralAdmin()?10:9}"><div class="empty">Memuat data return…</div></td></tr></tbody></table></div>
      <div class="report-sales-pagination"><span role="status" id="return-report-count-label"></span><nav class="finance-table-pages" aria-label="Halaman histori retur"><button type="button" class="small-btn" id="return-report-prev">Sebelumnya</button><span role="status" id="return-report-page"></span><button type="button" class="small-btn" id="return-report-next">Berikutnya</button></nav></div>
    </section>`;
  const branchId = filters.branch;
  let returnsQuery = supabase.from('sale_returns').select('id,branch_id,sale_id,sale_item_id,return_number,mode,disposition,reason,original_amount,original_cost,replacement_product_name,replacement_barcode,replacement_price,replacement_cost,payment_method,created_by,created_at,branches(name),sales(receipt_number,customer_name,created_at,total,paid_amount,payment_method,customers(phone)),sale_items(product_name,quantity,unit_price,line_total,stock_items(barcode,acquisition_cost))').eq('organization_id',state.organization.id).order('created_at',{ascending:false});
  let cashQuery = supabase.from('cash_transactions').select('source_id,branch_id,direction,category,amount,created_at').eq('organization_id',state.organization.id).eq('source_type','sale_return').order('created_at',{ascending:false});
  if (branchId !== 'all') { returnsQuery=returnsQuery.eq('branch_id',branchId); cashQuery=cashQuery.eq('branch_id',branchId); }
  const [returns,returnCash] = await Promise.all([fetchAllRows(returnsQuery),fetchAllRows(cashQuery)]);
  if (!page.isConnected || state.page !== 'return_reports' || filters.branch !== branchId) return;
  const cashByReturn = new Map();
  returnCash.forEach(row=>{ const rows=cashByReturn.get(row.source_id)||[]; rows.push(row); cashByReturn.set(row.source_id,rows); });
  const dispositionLabels={available:'Layak dijual kembali',repair_needed:'Perlu diperbaiki',not_sellable:'Karantina / tidak layak jual'};
  const rows=returns.map(item=>{
    const refund=item.mode==='refund';
    const originalAmount=Number(item.original_amount||0), originalCost=Number(item.original_cost||0);
    const replacementPrice=Number(item.replacement_price||0), replacementCost=Number(item.replacement_cost||0);
    const profitImpact=refund?-(originalAmount-originalCost):(replacementPrice-originalAmount)-(item.disposition==='not_sellable'?replacementCost:replacementCost-originalCost);
    const expectedCash=refund?originalAmount:Math.abs(replacementPrice-originalAmount);
    const movements=cashByReturn.get(item.id)||[];
    const cashAmount=movements.reduce((sum,row)=>sum+Number(row.amount||0),0);
    const expectedDirection=refund?'expense':replacementPrice>originalAmount?'income':replacementPrice<originalAmount?'expense':'none';
    const directionMatches=expectedDirection==='none'?movements.length===0:movements.every(row=>row.direction===expectedDirection);
    const cashMatches=Math.abs(cashAmount-expectedCash)<0.01&&directionMatches;
    const refundAmount=refund?cashAmount:0;
    const sale=item.sales||{};
    const unitName=item.sale_items?.product_name||'Laptop';
    const barcode=item.sale_items?.stock_items?.barcode||'—';
    const branch=item.branches?.name||branchName(item.branch_id);
    const saleDate=sale.created_at?new Date(sale.created_at).toLocaleDateString('id-ID'):'—';
    const returnDate=new Date(item.created_at).toLocaleString('id-ID');
    const processLabel=refund?'Retur & refund':'Tukar unit';
    const valueLabel=refund?`Refund ${money(originalAmount)}`:`Selisih ${money(replacementPrice-originalAmount)}`;
    const reasonLines=String(item.reason||'').split(/\nCatatan Admin:\s*/);
    const customerReason=(reasonLines[0]||'').replace(/^Alasan:\s*/,'').trim();
    const adminNote=reasonLines.slice(1).join('\n').trim();
    const note=[customerReason,adminNote].filter(Boolean).join(' · ');
    const searchText=[item.return_number,unitName,barcode,sale.receipt_number,sale.customer_name,branch,item.reason,processLabel].join(' ').toLocaleLowerCase('id-ID');
    const html=`<tr data-return-row data-date="${new Date(item.created_at).toLocaleDateString('sv-SE')}" data-branch="${item.branch_id}" data-search="${esc(searchText)}"><td class="product-name">${esc(returnDate)}<div class="field-hint">${esc(item.return_number)}</div></td><td class="product-name">${esc(unitName)}<div class="field-hint">${esc(barcode)}</div></td><td>${esc(sale.receipt_number||'—')}<div class="field-hint">${esc(sale.customer_name||'Pembeli umum')} · dijual ${esc(saleDate)}</div></td><td>${esc(branch)}</td><td>${processLabel}<div class="field-hint">${esc(dispositionLabels[item.disposition]||item.disposition)}</div><div class="field-hint">Diproses Admin Pusat</div></td><td><b>${esc(valueLabel)}</b>${refund?`<div class="field-hint">Kas keluar ${money(cashAmount)} · <span class="pill ${cashMatches?'':'warn'}">${cashMatches?'Sesuai':'Perlu cek'}</span></div>`:`<div class="field-hint">${esc(movements.map(row=>`${row.direction==='income'?'Masuk':'Keluar'} ${money(row.amount)}`).join(' · ')||'Tanpa selisih kas')}</div>`}</td><td>${money(originalCost)}</td><td><b>${money(profitImpact)}</b><div class="field-hint">${refund?'Margin retur':'Dampak tukar'}</div></td><td><div class="return-report-note">${esc(note||'Tidak ada catatan admin')}</div></td>${isCentralAdmin()?`<td><div class="actions-cell return-report-actions"><button type="button" class="small-btn" data-return-detail="${item.id}">Detail</button><button type="button" class="small-btn" data-return-print="${item.id}">Cetak invoice</button></div></td>`:''}</tr>`;
    return {item,refund,refundAmount,profitImpact,cashMatches,cashAmount,movements,customerReason,adminNote,html,searchText};
  });
  const body=page.querySelector('#return-report-body');
  const search=page.querySelector('#return-report-search'), range=page.querySelector('#return-report-range'), branch=page.querySelector('#return-report-branch');
  const from=page.querySelector('#return-report-from'), to=page.querySelector('#return-report-to'), dateFields=page.querySelector('#return-report-dates');
  const resultCount=page.querySelector('#return-report-result-count'), countLabel=page.querySelector('#return-report-count-label'), pageLabelEl=page.querySelector('#return-report-page');
  const prev=page.querySelector('#return-report-prev'), next=page.querySelector('#return-report-next');
  page.querySelector('[data-return-open-finance]')?.addEventListener('click',()=>{state.financeBranch='all';state.financeView={name:'cash',direction:'all'};showPage('finance');});
  page.querySelector('[data-return-open-profit]').addEventListener('click',()=>{state.reportBranch='all';showPage('reports');});
  let pageIndex=0; const pageSize=10;
  const filterRows=()=>{
    filters.search=search.value; filters.range=range.value; filters.from=from.value; filters.to=to.value; filters.branch=branch.value;
    dateFields.hidden=range.value!=='custom';
    const now=new Date(), monthStart=new Date(now.getFullYear(),now.getMonth(),1);
    const start=range.value==='month'?monthStart:range.value==='custom'&&from.value?new Date(`${from.value}T00:00:00`):null;
    const end=range.value==='custom'&&to.value?new Date(`${to.value}T23:59:59.999`):null;
    const term=search.value.trim().toLocaleLowerCase('id-ID');
    const filtered=rows.filter(row=>{
      const date=new Date(row.item.created_at);
      return (!term||row.searchText.includes(term))&&(branch.value==='all'||row.item.branch_id===branch.value)&&(!start||date>=start)&&(!end||date<=end);
    });
    const refundRows=filtered.filter(row=>row.refund);
    const refundCashTotal=refundRows.reduce((sum,row)=>sum+row.refundAmount,0);
    const profitReduction=refundRows.reduce((sum,row)=>sum-row.profitImpact,0);
    const reconciled=refundRows.filter(row=>row.cashMatches).length;
    page.querySelector('#return-report-count').textContent=String(filtered.length);
    page.querySelector('#return-report-refund').textContent=money(refundCashTotal);
    page.querySelector('#return-report-profit').textContent=money(profitReduction);
    page.querySelector('#return-report-reconciled').textContent=`${reconciled} / ${refundRows.length}`;
    page.querySelector('#return-report-range-caption').textContent=`${branch.value==='all'?'Semua cabang':branchName(branch.value)} · ${range.value==='month'?'bulan ini':range.value==='all'?'semua waktu':'tanggal pilihan'}`;
    resultCount.textContent=`${filtered.length} unit ditemukan · seluruh cabang ${branch.value==='all'?'termasuk':`filter: ${branchName(branch.value)}`} · data retur diproses Admin Pusat`;
    countLabel.textContent=`${filtered.length} unit retur / tukar`;
    const pageCount=Math.max(1,Math.ceil(filtered.length/pageSize)); pageIndex=Math.min(pageIndex,pageCount-1);
    body.innerHTML=filtered.length?filtered.slice(pageIndex*pageSize,(pageIndex+1)*pageSize).map(row=>row.html).join(''):`<tr><td colspan="${isCentralAdmin()?10:9}"><div class="empty">Tidak ada laptop return pada pilihan ini.</div></td></tr>`;
    pageLabelEl.textContent=filtered.length?`Halaman ${pageIndex+1} dari ${pageCount}`:'';
    prev.disabled=pageIndex===0; next.disabled=pageIndex>=pageCount-1;
  };
  const printReturnInvoice=(row)=>{
    if(!isCentralAdmin())return toast('Invoice retur hanya dapat dicetak oleh Admin Pusat.',true);
    const {item,refund,profitImpact,cashAmount,movements,customerReason,adminNote}=row;
    const sale=item.sales||{},line=item.sale_items||{};
    const returnedName=line.product_name||'Laptop',returnedBarcode=line.stock_items?.barcode||'—';
    const customerPhone=sale.customers?.phone||'—';
    const methodLabels={cash:'Tunai',transfer:'Transfer',qris:'QRIS',debit:'Kartu debit',other:'Lainnya'};
    const receiptSize=printPreferences().receipt,thermalReceipt=receiptSize==='58'||receiptSize==='80';
    const paymentLabel=movement=>refund?'Refund kepada pembeli':movement.direction==='income'?'Pembeli membayar selisih':'Toko mengembalikan selisih';
    const paymentRows=movements.map(movement=>`<tr><td>${new Date(movement.created_at).toLocaleString('id-ID')}</td><td>${paymentLabel(movement)}</td><td>${money(movement.amount)}</td></tr>`).join('')||'<tr><td colspan="3">Tidak ada pergerakan kas.</td></tr>';
    const paymentMarkup=thermalReceipt
      ? `<div class="return-invoice-payments">${movements.map(movement=>`<div><span>${new Date(movement.created_at).toLocaleString('id-ID')} · ${esc(paymentLabel(movement))}</span><b>${money(movement.amount)}</b></div>`).join('')||'<p>Tidak ada pergerakan kas.</p>'}</div>`
      : `<table><thead><tr><th>Waktu</th><th>Keterangan</th><th>Nominal</th></tr></thead><tbody>${paymentRows}</tbody></table>`;
    const replacementLine=refund?'':`<tr><td><b>Unit pengganti</b><br>${esc(item.replacement_product_name||'Laptop')}<br>Barcode ${esc(item.replacement_barcode||'—')}</td><td>1 unit</td><td>${money(item.replacement_price)}</td><td>${money(item.replacement_cost)}</td></tr>`;
    const returnItemsMarkup=thermalReceipt
      ? `<h3>Barang yang diproses</h3><section class="return-invoice-items"><div><b>Laptop dikembalikan</b><p>${esc(returnedName)} · ${Number(line.quantity||1)} unit</p><p>Barcode ${esc(returnedBarcode)}</p><p>Nilai jual asal ${money(item.original_amount)}</p><p>Modal dasar ${money(item.original_cost)}</p></div>${refund?'':`<div><b>Unit pengganti</b><p>${esc(item.replacement_product_name||'Laptop')} · 1 unit</p><p>Barcode ${esc(item.replacement_barcode||'—')}</p><p>Harga ${money(item.replacement_price)} · modal ${money(item.replacement_cost)}</p></div>`}</section>`
      : `<h3>Barang yang diproses</h3><table><thead><tr><th>Barang / barcode</th><th>Jumlah</th><th>Nilai jual asal</th><th>Modal dasar</th></tr></thead><tbody><tr><td><b>${esc(returnedName)}</b><br>Barcode ${esc(returnedBarcode)}</td><td>${Number(line.quantity||1)} unit</td><td>${money(item.original_amount)}</td><td>${money(item.original_cost)}</td></tr>${replacementLine}</tbody></table>`;
    const delta=Number(item.replacement_price||0)-Number(item.original_amount||0);
    const metadata=[['No. retur',item.return_number],['Waktu diproses',new Date(item.created_at).toLocaleString('id-ID')],['Cabang',item.branches?.name||branchName(item.branch_id)],['Admin','Admin Pusat'],['Nota penjualan asal',sale.receipt_number||'—'],['Tanggal penjualan',sale.created_at?new Date(sale.created_at).toLocaleString('id-ID'):'—'],['Pembeli',sale.customer_name||'Pembeli umum'],['Telepon pembeli',customerPhone],['Metode pembayaran retur',methodLabels[item.payment_method]||item.payment_method||'—']];
    const invoice=`<article class="return-invoice${thermalReceipt?' return-invoice-thermal':''}"><header class="return-invoice-header"><h2>${esc(state.organization.name||'DIGITAL LAPTOP JOMBANG')}</h2><p>${esc(state.organization.address||'')}</p><p>${esc(state.organization.phone||'')}</p><h1>BUKTI RETUR / TUKAR BARANG</h1><p>Dokumen administrasi retur · bukan nota penjualan baru</p></header>
      <div class="return-invoice-meta">${metadata.map(([label,value])=>`<div><b>${esc(label)}</b><span>${esc(value)}</span></div>`).join('')}</div>
      ${returnItemsMarkup}
      <div class="return-invoice-summary"><div><span>Jenis proses</span><b>${refund?'Retur dan refund':'Tukar unit'}</b></div><div><span>Kondisi unit kembali</span><b>${esc(dispositionLabels[item.disposition]||item.disposition)}</b></div>${refund?`<div><span>Uang dikembalikan</span><b>${money(row.refundAmount)}</b></div>`:`<div><span>Selisih harga pengganti</span><b>${delta>0?`Pembeli membayar ${money(delta)}`:delta<0?`Toko mengembalikan ${money(Math.abs(delta))}`:'Tidak ada selisih'}</b></div>`}<div><span>Dampak laba</span><b>${money(profitImpact)}</b></div><div><span>Kas tercatat</span><b>${money(cashAmount)} · ${row.cashMatches?'Sesuai':'Perlu cek'}</b></div></div>
      <h3>Rincian pergerakan kas</h3>${paymentMarkup}
      <h3>Catatan retur</h3><p><b>Alasan pembeli:</b> ${esc(customerReason||'—')}</p><p><b>Catatan Admin:</b> ${esc(adminNote||'Tidak ada catatan Admin')}</p><p class="return-invoice-footer">Dokumen ini mencatat pengembalian barang dan penyelesaian uang berdasarkan nota asal. Simpan bersama nota penjualan.</p></article>`;
    const invoiceStyles=`.return-invoice{box-sizing:border-box;width:100%;max-width:100%;min-width:0;overflow-wrap:anywhere;color:#111;font:12px/1.45 Arial,sans-serif}.return-invoice *{box-sizing:border-box;min-width:0}.return-invoice-header{text-align:center;border-bottom:1px dashed #555;padding-bottom:8px;margin-bottom:10px}.return-invoice-header h2,.return-invoice-header p,.return-invoice-header h1{margin:3px 0}.return-invoice-header h1{font-size:16px}.return-invoice-meta{display:grid;grid-template-columns:1fr 1fr;gap:5px 10px;margin:8px 0}.return-invoice-meta div{display:grid;grid-template-columns:1fr;overflow-wrap:anywhere}.return-invoice h3{margin:12px 0 5px;font-size:13px}.return-invoice table{width:100%;max-width:100%;table-layout:fixed;font-size:11px}.return-invoice td,.return-invoice th{overflow-wrap:anywhere}.return-invoice-summary{border-top:1px dashed #555;margin-top:8px;padding-top:6px}.return-invoice-summary div{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:6px;margin:3px 0}.return-invoice-summary div>b{text-align:right;overflow-wrap:anywhere}.return-invoice-items{display:grid;gap:8px}.return-invoice-items>div{padding:6px 0;border-bottom:1px dashed #aaa}.return-invoice-items p{margin:2px 0}.return-invoice-payments>div{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;padding:4px 0;border-bottom:1px dotted #aaa}.return-invoice-payments span{overflow-wrap:anywhere}.return-invoice-footer{margin-top:14px;border-top:1px dashed #555;padding-top:7px;text-align:center;font-size:10px}.return-invoice p{overflow-wrap:anywhere}.return-invoice-thermal{font-size:10px;line-height:1.35}.return-invoice-thermal .return-invoice-header h2{font-size:13px}.return-invoice-thermal .return-invoice-header h1{font-size:12px}.return-invoice-thermal .return-invoice-meta{grid-template-columns:minmax(0,1fr);gap:4px;margin:7px 0}.return-invoice-thermal .return-invoice-meta div{grid-template-columns:minmax(0,1fr);gap:0}.return-invoice-thermal .return-invoice-meta b{font-size:9px;color:#555}.return-invoice-thermal .return-invoice-meta span{font-weight:600;text-align:left;overflow-wrap:anywhere}.return-invoice-thermal h3{font-size:11px;margin:9px 0 4px}.return-invoice-thermal .return-invoice-summary div{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr)}.return-invoice-thermal .return-invoice-summary div>b{text-align:right}`;
    printDocument(`Invoice retur ${item.return_number}`,invoice,'receipt',invoiceStyles,receiptSize);
  };
  const openReturnDetails=(row)=>{
    if(!isCentralAdmin())return toast('Detail retur hanya dapat dibuka Admin Pusat.',true);
    const {item,refund,profitImpact,cashAmount,movements,customerReason,adminNote}=row;
    const sale=item.sales||{},line=item.sale_items||{};
    const customerPhone=sale.customers?.phone||'—';
    const cashDetails=movements.length?`<div class="table-wrap"><table><thead><tr><th>WAKTU</th><th>ARAH KAS</th><th>KETERANGAN</th><th>NOMINAL</th></tr></thead><tbody>${movements.map(movement=>`<tr><td>${new Date(movement.created_at).toLocaleString('id-ID')}</td><td><span class="pill">${movement.direction==='income'?'Masuk':'Keluar'}</span></td><td>${esc(movement.category||'Retur / tukar barang')}</td><td>${money(movement.amount)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Tidak ada pergerakan kas yang tercatat.</div>';
    const replacement=refund?'':`<section class="panel" style="padding:12px"><b>Unit pengganti</b><div>${esc(item.replacement_product_name||'Laptop')} · ${esc(item.replacement_barcode||'—')}</div><div class="field-hint">Harga jual ${money(item.replacement_price)} · modal ${money(item.replacement_cost)}</div></section>`;
    const host=openModal(`Detail retur ${esc(item.return_number)}`,`${esc(item.branches?.name||branchName(item.branch_id))} · ${new Date(item.created_at).toLocaleString('id-ID')}`,
      `<div class="form-grid return-detail-grid"><section class="panel" style="padding:12px"><b>Nota asal & pembeli</b><div>${esc(sale.receipt_number||'—')} · ${esc(sale.customer_name||'Pembeli umum')}</div><div class="field-hint">Telepon ${esc(customerPhone)} · dijual ${sale.created_at?new Date(sale.created_at).toLocaleString('id-ID'):'—'}</div></section><section class="panel" style="padding:12px"><b>Laptop dikembalikan</b><div>${esc(line.product_name||'Laptop')}</div><div class="field-hint">Barcode ${esc(line.stock_items?.barcode||'—')}</div></section><section class="panel" style="padding:12px"><b>Proses & kondisi unit</b><div>${refund?'Retur dan refund':'Tukar unit'} · ${esc(dispositionLabels[item.disposition]||item.disposition)}</div><div class="field-hint">Diproses oleh Admin Pusat pada ${new Date(item.created_at).toLocaleString('id-ID')}</div></section><section class="panel" style="padding:12px"><b>Nilai penjualan asal & modal</b><div>Harga jual ${money(item.original_amount)}</div><div class="field-hint">Modal dasar ${money(item.original_cost)}</div></section>${replacement}<section class="panel" style="padding:12px"><b>Kas & dampak laba</b><div>${refund?`Refund tercatat ${money(row.refundAmount)}`:`Selisih harga ${money(Number(item.replacement_price||0)-Number(item.original_amount||0))}`}</div><div class="field-hint">Kas ${money(cashAmount)} · ${row.cashMatches?'Sesuai':'Perlu cek'} · dampak laba ${money(profitImpact)}</div><div class="field-hint">Metode ${esc(item.payment_method||'—')}</div></section><section class="panel full" style="padding:12px"><b>Alasan pembeli</b><div class="return-detail-text">${esc(customerReason||'—')}</div></section><section class="panel full" style="padding:12px"><b>Catatan Admin</b><div class="return-detail-text">${esc(adminNote||'Tidak ada catatan Admin')}</div></section><section class="full"><b>Rincian pergerakan kas</b>${cashDetails}</section><div class="full actions-cell"><button type="button" class="btn primary" data-return-detail-print>Cetak invoice retur</button></div></div>`,null);
    host.querySelector('[data-return-detail-print]')?.addEventListener('click',()=>printReturnInvoice(row));
  };
  body.addEventListener('click',event=>{
    const detailButton=event.target.closest('[data-return-detail]'),printButton=event.target.closest('[data-return-print]');
    const button=detailButton||printButton;
    if(!button||!isCentralAdmin())return;
    const row=rows.find(candidate=>candidate.item.id===button.dataset.returnDetail||candidate.item.id===button.dataset.returnPrint);
    if(!row)return;
    if(detailButton)openReturnDetails(row);else printReturnInvoice(row);
  });
  [search,range,branch,from,to].forEach(input=>input.addEventListener(input===search?'input':'change',()=>{pageIndex=0;filterRows();}));
  prev.addEventListener('click',()=>{pageIndex--;filterRows();});
  next.addEventListener('click',()=>{pageIndex++;filterRows();});
  filterRows();
}

function reportFinanceTable(rows, mode, tableClass = '') {
  const showValue = mode !== 'cost';
  const showCost = mode === 'cost' || mode === 'detail';
  const showImpact = mode === 'detail';
  const ordered = [...rows].sort((a, b) => new Date(b.date) - new Date(a.date));
  return `<table class="${tableClass}"><thead><tr><th>Waktu</th><th>Jenis</th><th>Nota / keterangan</th><th>Cabang</th>
    ${showValue ? '<th>Nominal</th>' : ''}${showCost ? '<th>HPP / biaya</th>' : ''}${showImpact ? '<th>Dampak laba</th>' : ''}</tr></thead>
    <tbody>${ordered.map((row) => `<tr><td>${new Date(row.date).toLocaleString('id-ID')}</td><td>${esc(row.kind)}</td>
      <td>${esc(row.label || '-')}${!tableClass && row.kind === 'Penjualan produk' && (canSelectBranches() || state.profile?.role === 'operator')
        ? `<div><button type="button" class="small-btn" data-report-sale-receipt="${esc(row.id)}">Detail nota</button></div>` : ''}
      ${row.commission ? `<div class="field-hint">Komisi ${money(row.commissionAmount)} · ${esc(row.commission.mediator_name)} · ${row.commission.settlement_method === 'pending' ? 'Belum dibayar' : row.commission.settlement_method === 'retained' ? 'Dipotong dari setoran' : 'Sudah dibayar'}</div>` : ''}
      ${row.referralSource ? `<div class="field-hint">Referensi ${esc(saleReferralLabels.get(row.referralSource))}${row.referralNote ? ` · ${esc(row.referralNote)}` : ''}</div>` : ''}
      ${row.discount ? `<div class="field-hint">Potongan ${money(row.discount)}</div>` : ''}
      ${mode === 'cash' ? `<div class="field-hint">${row.direction === 'income' ? 'Masuk' : 'Keluar'}</div>` : ''}
      ${row.purchasePayment && mode === 'detail' ? '<div class="field-hint">Dicatat sebagai arus kas keluar; biaya barang/repair masuk HPP saat unit terjual agar laba tidak dihitung dua kali.</div>' : ''}</td><td>${esc(row.branch || branchName(row.branch_id))}</td>
      ${showValue ? `<td>${money(row.value)}</td>` : ''}${showCost ? `<td>${money(row.cost)}</td>` : ''}
      ${showImpact ? `<td>${money(row.profitImpact)}</td>` : ''}</tr>`).join('')}</tbody></table>`;
}

function openReportFinanceDetail(title, context, rows, mode, totals = []) {
  const summary = totals.length ? `<dl class="finance-detail-totals">${totals.map(([label, amount]) =>
    `<div><dt>${label}</dt><dd>${money(amount)}</dd></div>`).join('')}</dl>` : '';
  const host = openModal(esc(title), esc(context), `${summary}${rows.length
    ? `<div class="table-wrap finance-detail-table">${reportFinanceTable(rows, mode)}</div>`
    : '<div class="empty">Belum ada catatan untuk pilihan ini.</div>'}`, null);
  const table = host.querySelector('.finance-detail-table');
  if (table) bindRecordPages(table, [...table.querySelectorAll('tbody tr')]);
  host.querySelectorAll('[data-report-sale-receipt]').forEach(button => button.addEventListener('click', () =>
    openSaleReceipt(button.dataset.reportSaleReceipt, button)));
}

async function teamAdminRequest(payload) {
  const { data, error } = await supabase.functions.invoke('team-users', { body: payload });
  if (error) {
    let message = error.message || 'Permintaan pengelolaan akun gagal.';
    try { const response = await error.context?.json(); if (response?.error) message = response.error; } catch {}
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data || {};
}

function teamUserModal(user = null) {
  const editing = Boolean(user);
  openModal(editing ? 'Edit akun tim' : 'Tambah akun tim', editing ? 'Ubah role, cabang, email, atau password anggota.' : 'Buat akun Admin Pusat, Operator, Teknisi, atau Investor. Anggota bisa masuk memakai email dan password ini.', `<div class="form-grid"><div class="field"><label>Nama lengkap</label><input name="full_name" value="${esc(user?.full_name || '')}" required minlength="2" /></div><div class="field"><label>Email</label><input name="email" type="email" value="${esc(user?.email || '')}" required /></div><div class="field"><label>Role</label><select name="role" required><option value="central_admin" ${user?.role === 'central_admin' ? 'selected' : ''}>Admin Pusat</option><option value="operator" ${user?.role === 'operator' ? 'selected' : ''}>Operator · kasir + servis</option><option value="technician" ${user?.role === 'technician' ? 'selected' : ''}>Teknisi</option><option value="investor" ${user?.role === 'investor' ? 'selected' : ''}>Investor · baca saja</option></select></div>${branchField('branch_id', user?.branch_id || state.branchId)}<div class="field full"><label>Password ${editing ? '(kosongkan jika tidak diganti)' : ''}</label><input name="password" type="password" minlength="8" ${editing ? '' : 'required'} autocomplete="new-password" placeholder="Minimal 8 karakter" /></div></div>`, async (form) => {
    const payload = { action: editing ? 'update' : 'create', id: user?.id, full_name: String(form.get('full_name')).trim(), email: String(form.get('email')).trim().toLowerCase(), password: String(form.get('password')), role: String(form.get('role')), branch_id: String(form.get('branch_id')) };
    await teamAdminRequest(payload);
    toast(editing ? 'Akun tim berhasil diperbarui.' : 'Akun berhasil dibuat dan siap digunakan.');
    await showPage('branches');
  }, editing ? 'Simpan perubahan' : 'Buat akun');
}

async function branchesPage(page) {
  const users = canManage() ? (await teamAdminRequest({action:'list'})).users || [] : [];
  page.innerHTML = `${header('Pengaturan Aplikasi', 'Kelola identitas toko, cabang, operator, printer, dan cadangan data.', canManage() ? '<button class="btn" id="new-branch">＋ Cabang</button><button class="btn primary" id="add-team-member">＋ Tambah akun</button>' : '')}<section class="panel" style="margin-bottom:14px;padding:16px"><div class="panel-head"><div><div class="panel-title">Identitas toko untuk nota</div><div class="panel-sub">Informasi ini dipakai sebagai identitas default pada nota transaksi.</div></div><button class="btn primary" id="save-store-settings">Simpan identitas</button></div><div class="form-grid"><div class="field"><label>Nama toko</label><input id="store-name" value="${esc(state.organization.name||'')}" /></div><div class="field"><label>Nomor telepon</label><input id="store-phone" value="${esc(state.organization.phone||'')}" /></div><div class="field full"><label>Alamat toko</label><input id="store-address" value="${esc(state.organization.address||'')}" /></div></div><div class="form-grid" style="margin-top:14px"><div class="panel" style="padding:14px"><b>Printer barcode & nota</b><p class="field-hint">Simpan preferensi ukuran label di perangkat ini. Printer dipilih dan dipasangkan lewat pengaturan Windows, lalu dipilih pada dialog cetak.</p><button class="btn" id="printer-test">Pengaturan printer</button> <button class="btn" id="label-settings">Atur ukuran & pratinjau barcode</button></div><div class="panel" style="padding:14px"><b>Cadangan dan pemulihan data</b><p class="field-hint">Versi terbaru mencakup stok awal, penerimaan, servis, penjualan, keuangan, serta mutasi antar cabang. Foto dan lampiran tetap berupa tautan metadata, bukan salinan file. Pemulihan hanya ke organisasi ini dan menggabungkan data tanpa menghapus catatan yang sudah ada.</p><button class="btn" id="backup-download">Unduh cadangan</button> <label class="btn">Pulihkan cadangan<input id="backup-upload" type="file" accept="application/json,.json" hidden /></label></div></div></section><section class="panel" style="margin-bottom:14px;padding:16px"><div class="panel-head"><div><div class="panel-title">Akun pemilik</div><div class="panel-sub">Email admin utama: admin@digital.laptop</div></div></div><form id="owner-account-form" class="form-grid"><div class="field"><label>Email admin (tetap)</label><input name="email" type="email" value="admin@digital.laptop" readonly autocomplete="email" /></div><div class="field"><label>Password baru (opsional)</label><input name="password" type="password" minlength="8" autocomplete="new-password" placeholder="Minimal 8 karakter" /></div><div class="field full"><button class="btn primary" type="submit">Simpan email admin & password</button></div></form><p class="field-hint">Email admin ditetapkan ke admin@digital.laptop dan diterapkan langsung tanpa konfirmasi email. Isi password baru untuk menggantinya; kosongkan jika tidak ingin mengubah password.</p></section><div class="settings-stack"><section class="panel table-panel"><div class="panel-head"><div><div class="panel-title">Cabang toko</div><div class="panel-sub">Cabang tersedia untuk pemilik dan operator terdaftar</div></div></div><div class="table-wrap"><table><thead><tr><th>NAMA CABANG</th><th>KOTA</th><th>ALAMAT</th><th>STATUS</th><th>AKSI</th></tr></thead><tbody>${state.branches.map((branch) => `<tr><td class="product-name">${esc(branch.name)}</td><td>${esc(branch.city || '—')}</td><td>${esc(branch.address || '—')}</td><td><span class="pill">Aktif</span></td><td><button type="button" class="small-btn" data-edit-branch="${branch.id}">Edit</button> <button type="button" class="small-btn" data-delete-branch="${branch.id}">Hapus</button></td></tr>`).join('') || '<tr><td colspan="5">Belum ada cabang.</td></tr>'}</tbody></table></div></section><section class="panel table-panel"><div class="panel-head"><div><div class="panel-title">Anggota tim</div><div class="panel-sub">Setiap anggota hanya melihat data operasional cabangnya.</div></div></div><div class="table-wrap"><table class="team-table"><thead><tr><th>NAMA / EMAIL</th><th>ROLE</th><th>CABANG</th><th>AKSI</th></tr></thead><tbody>${users.map((user) => `<tr><td class="product-name">${esc(user.full_name || '—')}<div class="field-hint">${esc(user.email || 'Email tidak tersedia')}</div></td><td><span class="pill ${user.role === 'owner' ? 'blue' : ''}">${staffRoleLabel(user.role)}</span></td><td>${esc(branchName(user.branch_id))}</td><td>${user.role === 'owner' ? '<span class="field-hint">Atur dari kartu akun pemilik</span>' : `<button class="small-btn" data-edit-team-user="${user.id}">Edit</button> <button class="small-btn" data-delete-team-user="${user.id}">Hapus</button>`}</td></tr>`).join('') || '<tr><td colspan="4"><div class="empty">Belum ada akun operator atau QC.</div></td></tr>'}</tbody></table></div></section></div>`;
  page.querySelector('#save-store-settings')?.addEventListener('click',async()=>{const button=page.querySelector('#save-store-settings');button.disabled=true;try{const result=await supabase.from('organizations').update({name:page.querySelector('#store-name').value.trim(),phone:page.querySelector('#store-phone').value.trim(),address:page.querySelector('#store-address').value.trim()}).eq('id',state.organization.id);if(result.error)throw result.error;state.organization={...state.organization,name:page.querySelector('#store-name').value.trim(),phone:page.querySelector('#store-phone').value.trim(),address:page.querySelector('#store-address').value.trim()};document.querySelector('.crumb').firstChild.textContent=state.organization.name+' / ';toast('Identitas toko disimpan.')}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  page.querySelector('#owner-account-form')?.addEventListener('submit', async (event) => { event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); const email = 'admin@digital.laptop'; const password = String(values.get('password')); if (email === String(state.user.email || '').toLowerCase() && !password) return toast('Email admin sudah tetap dan tidak ada password baru yang dimasukkan.', true); const button = form.querySelector('button[type="submit"]'); button.disabled = true; try { await teamAdminRequest({ action: 'update-owner-account', email, password }); state.user = { ...state.user, email }; toast('Email dan password akun pemilik berhasil diperbarui langsung.'); form.reset(); await showPage('branches'); } catch (error) { toast(error.message || 'Tidak bisa memperbarui akun pemilik.', true); } finally { button.disabled = false; } });
  page.querySelector('#label-settings')?.addEventListener('click',async()=>printBarcodeLabels([{barcode:'DL-TEST-000001',supplier:'Contoh supplier',products:{name:'Laptop contoh',sku:'DL-TEST',category:'Laptop'}}]));
  page.querySelector('#printer-test')?.addEventListener('click', printerSettings);
  page.querySelector('#backup-download')?.addEventListener('click',async()=>{const btn=page.querySelector('#backup-download');btn.disabled=true;try{const names=['branches','products','suppliers','customers','intake_batches','stock_opening_batches','stock_items','stock_repairs','stock_repair_parts','sales','sale_items','stock_transfers','stock_transfer_items','service_tickets','service_parts','cash_transactions','stock_movements','warranty_claims'];const data={format:'digi-laptop-backup',version:2,organization_id:state.organization.id,organization:{name:state.organization.name,phone:state.organization.phone,address:state.organization.address},created_at:new Date().toISOString(),tables:{}};for(const name of names){let query=supabase.from(name).select('*');if(name==='sale_items'){const ids=(data.tables.sales||[]).map(r=>r.id);data.tables[name]=ids.length?await fetchAllRows(supabase.from(name).select('*').in('sale_id',ids)):[];continue}if(name==='stock_repair_parts'){const ids=(data.tables.stock_repairs||[]).map(r=>r.id);data.tables[name]=ids.length?await fetchAllRows(supabase.from(name).select('*').in('repair_id',ids)):[];continue}try{data.tables[name]=await fetchAllRows(query.eq('organization_id',state.organization.id))}catch(error){throw new Error(`${name}: ${error.message}`)}}const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=`digi-laptop-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();URL.revokeObjectURL(a.href);toast('Cadangan operasional berhasil diunduh.')}catch(error){toast(`Cadangan gagal dibuat: ${error.message}`,true)}finally{btn.disabled=false}});
  page.querySelector('#backup-upload')?.addEventListener('change',async(event)=>{const file=event.target.files?.[0];if(!file)return;try{const backup=JSON.parse(await file.text());if(backup.format!=='digi-laptop-backup'||![1,2].includes(backup.version)||backup.organization_id!==state.organization.id)throw new Error('File bukan cadangan Digi-Laptop untuk organisasi ini.');const {data,error}=await supabase.rpc('restore_digi_laptop_backup',{_backup:backup});if(error)throw new Error(error.message);toast(`${Number(data)||0} baris dipulihkan. Data digabung tanpa menghapus catatan yang sudah ada.`);await afterAuth()}catch(error){toast(`Pemulihan berhenti: ${error.message}`,true)}finally{event.target.value=''}});
  const editBranch = (branch = null) => openModal(branch ? 'Edit cabang' : 'Tambah cabang', 'Isi identitas cabang toko.', `<div class="form-grid"><div class="field"><label>Nama cabang</label><input name="name" value="${esc(branch?.name || '')}" required /></div><div class="field"><label>Kota</label><input name="city" value="${esc(branch?.city || '')}" /></div><div class="field full"><label>Alamat</label><input name="address" value="${esc(branch?.address || '')}" /></div></div>`, async (form) => {
    const values = Object.fromEntries(['name', 'city', 'address'].map((key) => [key, String(form.get(key)).trim()]));
    if (!values.name) throw new Error('Nama cabang wajib diisi.');
    const table = supabase.from('branches');
    const query = branch
      ? table.update(values).eq('id', branch.id).eq('organization_id', state.organization.id).eq('is_active', true)
      : table.insert({ ...values, organization_id: state.organization.id });
    const result = await query.select('*').single();
    if (result.error?.code === '23505') throw new Error('Nama cabang sudah dipakai.');
    const saved = checkError(result);
    state.branches = [...state.branches.filter((item) => item.id !== saved.id), saved].sort((first, second) => first.name.localeCompare(second.name, 'id'));
    showShell();
    await showPage('branches');
    toast('Cabang disimpan.');
  }, 'Simpan cabang');
  page.querySelector('#new-branch')?.addEventListener('click', () => editBranch());
  page.querySelectorAll('[data-edit-branch]').forEach((button) => button.addEventListener('click', () => {
    editBranch(state.branches.find((branch) => branch.id === button.dataset.editBranch));
  }));
  page.querySelectorAll('[data-delete-branch]').forEach((button) => button.addEventListener('click', () => {
    const branch = state.branches.find((item) => item.id === button.dataset.deleteBranch);
    openModal('Hapus cabang dari daftar aktif?', `${esc(branch.name)} akan dinonaktifkan. Riwayat stok dan transaksi tetap tersimpan.`, '<div class="field"><label for="branch-access-code">Kode akses tambahan</label><input id="branch-access-code" name="access_code" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" required /></div>', async (form) => {
      checkError(await supabase.rpc('deactivate_branch', { _branch_id: branch.id, _code: form.get('access_code') }));
      await afterAuth();
      toast('Cabang dinonaktifkan.');
    }, 'Hapus cabang');
  }));
  page.querySelector('#add-team-member')?.addEventListener('click',()=>teamUserModal());
  page.querySelectorAll('[data-edit-team-user]').forEach(button=>button.addEventListener('click',()=>teamUserModal(users.find(user=>user.id===button.dataset.editTeamUser))));
  page.querySelectorAll('[data-delete-team-user]').forEach(button=>button.addEventListener('click',async()=>{const user=users.find(row=>row.id===button.dataset.deleteTeamUser);if(!user||user.role==='owner')return;if(!confirm(`Hapus akun ${user.full_name} (${user.email})? Akun ini tidak bisa masuk lagi.`))return;button.disabled=true;try{await teamAdminRequest({action:'delete',id:user.id});toast('Akun berhasil dihapus.');await showPage('branches')}catch(error){toast(error.message,true);button.disabled=false}}));
}

function supplierInitials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  return words.length > 1 ? `${words[0][0]}${words[1][0]}`.toUpperCase() : (words[0] || 'SUP').slice(0, 2).toUpperCase();
}

function customerWhatsAppNumber(phone) {
  const normalized = normalizeCustomerPhone(phone).replace(/^8/, '628');
  return /^[1-9][0-9]{7,14}$/.test(normalized) ? normalized : '';
}

function openCustomerBroadcast(customers, sales) {
  if (!canManage()) return;
  const contacts = new Map(customers.map(customer => [customer.id, customer]));
  const recipients = new Map();
  for (const sale of sales) {
    const contact = contacts.get(sale.customer_id);
    const phone = customerWhatsAppNumber(contact?.phone) || customerWhatsAppNumber(sale.customer_phone);
    if (phone && !recipients.has(phone)) recipients.set(phone, contact?.name || sale.customer_name || 'Pelanggan');
  }

  const host = openModal('Broadcast WhatsApp', `${recipients.size} nomor dari riwayat penjualan semua cabang`, `
    <div class="field"><label for="customer-promo">Pesan produk baru atau promo</label>
    <textarea id="customer-promo" rows="4" maxlength="1000" placeholder="Tulis produk, harga promo, dan masa berlaku."></textarea></div>
    <div class="field" style="margin:10px 0"><label for="customer-promo-search">Cari penerima</label>
    <input id="customer-promo-search" type="search" placeholder="Nama atau nomor pelanggan" /></div>
    <p class="field-hint">Buka chat pelanggan yang setuju menerima promo, lalu tinjau dan kirim di WhatsApp.</p>
    <div class="table-wrap"><table><thead><tr><th>PELANGGAN</th><th>NOMOR</th><th>AKSI</th></tr></thead>
    <tbody id="customer-promo-rows">${[...recipients].map(([phone, name]) => `
      <tr><td>${esc(name)}</td><td>+${phone}</td><td><button type="button" class="small-btn" data-customer-promo="${phone}" disabled>Buka WhatsApp</button></td></tr>
    `).join('') || '<tr><td colspan="3">Belum ada nomor WhatsApp dari riwayat penjualan.</td></tr>'}</tbody></table></div>`, null);
  const message = host.querySelector('#customer-promo');
  const search = host.querySelector('#customer-promo-search');
  const list = host.querySelector('#customer-promo-rows');
  const rows = [...list.querySelectorAll('tr')];
  const buttons = [...list.querySelectorAll('[data-customer-promo]')];
  const filter = () => filterPagedRows(list, rows, row => row.textContent.toLowerCase().includes(search.value.trim().toLowerCase()));
  search.addEventListener('input', filter);
  filter();
  message.addEventListener('input', () => {
    buttons.forEach(button => { button.disabled = !message.value.trim(); });
  });
  buttons.forEach(button => button.addEventListener('click', () => {
    const draft = encodeURIComponent(message.value.trim());
    if (draft) window.open(`https://wa.me/${button.dataset.customerPromo}?text=${draft}`, '_blank', 'noopener,noreferrer');
  }));
}

async function contactsPage(page, type) {
  const supplierMode = canManage() && type === 'suppliers';
  const table = supplierMode ? 'suppliers' : 'customers';
  const visibleBranch = state.profile.role === 'owner' ? state.branchId : state.profile.branch_id;
  let batchesQuery = supabase.from('intake_batches').select('id,branch_id,supplier,supplier_id,invoice_number,total_amount,amount_paid,due_date,created_at,suppliers(name),branches(name)').order('created_at', { ascending: false });
  let salesQuery = supabase.from('sales').select('id,branch_id,customer_id,receipt_number,customer_name,customer_phone,total,paid_amount,due_date,customers(name),branches(name),created_at').order('created_at', { ascending: false });
  let serviceQuery = supabase.from('service_tickets').select('id,branch_id,customer_id,ticket_number,customer_name,customer_phone,final_cost,paid_amount,due_date,status,branches(name),created_at').order('created_at', { ascending: false });
  if (state.profile.role !== 'owner') { batchesQuery = batchesQuery.eq('branch_id', visibleBranch); salesQuery = salesQuery.eq('branch_id', visibleBranch); serviceQuery = serviceQuery.eq('branch_id', visibleBranch); }
  const [suppliers, customers, batches, sales, serviceTickets] = await Promise.all([
    canManage() ? fetchAllRows(supabase.from('suppliers').select('id,name,initials,phone,address,notes,created_at').order('name')) : [],
    fetchAllRows(supabase.from('customers').select('id,name,phone,email,address,notes,customer_type,created_at').order('name')),
    canManage() ? fetchAllRows(batchesQuery) : [], fetchAllRows(salesQuery), fetchAllRows(serviceQuery),
  ]);
  const rowsData = supplierMode ? suppliers : customers;
  const showContactActions = !supplierMode || canManage();
  const payables = batches.filter((batch) => Number(batch.total_amount) > Number(batch.amount_paid)).map((batch) => ({ ...batch, remaining: Number(batch.total_amount)-Number(batch.amount_paid) }));
  const matchesSupplier = (batch, supplier) => batch.supplier_id ? batch.supplier_id === supplier.id : String(batch.supplier || '').trim().toLowerCase() === supplier.name.trim().toLowerCase();
  const matchesCustomer = (entry, customer) => {
    if (entry.customer_id) return entry.customer_id === customer.id;
    const contactPhone = normalizeCustomerPhone(customer.phone);
    const entryPhone = normalizeCustomerPhone(entry.customer_phone);
    if (entryPhone.length >= 8) return entryPhone === contactPhone;
    const name = String(entry.customer_name || '').trim().toLowerCase();
    return name === customer.name.trim().toLowerCase()
      && customers.filter(item => item.name.trim().toLowerCase() === name).length === 1;
  };
  const receivables = [
    ...sales.filter((sale) => Number(sale.total) > Number(sale.paid_amount)).map((sale) => ({ ...sale, source_type: 'sale', label: sale.receipt_number, total_due: Number(sale.total), paid: Number(sale.paid_amount) })),
    ...serviceTickets.filter((ticket) => ticket.status === 'handed_over' && Number(ticket.final_cost) > Number(ticket.paid_amount)).map((ticket) => ({ ...ticket, source_type: 'service_ticket', label: ticket.ticket_number, total_due: Number(ticket.final_cost), paid: Number(ticket.paid_amount) })),
  ].map((entry) => ({ ...entry, remaining: entry.total_due-entry.paid }));
  const rows = (rowsData || []).map((item) => {
    const relatedDebt = supplierMode ? payables.filter((batch) => matchesSupplier(batch, item)) : receivables.filter((entry) => matchesCustomer(entry, item));
    const balance = relatedDebt.reduce((sum, entry) => sum + entry.remaining, 0);
    const whatsapp = supplierMode ? '' : customerWhatsAppNumber(item.phone);
    return `<tr class="contact-row" data-contact-detail="${item.id}"><td class="product-name">${supplierMode ? `<span class="pill blue">${esc(item.initials)}</span> ` : ''}<button class="contact-open" type="button" data-open-contact="${item.id}">${esc(item.name)}<span>Detail →</span></button></td><td>${esc(item.phone || '—')}</td>${supplierMode ? `<td>${esc(item.address || '—')}</td>` : `<td>${esc(item.email || '—')}</td>`}${supplierMode ? '' : `<td><b>${money(balance)}</b></td>`}${showContactActions ? `<td><div class="actions-cell">
      ${whatsapp ? `<a class="small-btn" href="https://wa.me/${whatsapp}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
      ${canManage() ? `<button class="small-btn" type="button" data-edit-contact="${item.id}">Edit</button><button class="small-btn" type="button" data-delete-contact="${item.id}">Hapus</button>` : ''}</div></td>` : ''}</tr>`;
  }).join('');
  const contactsTabs = canManage() ? `<div class="contact-tabs"><button class="contact-tab${supplierMode ? ' active' : ''}" data-contact-tab="suppliers">Supplier <span>${suppliers.length}</span></button><button class="contact-tab${!supplierMode ? ' active' : ''}" data-contact-tab="customers">Pelanggan <span>${customers.length}</span></button></div>` : '';
  const supplierDebt = supplierMode ? '' : `<section class="panel table-panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">Piutang pelanggan</div><div class="panel-sub">Sisa pembayaran penjualan dan servis untuk pelanggan.</div></div></div><div class="table-wrap"><table><thead><tr><th>PELANGGAN / NOTA</th><th>CABANG</th><th>TOTAL</th><th>DIBAYAR</th><th>SISA PIUTANG</th><th>JATUH TEMPO</th><th></th></tr></thead><tbody>${receivables.map((entry) => `<tr><td class="product-name">${esc(entry.customers?.name || entry.customer_name || 'Pelanggan')}<div class="field-hint">${esc(entry.label)} · ${entry.source_type === 'sale' ? 'Penjualan' : 'Servis'}</div></td><td>${esc(entry.branches?.name || branchName(entry.branch_id))}</td><td>${money(entry.total_due)}</td><td>${money(entry.paid)}</td><td><b>${money(entry.remaining)}</b></td><td>${entry.due_date ? new Date(`${entry.due_date}T00:00:00`).toLocaleDateString('id-ID') : '—'}</td><td><button class="small-btn" data-collect-contact="${entry.id}" data-source="${entry.source_type}">Terima</button></td></tr>`).join('') || '<tr><td colspan="7"><div class="empty">Belum ada piutang pelanggan terbuka.</div></td></tr>'}</tbody></table></div></section>`;
  const totalDebt = supplierMode ? payables.reduce((sum, batch) => sum + batch.remaining, 0) : 0;
  const totalReceivable = supplierMode ? 0 : receivables.reduce((sum, entry) => sum + entry.remaining, 0);
  page.innerHTML = `${header(pageLabel('contacts'), supplierMode ? 'Simpan dan kelola data supplier untuk seluruh cabang.' : canManage() ? 'Kelola pelanggan dan piutang transaksi.' : 'Kontak pelanggan dan riwayat transaksi cabang ini.', `${!supplierMode && canManage() ? '<button class="btn" type="button" id="customer-broadcast">Broadcast WhatsApp</button>' : ''}<button class="btn primary" id="new-contact">＋ Tambah ${supplierMode ? 'supplier' : 'pelanggan'}</button>`)}${contactsTabs}<section class="panel table-panel"><div class="panel-head"><div><div class="panel-title">Daftar ${supplierMode ? 'supplier' : 'pelanggan'}</div><div class="panel-sub">${(rowsData || []).length} kontak tersimpan${supplierMode ? ' · pilih nama untuk melihat data supplier' : ` · total piutang terbuka ${money(totalReceivable)}`}</div></div><input class="search" id="contact-search" placeholder="Cari nama atau telepon" /></div><div class="table-wrap"><table><thead><tr><th>NAMA</th><th>TELEPON</th><th>${supplierMode ? 'ALAMAT' : 'EMAIL'}</th>${supplierMode ? '' : '<th>SISA PIUTANG</th>'}${showContactActions ? '<th>AKSI</th>' : ''}</tr></thead><tbody id="contact-rows">${rows || `<tr><td colspan="${supplierMode ? 4 : showContactActions ? 5 : 4}"><div class="empty"><b>Belum ada ${supplierMode ? 'supplier' : 'pelanggan'}</b>Tambahkan ${supplierMode ? 'data supplier' : 'kontak pelanggan'}.</div></td></tr>`}</tbody></table></div></section>${supplierDebt}`;
  page.querySelectorAll('[data-contact-tab]').forEach((button) => button.addEventListener('click', async () => { state.contactTab = button.dataset.contactTab; await contactsPage(page, state.contactTab); }));
  const contactBody = page.querySelector('#contact-rows');
  const contactRows = [...contactBody.querySelectorAll('tr')];
  const contactSearch = page.querySelector('#contact-search');
  const filterContacts = () => {
    const query = contactSearch.value.trim().toLowerCase();
    filterPagedRows(contactBody, contactRows, (row) => row.textContent.toLowerCase().includes(query));
  };
  contactSearch.addEventListener('input', filterContacts);
  filterContacts();
  page.querySelectorAll('.table-panel .table-wrap').forEach((wrap) => {
    if (!wrap.contains(contactBody)) bindRecordPages(wrap, [...wrap.querySelectorAll('tbody > tr')]);
  });
  page.querySelectorAll('[data-open-contact]').forEach((button) => button.addEventListener('click', () => {
    const contact = rowsData.find((row) => row.id === button.dataset.openContact);
    if (!contact) return;
    if (supplierMode) {
      openModal('Detail supplier', 'Data supplier tersimpan untuk digunakan pada penerimaan tunai.', `<div class="contact-detail-grid"><div><small>NAMA</small><b>${esc(contact.name)}</b></div><div><small>KODE BARCODE</small><b>${esc(contact.initials || '—')}</b></div><div><small>TELEPON</small><b>${esc(contact.phone || '—')}</b></div><div class="full"><small>ALAMAT</small><b>${esc(contact.address || '—')}</b></div><div class="full"><small>CATATAN</small><b>${esc(contact.notes || '—')}</b></div></div>`, null);
      return;
    }
    const relatedBatches = supplierMode ? batches.filter((batch) => matchesSupplier(batch, contact)) : [];
    const relatedSales = supplierMode ? [] : sales.filter((sale) => matchesCustomer(sale, contact));
    const relatedServices = supplierMode ? [] : serviceTickets.filter(ticket => matchesCustomer(ticket, contact));
    const relatedReceivables = receivables.filter((entry) => matchesCustomer(entry, contact) || relatedServices.some((ticket) => ticket.id === entry.id));
    const balance = supplierMode ? relatedBatches.reduce((sum, batch) => sum + Math.max(0, Number(batch.total_amount)-Number(batch.amount_paid)), 0) : relatedReceivables.reduce((sum, entry) => sum + entry.remaining, 0);
    const records = supplierMode
      ? relatedBatches.map((batch) => ({ id: batch.id, source: 'intake_batch', label: batch.invoice_number || `Batch ${batch.id.slice(0,8).toUpperCase()}`, branch: batch.branches?.name || branchName(batch.branch_id), date: batch.created_at, total: Number(batch.total_amount), paid: Number(batch.amount_paid), remaining: Math.max(0, Number(batch.total_amount)-Number(batch.amount_paid)), due: batch.due_date }))
      : [...relatedSales.map((sale) => ({ id: sale.id, source: 'sale', label: sale.receipt_number, branch: sale.branches?.name || branchName(sale.branch_id), date: sale.created_at, total: Number(sale.total), paid: Number(sale.paid_amount), remaining: Math.max(0, Number(sale.total)-Number(sale.paid_amount)), due: sale.due_date })), ...relatedServices.map((ticket) => ({ id: ticket.id, source: 'service_ticket', label: ticket.ticket_number, branch: ticket.branches?.name || branchName(ticket.branch_id), date: ticket.created_at, total: Number(ticket.final_cost), paid: Number(ticket.paid_amount), remaining: Math.max(0, Number(ticket.final_cost)-Number(ticket.paid_amount)), due: ticket.due_date, status: ticket.status }))].sort((a,b) => new Date(b.date)-new Date(a.date));
    const recordRows = records.map((record) => `<tr><td class="product-name">${esc(record.label)}<div class="field-hint">${new Date(record.date).toLocaleString('id-ID')} · ${esc(record.branch)}${record.status ? ` · ${esc(statusText[record.status] || record.status)}` : ''}</div></td><td>${money(record.total)}</td><td>${money(record.paid)}</td><td><b>${money(record.remaining)}</b></td><td>${record.due ? new Date(`${record.due}T00:00:00`).toLocaleDateString('id-ID') : '—'}</td><td>${record.remaining > 0 ? `<button class="small-btn" data-detail-pay="${record.id}" data-source="${record.source}">${supplierMode ? 'Bayar hutang' : 'Terima piutang'}</button>` : '<span class="pill">Lunas</span>'}
      ${record.source === 'sale' ? `<button class="small-btn" type="button" data-contact-sale="${record.id}">Detail transaksi</button>` : ''}</td></tr>`).join('');
    const host = openModal(`Detail ${supplierMode ? 'supplier' : 'pelanggan'}`, `${contact.name} · ${supplierMode ? 'Saldo hutang supplier' : 'Saldo piutang pelanggan'} ${money(balance)}`, `<div class="contact-detail-grid"><div><small>TELEPON</small><b>${esc(contact.phone || '—')}</b></div><div><small>${supplierMode ? 'KODE SUPPLIER' : 'EMAIL'}</small><b>${esc(supplierMode ? contact.initials : contact.email || '—')}</b></div><div class="full"><small>ALAMAT</small><b>${esc(contact.address || '—')}</b></div><div class="full"><small>CATATAN</small><b>${esc(contact.notes || '—')}</b></div></div><section class="contact-detail-ledger"><div class="panel-title">${supplierMode ? 'Riwayat tagihan pembelian' : 'Riwayat penjualan, servis & piutang'}</div><div class="table-wrap"><table><thead><tr><th>${supplierMode ? 'NOTA / BATCH' : 'STRUK / TIKET'}</th><th>TOTAL</th><th>DIBAYAR</th><th>SISA</th><th>JATUH TEMPO</th><th>AKSI</th></tr></thead><tbody>${recordRows || `<tr><td colspan="6"><div class="empty">Belum ada ${supplierMode ? 'penerimaan barang' : 'penjualan atau servis'} terkait kontak ini.</div></td></tr>`}</tbody></table></div></section>`, null);
    host.querySelectorAll('[data-contact-sale]').forEach((action) =>
      action.addEventListener('click', () => openSaleReceipt(action.dataset.contactSale, action)));
    host.querySelectorAll('[data-detail-pay]').forEach((action) => action.addEventListener('click', () => {
      const record = records.find((entry) => entry.id === action.dataset.detailPay);
      if (!record) return;
      host.innerHTML = '';
      partyPaymentModal(record.source, { ...record, branch_id: (supplierMode ? relatedBatches : [...relatedSales,...relatedServices]).find((entry) => entry.id === record.id)?.branch_id, supplier: contact.name, suppliers: { name: contact.name }, customers: { name: contact.name }, customer_name: contact.name }, record.remaining, 'contacts');
    }));
  }));
  page.querySelectorAll('[data-pay-batch]').forEach((button) => button.addEventListener('click', () => { const batch = payables.find((item) => item.id === button.dataset.payBatch); partyPaymentModal('intake_batch', batch, batch.remaining, 'contacts'); }));
  page.querySelectorAll('[data-collect-contact]').forEach((button) => button.addEventListener('click', () => { const entry = receivables.find((item) => item.id === button.dataset.collectContact); partyPaymentModal(button.dataset.source, entry, entry.remaining, 'contacts'); }));
  const label = supplierMode ? 'supplier' : 'pelanggan';
  const organizationId = state.organization.id;
  const reloadContacts = async () => {
    state.contactTab = type;
    if (state.page === 'contacts') await showPage('contacts');
  };
  const contactForm = (contact) => openModal(`${contact ? 'Edit' : 'Tambah'} ${label}`, 'Data kontak berlaku untuk seluruh cabang.', `
    <div class="form-grid">
      <div class="field"><label>Nama</label><input name="name" value="${esc(contact?.name || '')}" required /></div>
      ${supplierMode ? '' : `<div class="field"><label>Tipe pelanggan</label><select name="customer_type"><option value="end_user">Pembeli umum / end user</option><option value="reseller" ${contact?.customer_type === 'reseller' ? 'selected' : ''}>Pelanggan reseller</option></select></div>`}
      <div class="field"><label>Nomor telepon</label><input name="phone" value="${esc(contact?.phone || '')}" /></div>
      ${supplierMode ? '' : `<div class="field"><label>Email</label><input name="email" type="email" value="${esc(contact?.email || '')}" /></div>`}
      <div class="field full"><label>Alamat</label><input name="address" value="${esc(contact?.address || '')}" /></div>
      <div class="field full"><label>Catatan</label><textarea name="notes" rows="3">${esc(contact?.notes || '')}</textarea></div>
    </div>${supplierMode && !contact ? '<div class="notice">Kode awal barcode supplier dibuat otomatis dari nama.</div>' : ''}`, async (form) => {
    const name = String(form.get('name')).trim();
    if (!name) throw new Error('Nama wajib diisi.');
    const values = { name, phone: String(form.get('phone')).trim(), address: String(form.get('address')).trim(), notes: String(form.get('notes')).trim() };
    if (!supplierMode) {
      values.email = String(form.get('email')).trim();
      values.customer_type = String(form.get('customer_type'));
    } else if (!contact) {
      values.initials = supplierInitials(name);
    }
    if (contact) {
      if (!canManage() || state.organization?.id !== organizationId) throw new Error('Akses edit ditolak.');
      checkError(await supabase.from(table).update(values).eq('id', contact.id).eq('organization_id', organizationId).select('id').single());
    } else {
      checkError(await supabase.from(table).insert({ ...values, organization_id: organizationId }));
    }
    toast('Kontak tersimpan.');
    await reloadContacts();
  }, 'Simpan kontak');
  page.querySelector('#customer-broadcast')?.addEventListener('click', () => openCustomerBroadcast(customers, sales));
  page.querySelector('#new-contact').addEventListener('click', () => contactForm());
  page.querySelectorAll('[data-edit-contact]').forEach((button) => button.addEventListener('click', () => {
    const contact = rowsData.find((row) => row.id === button.dataset.editContact);
    if (contact && canManage()) contactForm(contact);
  }));
  page.querySelectorAll('[data-delete-contact]').forEach((button) => button.addEventListener('click', () => {
    const contact = rowsData.find((row) => row.id === button.dataset.deleteContact);
    if (!contact || !canManage()) return;
    openModal(`Hapus ${label}?`, 'Kontak ini akan dihapus dari daftar seluruh cabang.', `<div class="notice">${esc(contact.name)}</div>`, async () => {
      if (!canManage() || state.organization?.id !== organizationId) throw new Error('Akses hapus ditolak.');
      const { data, error } = await supabase.from(table).delete().eq('id', contact.id).eq('organization_id', organizationId).select('id');
      if (error?.code === '23503') throw new Error('Kontak masih terhubung dengan stok atau transaksi.');
      if (error) throw error;
      if (!data?.length) throw new Error('Kontak tidak ditemukan atau akses hapus ditolak.');
      toast('Kontak berhasil dihapus.');
      await reloadContacts();
    }, 'Hapus kontak');
  }));
}

function employeeFormModal(employee = null) {
  if (!canManage()) {
    toast('Data karyawan hanya dapat dikelola role Pemilik.', true);
    return;
  }
  const branchOptions = state.branches.map((branch) => `<option value="${branch.id}" ${branch.id === (employee?.branch_id || state.branchId) ? 'selected' : ''}>${esc(branch.name)}</option>`).join('');
  const host = openModal(employee ? 'Ubah data karyawan' : 'Tambah karyawan', 'Data ini dipakai untuk menghubungkan pembayaran gaji dan bonus ke laporan.', `<div class="form-grid">
    <div class="field"><label>Nama lengkap</label><input name="full_name" maxlength="120" value="${esc(employee?.full_name || '')}" required /></div>
    <div class="field"><label>Cabang</label><select name="branch_id" required>${branchOptions}</select></div>
    <div class="field"><label>Nomor telepon</label><input name="phone" type="tel" maxlength="30" value="${esc(employee?.phone || '')}" placeholder="08…" required /></div>
    <div class="field"><label>Gaji pokok per bulan (Rp)</label><input name="base_salary" type="number" min="0" step="1000" value="${Number(employee?.base_salary || 0)}" required /></div>
    <div class="field full"><label>Alamat</label><textarea name="address" maxlength="500" required>${esc(employee?.address || '')}</textarea></div>
    <div class="field"><label>Bonus acuan (Rp)</label><input name="bonus_amount" type="number" min="0" step="1000" value="${Number(employee?.bonus_amount || 0)}" required /><small class="field-hint">Nominal bonus bisa disesuaikan saat dicatat sebagai pengeluaran.</small></div>
    ${employee ? `<label class="employee-active-toggle"><input name="is_active" type="checkbox" ${employee.is_active ? 'checked' : ''} /> Karyawan aktif</label>` : ''}
  </div>`, async (form) => {
    if (!canManage() || !state.organization?.id) throw new Error('Akses mengelola karyawan ditolak.');
    const payload = {
      organization_id: state.organization.id,
      branch_id: String(form.get('branch_id')),
      full_name: String(form.get('full_name') || '').trim(),
      address: String(form.get('address') || '').trim(),
      phone: String(form.get('phone') || '').trim(),
      base_salary: Number(form.get('base_salary')),
      bonus_amount: Number(form.get('bonus_amount')),
      is_active: employee ? form.has('is_active') : true,
    };
    if (!payload.full_name || !payload.phone || !payload.address) throw new Error('Nama, alamat, dan nomor telepon wajib diisi.');
    if (!Number.isFinite(payload.base_salary) || payload.base_salary < 0 || !Number.isFinite(payload.bonus_amount) || payload.bonus_amount < 0) throw new Error('Nominal gaji dan bonus harus nol atau lebih.');
    let result;
    if (employee) {
      result = await supabase.from('employees').update(payload).eq('id', employee.id).eq('organization_id', state.organization.id).select('id');
      if (!result.error && !result.data?.length) throw new Error('Data karyawan tidak ditemukan atau akses ditolak.');
    } else {
      payload.created_by = state.user.id;
      result = await supabase.from('employees').insert(payload).select('id');
    }
    if (result.error?.code === '23505') throw new Error('Nama karyawan itu sudah terdaftar di cabang tersebut.');
    if (result.error) throw result.error;
    toast(employee ? 'Data karyawan diperbarui.' : 'Karyawan ditambahkan.');
    await showPage('employees');
  }, employee ? 'Simpan perubahan' : 'Simpan karyawan');
  return host;
}

async function employeesPage(page) {
  if (!canManage()) throw new Error('Data karyawan hanya tersedia untuk role Pemilik.');
  const organizationId = state.organization.id;
  const { data, error } = await supabase.from('employees')
    .select('id,branch_id,full_name,address,phone,base_salary,bonus_amount,is_active,created_at,branches(name)')
    .eq('organization_id', organizationId).order('full_name');
  if (error) throw error;
  const employees = data || [];
  const active = employees.filter((employee) => employee.is_active);
  const salaryTotal = active.reduce((sum, employee) => sum + Number(employee.base_salary || 0), 0);
  const bonusTotal = active.reduce((sum, employee) => sum + Number(employee.bonus_amount || 0), 0);
  const rowMarkup = (employee) => `<tr data-employee-search="${esc([employee.full_name,employee.address,employee.phone,employee.branches?.name].join(' ').toLocaleLowerCase('id-ID'))}" data-employee-branch="${employee.branch_id}" data-employee-active="${employee.is_active}">
    <td class="product-name" data-label="Karyawan">${esc(employee.full_name)}${employee.is_active ? '' : '<div class="field-hint"><span class="pill gray">Tidak aktif</span></div>'}</td>
    <td data-label="Cabang">${esc(employee.branches?.name || branchName(employee.branch_id))}</td>
    <td data-label="Telepon">${esc(employee.phone || '—')}</td>
    <td data-label="Alamat">${esc(employee.address || '—')}</td>
    <td data-label="Gaji pokok">${money(employee.base_salary)}</td>
    <td data-label="Bonus acuan">${money(employee.bonus_amount)}</td>
    <td data-label="Aksi"><div class="actions-cell"><button type="button" class="small-btn" data-edit-employee="${employee.id}">Edit</button><button type="button" class="small-btn ${employee.is_active ? 'danger' : ''}" data-toggle-employee="${employee.id}">${employee.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button></div></td>
  </tr>`;
  page.innerHTML = `${header('Data karyawan', 'Simpan data pegawai tiap cabang. Gaji dan bonus yang dicatat di Keuangan akan tertaut ke karyawan ini.', '<button type="button" class="btn primary" id="add-employee">＋ Tambah karyawan</button>')}
    <div class="cards employee-summary">
      <article class="card"><div class="card-label">Karyawan aktif</div><div class="card-value">${active.length}<small> orang</small></div><div class="card-sub">Dari ${employees.length} data terdaftar</div></article>
      <article class="card"><div class="card-label">Total gaji pokok acuan</div><div class="card-value employee-summary-money">${money(salaryTotal)}</div><div class="card-sub">Jumlah per bulan untuk yang aktif</div></article>
      <article class="card"><div class="card-label">Total bonus acuan</div><div class="card-value employee-summary-money">${money(bonusTotal)}</div><div class="card-sub">Nominal acuan, dapat disesuaikan saat dibayar</div></article>
    </div>
    <section class="panel table-panel employee-panel"><div class="panel-head"><div><div class="panel-title">Daftar karyawan</div><div class="panel-sub" id="employee-count">${employees.length} data · informasi gaji dan kontak hanya terlihat Pemilik</div></div><div class="employee-filters"><input type="search" class="search" id="employee-search" placeholder="Cari nama, alamat, atau telepon" aria-label="Cari karyawan" /><select class="status-select" id="employee-branch-filter" aria-label="Filter cabang"><option value="all">Semua cabang</option>${state.branches.map((branch) => `<option value="${branch.id}">${esc(branch.name)}</option>`).join('')}</select><select class="status-select" id="employee-status-filter" aria-label="Filter status"><option value="active">Aktif</option><option value="all">Semua status</option><option value="inactive">Tidak aktif</option></select></div></div>
    <div class="employee-guidance">Pilih <b>Keuangan → Pengeluaran → Gaji</b> atau <b>Bonus penjualan</b> untuk mencatat pembayaran berdasarkan daftar karyawan aktif.</div>
    <div class="table-wrap employee-table-wrap"><table class="employee-table"><thead><tr><th>KARYAWAN</th><th>CABANG</th><th>TELEPON</th><th>ALAMAT</th><th>GAJI POKOK / BULAN</th><th>BONUS ACUAN</th><th>AKSI</th></tr></thead><tbody id="employee-rows">${employees.map(rowMarkup).join('') || '<tr data-employee-empty><td colspan="7"><div class="empty"><b>Belum ada karyawan</b>Tambahkan nama, kontak, dan nominal gaji untuk mulai mencatat payroll.</div></td></tr>'}</tbody></table></div></section>`;
  const search = page.querySelector('#employee-search');
  const branchFilter = page.querySelector('#employee-branch-filter');
  const statusFilter = page.querySelector('#employee-status-filter');
  const rows = [...page.querySelectorAll('#employee-rows tr[data-employee-search]')];
  const render = () => {
    const term = search.value.trim().toLocaleLowerCase('id-ID');
    const matches = rows.filter((row) => (!term || row.dataset.employeeSearch.includes(term))
      && (branchFilter.value === 'all' || row.dataset.employeeBranch === branchFilter.value)
      && (statusFilter.value === 'all' || row.dataset.employeeActive === String(statusFilter.value === 'active')));
    rows.forEach((row) => { row.hidden = !matches.includes(row); });
    page.querySelector('[data-employee-empty]')?.remove();
    if (!matches.length) page.querySelector('#employee-rows').insertAdjacentHTML('beforeend', '<tr data-employee-empty><td colspan="7"><div class="empty">Tidak ada karyawan yang cocok dengan pencarian ini.</div></td></tr>');
    page.querySelector('#employee-count').textContent = `${matches.length} karyawan ditampilkan · ${employees.length} data terdaftar`;
  };
  search.addEventListener('input', render);
  branchFilter.addEventListener('change', render);
  statusFilter.addEventListener('change', render);
  page.querySelector('#add-employee').addEventListener('click', () => employeeFormModal());
  page.querySelectorAll('[data-edit-employee]').forEach((button) => button.addEventListener('click', () => {
    const employee = employees.find((item) => item.id === button.dataset.editEmployee);
    if (employee) employeeFormModal(employee);
  }));
  page.querySelectorAll('[data-toggle-employee]').forEach((button) => button.addEventListener('click', async () => {
    const employee = employees.find((item) => item.id === button.dataset.toggleEmployee);
    if (!employee || !canManage()) return;
    const isActive = !employee.is_active;
    if (!window.confirm(`${isActive ? 'Aktifkan kembali' : 'Nonaktifkan'} ${employee.full_name}? Riwayat penggajian lama tetap tersimpan.`)) return;
    button.disabled = true;
    try {
      checkError(await supabase.from('employees').update({ is_active: isActive }).eq('id', employee.id).eq('organization_id', organizationId).select('id'));
      toast(isActive ? 'Karyawan diaktifkan.' : 'Karyawan dinonaktifkan.');
      await showPage('employees');
    } catch (toggleError) {
      toast(toggleError.message || 'Status karyawan belum berhasil diubah.', true);
      button.disabled = false;
    }
  }));
}

async function cashEntryModal(direction) {
  if (direction === 'expense' && !canManage()) {
    toast('Hanya role Pemilik yang dapat mencatat pengeluaran.', true);
    return;
  }
  const income = direction === 'income';
  const categories = income ? ['Pemasukan lain'] : ['Operasional toko','Transportasi','Utilitas','Gaji','Bonus penjualan','Perbaikan','Lainnya'];
  const organizationId = state.organization?.id;
  let employees = [];
  if (!income) {
    const { data, error } = await supabase.from('employees').select('id,branch_id,full_name,base_salary,bonus_amount,is_active').eq('organization_id', organizationId).eq('is_active', true).order('full_name');
    if (error) { toast(error.message || 'Daftar karyawan belum bisa dimuat.', true); return; }
    employees = data || [];
  }
  const host = openModal(income ? 'Catat pemasukan lain' : 'Catat pengeluaran', income ? 'Pemasukan penjualan dan pembayaran piutang tercatat otomatis.' : 'Input hanya untuk Pemilik. Pengeluaran akan tercatat pada laporan Pemilik dan ringkasan Investor.', `<div class="form-grid">${branchField()}<div class="field"><label>Kategori</label><select name="category">${categories.map((item) => `<option>${item}</option>`).join('')}</select></div><div class="field full" data-payroll-field hidden><label>Karyawan</label><select name="employee_id"><option value="">Pilih karyawan</option></select><small class="field-hint" data-payroll-hint></small></div><div class="field"><label>Nominal</label><input name="amount" type="number" min="1" step="1000" required /></div><div class="field full"><label>Keterangan</label><input name="description" required placeholder="Contoh: listrik bulan ini" /></div></div>`, async (form) => {
    if (direction === 'expense' && !canManage()) throw new Error('Hanya role Pemilik yang dapat mencatat pengeluaran.');
    const category = String(form.get('category'));
    const needsEmployee = direction === 'expense' && ['Gaji','Bonus penjualan'].includes(category);
    const employeeId = needsEmployee ? String(form.get('employee_id') || '') : '';
    if (needsEmployee && !employeeId) throw new Error('Pilih karyawan untuk mencatat gaji atau bonus.');
    const { error } = await supabase.rpc('add_manual_cash_transaction', { _branch_id: form.get('branch_id'), _direction: direction, _category: category, _amount: Number(form.get('amount')), _description: String(form.get('description')).trim(), _employee_id: employeeId || null });
    if (error) throw error;
    toast(income ? 'Pemasukan tercatat.' : 'Pengeluaran tercatat.');
    await showPage('finance');
  }, 'Simpan transaksi');
  const form = host.querySelector('#active-modal');
  const categoryField = form.querySelector('[name="category"]');
  const branchSelect = form.querySelector('[name="branch_id"]');
  const payrollField = form.querySelector('[data-payroll-field]');
  const employeeSelect = form.querySelector('[name="employee_id"]');
  const amountField = form.querySelector('[name="amount"]');
  const descriptionField = form.querySelector('[name="description"]');
  const hint = form.querySelector('[data-payroll-hint]');
  let amountEdited = false;
  let generatedDescription = '';
  const renderEmployees = () => {
    const selected = employeeSelect.value;
    const rows = employees.filter((employee) => employee.branch_id === branchSelect.value);
    employeeSelect.innerHTML = `<option value="">Pilih karyawan</option>${rows.map((employee) => `<option value="${employee.id}">${esc(employee.full_name)} · ${money(employee.base_salary)} / bulan</option>`).join('')}`;
    if (rows.some((employee) => employee.id === selected)) employeeSelect.value = selected;
    hint.textContent = rows.length ? `${rows.length} karyawan aktif di ${branchName(branchSelect.value)}.` : `Belum ada karyawan aktif di ${branchName(branchSelect.value)}. Tambahkan dulu dari menu Data karyawan.`;
  };
  const updatePayroll = (resetDefault = false) => {
    const category = categoryField.value;
    const needsEmployee = direction === 'expense' && ['Gaji','Bonus penjualan'].includes(category);
    const oldWasGenerated = generatedDescription && descriptionField.value === generatedDescription;
    payrollField.hidden = !needsEmployee;
    employeeSelect.required = needsEmployee;
    renderEmployees();
    generatedDescription = needsEmployee ? `${category === 'Gaji' ? 'Pembayaran gaji pokok' : 'Bonus penjualan'} · ${new Date().toLocaleDateString('id-ID',{month:'long',year:'numeric'})}` : '';
    if (needsEmployee && (!descriptionField.value || oldWasGenerated)) descriptionField.value = generatedDescription;
    else if (!needsEmployee && oldWasGenerated) descriptionField.value = '';
    if (resetDefault) amountEdited = false;
    const employee = employees.find((item) => item.id === employeeSelect.value && item.branch_id === branchSelect.value);
    if (employee && needsEmployee && !amountEdited) amountField.value = Number(category === 'Gaji' ? employee.base_salary : employee.bonus_amount) || '';
    else if (needsEmployee && !employee && !amountEdited) amountField.value = '';
    if (!needsEmployee) employeeSelect.value = '';
  };
  categoryField.addEventListener('change', () => updatePayroll(true));
  branchSelect.addEventListener('change', () => updatePayroll(false));
  employeeSelect.addEventListener('change', () => {
    amountEdited = false;
    const employee = employees.find((item) => item.id === employeeSelect.value && item.branch_id === branchSelect.value);
    if (employee) amountField.value = Number(categoryField.value === 'Gaji' ? employee.base_salary : employee.bonus_amount) || '';
    else amountField.value = '';
  });
  amountField.addEventListener('input', () => { amountEdited = true; });
  if (!income) updatePayroll();
}

function partyPaymentModal(sourceType, entry, remaining, returnPage = 'finance') {
  const isSupplier = sourceType === 'intake_batch';
  const party = isSupplier ? (entry.suppliers?.name || entry.supplier || 'Supplier') : (entry.customers?.name || entry.customer_name || 'Pelanggan');
  openModal(isSupplier ? 'Bayar hutang supplier' : 'Terima pembayaran piutang', `${party} · sisa ${money(remaining)} · ${branchName(entry.branch_id)}`, `<div class="form-grid"><div class="field"><label>Nominal dibayar</label><input name="amount" type="number" min="1" max="${remaining}" value="${remaining}" required /></div></div>`, async (form) => { const { error } = await supabase.rpc('record_party_payment', { _source_type: sourceType, _source_id: entry.id, _amount: Number(form.get('amount')) }); if (error) throw error; toast('Pembayaran tercatat dan saldo tagihan diperbarui.'); await showPage(returnPage); }, 'Catat pembayaran');
}

async function financePage(page) {
  if (!canManage()) throw new Error('Keuangan hanya tersedia untuk role Pemilik.');
  const filter = canManage() ? state.financeBranch : state.profile.branch_id;
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0,0,0,0);
  const monthIso = monthStart.toISOString();
  let cashQuery = supabase.from('cash_transactions').select('id,branch_id,direction,category,amount,description,source_type,source_id,employee_id,created_at,branches(name),customers(name),suppliers(name),employee:employees(full_name)').gte('created_at', monthIso).order('created_at', { ascending: false });
  let salesQuery = supabase.from('sales').select('id,branch_id,receipt_number,customer_name,total,paid_amount,due_date,created_at,customers(name),branches(name)').order('created_at', { ascending: false });
  let serviceQuery = supabase.from('service_tickets').select('id,branch_id,ticket_number,customer_name,final_cost,paid_amount,due_date,created_at,branches(name)').eq('status','handed_over').order('created_at', { ascending: false });
  if (filter !== 'all') { cashQuery = cashQuery.eq('branch_id', filter); salesQuery = salesQuery.eq('branch_id', filter); serviceQuery = serviceQuery.eq('branch_id', filter); }
  let commissionQuery = supabase.from('sale_commissions')
    .select('sale_id,branch_id,mediator_name,amount,sales(receipt_number)').is('settled_at', null)
    .order('sale_id');
  if (filter !== 'all') commissionQuery = commissionQuery.eq('branch_id', filter);
  const [cash,sales,services,commissions] = await Promise.all([
    fetchAllRows(cashQuery),fetchAllRows(salesQuery),fetchAllRows(serviceQuery),
    fetchAllRows(commissionQuery, 'sale_id')
  ]);
  const incomes = cash.filter((entry) => entry.direction === 'income').reduce((sum, entry) => sum + Number(entry.amount), 0);
  const expenses = cash.filter((entry) => entry.direction === 'expense').reduce((sum, entry) => sum + Number(entry.amount), 0);
  const receivables = [...sales.filter((sale) => Number(sale.total) > Number(sale.paid_amount)).map((sale) => ({ ...sale, source_type: 'sale', label: sale.receipt_number, total_due: Number(sale.total), paid: Number(sale.paid_amount) })), ...services.filter((ticket) => Number(ticket.final_cost) > Number(ticket.paid_amount)).map((ticket) => ({ ...ticket, source_type: 'service_ticket', label: ticket.ticket_number, total_due: Number(ticket.final_cost), paid: Number(ticket.paid_amount) }))].map((entry) => ({ ...entry, remaining: entry.total_due-entry.paid }));
  const receivableTotal = receivables.reduce((sum,item)=>sum+item.remaining,0);
  const commissionTotal = commissions.reduce((sum,item)=>sum+Number(item.amount),0);
  const branchTotals = new Map((filter === 'all' ? state.branches : []).map((branch) => [branch.id,{ name: branch.name, income: 0, expense: 0 }]));
  cash.forEach((entry) => { const id = entry.branch_id; const row = branchTotals.get(id) || { name: entry.branches?.name || branchName(id), income: 0, expense: 0 }; row[entry.direction] += Number(entry.amount); branchTotals.set(id,row); });
  const options = `<option value="all" ${filter === 'all' ? 'selected' : ''}>Semua cabang</option>${state.branches.map((branch) => `<option value="${branch.id}" ${filter === branch.id ? 'selected' : ''}>${esc(branch.name)}</option>`).join('')}`;
  const branchControl = canManage() ? `<select id="finance-branch" class="branch-select">${options}</select>` : '';
  const salesById=new Map(sales.map(sale=>[sale.id,sale]));
  const servicesById=new Map(services.map(ticket=>[ticket.id,ticket]));
  const cashSourceLabel={sale:'Penjualan laptop',sale_return:'Retur / tukar barang',service_ticket:'Servis pelanggan',intake_batch:'Pembelian stok',stock_repair:'Biaya sparepart repair',stock_repair_labor:'Ongkos jasa repair',stock_repair_external_part:'Pembelian sparepart luar',sale_commission:'Komisi mediator',manual:'Catatan manual'};
  const cashDetails=entry=>{
    const sale=entry.source_type==='sale'||entry.source_type==='sale_commission'?salesById.get(entry.source_id):null;
    const service=entry.source_type==='service_ticket'?servicesById.get(entry.source_id):null;
    const party=entry.customers?.name||entry.suppliers?.name||sale?.customers?.name||sale?.customer_name||service?.customer_name||'';
    const source=entry.source_type==='intake_batch'?(entry.suppliers?.name?`Supplier: ${entry.suppliers.name}`:'Pembelian supplier'):
      sale?`Nota ${sale.receipt_number}${party?` · Pembeli: ${party}`:''}`:
      service?`Tiket ${service.ticket_number}${party?` · Pelanggan: ${party}`:''}`:
      party?`${entry.customers?.name?'Pelanggan':'Supplier'}: ${party}`:(entry.description||'—');
    const employeeName = entry.employee?.full_name || '';
    return {sale,service,party,source:employeeName ? `${entry.category} · ${employeeName}` : source,employeeName,sourceLabel:cashSourceLabel[entry.source_type]||'Transaksi kas'};
  };
  const activityRows = cash.map((entry) => {
    const detail=cashDetails(entry),searchText=[entry.category,entry.description,entry.employee?.full_name,entry.source_type,entry.source_id,entry.branches?.name,detail.source,detail.party,detail.sale?.receipt_number].join(' ').toLocaleLowerCase('id-ID');
    return `<tr data-cash-direction="${esc(entry.direction)}" data-cash-date="${new Date(entry.created_at).toLocaleDateString('sv-SE')}" data-cash-search="${esc(searchText)}" data-cash-id="${entry.id}"><td class="product-name">${new Date(entry.created_at).toLocaleString('id-ID')}<div class="field-hint">${esc(entry.branches?.name || branchName(entry.branch_id))}</div></td><td>${esc(entry.category)}</td><td>${esc(detail.source)}<div class="field-hint">${esc(entry.description||detail.sourceLabel)}</div></td><td><span class="pill ${entry.direction === 'income' ? 'blue' : 'warn'}">${entry.direction === 'income' ? 'Masuk' : 'Keluar'}</span></td><td><b>${money(entry.amount)}</b></td><td><button type="button" class="small-btn" data-cash-detail="${entry.id}">Lihat detail</button></td></tr>`;
  }).join('');
  page.innerHTML = `${header('Keuangan cabang', `Arus kas bulan ${monthStart.toLocaleDateString('id-ID',{month:'long',year:'numeric'})}. Pemasukan dan pengeluaran dihitung dari uang yang benar-benar dibayar.`, `${branchControl}<button class="btn" id="add-income">＋ Pemasukan</button><button class="btn primary" id="add-expense">− Pengeluaran</button>`)}
    <div class="cards finance-summary">
      ${financeSummaryCard('income', 'Kas masuk bulan ini', money(incomes), 'Penjualan dibayar, cicilan, dan pemasukan lain')}
      ${financeSummaryCard('expense', 'Kas keluar bulan ini', money(expenses), 'Pembelian tunai dan biaya operasional')}
      ${financeSummaryCard('balance', 'Sisa kas bersih', money(incomes-expenses), 'Kas masuk dikurangi kas keluar')}
      ${financeSummaryCard('receivables', 'Piutang pelanggan', money(receivableTotal), `${receivables.length} tagihan belum lunas · semua periode`)}
      ${financeSummaryCard('commissions', 'Komisi belum dibayar', money(commissionTotal), `${commissions.length} komisi mediator · semua periode`)}
    </div>
    <div class="finance-view-tabs" role="group" aria-label="Rincian keuangan">
      <button type="button" class="btn" data-finance-tab="all">Semua rincian</button>
      ${filter === 'all' ? '<button type="button" class="btn" data-finance-tab="branches">Ringkasan cabang</button>' : ''}
      <button type="button" class="btn" data-finance-tab="cash">Arus kas</button>
      <button type="button" class="btn" data-finance-tab="receivables">Piutang pelanggan</button>
      <button type="button" class="btn" data-finance-tab="commissions">Komisi mediator</button>
    </div>
    ${filter === 'all' ? `<section class="panel table-panel" data-finance-view="branches"><div class="panel-head"><div><div class="panel-title">Ringkasan per cabang</div><div class="panel-sub">Angka bulan ini untuk semua cabang toko</div></div></div><div class="table-wrap"><table><thead><tr><th>CABANG</th><th>KAS MASUK</th><th>KAS KELUAR</th><th>BERSIH</th></tr></thead><tbody>${[...branchTotals.entries()].map(([id,row]) => `<tr><td class="product-name">${esc(row.name)}</td><td>${money(row.income)}</td><td>${money(row.expense)}</td><td>${money(row.income-row.expense)}</td></tr>`).join('') || '<tr><td colspan="4">Belum ada transaksi bulan ini.</td></tr>'}</tbody></table></div></section>` : ''}
    <section class="panel table-panel" data-finance-view="receivables" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">Piutang pelanggan</div><div class="panel-sub">Sisa pembayaran penjualan dan servis</div></div></div><div class="table-wrap"><table><thead><tr><th>PELANGGAN / STRUK</th><th>CABANG</th><th>TOTAL</th><th>SUDAH DIBAYAR</th><th>SISA</th><th>JATUH TEMPO</th><th></th></tr></thead><tbody>${receivables.map((entry) => `<tr><td class="product-name">${esc(entry.customers?.name || entry.customer_name || 'Pelanggan')}<div class="field-hint">${esc(entry.label)} · ${entry.source_type === 'sale' ? 'Penjualan' : 'Servis'}</div></td><td>${esc(entry.branches?.name || branchName(entry.branch_id))}</td><td>${money(entry.total_due)}</td><td>${money(entry.paid)}</td><td><b>${money(entry.remaining)}</b></td><td>${entry.due_date ? new Date(`${entry.due_date}T00:00:00`).toLocaleDateString('id-ID') : '—'}</td><td><button class="small-btn" data-collect="${entry.id}" data-source="${entry.source_type}">Terima pembayaran</button></td></tr>`).join('') || '<tr><td colspan="7"><div class="empty">Tidak ada piutang pelanggan terbuka.</div></td></tr>'}</tbody></table></div></section>
    <section class="panel table-panel" data-finance-view="commissions" style="margin-top:14px">
      <div class="panel-head"><div><div class="panel-title">Komisi belum dibayar</div><div class="panel-sub">Total ${money(commissionTotal)}</div></div></div>
      <div class="table-wrap"><table><thead><tr><th>MEDIATOR</th><th>NOTA</th><th>CABANG</th><th>KOMISI</th><th></th></tr></thead>
      <tbody>${commissions.map(entry => `<tr><td>${esc(entry.mediator_name)}</td><td>${esc(entry.sales?.receipt_number || '-')}</td><td>${esc(branchName(entry.branch_id))}</td><td>${money(entry.amount)}</td><td><button class="small-btn" data-settle-commission="${entry.sale_id}">Catat pembayaran</button></td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">Tidak ada komisi belum dibayar.</div></td></tr>'}</tbody></table></div>
    </section>
    <section class="panel table-panel finance-ledger" data-finance-view="cash" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">Rincian transaksi keuangan bulan ini</div><div class="panel-sub" data-cash-total></div></div><div class="finance-ledger-tools"><input type="search" class="search" id="finance-cash-search" placeholder="Cari nota, pembeli, supplier, keterangan…" aria-label="Cari transaksi keuangan" /><label>Tanggal <input type="date" id="finance-cash-date" /></label><div class="finance-cash-filter" role="group" aria-label="Arah arus kas">
      <button type="button" class="small-btn" data-cash-filter="all">Semua</button><button type="button" class="small-btn" data-cash-filter="income">Masuk</button><button type="button" class="small-btn" data-cash-filter="expense">Keluar</button>
    </div></div><div class="table-wrap"><table><thead><tr><th>TANGGAL / JAM · CABANG</th><th>KATEGORI</th><th>DETAIL TRANSAKSI</th><th>ARAH</th><th>NOMINAL</th><th></th></tr></thead><tbody>${activityRows}<tr data-cash-empty hidden><td colspan="6"><div class="empty">Belum ada catatan kas untuk pilihan ini.</div></td></tr></tbody></table></div></section>`;
  const views = [...page.querySelectorAll('[data-finance-view]')];
  const viewTabs = [...page.querySelectorAll('[data-finance-tab]')];
  const cashView = page.querySelector('[data-finance-view="cash"]');
  const cashTable = cashView.querySelector('.table-wrap');
  const cashTableRows = [...cashTable.querySelectorAll('[data-cash-direction]')];
  const cashFilters = [...cashView.querySelectorAll('[data-cash-filter]')];
  const cashSearch=page.querySelector('#finance-cash-search'),cashDate=page.querySelector('#finance-cash-date');
  const renderCashLedger=(direction='all')=>{
    cashView.querySelector('.finance-table-pages')?.remove();
    const term=String(cashSearch.value||'').trim().toLocaleLowerCase('id-ID'),date=cashDate.value;
    const matches=cashTableRows.filter(row=>(direction==='all'||row.dataset.cashDirection===direction)&&(!term||row.dataset.cashSearch.includes(term))&&(!date||row.dataset.cashDate===date));
    cashTableRows.forEach(row=>{row.hidden=!matches.includes(row);});
    cashView.querySelector('[data-cash-empty]').hidden=matches.length>0;
    cashFilters.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.cashFilter===direction)));
    cashView.querySelector('[data-cash-total]').textContent=direction==='income'?`Total masuk ${money(incomes)} · ${matches.length} transaksi ditemukan`
      :direction==='expense'?`Total keluar ${money(expenses)} · ${matches.length} transaksi ditemukan`
      :`Masuk ${money(incomes)} · Keluar ${money(expenses)} · Bersih ${money(incomes-expenses)} · ${matches.length} transaksi ditemukan`;
    bindRecordPages(cashTable,matches);
  };
  const cachedView = state.financeView;
  const selectView = (name, direction = 'all') => {
    state.financeView = { name, direction };
    views.forEach((view) => { view.hidden = name !== 'all' && view.dataset.financeView !== name; });
    viewTabs.forEach((tab) => tab.setAttribute('aria-pressed', String(tab.dataset.financeTab === name)));
    if (name !== 'cash' && name !== 'all') return;
    renderCashLedger(direction);
  };
  views.filter((view) => view !== cashView).forEach((view) => {
    bindRecordPages(view.querySelector('.table-wrap'), [...view.querySelectorAll('tbody tr')]);
  });
  viewTabs.forEach((tab) => tab.addEventListener('click', () => selectView(tab.dataset.financeTab)));
  cashFilters.forEach((button) => button.addEventListener('click', () => selectView('cash', button.dataset.cashFilter)));
  cashSearch.addEventListener('input',()=>renderCashLedger(state.financeView?.direction||'all'));
  cashDate.addEventListener('change',()=>renderCashLedger(state.financeView?.direction||'all'));
  page.querySelectorAll('[data-finance-metric]').forEach((card) => card.addEventListener('click', () => {
    const metric = card.dataset.financeMetric;
    if (['receivables', 'commissions'].includes(metric)) selectView(metric);
    else selectView('cash', metric === 'balance' ? 'all' : metric);
  }));
  const initialView = viewTabs.some((tab) => tab.dataset.financeTab === cachedView?.name)
    ? cachedView.name : 'all';
  selectView(initialView, cachedView?.direction);
  page.querySelector('#finance-branch')?.addEventListener('change', async (event) => { state.financeBranch = event.target.value; await showPage('finance'); });
  page.querySelector('#add-expense').addEventListener('click', () => cashEntryModal('expense'));
  page.querySelector('#add-income').addEventListener('click', () => cashEntryModal('income'));
  page.querySelectorAll('[data-collect]').forEach((button) => button.addEventListener('click', () => { const entry = receivables.find((item) => item.id === button.dataset.collect); partyPaymentModal(button.dataset.source, entry, entry.remaining); }));
  page.querySelectorAll('[data-cash-detail]').forEach(button=>button.addEventListener('click',()=>{
    const entry=cash.find(item=>item.id===button.dataset.cashDetail);if(!entry)return;
    const detail=cashDetails(entry);const saleButton=detail.sale?`<button type="button" class="btn primary" data-cash-open-sale="${detail.sale.id}">Buka nota penjualan</button>`:'';
    const rows=[['Waktu',new Date(entry.created_at).toLocaleString('id-ID')],['Cabang',entry.branches?.name||branchName(entry.branch_id)],['Jenis transaksi',detail.sourceLabel],['Kategori',entry.category],...(detail.employeeName?[['Karyawan',detail.employeeName]]:[]),['Arah kas',entry.direction==='income'?'Kas masuk':'Kas keluar'],['Nominal',money(entry.amount)],['Referensi',detail.source],['Keterangan',entry.description||'—']];
    const host=openModal('Detail transaksi keuangan',detail.source,`<dl class="finance-detail-totals">${rows.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>${saleButton}`,null);
    host.querySelector('[data-cash-open-sale]')?.addEventListener('click',event=>openSaleReceipt(event.currentTarget.dataset.cashOpenSale,event.currentTarget));
  }));
  page.querySelectorAll('[data-settle-commission]').forEach((button) => button.addEventListener('click', async () => {
    const entry = commissions.find(item => item.sale_id === button.dataset.settleCommission);
    if (!window.confirm(`Catat pembayaran ${money(entry.amount)} kepada ${entry.mediator_name}?`)) return;
    button.disabled = true;
    try {
      checkError(await supabase.rpc('settle_sale_commission', {_sale_id: entry.sale_id}));
      toast('Pembayaran komisi tercatat.');
      if (state.page === 'finance') await showPage('finance');
    } catch (error) {
      toast(error.message, true);
      button.disabled = false;
    }
  }));
}

function startStorefrontSlides(hero) {
  const slides = [
    ['Temukan laptop pilihanmu.', 'Untuk kerja, kuliah, dan kebutuhan sehari-hari.', '#produk', 'Jelajahi produk', '/storefront-slide-1.webp'],
    ['Cari laptop sesuai budget.', 'Bandingkan harga dan merek, lalu tanyakan pilihanmu langsung ke toko.', '#produk', 'Lihat katalog', '/storefront-slide-3.webp'],
    ['Pantau servis laptopmu.', 'Cek progres dengan kode pelacakan dari bukti penerimaan.', '/lacak-servis', 'Lacak servis', '/storefront-slide-2.webp'],
  ];
  const content = hero.querySelector('[data-slide-content]');
  const position = hero.querySelector('[data-slide-position]');
  const toggle = hero.querySelector('[data-slide-toggle]');
  const media = hero.querySelector('.storefront-media');
  const image = media.querySelector('img');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0;
  let paused = motion.matches;
  let timer;
  const show = (next) => {
    index = (next + slides.length) % slides.length;
    const [title, description, href, label, imageSource] = slides[index];
    media.dataset.slideMotion = String(index);
    image.src = imageSource;
    content.innerHTML = `<div class="storefront-slide-copy"><p>Digital Laptop Jombang</p><h1>${title}</h1><p>${description}</p><a href="${href}">${label}</a></div>`;
    position.textContent = `${index + 1} / ${slides.length}`;
  };
  const schedule = () => {
    clearInterval(timer);
    hero.dataset.slidesPaused = String(paused || motion.matches);
    toggle.textContent = paused ? 'Putar' : 'Jeda';
    toggle.disabled = motion.matches;
    if (paused || motion.matches) return;
    timer = setInterval(() => {
      if (!document.hidden && !hero.matches(':hover, :focus-within')) show(index + 1);
    }, 8000);
  };
  for (const [selector, step] of [['[data-slide-prev]', -1], ['[data-slide-next]', 1]]) {
    hero.querySelector(selector).addEventListener('click', () => { show(index + step); schedule(); });
  }
  toggle.addEventListener('click', () => { paused = !paused; schedule(); });
  const onMotionChange = () => { paused = motion.matches; schedule(); };
  motion.addEventListener('change', onMotionChange);
  const cleanup = new MutationObserver(() => {
    if (hero.isConnected) return;
    clearInterval(timer);
    motion.removeEventListener('change', onMotionChange);
    cleanup.disconnect();
  });
  cleanup.observe(root, { childList: true });
  show(0);
  schedule();
}

function catalogProcessorFamily(value) {
  const processor = String(value || '').trim();
  if (!processor) return '';
  const intelCore = processor.match(/\b(?:intel\s+)?(?:core\s+)?i\s*([3579])(?=\b|[-\d])/i);
  if (intelCore) return `Intel Core i${intelCore[1]}`;
  const intelSeries = processor.match(/\bcore\s+(ultra\s+)?([3579])(?=\b|[-\d])/i);
  if (intelSeries) return `Intel Core ${intelSeries[1] ? 'Ultra ' : ''}${intelSeries[2]}`;
  const ryzen = processor.match(/\bryzen\s*(?:ai\s*)?([3579])\b/i);
  if (ryzen) return `AMD Ryzen ${ryzen[1]}`;
  if (/\bceleron\b/i.test(processor)) return 'Intel Celeron';
  if (/\bpentium\b/i.test(processor)) return 'Intel Pentium';
  if (/\bathlon\b/i.test(processor)) return 'AMD Athlon';
  const apple = processor.match(/\b(?:apple\s+)?(m[1-5])\b/i);
  if (apple) return `Apple ${apple[1].toUpperCase()}`;
  return processor;
}

const catalogNeeds = [
  ['study', 'Kuliah & tugas'],
  ['office', 'Kerja kantoran'],
  ['design', 'Desain ringan'],
];
const catalogBudgets = [
  ['under-3', '< Rp3 juta', 0, 3000000],
  ['3-to-5', 'Rp3–5 juta', 3000000, 5000000.01],
  ['over-5', '> Rp5 juta', 5000000.01, Infinity],
];

function catalogNeedReason(product, need) {
  const specs = product.specifications || {};
  const ram = Number(String(specs.ram || '').match(/(\d+)\s*(?:gb|gib|g)\b/i)?.[1]);
  const ssd = /\b(?:ssd|nvme)\b/i.test(specs.storage || '');
  const capableProcessor = /(?:core (?:i[57]|(?:ultra )?[57])|ryzen [57]|apple m[1-5])\b/i
    .test(catalogProcessorFamily(specs.processor));
  if (need === 'study' && ram >= 4 && ssd) return `RAM ${ram} GB dan SSD untuk dokumen dan tugas.`;
  if (need === 'office' && ram >= 8 && ssd) return `RAM ${ram} GB dan SSD untuk aplikasi kerja harian.`;
  if (need === 'design' && ram >= 8 && ssd && capableProcessor) return 'Spek untuk Canva dan edit foto ringan.';
  return '';
}

function openCatalogAssistant({ products, branch, onProduct }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'public-product-dialog public-assistant-dialog';
  dialog.setAttribute('aria-labelledby', 'public-assistant-title');
  dialog.innerHTML = `<header><div><span class="public-assistant-eyebrow">DIGITAL LAPTOP JOMBANG</span><h2 id="public-assistant-title">Asisten pilih laptop</h2></div><button type="button" aria-label="Tutup asisten">×</button></header>
    <div class="public-assistant-body">
      <p class="public-assistant-note">Ceritakan kebutuhan dan anggaranmu. Asisten akan mencocokkan dengan katalog yang tersedia.</p>
      <div class="public-assistant-log" role="log" aria-live="polite" aria-relevant="additions">
        <div class="public-assistant-message is-assistant">Halo! Laptopnya akan dipakai untuk apa, dan kisaran anggarannya berapa?</div>
      </div>
      <div class="public-assistant-prompts" aria-label="Contoh pertanyaan">
        <button type="button" data-prompt="Laptop untuk kuliah dan tugas, anggaran sekitar 4 juta">Kuliah · 4 jutaan</button>
        <button type="button" data-prompt="Saya butuh laptop untuk kerja kantor, apa yang cocok?">Kerja kantor</button>
        <button type="button" data-prompt="Laptop untuk desain ringan, rekomendasinya apa?">Desain ringan</button>
        <button type="button" data-prompt="Saya ingin laptop untuk bermain game, apa yang tersedia?">Main game</button>
      </div>
      <form class="public-assistant-form">
        <label class="visually-hidden" for="public-assistant-message">Pertanyaan tentang laptop</label>
        <textarea id="public-assistant-message" name="message" maxlength="500" rows="2" placeholder="Contoh: untuk kuliah, budget maksimal 5 juta…" required></textarea>
        <button class="btn primary" type="submit">Kirim</button>
      </form>
      <p class="public-assistant-status" role="status"></p>
      <small class="public-assistant-disclaimer">Pertanyaan diproses layanan AI. Harga mengikuti katalog saat dikirim dan stok dapat berubah; konfirmasi ke cabang sebelum datang. Jangan sertakan nomor telepon atau data pribadi.</small>
    </div>`;
  dialog.querySelector('header button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();

  const log = dialog.querySelector('.public-assistant-log');
  const form = dialog.querySelector('.public-assistant-form');
  const messageField = form.elements.message;
  const sendButton = form.querySelector('button[type="submit"]');
  const status = dialog.querySelector('.public-assistant-status');
  const history = [];
  const addMessage = (role, content, recommendations = []) => {
    const bubble = document.createElement('div');
    bubble.className = 'public-assistant-message ' + (role === 'user' ? 'is-user' : 'is-assistant');
    const text = document.createElement('p');
    text.textContent = content;
    bubble.append(text);
    if (role === 'assistant' && recommendations.length) {
      const cards = document.createElement('div');
      cards.className = 'public-assistant-recommendations';
      recommendations.forEach((recommendation) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'public-assistant-product';
        const image = document.createElement('span');
        image.className = 'public-assistant-product-photo';
        if (recommendation.image_path) {
          const img = document.createElement('img');
          img.src = publicProductPhotoUrl(recommendation.image_path);
          img.alt = '';
          img.loading = 'lazy';
          image.append(img);
        } else image.textContent = 'Digital Laptop';
        const details = document.createElement('span');
        details.className = 'public-assistant-product-details';
        const name = document.createElement('strong');
        name.textContent = recommendation.name || [recommendation.brand, recommendation.model].filter(Boolean).join(' ') || 'Laptop';
        const price = document.createElement('b');
        price.textContent = money(recommendation.public_price);
        const availability = document.createElement('small');
        availability.textContent = (recommendation.available_branches || []).length
          ? 'Tersedia di ' + recommendation.available_branches.join(', ')
          : 'Cek ketersediaan di toko';
        const specSummary = Object.entries(recommendation.specifications || {}).slice(0, 2)
          .map(([key, value]) => key.toLocaleUpperCase('id') + ' ' + value).join(' · ');
        details.append(name, price);
        if (specSummary) {
          const specs = document.createElement('small');
          specs.textContent = specSummary;
          details.append(specs);
        }
        details.append(availability);
        const arrow = document.createElement('span');
        arrow.className = 'public-assistant-product-arrow';
        arrow.textContent = 'Lihat →';
        card.append(image, details, arrow);
        card.addEventListener('click', () => {
          dialog.close();
          const product = products.find((item) => item.product_id === recommendation.id);
          if (product) onProduct(product);
          else location.assign('/produk/' + encodeURIComponent(recommendation.id));
        });
        cards.append(card);
      });
      bubble.append(cards);
    }
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
  };

  const send = async () => {
    const message = messageField.value.trim();
    if (message.length < 2 || sendButton.disabled) return;
    addMessage('user', message);
    messageField.value = '';
    status.textContent = 'Asisten sedang mencocokkan kebutuhan dengan katalog…';
    sendButton.disabled = true;
    messageField.disabled = true;
    try {
      const response = await fetch('/api/public-ai-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history: history.slice(-6), branch: branch || '' }),
        signal: AbortSignal.timeout(30000),
      });
      const result = await response.json();
      if (!dialog.isConnected) return;
      if (!response.ok) throw new Error(result.error || 'Asisten belum dapat menjawab. Coba lagi.');
      const recommendations = Array.isArray(result.recommendations)
        ? result.recommendations.filter((item) => item && typeof item.id === 'string').slice(0, 3)
        : [];
      const answer = String(result.reply || 'Saya belum menemukan jawaban yang tepat. Boleh ceritakan kebutuhan laptopnya lebih spesifik?');
      addMessage('assistant', answer, recommendations);
      history.push({ role: 'user', content: message }, { role: 'assistant', content: answer });
      if (history.length > 8) history.splice(0, history.length - 8);
      status.textContent = '';
    } catch (error) {
      if (!dialog.isConnected) return;
      status.textContent = error.name === 'TimeoutError' || error.name === 'AbortError'
        ? 'Koneksi agak lama. Coba kirim pertanyaan sekali lagi.'
        : error.message || 'Asisten belum bisa dihubungi. Coba lagi sebentar.';
    } finally {
      if (dialog.isConnected) {
        sendButton.disabled = false;
        messageField.disabled = false;
        messageField.focus();
      }
    }
  };
  form.addEventListener('submit', (event) => { event.preventDefault(); send(); });
  dialog.querySelectorAll('[data-prompt]').forEach((button) => button.addEventListener('click', () => {
    messageField.value = button.dataset.prompt;
    form.requestSubmit();
  }));
  messageField.focus();
}

function mountPublicCatalogAssistant({ products, branch }) {
  document.querySelector('.public-assistant-float')?.remove();
  const widget = document.createElement('aside');
  widget.className = 'public-assistant-float';
  widget.setAttribute('aria-label', 'Asisten pemilihan laptop');
  widget.innerHTML = `<button type="button" class="public-assistant-float-message" data-open-public-assistant>
      TANYAKAN SAYA KEBUTUHAN LAPTOP ANDA
    </button>
    <button type="button" class="public-assistant-float-bot" data-open-public-assistant aria-label="Buka asisten laptop">
      <img class="public-assistant-bot-art" src="/public-assistant-robot.jpg" alt="" />
    </button>`;
  document.body.append(widget);
  widget.querySelectorAll('[data-open-public-assistant]').forEach((button) => button.addEventListener('click', () => {
    openCatalogAssistant({ products, branch, onProduct: showPublicProduct });
  }));
}

function customerPortal(tracking) {
  root.innerHTML = `<main class="catalog-page storefront" id="storefront-top">
    <header class="storefront-header">
      <a class="storefront-brand" href="${tracking ? '/' : '#storefront-top'}"><img src="/store-logo-transparent.png" alt="" width="64" height="64" /><span>Digital Laptop <small>Jombang</small></span></a>
      <nav aria-label="Navigasi toko">
        <a href="/" ${tracking ? '' : 'aria-current="page"'}>Katalog</a>
        <a href="/lacak-servis" ${tracking ? 'aria-current="page"' : ''}>Lacak servis</a>
      </nav>
      <a class="storefront-staff" href="/petugas">Masuk petugas</a>
    </header>
    ${tracking ? '' : `<section class="storefront-hero" aria-label="Promosi Digital Laptop">
      <div class="storefront-slide">
        <div data-slide-content></div>
        <div class="storefront-slide-controls">
          <button type="button" data-slide-prev aria-label="Slide sebelumnya">←</button>
          <span data-slide-position></span>
          <button type="button" data-slide-next aria-label="Slide berikutnya">→</button>
          <button type="button" data-slide-toggle>Jeda</button>
        </div>
      </div>
      <div class="storefront-media" aria-hidden="true">
        <img src="/storefront-slide-1.webp" alt="" fetchpriority="high" />
      </div>
    </section>`}
    <section class="storefront-content" id="customer-content"></section>
    <footer class="storefront-footer">
      <div class="storefront-footer-main">
        <div class="storefront-footer-brand"><img src="/store-logo-transparent.png" alt="" width="40" height="40" />
          <div><strong>Digital Laptop Jombang</strong><span>${tracking ? 'Lacak status servis laptop' : 'Katalog laptop dan layanan servis'}</span></div>
        </div>
        <nav aria-label="Tautan di bagian bawah"><a href="/catalog">Katalog laptop</a><a href="/lacak-servis">Lacak servis</a><a data-storefront-contact hidden target="_blank" rel="noopener noreferrer">WhatsApp toko</a></nav>
      </div>
      <div class="storefront-footer-bottom"><small>&copy; ${new Date().getFullYear()} Digital Laptop Jombang</small><a href="#storefront-top">Kembali ke atas &uarr;</a></div>
    </footer>
  </main>`;
  const panel = root.querySelector('#customer-content');
  if (tracking) {
    panel.innerHTML = '<h2>Lacak servis</h2><form class="form-grid"><div class="field"><label for="tracking-code">Kode pelacakan</label><input id="tracking-code" name="code" required /></div><div><button class="btn primary">Lacak</button></div></form><div id="tracking-result" aria-live="polite"></div>';
    const form = panel.querySelector('form');
    form.code.value = new URLSearchParams(location.hash.slice(1)).get('kode') || '';
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const result = panel.querySelector('#tracking-result');
      const code = form.code.value.trim().toUpperCase();
      const short = /^DGL-[0-9A-F]{10}$/.test(code);
      if (!short && !/^[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(code)) {
        result.textContent = 'Masukkan kode dari bukti servis, misalnya DGL-83A7629F04.';
        return;
      }
      result.textContent = 'Memeriksa status…';
      const rpc = short ? 'customer_service_status_short' : 'customer_service_status';
      const {data, error} = await supabase.rpc(rpc, { _code: code });
      if (form.code.value.trim().toUpperCase() !== code) return;
      const ticket = data?.[0];
      result.innerHTML = error ? '<p>Status belum bisa dimuat. Coba lagi.</p>' : ticket
        ? `<div class="notice"><b>${esc(ticket.ticket_number)}</b> · ${esc(statusText[ticket.status] || ticket.status)}<br>${esc(ticket.branch)} · ${new Date(ticket.updated_at).toLocaleString('id-ID')}</div>`
        : '<p>Kode pelacakan tidak ditemukan.</p>';
    });
    if (form.code.value) form.requestSubmit();
    return;
  }
  startStorefrontSlides(root.querySelector('.storefront-hero'));
  const orderToken = new URLSearchParams(location.hash.slice(1)).get('pesanan');
  if (orderToken && /^[a-f0-9-]{36}$/i.test(orderToken)) openCatalogCheckout({ token: orderToken });
  panel.id = 'produk';
  panel.innerHTML = '<h2>Katalog produk</h2><p role="status">Memuat produk…</p>';
  const sharedParams = new URLSearchParams(location.search);
  const sharedProductId = sharedParams.get('produk') || location.pathname.match(/^\/produk\/([a-f0-9-]+)\/?$/i)?.[1];
  const sharedPrice = Number(sharedParams.get('harga'));

  const loadCatalog = async () => {
    const storefront = await supabase.rpc('customer_catalog_storefront');
    if (storefront.error?.code !== 'PGRST202') return storefront;
    const shareable = await supabase.rpc('customer_catalog_share');
    if (shareable.error?.code !== 'PGRST202') return shareable;
    const promotion = await supabase.rpc('customer_catalog_promotions');
    if (promotion.error?.code !== 'PGRST202') return promotion;
    const gallery = await supabase.rpc('customer_catalog_gallery');
    if (gallery.error?.code !== 'PGRST202') return gallery;
    const result = await supabase.rpc('customer_catalog_details');
    if (result.error?.code === 'PGRST202') return supabase.rpc('customer_catalog');
    return result;
  };
  loadCatalog().then(({data, error}) => {
    if (error) {
      panel.innerHTML = '<h2>Katalog produk</h2><p role="alert">Katalog belum bisa dimuat.</p><button class="btn" type="button">Coba lagi</button>';
      panel.querySelector('button').addEventListener('click', () => customerPortal(false));
      return;
    }
    const allProducts = data || [];
    const requestedCatalogBranch = sharedParams.get('cabang')?.trim() || '';
    const branchMatch = (value) => String(value || '').trim().toLocaleLowerCase('id') === requestedCatalogBranch.toLocaleLowerCase('id');
    const products = requestedCatalogBranch
      ? allProducts.filter(product => (product.available_branches || []).some(branchMatch))
        .map(product => ({ ...product, available_branches: [requestedCatalogBranch] }))
      : allProducts;
    mountPublicCatalogAssistant({ products, branch: requestedCatalogBranch });
    const catalogHeading = requestedCatalogBranch ? `Katalog Cabang ${esc(requestedCatalogBranch)}` : 'Katalog produk';
    const storePhone = allProducts.map((product) => String(product.phone || '').replace(/\D/g, '').replace(/^0/, '62')).find(Boolean);
    if (storePhone) {
      const contact = root.querySelector('[data-storefront-contact]');
      contact.href = `https://wa.me/${storePhone}`;
      contact.hidden = false;
    }
    const sharedProduct = sharedProductId && products.find((product) => product.product_id === sharedProductId);
    const defaultSort = sharedProductId && !sharedProduct && Number.isFinite(sharedPrice) && sharedPrice > 0 ? '' : 'asc';
    const unavailableNotice = sharedProductId && !sharedProduct
      ? '<p class="notice" role="status">Produk dari link ini sudah tidak tersedia di katalog.</p>' : '';
    if (!products.length) {
      panel.innerHTML = `<h2>${catalogHeading}</h2>${unavailableNotice}<p>${requestedCatalogBranch ? `Belum ada laptop siap jual di ${esc(requestedCatalogBranch)} saat ini.` : 'Belum ada produk siap jual di katalog publik. Silakan cek kembali nanti.'}</p>${requestedCatalogBranch ? '<a class="btn" href="/catalog">Lihat katalog semua cabang</a>' : ''}`;
      if (unavailableNotice) panel.scrollIntoView();
      return;
    }
    const catalogOptions = (values) => [...new Map(values.filter(Boolean).map((value) =>
      [value.toLocaleLowerCase('id'), value])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'id', { numeric: true }));
    const brands = catalogOptions(products.map((product) => product.brand?.trim()));
    const processorByProduct = new Map(products.map((product) => [product, catalogProcessorFamily(product.specifications?.processor)]));
    const processors = catalogOptions([...processorByProduct.values()]);
    const quickFilterRow = (label, group, options) => options.length ? `<div class="storefront-quick-row" role="group" aria-label="${label}">
      <span>${label}</span><div class="storefront-quick-buttons">
        ${options.map(([value, name]) => `<button type="button" data-quick-${group}="${esc(value)}" aria-pressed="false">${esc(name)}</button>`).join('')}
      </div></div>` : '';
    const hasPromo = (product) => publicRetailPrice(product) < Number(product.retail_price);
    panel.innerHTML = `<h2>${catalogHeading}</h2>
      ${unavailableNotice}
      <div class="storefront-filter-panel">
        <div class="storefront-filters">
          <input type="search" aria-label="Cari laptop" placeholder="Cari laptop atau spek" />
        </div>
        <details class="storefront-filter-options" open>
          <summary>Filter <span data-filter-badge hidden></span></summary>
          <div class="storefront-sort">
            <select aria-label="Urutkan produk"><option value="">Urutan katalog</option><option value="asc">Harga terendah · disarankan</option><option value="desc">Harga tertinggi</option></select>
          </div>
          <div class="storefront-quick">
            ${quickFilterRow('Merek', 'brand', brands)}
            ${quickFilterRow('Prosesor', 'processor', processors)}
          </div>
          <div class="storefront-quick storefront-quick-secondary">
            ${quickFilterRow('Kebutuhan', 'need', catalogNeeds)}
            ${quickFilterRow('Anggaran', 'budget', catalogBudgets)}
          </div>
        </details>
      </div>
      <div class="storefront-results-toolbar">
        <p class="storefront-count" role="status"></p>
        ${products.some(hasPromo) ? '<button type="button" data-quick-promo aria-pressed="false">Sedang promo</button>' : ''}
        <button type="button" data-reset-catalog hidden>Reset filter</button>
      </div>
      <div class="storefront-grid"></div>
      `;
    const search = panel.querySelector('input');
    const sort = panel.querySelector('select');
    sort.value = defaultSort;
    const grid = panel.querySelector('.storefront-grid');
    const count = panel.querySelector('.storefront-count');
    const brandButtons = [...panel.querySelectorAll('[data-quick-brand]')];
    const processorButtons = [...panel.querySelectorAll('[data-quick-processor]')];
    const promoButton = panel.querySelector('[data-quick-promo]');
    const reset = panel.querySelector('[data-reset-catalog]');
    const needButtons = [...panel.querySelectorAll('[data-quick-need]')];
    const budgetButtons = [...panel.querySelectorAll('[data-quick-budget]')];
    const mobileCatalog = matchMedia('(max-width: 760px)');
    const filterOptions = panel.querySelector('.storefront-filter-options');
    const filterBadge = filterOptions.querySelector('[data-filter-badge]');
    filterOptions.open = !mobileCatalog.matches;
    let brand = '';
    let processor = '';
    let need = '';
    let budget = '';
    let promoOnly = false;
    const matchesSearch = (product, query) => {
      const text = [product.name, product.brand, product.model, processorByProduct.get(product),
        ...Object.values(product.specifications || {})].join(' ').toLocaleLowerCase('id');
      return query.split(/\s+/).every((term) => text.includes(term));
    };
    const render = () => {
      const query = search.value.trim().toLocaleLowerCase('id');
      const priceBand = catalogBudgets.find(([id]) => id === budget);
      const results = products.filter((product) =>
        (!brand || product.brand?.trim().toLocaleLowerCase('id') === brand) &&
        (!processor || processorByProduct.get(product).toLocaleLowerCase('id') === processor) &&
        (!need || catalogNeedReason(product, need)) &&
        (!priceBand || (publicRetailPrice(product) >= priceBand[2] && publicRetailPrice(product) < priceBand[3])) &&
        (!promoOnly || hasPromo(product)) &&
        (!query || matchesSearch(product, query)));
      brandButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.quickBrand === brand)));
      processorButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.quickProcessor === processor)));
      needButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.quickNeed === need)));
      budgetButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.quickBudget === budget)));
      promoButton?.setAttribute('aria-pressed', String(promoOnly));
      const activeFilters = [brand, processor, need, budget, promoOnly ? 'promo' : '', sort.value !== defaultSort ? 'sort' : ''].filter(Boolean).length;
      filterBadge.hidden = !activeFilters;
      filterBadge.textContent = activeFilters;
      reset.hidden = !(query || brand || processor || need || budget || promoOnly || sort.value !== defaultSort);
      if (sort.value) results.sort((a, b) => (publicRetailPrice(a) - publicRetailPrice(b)) * (sort.value === 'asc' ? 1 : -1));
      else if (sharedProductId && !sharedProduct && Number.isFinite(sharedPrice) && sharedPrice > 0) {
        results.sort((a, b) => Math.abs(publicRetailPrice(a) - sharedPrice) - Math.abs(publicRetailPrice(b) - sharedPrice));
      }
      count.textContent = results.length ? `${results.length} produk` : 'Produk yang cocok belum ditemukan.';
      grid.innerHTML = results.map(product => {
        const specs = pamphletSpecs.flatMap(([key, label]) => {
          const value = product.specifications?.[key]?.trim();
          return value && ['processor', 'ram', 'storage', 'display'].includes(key) ? [[label, value]] : [];
        });
        const reason = need && catalogNeedReason(product, need);
        const branches = product.available_branches || [];
        const location = branches.length === 1 ? branches[0] : branches.length ? `Tersedia di ${branches.length} cabang` : '';
        return `<button type="button" class="storefront-card" data-public-product aria-label="Lihat produk ${esc(product.name)}">
          <span class="storefront-photo">${product.image_path ? `<img loading="lazy" decoding="async" src="${esc(publicProductPhotoUrl(product.image_path))}" alt="" />` : '<span>Foto belum tersedia</span>'}</span>
          <span class="storefront-card-body">
            <span class="storefront-product-name">${esc(product.name)}</span>
            ${publicPriceMarkup(product)}
            ${location ? `<small class="storefront-stock-label">${esc(location)}</small>` : ''}
            ${reason ? `<small class="storefront-stock-label">${esc(reason)}</small>` : ''}
            ${specs.length ? `<span class="storefront-specs">
              ${specs.map(([label, value]) => `<span><b>${label}</b> ${esc(value)}</span>`).join('')}
            </span>` : ''}
          </span>
          <span class="storefront-card-action">Lihat produk <span aria-hidden="true">→</span></span>
        </button>`;
      }).join('');
      grid.querySelectorAll('[data-public-product]').forEach((button, index) => {
        button.addEventListener('click', () => showPublicProduct(results[index]));
      });
    };
    const renderFirstPage = render;
    brandButtons.forEach((button) => button.addEventListener('click', () => {
      brand = brand === button.dataset.quickBrand ? '' : button.dataset.quickBrand;
      renderFirstPage();
    }));
    processorButtons.forEach((button) => button.addEventListener('click', () => {
      processor = processor === button.dataset.quickProcessor ? '' : button.dataset.quickProcessor;
      renderFirstPage();
    }));
    needButtons.forEach((button) => button.addEventListener('click', () => {
      need = need === button.dataset.quickNeed ? '' : button.dataset.quickNeed;
      renderFirstPage();
    }));
    budgetButtons.forEach((button) => button.addEventListener('click', () => {
      budget = budget === button.dataset.quickBudget ? '' : button.dataset.quickBudget;
      renderFirstPage();
    }));
    promoButton?.addEventListener('click', () => { promoOnly = !promoOnly; renderFirstPage(); });
    reset.addEventListener('click', () => {
      search.value = '';
      brand = processor = need = budget = '';
      sort.value = defaultSort;
      promoOnly = false;
      renderFirstPage();
      search.focus();
    });
    const viewportListener = new AbortController();
    mobileCatalog.addEventListener('change', (event) => {
      if (!panel.isConnected) { viewportListener.abort(); return; }
      filterOptions.open = !event.matches;
    }, { signal: viewportListener.signal });
    search.addEventListener('input', renderFirstPage);
    sort.addEventListener('change', renderFirstPage);
    renderFirstPage();
    if (sharedProductId) panel.scrollIntoView();
    if (sharedProduct) showPublicProduct(sharedProduct);
  });

}

function productWhatsAppShareUrl(product) {
  if (!product.product_id) return '';
  const url = new URL(`/produk/${encodeURIComponent(product.product_id)}`, location.origin);
  url.searchParams.set('harga', publicRetailPrice(product));
  const message = `Lihat ${product.name} di katalog Digital Laptop Jombang: ${url.href}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

function publicProductPhotoUrl(path) {
  return `/foto-produk?${new URLSearchParams({ path, v: '2' })}`;
}

const catalogOrderStatus = {
  awaiting_payment: 'Menunggu pembayaran', review: 'Menunggu verifikasi', expired: 'Reservasi berakhir',
  late: 'Bukti terlambat · perlu ditangani petugas', paid: 'Lunas', rejected: 'Verifikasi ditolak',
};

async function catalogProofBase64(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Pilih gambar JPG, PNG, atau WebP maksimal 10 MB.');
  }
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const [, encoded] = canvas.toDataURL('image/jpeg', .75).split(',');
    if (!encoded || encoded.length > 480000) throw new Error('Bukti pembayaran terlalu besar. Coba tangkapan layar yang lebih kecil.');
    return encoded;
  } finally {
    bitmap.close();
  }
}

function openCatalogCheckout({ product, branch, token = crypto.randomUUID() }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'public-product-dialog catalog-checkout';
  dialog.setAttribute('aria-labelledby', 'checkout-title');
  dialog.innerHTML = `<header><h2 id="checkout-title">Pesanan QRIS</h2><button type="button" aria-label="Tutup">×</button></header>
    <div class="catalog-checkout-body"><div data-checkout-content></div><p role="status" data-checkout-message></p></div>`;
  let expiryTimer;
  dialog.querySelector('header button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { clearTimeout(expiryTimer); dialog.remove(); }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  const content = dialog.querySelector('[data-checkout-content]');
  const message = dialog.querySelector('[data-checkout-message]');
  const run = async (button, action) => {
    if (button) button.disabled = true;
    message.textContent = 'Memproses…';
    try {
      await action();
      message.textContent = '';
    } catch (error) {
      message.textContent = error.message || 'Pesanan belum bisa diproses. Coba lagi.';
    } finally {
      if (button) button.disabled = false;
    }
  };
  const refresh = async () => {
    const order = checkError(await supabase.rpc('catalog_order_status', { _token: token }));
    if (!order) throw new Error('Pesanan tidak ditemukan.');
    render(order);
  };
  const render = (order) => {
    if (!dialog.isConnected) return;
    clearTimeout(expiryTimer);
    const awaiting = order.status === 'awaiting_payment';
    const expired = order.status === 'expired';
    if (awaiting) expiryTimer = setTimeout(() => {
      const payment = content.querySelector('.catalog-qris');
      if (payment) payment.hidden = true;
      // Keep a proof already selected in the form intact.
      message.textContent = 'Waktu bayar habis. Jika telanjur membayar, kirim bukti untuk ditinjau petugas.';
    }, Math.max(0, new Date(order.expires_at).getTime() - Date.now()));
    const link = new URL('/catalog', location.origin);
    link.hash = new URLSearchParams({ pesanan: token });
    content.innerHTML = `<p><strong>${esc(order.product)}</strong> · ${esc(order.branch)}</p>
      <p class="catalog-order-number">${esc(order.number)}</p>
      <p><strong>${money(order.amount)}</strong> · ${esc(catalogOrderStatus[order.status] || order.status)}</p>
      ${order.note ? `<p>${esc(order.note)}</p>` : ''}
      ${awaiting ? `<p>Bayar sebelum ${new Date(order.expires_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}. Masukkan nominal persis seperti di atas.</p>
        <div class="catalog-qris"><img src="/store-qris.svg" alt="QRIS Digital Laptop" /><a href="/store-qris.svg" download>Unduh QRIS toko</a></div>` : ''}
      ${expired ? '<p>Waktu pembayaran sudah habis. Jika telanjur membayar, kirim bukti agar petugas bisa menindaklanjuti.</p>' : ''}
      ${awaiting || expired ? `<details class="catalog-proof"><summary>${awaiting ? 'Saya sudah bayar' : 'Saya telanjur membayar'}</summary>
        <form><div class="field"><label for="catalog-proof-file">Bukti pembayaran</label>
        <input id="catalog-proof-file" name="proof" type="file" accept="image/jpeg,image/png,image/webp" required /></div>
        <button type="submit" class="btn primary">Kirim bukti bayar</button></form></details>` : ''}
      <div class="catalog-order-tools"><button type="button" class="btn" data-order-refresh>Perbarui status</button>
        <button type="button" class="btn" data-order-link>Salin tautan pesanan</button></div>
      <input data-order-link-copy aria-label="Tautan pesanan" value="${esc(link.href)}" readonly hidden />`;
    content.querySelector('[data-order-refresh]').addEventListener('click', (event) => run(event.currentTarget, refresh));
    content.querySelector('[data-order-link]').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(link.href);
        message.textContent = 'Tautan pesanan disalin.';
      } catch {
        const field = content.querySelector('[data-order-link-copy]');
        field.hidden = false;
        field.select();
      }
    });
    content.querySelector('.catalog-proof form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      run(form.querySelector('button'), async () => {
        const proof = await catalogProofBase64(form.elements.proof.files[0]);
        render(checkError(await supabase.rpc('submit_catalog_proof', { _token: token, _proof: proof })));
      });
    });
  };
  if (!product) {
    content.innerHTML = '<button type="button" class="btn" data-retry-order>Coba muat status</button>';
    const retry = content.querySelector('button');
    retry.addEventListener('click', () => run(retry, refresh));
    run(retry, refresh);
    return;
  }
  content.innerHTML = `<p><strong>${esc(product.name)}</strong> · ${esc(branch)}</p>
    <form class="catalog-checkout-form">
      <div class="field"><label for="catalog-order-name">Nama pelanggan</label><input id="catalog-order-name" name="customer" autocomplete="name" required minlength="2" maxlength="100" /></div>
      <div class="field"><label for="catalog-order-phone">Nomor WhatsApp</label><input id="catalog-order-phone" name="phone" type="tel" autocomplete="tel" required maxlength="24" /></div>
      <button type="submit" class="btn primary">Buat pesanan &amp; lihat QRIS</button>
    </form>`;
  content.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    run(form.querySelector('button'), async () => {
      const order = checkError(await supabase.rpc('create_catalog_order', {
        _token: token, _product: product.product_id, _branch: branch, _name: data.get('customer'), _phone: data.get('phone'),
      }));
      const url = new URL(location.href);
      url.hash = new URLSearchParams({ pesanan: token });
      history.replaceState(null, '', url);
      render(order);
    });
  });
}

async function catalogOrdersPage(page) {
  const orders = checkError(await supabase.rpc('catalog_orders_dashboard')) || [];
  if (!page.isConnected) return;
  page.innerHTML = `${header('Pesanan online', 'Pembayaran QRIS dicocokkan dengan transaksi masuk di aplikasi merchant.',
    '<button type="button" class="btn" data-refresh-orders>Perbarui pesanan</button>')}
    <section class="panel"><div class="table-wrap"><table><thead><tr><th>Pesanan</th><th>Cabang</th><th>Pelanggan</th>
    <th>Total</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${orders.map(order => `<tr>
      <td><b>${esc(order.product_name)}</b><div class="field-hint catalog-order-number">${esc(order.number)}</div>
        ${order.barcode ? `<div class="field-hint">Barcode unit: ${esc(order.barcode)}</div>` : ''}
        <small>${new Date(order.created_at).toLocaleString('id-ID')}</small></td>
      <td>${esc(order.branch)}</td><td>${esc(order.customer_name)}<br><a href="https://wa.me/${esc(order.phone)}" target="_blank" rel="noopener noreferrer">${esc(order.phone)}</a></td>
      <td>${money(order.amount)}</td><td>${esc(catalogOrderStatus[order.status] || order.status)}
        ${order.payment_reference || order.review_note ? `<div class="field-hint">${esc(order.payment_reference || order.review_note)}</div>` : ''}</td>
      <td><div class="actions-cell">${order.has_proof ? `<button type="button" class="small-btn" data-order-proof="${esc(order.id)}">Lihat bukti</button>` : ''}
        ${canSelectBranches() && order.status === 'review' ? `<button type="button" class="small-btn" data-approve-order="${esc(order.id)}">Verifikasi lunas</button>` : ''}
        ${canSelectBranches() && ['review','late'].includes(order.status) ? `<button type="button" class="small-btn danger" data-reject-order="${esc(order.id)}">Tolak bukti</button>` : ''}</div></td>
    </tr>`).join('') || '<tr><td colspan="6">Belum ada pesanan online.</td></tr>'}</tbody></table></div></section>`;
  page.querySelector('[data-refresh-orders]').addEventListener('click', () => showPage('orders'));
  page.querySelectorAll('[data-order-proof]').forEach(button => button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const proof = checkError(await supabase.rpc('catalog_order_proof', { _id: button.dataset.orderProof }));
      if (!proof) throw new Error('Bukti pembayaran tidak tersedia.');
      if (button.isConnected && state.page === 'orders') openModal('Bukti pembayaran QRIS', '',
        `<img class="catalog-proof-image" alt="Bukti pembayaran pelanggan" src="data:image/jpeg;base64,${esc(proof.replace(/\s/g, ''))}" />`);
    } catch (error) {
      toast(error.message, true);
    } finally {
      button.disabled = false;
    }
  }));
  page.querySelectorAll('[data-approve-order], [data-reject-order]').forEach(button => button.addEventListener('click', () => {
    const approve = Boolean(button.dataset.approveOrder);
    const order = orders.find(item => item.id === (button.dataset.approveOrder || button.dataset.rejectOrder));
    if (!order || !canSelectBranches()) return;
    const label = approve ? 'Referensi transaksi merchant' : 'Alasan penolakan untuk pelanggan';
    openModal(approve ? 'Verifikasi pembayaran QRIS' : 'Tolak bukti pembayaran',
      approve ? 'Cocokkan nominal dan referensi dengan transaksi masuk di aplikasi merchant.' : 'Alasan penolakan akan tampil di status pesanan pelanggan.',
      `<div class="notice"><b>${esc(order.product_name)}</b> · ${esc(order.branch)} · ${money(order.amount)}</div>
      <div class="field"><label for="catalog-review-value">${label}</label><input id="catalog-review-value" name="value" required minlength="3" maxlength="250" /></div>
      ${approve ? '<label><input type="checkbox" required /> Uang dengan nominal ini sudah masuk ke akun merchant.</label>' : ''}`,
      async form => {
        checkError(await supabase.rpc('review_catalog_order', { _id: order.id, _approve: approve, _value: form.get('value') }));
        toast(approve ? 'Pembayaran diverifikasi dan penjualan dicatat.' : 'Bukti pembayaran ditolak.');
        if (state.page === 'orders') await showPage('orders');
      }, approve ? 'Konfirmasi lunas' : 'Tolak bukti');
  }));
}

function showPublicProduct(product) {
  const photos = [...new Set([product.image_path, ...(product.gallery_paths || [])].filter(Boolean))].slice(0, MAX_PRODUCT_GALLERY_PHOTOS + 1);
  const specs = pamphletSpecs.flatMap(([key, label]) => {
    const value = product.specifications?.[key]?.trim();
    return value ? [[label, value]] : [];
  });
  if (product.brand) specs.unshift(['Merek', product.brand]);
  if (product.model) specs.push(['Tipe', product.model]);
  if (Number(product.warranty_months) > 0) specs.push(['Garansi', `${Number(product.warranty_months)} bulan`]);
  const phone = String(product.phone || '').replace(/\D/g, '').replace(/^0/, '62');
  const availableBranches = product.available_branches || [];
  const inquiryUrl = (branch) => `https://wa.me/${phone}?text=${encodeURIComponent(
    `Halo, saya tertarik dengan ${product.name} di katalog${branch ? ` di ${branch}` : ''}. Apakah stoknya masih tersedia? Bisa kirim foto kondisi terbaru?`
  )}`;
  const shareUrl = productWhatsAppShareUrl(product);
  const dialog = document.createElement('dialog');
  dialog.className = 'public-product-dialog';
  dialog.setAttribute('aria-labelledby', 'public-product-title');
  dialog.innerHTML = `
    <header><h2 id="public-product-title">${esc(product.name)}</h2><button type="button" aria-label="Tutup detail">×</button></header>
    <div class="public-product-layout">
      <div class="public-product-media">
        <div class="public-product-photos" aria-label="Galeri foto produk">
          ${photos.map((path, index) => `<img src="${esc(publicProductPhotoUrl(path))}" alt="${esc(product.name)} · Foto ${index + 1}" ${index ? 'loading="lazy"' : ''} />`).join('') || '<p>Foto belum tersedia.</p>'}
        </div>
        ${photos.length ? '<button type="button" class="public-product-photo-expand" data-public-photo-expand>⤢ Perbesar foto</button>' : ''}
        ${photos.length > 1 ? `<div class="public-product-thumbs" aria-label="Pilih foto">${photos.map((path, index) =>
          `<button type="button" aria-label="Foto ${index + 1}" aria-pressed="${index === 0}"><img src="${esc(publicProductPhotoUrl(path))}" alt="" /></button>`).join('')}</div>` : ''}
      </div>
      <div>
        <div class="public-product-price">${publicPriceMarkup(product)}</div>
        ${availableBranches.length ? `<div class="public-product-availability">
          <label for="public-product-branch">Tersedia di cabang</label>
          <select id="public-product-branch">${availableBranches.map((branch) => `<option>${esc(branch)}</option>`).join('')}</select>
        </div>` : ''}
        <div class="public-product-tabs" aria-label="Informasi produk">
          <button type="button" data-product-info="specs" aria-pressed="true">Spesifikasi</button>
          <button type="button" data-product-info="description" aria-pressed="false">Deskripsi</button>
        </div>
        <section class="public-product-info" data-product-panel="specs" aria-label="Spesifikasi">
          ${specs.length ? `<dl>${specs.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>` : '<p>Spesifikasi belum tersedia.</p>'}
        </section>
        <section class="public-product-info" data-product-panel="description" aria-label="Deskripsi" hidden tabindex="0"><p>${esc(product.description?.trim() || 'Kondisi dan kelengkapan bisa ditanyakan ke toko.')}</p></section>
      </div>
    </div>
    ${phone || shareUrl || availableBranches.length ? `<footer>
      ${availableBranches.length ? '<button type="button" class="btn primary" data-order-product>Pesan &amp; bayar QRIS</button>' : ''}
      ${phone ? `<a class="btn primary" data-product-inquiry href="${esc(inquiryUrl(availableBranches[0]))}" target="_blank" rel="noopener noreferrer">Tanya stok unit ini</a>` : ''}
      ${shareUrl ? `<a class="btn" href="${esc(shareUrl)}" target="_blank" rel="noopener noreferrer">Bagikan link ke WhatsApp</a>` : ''}
    </footer>` : ''}`;
  dialog.querySelector('[data-order-product]')?.addEventListener('click', () => {
    const branch = dialog.querySelector('#public-product-branch').value;
    dialog.close();
    openCatalogCheckout({ product, branch });
  });
  const inquiryLink = dialog.querySelector('[data-product-inquiry]');
  if (inquiryLink) dialog.querySelector('#public-product-branch')?.addEventListener('change', (event) => {
    inquiryLink.href = inquiryUrl(event.target.value);
  });
  dialog.querySelector('header button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  const gallery = dialog.querySelector('.public-product-photos');
  const thumbs = [...dialog.querySelectorAll('.public-product-thumbs button')];
  const openPhotoPreview = (initialIndex) => {
    if (!photos.length) return;
    const preview = document.createElement('dialog');
    preview.className = 'public-photo-preview';
    preview.setAttribute('aria-label', `Foto produk ${product.name}`);
    preview.innerHTML = `<header><strong>${esc(product.name)}</strong><button type="button" data-preview-close aria-label="Tutup foto">×</button></header>
      <div class="public-photo-preview-stage">
        <button type="button" data-preview-prev aria-label="Foto sebelumnya">‹</button>
        <figure><img alt="" /></figure>
        <button type="button" data-preview-next aria-label="Foto berikutnya">›</button>
      </div>
      <footer><span data-preview-count></span><small>Geser foto atau gunakan tombol panah untuk melihat foto lainnya.</small></footer>`;
    const image = preview.querySelector('figure img');
    const count = preview.querySelector('[data-preview-count]');
    let activeIndex = Math.max(0, Math.min(initialIndex, photos.length - 1));
    const showPhoto = (index) => {
      activeIndex = (index + photos.length) % photos.length;
      image.src = publicProductPhotoUrl(photos[activeIndex]);
      image.alt = `${product.name} · Foto ${activeIndex + 1}`;
      count.textContent = `Foto ${activeIndex + 1} dari ${photos.length}`;
    };
    showPhoto(activeIndex);
    preview.querySelector('[data-preview-prev]').hidden = photos.length < 2;
    preview.querySelector('[data-preview-next]').hidden = photos.length < 2;
    preview.querySelector('[data-preview-close]').addEventListener('click', () => preview.close());
    preview.querySelector('[data-preview-prev]').addEventListener('click', () => showPhoto(activeIndex - 1));
    preview.querySelector('[data-preview-next]').addEventListener('click', () => showPhoto(activeIndex + 1));
    preview.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft' && photos.length > 1) showPhoto(activeIndex - 1);
      if (event.key === 'ArrowRight' && photos.length > 1) showPhoto(activeIndex + 1);
    });
    preview.addEventListener('click', (event) => {
      if (event.target === preview) preview.close();
    });
    preview.addEventListener('close', () => preview.remove(), { once: true });
    document.body.append(preview);
    preview.showModal();
    preview.querySelector('[data-preview-close]').focus();
  };
  [...gallery.querySelectorAll('img')].forEach((image, index) => {
    image.tabIndex = 0;
    image.setAttribute('role', 'button');
    image.setAttribute('aria-label', `Perbesar foto ${index + 1}`);
    image.addEventListener('click', () => openPhotoPreview(index));
    image.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openPhotoPreview(index);
      }
    });
  });
  dialog.querySelector('[data-public-photo-expand]')?.addEventListener('click', () => {
    openPhotoPreview(Math.round(gallery.scrollLeft / gallery.clientWidth));
  });
  thumbs.forEach((button, index) => button.addEventListener('click', () => {
    gallery.scrollTo({ left: index * gallery.clientWidth });
  }));
  gallery.addEventListener('scroll', () => {
    const active = Math.round(gallery.scrollLeft / gallery.clientWidth);
    thumbs.forEach((button, index) => button.setAttribute('aria-pressed', index === active));
  }, { passive: true });
  const tabs = dialog.querySelectorAll('[data-product-info]');
  tabs.forEach(tab => tab.addEventListener('click', () => {
    tabs.forEach(button => button.setAttribute('aria-pressed', button === tab));
    dialog.querySelectorAll('[data-product-panel]').forEach(panel => {
      panel.hidden = panel.dataset.productPanel !== tab.dataset.productInfo;
    });
  }));
  document.body.append(dialog);
  dialog.showModal();
}

async function showServiceReceipt(ticket, kind, technicianName) {
  const handover = kind === 'handover';
  const shareReceipt = true;
  if (handover && ticket.status !== 'handed_over') return;
  const title = handover ? 'Nota serah terima selesai servis' : 'Invoice serah terima laptop servis';
  const logo = new URL('/store-logo-transparent.png', location.origin).href;
  const date = (value) => value ? new Date(value).toLocaleString('id-ID') : '—';
  const trackingCode = ticket.short_tracking_code || ticket.tracking_code;
  const link = trackingCode ? new URL('/lacak-servis', location.origin) : null;
  let qr;
  if (link) {
    link.hash = new URLSearchParams({ kode: trackingCode });
    const { default: QRCode } = await import('qrcode');
    qr = await QRCode.toDataURL(link.href, { width: 320 });
  }
  const whatsappBase = serviceCustomerWhatsApp(ticket);
  const shareText = [
    `Halo ${ticket.customer_name || ticket.customers?.name || ''}, berikut ${handover ? 'nota serah terima laptop selesai servis' : 'invoice penerimaan laptop servis'} dari ${state.organization.name}.`,
    `No. tiket: ${ticket.ticket_number}`,
    link?.href ? `Lacak servis: ${link.href}` : '',
    'PDF nota dapat dilampirkan melalui menu Bagikan PDF.',
  ].filter(Boolean).join('\n');
  const whatsapp = whatsappBase ? `${whatsappBase}?text=${encodeURIComponent(shareText)}` : '';
  const details = [
    ['Nama pelanggan', ticket.customer_name || ticket.customers?.name],
    ['No. HP / WhatsApp', ticket.customer_phone || ticket.customers?.phone],
    ['Unit / model', ticket.device_name],
    ['Nomor seri', ticket.serial_number],
    ['Diterima', date(ticket.created_at)],
    ['Petugas servis', technicianName || ticket.technician_name || 'Admin/Kasir toko'],
    ['Keluhan pelanggan', ticket.complaint, true],
  ];
  if (handover) {
    details.push(
      ['Diserahkan', date(ticket.handed_over_at)],
      ['Catatan teknisi', ticket.technician_note, true],
      ['Biaya akhir', money(ticket.final_cost ?? 0)],
      ['Total pembayaran tercatat', money(ticket.paid_amount ?? 0)],
      ['Sisa tagihan', money(Math.max(0, Number(ticket.final_cost ?? 0) - Number(ticket.paid_amount ?? 0)))],
    );
  } else {
    details.push(['Estimasi biaya tercatat', money(ticket.estimated_cost ?? 0)]);
  }
  const documentBody = `<article class="service-receipt">
    <header class="service-receipt-brand">
      <img src="${esc(logo)}" width="48" height="48" alt="" />
      <div><strong>${esc(state.organization.name)}</strong><div>${esc(branchName(ticket.branch_id))}</div></div>
    </header>
    <h2>${esc(title)}</h2>
    <p class="service-receipt-ticket">No. tiket <strong>${esc(ticket.ticket_number)}</strong></p>
    <dl>${details.map(([label, value, fullWidth]) => `<div${fullWidth ? ' class="service-receipt-wide"' : ''}><dt>${esc(label)}</dt><dd>${esc(value || '—')}</dd></div>`).join('')}</dl>
    ${link ? `<section class="service-receipt-tracking">
      <img width="120" height="120" src="${qr}" alt="QR pelacakan servis" />
      <div><strong>Lacak servis</strong><p>Pindai QR atau gunakan kode pelacakan berikut.</p>
      <p>${esc(trackingCode)}</p><a href="${esc(link.href)}">${esc(link.origin + link.pathname)}</a></div>
    </section>` : '<p>Kode pelacakan belum tersedia untuk tiket ini.</p>'}
  </article>`;
  const host = openModal(title, ticket.ticket_number, `${documentBody}
    ${shareReceipt ? `<section class="service-share-panel" aria-label="Bagikan nota servis">
      <strong>${handover ? 'Bagikan nota serah terima selesai servis' : 'Bagikan invoice penerimaan laptop servis'}</strong>
      <p class="field-hint" data-pdf-status role="status">Menyiapkan PDF…</p>
      <div class="actions-cell">
        <button type="button" class="btn primary" data-share-pdf hidden>Bagikan PDF / WhatsApp</button>
        <button type="button" class="btn" data-download-pdf disabled>Unduh PDF</button>
        ${whatsapp ? `<a class="btn" href="${esc(whatsapp)}" target="_blank" rel="noopener noreferrer">Buka WhatsApp pelanggan</a>` : ''}
      </div>
    </section>` : ''}
    ${link ? `<div class="field"><label for="service-tracking-link">Link pelacakan pelanggan</label><input id="service-tracking-link" value="${esc(link.href)}" readonly /></div>
    <button type="button" class="btn" id="copy-service-link">Salin link</button>` : ''}
    <button type="button" class="btn" id="print-service-receipt">Cetak bukti</button>`, null);
  host.querySelector('#print-service-receipt').addEventListener('click', () => {
    const narrow = printPreferences().receipt === '58';
    printDocument(title, documentBody, 'receipt', `
      .service-receipt{margin:12px auto;max-width:560px;line-height:1.35}
      .service-receipt-brand{display:grid;justify-items:center;gap:4px;text-align:center;border-bottom:1px solid #222;padding-bottom:9px;break-inside:avoid}
      .service-receipt-brand img{width:36px;height:36px;object-fit:contain}
      .service-receipt-brand strong{font-size:12px;letter-spacing:.025em}
      .service-receipt-brand strong + div{font-size:10px}
      .service-receipt h2{font-size:14px;margin:9px 0 3px;text-align:center}
      .service-receipt-ticket{margin:0;text-align:center;font-size:11px}
      .service-receipt dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 10px;margin:10px 0}
      .service-receipt dl div{border-bottom:1px solid #ccc;padding:5px 0;break-inside:avoid}
      .service-receipt-wide{grid-column:1 / -1}
      .service-receipt dt{font-size:10px;font-weight:700}
      .service-receipt dd{margin:1px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
      .service-receipt-tracking{display:grid;grid-template-columns:${narrow ? '1fr' : '96px minmax(0,1fr)'};align-items:center;justify-items:${narrow ? 'center' : 'start'};gap:6px;border:1px solid #ccc;padding:6px;break-inside:avoid;overflow-wrap:anywhere;text-align:${narrow ? 'center' : 'left'};font-size:10px}
      .service-receipt-tracking img{display:block;width:96px;max-width:100%;height:auto}
      .service-receipt-tracking p{margin:3px 0}
      .service-receipt-tracking a{color:inherit;text-decoration:none}
      @media print{.service-receipt{margin:0 auto}}
    `);
  });
  host.querySelector('#copy-service-link')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link.href); toast('Link pelacakan disalin.'); }
    catch { host.querySelector('#service-tracking-link').select(); }
  });
  if (shareReceipt) {
    const status = host.querySelector('[data-pdf-status]');
    const download = host.querySelector('[data-download-pdf]');
    const share = host.querySelector('[data-share-pdf]');
    try {
      const { createServiceReceiptPdf } = await import('./service-receipt-pdf.js');
      const data = await createServiceReceiptPdf({
        title, ticketNumber: ticket.ticket_number, organization: state.organization.name,
        branch: branchName(ticket.branch_id), details: [...details, ['Status servis', statusText[ticket.status]]],
        logo, qr, trackingCode, trackingUrl: link ? link.origin + link.pathname : '',
      });
      const filename = `${handover ? 'Nota-Selesai-Servis' : 'Invoice-Penerimaan-Servis'}-${ticket.ticket_number.replace(/[^\w-]/g, '-')}.pdf`;
      const file = new File([data], filename, { type: 'application/pdf' });
      const canShare = Boolean(navigator.share && navigator.canShare?.({ files: [file] }));
      status.textContent = canShare
        ? 'Tekan Bagikan PDF / WhatsApp, lalu pilih WhatsApp dan pelanggan. File PDF ikut terlampir.'
        : whatsapp ? 'Unduh PDF, buka WhatsApp pelanggan, lalu lampirkan PDF dari folder Unduhan.'
          : 'Nomor WhatsApp pelanggan belum tersedia atau tidak valid. PDF tetap bisa diunduh.';
      download.disabled = false;
      download.addEventListener('click', () => {
        const url = URL.createObjectURL(file);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      });
      share.hidden = !canShare;
      share.addEventListener('click', async () => {
        try { await navigator.share({ files: [file] }); }
        catch (error) {
          if (error.name !== 'AbortError') status.textContent = 'Berbagi tidak tersedia. Unduh PDF dan lampirkan di chat pelanggan.';
        }
      });
    } catch {
      status.textContent = 'PDF gagal dibuat. Tutup dan buka kembali bukti, atau gunakan Cetak bukti dan pilih Simpan sebagai PDF.';
    }
  }
}

async function start() {
  const route = location.pathname.replace(/\/$/, '');
  if (route === '' || route === '/catalog' || /^\/produk\/[a-f0-9-]+$/i.test(route) || route === '/lacak-servis') {
    if (!hasBackendConfig) return configurationScreen();
    return customerPortal(route === '/lacak-servis');
  }
  if (route === '/warranty') { location.replace('/'); return; }
  if (!hasBackendConfig) { configurationScreen(); return; }
  loading('Memeriksa sesi petugas.');
  let sessionTimeout;
  const { data, error } = await Promise.race([
    supabase.auth.getSession(),
    new Promise((_, reject) => {
      sessionTimeout = setTimeout(() => reject(new Error('Waktu pemeriksaan sesi habis.')), 10000);
    }),
  ]).finally(() => clearTimeout(sessionTimeout));
  if (error) { authScreen(error.message); return; }
  if (!data.session) { authScreen(); return; }
  state.user = data.session.user;
  await afterAuth();
  supabase.auth.onAuthStateChange((_event, session) => {
    if (!session) {
      try { clearCashierCache(localStorage, state.user?.id, state.organization?.id); }
      catch { toast('Cache kasir belum bisa dibersihkan pada perangkat ini.', true); }
      state.profile = null;
      state.user = null;
      authScreen();
    }
  });
}

if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').catch((error) => console.warn('PWA offline cache could not start', error)));
start().catch((error) => {
  console.error('Digi-Laptop startup failed', error);
  const loading = root.querySelector(':scope > .loading-screen');
  if (!loading) return;
  loading.innerHTML = '<p role="alert">Digi-Laptop belum bisa dibuka. Periksa koneksi lalu coba lagi.</p><button class="btn" type="button">Muat ulang</button>';
  loading.querySelector('button').addEventListener('click', () => location.reload());
});
mountGuardian({
  canManage,
  onSetupMfa: () => setupGuardianMfa(supabase, openModal, toast).catch(error => toast(error.message, true)),
  onAudit: async () => {
    if (!canManage()) return;
    try {
      const events = checkError(await supabase.from('guardian_audit_events')
        .select('id,actor_name,actor_role,table_name,operation,record_id,before_values,after_values,created_at')
        .eq('organization_id', state.organization.id).order('id', {ascending:false}).limit(50));
      openModal('Jejak perubahan Guardian', '50 perubahan terbaru yang tercatat sejak Guardian diaktifkan.',
        `<div class="table-wrap"><table><thead><tr><th>WAKTU</th><th>PELAKU</th><th>PERUBAHAN</th></tr></thead><tbody>
        ${events.map(event => `<tr><td>${new Date(event.created_at).toLocaleString('id-ID')}</td>
          <td>${esc(event.actor_name || 'Sistem')}<small>${esc(event.actor_role)}</small></td>
          <td><details><summary>${esc(event.table_name)} · ${esc(event.operation)}</summary>
          <div>Kode ${esc(event.record_id)}</div>
          <pre>${esc(JSON.stringify({sebelum:event.before_values,sesudah:event.after_values},null,2))}</pre></details></td></tr>`).join('') ||
          '<tr><td colspan="3">Belum ada perubahan tercatat.</td></tr>'}</tbody></table></div>`, null);
    } catch (error) { toast(error.message, true); }
  },
});
window.setTimeout(showMobileInstall, 1800);
