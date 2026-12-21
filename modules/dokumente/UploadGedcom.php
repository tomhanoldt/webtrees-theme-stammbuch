<?php

declare(strict_types=1);

namespace Dokumente;

use DateTimeInterface;
use InvalidArgumentException;

use function array_intersect;
use function implode;
use function preg_match;
use function preg_match_all;
use function preg_replace;
use function str_contains;
use function str_starts_with;
use function strtolower;
use function trim;

/**
 * The GEDCOM of an uploaded document (docs/operations.md, "Dokumente"): one
 * media object (OBJE) per document, one FILE per page or side, and the
 * upload record `1 _UPL <key>` that finds it again after every import
 * (who, when, unassigned). Plain text, tested on its own; the module hands
 * it to webtrees, which keeps it a pending change.
 */
final class UploadGedcom
{
    /** The upload's key: the day and random letters (also the files' names). */
    public static function key(DateTimeInterface $now, string $random): string
    {
        return $now->format('Ymd') . '-' . $random;
    }

    /** Where file n of an upload lies, inside the tree's media folder. */
    public static function path(string $key, int $n, string $ext): string
    {
        return 'uploads/' . $key . '-' . $n . '.' . strtolower($ext);
    }

    /**
     * @param list<array{path: string, form: string, sha: string, name?: string}> $files
     */
    public static function media(array $files, string $title, string $user, string $date, string $key, bool $unassigned): string
    {
        if (preg_match('/^[^\s@][^\r\n]*$/u', $user) !== 1) {
            throw new InvalidArgumentException('Not a user name');
        }
        $lines = ['0 @@ OBJE'];
        foreach ($files as $file) {
            $lines[] = '1 FILE ' . $file['path'];
            $lines[] = '2 FORM ' . $file['form'];
            $lines[] = '3 TYPE document';
            $lines[] = '2 TITL ' . self::oneLine($title !== '' ? $title : ($file['name'] ?? $file['path']));
            $lines[] = '2 _SHA ' . $file['sha'];
        }
        $lines[] = '1 _UPL ' . $key;
        $lines[] = '2 _WT_USER ' . $user;
        $lines[] = '2 DATE ' . $date;
        if ($unassigned) {
            $lines[] = '2 _STAT unassigned';
        }

        return implode("\n", $lines);
    }

    /**
     * The upload record of a media object, or null for one not uploaded here.
     *
     * @return array{key: string, user: string, date: string, unassigned: bool, sha: list<string>}|null
     */
    public static function read(string $obje): array|null
    {
        if (preg_match('/\n1 _UPL ([^\n]*)((?:\n[2-9] [^\n]*)*)/', $obje, $m) !== 1) {
            return null;
        }
        $sub = static fn (string $tag): string => preg_match('/\n2 ' . $tag . ' ([^\n]*)/', $m[2], $v) === 1 ? trim($v[1]) : '';
        preg_match_all('/\n2 _SHA ([0-9a-f]+)/', $obje, $sha);

        return [
            'key'        => trim($m[1]),
            'user'       => $sub('_WT_USER'),
            'date'       => $sub('DATE'),
            'unassigned' => $sub('_STAT') === 'unassigned',
            'sha'        => $sha[1],
        ];
    }

    /**
     * Which media object each of a member's uploads is now: by its key (the
     * upload record or the file name) first, and only for uploads not found
     * that way by a file's checksum (the research may rename a file); each
     * media object belongs to one upload.
     *
     * @param list<array{key: string, sha?: list<string>}> $mine
     * @param array<string,string>                         $media xref => GEDCOM
     *
     * @return array<string,string> key => xref
     */
    public static function match(array $mine, array $media): array
    {
        $found = [];
        $used  = [];
        foreach ($mine as $u) {
            foreach ($media as $xref => $gedcom) {
                $read = self::read($gedcom);
                if (!isset($used[$xref]) && ($read !== null && $read['key'] === $u['key'] || str_contains($gedcom, 'uploads/' . $u['key'] . '-'))) {
                    $found[$u['key']] = (string) $xref;
                    $used[$xref]      = true;
                    break;
                }
            }
        }
        foreach ($mine as $u) {
            if (isset($found[$u['key']]) || ($u['sha'] ?? []) === []) {
                continue;
            }
            foreach ($media as $xref => $gedcom) {
                preg_match_all('/\n2 _SHA ([0-9a-f]+)/', $gedcom, $sha);
                if (!isset($used[$xref]) && array_intersect($sha[1], $u['sha']) !== []) {
                    $found[$u['key']] = (string) $xref;
                    $used[$xref]      = true;
                    break;
                }
            }
        }

        return $found;
    }

    /** The task (one "1 _TODO" fact) gets the document. */
    public static function addToTask(string $task, string $xref): string
    {
        if (preg_match('/^1 _TODO\b/', $task) !== 1 || preg_match('/^[A-Za-z0-9_.-]+$/', $xref) !== 1) {
            throw new InvalidArgumentException('Not a research task or not a media xref');
        }

        return $task . "\n2 OBJE @" . $xref . '@';
    }

    // one line, and nothing that reads as a GEDCOM pointer at its start
    private static function oneLine(string $text): string
    {
        $text = trim((string) preg_replace('/\s+/u', ' ', $text));

        return str_starts_with($text, '@') ? '@' . $text : $text;
    }
}
