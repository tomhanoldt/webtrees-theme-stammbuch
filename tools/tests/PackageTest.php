<?php

declare(strict_types=1);

// The zip of an export and its password. Plain PHP with the ZipArchive of the webtrees image, run by `make test`.

require __DIR__ . '/../export/Package.php';

use Familienbuch\Export\Package;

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

$dir = sys_get_temp_dir() . '/package-test-' . bin2hex(random_bytes(4));
mkdir("$dir/folder/seiten", 0o755, true);
file_put_contents("$dir/folder/index.html", '<p>start</p>');
file_put_contents("$dir/folder/seiten/person-I1.html", str_repeat('<p>a person</p>', 200));

check('a password is drawn at random: four groups of letters and digits that cannot be mistaken for one another', function (): void {
    $one = Package::password();
    same(1, preg_match('/^[a-km-z2-9]{4}(-[a-km-z2-9]{4}){3}$/', $one));
    same(false, $one === Package::password());
    same(0, preg_match('/[lo01]/', $one . Package::password() . Package::password()));
});

check('the zip holds the folder under its name, every file where it was', function () use ($dir): void {
    same(2, Package::zip("$dir/folder", "$dir/plain.zip", 'Stammbuch Example'));
    $zip = new ZipArchive();
    same(true, $zip->open("$dir/plain.zip"));
    $names = [];
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $names[] = $zip->getNameIndex($i);
    }
    sort($names);
    same(['Stammbuch Example/index.html', 'Stammbuch Example/seiten/person-I1.html'], $names);
    same('<p>start</p>', $zip->getFromName('Stammbuch Example/index.html'));
    // (text is packed: the pages of an export are mostly the same words)
    same(true, filesize("$dir/plain.zip") < 1500);
});

check('with a password no file can be read without it, and every file with it', function () use ($dir): void {
    Package::zip("$dir/folder", "$dir/locked.zip", 'Stammbuch Example', 'abcd-efgh-jkmn-pqrs');
    $zip = new ZipArchive();
    same(true, $zip->open("$dir/locked.zip"));
    same(false, @$zip->getFromName('Stammbuch Example/index.html'));
    $zip->setPassword('wrong-wrong-wrong');
    same(false, @$zip->getFromName('Stammbuch Example/seiten/person-I1.html'));
    $zip->setPassword('abcd-efgh-jkmn-pqrs');
    same('<p>start</p>', $zip->getFromName('Stammbuch Example/index.html'));
    same(false, str_contains((string) file_get_contents("$dir/locked.zip"), 'a person'));
});

check('a name that is not a plain name of a folder is refused', function () use ($dir): void {
    foreach (['', '../up', 'a/b', '.hidden'] as $name) {
        try {
            Package::zip("$dir/folder", "$dir/bad.zip", $name);
            throw new AssertionError('accepted: ' . $name);
        } catch (InvalidArgumentException) {
        }
    }
});

foreach (['plain.zip', 'locked.zip', 'folder/seiten/person-I1.html', 'folder/index.html'] as $file) {
    @unlink("$dir/$file");
}
rmdir("$dir/folder/seiten");
rmdir("$dir/folder");
rmdir($dir);

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
