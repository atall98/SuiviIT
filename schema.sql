CREATE DATABASE IF NOT EXISTS suivi_it
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE suivi_it;

CREATE TABLE IF NOT EXISTS records (
  collection VARCHAR(32) NOT NULL,
  record_id VARCHAR(120) NOT NULL,
  data JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (collection, record_id),
  KEY records_updated_at (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
