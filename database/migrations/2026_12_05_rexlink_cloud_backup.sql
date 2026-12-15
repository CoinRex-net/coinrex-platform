-- RexLink v1.0.1. Apply explicitly before enabling Cloud Storage; no runtime DDL.
CREATE TABLE IF NOT EXISTS rexlink_wallet_backups (
    user_id INT NOT NULL,
    wallet_address VARCHAR(42) NOT NULL,
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    payload_json MEDIUMTEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
