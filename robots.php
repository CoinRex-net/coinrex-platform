<?php
// One static source of truth; no sessions, database or environment bootstrap.
header('Content-Type: text/plain; charset=UTF-8');
readfile(__DIR__ . '/robots.txt');
