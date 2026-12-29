<?php

declare(strict_types=1);

// Which pages an export makes a second time, and how two makings of a page are compared. Plain PHP,
// run by `make test`.

require __DIR__ . '/../export/Order.php';

use Familienbuch\Export\Order;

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

check('a sample of a list: spread over the whole of it, the first and the last among them, in the list\'s order', function (): void {
    $pages = array_map(static fn (int $i): string => "p$i", range(1, 20));
    same(['p1', 'p7', 'p14', 'p20'], Order::sample($pages, 4));
    same(['p1', 'p20'], Order::sample($pages, 2));
    same(['p1'], Order::sample($pages, 1));
    // a short list is taken whole, an empty one gives nothing
    same(['a', 'b', 'c'], Order::sample(['a', 'b', 'c'], 8));
    same([], Order::sample([], 8));
    same([], Order::sample(['a'], 0));
});

check('two makings of a page: the same, or where they part', function (): void {
    same(null, Order::parts('<p>Anna</p>', '<p>Anna</p>'));
    same(24, Order::parts('<p>Anna</p><p>Notiz von Anna</p>', '<p>Anna</p><p>Notiz von Bert</p>', 40)['at']);
    $parts = Order::parts(str_repeat('x', 300) . 'Anna' . str_repeat('y', 300), str_repeat('x', 300) . 'Bert' . str_repeat('y', 300), 10);
    same(300, $parts['at']);
    same('xxxxxxxxxxAnnayyyyyy', $parts['first']);
    same('xxxxxxxxxxBertyyyyyy', $parts['second']);
    // one is the start of the other
    same(3, Order::parts('abc', 'abcdef', 10)['at']);
});

check('what differs from one making to the next by itself is not a difference: the ids webtrees draws for its elements', function (): void {
    $first  = '<button href="#id-01a2be59-2cab-71f4-bca1-cdc5c9f6c19f" aria-controls="id-01a2be59-2cab-71f4-bca1-cdc5c9f6c19f">x</button><div id="id-01a2be59-2cab-71f4-bca1-cdc5c9f6c19f">Notiz von Anna</div>';
    $second = '<button href="#id-01a2be59-463e-7242-b27d-bda7c5d4a4b0" aria-controls="id-01a2be59-463e-7242-b27d-bda7c5d4a4b0">x</button><div id="id-01a2be59-463e-7242-b27d-bda7c5d4a4b0">Notiz von Anna</div>';
    same(null, Order::parts(Order::settled($first), Order::settled($second)));
    // what the page says still counts
    same(false, Order::parts(Order::settled($first), Order::settled(str_replace('Anna', 'Bert', $second))) === null);
    // an id of a record or of the page's own making is left as it is
    same('<a href="person-I12.html" id="section-notes">', Order::settled('<a href="person-I12.html" id="section-notes">'));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
