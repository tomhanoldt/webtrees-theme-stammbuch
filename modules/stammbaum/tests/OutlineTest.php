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

check('outline: a year keeps its qualifier (about, after …), the pages that name people show it', function () use ($graph): void {
    $graph['people'][0]['birth'] = ['year' => 1860, 'yearText' => 'about 1860', 'day' => null, 'text' => 'about 1860', 'place' => ''];
    $graph['people'][0]['death'] = ['year' => 1917, 'yearText' => 'after 1917', 'day' => null, 'text' => 'after 3 February 1917', 'place' => ''];
    $person = GraphExtractor::outline($graph)['people'][0];
    same(['year' => 1860, 'yearText' => 'about 1860'], $person['birth']);
    same(['year' => 1917, 'yearText' => 'after 1917'], $person['death']);
    same($person, GraphExtractor::outline(GraphExtractor::outline($graph))['people'][0]);
});

check('how a date qualifies its year: about, before, after, between two years', function (): void {
    same(['', 1900, 1900], GraphExtractor::yearKind('', '', 1900, 1900));
    foreach (['ABT', 'CAL', 'EST', 'INT'] as $about) {
        same(['about', 1873, 1873], GraphExtractor::yearKind($about, '', 1873, 1873));
    }
    same(['before', 1917, 1917], GraphExtractor::yearKind('BEF', '', 1917, 1917));
    same(['before', 1917, 1917], GraphExtractor::yearKind('TO', '', 1917, 1917));
    same(['after', 1917, 1917], GraphExtractor::yearKind('AFT', '', 1917, 1917));
    same(['after', 1917, 1917], GraphExtractor::yearKind('FROM', '', 1917, 1917));
    same(['between', 1900, 1905], GraphExtractor::yearKind('BET', 'AND', 1900, 1905));
    same(['between', 1900, 1905], GraphExtractor::yearKind('FROM', 'TO', 1900, 1905));
    // two days of one year are that year
    same(['', 1900, 1900], GraphExtractor::yearKind('BET', 'AND', 1900, 1900));
});

check('the years of a life in one line, as the search under the page head shows them', function (): void {
    same('1860–1917', GraphExtractor::lifespan(['year' => 1860], ['year' => 1917]));
    same('*1860', GraphExtractor::lifespan(['year' => 1860], null));
    same('†1917', GraphExtractor::lifespan(null, ['year' => 1917]));
    same('', GraphExtractor::lifespan(null, ['year' => null, 'yearText' => '']));
    same('about 1860 – after 1917', GraphExtractor::lifespan(['year' => 1860, 'yearText' => 'about 1860'], ['year' => 1917, 'yearText' => 'after 1917']));
    same('1860 – after 1917', GraphExtractor::lifespan(['year' => 1860], ['year' => 1917, 'yearText' => 'after 1917']));
    same('* about 1860', GraphExtractor::lifespan(['year' => 1860, 'yearText' => 'about 1860'], null));
    same('† before 1917', GraphExtractor::lifespan(null, ['year' => 1917, 'yearText' => 'before 1917']));
});

check('a name with a part that is not known says so with a dash, not with dots that read as cut short', function (): void {
    same('Anna Maria –', GraphExtractor::name('Anna Maria …'));
    same('– Muster', GraphExtractor::name('… Muster'));
    same('Anna Muster', GraphExtractor::name('Anna Muster'));
});

check('the occupation to name someone by: the one without a date, else the latest', function (): void {
    $stations = [['text' => 'Assistent', 'year' => 1952], ['text' => 'Biophysiker', 'year' => null], ['text' => 'Institutsdirektor', 'year' => 1970], ['text' => 'Dozent', 'year' => 1961]];
    // what someone was, beside the stations of a career
    same('Biophysiker', GraphExtractor::mainOccupation($stations));
    // only stations: the latest
    same('Institutsdirektor', GraphExtractor::mainOccupation([$stations[0], $stations[2], $stations[3]]));
    // several without a date: the first
    same('Müller', GraphExtractor::mainOccupation([['text' => 'Müller', 'year' => null], ['text' => 'Bauer', 'year' => null]]));
    // an empty one is none
    same('Dozent', GraphExtractor::mainOccupation([['text' => '', 'year' => null], ['text' => 'Dozent', 'year' => 1961]]));
    same('', GraphExtractor::mainOccupation([]));
});

check('outline: an outline of an outline is the same', function () use ($graph): void {
    $once = GraphExtractor::outline($graph);
    same($once, GraphExtractor::outline($once));
    same(['people' => [], 'families' => []], GraphExtractor::outline(['people' => [], 'families' => []]));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
