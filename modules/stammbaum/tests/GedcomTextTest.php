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

check('the citations inside a fact, each with its QUAY', function (): void {
    $name = "1 NAME Anna /Muster/\n2 GIVN Anna\n2 SOUR @S1@\n3 PAGE Blatt 4\n3 QUAY 3\n2 NOTE gelesen\n3 QUAY 1\n2 SOUR @S2@\n2 SOUR @S3@\n3 QUAY 0";
    $expected = [['source' => 'S1', 'quay' => 3, 'page' => 'Blatt 4'], ['source' => 'S2', 'quay' => -1, 'page' => ''], ['source' => 'S3', 'quay' => 0, 'page' => '']];
    if (GedcomText::citations($name) !== $expected) {
        throw new AssertionError(var_export(GedcomText::citations($name), true));
    }
});

check('a citation carries the page it names, a long one joined', function (): void {
    $birth = "1 BIRT\n2 DATE 1 JAN 1900\n2 SOUR @S1@\n3 PAGE Taufregister 1900,\n4 CONC  S. 12 Nr. 3\n3 QUAY 3";
    same('Taufregister 1900, S. 12 Nr. 3', GedcomText::citations($birth)[0]['page']);
});

check('what a shared note is, by its REFN: a chain, a story, a paper of the research, or a note', function (): void {
    same('chain', GedcomText::noteKind('K23'));
    same('story', GedcomText::noteKind('G:die-muehle'));
    same('paper', GedcomText::noteKind('METHODIK'));
    same('paper', GedcomText::noteKind('WIDERSPRUECHE'));
    // the same papers under the English names of their files (a paper's mark is its file's name)
    same('paper', GedcomText::noteKind('METHODS'));
    same('paper', GedcomText::noteKind('TIME-PICTURES'));
    same('paper', GedcomText::noteKind('CONTRADICTIONS'));
    same('note', GedcomText::noteKind('-METHODS'));
    same('note', GedcomText::noteKind('A-B'));
    same('note', GedcomText::noteKind(''));
    same('note', GedcomText::noteKind('K'));
    same('note', GedcomText::noteKind('Kirchenbuch'));
});

check('a QUAY under a note or deeper down is not a citation\'s, a fact without citations has none', function (): void {
    if (GedcomText::citations("1 RESI\n2 NOTE unklar\n3 QUAY 3\n2 SOUR @S1@\n3 DATA\n4 QUAY 3") !== [['source' => 'S1', 'quay' => -1, 'page' => '']]) {
        throw new AssertionError('a QUAY from elsewhere was taken');
    }
    if (GedcomText::citations("1 BIRT\n2 DATE 1 JAN 1900") !== [] || GedcomText::citations("1 SOUR @S1@\n2 QUAY 2") !== []) {
        throw new AssertionError('expected no citation inside the fact');
    }
});

check('the link to the parents carries its citation', function (): void {
    if (GedcomText::citations("1 FAMC @F1@\n2 PEDI birth\n2 STAT proven\n2 SOUR @S7@\n3 QUAY 3") !== [['source' => 'S7', 'quay' => 3, 'page' => '']]) {
        throw new AssertionError('the citation of the link is missing');
    }
});

check('the records the texts of some data name, each once, in the order they come', function (): void {
    $data = ['notes' => ['Told by @I7@; see @S3@.'], 'events' => [['label' => 'Birth', 'notes' => [['text' => '@I7@ and @I12@ were there', 'quay' => 2]]]], 'id' => 'I1', 'mail' => 'a@b.example, c@d.example'];
    if (GedcomText::named($data) !== ['I7', 'S3', 'I12']) {
        throw new AssertionError('got ' . json_encode(GedcomText::named($data)));
    }
    if (GedcomText::named(['x' => 'nothing', 'n' => 3, 'list' => []]) !== []) {
        throw new AssertionError('expected none');
    }
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
