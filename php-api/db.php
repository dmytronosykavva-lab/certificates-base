<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Уніфікована обгортка над PDO (pdo_mysql) із автоматичним резервним перемиканням на mysqli.
 * Сумісна з PHP 7.4 – 8.4 (без PHP 8.1+ синтаксису).
 */
class DbConnection
{
    /** @var PDO|null */
    private $pdo = null;

    /** @var mysqli|null */
    private $mysqli = null;

    /** @var string */
    private $driverName = '';

    /** @var string */
    private $serverVersion = '';

    /** @var bool */
    private $inTx = false;

    /** @var int */
    private $lastInsertIdVal = 0;

    /**
     * @param array $dbConfig
     * @throws RuntimeException
     */
    public function __construct(array $dbConfig)
    {
        $host = isset($dbConfig['host']) ? (string)$dbConfig['host'] : 'localhost';
        $port = isset($dbConfig['port']) ? (int)$dbConfig['port'] : 3306;
        $database = isset($dbConfig['database']) ? (string)$dbConfig['database'] : '';
        $username = isset($dbConfig['username']) ? (string)$dbConfig['username'] : '';
        $password = isset($dbConfig['password']) ? (string)$dbConfig['password'] : '';
        $charset = isset($dbConfig['charset']) ? (string)$dbConfig['charset'] : 'utf8mb4';
        $collation = isset($dbConfig['collation']) ? (string)$dbConfig['collation'] : 'utf8mb4_unicode_ci';
        $socket = isset($dbConfig['socket']) ? trim((string)$dbConfig['socket']) : '';

        if ($database === '') {
            throw new RuntimeException('У конфігурації api/config.php не вказано назву бази даних.');
        }

        if (extension_loaded('pdo_mysql') && class_exists('PDO')) {
            $dsn = $socket !== ''
                ? sprintf('mysql:unix_socket=%s;dbname=%s;charset=%s', $socket, $database, $charset)
                : sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s', $host, $port, $database, $charset);

            $options = [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::ATTR_STRINGIFY_FETCHES => false,
                PDO::ATTR_TIMEOUT => 5,
            ];

            if (defined('PDO::MYSQL_ATTR_INIT_COMMAND')) {
                $options[PDO::MYSQL_ATTR_INIT_COMMAND] = sprintf(
                    'SET NAMES %s COLLATE %s',
                    preg_replace('/[^a-zA-Z0-9_]/', '', $charset),
                    preg_replace('/[^a-zA-Z0-9_]/', '', $collation)
                );
            }

            try {
                $this->pdo = new PDO($dsn, $username, $password, $options);
                $this->pdo->exec(sprintf(
                    'SET NAMES %s COLLATE %s',
                    preg_replace('/[^a-zA-Z0-9_]/', '', $charset),
                    preg_replace('/[^a-zA-Z0-9_]/', '', $collation)
                ));
                $this->driverName = 'pdo_mysql';
                $ver = $this->pdo->getAttribute(PDO::ATTR_SERVER_VERSION);
                $this->serverVersion = is_string($ver) ? $ver : 'unknown';
                return;
            } catch (PDOException $e) {
                throw new RuntimeException('Помилка підключення PDO (pdo_mysql): ' . $e->getMessage(), 0, $e);
            }
        }

        if (extension_loaded('mysqli') && class_exists('mysqli')) {
            if (function_exists('mysqli_report')) {
                mysqli_report(MYSQLI_REPORT_OFF);
            }

            $mysqli = mysqli_init();
            if ($mysqli === false) {
                throw new RuntimeException('Не вдалося ініціалізувати драйвер mysqli.');
            }
            if (defined('MYSQLI_OPT_CONNECT_TIMEOUT')) {
                $mysqli->options(MYSQLI_OPT_CONNECT_TIMEOUT, 5);
            }

            $connected = $socket !== ''
                ? @$mysqli->real_connect($host, $username, $password, $database, $port, $socket)
                : @$mysqli->real_connect($host, $username, $password, $database, $port);

            if (!$connected || $mysqli->connect_errno) {
                $msg = $mysqli->connect_error ? $mysqli->connect_error : 'Unknown mysqli connection error';
                throw new RuntimeException('Помилка підключення mysqli: ' . $msg);
            }

            if (!$mysqli->set_charset($charset)) {
                throw new RuntimeException('Не вдалося встановити кодування ' . $charset . ': ' . $mysqli->error);
            }

            @$mysqli->query(sprintf(
                'SET NAMES %s COLLATE %s',
                preg_replace('/[^a-zA-Z0-9_]/', '', $charset),
                preg_replace('/[^a-zA-Z0-9_]/', '', $collation)
            ));

            $this->mysqli = $mysqli;
            $this->driverName = 'mysqli';
            $this->serverVersion = $mysqli->server_info ? (string)$mysqli->server_info : 'unknown';
            return;
        }

        throw new RuntimeException(
            'На сервері відсутні обидва PHP-розширення для MySQL/MariaDB: pdo_mysql та mysqli. Увімкніть pdo_mysql або mysqli у панелі керування хостингом.'
        );
    }

    public function getDriverName(): string
    {
        return $this->driverName;
    }

    public function getServerVersion(): string
    {
        return $this->serverVersion;
    }

    public function inTransaction(): bool
    {
        if ($this->pdo !== null) {
            return $this->pdo->inTransaction();
        }
        return $this->inTx;
    }

    public function beginTransaction(): void
    {
        if ($this->pdo !== null) {
            $this->pdo->beginTransaction();
            $this->inTx = true;
            return;
        }
        if ($this->mysqli !== null) {
            if (!$this->mysqli->begin_transaction()) {
                throw new RuntimeException('Не вдалося почати транзакцію: ' . $this->mysqli->error);
            }
            $this->inTx = true;
        }
    }

    public function commit(): void
    {
        if ($this->pdo !== null) {
            $this->pdo->commit();
            $this->inTx = false;
            return;
        }
        if ($this->mysqli !== null) {
            if (!$this->mysqli->commit()) {
                throw new RuntimeException('Не вдалося зафіксувати транзакцію: ' . $this->mysqli->error);
            }
            $this->inTx = false;
        }
    }

    public function rollBack(): void
    {
        if ($this->pdo !== null) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            $this->inTx = false;
            return;
        }
        if ($this->mysqli !== null) {
            if ($this->inTx) {
                @$this->mysqli->rollback();
            }
            $this->inTx = false;
        }
    }

    /**
     * @param string $sql
     * @param array $params
     * @return array
     */
    public function queryAll(string $sql, array $params = []): array
    {
        if ($this->pdo !== null) {
            $stmt = $this->prepareAndExecutePdo($sql, $params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            return is_array($rows) ? $rows : [];
        }

        $stmt = $this->prepareAndExecuteMysqli($sql, $params);
        $rows = $this->fetchAllMysqli($stmt);
        $stmt->close();
        return $rows;
    }

    /**
     * @param string $sql
     * @param array $params
     * @return array|null
     */
    public function queryOne(string $sql, array $params = []): ?array
    {
        $rows = $this->queryAll($sql, $params);
        return isset($rows[0]) ? $rows[0] : null;
    }

    /**
     * @param string $sql
     * @param array $params
     * @return mixed
     */
    public function queryValue(string $sql, array $params = [])
    {
        $row = $this->queryOne($sql, $params);
        if ($row === null) {
            return null;
        }
        $values = array_values($row);
        return isset($values[0]) ? $values[0] : null;
    }

    /**
     * @param string $sql
     * @param array $params
     * @return int affected rows
     */
    public function execute(string $sql, array $params = []): int
    {
        if ($this->pdo !== null) {
            $stmt = $this->prepareAndExecutePdo($sql, $params);
            $id = (int)$this->pdo->lastInsertId();
            if ($id > 0) {
                $this->lastInsertIdVal = $id;
            }
            return $stmt->rowCount();
        }

        $stmt = $this->prepareAndExecuteMysqli($sql, $params);
        $affected = (int)$stmt->affected_rows;
        $id = (int)$this->mysqli->insert_id;
        if ($id > 0) {
            $this->lastInsertIdVal = $id;
        }
        $stmt->close();
        return $affected;
    }

    public function lastInsertId(): int
    {
        if ($this->pdo !== null) {
            $id = (int)$this->pdo->lastInsertId();
            return $id > 0 ? $id : $this->lastInsertIdVal;
        }
        if ($this->mysqli !== null) {
            $id = (int)$this->mysqli->insert_id;
            return $id > 0 ? $id : $this->lastInsertIdVal;
        }
        return $this->lastInsertIdVal;
    }

    /**
     * Безпечне екранування значення для SQL-дампу резервної копії.
     *
     * @param mixed $value
     * @return string
     */
    public function quoteSqlValue($value): string
    {
        if ($value === null) {
            return 'NULL';
        }
        if (is_bool($value)) {
            return $value ? '1' : '0';
        }
        if (is_int($value) || is_float($value)) {
            return is_finite((float)$value) ? (string)$value : 'NULL';
        }
        $str = (string)$value;
        if ($this->pdo !== null) {
            $quoted = $this->pdo->quote($str);
            if ($quoted !== false) {
                return $quoted;
            }
        }
        if ($this->mysqli !== null) {
            return "'" . $this->mysqli->real_escape_string($str) . "'";
        }
        return "'" . str_replace(
            ['\\', "\x00", "\n", "\r", "'", '"', "\x1a"],
            ['\\\\', '\\0', '\\n', '\\r', "\\'", '\\"', '\\Z'],
            $str
        ) . "'";
    }

    /**
     * @param string $sql
     * @param array $params
     * @return PDOStatement
     */
    private function prepareAndExecutePdo(string $sql, array $params): PDOStatement
    {
        $stmt = $this->pdo->prepare($sql);
        $index = 1;
        foreach ($params as $value) {
            if ($value === null) {
                $stmt->bindValue($index, null, PDO::PARAM_NULL);
            } elseif (is_bool($value)) {
                $stmt->bindValue($index, $value ? 1 : 0, PDO::PARAM_INT);
            } elseif (is_int($value)) {
                $stmt->bindValue($index, $value, PDO::PARAM_INT);
            } elseif (is_float($value)) {
                $stmt->bindValue($index, (string)$value, PDO::PARAM_STR);
            } else {
                $stmt->bindValue($index, (string)$value, PDO::PARAM_STR);
            }
            $index++;
        }
        $stmt->execute();
        return $stmt;
    }

    /**
     * @param string $sql
     * @param array $params
     * @return mysqli_stmt
     */
    private function prepareAndExecuteMysqli(string $sql, array $params): mysqli_stmt
    {
        $stmt = $this->mysqli->prepare($sql);
        if ($stmt === false) {
            throw new RuntimeException('Помилка підготовки SQL-запиту (mysqli): ' . $this->mysqli->error);
        }

        if (count($params) > 0) {
            $types = '';
            $values = [];
            foreach ($params as $value) {
                if ($value === null) {
                    $types .= 's';
                    $values[] = null;
                } elseif (is_bool($value)) {
                    $types .= 'i';
                    $values[] = $value ? 1 : 0;
                } elseif (is_int($value)) {
                    $types .= 'i';
                    $values[] = $value;
                } elseif (is_float($value)) {
                    $types .= 'd';
                    $values[] = $value;
                } else {
                    $types .= 's';
                    $values[] = (string)$value;
                }
            }

            $bindArgs = [$types];
            foreach ($values as $k => $v) {
                $bindArgs[] = &$values[$k];
            }
            if (!call_user_func_array([$stmt, 'bind_param'], $bindArgs)) {
                $err = $stmt->error;
                $stmt->close();
                throw new RuntimeException('Помилка прив’язки параметрів (mysqli): ' . $err);
            }
        }

        if (!$stmt->execute()) {
            $err = $stmt->error;
            $stmt->close();
            throw new RuntimeException('Помилка виконання SQL-запиту (mysqli): ' . $err);
        }

        return $stmt;
    }

    /**
     * @param mysqli_stmt $stmt
     * @return array
     */
    private function fetchAllMysqli(mysqli_stmt $stmt): array
    {
        if (method_exists($stmt, 'get_result')) {
            $result = @$stmt->get_result();
            if ($result instanceof mysqli_result) {
                $rows = [];
                while ($row = $result->fetch_assoc()) {
                    $rows[] = $row;
                }
                $result->free();
                return $rows;
            }
        }

        // Резервний шлях для хостингів без mysqlnd
        $meta = $stmt->result_metadata();
        if ($meta === false) {
            return [];
        }

        $fields = [];
        $rowBind = [];
        $bindParams = [];
        while ($field = $meta->fetch_field()) {
            $fields[] = $field->name;
            $rowBind[$field->name] = null;
            $bindParams[] = &$rowBind[$field->name];
        }
        $meta->free();

        $stmt->store_result();
        call_user_func_array([$stmt, 'bind_result'], $bindParams);

        $rows = [];
        while ($stmt->fetch()) {
            $copy = [];
            foreach ($fields as $name) {
                $copy[$name] = $rowBind[$name];
            }
            $rows[] = $copy;
        }
        $stmt->free_result();
        return $rows;
    }
}
