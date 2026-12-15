<?php

define('COINREX_SKIP_REWARD_SCHEMA_INIT', true);
require_once __DIR__ . '/_bootstrap.php';

apiRequireMethod('POST');

try {
    $db = getDBConnection();

    $code = rexSignerNormalizePairCode(rexSignerInput('code', ''));
    if (!preg_match('/^\d{6}$/', $code)) {
        apiErrorResponse(422, 'Enter the 6-digit pairing code from CoinRex.');
    }

    $wallet_address = strtolower(trim((string) rexSignerInput('wallet_address', '')));
    if (!preg_match('/^0x[a-f0-9]{40}$/', $wallet_address)) {
        apiErrorResponse(422, 'A valid RexLink wallet address is required.');
    }

    $stmt = $db->prepare("
        SELECT
            pairing.id AS pairing_id,
            pairing.status AS pairing_status,
            pairing.completed_session_id,
            pairing.expires_at AS pairing_expires_at,
            session_row.*,
            GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), session_row.expires_at)) AS remaining_seconds,
            UNIX_TIMESTAMP(session_row.expires_at) AS expires_at_unix
        FROM rex_signer_pairing_codes pairing
        LEFT JOIN rex_signer_sessions session_row
            ON session_row.id = pairing.completed_session_id
        WHERE pairing.code_hash = ?
          AND pairing.pairing_purpose = 'review_eligibility'
        LIMIT 1
    ");
    $stmt->execute([rexSignerHashSecret($code)]);
    $row = $stmt->fetch();

    if (!$row) {
        apiSuccessResponse([
            'status' => 'none',
            'message' => 'Review pairing code was not found.',
        ]);
    }

    $pairing_status = strtolower((string) ($row['pairing_status'] ?? ''));
    if ($pairing_status !== 'completed' || empty($row['completed_session_id'])) {
        apiSuccessResponse([
            'status' => $pairing_status === 'expired' ? 'expired' : 'pending',
            'pairing_id' => (int) $row['pairing_id'],
            'message' => $pairing_status === 'expired'
                ? 'Review pairing code expired.'
                : 'Review pairing is still waiting for completion.',
        ]);
    }

    $session_wallet = strtolower(trim((string) ($row['wallet_address'] ?? '')));
    if ($session_wallet !== $wallet_address) {
        apiErrorResponse(409, 'Review pairing completed with a different wallet.');
    }

    if (strtolower((string) ($row['status'] ?? '')) !== 'active') {
        apiSuccessResponse([
            'status' => strtolower((string) ($row['status'] ?? 'inactive')),
            'pairing_id' => (int) $row['pairing_id'],
            'session_id' => (int) ($row['completed_session_id'] ?? 0),
            'message' => 'Review pairing session is no longer active.',
        ]);
    }

    apiSuccessResponse([
        'status' => 'connected',
        'pairing_id' => (int) $row['pairing_id'],
        'session_id' => (int) $row['completed_session_id'],
        'wallet_address' => $session_wallet,
        'session' => rexSignerSessionPayload($row),
        'message' => 'Review pairing is connected.',
    ]);
} catch (Throwable $e) {
    apiErrorResponse(422, $e->getMessage());
}
