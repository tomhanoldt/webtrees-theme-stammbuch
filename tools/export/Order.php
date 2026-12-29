<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use function array_values;
use function count;
use function max;
use function min;
use function preg_replace;
use function round;
use function strlen;
use function substr;

/**
 * An export makes every page in one process, one after the other, and webtrees is written for one
 * page per process: whatever it keeps from one page shows on the next (until 28 December 2026 every
 * person's page carried the notes and sources of the first person, and nothing noticed). What is
 * known to be kept is forgotten before each page (Fresh.php). Against what is not known, an export
 * makes a sample of its pages a second time, in a process of its own and in the opposite order, and
 * compares: a page that depends on what was made before it comes out differently, and then
 * nothing is handed over (tools/export.php).
 *
 * Here: which pages, and where two makings part. Plain PHP, tested (tools/tests/OrderTest.php).
 */
final class Order
{
    /**
     * @param list<string> $all
     *
     * @return list<string> at most `$n` of them, spread over the list, with its first and its last, in its order
     */
    public static function sample(array $all, int $n): array
    {
        if ($n <= 0 || $all === []) {
            return [];
        }
        if (count($all) <= $n) {
            return array_values($all);
        }
        if ($n === 1) {
            return [$all[0]];
        }
        $picked = [];
        for ($i = 0; $i < $n; $i++) {
            $picked[(int) round($i * (count($all) - 1) / ($n - 1))] = true;
        }
        $out = [];
        foreach ($all as $i => $one) {
            if (isset($picked[$i])) {
                $out[] = $one;
            }
        }

        return $out;
    }

    /**
     * A page without what differs from one making to the next by itself: webtrees draws an id for
     * some of its elements (what folds open, and the button that opens it) anew each time.
     */
    public static function settled(string $page): string
    {
        return (string) preg_replace('/\bid-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/', 'id-…', $page);
    }

    /**
     * @return array{at:int,first:string,second:string}|null where two makings of a page part, with what stands
     *                                                        around that place in each (`$around` bytes before, as many after); null when they are the same
     */
    public static function parts(string $first, string $second, int $around = 80): array|null
    {
        if ($first === $second) {
            return null;
        }
        $at   = 0;
        $both = min(strlen($first), strlen($second));
        while ($at < $both && $first[$at] === $second[$at]) {
            $at++;
        }
        $from = max(0, $at - $around);

        return ['at' => $at, 'first' => substr($first, $from, 2 * $around), 'second' => substr($second, $from, 2 * $around)];
    }
}
