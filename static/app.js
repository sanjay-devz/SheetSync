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
let selectedMemberKeys = new Set();
let toastTimer;
const tabs = ['overview-view', 'roster-view', 'camp-view'];

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
}
function initials(name) { return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '—'; }
function normalize(value) { return String(value ?? '').toLocaleLowerCase(); }
function assignRecordKeys(input) {
  const seen = new Map();
  return input.map((source) => {
    const record = {...source};
    record['Room Number'] ??= '';
    record.Floor ??= '';
    const base = field(record, 'Enrollment ID') || field(record, 'Name') || 'student';
    const occurrence = (seen.get(base) || 0) + 1;
    seen.set(base, occurrence);
    record.__key = `${base}::${occurrence}`;
    return record;
  });
}
function countBy(key, source = records) {
  const counts = new Map();
  source.forEach((record) => { const value = field(record, key); if (value) counts.set(value, (counts.get(value) || 0) + 1); });
  return counts;
}
function mostCommon(key) { return [...countBy(key)].sort((a, b) => b[1] - a[1])[0]?.[0] || '—'; }
function statusClass(status) {
  const value = normalize(status);
  if (value.includes('approved')) return 'approved';
  if (value.includes('pending')) return 'pending';
  if (value.includes('reject') || value.includes('dismiss')) return 'rejected';
  return 'other';
}
function safeRead(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; }
}
function safeWrite(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { showToast('Device storage is full or unavailable. Export a backup before continuing.'); return false; }
}
function saveRoster() { return safeWrite(ROSTER_KEY, records); }
function saveCamps() { safeWrite(CAMPS_KEY, camps); $('camp-count').textContent = camps.length; }
function updateSummary() {
  const approved = records.filter((record) => statusClass(field(record, 'Enrollment Status')) === 'approved').length;
  $('total').textContent = records.length.toLocaleString();
  $('approved').textContent = approved.toLocaleString();
  $('districts').textContent = countBy('City').size.toLocaleString();
  $('group-hq').textContent = mostCommon('Group Name').replace(/^Gp HQ /i, '');
  $('nav-count').textContent = records.length;
  $('approved-caption').textContent = `${records.length ? Math.round(approved / records.length * 100) : 0}% of this roster`;
  $('top-sport').textContent = mostCommon('Sportsgames');
  $('top-locality').textContent = mostCommon('Locality');
  $('coverage').textContent = `${new Set(records.map((r) => field(r, 'Enrollment ID')).filter(Boolean)).size} unique IDs`;
  const unitCount = countBy('Group Name').size;
  $('snapshot-note').textContent = records.length ? (unitCount > 1 ? `Students represented across ${unitCount} coordinating groups.` : `${approved} of ${records.length} students are approved by their unit.`) : 'Import a workbook to get started.';
}
function buildDistrictChart() {
  const entries = [...countBy('City')].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
  const peak = Math.max(1, ...entries.map(([, count]) => count));
  $('district-chart').innerHTML = entries.map(([city, count], index) => `<div class="bar-row"><span class="bar-city" title="${escapeHTML(city)}">${escapeHTML(city)}</span><div class="bar-track"><div class="bar-fill bar-${index}" style="width:${Math.max(5, count / peak * 100)}%"></div></div><span class="bar-count">${count}<small> ${count === 1 ? 'student' : 'students'}</small></span></div>`).join('');
  $('district-chart').hidden = !entries.length;
  $('district-empty').hidden = entries.length > 0;
}
function populateFilters() {
  const status = $('status-filter'); const district = $('district-filter');
  status.replaceChildren(new Option('All statuses', ''));
  district.replaceChildren(new Option('All districts', ''));
  [...countBy('Enrollment Status').keys()].sort().forEach((value) => status.add(new Option(value, value)));
  [...countBy('City').keys()].sort().forEach((value) => district.add(new Option(value, value)));
}
function applyFilters() {
  const query = normalize($('search').value).trim(); const status = $('status-filter').value; const district = $('district-filter').value;
  filteredRecords = records.filter((record) => {
    const haystack = ['Name', 'Enrollment ID', 'City', 'Nrs', 'Sportsgames', 'Cocurricularactivity', 'Insorschoolname', 'Enrollment Status'].map((key) => field(record, key)).join(' ');
    return (!query || normalize(haystack).includes(query)) && (!status || field(record, 'Enrollment Status') === status) && (!district || field(record, 'City') === district);
  });
  currentPage = 1; renderTable();
}
function renderTable() {
  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE)); currentPage = Math.min(currentPage, totalPages);
  const start = (currentPage - 1) * PAGE_SIZE; const pageItems = filteredRecords.slice(start, start + PAGE_SIZE);
  $('roster-body').innerHTML = pageItems.map((record, index) => {
    const name = field(record, 'Name') || 'Unnamed student'; const sport = field(record, 'Sportsgames') || '—';
    const activity = field(record, 'Cocurricularactivity'); const status = field(record, 'Enrollment Status') || 'Status unavailable';
    return `<tr><td><button class="student-cell" data-record="${start + index}" aria-label="View ${escapeHTML(name)}"><span class="student-avatar avatar-${(start + index) % 5}">${escapeHTML(initials(name))}</span><span><b>${escapeHTML(name)}</b><small>${escapeHTML(field(record, 'Gender') || 'Student')}</small></span></button></td><td><span class="id-code">${escapeHTML(field(record, 'Enrollment ID') || '—')}</span></td><td><span class="district-cell"><i></i>${escapeHTML(field(record, 'City') || '—')}</span></td><td><span class="sport-cell">${escapeHTML(sport)}</span>${activity ? `<small class="activity-cell">${escapeHTML(activity)}</small>` : ''}</td><td><span class="status-badge ${statusClass(status)}"><i></i>${escapeHTML(status)}</span></td><td><button class="row-open" data-record="${start + index}" aria-label="Open student record">↗</button></td></tr>`;
  }).join('');
  $('no-results').hidden = filteredRecords.length > 0; $('table-wrap').classList.toggle('is-empty', !filteredRecords.length);
  $('record-count').textContent = filteredRecords.length; $('result-label').textContent = filteredRecords.length !== records.length ? `${filteredRecords.length} of ${records.length} records` : '';
  $('page-info').textContent = filteredRecords.length ? `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, filteredRecords.length)} of ${filteredRecords.length} students` : 'No students to display';
  $('page-number').textContent = `${currentPage} / ${totalPages}`; $('prev-page').disabled = currentPage <= 1; $('next-page').disabled = currentPage >= totalPages;
}
const detailSections = [
  ['Student details', ['Name', 'Enrollment ID', 'Gender', 'Dateofbirth', 'Nationality', 'Blood Group', 'Identificationmark', 'Medicalcomp']],
  ['Contact', ['Mobilenumber', 'Emailid', 'FatherName', 'MotherName', 'Nok Name', 'Nokrelationship', 'Nokcontactnumber']],
  ['Enrollment', ['Enrollment Status', 'Group Name', 'Armytype', 'Institutetype', 'Insorschoolname', 'AnoName']],
  ['Address', ['HouseNo', 'BuildingName', 'Room Number', 'Floor', 'Area', 'City', 'State', 'PinCode', 'Nrs']],
  ['Activities', ['Sportsgames', 'Cocurricularactivity', 'SkillDevelop Ncc', 'Primary Motivation', 'Dietary Preference', 'Locality']],
  ['Additional information', ['Religion', "Father's EduQual", "Mother's EduQual", 'Father Occupation', 'Mother Occupation', 'Father Annual Income', 'Mother Annual Income', 'Criminalcourt', 'Willingtomilitarytrng', 'Willingtoserverncc', 'Previouslyapplied', 'Dismiss']],
  ['Next of kin address', ['NOK House No', 'NOK Building Name', 'NOK Area', 'NOK City', 'NOK state', 'NOK Pincode', 'NOK Nrs']],
  ['Bank details', ['Bank Account Number', 'BankAccountHolderName', 'Ifsccode']]
];
function openStudent(index) {
  const record = filteredRecords[index] ?? records[index]; if (!record) return;
  const name = field(record, 'Name') || 'Student record';
  const sectionsHTML = detailSections.map(([title, keys]) => {
    const rows = keys.map((key) => {
      const value = field(record, key); if (!value && !['Room Number', 'Floor'].includes(key)) return '';
      return `<div class="detail-item"><span>${escapeHTML(key)}</span><b class="${value ? '' : 'detail-empty'}">${value ? escapeHTML(value) : 'Not provided'}</b></div>`;
    }).join('');
    return rows ? `<section class="detail-section"><h3>${escapeHTML(title)}</h3><div class="detail-grid">${rows}</div></section>` : '';
  }).join('');
  $('dialog-content').innerHTML = `<div class="dialog-heading"><div class="dialog-avatar">${escapeHTML(initials(name))}</div><div><div class="panel-overline">STUDENT RECORD</div><h2>${escapeHTML(name)}</h2><span class="id-code">${escapeHTML(field(record, 'Enrollment ID'))}</span></div><button class="dialog-close" aria-label="Close student record">×</button></div><div class="dialog-sections">${sectionsHTML}</div>`;
  $('student-dialog').showModal(); $('dialog-content').querySelector('.dialog-close').addEventListener('click', () => $('student-dialog').close());
}
function csvEscape(value) { return `"${String(value ?? '').replaceAll('"', '""')}"`; }
function downloadCSV(headers, rows, filename) {
  const content = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff', content], {type: 'text/csv;charset=utf-8'}));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
}
function exportCSV() {
  if (!filteredRecords.length) return showToast('There are no records to export.');
  const headers = Object.keys(records[0] || {}).filter((key) => key !== '__key');
  downloadCSV(headers, filteredRecords.map((record) => headers.map((key) => field(record, key))), 'fieldnote-enrollment.csv');
  showToast(`${filteredRecords.length} ${filteredRecords.length === 1 ? 'record' : 'records'} exported.`);
}
function showToast(message) {
  $('toast').textContent = message; $('toast').classList.add('visible'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 3000);
}
function setWorkbook(rows, name = 'Imported workbook') {
  if (!Array.isArray(rows) || !rows.length) throw new Error('No student rows were found in that file.');
  records = assignRecordKeys(rows);
  if (!saveRoster()) throw new Error('Could not save the workbook to this device. Check your available storage.');
  $('source-name').innerHTML = `Workbook on this device<small>${escapeHTML(name)}</small>`;
  $('last-updated').textContent = 'Stored on this device';
  updateSummary(); buildDistrictChart(); populateFilters(); applyFilters(); renderMemberPicker(); renderCamps();
}
async function importWorkbook(file) {
  if (!window.XLSX) throw new Error('Spreadsheet reader did not load. Reopen the page online, then try again.');
  const buffer = await file.arrayBuffer();
  const book = window.XLSX.read(buffer, {type: 'array', cellDates: false});
  const sheet = book.Sheets[book.SheetNames[0]];
  const rows = window.XLSX.utils.sheet_to_json(sheet, {defval: '', raw: false});
  setWorkbook(rows, file.name);
  showToast(`${records.length} students saved to this device.`);
  if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({type: 'ROSTER_IMPORTED'})).catch(() => {});
}
async function loadWorkbook() {
  const saved = safeRead(ROSTER_KEY, []);
  try {
    const response = await fetch('/api/enrollment', {cache: 'no-store'});
    if (!response.ok) throw new Error('No server workbook');
    const payload = await response.json();
    if (Array.isArray(payload.records) && payload.records.length) {
      setWorkbook(payload.records, payload.source || 'Local workbook');
      $('last-updated').textContent = payload.updated ? `Updated ${new Date(`${payload.updated}T00:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'})}` : 'Stored on this device';
      $('connection-label').firstChild.textContent = 'Workbook connected';
      return;
    }
  } catch { /* Static Vercel builds use the workbook imported on this device. */ }
  if (saved.length) {
    records = assignRecordKeys(saved); $('source-name').innerHTML = 'Workbook on this device<small>Saved privately in this browser</small>';
    updateSummary(); buildDistrictChart(); populateFilters(); applyFilters(); renderMemberPicker();
  } else {
    $('source-name').innerHTML = 'Import the workbook<small>It stays in this browser</small>';
    $('last-updated').textContent = 'Stored on this device';
    updateSummary(); buildDistrictChart(); renderTable(); renderMemberPicker();
  }
  renderCamps();
}
function openTab(tabId) {
  tabs.forEach((id) => { $(id).hidden = id !== tabId; });
  document.querySelectorAll('.nav-item[data-tab]').forEach((button) => button.classList.toggle('active', button.dataset.tab === tabId));
  const name = tabId === 'camp-view' ? 'Camp check-in' : tabId === 'roster-view' ? 'Roster' : 'Overview';
  $('crumb-name').textContent = name; window.history.replaceState(null, '', `#${tabId.replace('-view', '')}`);
  window.scrollTo({top: 0, behavior: 'smooth'});
  if (tabId === 'camp-view') renderCamps();
}
function activeCamp() { return camps.find((camp) => camp.id === activeCampId) || camps[0] || null; }
function completedCount(camp) {
  return (camp?.memberKeys || []).reduce((total, key) => total + (camp.checks || []).filter((check) => camp.done?.[key]?.[check]).length, 0);
}
function totalCheckCount(camp) { return (camp?.memberKeys?.length || 0) * (camp?.checks?.length || 0); }
function renderCamps() {
  $('camp-count').textContent = camps.length;
  $('camp-empty').hidden = camps.length > 0; $('camp-layout').hidden = camps.length === 0;
  if (!camps.length) return;
  const current = activeCamp(); if (!current) return;
  activeCampId = current.id;
  $('camp-list-items').innerHTML = camps.map((camp) => {
    const denominator = totalCheckCount(camp); const numerator = completedCount(camp);
    return `<button class="camp-list-item ${camp.id === current.id ? 'selected' : ''}" data-open-camp="${escapeHTML(camp.id)}"><span class="camp-list-dot"></span><span class="camp-list-copy"><b>${escapeHTML(camp.name)}</b><small>${camp.memberKeys.length} members · ${denominator ? Math.round(numerator / denominator * 100) : 0}% checked</small></span><span class="camp-list-arrow">›</span></button>`;
  }).join('');
  renderCampDetail(current);
}
function renderCampDetail(camp) {
  const byKey = new Map(records.map((record) => [record.__key, record]));
  const members = camp.memberKeys.map((key) => byKey.get(key)).filter(Boolean);
  const total = totalCheckCount(camp); const complete = completedCount(camp);
  const progress = total ? Math.round(complete / total * 100) : 0;
  const checks = camp.checks.map((check, index) => `<span class="check-chip"><i>${index + 1}</i>${escapeHTML(check)}</span>`).join('');
  const people = members.length ? members.map((record) => {
    const key = record.__key;
    const checklist = camp.checks.map((check, index) => {
      const checked = !!camp.done?.[key]?.[check];
      return `<label class="person-check ${checked ? 'is-checked' : ''}"><input type="checkbox" data-check-person="${escapeHTML(key)}" data-check-name="${escapeHTML(check)}" ${checked ? 'checked' : ''}><span class="checkmark">✓</span><span>${escapeHTML(check)}</span></label>`;
    }).join('');
    return `<article class="camp-person"><div class="camp-person-head"><span class="student-avatar avatar-${members.indexOf(record) % 5}">${escapeHTML(initials(field(record, 'Name')))}</span><span class="camp-person-name"><b>${escapeHTML(field(record, 'Name') || 'Unnamed student')}</b><small>${escapeHTML(field(record, 'Enrollment ID'))} · ${escapeHTML(field(record, 'City') || 'District not listed')}</small></span><span class="person-progress">${camp.checks.filter((check) => camp.done?.[key]?.[check]).length}/${camp.checks.length}</span></div><div class="person-checks">${checklist}</div></article>`;
  }).join('') : '<div class="picker-placeholder">No roster members are attached to this list.</div>';
  $('camp-detail').innerHTML = `<div class="camp-detail-head"><div><div class="panel-overline">CAMP CHECK-IN</div><h2>${escapeHTML(camp.name)}</h2><p>${members.length} selected ${members.length === 1 ? 'member' : 'members'}</p></div><div class="camp-head-actions"><button class="danger-btn" id="remove-camp">Remove list</button><button class="outline-btn" id="export-camp" ${members.length ? '' : 'disabled'}>↓ Export list</button></div></div><div class="progress-card"><div class="progress-copy"><span>CHECKLIST PROGRESS</span><b>${complete} <i>/</i> ${total} checks</b></div><span class="progress-percent">${progress}%</span><div class="progress-track"><div class="progress-fill" style="width:${progress}%"></div></div></div><div class="checks-legend"><span>CHECK EACH PERSON AS THEY COMPLETE IT</span><div class="check-chips">${checks}</div></div><div class="camp-people">${people}</div>`;
  $('camp-detail').querySelectorAll('[data-check-person]').forEach((input) => input.addEventListener('change', () => {
    const item = activeCamp(); const key = input.dataset.checkPerson; const name = input.dataset.checkName;
    item.done ||= {}; item.done[key] ||= {}; item.done[key][name] = input.checked;
    saveCamps(); renderCamps();
  }));
  $('export-camp')?.addEventListener('click', () => exportCamp(camp));
  $('remove-camp')?.addEventListener('click', () => {
    if (!window.confirm(`Remove “${camp.name}” and its saved check-ins from this device?`)) return;
    camps = camps.filter((item) => item.id !== camp.id); activeCampId = camps[0]?.id || null; saveCamps(); renderCamps();
    showToast('Camp list removed from this device.');
  });
}
function exportCamp(camp) {
  const byKey = new Map(records.map((record) => [record.__key, record])); const members = camp.memberKeys.map((key) => byKey.get(key)).filter(Boolean);
  const headers = ['Name', 'Enrollment ID', 'District', ...camp.checks];
  const rows = members.map((record) => [field(record, 'Name'), field(record, 'Enrollment ID'), field(record, 'City'), ...camp.checks.map((check) => camp.done?.[record.__key]?.[check] ? 'Complete' : 'Not complete')]);
  downloadCSV(headers, rows, `${camp.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-check-in.csv`);
  showToast('Camp check-in exported.');
}
function openCampBuilder() {
  if (!records.length) { openTab('roster-view'); showToast('Import your workbook before creating a camp list.'); return; }
  selectedMemberKeys = new Set(); $('camp-name').value = ''; $('member-search').value = '';
  $('camp-checks').value = 'Arrived\nHair cut\nNails trimmed\nShaved';
  renderMemberPicker(); $('camp-builder').showModal();
}
function renderMemberPicker() {
  const picker = $('member-picker'); if (!picker) return;
  const query = normalize($('member-search').value).trim();
  const visible = records.filter((record) => normalize(`${field(record, 'Name')} ${field(record, 'Enrollment ID')} ${field(record, 'City')}`).includes(query));
  picker.innerHTML = visible.length ? visible.map((record) => `<label class="member-option"><input type="checkbox" data-pick-member="${escapeHTML(record.__key)}" ${selectedMemberKeys.has(record.__key) ? 'checked' : ''}><span class="pick-box">✓</span><span class="member-option-copy"><b>${escapeHTML(field(record, 'Name') || 'Unnamed student')}</b><small>${escapeHTML(field(record, 'Enrollment ID'))} · ${escapeHTML(field(record, 'City'))}</small></span></label>`).join('') : '<div class="picker-placeholder">No matching members.</div>';
  picker.querySelectorAll('[data-pick-member]').forEach((input) => input.addEventListener('change', () => {
    if (input.checked) selectedMemberKeys.add(input.dataset.pickMember); else selectedMemberKeys.delete(input.dataset.pickMember);
    updateSelectionCount();
  }));
  updateSelectionCount();
}
function updateSelectionCount() { $('selection-count').textContent = `${selectedMemberKeys.size} selected`; }
function createCamp(event) {
  event.preventDefault();
  const name = $('camp-name').value.trim();
  const checks = [...new Set($('camp-checks').value.split(/\n|,/).map((value) => value.trim()).filter(Boolean))];
  if (!name) return showToast('Give this camp list a name.');
  if (!checks.length) return showToast('Add at least one detail to check.');
  if (!selectedMemberKeys.size) return showToast('Select at least one member.');
  const camp = {id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, checks, memberKeys: [...selectedMemberKeys], done: {}};
  camps.unshift(camp); activeCampId = camp.id; saveCamps(); $('camp-builder').close(); openTab('camp-view'); showToast(`${name} list created.`);
}
function selectVisibleMembers() {
  const query = normalize($('member-search').value).trim();
  const visible = records.filter((record) => normalize(`${field(record, 'Name')} ${field(record, 'Enrollment ID')} ${field(record, 'City')}`).includes(query));
  const allSelected = visible.length && visible.every((record) => selectedMemberKeys.has(record.__key));
  visible.forEach((record) => allSelected ? selectedMemberKeys.delete(record.__key) : selectedMemberKeys.add(record.__key));
  renderMemberPicker();
}
function showToast(message) {
  $('toast').textContent = message; $('toast').classList.add('visible'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 3000);
}

// Workbook import stays in-browser on the phone and never uploads the file.
$('workbook-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0]; if (!file) return;
  try { await importWorkbook(file); }
  catch (error) { showToast(error.message || 'Could not read that workbook.'); }
  finally { event.target.value = ''; }
});
$('camp-list-items').addEventListener('click', (event) => {
  const button = event.target.closest('[data-open-camp]'); if (!button) return;
  activeCampId = button.dataset.openCamp; renderCamps();
});
document.querySelectorAll('.nav-item[data-tab]').forEach((button) => button.addEventListener('click', () => openTab(button.dataset.tab)));
document.querySelectorAll('[data-go]').forEach((button) => button.addEventListener('click', () => openTab(button.dataset.go)));
document.querySelectorAll('[data-create-camp]').forEach((button) => button.addEventListener('click', openCampBuilder));
$('new-camp').addEventListener('click', openCampBuilder);
$('camp-form').addEventListener('submit', createCamp);
document.querySelectorAll('[data-close-builder]').forEach((button) => button.addEventListener('click', () => $('camp-builder').close()));
$('member-search').addEventListener('input', renderMemberPicker);
$('select-visible').addEventListener('click', selectVisibleMembers);
$('search').addEventListener('input', applyFilters);
$('status-filter').addEventListener('change', applyFilters);
$('district-filter').addEventListener('change', applyFilters);
$('prev-page').addEventListener('click', () => { currentPage--; renderTable(); });
$('next-page').addEventListener('click', () => { currentPage++; renderTable(); });
$('export').addEventListener('click', exportCSV);
$('roster-body').addEventListener('click', (event) => { const button = event.target.closest('[data-record]'); if (button) openStudent(Number(button.dataset.record)); });
$('student-dialog').addEventListener('click', (event) => { if (event.target === $('student-dialog')) $('student-dialog').close(); });
$('camp-builder').addEventListener('click', (event) => { if (event.target === $('camp-builder')) $('camp-builder').close(); });
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !$('roster-view').hidden) { event.preventDefault(); $('search').focus(); }
  if (event.key === 'Escape' && $('student-dialog').open) $('student-dialog').close();
});

records = assignRecordKeys(safeRead(ROSTER_KEY, []));
camps = safeRead(CAMPS_KEY, []); activeCampId = camps[0]?.id || null;
$('camp-count').textContent = camps.length;
loadWorkbook();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('/sw.js').catch(() => {});
