CREATE TABLE IF NOT EXISTS bitcotasks_postbacks (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    provider_transaction_id VARCHAR(100) NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    sub_id VARCHAR(100) NOT NULL,
    offer_name VARCHAR(255) NULL,
    offer_type VARCHAR(50) NULL,
    reward DECIMAL(18,8) NOT NULL,
    reward_name VARCHAR(50) NULL,
    reward_value DECIMAL(18,8) NULL,
    payout DECIMAL(18,8) NULL,
    user_ip VARCHAR(45) NULL,
    country CHAR(2) NULL,
    is_debug TINYINT(1) NOT NULL DEFAULT 0,
    status ENUM('processing','credited','reversed','test') NOT NULL DEFAULT 'processing',
    ledger_entry_id INT UNSIGNED NULL,
    reversal_ledger_entry_id INT UNSIGNED NULL,
    raw_payload LONGTEXT NULL,
    credited_at DATETIME NULL,
    reversed_at DATETIME NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_bitcotasks_transaction (provider_transaction_id),
    KEY idx_bitcotasks_user_created (user_id, created_at),
    KEY idx_bitcotasks_status_created (status, created_at),
    CONSTRAINT fk_bitcotasks_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_bitcotasks_ledger FOREIGN KEY (ledger_entry_id)
        REFERENCES reward_ledger(id) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT fk_bitcotasks_reversal_ledger FOREIGN KEY (reversal_ledger_entry_id)
        REFERENCES reward_ledger(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
