<?php

declare(strict_types=1);

// The GEDCOM each task action writes. Plain PHP with assert, run by `make test`
// in the webtrees image (no extra dependencies). Made-up data only.

require __DIR__ . '/../TaskChanges.php';

use Aufgaben\TaskChanges as C;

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
        throw new AssertionError("expected:\n$expected\nactual:\n$actual");
    }
}

$task = "1 _TODO Taufe von Anna Beispiel suchen\n2 _CAT archive\n2 _PRTY 1\n2 DATE 31 JAN 2027\n2 NOTE Warum: fehlt\n3 CONT An: Archiv Musterstadt";

// Every action notes the day it happened (_UPDT): the first time at the task's end, later where it stands.
check('take: the user, STAT open and the day; the rest kept in its order', function () use ($task): void {
    same($task . "\n2 _WT_USER erika\n2 STAT open\n2 _UPDT 19 DEC 2026", C::take($task, 'erika', '19 DEC 2026'));
    // someone else takes it over: one user, not two, and the day of that
    same($task . "\n2 _WT_USER hans\n2 STAT open\n2 _UPDT 20 DEC 2026", C::take(C::take($task, 'erika', '19 DEC 2026'), 'hans', '20 DEC 2026'));
});

check('release: no user, not sent, open again', function () use ($task): void {
    same($task . "\n2 STAT open\n2 _UPDT 22 DEC 2026", C::release(C::sent(C::take($task, 'erika', '19 DEC 2026'), 'erika', '20 DEC 2026'), '22 DEC 2026'));
});

check('sent: the date; whoever acts has the task now', function () use ($task): void {
    same($task . "\n2 _WT_USER erika\n2 STAT open\n2 _SENT 20 DEC 2026\n2 _UPDT 20 DEC 2026", C::sent($task, 'erika', '20 DEC 2026'));
    same($task . "\n2 _WT_USER erika\n2 STAT open\n2 _UPDT 20 DEC 2026\n2 _SENT 20 DEC 2026", C::sent(C::take($task, 'hans', '19 DEC 2026'), 'erika', '20 DEC 2026'));
});

check('done: completed, date, the result over several lines, the way and the answer', function () use ($task): void {
    $out = C::done(C::sent(C::take($task, 'erika', '30 NOV 2026'), 'erika', '1 DEC 2026'), 'erika', "Gefunden.\nTaufe am 3. Mai 1890.", 2, '21 DEC 2026', ['M7']);
    same($task . "\n2 _WT_USER erika\n2 STAT completed\n2 _UPDT 21 DEC 2026\n2 _SENT 1 DEC 2026\n2 _CDATE 21 DEC 2026\n2 DATA Gefunden.\n3 CONT Taufe am 3. Mai 1890.\n2 _WAY 2\n2 OBJE @M7@", $out);
    // the main way: no _WAY
    same($task . "\n2 _WT_USER erika\n2 STAT completed\n2 _CDATE 21 DEC 2026\n2 DATA ok\n2 _UPDT 21 DEC 2026", C::done($task, 'erika', 'ok', 0, '21 DEC 2026', []));
});

check('fail: completed with the reason, a result from before is gone', function () use ($task): void {
    $done = C::done($task, 'erika', 'ok', 1, '1 DEC 2026', []);
    same($task . "\n2 _WT_USER hans\n2 STAT completed\n2 _CDATE 21 DEC 2026\n2 _UPDT 21 DEC 2026\n2 _FAIL Bestand verbrannt", C::fail($done, 'hans', 'Bestand verbrannt', '21 DEC 2026'));
});

check('reopen: open, without date of completion, result, reason or way; answers stay', function () use ($task): void {
    $done = C::done($task, 'erika', 'ok', 1, '1 DEC 2026', ['M7']);
    same($task . "\n2 STAT open\n2 OBJE @M7@\n2 _UPDT 22 DEC 2026", C::reopen($done, '22 DEC 2026'));
});

check('a task from before the day was noted gets it with its next action; a day that is none is refused', function () use ($task): void {
    $old = $task . "\n2 _WT_USER erika\n2 STAT open\n2 _SENT 1 DEC 2026";
    same($task . "\n2 STAT open\n2 _UPDT 22 DEC 2026", C::release($old, '22 DEC 2026'));
    foreach (['', 'yesterday', "22 DEC 2026\n2 STAT completed"] as $day) {
        try {
            C::take($task, 'erika', $day);
            throw new AssertionError('no exception');
        } catch (InvalidArgumentException) {
        }
    }
});

check('text from people cannot break the GEDCOM', function () use ($task): void {
    $out = C::fail($task, 'erika', "Zeile 1\r\n1 SEX M\n0 @X@ INDI\n@nicht@", '21 DEC 2026');
    same($task . "\n2 _WT_USER erika\n2 STAT completed\n2 _CDATE 21 DEC 2026\n2 _FAIL Zeile 1\n3 CONT 1 SEX M\n3 CONT 0 @X@ INDI\n3 CONT @@nicht@\n2 _UPDT 21 DEC 2026", $out);
    // empty lines stay as empty CONT
    same($task . "\n2 _WT_USER erika\n2 STAT completed\n2 _CDATE 21 DEC 2026\n2 DATA a\n3 CONT\n3 CONT b\n2 _UPDT 21 DEC 2026", C::done($task, 'erika', "a\n\nb", 0, '21 DEC 2026', []));
});

check('a user name or media id that is not plain is refused', function () use ($task): void {
    foreach ([fn () => C::take($task, "erika\n2 STAT completed", '21 DEC 2026'), fn () => C::done($task, 'erika', 'ok', 0, '21 DEC 2026', ['M7@\n1 SEX'])] as $bad) {
        try {
            $bad();
            throw new AssertionError('no exception');
        } catch (InvalidArgumentException) {
        }
    }
});

check('only a task can be changed', function (): void {
    try {
        C::take("1 BIRT\n2 DATE 1890", 'erika', '21 DEC 2026');
        throw new AssertionError('no exception');
    } catch (InvalidArgumentException) {
    }
});

check('gedcomDate: a date in GEDCOM form', function (): void {
    same('21 DEC 2026', C::gedcomDate(new DateTimeImmutable('2026-12-21')));
    same('3 MAY 1890', C::gedcomDate(new DateTimeImmutable('1890-05-03')));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
