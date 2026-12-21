<?php

declare(strict_types=1);

// The GEDCOM of an uploaded document and the shrinking of big pictures.
// Plain PHP with its own checks, run by `make test` in the webtrees image. Made-up data,
// pictures drawn here.

require __DIR__ . '/../UploadGedcom.php';
require __DIR__ . '/../Picture.php';

use Dokumente\Picture;
use Dokumente\UploadGedcom as U;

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
function same(mixed $expected, mixed $actual, string $what = ''): void
{
    if ($expected !== $actual) {
        throw new AssertionError(($what !== '' ? $what . ': ' : '') . 'expected: ' . var_export($expected, true) . "\nactual:   " . var_export($actual, true));
    }
}

check('key and file names: date and random letters, no family data', function (): void {
    same('20261221-ab12cd34', U::key(new DateTimeImmutable('2026-12-21 18:30'), 'ab12cd34'));
    same('uploads/20261221-ab12cd34-1.jpg', U::path('20261221-ab12cd34', 1, 'jpg'));
    same('uploads/20261221-ab12cd34-2.pdf', U::path('20261221-ab12cd34', 2, 'PDF'));
});

check('one document with two files (front and back), a title and the upload record', function (): void {
    $files = [
        ['path' => 'uploads/20261221-ab12cd34-1.jpg', 'form' => 'jpg', 'sha' => str_repeat('a', 64)],
        ['path' => 'uploads/20261221-ab12cd34-2.jpg', 'form' => 'jpg', 'sha' => str_repeat('b', 64)],
    ];
    same(
        "0 @@ OBJE\n1 FILE uploads/20261221-ab12cd34-1.jpg\n2 FORM jpg\n3 TYPE document\n2 TITL Geburtsurkunde Anna\n2 _SHA " . str_repeat('a', 64)
        . "\n1 FILE uploads/20261221-ab12cd34-2.jpg\n2 FORM jpg\n3 TYPE document\n2 TITL Geburtsurkunde Anna\n2 _SHA " . str_repeat('b', 64)
        . "\n1 _UPL 20261221-ab12cd34\n2 _WT_USER erika\n2 DATE 21 DEC 2026",
        U::media($files, 'Geburtsurkunde Anna', 'erika', '21 DEC 2026', '20261221-ab12cd34', false)
    );
});

check('nobody chosen: marked unassigned; no title: the file name', function (): void {
    $files = [['path' => 'uploads/k-1.pdf', 'form' => 'pdf', 'sha' => 'c', 'name' => 'scan 0042.pdf']];
    same(
        "0 @@ OBJE\n1 FILE uploads/k-1.pdf\n2 FORM pdf\n3 TYPE document\n2 TITL scan 0042.pdf\n2 _SHA c\n1 _UPL k\n2 _WT_USER erika\n2 DATE 21 DEC 2026\n2 _STAT unassigned",
        U::media($files, '', 'erika', '21 DEC 2026', 'k', true)
    );
});

check('text from people cannot break the GEDCOM', function (): void {
    $files = [['path' => 'uploads/k-1.jpg', 'form' => 'jpg', 'sha' => 'd']];
    $out   = U::media($files, "Brief\n1 SEX M\r\n@X@", 'erika', '21 DEC 2026', 'k', false);
    same(true, str_contains($out, "2 TITL Brief 1 SEX M @X@"), 'one line');
    same(false, str_contains($out, "\n1 SEX"));
    try {
        U::media($files, 'x', "erika\n1 SEX M", '21 DEC 2026', 'k', false);
        throw new AssertionError('no exception');
    } catch (InvalidArgumentException) {
    }
});

check('reading an upload back: key, who, when, unassigned, the files\' checksums', function (): void {
    $obje = "0 @M7@ OBJE\n1 FILE uploads/k-1.jpg\n2 FORM jpg\n2 _SHA aaa\n1 FILE uploads/k-2.jpg\n2 _SHA bbb\n1 _UPL 20261221-k\n2 _WT_USER erika\n2 DATE 21 DEC 2026\n2 _STAT unassigned\n1 NOTE x";
    same(['key' => '20261221-k', 'user' => 'erika', 'date' => '21 DEC 2026', 'unassigned' => true, 'sha' => ['aaa', 'bbb']], U::read($obje));
    same(false, U::read("0 @M8@ OBJE\n1 FILE uploads/x.jpg\n1 _UPL 20261221-x\n2 _WT_USER hans")['unassigned']);
    same(null, U::read("0 @M9@ OBJE\n1 FILE scans/old.jpg"), 'not uploaded here');
});

check('match: each upload found by its key first, by a checksum only when the key is gone', function (): void {
    $mine  = [['key' => 'k1', 'sha' => ['a1']], ['key' => 'k2', 'sha' => ['a1']], ['key' => 'k3', 'sha' => ['a3']]];
    $media = [
        'M1' => "0 @M1@ OBJE\n1 FILE uploads/k1-1.jpg\n2 _SHA a1\n1 _UPL k1",
        'M2' => "0 @M2@ OBJE\n1 FILE uploads/k2-1.jpg\n2 _SHA a1\n1 _UPL k2", // the same picture uploaded again
        'M9' => "0 @M9@ OBJE\n1 FILE fotos/grab.jpg\n2 _SHA a3",              // the research renamed it and dropped the record
    ];
    same(['k1' => 'M1', 'k2' => 'M2', 'k3' => 'M9'], U::match($mine, $media));
    same(['k1' => 'M1'], U::match([['key' => 'k1', 'sha' => []]], ['M1' => "0 @M1@ OBJE\n1 FILE scans/uploads/k1-1.jpg"]), 'the file name alone');
    same([], U::match([['key' => 'k5', 'sha' => ['x']]], $media));
});

check('the task the upload was made for gets the document', function (): void {
    same("1 _TODO Foto vom Grab\n2 _CAT photo\n2 OBJE @M5@", U::addToTask("1 _TODO Foto vom Grab\n2 _CAT photo", 'M5'));
    try {
        U::addToTask("1 BIRT\n2 DATE 1900", 'M5');
        throw new AssertionError('no exception');
    } catch (InvalidArgumentException) {
    }
});

check('Picture: a big picture shrinks to 3000 px on the long side, a small one stays', function (): void {
    $dir = sys_get_temp_dir();
    $big = new Imagick();
    $big->newImage(4000, 2000, 'white', 'png');
    $big->writeImage($dir . '/big.png');
    same('png', Picture::fit($dir . '/big.png', 3000));
    $check = new Imagick($dir . '/big.png');
    same([3000, 1500], [$check->getImageWidth(), $check->getImageHeight()]);

    $small = new Imagick();
    $small->newImage(800, 600, 'white', 'jpg');
    $small->writeImage($dir . '/small.jpg');
    $before = sha1_file($dir . '/small.jpg');
    same('jpg', Picture::fit($dir . '/small.jpg', 3000));
    same($before, sha1_file($dir . '/small.jpg'));
});

check('Picture: a picture lying on its side is turned upright', function (): void {
    $dir = sys_get_temp_dir();
    $img = new Imagick();
    $img->newImage(400, 200, 'white', 'jpg');
    $jpeg = $img->getImageBlob();
    // the EXIF block a camera writes when held upright: orientation 6 (turn right)
    $tiff = 'II*' . "\0" . pack('V', 8) . pack('v', 1) . pack('vvVvv', 0x0112, 3, 1, 6, 0) . pack('V', 0);
    $exif = 'Exif' . "\0\0" . $tiff;
    file_put_contents($dir . '/turned.jpg', substr($jpeg, 0, 2) . "\xFF\xE1" . pack('n', strlen($exif) + 2) . $exif . substr($jpeg, 2));
    same(Imagick::ORIENTATION_RIGHTTOP, (new Imagick($dir . '/turned.jpg'))->getImageOrientation(), 'the test picture');
    Picture::fit($dir . '/turned.jpg', 3000);
    $check = new Imagick($dir . '/turned.jpg');
    same([200, 400], [$check->getImageWidth(), $check->getImageHeight()]);
    same(Imagick::ORIENTATION_TOPLEFT, $check->getImageOrientation() ?: Imagick::ORIENTATION_TOPLEFT);
});

check('Picture: a phone picture (HEIC) becomes a JPEG', function (): void {
    if (!in_array('HEIC', Imagick::queryFormats(), true)) {
        return; // without HEIC support there is nothing to convert
    }
    $dir = sys_get_temp_dir();
    $img = new Imagick();
    $img->newImage(64, 48, 'white');
    try {
        $img->writeImage('heic:' . $dir . '/phone.heic');
    } catch (ImagickException) {
        echo "  (skipped: this ImageMagick reads HEIC but cannot write a test picture)\n";

        return;
    }
    same('heic', Picture::kind($dir . '/phone.heic'));
    same('jpg', Picture::fit($dir . '/phone.heic', 3000));
    same('jpg', Picture::kind($dir . '/phone.heic'));
});

check('Picture: the kind of file is read from its contents', function (): void {
    $dir = sys_get_temp_dir();
    $img = new Imagick();
    $img->newImage(10, 10, 'white');
    $img->writeImage('png:' . $dir . '/looks-like.jpg');
    same('png', Picture::kind($dir . '/looks-like.jpg'));
    file_put_contents($dir . '/doc.pdf', "%PDF-1.4\n%made up\n");
    same('pdf', Picture::kind($dir . '/doc.pdf'));
    file_put_contents($dir . '/note.txt', 'nur Text');
    same(null, Picture::kind($dir . '/note.txt'));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
