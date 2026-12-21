<?php

declare(strict_types=1);

// Reading text values with their continuation lines. Plain PHP, run by `make test`.

require __DIR__ . '/../GedcomText.php';

use Stammbaum\GedcomText;

$failed = 0;
$tests  = 0;
function check(string $name, callable $body): void
{
    global $failed, $tests;
    $tests++;
    try {
        $body();
        echo "✔ $name\n";
    } catch (Throwable $e) {
        $failed++;
        echo "✖ $name\n  " . $e->getMessage() . "\n";
    }
}
function same(string $expected, string $actual): void
{
    if ($expected !== $actual) {
        throw new AssertionError("expected: " . var_export($expected, true) . "\nactual:   " . var_export($actual, true));
    }
}

$task = "1 _TODO Taufe suchen\n2 NOTE Warum: fehlt\n3 CONT An: Archiv\n3 CONC  Musterstadt\n3 CONT\n3 CONT Text: Guten Tag\n2 DATA ok\n2 _FAIL @@nicht da";

check('CONT is a line break, CONC joins, empty CONT is an empty line', function () use ($task): void {
    same("Warum: fehlt\nAn: Archiv Musterstadt\n\nText: Guten Tag", GedcomText::read($task, '2 NOTE'));
});

check('the first line, a value without continuation, a missing tag', function () use ($task): void {
    same('Taufe suchen', GedcomText::read($task, '1 _TODO'));
    same('ok', GedcomText::read($task, '2 DATA'));
    same('', GedcomText::read($task, '2 _COST'));
    same('', GedcomText::read("1 _TODO\n2 DATA", '2 DATA'));
});

check('a doubled @ at the start is one again', function () use ($task): void {
    same('@nicht da', GedcomText::read($task, '2 _FAIL'));
});

check('a tag only matches whole: DATA is not DATE', function (): void {
    same('', GedcomText::read("1 _TODO x\n2 DATE 1 JAN 2027", '2 DATA'));
    same('', GedcomText::read("1 _TODO x\n2 _CDATE 1 JAN 2027", '2 DATE'));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
