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

check('the records a record points at, each once, in order', function (): void {
    same(
        ['F1', 'S1', 'M2', 'N3'],
        GedcomPart::pointers("0 @I1@ INDI\n1 FAMS @F1@\n1 BIRT\n2 SOUR @S1@\n3 OBJE @M2@\n2 NOTE @N3@\n1 SOUR @S1@\n1 NOTE see @X9@ in the text"),
    );
});

check('nothing about accounts: who changed a record or took a task is not said', function (): void {
    same(
        "0 @I1@ INDI\n1 _TODO Ask\n2 STAT open\n1 CHAN\n2 DATE 1 JAN 2026\n3 TIME 10:00:00",
        GedcomPart::anonymous("0 @I1@ INDI\n1 _TODO Ask\n2 _WT_USER someone\n2 STAT open\n1 CHAN\n2 DATE 1 JAN 2026\n3 TIME 10:00:00\n2 _WT_USER someone"),
    );
});

check('a media record names the files as the export holds them', function (): void {
    $record = "0 @M1@ OBJE\n1 FILE photos/garden.JPG\n2 FORM jpg\n3 TYPE photo\n2 TITL In the garden\n1 FILE https://example.org/video\n2 FORM url\n1 FILE scan.png\n2 TITL A scan\n1 NOTE x";
    same(
        "0 @M1@ OBJE\n1 FILE bilder/M1-aaaa1111.webp\n2 FORM webp\n3 TYPE photo\n2 TITL In the garden\n1 FILE https://example.org/video\n2 FORM url\n1 FILE bilder/M1-cccc3333.webp\n2 TITL A scan\n1 NOTE x",
        GedcomPart::files($record, ['bilder/M1-aaaa1111.webp', null, 'bilder/M1-cccc3333.webp']),
    );
    same($record, GedcomPart::files($record, []));
});

check('the file: a head that says what it is, the records, the end', function (): void {
    $file = GedcomPart::file('Family Example', 'Example Person', '28 DEC 2026', 'abc1234', ["0 @I1@ INDI\n1 NAME A /B/", "0 @F1@ FAM\n1 HUSB @I1@"]);
    same(true, str_starts_with($file, "0 HEAD\n1 SOUR Stammbuch\n2 VERS abc1234\n2 NAME "));
    // (made by a copy of the app that does not know its commit: the head says nothing about it)
    same(true, str_starts_with(GedcomPart::file('F', 'P', '28 DEC 2026', '', []), "0 HEAD\n1 SOUR Stammbuch\n2 NAME "));
    same(true, str_contains($file, "\n1 GEDC\n2 VERS 5.5.1\n2 FORM LINEAGE-LINKED\n1 CHAR UTF-8\n"));
    same(true, str_contains($file, "\n1 DATE 28 DEC 2026\n"));
    same(true, str_contains($file, 'Family Example') && str_contains($file, 'Example Person'));
    same(true, str_ends_with($file, "\n0 @I1@ INDI\n1 NAME A /B/\n0 @F1@ FAM\n1 HUSB @I1@\n0 TRLR\n"));
});

check('a pointer that leads to no record of the file is found', function (): void {
    same([], GedcomPart::dangling(["0 @I1@ INDI\n1 FAMS @F1@", "0 @F1@ FAM\n1 HUSB @I1@\n1 NOTE about @X1@"]));
    same(['S9'], GedcomPart::dangling(["0 @I1@ INDI\n1 SOUR @S9@", "0 @F1@ FAM"]));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
