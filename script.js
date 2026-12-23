"use strict";

const TASKS_KEY = "suiviIT_tasks";
const HISTORY_KEY = "suiviIT_history";
const API_ENDPOINT = (location.hostname === "localhost" || location.hostname.endsWith(".local") || /^\d{1,3}(\.\d{1,3}){3}$/.test(location.hostname)) ? "api.php" : "/api/state";
const DATA_KEYS = { incidents: "suiviIT_incidents", projects: "suiviIT_projects", infrastructure: "suiviIT_infrastructure" };
const STATUSES = ["En attente", "En cours", "Terminée"];
const PRIORITIES = ["Faible", "Intermédiaire", "Élevée"];
const $ = (id) => document.getElementById(id);
const modal = $("taskModal");
const progressModal = $("progressModal");
const taskForm = $("taskForm");
let editingId = null;

function readStorage(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch (error) {
    console.error(`Impossible de lire ${key} depuis localStorage.`, error);
    return [];
  }
}

let tasks = readStorage(TASKS_KEY).map((task, index) => ({
  id: task.id ?? `legacy-${index}-${Date.now()}`,
  name: task.name || "Tâche sans intitulé",
  description: task.description || "",
  branch: task.branch || "MMA",
  owner: task.owner || "Non attribué",
  start: task.start || "",
  due: task.due || "",
  priority: PRIORITIES.includes(task.priority) ? task.priority : "Intermédiaire",
  status: STATUSES.includes(task.status) ? task.status : "En attente",
  progress: Math.max(0, Math.min(100, Number(task.progress) || 0)),
  createdAt: task.createdAt || new Date().toISOString(),
  updatedAt: task.updatedAt || task.createdAt || new Date().toISOString(),
  updates: Array.isArray(task.updates) ? task.updates : []
}));
let history = readStorage(HISTORY_KEY);
const collections = Object.fromEntries(Object.entries(DATA_KEYS).map(([name, key]) => [name, readStorage(key)]));
collections.incidents = collections.incidents.map((incident) => ({
  ...incident,
  priority: PRIORITIES.includes(incident.priority) ? incident.priority : "Intermédiaire"
}));
let activeCollection = null;
let editingEntityId = null;
let serverSnapshot = null;
let serverSyncBusy = false;
let serverHasPendingChanges = false;
let saveQueue = Promise.resolve();
let listSortKey = "due";
let listSortDirection = "asc";

function currentState() {
  return { tasks, incidents: collections.incidents, projects: collections.projects, infrastructure: collections.infrastructure, history };
}

function setServerStatus(message, offline = false) {
  const status = $("connectionStatus");
  status.textContent = message;
  status.classList.toggle("offline", offline);
}

async function apiRequest(method, body) {
  const response = await fetch(API_ENDPOINT, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store"
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Erreur HTTP ${response.status}`);
  return result;
}

function cloneState(state) { return JSON.parse(JSON.stringify(state)); }

function stateDiff(before, after) {
  const operations = [];
  for (const collection of ["tasks", "incidents", "projects", "infrastructure", "history"]) {
    const previous = new Map((before?.[collection] || []).map((record) => [String(record.id), record]));
    const current = new Map((after[collection] || []).map((record) => [String(record.id), record]));
    for (const [id, record] of current) {
      if (!previous.has(id) || JSON.stringify(previous.get(id)) !== JSON.stringify(record)) operations.push({ action: "upsert", collection, id, data: record });
    }
    for (const id of previous.keys()) if (!current.has(id)) operations.push({ action: "delete", collection, id });
  }
  return operations;
}

function saveData() {
  if (!serverSnapshot) { serverHasPendingChanges = true; return Promise.resolve(false); }
  saveQueue = saveQueue.then(async () => {
    const nextState = cloneState(currentState());
    const operations = stateDiff(serverSnapshot, nextState);
    if (operations.length) {
      serverSyncBusy = true;
      await apiRequest("POST", { operations });
      serverSnapshot = nextState;
    }
    serverHasPendingChanges = false;
    setServerStatus("Synchronisé avec le serveur");
    return true;
  }).catch((error) => {
    serverHasPendingChanges = true;
    setServerStatus("Serveur indisponible · synchronisation en attente", true);
    console.error("Échec de la synchronisation avec la base de données.", error);
    return false;
  }).finally(() => { serverSyncBusy = false; });
  return saveQueue;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function logActivity(type, task, detail = "", module = "tasks") {
  history.unshift({ id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, type, module, taskId: task.id, taskName: task.name || task.title || task.asset || "Élément", detail, date: new Date().toISOString() });
  history = history.slice(0, 1000);
}

function localDate(value) {
  if (!value) return "À définir";
  const parts = value.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : value;
}

function isOverdue(task) {
  return Boolean(task.due && task.status !== "Terminée" && task.due < new Date().toISOString().slice(0, 10));
}

function statusClass(status) {
  return ({ "En attente": "badge-waiting", "En cours": "badge-progress", "Terminée": "badge-done" })[status] || "badge-waiting";
}

function renderTasks() {
  const query = $("searchTasks").value.trim().toLocaleLowerCase("fr");
  const selectedStatus = $("filterStatus").value;
  const visibleTasks = tasks.filter((task) => {
    const text = `${task.name} ${task.description} ${task.branch} ${task.owner}`.toLocaleLowerCase("fr");
    return (!query || text.includes(query)) && (!selectedStatus || task.status === selectedStatus);
  });
  const table = $("taskTable");
  if (!visibleTasks.length) {
    table.innerHTML = `<tr><td colspan="7" class="empty-state">${tasks.length ? "Aucune tâche ne correspond aux filtres." : "Aucune tâche enregistrée. Ajoutez votre première tâche pour commencer."}</td></tr>`;
  } else {
    table.innerHTML = visibleTasks.map((task) => `
      <tr>
        <td><div class="task-name">${escapeHTML(task.name)}</div><span class="task-id">${escapeHTML(task.id)}</span>${task.description ? `<div class="description-preview">${escapeHTML(task.description)}</div>` : ""}</td>
        <td>${escapeHTML(task.branch)}</td><td>${escapeHTML(task.owner)}</td>
        <td class="${isOverdue(task) ? "due-date late" : "due-date"}">${localDate(task.due)}${isOverdue(task) ? " · Retard" : ""}</td>
        <td><span class="badge ${statusClass(task.status)}">${escapeHTML(task.status)}</span></td>
        <td class="progress-cell"><div class="progress-track" aria-label="Avancement ${task.progress}%"><span style="width:${task.progress}%"></span></div><div class="progress-caption"><span>Avancement</span><strong>${task.progress}%</strong></div></td>
        <td><div class="action-group"><button class="action-btn" data-action="progress" data-id="${escapeHTML(task.id)}" title="Mettre à jour l'avancement">Avancement</button><button class="action-btn" data-action="edit" data-id="${escapeHTML(task.id)}" title="Modifier la tâche">Modifier</button><button class="action-btn delete" data-action="delete" data-id="${escapeHTML(task.id)}" title="Supprimer la tâche">Supprimer</button></div></td>
      </tr>`).join("");
  }
  renderStats();
}

function getFilteredTasks() {
  const query = $("listTaskSearch").value.trim().toLocaleLowerCase("fr");
  const status = $("listTaskStatus").value;
  const branch = $("listTaskBranch").value;
  const priority = $("listTaskPriority").value;
  const overdueOnly = $("listTaskOverdue").checked;
  const filtered = tasks.filter((task) => {
    const text = [task.id, task.name, task.description, task.branch, task.owner, task.start, task.due, task.priority, task.status, task.progress].join(" ").toLocaleLowerCase("fr");
    return (!query || text.includes(query)) && (!status || task.status === status) && (!branch || task.branch === branch) && (!priority || task.priority === priority) && (!overdueOnly || isOverdue(task));
  });
  const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
  filtered.sort((a, b) => {
    const av = a[listSortKey] ?? "";
    const bv = b[listSortKey] ?? "";
    const comparison = typeof av === "number" && typeof bv === "number" ? av - bv : collator.compare(String(av), String(bv));
    return comparison * (listSortDirection === "asc" ? 1 : -1);
  });
  return filtered;
}

function renderListTasks() {
  const filtered = getFilteredTasks();
  $("listTaskResultCount").textContent = `${filtered.length} ${filtered.length === 1 ? "tâche" : "tâches"}${filtered.length !== tasks.length ? ` sur ${tasks.length}` : ""}`;
  document.querySelectorAll("[data-sort]").forEach((button) => {
    const active = button.dataset.sort === listSortKey;
    button.classList.toggle("sorted", active);
    button.querySelector("span").textContent = active ? (listSortDirection === "asc" ? "↑" : "↓") : "↕";
    button.setAttribute("aria-label", `Trier par ${button.textContent.trim()}`);
  });
  $("listTaskTable").innerHTML = filtered.length ? filtered.map((task) => `<tr data-task-id="${escapeHTML(task.id)}" tabindex="0" title="Cliquer pour modifier cette tâche">
    <td class="sheet-id">${escapeHTML(task.id)}</td><td class="sheet-title">${escapeHTML(task.name)}</td><td class="sheet-description">${escapeHTML(task.description || "—")}</td>
    <td>${escapeHTML(task.branch)}</td><td>${escapeHTML(task.owner)}</td><td>${localDate(task.start)}</td><td class="${isOverdue(task) ? "due-date late" : ""}">${localDate(task.due)}${isOverdue(task) ? " · Retard" : ""}</td>
    <td>${escapeHTML(task.priority)}</td><td><span class="badge ${statusClass(task.status)}">${escapeHTML(task.status)}</span></td>
    <td class="progress-cell"><div class="progress-track"><span style="width:${task.progress}%"></span></div><div class="progress-caption"><span>Avancement</span><strong>${task.progress}%</strong></div></td>
    <td>${localDate(task.createdAt?.slice(0, 10))}</td><td>${localDate(task.updatedAt?.slice(0, 10))}</td>
  </tr>`).join("") : `<tr><td colspan="12" class="empty-state">${tasks.length ? "Aucune tâche ne correspond aux filtres." : "Aucune tâche enregistrée."}</td></tr>`;
}

function renderStats() {
  const countStatus = (status) => tasks.filter((task) => task.status === status).length;
  $("totalTasks").textContent = tasks.length;
  $("waitingTasks").textContent = countStatus("En attente");
  $("progressTasks").textContent = countStatus("En cours");
  $("doneTasks").textContent = countStatus("Terminée");
  $("overdueTasks").textContent = tasks.filter(isOverdue).length;
  const average = tasks.length ? Math.round(tasks.reduce((sum, task) => sum + task.progress, 0) / tasks.length) : 0;
  $("averageProgress").textContent = `${average}%`;
}

function renderHistory() {
  const recent = history.slice(0, 8);
  $("activityCount").textContent = `${history.length} ${history.length > 1 ? "événements" : "événement"}`;
  $("activityList").innerHTML = recent.length ? recent.map((entry) => {
    const labels = { create: "Création", edit: "Modification", delete: "Suppression", progress: "Avancement mis à jour", status: "Statut modifié" };
    const date = new Date(entry.date);
    const dateLabel = Number.isNaN(date.getTime()) ? "" : date.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
    return `<article class="activity-item"><span class="activity-dot"></span><div class="activity-copy"><strong>${escapeHTML(labels[entry.type] || "Activité")} · ${escapeHTML(entry.module || "tasks")}</strong> — ${escapeHTML(entry.taskName)}${entry.detail ? `<div class="activity-comment">${escapeHTML(entry.detail)}</div>` : ""}<small>${escapeHTML(dateLabel)}</small></div></article>`;
  }).join("") : `<p class="empty-state">Les créations, modifications et mises à jour apparaîtront ici.</p>`;
}

function renderFullHistory() {
  const query = $("historySearch").value.trim().toLocaleLowerCase("fr");
  const entries = history.filter((entry) => `${entry.taskName} ${entry.detail} ${entry.module}`.toLocaleLowerCase("fr").includes(query));
  $("fullHistory").innerHTML = entries.length ? entries.map((entry) => {
    const date = new Date(entry.date);
    const dateLabel = Number.isNaN(date.getTime()) ? "" : date.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
    const verb = { create: "Création", edit: "Modification", delete: "Suppression", progress: "Mise à jour de l'avancement", status: "Changement de statut" }[entry.type] || "Activité";
    return `<article class="full-history-row"><span class="activity-dot"></span><div><strong>${escapeHTML(verb)} · ${escapeHTML(entry.module || "tasks")}</strong><p>${escapeHTML(entry.taskName)}${entry.detail ? ` — ${escapeHTML(entry.detail)}` : ""}</p></div><time>${escapeHTML(dateLabel)}</time></article>`;
  }).join("") : `<p class="empty-state">Aucune activité trouvée.</p>`;
}

const entitySchemas = {
  incidents: { title: "incident", fields: [
    { key: "title", label: "Intitulé de l'incident", required: true, max: 120 }, { key: "description", label: "Description", type: "textarea", full: true },
    { key: "branch", label: "Filiale", required: true, options: ["ICF", "IAM", "KFT", "MMA", "DFA"] }, { key: "owner", label: "Responsable", required: true, max: 100 },
    { key: "priority", label: "Priorité", options: ["Faible", "Intermédiaire", "Élevée"] }, { key: "status", label: "Statut", options: ["Ouvert", "En cours", "Résolu", "Fermé"] }
  ] },
  projects: { title: "projet", fields: [
    { key: "title", label: "Nom du projet", required: true, max: 120 }, { key: "description", label: "Description", type: "textarea", full: true },
    { key: "owner", label: "Responsable", required: true, max: 100 }, { key: "branch", label: "Filiale", options: ["ICF", "IAM", "KFT", "MMA", "DFA"] },
    { key: "due", label: "Échéance", type: "date" }, { key: "status", label: "Statut", options: ["Planifié", "En cours", "En pause", "Terminé"] },
    { key: "progress", label: "Avancement (%)", type: "number", min: 0, max: 100 }
  ] },
  infrastructure: { title: "infrastructure", fields: [
    { key: "asset", label: "Nom de l'équipement ou service", required: true, max: 120 }, { key: "type", label: "Type", required: true, max: 80 },
    { key: "branch", label: "Filiale", options: ["ICF", "IAM", "KFT", "MMA", "DFA"] }, { key: "owner", label: "Responsable", max: 100 },
    { key: "status", label: "État", options: ["Opérationnel", "En maintenance", "Indisponible"] }, { key: "notes", label: "Notes", type: "textarea", full: true }
  ] }
};

function renderCollection(kind) {
  const inputId = { incidents: "incidentSearch", projects: "projectSearch", infrastructure: "infraSearch" }[kind];
  const query = $(inputId).value.trim().toLocaleLowerCase("fr");
  const filterId = { incidents: "incidentFilter", infrastructure: "infraFilter" }[kind];
  const filter = filterId ? $(filterId).value : "";
  const targetId = { incidents: "incidentTable", projects: "projectTable", infrastructure: "infraTable" }[kind];
  const all = collections[kind];
  const visible = all.filter((item) => JSON.stringify(item).toLocaleLowerCase("fr").includes(query) && (!filter || item.status === filter));
  const empty = `<tr><td colspan="7" class="empty-state">${all.length ? "Aucun résultat pour ces filtres." : `Aucun ${entitySchemas[kind].title} enregistré.`}</td></tr>`;
  const actions = (item) => `<td><div class="action-group"><button class="action-btn" data-entity-action="edit" data-kind="${kind}" data-id="${escapeHTML(item.id)}">Modifier</button><button class="action-btn delete" data-entity-action="delete" data-kind="${kind}" data-id="${escapeHTML(item.id)}">Supprimer</button></div></td>`;
  $(targetId).innerHTML = visible.length ? visible.map((item) => {
    if (kind === "incidents") return `<tr><td><strong>${escapeHTML(item.title)}</strong><div class="description-preview">${escapeHTML(item.description || "")}</div></td><td>${escapeHTML(item.branch)}</td><td><span class="badge ${item.priority === "Élevée" ? "badge-suspended" : "badge-waiting"}">${escapeHTML(item.priority)}</span></td><td>${escapeHTML(item.owner)}</td><td>${localDate(item.createdAt?.slice(0, 10))}</td><td><span class="badge ${item.status === "Résolu" || item.status === "Fermé" ? "badge-done" : "badge-progress"}">${escapeHTML(item.status)}</span></td>${actions(item)}</tr>`;
    if (kind === "projects") return `<tr><td><strong>${escapeHTML(item.title)}</strong><div class="description-preview">${escapeHTML(item.description || "")}</div></td><td>${escapeHTML(item.owner)}</td><td>${localDate(item.due)}</td><td><span class="badge ${item.status === "Terminé" ? "badge-done" : "badge-progress"}">${escapeHTML(item.status)}</span></td><td class="progress-cell"><div class="progress-track"><span style="width:${item.progress || 0}%"></span></div><div class="progress-caption"><span>Avancement</span><strong>${item.progress || 0}%</strong></div></td>${actions(item)}</tr>`;
    return `<tr><td><strong>${escapeHTML(item.asset)}</strong><div class="description-preview">${escapeHTML(item.notes || "")}</div></td><td>${escapeHTML(item.type)}</td><td>${escapeHTML(item.branch)}</td><td>${escapeHTML(item.owner || "—")}</td><td><span class="badge ${item.status === "Opérationnel" ? "badge-done" : item.status === "Indisponible" ? "badge-suspended" : "badge-progress"}">${escapeHTML(item.status)}</span></td>${actions(item)}</tr>`;
  }).join("") : empty;
}

function renderReports() {
  const counts = STATUSES.map((status) => [status, tasks.filter((task) => task.status === status).length]);
  const max = Math.max(1, ...counts.map(([, count]) => count));
  $("taskChart").innerHTML = counts.map(([status, count]) => `<div class="chart-row"><span>${escapeHTML(status)}</span><div class="chart-track"><i style="width:${Math.round(count / max * 100)}%"></i></div><strong>${count}</strong></div>`).join("");
  const late = tasks.filter(isOverdue);
  const completed = tasks.filter((task) => task.status === "Terminée");
  $("reportStats").innerHTML = `<p>Total des tâches <strong>${tasks.length}</strong></p><p>Tâches en retard <strong>${late.length}</strong></p><p>Tâches terminées <strong>${completed.length}</strong></p><p>Avancement moyen <strong>${$("averageProgress").textContent}</strong></p><p>Incidents ouverts <strong>${collections.incidents.filter((item) => item.status === "Ouvert" || item.status === "En cours").length}</strong></p><p>Projets actifs <strong>${collections.projects.filter((item) => item.status === "En cours").length}</strong></p>`;
  $("overdueTable").innerHTML = late.length ? late.map((task) => `<tr><td>${escapeHTML(task.name)}</td><td>${escapeHTML(task.owner)}</td><td class="due-date late">${localDate(task.due)}</td><td>${task.progress}%</td></tr>`).join("") : `<tr><td colspan="4" class="empty-state">Aucune tâche en retard.</td></tr>`;
  $("completedTable").innerHTML = completed.length ? completed.map((task) => `<tr><td>${escapeHTML(task.name)}</td><td>${escapeHTML(task.owner)}</td><td>${localDate(task.due)}</td><td>${localDate(task.updatedAt?.slice(0, 10))}</td></tr>`).join("") : `<tr><td colspan="4" class="empty-state">Aucune tâche terminée.</td></tr>`;
}

function render() {
  renderTasks(); renderListTasks(); renderHistory(); renderFullHistory();
  Object.keys(DATA_KEYS).forEach(renderCollection);
  renderReports();
}

function showModal(target) { target.classList.add("show"); target.setAttribute("aria-hidden", "false"); }
function hideModal(target) { target.classList.remove("show"); target.setAttribute("aria-hidden", "true"); }

function resetTaskForm() {
  taskForm.reset();
  editingId = null;
  $("modalTitle").textContent = "Nouvelle tâche";
  $("saveTask").textContent = "Enregistrer la tâche";
}

function openNewTask() { resetTaskForm(); showModal(modal); $("taskName").focus(); }

function openEditTask(id) {
  const task = tasks.find((item) => String(item.id) === String(id));
  if (!task) return;
  editingId = task.id;
  $("modalTitle").textContent = "Modifier la tâche";
  $("saveTask").textContent = "Enregistrer les modifications";
  $("taskName").value = task.name;
  $("taskDescription").value = task.description;
  $("taskBranch").value = task.branch;
  $("taskOwner").value = task.owner;
  $("taskStart").value = task.start;
  $("taskDue").value = task.due;
  $("taskPriority").value = task.priority;
  $("taskStatus").value = task.status;
  $("taskProgress").value = task.progress;
  showModal(modal);
}

function openProgress(id) {
  const task = tasks.find((item) => String(item.id) === String(id));
  if (!task) return;
  $("progressTaskId").value = task.id;
  $("progressTaskName").textContent = task.name;
  $("progressValue").value = task.progress;
  $("progressComment").value = "";
  const updates = Array.isArray(task.updates) ? task.updates : [];
  $("taskUpdateHistory").innerHTML = updates.length ? updates.map((update) => {
    const date = new Date(update.date);
    const dateLabel = Number.isNaN(date.getTime()) ? "" : date.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
    return `<div class="update-entry"><strong>${Math.max(0, Math.min(100, Number(update.progress) || 0))}%</strong>${update.comment ? ` · ${escapeHTML(update.comment)}` : ""}<small>${escapeHTML(dateLabel)}</small></div>`;
  }).join("") : `<p class="update-empty">Aucune mise à jour enregistrée pour cette tâche.</p>`;
  updateProgressPreview();
  showModal(progressModal);
}

function updateProgressPreview() {
  const value = Math.max(0, Math.min(100, Number($("progressValue").value) || 0));
  $("progressPreview").style.width = `${value}%`;
  $("progressPreviewLabel").textContent = `${value}%`;
}

$("openForm").addEventListener("click", openNewTask);
$("closeForm").addEventListener("click", () => { hideModal(modal); resetTaskForm(); });
$("cancelForm").addEventListener("click", () => { hideModal(modal); resetTaskForm(); });
$("closeProgress").addEventListener("click", () => hideModal(progressModal));
$("cancelProgress").addEventListener("click", () => hideModal(progressModal));
$("searchTasks").addEventListener("input", renderTasks);
$("filterStatus").addEventListener("change", renderTasks);
$("progressValue").addEventListener("input", updateProgressPreview);
["listTaskSearch", "listTaskStatus", "listTaskBranch", "listTaskPriority", "listTaskOverdue"].forEach((id) => {
  $(id).addEventListener(id === "listTaskSearch" ? "input" : "change", renderListTasks);
});
$("resetListTaskFilters").addEventListener("click", () => {
  $("listTaskSearch").value = ""; $("listTaskStatus").value = ""; $("listTaskBranch").value = "";
  $("listTaskPriority").value = ""; $("listTaskOverdue").checked = false; renderListTasks();
});
$("listTaskTable").addEventListener("click", (event) => {
  const row = event.target.closest("tr[data-task-id]");
  if (row) openEditTask(row.dataset.taskId);
});
$("listTaskTable").addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const row = event.target.closest("tr[data-task-id]");
  if (!row) return;
  event.preventDefault();
  openEditTask(row.dataset.taskId);
});
document.querySelectorAll("[data-sort]").forEach((button) => button.addEventListener("click", () => {
  if (listSortKey === button.dataset.sort) listSortDirection = listSortDirection === "asc" ? "desc" : "asc";
  else { listSortKey = button.dataset.sort; listSortDirection = "asc"; }
  renderListTasks();
}));

function switchView(view) {
  const dashboardVisible = view === "dashboard";
  [document.querySelector(".page-title"), document.querySelector(".stats"), $("tasks"), $("activity")].forEach((node) => { node.hidden = !dashboardVisible; });
  document.querySelectorAll(".module-view").forEach((node) => { node.hidden = node.id !== `view-${view}`; });
  document.querySelectorAll("nav a[data-view]").forEach((link) => link.classList.toggle("active", link.dataset.view === view));
  if (view === "dashboard") window.scrollTo({ top: 0, behavior: "smooth" });
  else document.querySelector(`#view-${view}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

document.querySelectorAll("nav a[data-view]").forEach((link) => link.addEventListener("click", (event) => {
  event.preventDefault();
  const view = link.dataset.view;
  switchView(view);
  if (view === "dashboard" && link.getAttribute("href") === "#tasks") $("tasks").scrollIntoView({ behavior: "smooth" });
}));

function openEntityForm(kind, id = null) {
  const schema = entitySchemas[kind];
  if (!schema) return;
  activeCollection = kind;
  editingEntityId = id;
  const current = id === null ? {} : collections[kind].find((item) => String(item.id) === String(id));
  if (id !== null && !current) return;
  $("entityModalTitle").textContent = `${id === null ? "Nouveau" : "Modifier"} ${schema.title}`;
  $("entityModalSubtitle").textContent = id === null ? "Complétez les champs puis enregistrez." : "Mettez à jour les informations puis enregistrez.";
  $("entityFields").innerHTML = schema.fields.map((field) => {
    const value = current[field.key] ?? (field.key === "status" ? field.options[0] : field.key === "priority" ? "Intermédiaire" : field.key === "progress" ? 0 : "");
    const idAttr = `entity-${field.key}`;
    let control;
    if (field.options) control = `<select id="${idAttr}" ${field.required ? "required" : ""}>${field.options.map((option) => `<option ${option === value ? "selected" : ""}>${escapeHTML(option)}</option>`).join("")}</select>`;
    else if (field.type === "textarea") control = `<textarea id="${idAttr}" maxlength="1000">${escapeHTML(value)}</textarea>`;
    else control = `<input id="${idAttr}" type="${field.type || "text"}" value="${escapeHTML(value)}" ${field.required ? "required" : ""} ${field.max ? `maxlength="${field.max}"` : ""} ${field.type === "number" ? `min="${field.min}" max="${field.max}"` : ""}>`;
    return `<div class="form-group ${field.full ? "full" : ""}"><label for="${idAttr}">${escapeHTML(field.label)}${field.required ? " *" : ""}</label>${control}</div>`;
  }).join("");
  showModal($("entityModal"));
}

document.querySelectorAll("[data-add]").forEach((button) => button.addEventListener("click", () => openEntityForm(button.dataset.add)));
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-entity-action]");
  if (!button) return;
  const { kind, id } = button.dataset;
  const index = collections[kind]?.findIndex((item) => String(item.id) === String(id));
  if (index === undefined || index < 0) return;
  const item = collections[kind][index];
  if (button.dataset.entityAction === "edit") openEntityForm(kind, id);
  if (button.dataset.entityAction === "delete" && confirm(`Supprimer « ${item.title || item.asset} » ? Cette action est définitive.`)) {
    collections[kind].splice(index, 1);
    logActivity("delete", item, "", kind);
    saveData(); render();
  }
});

$("entityForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const schema = entitySchemas[activeCollection];
  if (!schema) return;
  const values = Object.fromEntries(schema.fields.map((field) => {
    const value = $(`entity-${field.key}`).value;
    return [field.key, field.type === "number" ? Math.max(0, Math.min(100, Number(value) || 0)) : value.trim()];
  }));
  const now = new Date().toISOString();
  if (activeCollection === "projects" && values.status === "Terminé") values.progress = 100;
  if (editingEntityId !== null) {
    const item = collections[activeCollection].find((entry) => String(entry.id) === String(editingEntityId));
    Object.assign(item, values, { updatedAt: now });
    logActivity("edit", item, "", activeCollection);
  } else {
    const id = `${activeCollection.slice(0, 1).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
    const item = { id, ...values, createdAt: now, updatedAt: now };
    collections[activeCollection].unshift(item);
    logActivity("create", item, "", activeCollection);
  }
  saveData(); render(); hideModal($("entityModal"));
});

function closeEntityModal() { hideModal($("entityModal")); }
$("closeEntity").addEventListener("click", closeEntityModal);
$("cancelEntity").addEventListener("click", closeEntityModal);
$("entityModal").addEventListener("click", (event) => { if (event.target === $("entityModal")) closeEntityModal(); });

["incidentSearch", "projectSearch", "infraSearch"].forEach((id) => $(id).addEventListener("input", () => {
  const kind = { incidentSearch: "incidents", projectSearch: "projects", infraSearch: "infrastructure" }[id]; renderCollection(kind);
}));
["incidentFilter", "infraFilter"].forEach((id) => $(id).addEventListener("change", () => renderCollection(id === "incidentFilter" ? "incidents" : "infrastructure")));
$("historySearch").addEventListener("input", renderFullHistory);

function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click();
  URL.revokeObjectURL(url);
}
$("exportCsv").addEventListener("click", () => {
  const headers = ["Identifiant", "Intitulé", "Description", "Filiale", "Responsable", "Date de début", "Échéance", "Priorité", "Statut", "Avancement", "Créée le", "Modifiée le"];
  const cell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const rows = tasks.map((task) => [task.id, task.name, task.description, task.branch, task.owner, task.start, task.due, task.priority, task.status, `${task.progress}%`, task.createdAt, task.updatedAt]);
  downloadFile("suivi-it-taches.csv", `\uFEFF${[headers, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}`, "text/csv;charset=utf-8");
});
$("exportFilteredTasks").addEventListener("click", () => {
  const headers = ["Identifiant", "Intitulé", "Description", "Filiale", "Responsable", "Date de début", "Échéance", "Priorité", "Statut", "Avancement", "Créée le", "Modifiée le"];
  const cell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const rows = getFilteredTasks().map((task) => [task.id, task.name, task.description, task.branch, task.owner, task.start, task.due, task.priority, task.status, `${task.progress}%`, task.createdAt, task.updatedAt]);
  downloadFile("suivi-it-liste-taches.csv", `\uFEFF${[headers, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}`, "text/csv;charset=utf-8");
});

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;
  if (action === "edit") openEditTask(id);
  if (action === "progress") openProgress(id);
  if (action === "delete") {
    const task = tasks.find((item) => String(item.id) === String(id));
    if (!task || !confirm(`Supprimer la tâche « ${task.name} » ? Cette action est définitive.`)) return;
    tasks = tasks.filter((item) => String(item.id) !== String(id));
    logActivity("delete", task);
    saveData(); render();
  }
});

taskForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const progress = Math.max(0, Math.min(100, Number($("taskProgress").value) || 0));
  let status = $("taskStatus").value;
  if (progress === 100 && status !== "Terminée") {
    if (!confirm("Cet avancement est à 100 %. Confirmer la clôture de la tâche ?")) return;
    status = "Terminée";
  }
  if (status === "Terminée" && progress !== 100) {
    if (!confirm("Marquer la tâche comme terminée et fixer son avancement à 100 % ?")) return;
  }
  const values = {
    name: $("taskName").value.trim(), description: $("taskDescription").value.trim(), branch: $("taskBranch").value,
    owner: $("taskOwner").value.trim(), start: $("taskStart").value, due: $("taskDue").value,
    priority: $("taskPriority").value, status, progress: status === "Terminée" ? 100 : progress
  };
  if (values.start && values.due && values.due < values.start) {
    alert("La date d'échéance doit être égale ou postérieure à la date de début.");
    return;
  }
  const now = new Date().toISOString();
  if (editingId !== null) {
    const index = tasks.findIndex((task) => String(task.id) === String(editingId));
    if (index < 0) return;
    const previous = tasks[index];
    tasks[index] = { ...previous, ...values, updatedAt: now };
    if (previous.status !== values.status) logActivity("status", tasks[index], `${previous.status} → ${values.status}`);
    else logActivity("edit", tasks[index]);
  } else {
    const task = { id: `T-${Date.now().toString(36).toUpperCase()}`, ...values, createdAt: now, updatedAt: now, updates: [] };
    tasks.unshift(task);
    logActivity("create", task);
  }
  saveData(); render(); hideModal(modal); resetTaskForm();
});

$('progressForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const task = tasks.find((item) => String(item.id) === String($("progressTaskId").value));
  if (!task) return;
  const value = Math.max(0, Math.min(100, Number($("progressValue").value)));
  if (value === 100 && task.status !== "Terminée" && !confirm("Confirmer la clôture de cette tâche à 100 % ?")) return;
  const previousValue = task.progress;
  task.progress = value;
  task.updatedAt = new Date().toISOString();
  if (value === 100) task.status = "Terminée";
  const comment = $("progressComment").value.trim();
  const update = { progress: value, comment, date: task.updatedAt };
  task.updates = Array.isArray(task.updates) ? task.updates : [];
  task.updates.unshift(update);
  const detail = `${previousValue}% → ${value}%${comment ? ` — ${comment}` : ""}`;
  logActivity("progress", task, detail);
  const saved = await saveData();
  render();
  if (saved) hideModal(progressModal);
});

[modal, progressModal].forEach((overlay) => overlay.addEventListener("click", (event) => {
  if (event.target === overlay) {
    hideModal(overlay);
    if (overlay === modal) resetTaskForm();
  }
}));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    hideModal(modal); hideModal(progressModal); hideModal($("entityModal")); resetTaskForm();
  }
});

function installServerState(state) {
  tasks = Array.isArray(state.tasks) ? state.tasks : [];
  history = Array.isArray(state.history) ? state.history : [];
  Object.keys(DATA_KEYS).forEach((key) => { collections[key] = Array.isArray(state[key]) ? state[key] : []; });
  serverSnapshot = cloneState(currentState());
  serverHasPendingChanges = false;
  render();
}

let serverInitPromise = null;
async function initializeServer() {
  if (serverInitPromise) return serverInitPromise;
  serverInitPromise = (async () => {
    try {
      let response = await apiRequest("GET");
      if (response.empty) {
        const legacyState = cloneState(currentState());
        const hasLegacyData = Object.values(legacyState).some((records) => Array.isArray(records) && records.length > 0);
        if (hasLegacyData) {
          await apiRequest("POST", { bootstrap: true, state: legacyState });
          response = await apiRequest("GET");
        }
      }
      installServerState(response.state);
      setServerStatus("Synchronisé avec le serveur");
    } catch (error) {
      setServerStatus("Serveur indisponible · données non partagées", true);
      console.error("Impossible de joindre l’API SUIVI IT.", error);
    } finally { serverInitPromise = null; }
  })();
  return serverInitPromise;
}

async function refreshFromServer() {
  if (serverSyncBusy || serverInitPromise) return;
  if (!serverSnapshot) { await initializeServer(); return; }
  if (serverHasPendingChanges || stateDiff(serverSnapshot, currentState()).length) {
    await saveData();
    return;
  }
  if ([modal, progressModal, $("entityModal")].some((element) => element.classList.contains("show"))) return;
  try {
    const response = await apiRequest("GET");
    if (stateDiff(serverSnapshot, response.state).length) installServerState(response.state);
    setServerStatus("Synchronisé avec le serveur");
  } catch (error) {
    setServerStatus("Serveur indisponible · nouvelle tentative…", true);
  }
}

render();
initializeServer();
window.setInterval(refreshFromServer, API_ENDPOINT === "api.php" ? 5000 : 30000);
