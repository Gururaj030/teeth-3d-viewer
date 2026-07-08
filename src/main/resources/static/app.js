import {
	initViewer, loadScan, applyView, resetView, setWireframe,
	onSelectionChange, setTransformMode, deselect, resetParts, hasSelectableParts,
	selectAllTeeth, zoomBy,
} from './viewer.js';

const ZOOM_STEP = 0.8; // >1 factors zoom out; reciprocal zooms in by the same visual amount

const API = '/api/scans';
const $ = (id) => document.getElementById(id);

const fileInput = $('fileInput');
const dropzone = $('dropzone');
const fileChosen = $('fileChosen');
const fileChosenName = $('fileChosenName');
const uploadBtn = $('uploadBtn');
const galleryEl = $('gallery');
const viewerHint = $('viewerHint');
const wireframeToggle = $('wireframeToggle');
const inspector = $('inspector');
const inspName = $('inspName');
const resetTeethBtn = $('resetTeethBtn');
const selectAllBtn = $('selectAllBtn');
const unitSelect = $('unitSelect');
const scanCount = $('scanCount');

let activeId = null;
let pendingFile = null;
let lastDims = null;   // { x, y, z } in model units, for re-formatting on unit change

// Model units are treated as millimetres (the standard for dental 3D files).
const UNIT_FACTOR = { mm: 1, 'µm': 1000, nm: 1000000 };

initViewer($('viewer'));

// ---- viewer selection -> inspector panel ----
onSelectionChange((info) => {
	if (info) {
		inspName.textContent = info.type === 'all'
			? `All teeth (${info.count})`
			: prettyToothName(info.name);
		lastDims = info.dims;
		renderDims();
		inspector.classList.remove('hidden');
	} else {
		inspector.classList.add('hidden');
		lastDims = null;
	}
});

function renderDims() {
	if (!lastDims) return;
	const u = unitSelect.value;
	const f = UNIT_FACTOR[u];
	const fmt = (v) => {
		const n = v * f;
		return u === 'mm' ? n.toFixed(2) : Math.round(n).toLocaleString();
	};
	$('dimX').textContent = `${fmt(lastDims.x)} ${u}`;
	$('dimY').textContent = `${fmt(lastDims.y)} ${u}`;
	$('dimZ').textContent = `${fmt(lastDims.z)} ${u}`;
}
unitSelect.addEventListener('change', renderDims);

// ---- view-angle switch ----
document.querySelectorAll('.view-tab').forEach((b) =>
	b.addEventListener('click', () => { applyView(b.dataset.view, { preserveZoom: true }); setActiveView(b.dataset.view); }));
function setActiveView(view) {
	document.querySelectorAll('.view-tab').forEach((b) =>
		b.classList.toggle('active', b.dataset.view === view));
}

// ---- icon toolbar ----
$('resetBtn').addEventListener('click', () => { resetView(); setActiveView('front'); });
selectAllBtn.addEventListener('click', selectAllTeeth);
wireframeToggle.addEventListener('change', () => setWireframe(wireframeToggle.checked));

// ---- zoom controls ----
$('zoomInBtn').addEventListener('click', () => zoomBy(ZOOM_STEP));
$('zoomOutBtn').addEventListener('click', () => zoomBy(1 / ZOOM_STEP));

// ---- sidebar section collapse ----
document.querySelectorAll('.card-header[data-collapse]').forEach((h) =>
	h.addEventListener('click', () => {
		const card = h.closest('.card');
		const collapsed = card.classList.toggle('collapsed');
		h.setAttribute('aria-expanded', String(!collapsed));
	}));

// ---- transform modes ----
document.querySelectorAll('.insp-modes [data-mode]').forEach((b) =>
	b.addEventListener('click', () => setMode(b.dataset.mode)));
$('inspClose').addEventListener('click', deselect);
resetTeethBtn.addEventListener('click', () => { resetParts(); toast('Teeth reset to original positions', 'info'); });

function setMode(mode) {
	setTransformMode(mode);
	document.querySelectorAll('.insp-modes [data-mode]').forEach((b) =>
		b.classList.toggle('active', b.dataset.mode === mode));
}

// keyboard shortcuts
window.addEventListener('keydown', (e) => {
	if (e.target.tagName === 'INPUT') return;
	if (e.key === 'w' || e.key === 'W') setMode('translate');
	else if (e.key === 'e' || e.key === 'E') setMode('rotate');
	else if (e.key === 'r' || e.key === 'R') setMode('scale');
	else if (e.key === 'Escape') deselect();
	else if (e.key === '+' || e.key === '=') zoomBy(ZOOM_STEP);
	else if (e.key === '-' || e.key === '_') zoomBy(1 / ZOOM_STEP);
});

// ---- drag & drop + file pick ----
['dragover', 'dragenter'].forEach((ev) =>
	dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('drag'); }));
['dragleave', 'drop'].forEach((ev) =>
	dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('drag'); }));
dropzone.addEventListener('drop', (e) => { if (e.dataTransfer.files[0]) choose(e.dataTransfer.files[0]); });
fileInput.addEventListener('change', () => { if (fileInput.files[0]) choose(fileInput.files[0]); });

function choose(file) {
	pendingFile = file;
	fileChosenName.textContent = file.name;
	fileChosen.classList.remove('hidden');
}

uploadBtn.addEventListener('click', async () => {
	if (!pendingFile) return;
	const form = new FormData();
	form.append('file', pendingFile);
	uploadBtn.disabled = true; uploadBtn.textContent = 'Uploading…';
	try {
		const res = await fetch(API, { method: 'POST', body: form });
		if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Upload failed');
		const scan = await res.json();
		toast(`Uploaded ${scan.originalName}`, 'ok');
		pendingFile = null; fileInput.value = ''; fileChosen.classList.add('hidden');
		await refreshGallery();
		openScan(scan);
	} catch (err) {
		toast(err.message, 'err');
	} finally {
		uploadBtn.disabled = false; uploadBtn.textContent = 'Upload';
	}
});

// ---- gallery ----
async function refreshGallery() {
	const scans = await (await fetch(API)).json();
	scanCount.textContent = `${scans.length} scan${scans.length === 1 ? '' : 's'}`;
	galleryEl.innerHTML = '';
	if (!scans.length) {
		galleryEl.innerHTML = `<li class="empty">
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
			<span>No scans yet — upload one above.</span>
		</li>`;
		return;
	}
	scans.forEach((s) => galleryEl.appendChild(galleryItem(s)));
	highlightActive();
}

function galleryItem(scan) {
	const li = document.createElement('li');
	li.dataset.id = scan.id;
	const fmt = (scan.format || '').toLowerCase();
	li.innerHTML = `
		<div class="thumb" data-format="${fmt}">${fmt.slice(0, 3).toUpperCase()}</div>
		<div class="meta">
			<div class="name">${escapeHtml(scan.originalName)}</div>
			<div class="sub"><span class="badge">${scan.format}</span> ${formatSize(scan.sizeBytes)} · ${formatDate(scan.uploadedAt)}</div>
		</div>
		<button class="del" title="Delete">🗑</button>`;
	li.querySelector('.del').addEventListener('click', (e) => { e.stopPropagation(); deleteScan(scan.id); });
	li.addEventListener('click', () => openScan(scan));
	return li;
}

async function deleteScan(id) {
	await fetch(`${API}/${id}`, { method: 'DELETE' });
	if (activeId === id) { activeId = null; deselect(); }
	toast('Scan deleted', 'info');
	await refreshGallery();
}

// ---- viewing ----
async function openScan(scan) {
	activeId = scan.id; highlightActive();
	viewerHint.classList.add('hidden');
	wireframeToggle.checked = false;
	toast(`Loading ${scan.originalName}…`, 'info');
	try {
		await loadScan(`${API}/${scan.id}/file`, scan.format);
		setActiveView('front');
		const multi = hasSelectableParts();
		resetTeethBtn.classList.toggle('hidden', !multi);
		selectAllBtn.classList.toggle('hidden', !multi);
		if (multi) toast('Tip: click a tooth to select it, or “Select all teeth”', 'ok');
	} catch (err) {
		console.error(err);
		toast('Could not render this file', 'err');
	}
}

function highlightActive() {
	galleryEl.querySelectorAll('li').forEach((li) =>
		li.classList.toggle('active', Number(li.dataset.id) === activeId));
}

// ---- helpers ----
function toast(msg, kind = 'info') {
	const t = document.createElement('div');
	t.className = `toast ${kind}`;
	t.innerHTML = `<span>${kind === 'ok' ? '✅' : kind === 'err' ? '⚠️' : 'ℹ️'}</span><span>${escapeHtml(msg)}</span>`;
	$('toasts').appendChild(t);
	setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 250); }, 2600);
}

function prettyToothName(name) {
	if (!name || name === 'part') return 'Selected mesh';
	const m = name.match(/^tooth_([RL])_(\d+)_(.+)$/);
	if (!m) return name;
	const side = m[1] === 'R' ? 'Right' : 'Left';
	return `${side} ${m[3].replace(/_/g, ' ')}`;
}

function formatSize(b) {
	if (b < 1024) return b + ' B';
	if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
	return (b / 1048576).toFixed(1) + ' MB';
}
function formatDate(iso) { try { return new Date(iso).toLocaleDateString(); } catch { return ''; } }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

refreshGallery();
