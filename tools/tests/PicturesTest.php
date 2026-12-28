<?php

declare(strict_types=1);

// The pictures of an export: which are evidence, and how one is reduced. Plain PHP with the
// Imagick of the webtrees image, run by `make test`. The pictures are drawn here, none is real.

require __DIR__ . '/../export/Pictures.php';

use Familienbuch\Export\Pictures;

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

$dir = sys_get_temp_dir() . '/pictures-test-' . bin2hex(random_bytes(4));
mkdir($dir);

/** A picture of two halves, left red and right blue, so one sees which way up it is. */
function drawn(string $file, int $width, int $height, string $format, int $orientation = 0): void
{
    $picture = new Imagick();
    $picture->newImage($width, $height, 'red');
    $half = new ImagickDraw();
    $half->setFillColor('blue');
    $half->rectangle($width / 2, 0, $width, $height);
    $picture->drawImage($half);
    $picture->setImageFormat($format);
    if ($orientation !== 0) {
        $picture->setImageOrientation($orientation);
    }
    $picture->setImageProperty('comment', 'taken by someone at some place');
    $picture->writeImage($file);
}

check('pictures under a citation are evidence, pictures at a person or an event are not', function (): void {
    $record = "0 @I1@ INDI\n1 NAME A /B/\n1 OBJE @M1@\n1 BIRT\n2 DATE 1900\n2 OBJE @M2@\n2 SOUR @S1@\n3 PAGE p. 4\n3 OBJE @M3@\n3 DATA\n4 TEXT x\n3 OBJE @M4@\n2 NOTE n\n1 SOUR @S2@\n2 OBJE @M5@\n1 OBJE @M6@\n1 DEAT\n2 SOUR @S3@\n2 OBJE @M7@";
    same(['M3', 'M4', 'M5'], Pictures::cited($record));
    same([], Pictures::cited("0 @I2@ INDI\n1 OBJE @M1@"));
});

check('every picture at a source itself is evidence', function (): void {
    same(['M1', 'M2'], Pictures::named("0 @S1@ SOUR\n1 TITL Register\n1 OBJE @M1@\n1 NOTE x\n1 OBJE @M2@"));
});

check('a wide picture becomes a WebP of the width asked for, a narrow one keeps its size', function () use ($dir): void {
    drawn("$dir/wide.png", 3000, 2000, 'png');
    Pictures::reduce("$dir/wide.png", "$dir/wide.webp", 1600);
    $made = new Imagick("$dir/wide.webp");
    same('WEBP', $made->getImageFormat());
    same([1600, 1067], [$made->getImageWidth(), $made->getImageHeight()]);

    drawn("$dir/narrow.jpg", 800, 600, 'jpeg');
    Pictures::reduce("$dir/narrow.jpg", "$dir/narrow.webp", 1600);
    $made = new Imagick("$dir/narrow.webp");
    same([800, 600], [$made->getImageWidth(), $made->getImageHeight()]);
});

check('a tall picture is as wide as asked for at most, whatever its height', function () use ($dir): void {
    drawn("$dir/tall.png", 2000, 5000, 'png');
    Pictures::reduce("$dir/tall.png", "$dir/tall.webp", 1024);
    $made = new Imagick("$dir/tall.webp");
    same([1024, 2560], [$made->getImageWidth(), $made->getImageHeight()]);
});

check('a small one fits into a square, either way', function () use ($dir): void {
    Pictures::reduce("$dir/tall.png", "$dir/tall.klein.webp", 480, 480);
    $made = new Imagick("$dir/tall.klein.webp");
    same([192, 480], [$made->getImageWidth(), $made->getImageHeight()]);
});

check('a picture that says it lies on its side is turned upright, and says nothing afterwards', function () use ($dir): void {
    // (as a camera held upright writes it: the picture turned to the left, with a note to turn it right.
    // As a PNG: the Imagick of the image writes that note into a PNG or a TIFF, not into a JPEG it draws
    // itself; turning is one step for every kind of picture)
    drawn("$dir/turned.png", 600, 400, 'png', Imagick::ORIENTATION_RIGHTTOP);
    Pictures::reduce("$dir/turned.png", "$dir/turned.webp", 1600);
    $made = new Imagick("$dir/turned.webp");
    same([400, 600], [$made->getImageWidth(), $made->getImageHeight()]);
    $top    = $made->getImagePixelColor(200, 100)->getColor();
    $bottom = $made->getImagePixelColor(200, 500)->getColor();
    same(true, $top['r'] > 200 && $top['b'] < 60);
    same(true, $bottom['b'] > 200 && $bottom['r'] < 60);
});

check('nothing about the picture comes along: no comment, no camera, no place', function () use ($dir): void {
    Pictures::reduce("$dir/wide.png", "$dir/bare.webp", 1024);
    $made = new Imagick("$dir/bare.webp");
    same([], $made->getImageProfiles('*', false));
    same(false, str_contains((string) file_get_contents("$dir/bare.webp"), 'taken by someone'));
    same(false, str_contains((string) file_get_contents("$dir/bare.webp"), 'EXIF'));
});

check('what is not a picture cannot be reduced, and says so', function () use ($dir): void {
    file_put_contents("$dir/text.png", 'not a picture');
    try {
        Pictures::reduce("$dir/text.png", "$dir/text.webp", 1024);
        throw new AssertionError('accepted');
    } catch (RuntimeException $e) {
        same(true, str_contains($e->getMessage(), 'text.png'));
    }
    same(false, is_file("$dir/text.webp"));
});

array_map(unlink(...), glob("$dir/*") ?: []);
rmdir($dir);

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
