<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use function array_keys;
use function array_pop;
use function sort;

/**
 * Who is in an export for one person: everyone who can be reached from them over family links,
 * whichever way they lead (to parents, to children, to a partner, and on from each of those).
 * That is the group of people the person stands in; a family that no link connects to it stays
 * out, and so does someone who is in no family. Plain PHP, tested on its own
 * (tools/tests/ScopeTest.php).
 */
final class Scope
{
    /**
     * @param list<array{0:string,1:string}> $links who belongs to which family (as a child or as a partner): [person, family]
     *
     * @return list<string> the people, in the order of their ids
     */
    public static function reachable(string $from, array $links): array
    {
        $families = [];
        $members  = [];
        foreach ($links as [$person, $family]) {
            $families[$person][$family] = true;
            $members[$family][$person]  = true;
        }

        $reached = [$from => true];
        $open    = [$from];
        while ($open !== []) {
            $person = array_pop($open);
            foreach (array_keys($families[$person] ?? []) as $family) {
                foreach (array_keys($members[$family]) as $other) {
                    $other = (string) $other;
                    if (!isset($reached[$other])) {
                        $reached[$other] = true;
                        $open[]          = $other;
                    }
                }
            }
        }

        $people = array_map(strval(...), array_keys($reached));
        sort($people);

        return $people;
    }
}
