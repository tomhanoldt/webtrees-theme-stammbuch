<?php

declare(strict_types=1);

namespace Stammbaum;

use function array_key_last;
use function array_keys;
use function array_map;
use function array_walk_recursive;
use function ctype_digit;
use function is_string;
use function preg_match;
use function preg_match_all;
use function preg_quote;
use function preg_split;
use function str_starts_with;
use function substr;

/**
 * Text values in GEDCOM with their continuation lines: CONT is a line break,
 * CONC joins (long lines are split with CONC); a value starting with "@@" is
 * an escaped "@". Plain text, tested on its own (tests/GedcomTextTest.php).
 */
final class GedcomText
{
    /** `$line` is level and tag, e.g. "2 NOTE"; the first such line counts. */
    public static function read(string $gedcom, string $line): string
    {
        $level = (int) $line[0] + 1;
        if (preg_match('/(?:^|\n)' . preg_quote($line, '/') . '(?= |\n|$) ?(.*)((?:\n' . $level . ' CON[CT](?: .*)?)*)/', $gedcom, $m) !== 1) {
            return '';
        }
        $text = $m[1];
        preg_match_all('/\n' . $level . ' (CON[CT])(?: (.*))?/', $m[2], $parts, PREG_SET_ORDER);
        foreach ($parts as $part) {
            $text .= ($part[1] === 'CONT' ? "\n" : '') . ($part[2] ?? '');
        }

        return str_starts_with($text, '@@') ? substr($text, 1) : $text;
    }

    /**
     * The citations inside one fact (a name, an event, the link to the parents): each
     * `2 SOUR @X@` with the QUAY right below it (-1 without one) and the page it names
     * ('' without one). A QUAY under a note or deeper down is not the citation's.
     *
     * @return list<array{source:string,quay:int,page:string}>
     */
    public static function citations(string $fact): array
    {
        $citations = [];
        $open      = false; // the lines at level 3 belong to a citation
        $page      = false; // the lines at level 4 continue its page
        foreach (preg_split('/\r?\n/', $fact) ?: [] as $line) {
            if (preg_match('/^(\d+) (\w+) ?(.*)$/', $line, $m) !== 1) {
                continue;
            }
            [, $level, $tag, $rest] = $m;
            if ($level === '4' && $open && $page && ($tag === 'CONC' || $tag === 'CONT')) {
                $citations[array_key_last($citations)]['page'] .= ($tag === 'CONT' ? "\n" : '') . $rest;
                continue;
            }
            $page = false;
            if ($level === '2') {
                $open = $tag === 'SOUR' && preg_match('/^@(.+)@$/', $rest, $xref) === 1;
                if ($open) {
                    $citations[] = ['source' => $xref[1], 'quay' => -1, 'page' => ''];
                }
            } elseif ($level === '3' && $open && $tag === 'QUAY' && ctype_digit($rest)) {
                $citations[array_key_last($citations)]['quay'] = (int) $rest;
            } elseif ($level === '3' && $open && $tag === 'PAGE') {
                $citations[array_key_last($citations)]['page'] = $rest;
                $page = true;
            } elseif ((int) $level < 2) {
                $open = false;
            }
        }

        return $citations;
    }

    /**
     * What a shared note is, told by the REFN the research tools give it: 'chain' (a chain of
     * evidence, K23), 'story' (a story's text, G:<key>; the stories have pages of their own),
     * 'paper' (a paper of the research as a whole: its method, its contradictions, its time
     * pictures; its mark is the name of its file in capitals: METHODIK, METHODS, TIME-PICTURES),
     * or a plain 'note'.
     */
    public static function noteKind(string $refn): string
    {
        return match (true) {
            preg_match('/^K\d+$/', $refn) === 1        => 'chain',
            str_starts_with($refn, 'G:')              => 'story',
            preg_match('/^(?=.{6,}$)\p{Lu}+(?:-\p{Lu}+)*$/u', $refn) === 1 => 'paper',
            default                                   => 'note',
        };
    }

    /**
     * The records the texts of some data name as the research writes its references (`@I12@`):
     * their ids, each once, in the order they come. Whatever in the data is not a text is passed over.
     *
     * @param array<array-key,mixed> $data
     *
     * @return list<string>
     */
    public static function named(array $data): array
    {
        $ids = [];
        array_walk_recursive($data, static function (mixed $value) use (&$ids): void {
            if (is_string($value) && preg_match_all('/@([A-Za-z0-9_]+)@/', $value, $m) > 0) {
                foreach ($m[1] as $id) {
                    $ids[$id] = true;
                }
            }
        });

        return array_map(strval(...), array_keys($ids));
    }
}
