<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Imagick;
use ImagickException;
use RuntimeException;

use function array_unique;
use function array_values;
use function basename;
use function explode;
use function is_file;
use function max;
use function min;
use function preg_match;
use function preg_match_all;
use function round;
use function unlink;

/**
 * The pictures of an export. Every picture is written once, reduced for looking at: as WebP,
 * upright, without what a camera or a scanner noted in it, never enlarged. A picture that
 * serves as evidence (it hangs at a source, or under the citation of one) keeps more of its
 * width than a photograph does, because handwriting has to stay readable; which width that is
 * the export decides (tools/export.php).
 *
 * Plain PHP with the Imagick of the webtrees image, tested on its own (tools/tests/PicturesTest.php).
 */
final class Pictures
{
    /** The small version of a picture, for a list or a card: it fits into a square of this many pixels. */
    public const int SMALL = 480;

    /** How good a reduced picture is (WebP, 0 to 100): at 80 a register page reads like the original at a seventh of its size. */
    private const int QUALITY = 80;

    /**
     * The media objects a record of a person or a family names under a citation: the facsimile
     * of the entry that is cited. A picture at the person, the family or an event itself is not
     * among them.
     *
     * @return list<string> their ids, in the order of the record
     */
    public static function cited(string $gedcom): array
    {
        $found = [];
        $under = 0; // the level of the citation we are in, 0 outside one
        foreach (explode("\n", $gedcom) as $line) {
            if (preg_match('/^(\d+) (\S+)(?: @([^@]+)@)?/', $line, $m) !== 1) {
                continue;
            }
            $level = (int) $m[1];
            if ($under > 0 && $level <= $under) {
                $under = 0;
            }
            if ($m[2] === 'SOUR' && $level > 0) {
                $under = $level;
            } elseif ($m[2] === 'OBJE' && $under > 0 && isset($m[3])) {
                $found[] = $m[3];
            }
        }

        return array_values(array_unique($found));
    }

    /**
     * Every media object a record names, wherever: for a source, all of them are evidence.
     *
     * @return list<string>
     */
    public static function named(string $gedcom): array
    {
        preg_match_all('/\n\d+ OBJE @([^@]+)@/', $gedcom, $m);

        return array_values(array_unique($m[1]));
    }

    /**
     * Writes a picture reduced: at most `$width` wide (and, when given, at most `$height` high),
     * upright, as WebP, with nothing in it but the picture.
     *
     * @throws RuntimeException when the file is no picture that can be read
     */
    public static function reduce(string $from, string $to, int $width, int $height = 0): void
    {
        try {
            // (the first page of a picture that has several)
            $picture = new Imagick($from . '[0]');
            $picture->autoOrient();
            if ($picture->getImageColorspace() === Imagick::COLORSPACE_CMYK) {
                $picture->transformImageColorspace(Imagick::COLORSPACE_SRGB);
            }
            $w = $picture->getImageWidth();
            $h = $picture->getImageHeight();
            $by = min(1, $width / $w, $height > 0 ? $height / $h : 1);
            if ($by < 1) {
                $picture->resizeImage(max(1, (int) round($w * $by)), max(1, (int) round($h * $by)), Imagick::FILTER_LANCZOS, 1);
            }
            $picture->stripImage();
            $picture->setImageFormat('webp');
            $picture->setImageCompressionQuality(self::QUALITY);
            $picture->writeImage('webp:' . $to);
            $picture->clear();
        } catch (ImagickException $error) {
            if (is_file($to)) {
                unlink($to);
            }
            throw new RuntimeException(basename($from) . ' cannot be read as a picture: ' . $error->getMessage(), 0, $error);
        }
    }
}
