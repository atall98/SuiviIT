<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

$allowed = ['tasks', 'incidents', 'projects', 'infrastructure', 'history'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$databaseDirectory = __DIR__ . DIRECTORY_SEPARATOR . 'data';
$databaseFile = $databaseDirectory . DIRECTORY_SEPARATOR . 'suivi_it.sqlite';

function respond(int $status, array $payload): never {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

try {
    if (!in_array($method, ['GET', 'POST'], true)) {
        header('Allow: GET, POST');
        respond(405, ['error' => 'Méthode non autorisée.']);
    }
    if (!is_dir($databaseDirectory) && !mkdir($databaseDirectory, 0770, true) && !is_dir($databaseDirectory)) {
        throw new RuntimeException('Impossible de créer le dossier de données.');
    }

    $db = new PDO('sqlite:' . $databaseFile, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $db->exec('PRAGMA journal_mode = WAL');
    $db->exec('CREATE TABLE IF NOT EXISTS records (
        collection TEXT NOT NULL,
        record_id TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (collection, record_id)
    )');

    if ($method === 'GET') {
        $state = array_fill_keys($allowed, []);
        $query = $db->query('SELECT collection, data FROM records ORDER BY updated_at DESC');
        foreach ($query as $row) {
            if (isset($state[$row['collection']])) {
                $record = json_decode($row['data'], true);
                if (is_array($record)) $state[$row['collection']][] = $record;
            }
        }
        $isEmpty = true;
        foreach ($state as $records) if (count($records) > 0) { $isEmpty = false; break; }
        respond(200, ['state' => $state, 'empty' => $isEmpty]);
    }

    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > 5_000_000) respond(413, ['error' => 'Requête trop volumineuse.']);
    $body = json_decode($raw, true);
    if (!is_array($body)) respond(400, ['error' => 'JSON invalide.']);

    $db->beginTransaction();
    if (($body['bootstrap'] ?? false) === true) {
        $hasRecords = (int)$db->query('SELECT COUNT(*) FROM records')->fetchColumn() > 0;
        if (!$hasRecords && isset($body['state']) && is_array($body['state'])) {
            $insert = $db->prepare('INSERT OR IGNORE INTO records(collection, record_id, data, updated_at) VALUES(:collection, :id, :data, :updated)');
            foreach ($allowed as $collection) {
                $records = $body['state'][$collection] ?? [];
                if (!is_array($records)) continue;
                foreach (array_slice($records, 0, 5000) as $record) {
                    if (!is_array($record) || !isset($record['id'])) continue;
                    $insert->execute([
                        ':collection' => $collection,
                        ':id' => substr((string)$record['id'], 0, 120),
                        ':data' => json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
                        ':updated' => gmdate('c'),
                    ]);
                }
            }
        }
        $db->commit();
        respond(200, ['ok' => true]);
    }

    $operations = $body['operations'] ?? null;
    if (!is_array($operations) || count($operations) > 2000) {
        $db->rollBack();
        respond(400, ['error' => 'Liste d’opérations invalide.']);
    }
    $upsert = $db->prepare('INSERT INTO records(collection, record_id, data, updated_at)
        VALUES(:collection, :id, :data, :updated)
        ON CONFLICT(collection, record_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at');
    $delete = $db->prepare('DELETE FROM records WHERE collection = :collection AND record_id = :id');

    foreach ($operations as $operation) {
        if (!is_array($operation)) continue;
        $collection = $operation['collection'] ?? '';
        $id = isset($operation['id']) ? substr((string)$operation['id'], 0, 120) : '';
        if (!in_array($collection, $allowed, true) || $id === '') continue;
        if (($operation['action'] ?? '') === 'delete') {
            $delete->execute([':collection' => $collection, ':id' => $id]);
        } elseif (($operation['action'] ?? '') === 'upsert' && is_array($operation['data'] ?? null)) {
            $data = $operation['data'];
            $data['id'] = $id;
            $upsert->execute([
                ':collection' => $collection,
                ':id' => $id,
                ':data' => json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
                ':updated' => gmdate('c'),
            ]);
        }
    }
    $db->commit();
    respond(200, ['ok' => true]);
} catch (Throwable $error) {
    if (isset($db) && $db instanceof PDO && $db->inTransaction()) $db->rollBack();
    error_log('SUIVI IT API: ' . $error->getMessage());
    respond(500, ['error' => 'Erreur serveur lors de l’accès aux données.']);
}
