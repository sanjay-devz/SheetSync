const PAGE_SIZE = 8;
const ROSTER_KEY = 'fieldnote.roster.v1';
const CAMPS_KEY = 'fieldnote.camp-lists.v1';
const $ = (id) => document.getElementById(id);
const field = (record, name) => String(record?.[name] ?? '').trim();

let records = [];
let filteredRecords = [];
let currentPage = 1;
let camps = [];
let activeCampId = null;
let editingCampId = null;
let selectedMemberKeys = new Set();
let showSelectedOnly = false;
let toastTimer;

const tabs = ['overview-view', 'roster-view', 'camp-view'];
const TAB_BY_SLUG = {
  overview: 'overview-view',
  'overview-view': 'overview-view',
  roster: 'roster-view',
  'roster-view': 'roster-view',
  camp: 'camp-view',
  'camp-view': 'camp-view'
};
const SLUG_BY_TAB = {
  'overview-view': 'overview',
  'roster-view': 'roster',
  'camp-view': 'camp'
};

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '—';
}

function normalize(value) {
  return String(value ?? '').toLocaleLowerCase();
}

function assignRecordKeys(input) {
  const seen = new Map();
  return input
    .map((source) => {
      const record = {};
      Object.entries(source || {}).forEach(([rawKey, rawVal]) => {
        const cleanKey = String(rawKey).trim();
        if (!cleanKey || cleanKey === '__key') return;
        record[cleanKey] = rawVal == null ? '' : String(rawVal).trim();
      });
      record['Room Number'] ??= '';
      record.Floor ??= '';
      const base = field(record, 'Enrollment ID') || field(record, 'Name') || 'cadet';
      const occurrence = (seen.get(base) || 0) + 1;
      seen.set(base, occurrence);
      record.__key = `${base}::${occurrence}`;
      return record;
    })
    .filter((record) => Object.entries(record).some(([k, v]) => k !== '__key' && v !== ''));
}

function countBy(key, source = records) {
  const counts = new Map();
  source.forEach((record) => {
    const value = field(record, key);
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  });
  return counts;
}

function mostCommon(key) {
  return [...countBy(key)].sort((a, b) => b[1] - a[1])[0]?.[0] || '—';
}

function statusClass(status) {
  const value = normalize(status);
  if (value.includes('approved')) return 'approved';
  if (value.includes('pending')) return 'pending';
  if (value.includes('reject') || value.includes('dismiss')) return 'rejected';
  return 'other';
}

function safeRead(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

function safeWrite(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function showToast(message) {
  const toast = $('toast');
  const openDialog = document.querySelector('dialog[open]');
  const host = openDialog || document.body;
  if (toast.parentElement !== host) host.append(toast);
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3200);
}

function saveRoster() {
  const ok = safeWrite(ROSTER_KEY, records);
  if (!ok) {
    showToast('Device storage is full or restricted. Roster loaded in memory — export backups regularly.');
  }
  return ok;
}

function saveCamps() {
  const ok = safeWrite(CAMPS_KEY, camps);
  if (!ok) {
    showToast('Device storage is full or restricted. Camp changes kept in memory — export CSV.');
  }
  $('camp-count').textContent = camps.length;
  return ok;
}

function syncEmptyImportVisibility() {
  const hasRecords = records.length > 0;
  const campImport = $('camp-empty-import');
  const rosterImport = $('roster-empty-import');
  if (campImport) campImport.hidden = hasRecords;
  if (rosterImport) rosterImport.hidden = hasRecords;
  const campCopy = $('camp-empty-copy');
  if (campCopy) {
    campCopy.textContent = hasRecords
      ? 'Create a camp checklist, select SD Boys cadets from your roster, and verify haircut, shave, uniform, and arrival on the ground.'
      : 'Import your NCC Army Wing Boys Excel workbook first, then create a camp checklist and add cadets.';
  }
}

function updateSummary() {
  const approved = records.filter((record) => statusClass(field(record, 'Enrollment Status')) === 'approved').length;
  $('total').textContent = records.length.toLocaleString();
  $('approved').textContent = approved.toLocaleString();
  $('districts').textContent = countBy('City').size.toLocaleString();
  $('group-hq').textContent = mostCommon('Group Name').replace(/^Gp HQ /i, '');
  $('nav-count').textContent = records.length;
  $('approved-caption').textContent = `${records.length ? Math.round(approved / records.length * 100) : 0}% cleared by NCC unit`;
  $('top-sport').textContent = mostCommon('Sportsgames');
  $('top-locality').textContent = mostCommon('Locality');
  $('coverage').textContent = `${new Set(records.map((r) => field(r, 'Enrollment ID')).filter(Boolean)).size} unique IDs`;
  const unitCount = countBy('Group Name').size;
  $('snapshot-note').textContent = records.length
    ? (unitCount > 1
        ? `SD Boys active across ${unitCount} NCC Group HQs.`
        : `${approved} of ${records.length} Army Wing Boys cadets approved by unit.`)
    : 'Import the NCC workbook to activate wing metrics.';
  syncEmptyImportVisibility();
}

function buildDistrictChart() {
  const entries = [...countBy('City')].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
  const peak = Math.max(1, ...entries.map(([, count]) => count));
  $('district-chart').innerHTML = entries
    .map(([city, count], index) =>
      `<div class="bar-row">
        <span class="bar-city" title="${escapeHTML(city)}">${escapeHTML(city)}</span>
        <div class="bar-track"><div class="bar-fill bar-${index}" style="width:${Math.max(6, count / peak * 100)}%"></div></div>
        <span class="bar-count">${count}<small> ${count === 1 ? 'cadet' : 'cadets'}</small></span>
      </div>`
    )
    .join('');
  $('district-chart').hidden = !entries.length;
  $('district-empty').hidden = entries.length > 0;
}

function populateFilters() {
  const status = $('status-filter');
  const district = $('district-filter');
  const prevStatus = status.value;
  const prevDistrict = district.value;
  status.replaceChildren(new Option('All statuses', ''));
  district.replaceChildren(new Option('All districts', ''));
  [...countBy('Enrollment Status').keys()].sort().forEach((value) => status.add(new Option(value, value)));
  [...countBy('City').keys()].sort().forEach((value) => district.add(new Option(value, value)));
  if ([...status.options].some((o) => o.value === prevStatus)) status.value = prevStatus;
  if ([...district.options].some((o) => o.value === prevDistrict)) district.value = prevDistrict;
}

function applyFilters() {
  const query = normalize($('search').value).trim();
  const status = $('status-filter').value;
  const district = $('district-filter').value;
  filteredRecords = records.filter((record) => {
    const haystack = ['Name', 'Enrollment ID', 'City', 'Nrs', 'Sportsgames', 'Cocurricularactivity', 'Insorschoolname', 'Enrollment Status', 'Group Name']
      .map((key) => field(record, key))
      .join(' ');
    return (!query || normalize(haystack).includes(query))
      && (!status || field(record, 'Enrollment Status') === status)
      && (!district || field(record, 'City') === district);
  });
  currentPage = 1;
  renderTable();
}

function renderTable() {
  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  currentPage = Math.min(currentPage, totalPages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const pageItems = filteredRecords.slice(start, start + PAGE_SIZE);

  $('roster-body').innerHTML = pageItems.map((record, index) => {
    const name = field(record, 'Name') || 'Unnamed cadet';
    const sport = field(record, 'Sportsgames') || '—';
    const activity = field(record, 'Cocurricularactivity');
    const status = field(record, 'Enrollment Status') || 'Status unavailable';
    const keyAttr = escapeHTML(record.__key);
    return `<tr data-record-key="${keyAttr}">
      <td>
        <button type="button" class="student-cell" data-record-key="${keyAttr}" aria-label="View ${escapeHTML(name)}">
          <span class="student-avatar avatar-${(start + index) % 5}">${escapeHTML(initials(name))}</span>
          <span><b>${escapeHTML(name)}</b><small>${escapeHTML(field(record, 'Gender') || 'Cadet')}</small></span>
        </button>
      </td>
      <td><span class="id-code">${escapeHTML(field(record, 'Enrollment ID') || '—')}</span></td>
      <td><span class="district-cell"><i></i>${escapeHTML(field(record, 'City') || '—')}</span></td>
      <td><span class="sport-cell">${escapeHTML(sport)}</span>${activity ? `<small class="activity-cell">${escapeHTML(activity)}</small>` : ''}</td>
      <td><span class="status-badge ${statusClass(status)}"><i></i>${escapeHTML(status)}</span></td>
      <td><button type="button" class="row-open" data-record-key="${keyAttr}" aria-label="Open cadet record">↗</button></td>
    </tr>`;
  }).join('');

  $('no-results').hidden = filteredRecords.length > 0;
  $('table-wrap').classList.toggle('is-empty', !filteredRecords.length);
  $('no-results-title').textContent = records.length ? 'No matching cadets found' : 'No workbook loaded yet';
  $('no-results-sub').textContent = records.length ? 'Try changing your search query or filters.' : 'Import your Excel enrollment sheet to view all cadets.';
  syncEmptyImportVisibility();

  $('record-count').textContent = filteredRecords.length;
  $('result-label').textContent = filteredRecords.length !== records.length ? `${filteredRecords.length} of ${records.length} records` : '';
  $('page-info').textContent = filteredRecords.length
    ? `Showing ${start + 1}–${start + pageItems.length} of ${filteredRecords.length} cadets`
    : (records.length ? 'No matching records' : 'Import your workbook to load the roster.');
  $('page-number').textContent = `${currentPage} / ${totalPages}`;
  $('prev-page').disabled = currentPage <= 1;
  $('next-page').disabled = currentPage >= totalPages;
}

const detailSections = [
  ['Cadet Personal Details', ['Name', 'Enrollment ID', 'Gender', 'Dateofbirth', 'Nationality', 'Blood Group', 'Identificationmark', 'Medicalcomp']],
  ['Contact & Next of Kin', ['Mobilenumber', 'Emailid', 'FatherName', 'MotherName', 'Nok Name', 'Nokrelationship', 'Nokcontactnumber']],
  ['NCC Unit & Enrollment (Army Wing)', ['Enrollment Status', 'Group Name', 'Armytype', 'Institutetype', 'Insorschoolname', 'AnoName']],
  ['Permanent Address', ['HouseNo', 'BuildingName', 'Room Number', 'Floor', 'Area', 'City', 'State', 'PinCode', 'Nrs']],
  ['Sports & NCC Activities', ['Sportsgames', 'Cocurricularactivity', 'SkillDevelop Ncc', 'Primary Motivation', 'Dietary Preference', 'Locality']],
  ['Willingness & Service Declarations', ['Religion', "Father's EduQual", "Mother's EduQual", 'Father Occupation', 'Mother Occupation', 'Father Annual Income', 'Mother Annual Income', 'Criminalcourt', 'Willingtomilitarytrng', 'Willingtoserverncc', 'Previouslyapplied', 'Dismiss']],
  ['Next of Kin Address', ['NOK House No', 'NOK Building Name', 'NOK Area', 'NOK City', 'NOK state', 'NOK Pincode', 'NOK Nrs']],
  ['Bank Details', ['Bank Account Number', 'BankAccountHolderName', 'Ifsccode']]
];

function closeDialogClean(dialog, { fromPopstate = false, replace = false } = {}) {
  if (dialog?.open) dialog.close();
  if (!document.querySelector('dialog[open]') && $('toast').parentElement !== document.body) {
    document.body.append($('toast'));
  }
  if (!fromPopstate && history.state?.modal) {
    if (replace) history.replaceState({ tab: currentTabId() }, '', window.location.hash || '#overview');
    else history.back();
  }
}

function openStudentByKey(recordKey) {
  const record = records.find((r) => r.__key === recordKey) || filteredRecords.find((r) => r.__key === recordKey);
  if (!record) return;
  const name = field(record, 'Name') || 'Cadet record';
  const sectionsHTML = detailSections.map(([title, keys]) => {
    const rows = keys.map((key) => {
      const value = field(record, key);
      if (!value && !['Room Number', 'Floor'].includes(key)) return '';
      return `<div class="detail-item"><span>${escapeHTML(key)}</span><b class="${value ? '' : 'detail-empty'}">${value ? escapeHTML(value) : 'Not provided'}</b></div>`;
    }).join('');
    return rows ? `<section class="detail-section"><h3>${escapeHTML(title)}</h3><div class="detail-grid">${rows}</div></section>` : '';
  }).join('');

  const campOptions = camps.map((camp) => {
    const alreadyIn = camp.memberKeys.includes(record.__key);
    return `<option value="${escapeHTML(camp.id)}">${escapeHTML(camp.name)}${alreadyIn ? ' (Added)' : ''}</option>`;
  }).join('');

  const quickCampBar = camps.length
    ? `<div class="dialog-camp-bar">
         <select id="quick-camp-select" aria-label="Select camp checklist">${campOptions}</select>
         <button type="button" id="quick-camp-add" class="primary-btn">＋ Add to Checklist</button>
       </div>`
    : '';

  $('dialog-content').innerHTML = `
    <div class="dialog-heading">
      <div class="dialog-avatar">${escapeHTML(initials(name))}</div>
      <div>
        <div class="panel-overline">NCC ARMY WING (BOYS) DOSSIER</div>
        <h2>${escapeHTML(name)}</h2>
        <span class="id-code">${escapeHTML(field(record, 'Enrollment ID') || 'No Enrollment ID')}</span>
      </div>
      <button type="button" class="dialog-close" aria-label="Close cadet dossier">×</button>
    </div>
    <div class="dialog-sections">
      ${quickCampBar}
      ${sectionsHTML}
    </div>`;

  const dialog = $('student-dialog');
  if (!dialog.open) {
    history.pushState({ modal: 'student', tab: currentTabId() }, '', window.location.hash || '#roster');
    dialog.showModal();
  }

  $('dialog-content').querySelector('.dialog-close').addEventListener('click', () => closeDialogClean(dialog));
  $('quick-camp-add')?.addEventListener('click', () => {
    const campId = $('quick-camp-select').value;
    const camp = camps.find((c) => c.id === campId);
    if (!camp) return;
    if (camp.memberKeys.includes(record.__key)) {
      showToast(`${name} is already in “${camp.name}”.`);
      return;
    }
    camp.memberKeys.push(record.__key);
    saveCamps();
    renderCamps();
    showToast(`Added ${name} to “${camp.name}”.`);
    const opt = $('quick-camp-select').selectedOptions[0];
    if (opt && !opt.textContent.endsWith(' (Added)')) opt.textContent += ' (Added)';
  });
}

function csvEscape(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

function downloadCSV(headers, rows, filename) {
  const content = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff', content], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCSV() {
  if (!filteredRecords.length) return showToast('There are no records to export.');
  const headers = Object.keys(records[0] || {}).filter((key) => key !== '__key');
  downloadCSV(
    headers,
    filteredRecords.map((record) => headers.map((key) => field(record, key))),
    'bit-ncc-army-boys-roster.csv'
  );
  showToast(`${filteredRecords.length} ${filteredRecords.length === 1 ? 'record' : 'records'} exported.`);
}

function setWorkbook(rows, name = 'Imported workbook') {
  const cleaned = assignRecordKeys(rows);
  if (!cleaned.length) throw new Error('No cadet rows were found in that file.');
  records = cleaned;
  saveRoster();
  $('source-name').textContent = name;
  $('last-updated').textContent = 'Stored on device';
  updateSummary();
  buildDistrictChart();
  populateFilters();
  applyFilters();
  renderMemberPicker();
  renderCamps();
}

async function importWorkbook(file) {
  if (!window.XLSX) throw new Error('Spreadsheet reader did not load. Reopen online once, then try again.');
  const buffer = await file.arrayBuffer();
  const book = window.XLSX.read(buffer, { type: 'array', cellDates: false });
  if (!book.SheetNames?.length) throw new Error('No sheets found inside that workbook.');
  const sheet = book.Sheets[book.SheetNames[0]];
  const rows = window.XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
  setWorkbook(rows, file.name);
  showToast(`${records.length} cadets loaded and saved on this device.`);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: 'ROSTER_IMPORTED' })).catch(() => {});
  }
}

async function loadWorkbook() {
  const saved = safeRead(ROSTER_KEY, []);
  try {
    const response = await fetch('/api/enrollment', { cache: 'no-store' });
    if (!response.ok) throw new Error('No server workbook');
    const payload = await response.json();
    if (Array.isArray(payload.records) && payload.records.length) {
      setWorkbook(payload.records, payload.source || 'Local workbook');
      $('last-updated').textContent = payload.updated
        ? `Updated ${new Date(`${payload.updated}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
        : 'Stored on device';
      $('connection-label').firstChild.textContent = 'Workbook Connected';
      return;
    }
  } catch {
    /* Static Vercel / offline builds rely on the workbook imported on this device. */
  }

  if (saved.length) {
    records = assignRecordKeys(saved);
    $('source-name').textContent = 'Saved in this browser';
    updateSummary();
    buildDistrictChart();
    populateFilters();
    applyFilters();
    renderMemberPicker();
  } else {
    $('source-name').textContent = 'Tap Import Sheet to load';
    $('last-updated').textContent = 'Stored on device';
    updateSummary();
    buildDistrictChart();
    renderTable();
    renderMemberPicker();
  }
  renderCamps();
}

function currentTabId() {
  return tabs.find((id) => !$(id).hidden) || 'overview-view';
}

function resolveTabFromLocation() {
  const hashSlug = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (TAB_BY_SLUG[hashSlug]) return TAB_BY_SLUG[hashSlug];
  const pathSlug = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (TAB_BY_SLUG[pathSlug]) return TAB_BY_SLUG[pathSlug];
  return 'overview-view';
}

function openTab(tabId, { push = true } = {}) {
  const targetId = TAB_BY_SLUG[tabId] || 'overview-view';
  tabs.forEach((id) => { $(id).hidden = id !== targetId; });
  document.querySelectorAll('.nav-item[data-tab]').forEach((button) => {
    button.classList.toggle('active', button.dataset.tab === targetId);
  });
  const name = targetId === 'camp-view' ? 'Camp Checklist' : targetId === 'roster-view' ? 'Cadet Roster' : 'Command HQ';
  $('crumb-name').textContent = name;
  const targetHash = `#${SLUG_BY_TAB[targetId]}`;
  if (push && window.location.hash !== targetHash) {
    history.pushState({ tab: targetId }, '', targetHash);
  }
  window.scrollTo(0, 0);
  if (targetId === 'camp-view') renderCamps();
}

function activeCamp() {
  return camps.find((camp) => camp.id === activeCampId) || camps[0] || null;
}

function completedCount(camp) {
  return (camp?.memberKeys || []).reduce(
    (total, key) => total + (camp.checks || []).filter((check) => camp.done?.[key]?.[check]).length,
    0
  );
}

function totalCheckCount(camp) {
  return (camp?.memberKeys?.length || 0) * (camp?.checks?.length || 0);
}

function updateCampProgressInPlace(camp, personKey) {
  const total = totalCheckCount(camp);
  const complete = completedCount(camp);
  const progress = total ? Math.round(complete / total * 100) : 0;

  const progressCopy = $('camp-detail').querySelector('.progress-copy b');
  const progressPct = $('camp-detail').querySelector('.progress-percent');
  const progressFill = $('camp-detail').querySelector('.progress-fill');
  if (progressCopy) progressCopy.innerHTML = `${complete} <i>/</i> ${total} checks`;
  if (progressPct) progressPct.textContent = `${progress}%`;
  if (progressFill) progressFill.style.width = `${progress}%`;

  const personCard = $('camp-detail').querySelector(`.camp-person[data-person-key="${CSS.escape(personKey)}"]`);
  if (personCard) {
    const doneForPerson = camp.checks.filter((check) => camp.done?.[personKey]?.[check]).length;
    const badge = personCard.querySelector('.person-progress');
    if (badge) badge.textContent = `${doneForPerson}/${camp.checks.length}`;
  }

  const listBtn = $('camp-list-items').querySelector(`[data-open-camp="${CSS.escape(camp.id)}"] small`);
  if (listBtn) {
    listBtn.textContent = `${camp.memberKeys.length} cadets · ${progress}% checked`;
  }
}

function renderCamps() {
  $('camp-count').textContent = camps.length;
  $('camp-empty').hidden = camps.length > 0;
  $('camp-layout').hidden = camps.length === 0;
  syncEmptyImportVisibility();
  if (!camps.length) return;

  const current = activeCamp();
  if (!current) return;
  activeCampId = current.id;

  $('camp-list-items').innerHTML = camps.map((camp) => {
    const denominator = totalCheckCount(camp);
    const numerator = completedCount(camp);
    const pct = denominator ? Math.round(numerator / denominator * 100) : 0;
    return `<button type="button" class="camp-list-item ${camp.id === current.id ? 'selected' : ''}" data-open-camp="${escapeHTML(camp.id)}">
      <span class="camp-list-dot"></span>
      <span class="camp-list-copy">
        <b>${escapeHTML(camp.name)}</b>
        <small>${camp.memberKeys.length} cadets · ${pct}% checked</small>
      </span>
      <span class="camp-list-arrow">›</span>
    </button>`;
  }).join('');

  renderCampDetail(current);
}

function renderCampDetail(camp) {
  const byKey = new Map(records.map((record) => [record.__key, record]));
  const members = camp.memberKeys.map((key) => byKey.get(key)).filter(Boolean);
  const total = totalCheckCount(camp);
  const complete = completedCount(camp);
  const progress = total ? Math.round(complete / total * 100) : 0;
  const checks = camp.checks.map((check, index) => `<span class="check-chip"><i>${index + 1}</i>${escapeHTML(check)}</span>`).join('');

  const people = members.length
    ? members.map((record, idx) => {
        const key = record.__key;
        const checklist = camp.checks.map((check) => {
          const checked = !!camp.done?.[key]?.[check];
          return `<label class="person-check ${checked ? 'is-checked' : ''}">
            <input type="checkbox" data-check-person="${escapeHTML(key)}" data-check-name="${escapeHTML(check)}" ${checked ? 'checked' : ''}>
            <span class="checkmark">✓</span>
            <span>${escapeHTML(check)}</span>
          </label>`;
        }).join('');

        return `<article class="camp-person" data-person-key="${escapeHTML(key)}">
          <div class="camp-person-head">
            <span class="student-avatar avatar-${idx % 5}">${escapeHTML(initials(field(record, 'Name')))}</span>
            <span class="camp-person-name">
              <b>${escapeHTML(field(record, 'Name') || 'Unnamed cadet')}</b>
              <small>${escapeHTML(field(record, 'Enrollment ID') || 'No ID')} · ${escapeHTML(field(record, 'City') || 'District unlisted')}</small>
            </span>
            <span class="person-progress">${camp.checks.filter((check) => camp.done?.[key]?.[check]).length}/${camp.checks.length}</span>
          </div>
          <div class="person-checks">${checklist}</div>
        </article>`;
      }).join('')
    : '<div class="picker-placeholder">No cadets are matched to this list. Tap “Add / Edit Cadets” or import the workbook.</div>';

  $('camp-detail').innerHTML = `
    <div class="camp-detail-head">
      <div>
        <div class="panel-overline">FIELD CHECKLIST</div>
        <h2>${escapeHTML(camp.name)}</h2>
        <p>${members.length} assigned ${members.length === 1 ? 'cadet' : 'cadets'}</p>
      </div>
      <div class="camp-head-actions">
        <button type="button" class="primary-btn" id="edit-camp">＋ Add / Edit Cadets</button>
        <button type="button" class="outline-btn" id="export-camp" ${members.length ? '' : 'disabled'}>↓ Export CSV</button>
        <button type="button" class="danger-btn" id="remove-camp">Remove</button>
      </div>
    </div>
    <div class="progress-card">
      <div class="progress-copy"><span>READINESS PROGRESS</span><b>${complete} <i>/</i> ${total} checks</b></div>
      <span class="progress-percent">${progress}%</span>
      <div class="progress-track"><div class="progress-fill" style="width:${progress}%"></div></div>
    </div>
    <div class="checks-legend">
      <span>TAP ITEMS AS CADETS COMPLETE CHECKS</span>
      <div class="check-chips">${checks}</div>
    </div>
    <div class="camp-people">${people}</div>`;

  $('camp-detail').querySelectorAll('[data-check-person]').forEach((input) => {
    input.addEventListener('change', () => {
      const item = activeCamp();
      if (!item) return;
      const key = input.dataset.checkPerson;
      const name = input.dataset.checkName;
      item.done ||= {};
      item.done[key] ||= {};
      item.done[key][name] = input.checked;
      input.closest('.person-check')?.classList.toggle('is-checked', input.checked);
      saveCamps();
      updateCampProgressInPlace(item, key);
    });
  });

  $('edit-camp')?.addEventListener('click', () => openCampBuilder(camp));
  $('export-camp')?.addEventListener('click', () => exportCamp(camp));
  $('remove-camp')?.addEventListener('click', () => {
    if (!window.confirm(`Remove “${camp.name}” and its saved check-ins from this device?`)) return;
    camps = camps.filter((item) => item.id !== camp.id);
    activeCampId = camps[0]?.id || null;
    saveCamps();
    renderCamps();
    showToast('Camp checklist removed from this device.');
  });
}

function exportCamp(camp) {
  const byKey = new Map(records.map((record) => [record.__key, record]));
  const members = camp.memberKeys.map((key) => byKey.get(key)).filter(Boolean);
  const headers = ['Name', 'Enrollment ID', 'District', ...camp.checks];
  const rows = members.map((record) => [
    field(record, 'Name'),
    field(record, 'Enrollment ID'),
    field(record, 'City'),
    ...camp.checks.map((check) => (camp.done?.[record.__key]?.[check] ? 'Complete' : 'Not complete'))
  ]);
  downloadCSV(headers, rows, `${camp.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-check-in.csv`);
  showToast('Camp checklist exported.');
}

function showBuilderError(message) {
  const box = $('builder-error');
  box.textContent = message;
  box.hidden = false;
  const body = $('camp-builder').querySelector('.builder-body');
  if (body) body.scrollTop = 0;
}

function clearBuilderError() {
  const box = $('builder-error');
  box.textContent = '';
  box.hidden = true;
}

function openCampBuilder(campToEdit = null) {
  if (!records.length) {
    showToast('Import your Excel workbook first to add cadets to a checklist.');
    $('workbook-file').click();
    return;
  }

  clearBuilderError();
  showSelectedOnly = false;
  $('toggle-selected-only').setAttribute('aria-pressed', 'false');
  $('member-search').value = '';

  if (campToEdit && campToEdit.id) {
    editingCampId = campToEdit.id;
    selectedMemberKeys = new Set(campToEdit.memberKeys || []);
    $('builder-overline').textContent = 'UPDATE ARMY WING CAMP';
    $('builder-title').textContent = 'Add / Edit Cadets & Checks';
    $('builder-subtitle').textContent = 'Add or remove SD Boys cadets and turnout checks without losing progress.';
    $('builder-submit').innerHTML = 'Save Changes <span>✓</span>';
    $('camp-name').value = campToEdit.name || '';
    $('camp-checks').value = (campToEdit.checks || []).join('\n');
  } else {
    editingCampId = null;
    selectedMemberKeys = new Set();
    $('builder-overline').textContent = 'ARMY WING CAMP SETUP';
    $('builder-title').textContent = 'Create Camp Checklist';
    $('builder-subtitle').textContent = 'Select SD Boys cadets and define turnout & arrival checks.';
    $('builder-submit').innerHTML = 'Create List <span>↗</span>';
    $('camp-name').value = '';
    $('camp-checks').value = 'Arrived\nHair cut\nNails trimmed\nClean shaved\nUniform & Kit';
  }

  renderMemberPicker();
  const dialog = $('camp-builder');
  if (!dialog.open) {
    history.pushState({ modal: 'builder', tab: currentTabId() }, '', window.location.hash || '#camp');
    dialog.showModal();
  }
}

function getFilteredPickerRecords() {
  const query = normalize($('member-search').value).trim();
  return records.filter((record) => {
    if (showSelectedOnly && !selectedMemberKeys.has(record.__key)) return false;
    if (!query) return true;
    const text = `${field(record, 'Name')} ${field(record, 'Enrollment ID')} ${field(record, 'City')} ${field(record, 'Group Name')} ${field(record, 'Insorschoolname')}`;
    return normalize(text).includes(query);
  });
}

function renderMemberPicker() {
  const picker = $('member-picker');
  if (!picker) return;
  const scrollPos = picker.scrollTop;
  const visible = getFilteredPickerRecords();

  picker.innerHTML = visible.length
    ? visible.map((record) => {
        const checked = selectedMemberKeys.has(record.__key);
        return `<label class="member-option ${checked ? 'is-selected' : ''}">
          <input type="checkbox" data-pick-member="${escapeHTML(record.__key)}" ${checked ? 'checked' : ''}>
          <span class="pick-box">✓</span>
          <span class="member-option-copy">
            <b>${escapeHTML(field(record, 'Name') || 'Unnamed cadet')}</b>
            <small>${escapeHTML(field(record, 'Enrollment ID') || 'No ID')} · ${escapeHTML(field(record, 'City') || 'No district')}</small>
          </span>
        </label>`;
      }).join('')
    : `<div class="picker-placeholder">${records.length ? (showSelectedOnly ? 'No cadets selected yet.' : 'No matching cadets found.') : 'Import your workbook to select cadets.'}</div>`;

  picker.scrollTop = scrollPos;
  picker.querySelectorAll('[data-pick-member]').forEach((input) => {
    input.addEventListener('change', () => {
      clearBuilderError();
      if (input.checked) selectedMemberKeys.add(input.dataset.pickMember);
      else selectedMemberKeys.delete(input.dataset.pickMember);
      input.closest('.member-option')?.classList.toggle('is-selected', input.checked);
      updateSelectionCount();
    });
  });
  updateSelectionCount();
}

function updateSelectionCount() {
  $('selection-count').textContent = `${selectedMemberKeys.size} of ${records.length} selected`;
}

function saveCampFromBuilder(event) {
  event.preventDefault();
  clearBuilderError();

  const name = $('camp-name').value.trim();
  const checks = [...new Set($('camp-checks').value.split(/\n|,/).map((value) => value.trim()).filter(Boolean))];

  if (!name) return showBuilderError('Please enter a camp or list name.');
  if (!checks.length) return showBuilderError('Please add at least one inspection / check-in item.');
  if (!selectedMemberKeys.size) return showBuilderError('Please select at least one cadet to add to the checklist.');

  if (editingCampId) {
    const existing = camps.find((c) => c.id === editingCampId);
    if (existing) {
      existing.name = name;
      existing.checks = checks;
      existing.memberKeys = [...selectedMemberKeys];
      const nextDone = {};
      existing.memberKeys.forEach((key) => {
        if (existing.done?.[key]) {
          nextDone[key] = {};
          checks.forEach((chk) => {
            if (existing.done[key][chk]) nextDone[key][chk] = true;
          });
        }
      });
      existing.done = nextDone;
      activeCampId = existing.id;
      saveCamps();
      closeDialogClean($('camp-builder'), { replace: true });
      openTab('camp-view');
      showToast(`Updated “${name}” (${existing.memberKeys.length} cadets).`);
      return;
    }
  }

  const camp = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    checks,
    memberKeys: [...selectedMemberKeys],
    done: {}
  };
  camps.unshift(camp);
  activeCampId = camp.id;
  saveCamps();
  closeDialogClean($('camp-builder'), { replace: true });
  openTab('camp-view');
  showToast(`“${name}” checklist created with ${camp.memberKeys.length} cadets.`);
}

function selectVisibleMembers() {
  clearBuilderError();
  const visible = getFilteredPickerRecords();
  if (!visible.length) return;
  const allSelected = visible.every((record) => selectedMemberKeys.has(record.__key));
  visible.forEach((record) => (allSelected ? selectedMemberKeys.delete(record.__key) : selectedMemberKeys.add(record.__key)));
  renderMemberPicker();
}

function clearSelectedMembers() {
  selectedMemberKeys.clear();
  if (showSelectedOnly) {
    showSelectedOnly = false;
    $('toggle-selected-only').setAttribute('aria-pressed', 'false');
  }
  renderMemberPicker();
}

// Event Listeners
$('workbook-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    await importWorkbook(file);
  } catch (error) {
    showToast(error.message || 'Could not read that workbook.');
  } finally {
    event.target.value = '';
  }
});

$('camp-list-items').addEventListener('click', (event) => {
  const button = event.target.closest('[data-open-camp]');
  if (!button) return;
  activeCampId = button.dataset.openCamp;
  renderCamps();
});

document.querySelectorAll('.nav-item[data-tab]').forEach((button) => {
  button.addEventListener('click', () => openTab(button.dataset.tab));
});

document.querySelectorAll('[data-go]').forEach((el) => {
  el.addEventListener('click', (event) => {
    if (el.tagName === 'A') event.preventDefault();
    openTab(el.dataset.go);
  });
});

document.querySelectorAll('[data-create-camp]').forEach((button) => {
  button.addEventListener('click', () => openCampBuilder(null));
});

$('new-camp').addEventListener('click', () => openCampBuilder(null));
$('camp-form').addEventListener('submit', saveCampFromBuilder);
document.querySelectorAll('[data-close-builder]').forEach((button) => {
  button.addEventListener('click', () => closeDialogClean($('camp-builder')));
});

$('member-search').addEventListener('input', renderMemberPicker);
$('select-visible').addEventListener('click', selectVisibleMembers);
$('clear-selected').addEventListener('click', clearSelectedMembers);
$('toggle-selected-only').addEventListener('click', () => {
  showSelectedOnly = !showSelectedOnly;
  $('toggle-selected-only').setAttribute('aria-pressed', String(showSelectedOnly));
  renderMemberPicker();
});

$('search').addEventListener('input', applyFilters);
$('status-filter').addEventListener('change', applyFilters);
$('district-filter').addEventListener('change', applyFilters);
$('prev-page').addEventListener('click', () => {
  if (currentPage > 1) {
    currentPage--;
    renderTable();
  }
});
$('next-page').addEventListener('click', () => {
  currentPage++;
  renderTable();
});
$('export').addEventListener('click', exportCSV);

$('roster-body').addEventListener('click', (event) => {
  const target = event.target.closest('[data-record-key]');
  if (target) openStudentByKey(target.dataset.recordKey);
});

$('student-dialog').addEventListener('click', (event) => {
  if (event.target === $('student-dialog')) closeDialogClean($('student-dialog'));
});
$('camp-builder').addEventListener('click', (event) => {
  if (event.target === $('camp-builder')) closeDialogClean($('camp-builder'));
});

window.addEventListener('hashchange', () => {
  openTab(resolveTabFromLocation(), { push: false });
});

window.addEventListener('popstate', () => {
  if ($('camp-builder').open) {
    closeDialogClean($('camp-builder'), { fromPopstate: true });
    return;
  }
  if ($('student-dialog').open) {
    closeDialogClean($('student-dialog'), { fromPopstate: true });
    return;
  }
  openTab(resolveTabFromLocation(), { push: false });
});

document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !$('roster-view').hidden) {
    event.preventDefault();
    $('search').focus();
  }
  if (event.key === 'Escape') {
    if ($('student-dialog').open) closeDialogClean($('student-dialog'));
    if ($('camp-builder').open) closeDialogClean($('camp-builder'));
  }
});

// Initialize
records = assignRecordKeys(safeRead(ROSTER_KEY, []));
camps = safeRead(CAMPS_KEY, []);
activeCampId = camps[0]?.id || null;
$('camp-count').textContent = camps.length;

const initialTab = resolveTabFromLocation();
openTab(initialTab, { push: false });
loadWorkbook();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
