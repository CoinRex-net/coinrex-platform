<?php

namespace CoinRex\Tests\LogoutFixture {
    final class Probe
    {
        public static array $tables = [];
        public static array $queries = [];
        public static array $executions = [];
    }

    function tableExists(string $name): bool
    {
        return Probe::$tables[$name] ?? false;
    }

    function coinrexRealtimePublish(string $event, array $data): void
    {
        // This fixture never publishes events or contacts external services.
    }
}

namespace CoinRex\Tests\Unit {
    use CoinRex\Tests\LogoutFixture\Probe;
    use PDO;
    use PDOStatement;
    use PHPUnit\Framework\TestCase;

    require_once dirname(__DIR__, 2) . '/includes/config.php';

    final class ReleaseCorrectnessTest extends TestCase
    {
        public static function setUpBeforeClass(): void
        {
            $function = new \ReflectionFunction('revokeRexSignerSessionsForLogout');
            $lines = file($function->getFileName());
            $source = implode('', array_slice(
                $lines,
                $function->getStartLine() - 1,
                $function->getEndLine() - $function->getStartLine() + 1
            ));
            // Execute the real function with isolated table and event dependencies.
            eval('namespace CoinRex\\Tests\\LogoutFixture; use PDO; ' . $source);
        }

        protected function setUp(): void
        {
            Probe::$tables = [];
            Probe::$queries = [];
            Probe::$executions = [];
        }

        private function database(): PDO
        {
            $db = $this->createMock(PDO::class);
            $db->method('prepare')->willReturnCallback(function (string $sql): PDOStatement {
                Probe::$queries[] = $sql;
                $statement = $this->createMock(PDOStatement::class);
                $statement->method('fetchAll')->willReturn([['id' => 7]]);
                $statement->method('rowCount')->willReturn(1);
                $statement->method('execute')->willReturnCallback(static function (?array $params = null) use ($sql): bool {
                    Probe::$executions[] = [$sql, $params];
                    return true;
                });
                return $statement;
            });
            return $db;
        }

        public function testInvalidUserCannotRevokeSessions(): void
        {
            Probe::$tables = ['rex_signer_sessions' => true, 'rex_signer_approval_requests' => true];
            \CoinRex\Tests\LogoutFixture\revokeRexSignerSessionsForLogout($this->database(), 0);
            $this->assertSame([], Probe::$queries);
        }

        public function testMissingSessionsTableFailsClosed(): void
        {
            \CoinRex\Tests\LogoutFixture\revokeRexSignerSessionsForLogout($this->database(), 42);
            $this->assertSame([], Probe::$queries);
        }

        public function testMissingApprovalTableStillRevokesOwnedSessions(): void
        {
            Probe::$tables = ['rex_signer_sessions' => true];
            \CoinRex\Tests\LogoutFixture\revokeRexSignerSessionsForLogout($this->database(), 42);
            $this->assertCount(2, Probe::$queries);
            $this->assertStringContainsString("AND status = 'active'", Probe::$queries[1]);
            $this->assertSame([42, 7], Probe::$executions[1][1]);
        }

        public function testCancellationRemainsLimitedToOwnedPendingApprovals(): void
        {
            Probe::$tables = ['rex_signer_sessions' => true, 'rex_signer_approval_requests' => true];
            \CoinRex\Tests\LogoutFixture\revokeRexSignerSessionsForLogout($this->database(), 42);
            $this->assertCount(3, Probe::$queries);
            $this->assertStringContainsString('WHERE user_id = ?', Probe::$queries[2]);
            $this->assertStringContainsString('session_id IN (?)', Probe::$queries[2]);
            $this->assertStringContainsString("AND status = 'pending'", Probe::$queries[2]);
            $this->assertSame([42, 7], Probe::$executions[2][1]);
        }

        public function testMonitoringDurationBoundariesArePreserved(): void
        {
            foreach ([0 => '1 minutes', 60 => '1 hour', 1440 => '24 hours', 2880 => '2 days'] as $minutes => $expected) {
                $this->assertSame($expected, \reviewEligibilityMonitoringFormatDuration($minutes));
            }
        }
    }
}
