<?php

declare(strict_types=1);

// The part of a tree's GEDCOM that an export holds. Plain PHP, run by `make test`. Made-up data only.

require __DIR__ . '/../export/GedcomPart.php';

use Familienbuch\Export\GedcomPart;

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
function same(mixed $expected, mixed $actual): void
{
    if ($expected !== $actual) {
        throw new AssertionError("expected:\n" . var_export($expected, true) . "\nactual:\n" . var_export($actual, true));
    }
}

$outside = static fn (string $id): bool => in_array($id, ['X1', 'FX1'], true);

check('a record without anything that points outside stays as it is', function () use ($outside): void {
    $record = "0 @I1@ INDI\n1 NAME A /B/\n1 BIRT\n2 DATE 1900\n2 SOUR @S1@\n3 PAGE 4\n1 FAMS @F1@";
    same($record, GedcomPart::within($record, $outside));
});

check('what points at a record outside goes, with everything under it', function () use ($outside): void {
    same(
        "0 @I1@ INDI\n1 NAME A /B/\n1 OCCU Smith",
        GedcomPart::within("0 @I1@ INDI\n1 NAME A /B/\n1 ASSO @X1@\n2 RELA Godfather\n2 NOTE a note\n3 CONT of two lines\n1 OCCU Smith", $outside),
    );
});

check('inside an event only the part that points outside goes; the event stays', function () use ($outside): void {
    same(
        "0 @I1@ INDI\n1 BAPM\n2 DATE 1900\n2 PLAC Somewhere\n1 _TODO Ask\n2 STAT open",
        GedcomPart::within("0 @I1@ INDI\n1 BAPM\n2 DATE 1900\n2 _ASSO @X1@\n3 RELA Witness\n2 PLAC Somewhere\n1 _TODO Ask\n2 _FOR @X1@\n2 STAT open", $outside),
    );
});

check('a family outside is not pointed at either', function () use ($outside): void {
    same("0 @I1@ INDI\n1 FAMS @F1@", GedcomPart::within("0 @I1@ INDI\n1 FAMS @F1@\n1 FAMC @FX1@\n2 PEDI birth", $outside));
});

check('an id inside a text is that text, not a pointer', function () use ($outside): void {
    $record = "0 @I1@ INDI\n1 NOTE the same day as @X1@ was baptised\n2 CONT @X1@ is named again\n1 EMAIL x1@example.org";
    same($record, GedcomPart::within($record, $outside));
});

check('line ends of either kind are kept', function () use ($outside): void {
    same("0 @I1@ INDI\r\n1 SEX M", GedcomPart::within("0 @I1@ INDI\r\n1 ASSO @X1@\r\n2 RELA x\r\n1 SEX M", $outside));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
