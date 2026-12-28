<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use FilesystemIterator;
use InvalidArgumentException;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use RuntimeException;
use ZipArchive;

use function implode;
use function preg_match;
use function random_int;
use function str_contains;
use function strlen;
use function substr;

/**
 * An export as one file to pass on: a zip that holds the folder, and, when asked for, a
 * password on it.
 *
 * The password is the simple kind every system opens by a double click (the zip format's own,
 * not AES, which macOS does not open without a helper): it keeps the file from whoever comes
 * across it, not from someone who sets out to break it. It is drawn here at random; nobody
 * chooses it. Plain PHP with the ZipArchive of the webtrees image, tested on its own
 * (tools/tests/PackageTest.php).
 */
final class Package
{
    /** Letters and digits that are not mistaken for one another when read off a screen or a note. */
    private const string SIGNS = 'abcdefghijkmnpqrstuvwxyz23456789';

    /** Four groups of four signs: 80 bits. */
    public static function password(): string
    {
        $groups = [];
        for ($g = 0; $g < 4; $g++) {
            $group = '';
            for ($i = 0; $i < 4; $i++) {
                $group .= self::SIGNS[random_int(0, strlen(self::SIGNS) - 1)];
            }
            $groups[] = $group;
        }

        return implode('-', $groups);
    }

    /**
     * Packs a folder into a zip, under `$name` as the one folder the zip holds.
     *
     * @return int how many files it holds
     */
    public static function zip(string $folder, string $file, string $name, string|null $password = null): int
    {
        if ($name === '' || $name[0] === '.' || preg_match('~[/\\\\\x00-\x1f]~', $name) === 1) {
            throw new InvalidArgumentException('not a name for a folder: ' . $name);
        }
        $zip = new ZipArchive();
        if ($zip->open($file, ZipArchive::CREATE | ZipArchive::EXCL) !== true) {
            throw new RuntimeException('cannot make ' . $file);
        }
        $count = 0;
        $all   = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($folder, FilesystemIterator::SKIP_DOTS));
        foreach ($all as $entry) {
            if (!$entry->isFile()) {
                continue;
            }
            $inside = $name . '/' . substr($entry->getPathname(), strlen($folder) + 1);
            // (a picture is packed already: packing it again costs time and gains nothing)
            if (!$zip->addFile($entry->getPathname(), $inside) || str_contains($inside, '.webp') && !$zip->setCompressionName($inside, ZipArchive::CM_STORE)) {
                throw new RuntimeException('cannot pack ' . $inside);
            }
            if ($password !== null && !$zip->setEncryptionName($inside, ZipArchive::EM_TRAD_PKWARE, $password)) {
                throw new RuntimeException('cannot lock ' . $inside);
            }
            $count++;
        }
        if (!$zip->close()) {
            throw new RuntimeException('cannot write ' . $file);
        }

        return $count;
    }
}
