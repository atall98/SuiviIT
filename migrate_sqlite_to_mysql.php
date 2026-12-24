<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/database.php';

$sqliteFile = __DIR__ . '/data/suivi_it.sqlite';
if (!is_file($sqliteFile)) {
    fwrite(STDERR, "Base SQLite introuvable : {$sqliteFile}\n");
    exit(1);
}

try {
    $source = new PDO('sqlite:' . $sqliteFile, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $mysql = database();
    $rows = $source->query('SELECT collection, record_id, data FROM records')->fetchAll(PDO::FETCH_ASSOC);
    $insert = $mysql->prepare('INSERT INTO records (collection, record_id, data) VALUES (:collection, :record_id, :data) ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = CURRENT_TIMESTAMP');
    $mysql->beginTransaction();
    foreach ($rows as $row) {
        $insert->execute([':collection' => $row['collection'], ':record_id' => $row['record_id'], ':data' => $row['data']]);
    }
    $mysql->commit();
    fwrite(STDOUT, count($rows) . " enregistrement(s) transféré(s) de SQLite vers MySQL.\n");
} catch (Throwable $error) {
    if (isset($mysql) && $mysql instanceof PDO && $mysql->inTransaction()) $mysql->rollBack();
    fwrite(STDERR, 'Migration interrompue : ' . $error->getMessage() . "\n");
    exit(1);
}
