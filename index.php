<?php
declare(strict_types=1);

session_start();
require __DIR__ . '/database.php';

$collections = ['tasks', 'incidents', 'projects', 'infrastructure', 'history'];
$entitySchemas = [
    'incidents' => ['title' => 'incident', 'fields' => [
        ['key' => 'title', 'label' => 'Intitulé de l’incident', 'required' => true, 'max' => 120],
        ['key' => 'description', 'label' => 'Description', 'type' => 'textarea'],
        ['key' => 'branch', 'label' => 'Filiale', 'required' => true, 'options' => ['ICF', 'IAM', 'KFT', 'MMA', 'DFA']],
        ['key' => 'owner', 'label' => 'Responsable', 'required' => true, 'max' => 100],
        ['key' => 'priority', 'label' => 'Priorité', 'options' => ['Faible', 'Intermédiaire', 'Élevée']],
        ['key' => 'status', 'label' => 'Statut', 'options' => ['Ouvert', 'En cours', 'Résolu', 'Fermé']],
    ]],
    'projects' => ['title' => 'projet', 'fields' => [
        ['key' => 'title', 'label' => 'Nom du projet', 'required' => true, 'max' => 120],
        ['key' => 'description', 'label' => 'Description', 'type' => 'textarea'],
        ['key' => 'owner', 'label' => 'Responsable', 'required' => true, 'max' => 100],
        ['key' => 'branch', 'label' => 'Filiale', 'options' => ['ICF', 'IAM', 'KFT', 'MMA', 'DFA']],
        ['key' => 'due', 'label' => 'Échéance', 'type' => 'date'],
        ['key' => 'status', 'label' => 'Statut', 'options' => ['Planifié', 'En cours', 'En pause', 'Terminé']],
        ['key' => 'progress', 'label' => 'Avancement (%)', 'type' => 'number', 'required' => true, 'min' => 0, 'max' => 100, 'default' => 0],
    ]],
    'infrastructure' => ['title' => 'infrastructure', 'fields' => [
        ['key' => 'asset', 'label' => 'Nom de l’équipement ou service', 'required' => true, 'max' => 120],
        ['key' => 'type', 'label' => 'Type', 'required' => true, 'max' => 80],
        ['key' => 'branch', 'label' => 'Filiale', 'options' => ['ICF', 'IAM', 'KFT', 'MMA', 'DFA']],
        ['key' => 'owner', 'label' => 'Responsable', 'max' => 100],
        ['key' => 'status', 'label' => 'État', 'options' => ['Opérationnel', 'En maintenance', 'Indisponible']],
        ['key' => 'notes', 'label' => 'Notes', 'type' => 'textarea'],
    ]],
];

if (!isset($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
$csrf = $_SESSION['csrf'];
function e(mixed $value): string { return htmlspecialchars((string)($value ?? ''), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function textLength(string $value): int { return preg_match_all('/./us', $value, $matches) ?: 0; }
function recordId(): string { return bin2hex(random_bytes(8)); }
function taskStatusForStart(array $task, string $today): string
{
    if (($task['status'] ?? '') === 'Terminée' || (int)($task['progress'] ?? 0) >= 100) return 'Terminée';
    return !empty($task['start']) && $task['start'] <= $today ? 'En cours' : 'En attente';
}
function redirectView(string $view = 'dashboard'): never { header('Location: index.php#' . rawurlencode($view)); exit; }
function addHistory(PDO $db, string $type, string $module, array $record, string $detail = ''): void
{
    $history = getCollection($db, 'history');
    array_unshift($history, [
        'id' => (string)round(microtime(true) * 1000) . '-' . bin2hex(random_bytes(4)),
        'type' => $type, 'module' => $module,
        'taskId' => (string)($record['id'] ?? ''),
        'taskName' => (string)($record['name'] ?? $record['title'] ?? $record['asset'] ?? 'Élément'),
        'detail' => $detail, 'date' => gmdate('c'),
    ]);
    foreach (array_slice($history, 1000) as $old) deleteRecord($db, 'history', (string)$old['id']);
    saveRecord($db, 'history', $history[0]);
}

try {
    $db = database();
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        if (!hash_equals($csrf, (string)($_POST['csrf'] ?? ''))) throw new RuntimeException('La session du formulaire a expiré. Actualise la page puis réessaie.');
        $action = (string)($_POST['action'] ?? '');
        $db->beginTransaction();
        try {
            if ($action === 'task_save') {
                $id = trim((string)($_POST['id'] ?? ''));
                $existing = null;
                if ($id !== '') foreach (getCollection($db, 'tasks') as $item) if ((string)$item['id'] === $id) { $existing = $item; break; }
                $task = [
                    'id' => $id !== '' ? $id : 'T-' . strtoupper(substr(bin2hex(random_bytes(6)), 0, 8)),
                    'name' => trim((string)($_POST['name'] ?? '')),
                    'description' => trim((string)($_POST['description'] ?? '')),
                    'branch' => trim((string)($_POST['branch'] ?? '')),
                    'owner' => trim((string)($_POST['owner'] ?? '')),
                    'start' => trim((string)($_POST['start'] ?? '')),
                    'due' => trim((string)($_POST['due'] ?? '')),
                    'priority' => trim((string)($_POST['priority'] ?? 'Intermédiaire')),
                    'status' => ($existing['status'] ?? '') === 'Terminée' ? 'Terminée' : 'En attente',
                    'progress' => max(0, min(100, (int)($_POST['progress'] ?? 0))),
                    'createdAt' => $existing['createdAt'] ?? gmdate('c'),
                    'updatedAt' => gmdate('c'),
                    'updates' => $existing['updates'] ?? [],
                ];
                if ($task['name'] === '' || $task['branch'] === '' || $task['owner'] === '') throw new RuntimeException('Intitulé, filiale et responsable sont obligatoires.');
                $task['status'] = taskStatusForStart($task, date('Y-m-d'));
                if ($task['status'] === 'Terminée') $task['progress'] = 100;
                saveRecord($db, 'tasks', $task);
                addHistory($db, $existing ? 'edit' : 'create', 'tasks', $task);
            } elseif ($action === 'task_progress') {
                $id = (string)($_POST['id'] ?? '');
                $task = null;
                foreach (getCollection($db, 'tasks') as $item) if ((string)$item['id'] === $id) { $task = $item; break; }
                if (!$task) throw new RuntimeException('Tâche introuvable.');
                $old = (int)($task['progress'] ?? 0);
                $task['progress'] = max(0, min(100, (int)($_POST['progress'] ?? 0)));
                $task['updatedAt'] = gmdate('c');
                $task['status'] = taskStatusForStart($task, date('Y-m-d'));
                $comment = trim((string)($_POST['comment'] ?? ''));
                $task['updates'] = $task['updates'] ?? [];
                array_unshift($task['updates'], ['progress' => $task['progress'], 'comment' => $comment, 'date' => $task['updatedAt']]);
                saveRecord($db, 'tasks', $task);
                addHistory($db, 'progress', 'tasks', $task, $old . '% → ' . $task['progress'] . '%' . ($comment ? ' — ' . $comment : ''));
            } elseif ($action === 'task_delete') {
                $id = (string)($_POST['id'] ?? '');
                foreach (getCollection($db, 'tasks') as $item) if ((string)$item['id'] === $id) { addHistory($db, 'delete', 'tasks', $item); break; }
                deleteRecord($db, 'tasks', $id);
            } elseif ($action === 'entity_save') {
                $kind = (string)($_POST['kind'] ?? '');
                if (!isset($entitySchemas[$kind])) throw new RuntimeException('Module inconnu.');
                $id = trim((string)($_POST['id'] ?? ''));
                $existing = null;
                if ($id !== '') foreach (getCollection($db, $kind) as $item) if ((string)$item['id'] === $id) { $existing = $item; break; }
                $entity = $existing ?? ['id' => recordId(), 'createdAt' => gmdate('c')];
                foreach ($entitySchemas[$kind]['fields'] as $field) {
                    $value = trim((string)($_POST[$field['key']] ?? ''));
                    if (!empty($field['required']) && $value === '') throw new RuntimeException($field['label'] . ' est obligatoire.');
                    if (isset($field['max']) && textLength($value) > $field['max']) throw new RuntimeException($field['label'] . ' ne peut pas dépasser ' . $field['max'] . ' caractères.');
                    if (!empty($field['options']) && $value !== '' && !in_array($value, $field['options'], true)) throw new RuntimeException('Valeur invalide pour ' . $field['label'] . '.');
                    if (($field['type'] ?? '') === 'date' && $value !== '') {
                        $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
                        if (!$date || $date->format('Y-m-d') !== $value) throw new RuntimeException('La date de ' . $field['label'] . ' est invalide.');
                    }
                    if (($field['type'] ?? '') === 'number') {
                        if ($value === '' && isset($field['default'])) $value = (string)$field['default'];
                        if ($value === '' || !is_numeric($value)) throw new RuntimeException($field['label'] . ' doit être un nombre.');
                        $value = max((int)($field['min'] ?? PHP_INT_MIN), min((int)($field['max'] ?? PHP_INT_MAX), (int)$value));
                    }
                    $entity[$field['key']] = $value;
                }
                $entity['updatedAt'] = gmdate('c');
                saveRecord($db, $kind, $entity);
                addHistory($db, $existing ? 'edit' : 'create', $kind, $entity);
            } elseif ($action === 'entity_delete') {
                $kind = (string)($_POST['kind'] ?? '');
                $id = (string)($_POST['id'] ?? '');
                if (!isset($entitySchemas[$kind])) throw new RuntimeException('Module inconnu.');
                foreach (getCollection($db, $kind) as $item) if ((string)$item['id'] === $id) { addHistory($db, 'delete', $kind, $item); break; }
                deleteRecord($db, $kind, $id);
            } else throw new RuntimeException('Action inconnue.');
            $db->commit();
            $_SESSION['flash'] = 'Modifications enregistrées dans MySQL.';
            redirectView((string)($_POST['return_view'] ?? 'dashboard'));
        } catch (Throwable $error) {
            if ($db->inTransaction()) $db->rollBack();
            if ($error instanceof RuntimeException && !($error instanceof PDOException)) {
                $_SESSION['flash_error'] = $error->getMessage();
                redirectView((string)($_POST['return_view'] ?? 'dashboard'));
            }
            throw $error;
        }
    }

    $tasks = getCollection($db, 'tasks');
    $today = date('Y-m-d');
    foreach ($tasks as &$task) {
        $status = taskStatusForStart($task, $today);
        if (($task['status'] ?? '') !== $status) {
            $task['status'] = $status;
            $task['updatedAt'] = gmdate('c');
            saveRecord($db, 'tasks', $task);
        }
    }
    unset($task);
    $incidents = getCollection($db, 'incidents');
    $projects = getCollection($db, 'projects');
    $infrastructure = getCollection($db, 'infrastructure');
    $history = getCollection($db, 'history');
    $statusCount = static fn(string $status): int => count(array_filter($tasks, static fn(array $t): bool => ($t['status'] ?? '') === $status));
    $overdue = static fn(array $t): bool => !empty($t['due']) && $t['due'] < $today && ($t['status'] ?? '') !== 'Terminée';
    if (isset($_GET['export']) && $_GET['export'] === 'csv') {
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="suivi-it-taches.csv"');
        $out = fopen('php://output', 'wb'); fwrite($out, "\xEF\xBB\xBF");
        fputcsv($out, ['Identifiant', 'Intitulé', 'Description', 'Filiale', 'Responsable', 'Date de début', 'Échéance', 'Priorité', 'Statut', 'Avancement'], ';');
        foreach ($tasks as $t) fputcsv($out, [$t['id'] ?? '', $t['name'] ?? '', $t['description'] ?? '', $t['branch'] ?? '', $t['owner'] ?? '', $t['start'] ?? '', $t['due'] ?? '', $t['priority'] ?? '', $t['status'] ?? '', ($t['progress'] ?? 0) . '%'], ';');
        fclose($out); exit;
    }
} catch (Throwable $error) {
    http_response_code(500);
    $dbError = $error->getMessage();
}

$flash = $_SESSION['flash'] ?? '';
unset($_SESSION['flash']);
$flashError = $_SESSION['flash_error'] ?? '';
unset($_SESSION['flash_error']);
$average = count($tasks ?? []) ? (int)round(array_sum(array_map(static fn(array $t): int => (int)($t['progress'] ?? 0), $tasks)) / count($tasks)) : 0;
$entityJson = json_encode($entitySchemas, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT);
?><!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#17191d"><title>SUIVI IT | Gestion des tâches</title><link rel="stylesheet" href="style.css"></head><body>
<?php if (isset($dbError)): ?>
  <main class="content"><section class="report-card"><h1>Connexion MySQL impossible</h1><p><?= e($dbError) ?></p><p>Crée la base avec <code>schema.sql</code>, puis configure MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER et MYSQL_PASSWORD dans l’environnement PHP.</p></section></main>
<?php else: ?>
<aside class="sidebar"><div class="logo"><span>IT</span><div><h2>SUIVI IT</h2><small>IT MANAGEMENT</small></div></div><p class="menu-title">MENU PRINCIPAL</p><nav aria-label="Navigation principale">
  <a href="#dashboard" data-view="dashboard">▦ Tableau de bord</a><a href="#tasks" data-view="dashboard">☷ Gestion des tâches</a><a href="#list-tasks" data-view="list-tasks">▤ Liste des tâches</a><a href="#incidents" data-view="incidents">◉ Incidents IT</a><a href="#projects" data-view="projects">◇ Projets IT</a><a href="#infrastructure" data-view="infrastructure">▤ Infrastructures</a><a href="#history" data-view="history">◷ Historique</a><a href="#reports" data-view="reports">▥ Rapports</a>
</nav><div class="sidebar-footer"><span class="online"></span>MySQL · sauvegarde serveur</div></aside>
<main class="main"><header class="topbar"><div><span>Direction des Systèmes d’Information</span><h3>Gestion des activités IT</h3></div><div class="topbar-right"><span class="connection-status"><?= e($flash ?: ($flashError ?: 'Données enregistrées dans MySQL')) ?></span><div class="user">IT</div></div></header><section class="content">
<?php if ($flash): ?><p class="flash-message"><?= e($flash) ?></p><?php endif; ?>
<?php if ($flashError): ?><p class="flash-message error-message"><?= e($flashError) ?></p><?php endif; ?>
<section class="view" id="view-dashboard"><div class="page-title"><div><p class="eyebrow">ESPACE DE PILOTAGE</p><h1>Tableau de bord</h1><p>Vue générale du suivi des activités informatiques.</p></div><button class="btn-primary" type="button" data-open-task>＋ Nouvelle tâche</button></div>
  <div class="stats"><article class="stat-card"><p>Total des tâches</p><h2><?= count($tasks) ?></h2></article><article class="stat-card"><p>En attente</p><h2><?= $statusCount('En attente') ?></h2></article><article class="stat-card"><p>En cours</p><h2><?= $statusCount('En cours') ?></h2></article><article class="stat-card"><p>Terminées</p><h2><?= $statusCount('Terminée') ?></h2></article><article class="stat-card"><p>En retard</p><h2><?= count(array_filter($tasks, $overdue)) ?></h2></article><article class="stat-card average-card"><p>Avancement moyen</p><h2><?= $average ?>%</h2></article></div>
  <section class="task-section" id="tasks"><div class="section-header"><div><h2>Suivi des tâches</h2><p>Ajoutez, attribuez et suivez les activités informatiques.</p></div><div class="filters"><input id="searchTasks" type="search" placeholder="Rechercher une tâche…" aria-label="Rechercher une tâche"><select id="filterStatus"><option value="">Tous les statuts</option><option>En attente</option><option>En cours</option><option>Terminée</option></select></div></div>
  <div class="table-container"><table><thead><tr><th>TÂCHE</th><th>FILIALE</th><th>RESPONSABLE</th><th>ÉCHÉANCE</th><th>STATUT</th><th>AVANCEMENT</th><th>ACTIONS</th></tr></thead><tbody><?php foreach ($tasks as $t): ?><tr data-task-row data-search="<?= e(strtolower(($t['name'] ?? '') . ' ' . ($t['description'] ?? '') . ' ' . ($t['branch'] ?? '') . ' ' . ($t['owner'] ?? ''))) ?>" data-status="<?= e($t['status'] ?? '') ?>"><td><strong><?= e($t['name'] ?? '') ?></strong><small><?= e($t['id']) ?></small></td><td><?= e($t['branch'] ?? '') ?></td><td><?= e($t['owner'] ?? '') ?></td><td><?= e($t['due'] ?? '—') ?></td><td><?= e($t['status'] ?? '') ?></td><td><?= (int)($t['progress'] ?? 0) ?>%</td><td class="action-group"><button type="button" data-edit-task="<?= e(json_encode($t, JSON_UNESCAPED_UNICODE | JSON_HEX_APOS | JSON_HEX_QUOT)) ?>">Modifier</button><button type="button" data-progress-task="<?= e(json_encode($t, JSON_UNESCAPED_UNICODE | JSON_HEX_APOS | JSON_HEX_QUOT)) ?>">Avancement</button><form method="post" class="inline-form"><input type="hidden" name="csrf" value="<?= e($csrf) ?>"><input type="hidden" name="action" value="task_delete"><input type="hidden" name="id" value="<?= e($t['id']) ?>"><button class="delete" type="submit" onclick="return confirm('Supprimer cette tâche ?')">Supprimer</button></form></td></tr><?php endforeach; ?><?php if (!$tasks): ?><tr><td colspan="7" class="empty-state">Aucune tâche enregistrée.</td></tr><?php endif; ?></tbody></table></div></section>
</section>
<section class="module-view view" id="view-list-tasks" hidden><div class="page-title"><div><p class="eyebrow">VUE TABLEUR</p><h1>Liste des tâches</h1><p>Consultez, filtrez et triez les tâches enregistrées dans MySQL.</p></div><a class="btn-secondary" href="?export=csv">Exporter CSV</a></div><div class="module-toolbar"><input id="listTaskSearch" type="search" placeholder="Rechercher dans toutes les colonnes…"><select id="listTaskStatus"><option value="">Tous les statuts</option><option>En attente</option><option>En cours</option><option>Terminée</option></select><select id="listTaskBranch"><option value="">Toutes les filiales</option><?php foreach (['ICF','IAM','KFT','MMA','DFA'] as $branch): ?><option><?= e($branch) ?></option><?php endforeach; ?></select></div><div class="table-container spreadsheet-container"><table class="spreadsheet-table"><thead><tr><?php foreach (['id'=>'Identifiant','name'=>'Intitulé','description'=>'Description','branch'=>'Filiale','owner'=>'Responsable','start'=>'Début','due'=>'Échéance','priority'=>'Priorité','status'=>'Statut','progress'=>'Avancement'] as $k=>$v): ?><th><button type="button" data-sort="<?= e($k) ?>"><?= e($v) ?></button></th><?php endforeach; ?></tr></thead><tbody><?php foreach ($tasks as $t): ?><tr data-sheet-row data-task="<?= e(json_encode($t, JSON_UNESCAPED_UNICODE | JSON_HEX_APOS | JSON_HEX_QUOT)) ?>"><?php foreach (['id','name','description','branch','owner','start','due','priority','status','progress'] as $k): ?><td><?= e($k === 'progress' ? ((int)($t[$k] ?? 0) . '%') : ($t[$k] ?? '')) ?></td><?php endforeach; ?></tr><?php endforeach; ?></tbody></table></div></section>
<?php foreach (['incidents','projects','infrastructure'] as $kind): $schema=$entitySchemas[$kind]; $records=($$kind); $moduleTitle = $kind === 'incidents' ? 'Incidents IT' : ($kind === 'projects' ? 'Projets IT' : 'Infrastructures'); $moduleDescription = $kind === 'incidents' ? 'Déclarez et suivez les incidents par filiale, priorité et responsable.' : ($kind === 'projects' ? 'Créez et suivez les projets, leurs échéances et leur avancement.' : 'Consultez les équipements et services informatiques.'); $addLabel = $kind === 'incidents' ? 'Ajouter un incident' : ($kind === 'projects' ? 'Ajouter un projet' : 'Ajouter une infrastructure'); ?><section class="module-view view" id="view-<?= e($kind) ?>" hidden><div class="page-title"><div><p class="eyebrow">GESTION IT · <?= count($records) ?> ÉLÉMENT<?= count($records) === 1 ? '' : 'S' ?></p><h1><?= e($moduleTitle) ?></h1><p><?= e($moduleDescription) ?></p></div><button type="button" class="btn-primary" data-open-entity="<?= e($kind) ?>">＋ <?= e($addLabel) ?></button></div><div class="table-container module-table"><table><thead><tr><?php foreach ($schema['fields'] as $field): ?><th><?= e(strtoupper($field['label'])) ?></th><?php endforeach; ?><th>ACTIONS</th></tr></thead><tbody><?php foreach ($records as $r): ?><tr><?php foreach ($schema['fields'] as $field): ?><td><?= e($r[$field['key']] ?? '') ?></td><?php endforeach; ?><td class="action-group"><button type="button" data-edit-entity="<?= e($kind) ?>" data-record="<?= e(json_encode($r, JSON_UNESCAPED_UNICODE | JSON_HEX_APOS | JSON_HEX_QUOT)) ?>">Modifier</button><form method="post" class="inline-form"><input type="hidden" name="csrf" value="<?= e($csrf) ?>"><input type="hidden" name="action" value="entity_delete"><input type="hidden" name="kind" value="<?= e($kind) ?>"><input type="hidden" name="return_view" value="<?= e($kind) ?>"><input type="hidden" name="id" value="<?= e($r['id']) ?>"><button class="delete" type="submit" onclick="return confirm('Supprimer cet élément ?')">Supprimer</button></form></td></tr><?php endforeach; ?><?php if (!$records): ?><tr><td colspan="<?= count($schema['fields'])+1 ?>" class="empty-state">Aucun élément enregistré. Utilisez « <?= e($addLabel) ?> » pour commencer.</td></tr><?php endif; ?></tbody></table></div></section><?php endforeach; ?>
<section class="module-view view" id="view-history" hidden><div class="page-title"><div><p class="eyebrow">JOURNAL D’ACTIVITÉ</p><h1>Historique complet</h1></div></div><div class="full-history"><?php foreach ($history as $h): ?><div class="full-history-row"><div><strong><?= e($h['taskName'] ?? '') ?></strong><p><?= e(($h['type'] ?? '') . ' · ' . ($h['detail'] ?? '')) ?></p></div><time><?= e($h['date'] ?? '') ?></time></div><?php endforeach; ?><?php if (!$history): ?><p class="empty-state">Aucune activité enregistrée.</p><?php endif; ?></div></section>
<section class="module-view view" id="view-reports" hidden><div class="page-title"><div><p class="eyebrow">ANALYSE</p><h1>Rapports</h1></div><a class="btn-primary" href="?export=csv">Exporter les tâches CSV</a></div><div class="report-grid"><article class="report-card"><h2>Statistiques</h2><p>Total : <?= count($tasks) ?></p><p>Terminées : <?= $statusCount('Terminée') ?></p><p>En retard : <?= count(array_filter($tasks, $overdue)) ?></p><p>Avancement moyen : <?= $average ?>%</p></article></div><div class="report-card report-table-card"><h2>Tâches en retard</h2><div class="table-container"><table><thead><tr><th>Tâche</th><th>Responsable</th><th>Échéance</th><th>Avancement</th></tr></thead><tbody><?php foreach (array_filter($tasks, $overdue) as $t): ?><tr><td><?= e($t['name']) ?></td><td><?= e($t['owner']) ?></td><td><?= e($t['due']) ?></td><td><?= (int)$t['progress'] ?>%</td></tr><?php endforeach; ?></tbody></table></div></div></section>
</section></main>

<div class="modal" id="taskModal" aria-hidden="true"><div class="modal-content" role="dialog" aria-modal="true"><div class="modal-header"><div><p class="eyebrow">GESTION DES ACTIVITÉS</p><h2 id="taskModalTitle">Nouvelle tâche</h2></div><button type="button" class="close-btn" data-close-modal>×</button></div><form method="post"><input type="hidden" name="csrf" value="<?= e($csrf) ?>"><input type="hidden" name="action" value="task_save"><input type="hidden" name="return_view" value="dashboard"><input type="hidden" name="id" id="taskId"><div class="form-group full"><label for="taskName">Intitulé *</label><input name="name" id="taskName" required maxlength="120"></div><div class="form-group full"><label for="taskDescription">Description</label><textarea name="description" id="taskDescription" maxlength="1000"></textarea></div><div class="form-group"><label for="taskBranch">Filiale *</label><select name="branch" id="taskBranch" required><option value="">Sélectionner</option><?php foreach (['ICF','IAM','KFT','MMA','DFA'] as $b): ?><option><?= e($b) ?></option><?php endforeach; ?></select></div><div class="form-group"><label for="taskOwner">Responsable *</label><input name="owner" id="taskOwner" required maxlength="100"></div><div class="form-group"><label for="taskStart">Début</label><input type="date" name="start" id="taskStart"></div><div class="form-group"><label for="taskDue">Échéance</label><input type="date" name="due" id="taskDue"></div><div class="form-group"><label for="taskPriority">Priorité</label><select name="priority" id="taskPriority"><option>Faible</option><option selected>Intermédiaire</option><option>Élevée</option></select></div><div class="form-group"><label for="taskStatus">Statut</label><select name="status" id="taskStatus"><option>En attente</option><option>En cours</option><option>Terminée</option></select></div><div class="form-group"><label for="taskProgress">Avancement (%)</label><input type="number" name="progress" id="taskProgress" min="0" max="100" value="0"></div><div class="form-actions"><button type="button" class="btn-cancel" data-close-modal>Annuler</button><button class="btn-primary">Enregistrer la tâche</button></div></form></div></div>
<div class="modal" id="progressModal" aria-hidden="true"><div class="modal-content" role="dialog" aria-modal="true"><div class="modal-header"><div><p class="eyebrow">SUIVI MANUEL</p><h2>Mettre à jour l’avancement</h2><p id="progressTaskTitle"></p></div><button type="button" class="close-btn" data-close-modal>×</button></div><form method="post"><input type="hidden" name="csrf" value="<?= e($csrf) ?>"><input type="hidden" name="action" value="task_progress"><input type="hidden" name="id" id="progressTaskId"><input type="hidden" name="return_view" value="dashboard"><div class="form-group"><label for="progressValue">Avancement (%)</label><input type="number" name="progress" id="progressValue" min="0" max="100" required></div><div class="form-group"><label for="progressComment">Commentaire</label><textarea name="comment" id="progressComment" maxlength="500"></textarea></div><div class="form-actions"><button type="button" class="btn-cancel" data-close-modal>Annuler</button><button class="btn-primary">Enregistrer la mise à jour</button></div></form></div></div>
<div class="modal" id="entityModal" aria-hidden="true"><div class="modal-content" role="dialog" aria-modal="true"><div class="modal-header"><div><p class="eyebrow">GESTION IT</p><h2 id="entityModalTitle">Nouvel élément</h2></div><button type="button" class="close-btn" data-close-modal>×</button></div><form method="post"><input type="hidden" name="csrf" value="<?= e($csrf) ?>"><input type="hidden" name="action" value="entity_save"><input type="hidden" name="kind" id="entityKind"><input type="hidden" name="id" id="entityId"><input type="hidden" name="return_view" id="entityReturnView"><div id="entityFields" class="entity-fields"></div><div class="form-actions"><button type="button" class="btn-cancel" data-close-modal>Annuler</button><button class="btn-primary">Enregistrer</button></div></form></div></div>
<script>window.SUIVI_ENTITY_SCHEMAS=<?= $entityJson ?>;</script><script src="local.js"></script>
<?php endif; ?></body></html>
