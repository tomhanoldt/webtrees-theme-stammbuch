<?php

declare(strict_types=1);

namespace Aufgaben;

use DateTimeInterface;
use InvalidArgumentException;

use function array_filter;
use function array_map;
use function array_slice;
use function array_values;
use function count;
use function explode;
use function implode;
use function in_array;
use function is_string;
use function preg_match;
use function preg_split;
use function str_starts_with;
use function strtoupper;

/**
 * The GEDCOM each action on a research task writes: the task (one fact,
 * "1 _TODO …" with its level-2 lines) in, the changed task out. Plain text,
 * no webtrees, so it can be tested on its own; the module hands the result to
 * webtrees' updateFact(), which keeps it a pending change (a suggestion).
 *
 * Tags (docs/operations.md, "Aufgaben"): webtrees' _WT_USER; GEDCOM-L's
 * STAT (open | completed), _CDATE (completed on) and DATA (the result); our
 * own _SENT (sent on), _FAIL (not possible, why), _WAY (which alternative) and
 * _UPDT (the day of the last action, whichever it was: so a task says since
 * when it stands as it does, also one that was only taken over).
 * Whoever acts has the task afterwards (_WT_USER).
 */
final class TaskChanges
{
    private const array FINISHED = ['_CDATE', 'DATA', '_FAIL', '_WAY'];

    public static function take(string $task, string $user, string $date): string
    {
        return self::stamp(self::write(self::blocks($task), ['_WT_USER' => self::user($user), 'STAT' => 'open']), $date);
    }

    public static function release(string $task, string $date): string
    {
        return self::stamp(self::write(self::without(self::blocks($task), ['_WT_USER', '_SENT']), ['STAT' => 'open']), $date);
    }

    public static function sent(string $task, string $user, string $date): string
    {
        return self::stamp(self::write(self::blocks($task), ['_WT_USER' => self::user($user), 'STAT' => 'open', '_SENT' => $date]), $date);
    }

    /**
     * @param int          $way   0: the main way, n: alternative n
     * @param list<string> $media media objects with the answer (xrefs)
     */
    public static function done(string $task, string $user, string $result, int $way, string $date, array $media): string
    {
        $blocks = self::without(self::blocks($task), ['_FAIL', '_WAY']);
        $blocks = self::blocks(self::write($blocks, ['_WT_USER' => self::user($user), 'STAT' => 'completed', '_CDATE' => $date, 'DATA' => $result]));
        if ($way > 0) {
            $blocks[] = '2 _WAY ' . $way;
        }

        return self::stamp(self::withMedia($blocks, $media), $date);
    }

    public static function fail(string $task, string $user, string $reason, string $date): string
    {
        $blocks = self::without(self::blocks($task), ['DATA', '_WAY']);

        return self::stamp(self::write($blocks, ['_WT_USER' => self::user($user), 'STAT' => 'completed', '_CDATE' => $date, '_FAIL' => $reason]), $date);
    }

    public static function reopen(string $task, string $date): string
    {
        return self::stamp(self::write(self::without(self::blocks($task), ['_WT_USER', '_SENT', ...self::FINISHED]), ['STAT' => 'open']), $date);
    }

    /** The day of this action (as GEDCOM writes a day: 21 DEC 2026), noted in the task. */
    private static function stamp(string $task, string $date): string
    {
        if (preg_match('/^\d{1,2} [A-Z]{3} \d{4}$/', $date) !== 1) {
            throw new InvalidArgumentException('Not a day');
        }

        return self::write($task, ['_UPDT' => $date]);
    }

    public static function gedcomDate(DateTimeInterface $date): string
    {
        return $date->format('j') . ' ' . strtoupper($date->format('M')) . ' ' . $date->format('Y');
    }

    /**
     * The task as blocks: the first line, then one block per level-2 line
     * with its deeper lines.
     *
     * @return list<string>
     */
    private static function blocks(string $task): array
    {
        if (preg_match('/^1 _TODO\b/', $task) !== 1) {
            throw new InvalidArgumentException('Not a research task');
        }
        $blocks = [];
        foreach (explode("\n", $task) as $line) {
            if ($blocks === [] || str_starts_with($line, '2 ')) {
                $blocks[] = $line;
            } else {
                $blocks[count($blocks) - 1] .= "\n" . $line;
            }
        }

        return $blocks;
    }

    private static function tagOf(string $block): string
    {
        return preg_match('/^2 (\S+)/', $block, $m) === 1 ? $m[1] : '';
    }

    /**
     * @param list<string> $blocks
     * @param list<string> $tags
     *
     * @return list<string>
     */
    private static function without(array $blocks, array $tags): array
    {
        return array_values(array_filter($blocks, static fn (string $b): bool => !in_array(self::tagOf($b), $tags, true)));
    }

    /**
     * Sets each tag: in place when the task has it, else at the end.
     *
     * @param list<string>|string  $blocks
     * @param array<string,string> $values
     */
    private static function write(array|string $blocks, array $values): string
    {
        $blocks = is_string($blocks) ? self::blocks($blocks) : $blocks;
        foreach ($values as $tag => $value) {
            $line = self::line($tag, $value);
            $at   = null;
            foreach ($blocks as $i => $block) {
                if (self::tagOf($block) === $tag) {
                    $at = $i;
                    break;
                }
            }
            if ($at === null) {
                $blocks[] = $line;
            } else {
                $blocks[$at] = $line;
            }
        }

        return implode("\n", $blocks);
    }

    /**
     * @param list<string> $blocks
     * @param list<string> $media
     */
    private static function withMedia(array $blocks, array $media): string
    {
        foreach ($media as $xref) {
            if (preg_match('/^[A-Za-z0-9_.-]+$/', $xref) !== 1) {
                throw new InvalidArgumentException('Not a media xref');
            }
            $blocks[] = '2 OBJE @' . $xref . '@';
        }

        return implode("\n", $blocks);
    }

    /** A value over several lines: one CONT per further line; nothing can start a new tag. */
    private static function line(string $tag, string $value): string
    {
        $lines = array_map(
            static fn (string $l): string => str_starts_with($l, '@') ? '@' . $l : $l,
            preg_split('/\r\n|\r|\n/', $value) ?: ['']
        );
        $out = '2 ' . $tag . ($lines[0] !== '' ? ' ' . $lines[0] : '');
        foreach (array_slice($lines, 1) as $l) {
            $out .= "\n3 CONT" . ($l !== '' ? ' ' . $l : '');
        }

        return $out;
    }

    private static function user(string $user): string
    {
        if (preg_match('/^[^\s@][^\r\n]*$/u', $user) !== 1) {
            throw new InvalidArgumentException('Not a user name');
        }

        return $user;
    }
}
