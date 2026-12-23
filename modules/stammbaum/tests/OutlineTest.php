<?php

declare(strict_types=1);

// The family as an outline: what pages get that only name people and follow how they are
// related. Plain PHP with assert, run by `make test` in the webtrees image. Made-up data only.

require __DIR__ . '/../GraphExtractor.php';

use Stammbaum\GraphExtractor;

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

$graph = [
    'people' => [[
        'id' => 'I1', 'label' => 'Anna Beispiel', 'given' => 'Anna', 'surname' => 'Beispiel', 'aka' => ['Anni'], 'sex' => 'F', 'private' => false, 'dead' => true,
        'birth' => ['year' => 1890, 'day' => '03-01', 'text' => '1. März 1890', 'place' => 'Musterstadt'], 'death' => null, 'occupation' => 'Weberin',
        'notes' => ['Eine lange Notiz.'], 'events' => [['tag' => 'BIRT']], 'media' => ['M1'], 'citations' => [['source' => 'S1', 'quay' => 2]],
        'famc' => 'F1', 'status' => 'PROVEN', 'fams' => ['F2'], 'url' => '/person/I1', 'refn' => ['HILFSPERSON'],
    ]],
    'families' => [['id' => 'F2', 'husband' => 'I2', 'wife' => 'I1', 'children' => ['I3'], 'marriage' => ['year' => 1912], 'events' => [['tag' => 'MARR']]]],
    'sources'  => ['S1' => ['title' => 'Kirchenbuch']],
    'media'    => ['M1' => ['title' => 'Bild']],
];

check('outline: who is who and whose child, with the years of a life; no events, notes, sources or pictures', function () use ($graph): void {
    same([
        'people'   => [[
            'id' => 'I1', 'label' => 'Anna Beispiel', 'surname' => 'Beispiel', 'aka' => ['Anni'], 'sex' => 'F', 'private' => false,
            'famc' => 'F1', 'status' => 'PROVEN', 'fams' => ['F2'], 'refn' => ['HILFSPERSON'], 'birth' => ['year' => 1890], 'death' => null,
        ]],
        'families' => [['id' => 'F2', 'husband' => 'I2', 'wife' => 'I1', 'children' => ['I3']]],
    ], GraphExtractor::outline($graph));
});

check('outline: an outline of an outline is the same', function () use ($graph): void {
    $once = GraphExtractor::outline($graph);
    same($once, GraphExtractor::outline($once));
    same(['people' => [], 'families' => []], GraphExtractor::outline(['people' => [], 'families' => []]));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
