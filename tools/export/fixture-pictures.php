<?php

/**
 * For `make export-test`: the files of the media objects of the made-up family
 * (docs/screenshots/demo-gedcom.js pictures), drawn into the folder given. Nothing here is real:
 * a picture is a plain colour with a darker half, larger than an export keeps it, with a comment
 * as a camera writes one; the document is the smallest PDF there is.
 *
 *   php fixture-pictures.php <the instance's media folder>
 */

declare(strict_types=1);

$dir = rtrim($argv[1] ?? '', '/');
if ($dir === '' || !is_dir($dir)) {
    fwrite(STDERR, "usage: fixture-pictures.php <folder>\n");
    exit(2);
}

foreach ([
    'fritz-im-garten.jpg'         => [2400, 1600, 'jpeg', 'seagreen'],
    'taufregister-blatt-4.png'    => [3000, 2000, 'png', 'wheat'],
    'konrad-in-der-werkstatt.jpg' => [2400, 1600, 'jpeg', 'slategray'],
    'das-register.png'            => [2000, 3000, 'png', 'linen'],
] as $file => [$width, $height, $format, $colour]) {
    $picture = new Imagick();
    $picture->newImage($width, $height, $colour);
    $half = new ImagickDraw();
    $half->setFillColor('rgba(0, 0, 0, 0.35)');
    $half->rectangle($width / 2, 0, $width, $height);
    $picture->drawImage($half);
    $picture->setImageFormat($format);
    $picture->setImageProperty('comment', 'KAMERAVERMERK');
    $picture->writeImage($dir . '/' . $file);
}

file_put_contents($dir . '/zeugnis.pdf', "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n"
    . "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
