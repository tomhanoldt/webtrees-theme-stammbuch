<?php

declare(strict_types=1);

// Who is in an export for one person. Plain PHP, run by `make test`. Made-up people only.

require __DIR__ . '/../export/Scope.php';

use Familienbuch\Export\Scope;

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

// Who belongs to which family, as webtrees' table of links has it: [person, family].
// F1: Anna and Bert with their child Cleo. F2: Cleo and Dora with their child Emil. F3: Dora's
// parents Fred and Gerd, who also have Hans. F4: Bert's second family with Ilse, child Jost.
// Apart from them: F9 with Xaver, Yann and their child Zoe; and Kurt, who is in no family.
$links = [
    ['A', 'F1'], ['B', 'F1'], ['C', 'F1'],
    ['C', 'F2'], ['D', 'F2'], ['E', 'F2'],
    ['F', 'F3'], ['G', 'F3'], ['D', 'F3'], ['H', 'F3'],
    ['B', 'F4'], ['I', 'F4'], ['J', 'F4'],
    ['X', 'F9'], ['Y', 'F9'], ['Z', 'F9'],
];

check('everyone who can be reached over a family: parents, children, partners, and theirs', function () use ($links): void {
    same(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'], Scope::reachable('E', $links));
});

check('it is the same group from wherever in it one starts', function () use ($links): void {
    same(Scope::reachable('E', $links), Scope::reachable('A', $links));
    // the brother of someone married in, and the half brother from a second family
    same(Scope::reachable('E', $links), Scope::reachable('H', $links));
    same(Scope::reachable('E', $links), Scope::reachable('J', $links));
});

check('a family nothing connects is not reached, and reaches only itself', function () use ($links): void {
    same(['X', 'Y', 'Z'], Scope::reachable('Z', $links));
    same(false, in_array('X', Scope::reachable('E', $links), true));
});

check('someone in no family is alone', function () use ($links): void {
    same(['K'], Scope::reachable('K', $links));
    same(['K'], Scope::reachable('K', []));
});

check('a link named twice, or a family with one person, changes nothing', function (): void {
    same(['A', 'B'], Scope::reachable('A', [['A', 'F1'], ['B', 'F1'], ['A', 'F1'], ['A', 'F2']]));
});

check('the name a record gives a person: the first one, as one writes it', function (): void {
    same('Konrad Fremd', Scope::name("0 @X1@ INDI\n1 NAME Konrad /Fremd/\n2 GIVN Konrad\n1 NAME Conrad /Frembd/\n1 SEX M"));
    same('Anna Maria Becker', Scope::name("0 @X2@ INDI\n1 SEX F\n1 NAME Anna  Maria /Becker/"));
    same('van Beek', Scope::name("0 @X3@ INDI\n1 NAME /van Beek/"));
    same('Hans Müller jun.', Scope::name("0 @X4@ INDI\r\n1 NAME Hans /Müller/ jun.\r\n1 SEX M"));
    same('', Scope::name("0 @X5@ INDI\n1 SEX M"));
    same('', Scope::name("0 @X6@ INDI\n1 NAME //"));
    // a record that says of itself that it is not to be shown gives no name
    same('', Scope::name("0 @X7@ INDI\n1 NAME Somebody /Hidden/\n1 RESN confidential"));
    same('', Scope::name("0 @X8@ INDI\n1 RESN privacy\n1 NAME Somebody /Hidden/"));
});

check('the families of a group: those any of its people belongs to', function () use ($links): void {
    same(['F1', 'F2', 'F3', 'F4'], Scope::families(Scope::reachable('E', $links), $links));
    same(['F9'], Scope::families(['X'], $links));
    same([], Scope::families(['K'], $links));
});

check('who is left out: every person and family of the tree that is not in the group', function () use ($links): void {
    $people   = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'X', 'Y', 'Z'];
    $families = ['F1', 'F2', 'F3', 'F4', 'F9', 'F10'];
    // (F10 is a family without anyone: it belongs to nobody's group)
    same(['F10', 'F9', 'K', 'X', 'Y', 'Z'], Scope::outside('E', $links, $people, $families));
    same(['A', 'B', 'C', 'D', 'E', 'F', 'F1', 'F10', 'F2', 'F3', 'F4', 'G', 'H', 'I', 'J', 'K'], Scope::outside('Z', $links, $people, $families));
});

// The same people, with who is a child and who a partner in each family (a person's own record says it).
$children = [['C', 'F1'], ['E', 'F2'], ['D', 'F3'], ['H', 'F3'], ['J', 'F4'], ['Z', 'F9']];
$partners = [['A', 'F1'], ['B', 'F1'], ['C', 'F2'], ['D', 'F2'], ['F', 'F3'], ['G', 'F3'], ['B', 'F4'], ['I', 'F4'], ['X', 'F9'], ['Y', 'F9']];

check('a person\'s relatives: their ancestors, everyone who descends from those, and the partners of all of them', function () use ($children, $partners): void {
    // Cleo: her parents Anna and Bert, her child Emil, her half-brother Jost; by marriage her partner Dora
    // and Bert's second wife Ilse. Dora's parents and brother are Dora's relatives, not Cleo's.
    same(['blood' => ['A', 'B', 'C', 'E', 'J'], 'partners' => ['D', 'I']], Scope::kin('C', $children, $partners));
    // Hans, Dora's brother: his parents, his sister, his nephew Emil; by marriage Cleo. Not Cleo's parents.
    same(['blood' => ['D', 'E', 'F', 'G', 'H'], 'partners' => ['C']], Scope::kin('H', $children, $partners));
    // Emil descends from both sides: everyone of the two families is his relative, and Ilse by marriage
    same(['blood' => ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J'], 'partners' => ['I']], Scope::kin('E', $children, $partners));
    // Ilse: her child, and Bert by marriage; nobody of Bert's first family
    same(['blood' => ['I', 'J'], 'partners' => ['B']], Scope::kin('I', $children, $partners));
    // someone in no family has themselves
    same(['blood' => ['K'], 'partners' => []], Scope::kin('K', $children, $partners));
});

check('the families of a person\'s relatives are those a relative by blood belongs to: not the one a partner was born in', function () use ($children, $partners, $links): void {
    $kin = Scope::kin('C', $children, $partners);
    same(['F1', 'F2', 'F4'], Scope::families($kin['blood'], $links));
    $people   = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'X', 'Y', 'Z'];
    $families = ['F1', 'F2', 'F3', 'F4', 'F9'];
    same(['F', 'F3', 'F9', 'G', 'H', 'K', 'X', 'Y', 'Z'], Scope::left([...$kin['blood'], ...$kin['partners']], Scope::families($kin['blood'], $links), $people, $families));
});

check('who is a child and who a partner where, read from the records; a descent that is disproven is none', function (): void {
    same(
        ['children' => [['C', 'F7'], ['E', 'F2']], 'partners' => [['C', 'F2'], ['D', 'F2']]],
        Scope::linksOf([
            'C' => "0 @C@ INDI\n1 NAME Cleo /Muster/\n1 FAMC @F1@\n2 PEDI birth\n2 STAT disproven\n1 FAMC @F7@\n2 STAT proven\n1 FAMS @F2@",
            'D' => "0 @D@ INDI\r\n1 FAMS @F2@\r\n1 NOTE 1 FAMC @F99@ in a text is no link",
            'E' => "0 @E@ INDI\n1 FAMC @F2@\n2 STAT challenged",
        ])
    );
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
