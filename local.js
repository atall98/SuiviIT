"use strict";

const $ = (id) => document.getElementById(id);
const taskModal = $("taskModal");
const progressModal = $("progressModal");
const entityModal = $("entityModal");
const hide = (modal) => { modal.classList.remove("show"); modal.setAttribute("aria-hidden", "true"); };
const show = (modal) => { modal.classList.add("show"); modal.setAttribute("aria-hidden", "false"); };

function switchView(view) {
  const target = view === "dashboard" || view === "tasks" ? "dashboard" : view;
  document.querySelectorAll(".view").forEach((section) => { section.hidden = section.id !== `view-${target}`; });
  document.querySelectorAll("nav [data-view]").forEach((link) => link.classList.toggle("active", link.dataset.view === target));
  if (target === "dashboard") window.scrollTo({ top: 0, behavior: "smooth" });
}

function readRecord(button, attribute) {
  try { return JSON.parse(button.getAttribute(attribute)); } catch { return null; }
}

document.querySelectorAll("nav [data-view]").forEach((link) => link.addEventListener("click", (event) => {
  event.preventDefault();
  const view = link.dataset.view;
  history.replaceState(null, "", `#${view}`);
  switchView(view);
}));
switchView(location.hash.slice(1) || "dashboard");

$("searchTasks")?.addEventListener("input", filterTasks);
$("filterStatus")?.addEventListener("change", filterTasks);
function filterTasks() {
  const query = $("searchTasks").value.trim().toLocaleLowerCase("fr");
  const status = $("filterStatus").value;
  document.querySelectorAll("[data-task-row]").forEach((row) => {
    row.hidden = (query && !row.dataset.search.includes(query)) || (status && row.dataset.status !== status);
  });
}

$("listTaskSearch")?.addEventListener("input", filterSheet);
$("listTaskStatus")?.addEventListener("change", filterSheet);
$("listTaskBranch")?.addEventListener("change", filterSheet);
function filterSheet() {
  const query = $("listTaskSearch").value.trim().toLocaleLowerCase("fr");
  const status = $("listTaskStatus").value;
  const branch = $("listTaskBranch").value;
  document.querySelectorAll("[data-sheet-row]").forEach((row) => {
    const record = JSON.parse(row.dataset.task);
    const text = Object.values(record).join(" ").toLocaleLowerCase("fr");
    row.hidden = (query && !text.includes(query)) || (status && record.status !== status) || (branch && record.branch !== branch);
  });
}

$("openTask")?.addEventListener("click", () => openTask());
document.querySelector("[data-open-task]")?.addEventListener("click", () => openTask());
function openTask(task = null) {
  const form = taskModal.querySelector("form");
  form.reset();
  $("taskId").value = task?.id || "";
  $("taskModalTitle").textContent = task ? "Modifier la tâche" : "Nouvelle tâche";
  for (const key of ["name", "description", "branch", "owner", "start", "due", "priority", "status", "progress"]) {
    const input = $(`task${key[0].toUpperCase()}${key.slice(1)}`);
    if (input && task && task[key] !== undefined) input.value = task[key];
  }
  show(taskModal);
}

document.querySelectorAll("[data-edit-task]").forEach((button) => button.addEventListener("click", () => openTask(readRecord(button, "data-edit-task"))));
document.querySelectorAll("[data-progress-task]").forEach((button) => button.addEventListener("click", () => {
  const task = readRecord(button, "data-progress-task");
  if (!task) return;
  $("progressTaskId").value = task.id;
  $("progressTaskTitle").textContent = task.name;
  $("progressValue").value = task.progress || 0;
  $("progressComment").value = "";
  show(progressModal);
}));

document.querySelectorAll("[data-open-entity]").forEach((button) => button.addEventListener("click", () => openEntity(button.dataset.openEntity)));
document.querySelectorAll("[data-edit-entity]").forEach((button) => button.addEventListener("click", () => openEntity(button.dataset.editEntity, readRecord(button, "data-record"))));
function openEntity(kind, record = null) {
  const schema = window.SUIVI_ENTITY_SCHEMAS[kind];
  if (!schema) return;
  $("entityKind").value = kind;
  $("entityId").value = record?.id || "";
  $("entityReturnView").value = kind;
  $("entityModalTitle").textContent = `${record ? "Modifier" : "Nouvel"} ${schema.title}`;
  const fields = $("entityFields");
  fields.replaceChildren();
  for (const field of schema.fields) {
    const group = document.createElement("div");
    group.className = "form-group";
    const label = document.createElement("label");
    label.textContent = field.label + (field.required ? " *" : "");
    const control = field.options ? document.createElement("select") : field.type === "textarea" ? document.createElement("textarea") : document.createElement("input");
    control.name = field.key;
    control.id = `entity-${field.key}`;
    if (field.options) {
      if (field.required && record?.[field.key] === undefined) {
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Sélectionner";
        control.append(placeholder);
      }
      for (const optionText of field.options) {
        const option = document.createElement("option");
        option.value = optionText; option.textContent = optionText; control.append(option);
      }
    } else if (field.type) control.type = field.type;
    else control.type = "text";
    if (field.required) control.required = true;
    if (field.max) control.maxLength = field.max;
    if (field.min !== undefined) control.min = field.min;
    if (field.max !== undefined && field.type === "number") control.max = field.max;
    if (field.default !== undefined) control.value = field.default;
    if (record?.[field.key] !== undefined) control.value = record[field.key];
    label.htmlFor = control.id;
    group.append(label, control);
    fields.append(group);
  }
  show(entityModal);
}

document.querySelectorAll("[data-close-modal]").forEach((button) => button.addEventListener("click", () => {
  [taskModal, progressModal, entityModal].forEach((modal) => { if (modal.contains(button)) hide(modal); });
}));
document.querySelectorAll(".modal").forEach((modal) => modal.addEventListener("click", (event) => { if (event.target === modal) hide(modal); }));
document.addEventListener("keydown", (event) => { if (event.key === "Escape") [taskModal, progressModal, entityModal].forEach(hide); });

let sortColumn = "due";
let sortAscending = true;
document.querySelectorAll("[data-sort]").forEach((button) => button.addEventListener("click", () => {
  const key = button.dataset.sort;
  if (sortColumn === key) sortAscending = !sortAscending; else { sortColumn = key; sortAscending = true; }
  const body = document.querySelector(".spreadsheet-table tbody");
  const rows = Array.from(body.querySelectorAll("[data-sheet-row]"));
  rows.sort((a, b) => {
    const left = JSON.parse(a.dataset.task)[key] ?? "";
    const right = JSON.parse(b.dataset.task)[key] ?? "";
    const comparison = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right), "fr", { numeric: true, sensitivity: "base" });
    return comparison * (sortAscending ? 1 : -1);
  });
  rows.forEach((row) => body.append(row));
}));
