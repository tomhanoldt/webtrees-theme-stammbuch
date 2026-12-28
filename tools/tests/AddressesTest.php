<?php

declare(strict_types=1);

// Where an address of the instance leads in an export. Plain PHP, run by `make test`. Made-up data only.

require __DIR__ . '/../export/Addresses.php';

use Familienbuch\Export\Addresses;
use Familienbuch\Export\UnknownAddress;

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

const BASE = 'http://export.invalid';
const TREE = BASE . '/tree/familie';
const FACT = 'db70b933d8a49bb6e293f7a43070116f';

/** M4 is a picture with two files, M7 a document; nothing else is known. */
function addresses(): Addresses
{
    return new Addresses(BASE, 'familie', static fn (string $xref, string $fact): array|null => match (true) {
        $xref === 'M4' && ($fact === '' || $fact === FACT) => ['id' => 'db70b933', 'type' => 'webp'],
        $xref === 'M4' && $fact === 'aaaaaaaabbbb'         => ['id' => 'aaaaaaaa', 'type' => 'webp'],
        $xref === 'M7'                                     => ['id' => '11112222', 'type' => 'pdf'],
        default                                            => null,
    });
}

check('whether an address is one of the instance', function (): void {
    $a = addresses();
    same(true, $a->ours(BASE));
    same(true, $a->ours(BASE . '/tree/familie'));
    same(true, $a->ours(BASE . '?x=1'));
    same(false, $a->ours('https://example.org/tree/familie'));
    same(false, $a->ours(BASE . '.example.org/'));
    same(false, $a->ours('#top'));
    same(false, $a->ours('mailto:someone@example.org'));
});

check('the pages of the app lie side by side', function (): void {
    $a = addresses();
    same('index.html', $a->path(BASE . '/'));
    same('index.html', $a->path(BASE));
    same('index.html', $a->path(TREE));
    same('personen.html', $a->path(TREE . '/personen'));
    same('geschichten.html', $a->path(TREE . '/geschichten'));
    same('lexikon.html', $a->path(TREE . '/lexikon'));
    same('aufgaben.html', $a->path(TREE . '/aufgaben'));
});

check('what follows the path stays: the place on the page, and what a page reads from its address', function (): void {
    $a = addresses();
    same('personen.html#statistik', $a->path(TREE . '/personen#statistik'));
    same('geschichten.html?epoche=Nachkriegszeit', $a->path(TREE . '/geschichten?epoche=Nachkriegszeit'));
    same('lexikon.html#meisterbrief', $a->path(TREE . '/lexikon#meisterbrief'));
    same('aufgaben.html#mine', $a->path(TREE . '/aufgaben#mine'));
});

check('pages that are tabs of another page lead there', function (): void {
    $a = addresses();
    same('personen.html#gedenktage', $a->path(TREE . '/gedenktage'));
    same('personen.html#statistik', $a->path(TREE . '/familie-in-zahlen'));
});

check('the tree is one page for everyone: who is chosen stands in the query', function (): void {
    $a = addresses();
    same('stammbaum.html?person=I4', $a->path(TREE . '/stammbaum/I4'));
    same('stammbaum.html?person=I4&geschichte=ein-lehrerhaus', $a->path(TREE . '/stammbaum/I4?geschichte=ein-lehrerhaus'));
    same('stammbaum.html?person=__XREF__', $a->path(TREE . '/stammbaum/__XREF__'));
    same('stammbaum.html?person=I4&ansicht=zeit#x', $a->path(TREE . '/stammbaum/I4?ansicht=zeit#x'));
});

check('a person, a story and a task have a page each', function (): void {
    $a = addresses();
    same('person-I33.html', $a->path(TREE . '/individual/I33/August-Frank'));
    same('person-I33.html#tab-facts', $a->path(TREE . '/individual/I33/August-Frank#tab-facts'));
    same('person-I33.html', $a->path(TREE . '/individual/I33'));
    same('geschichte-ein-lehrerhaus.html', $a->path(TREE . '/geschichten/ein-lehrerhaus'));
    same('geschichte-__KEY__.html', $a->path(TREE . '/geschichten/__KEY__'));
    same('aufgabe-I4-0f3a9c.html', $a->path(TREE . '/aufgaben/I4/0f3a9c'));
    same('aufgabe-__XREF__-__TASK__.html', $a->path(TREE . '/aufgaben/__XREF__/__TASK__'));
});

check('a story in another language is a page of its own', function (): void {
    $a = addresses();
    same('geschichte-der-brief.en.html', $a->path(TREE . '/geschichten/der-brief?sprache=en'));
    same('geschichte-der-brief.es.html#karte', $a->path(TREE . '/geschichten/der-brief?sprache=es#karte'));
});

check('what a page fetched is a file that hands its content over', function (): void {
    $a = addresses();
    same('../daten/person-I4.js', $a->path(TREE . '/stammbaum-person/I4'));
    same('../daten/person-__XREF__.js', $a->path(TREE . '/stammbaum-person/__XREF__'));
    same('../daten/geschichte-ein-lehrerhaus.js', $a->path(TREE . '/geschichten/ein-lehrerhaus/text'));
    same('../daten/geschichte-__KEY__.js', $a->path(TREE . '/geschichten/__KEY__/text'));
    same('../daten/namen.js', $a->path(BASE . '/module/_personen_/Names/familie'));
});

check('styles, scripts and images of the modules and of webtrees', function (): void {
    $a = addresses();
    same('../assets/aufgaben/js/view.js', $a->path(BASE . '/module/_aufgaben_/Asset?asset=js%2Fview.js&hash=1797939792'));
    same('../assets/stammbuch/css/theme.css', $a->path(BASE . '/module/_stammbuch_/Asset?asset=css/theme.css&hash=1'));
    same('../assets/webtrees/css/vendor.min.css', $a->path(BASE . '/public/css/vendor.min.css?v=2.2.6'));
    same('../assets/webtrees/js/webtrees.min.js', $a->path(BASE . '/public/js/webtrees.min.js?v=2.2.6'));
    same('../assets/webtrees/favicon-32.png', $a->path(BASE . '/public/favicon-32.png?v=2.2.6'));
    same([
        'assets/aufgaben/js/view.js'            => ['module' => '_aufgaben_', 'file' => 'js/view.js'],
        'assets/stammbuch/css/theme.css'        => ['module' => '_stammbuch_', 'file' => 'css/theme.css'],
        'assets/webtrees/css/vendor.min.css'    => ['public' => 'css/vendor.min.css'],
        'assets/webtrees/js/webtrees.min.js'    => ['public' => 'js/webtrees.min.js'],
        'assets/webtrees/favicon-32.png'        => ['public' => 'favicon-32.png'],
    ], $a->assets());
});

check('an asset that would leave its folder is refused', function (): void {
    $a = addresses();
    foreach ([BASE . '/module/_aufgaben_/Asset?asset=..%2F..%2Fconfig.ini.php', BASE . '/public/../data/config.ini.php', BASE . '/module/_aufgaben_/Asset'] as $address) {
        try {
            $a->path($address);
            throw new AssertionError('accepted: ' . $address);
        } catch (UnknownAddress) {
        }
    }
});

check('pictures: the reduced one, a small one for lists, a document as it is', function (): void {
    $a = addresses();
    same('../bilder/M4-db70b933.webp', $a->path(TREE . '/media-download?xref=M4&fact_id=' . FACT . '&disposition=inline&mark=0'));
    same('../bilder/M4-db70b933.webp', $a->path(TREE . '/media-thumbnail?xref=M4&fact_id=' . FACT . '&w=1600&h=1600&fit=contain&mark=0&s=abc'));
    same('../bilder/M4-db70b933.klein.webp', $a->path(TREE . '/media-thumbnail?xref=M4&fact_id=' . FACT . '&w=360&h=360&fit=contain&mark=0&s=abc'));
    same('../bilder/M4-db70b933.webp', $a->path(TREE . '/media-download?xref=M4'));
    same('../bilder/M4-aaaaaaaa.webp', $a->path(TREE . '/media-download?xref=M4&fact_id=aaaaaaaabbbb'));
    same('../bilder/M7-11112222.pdf', $a->path(TREE . '/media-download?xref=M7&fact_id=1111222233334444'));
    same(null, $a->path(TREE . '/media-thumbnail?xref=M7&fact_id=1111222233334444&w=360&h=360'));
    same(null, $a->path(TREE . '/media-download?xref=M99'));
    same([
        'bilder/M4-db70b933.webp'       => ['xref' => 'M4', 'fact' => FACT, 'small' => false],
        'bilder/M4-db70b933.klein.webp' => ['xref' => 'M4', 'fact' => FACT, 'small' => true],
        'bilder/M4-aaaaaaaa.webp'       => ['xref' => 'M4', 'fact' => 'aaaaaaaabbbb', 'small' => false],
        'bilder/M7-11112222.pdf'        => ['xref' => 'M7', 'fact' => '1111222233334444', 'small' => false],
    ], $a->media());
});

check('the pictures of the stories', function (): void {
    $a = addresses();
    same('../bilder/geschichten/brief-1926.webp', $a->path(TREE . '/geschichten-bild?pfad=bilder%2Fbrief-1926.png'));
    same('../bilder/geschichten/alben/foto.webp', $a->path(TREE . '/geschichten-bild?pfad=bilder/alben/foto.JPG'));
    same('../bilder/geschichten/urkunde.pdf', $a->path(TREE . '/geschichten-bild?pfad=bilder/urkunde.pdf'));
    same([
        'bilder/geschichten/brief-1926.webp' => 'bilder/brief-1926.png',
        'bilder/geschichten/alben/foto.webp' => 'bilder/alben/foto.JPG',
        'bilder/geschichten/urkunde.pdf'     => 'bilder/urkunde.pdf',
    ], $a->storyPictures());
    try {
        $a->path(TREE . '/geschichten-bild?pfad=bilder/../../config.ini.php');
        throw new AssertionError('accepted a path that leaves the folder');
    } catch (UnknownAddress) {
    }
});

check('what an export does not have is gone', function (): void {
    $a = addresses();
    foreach ([
        BASE . '/logout', BASE . '/login', BASE . '/login?url=x', BASE . '/my-account/familie', BASE . '/my-account/familie#language',
        BASE . '/module/privacy-policy/Page/familie', BASE . '/webmanifest.json', BASE . '/browserconfig.xml', BASE . '/apple-touch-icon.png',
        BASE . '/public/ckeditor-4.15.1-custom/', BASE . '/public/ckeditor-4.15.1-custom/ckeditor.js',
        TREE . '/message-compose?to=someone&url=http%3A%2F%2Fexport.invalid%2Ftree%2Ffamilie', TREE . '/search-quick', TREE . '/dokumente',
        TREE . '/source/S2/Civil-register', TREE . '/media/M4/A-picture', TREE . '/note/N1/A-note', TREE . '/family/F1/A-family',
        TREE . '/repository/R1/An-archive', TREE . '/place-list?place_id=3', TREE . '/place-list/27565',
        TREE . '/calendar/day?cal=%40%23DGREGORIAN%40&year=1984&month=DEC&day=19', TREE . '/calendar/year?year=1984', TREE . '/anniversary-ics/I4/0357b5fcf753',
    ] as $address) {
        same(null, $a->path($address));
    }
});

check('an address of the instance that nobody thought of is an error, with the address', function (): void {
    $a = addresses();
    foreach ([TREE . '/something-new', BASE . '/tree/another-tree', BASE . '/module/_aufgaben_/Take/familie', BASE . '/admin'] as $address) {
        try {
            $a->path($address);
            throw new AssertionError('accepted: ' . $address);
        } catch (UnknownAddress $e) {
            same(true, str_contains($e->getMessage(), $address));
        }
    }
});

check('an address that is not of the instance is not asked about', function (): void {
    try {
        addresses()->path('https://example.org/');
        throw new AssertionError('accepted');
    } catch (InvalidArgumentException) {
    }
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
