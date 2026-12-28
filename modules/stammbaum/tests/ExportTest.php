<?php

declare(strict_types=1);

// What the modules know about a static export being made. Plain PHP, run by `make test`.

require __DIR__ . '/../Export.php';

use Stammbaum\Export;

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
        throw new AssertionError('expected: ' . var_export($expected, true) . "\nactual:   " . var_export($actual, true));
    }
}

check('on the site there is no export, and nobody is outside', function (): void {
    same(false, Export::on());
    same(false, Export::outside('I1'));
    same(['I1', 'X1'], Export::within(['I1', 'X1']));
    same([], Export::left());
});

check('an export leaves out the records it is told, people and families alike', function (): void {
    Export::leavingOut(['X1', 'X2', 'FX1']);
    same(true, Export::on());
    same(true, Export::outside('X1'));
    same(true, Export::outside('FX1'));
    same(false, Export::outside('I1'));
    same(false, Export::outside('F1'));
    same(['X1', 'X2', 'FX1'], Export::left());
});

check('of a list of ids, those inside stay, in their order', function (): void {
    same(['I2', 'I1'], Export::within(['X1', 'I2', 'X2', 'I1']));
    same([], Export::within(['X1']));
});

check('a text that names a record outside by its id gets the name in its place, as words; every other id stays', function (): void {
    Export::leavingOut(['X1', 'X2', 'FX1'], ['X1' => 'Konrad Fremd', 'X2' => '']);
    same('Brother of Hans (Konrad Fremd, baptised 1792), see @I1@ and @S3@.', Export::prose('Brother of Hans (@X1@, baptised 1792), see @I1@ and @S3@.', 'someone else'));
    same('Konrad Fremd', Export::named('X1'));
    // someone without a name on record, and a family, have none to show
    same('someone else and someone else', Export::prose('@X2@ and @FX1@', 'someone else'));
    same('', Export::named('X2'));
    same('', Export::named('FX1'));
    // nobody inside is ever named this way
    same('', Export::named('I1'));
    same('mail@example.org, X1, @X12@', Export::prose('mail@example.org, X1, @X12@', 'someone else'));
    same('', Export::prose('', 'someone else'));
});

check('a name is taken only for a record that is left out', function (): void {
    Export::leavingOut(['X1'], ['X1' => 'Konrad Fremd', 'I1' => 'Somebody Inside']);
    same('', Export::named('I1'));
    Export::leavingOut(['X1', 'X2', 'FX1']);
    same('', Export::named('X1'));
});

check('an export that leaves out nobody is still an export', function (): void {
    Export::leavingOut([]);
    same(true, Export::on());
    same(false, Export::outside('X1'));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
