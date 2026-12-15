<?php
/**
 * BitcoTasks publisher postback.
 *
 * Configure in BitcoTasks as:
 *   https://coinrex.xyz/api/postbacks/bitcotasks.php
 *
 * BitcoTasks requires a plain-text, lowercase "ok" response after a
 * successfully handled (including duplicate) postback.
 */

define('COINREX_SKIP_REWARD_SCHEMA_INIT', true);
require_once dirname(__DIR__) . '/_bootstrap.php';

function bitcoTasksRespond(int $status, string $body): void {
    http_response_code($status);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    echo $body;
    exit;
}

function bitcoTasksEnsureSchema(PDO $db): void {
    // Restored schemas are managed separately from application requests.
    if (strtolower((string) getenv('COINREX_AUTO_SCHEMA')) === 'false') {
        return;
    }

    ensureRewardClaimSchema($db);
    $db->exec(<<<'SQL'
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
SQL);
}

function bitcoTasksDecimal(?string $value, bool $required = false): ?string {
    $value = trim((string) $value);
    if ($value === '') {
        if ($required) {
            throw new InvalidArgumentException('Missing decimal value.');
        }
        return null;
    }
    if (!preg_match('/^\d+(?:\.\d{1,8})?$/', $value)) {
        throw new InvalidArgumentException('Invalid decimal value.');
    }
    if ($required && (float) $value <= 0) {
        throw new InvalidArgumentException('Reward must be greater than zero.');
    }
    return number_format((float) $value, 8, '.', '');
}

function bitcoTasksShortText($value, int $maxLength): string {
    return substr(trim((string) $value), 0, $maxLength);
}

if (!in_array(strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? '')), ['GET', 'POST'], true)) {
    bitcoTasksRespond(405, 'ERROR: Method not allowed');
}

$secret = defined('BITCOTASKS_SECRET_KEY') ? BITCOTASKS_SECRET_KEY : '';
if ($secret === '') {
    error_log('BitcoTasks postback rejected: COINREX_BITCOTASKS_SECRET_KEY is not configured.');
    bitcoTasksRespond(503, 'ERROR: Postback is not configured');
}

$allowedIpsRaw = defined('BITCOTASKS_ALLOWED_IPS') ? BITCOTASKS_ALLOWED_IPS : '';
$allowedIps = array_values(array_filter(array_map('trim', explode(',', $allowedIpsRaw))));
$sourceIp = trim((string) ($_SERVER['REMOTE_ADDR'] ?? ''));
if ($allowedIps && !in_array($sourceIp, $allowedIps, true)) {
    bitcoTasksRespond(403, 'ERROR: Invalid source');
}

// BitcoTasks currently posts form data. GET support is retained for its
// dashboard test tool and does not weaken authentication because the signed
// payload is still mandatory.
$input = array_merge($_GET, $_POST);
$subId = is_string($input['subId'] ?? null) ? $input['subId'] : '';
$transId = is_string($input['transId'] ?? null) ? $input['transId'] : '';
$rewardRaw = is_string($input['reward'] ?? null) ? $input['reward'] : '';
$signature = strtolower(trim((string) ($input['signature'] ?? '')));
$postbackStatus = is_string($input['status'] ?? null) ? $input['status'] : '';

if ($subId === '' || $transId === '' || $rewardRaw === '' || $signature === '' || $postbackStatus === '') {
    bitcoTasksRespond(400, 'ERROR: Missing required parameters');
}
// CoinRex sends the canonical decimal users.id as BitcoTasks' subId. Compare
// that representation byte-for-byte: no trimming, truncation, padding,
// leading zero removal, or partial matching is allowed.
if (!preg_match('/^[1-9][0-9]{0,9}$/D', $subId)) {
    bitcoTasksRespond(422, 'ERROR: Invalid subId');
}
if (!preg_match('/^[A-Za-z0-9._:-]{1,100}$/', $transId)) {
    bitcoTasksRespond(422, 'ERROR: Invalid transId');
}
if (!in_array($postbackStatus, ['1', '2'], true)) {
    bitcoTasksRespond(422, 'ERROR: Invalid status');
}
if (!preg_match('/^[a-f0-9]{32}$/', $signature)) {
    bitcoTasksRespond(403, 'ERROR: Signature does not match');
}

$expectedSignature = md5($subId . $transId . $rewardRaw . $secret);
if (!hash_equals($expectedSignature, $signature)) {
    bitcoTasksRespond(403, 'ERROR: Signature does not match');
}

try {
    $reward = bitcoTasksDecimal($rewardRaw, true);
    $payout = bitcoTasksDecimal(isset($input['payout']) ? (string) $input['payout'] : null);
    $rewardValue = bitcoTasksDecimal(isset($input['reward_value']) ? (string) $input['reward_value'] : null);
} catch (InvalidArgumentException $e) {
    bitcoTasksRespond(422, 'ERROR: ' . $e->getMessage());
}

$userId = (int) $subId;
if ((string) $userId !== $subId) {
    bitcoTasksRespond(422, 'ERROR: Invalid subId');
}
$user = getUserById($userId);
if (!$user) {
    bitcoTasksRespond(422, 'ERROR: User not found');
}

$offerName = bitcoTasksShortText($input['offer_name'] ?? '', 255);
$offerType = strtolower(bitcoTasksShortText($input['offer_type'] ?? '', 50));
$rewardName = bitcoTasksShortText($input['reward_name'] ?? '', 50);
$userIp = trim((string) ($input['userIp'] ?? ''));
$userIp = filter_var($userIp, FILTER_VALIDATE_IP) ? $userIp : null;
$country = strtoupper(bitcoTasksShortText($input['country'] ?? '', 2));
$country = preg_match('/^[A-Z]{2}$/', $country) ? $country : null;
$isDebug = ((string) ($input['debug'] ?? '0')) === '1';
$safePayload = [
    'subId' => $subId,
    'transId' => $transId,
    'offer_name' => $offerName,
    'offer_type' => $offerType,
    'reward' => $rewardRaw,
    'reward_name' => $rewardName,
    'reward_value' => $rewardValue,
    'payout' => $payout,
    'userIp' => $userIp,
    'country' => $country,
    'status' => $postbackStatus,
    'debug' => $isDebug ? 1 : 0,
];
$rawPayload = json_encode($safePayload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
$referenceId = 'bitcotasks:' . substr($transId, 0, 89);

try {
    $db = getDBConnection();
    bitcoTasksEnsureSchema($db);
    $db->beginTransaction();

    $existingStmt = $db->prepare('SELECT * FROM bitcotasks_postbacks WHERE provider_transaction_id = ? LIMIT 1 FOR UPDATE');
    $existingStmt->execute([$transId]);
    $existing = $existingStmt->fetch();

    if ($existing) {
        if ((int) $existing['user_id'] !== $userId || number_format((float) $existing['reward'], 8, '.', '') !== $reward) {
            throw new RuntimeException('Transaction details do not match the original postback.');
        }

        if ($postbackStatus === '2' && (string) $existing['status'] === 'credited') {
            $reversal = addRewardLedgerEntry(
                $userId,
                -(float) $reward,
                'bonus',
                'bitcotasks_chargeback',
                'available',
                'bitcotasks_cb:' . substr($transId, 0, 86),
                $db
            );
            $update = $db->prepare("UPDATE bitcotasks_postbacks SET status='reversed', reversal_ledger_entry_id=?, reversed_at=NOW(), raw_payload=? WHERE id=?");
            $update->execute([(int) $reversal['id'], $rawPayload, (int) $existing['id']]);
        }

        $db->commit();
        bitcoTasksRespond(200, 'ok');
    }

    $initialStatus = $isDebug ? 'test' : ($postbackStatus === '2' ? 'reversed' : 'processing');
    $insert = $db->prepare(<<<'SQL'
INSERT INTO bitcotasks_postbacks
    (provider_transaction_id, user_id, sub_id, offer_name, offer_type, reward, reward_name,
     reward_value, payout, user_ip, country, is_debug, status, raw_payload, reversed_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
SQL);
    $insert->execute([
        $transId,
        $userId,
        $subId,
        $offerName !== '' ? $offerName : null,
        $offerType !== '' ? $offerType : null,
        $reward,
        $rewardName !== '' ? $rewardName : null,
        $rewardValue,
        $payout,
        $userIp,
        $country,
        $isDebug ? 1 : 0,
        $initialStatus,
        $rawPayload,
        $initialStatus === 'reversed' ? date('Y-m-d H:i:s') : null,
    ]);
    $postbackId = (int) $db->lastInsertId();

    // Debug callbacks and chargebacks received before their original credit are
    // recorded as idempotency tombstones but never change the user's balance.
    if ($initialStatus === 'processing') {
        $ledger = addRewardLedgerEntry(
            $userId,
            (float) $reward,
            'bonus',
            'bitcotasks_reward',
            'available',
            $referenceId,
            $db
        );
        $update = $db->prepare("UPDATE bitcotasks_postbacks SET status='credited', ledger_entry_id=?, credited_at=NOW() WHERE id=?");
        $update->execute([(int) $ledger['id'], $postbackId]);
    }

    $db->commit();
    bitcoTasksRespond(200, 'ok');
} catch (Throwable $e) {
    if (isset($db) && $db instanceof PDO && $db->inTransaction()) {
        $db->rollBack();
    }

    // A concurrent delivery can win the unique transaction insert. It has
    // already processed the reward, so the correct idempotent response is ok.
    if ($e instanceof PDOException && (string) $e->getCode() === '23000' && strpos($e->getMessage(), '1062') !== false) {
        bitcoTasksRespond(200, 'ok');
    }

    error_log('BitcoTasks postback failed for transaction ' . $transId . ': ' . $e->getMessage());
    bitcoTasksRespond(500, 'ERROR: Could not process postback');
}
