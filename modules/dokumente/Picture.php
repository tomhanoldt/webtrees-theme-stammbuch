<?php

declare(strict_types=1);

namespace Dokumente;

use Imagick;

use function finfo_file;
use function finfo_open;

/**
 * Uploaded files: what they are (from their contents, not their name) and
 * pictures made fit for the archive: turned upright, at most `long` pixels
 * on the long side, a phone's HEIC as JPEG. PDFs stay as they are.
 */
final class Picture
{
    private const array KINDS = [
        'image/jpeg'      => 'jpg',
        'image/png'       => 'png',
        'image/webp'      => 'webp',
        'image/gif'       => 'gif',
        'image/heic'      => 'heic',
        'image/heif'      => 'heic',
        'application/pdf' => 'pdf',
    ];

    /** jpg, png, webp, gif, heic or pdf; null for anything else. */
    public static function kind(string $file): string|null
    {
        $info = finfo_open(FILEINFO_MIME_TYPE);
        $mime = $info !== false ? finfo_file($info, $file) : false;

        return $mime !== false ? (self::KINDS[$mime] ?? null) : null;
    }

    /**
     * Makes the file at `$file` fit, in place; returns its kind afterwards
     * (a HEIC becomes jpg). A file that needs nothing is left untouched.
     */
    public static function fit(string $file, int $long): string|null
    {
        $kind = self::kind($file);
        if ($kind === null || $kind === 'pdf' || $kind === 'gif') {
            return $kind;
        }
        $image = new Imagick($file);
        $turned = $image->getImageOrientation() > Imagick::ORIENTATION_TOPLEFT;
        $big    = max($image->getImageWidth(), $image->getImageHeight()) > $long;
        if (!$turned && !$big && $kind !== 'heic') {
            return $kind;
        }
        if ($turned) {
            $image->autoOrient();
            $image->setImageOrientation(Imagick::ORIENTATION_TOPLEFT);
        }
        if ($big) {
            $image->thumbnailImage($image->getImageWidth() >= $image->getImageHeight() ? $long : 0, $image->getImageWidth() >= $image->getImageHeight() ? 0 : $long);
        }
        if ($kind === 'heic') {
            $image->setImageFormat('jpeg');
            $image->setImageCompressionQuality(88);
            $kind = 'jpg';
        }
        $image->writeImage($file);

        return $kind;
    }
}
