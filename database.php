<?php
declare(strict_types=1);

function database(): PDO
{
    static $connection = null;
    if ($connection instanceof PDO) return $connection;

    $config = require __DIR__ . '/config.php';
    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=%s',
        $config['host'],
        $config['port'],
        $config['database'],
        $config['charset']
    );
    $connection = new PDO($dsn, $config['username'], $config['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $connection->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci");
    return $connection;
}

function getCollection(PDO $db, string $collection): array
{
    $query = $db->prepare('SELECT data FROM records WHERE collection = :collection ORDER BY updated_at DESC');
    $query->execute([':collection' => $collection]);
    $records = [];
    foreach ($query->fetchAll() as $row) {
        $record = json_decode($row['data'], true);
        if (is_array($record)) $records[] = $record;
    }
    return $records;
}

function saveRecord(PDO $db, string $collection, array $record): void
{
    $statement = $db->prepare('INSERT INTO records (collection, record_id, data) VALUES (:collection, :record_id, :data) ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = CURRENT_TIMESTAMP');
    $statement->execute([
        ':collection' => $collection,
        ':record_id' => substr((string)$record['id'], 0, 120),
        ':data' => json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
    ]);
}

function deleteRecord(PDO $db, string $collection, string $id): void
{
    $statement = $db->prepare('DELETE FROM records WHERE collection = :collection AND record_id = :record_id');
    $statement->execute([':collection' => $collection, ':record_id' => substr($id, 0, 120)]);
}
