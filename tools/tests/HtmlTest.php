<?php

declare(strict_types=1);

// A page of the instance made into a page of an export. Plain PHP, run by `make test`. Made-up data only.

require __DIR__ . '/../export/Addresses.php';
require __DIR__ . '/../export/Html.php';

use Familienbuch\Export\Addresses;
use Familienbuch\Export\Html;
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
function has(string $part, string $whole): void
{
    if (!str_contains($whole, $part)) {
        throw new AssertionError('missing: ' . $part . "\nin: " . $whole);
    }
}
function hasNot(string $part, string $whole): void
{
    if (str_contains($whole, $part)) {
        throw new AssertionError('still there: ' . $part . "\nin: " . $whole);
    }
}

const BASE = 'http://export.invalid';
const TREE = BASE . '/tree/familie';

function addresses(): Addresses
{
    return new Addresses(BASE, 'familie', static fn (string $xref, string $fact): array|null => $xref === 'M4' ? ['id' => 'db70b933', 'type' => 'webp'] : null);
}
/** The body of a page with this in it, frozen. */
function frozen(string $body, array $remove = [], Addresses|null $addresses = null, array $fill = [], array $after = []): string
{
    $html = Html::freeze('<!DOCTYPE html><html lang="de"><head><title>T</title></head><body>' . $body . '</body></html>', $addresses ?? addresses(), $remove, [], $fill, $after);
    preg_match('~<body>(.*)</body>~s', $html, $m);

    return $m[1];
}

check('a page stays a page: doctype, language, head', function (): void {
    $html = Html::freeze('<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8"><title>Ä &amp; B</title></head><body><p>x</p></body></html>', addresses());
    has('<!DOCTYPE html>', $html);
    has('<html lang="de">', $html);
    has('<title>Ä &amp; B</title>', $html);
});

check('links, scripts, styles and pictures lead into the folder', function (): void {
    same('<a href="personen.html#statistik">P</a>', frozen('<a href="' . TREE . '/personen#statistik">P</a>'));
    same('<script src="../assets/aufgaben/js/view.js"></script>', frozen('<script src="' . BASE . '/module/_aufgaben_/Asset?asset=js%2Fview.js&amp;hash=1"></script>'));
    same('<img src="../bilder/M4-db70b933.klein.webp" alt="">', frozen('<img src="' . TREE . '/media-thumbnail?xref=M4&amp;w=360&amp;h=360" alt="">'));
});

check('an address outside the instance is left alone', function (): void {
    same('<a href="https://example.org/a?b=1&amp;c=2">x</a><a href="#top">y</a>', frozen('<a href="https://example.org/a?b=1&amp;c=2">x</a><a href="#top">y</a>'));
});

check('a link the export has no page for goes, its words stay', function (): void {
    same('<p>See <span class="src">the <i>register</i></span>.</p>', frozen('<p>See <a class="src" href="' . TREE . '/source/S2/Register" title="open">the <i>register</i></a>.</p>'));
});

check('a picture, style or script the export does not have is taken out', function (): void {
    same('<p></p>', frozen('<p><img src="' . TREE . '/media-thumbnail?xref=M9&amp;w=360"><script src="' . BASE . '/public/ckeditor-4.15.1-custom/ckeditor.js"></script></p>'));
    $html = Html::freeze('<!DOCTYPE html><html><head><link rel="manifest" href="' . BASE . '/webmanifest.json"><title>T</title></head><body></body></html>', addresses());
    hasNot('manifest', $html);
});

check('a form posts nowhere', function (): void {
    same('<form class="s"><input name="q"></form>', frozen('<form class="s" method="post" action="' . TREE . '/search-quick"><input name="q"></form>'));
});

check('any other attribute with an address: the path, or empty', function (): void {
    same('<div data-wt-reload-url="index.html" data-x=""></div>', frozen('<div data-wt-reload-url="' . BASE . '/" data-x="' . BASE . '/logout"></div>'));
});

check('several pictures in one attribute', function (): void {
    same(
        '<img srcset="../bilder/M4-db70b933.klein.webp 1x, ../bilder/M4-db70b933.webp 2x">',
        frozen('<img srcset="' . TREE . '/media-thumbnail?xref=M4&amp;w=360 1x, ' . TREE . '/media-thumbnail?xref=M4&amp;w=1600 2x">'),
    );
});

check('the data a page carries: addresses inside it, however deep, placeholders included', function (): void {
    $data = ['urls' => ['person' => TREE . '/stammbaum/__XREF__', 'details' => TREE . '/stammbaum-person/__XREF__', 'upload' => TREE . '/dokumente'],
        'people' => [['id' => 'I4', 'url' => TREE . '/individual/I4/Fritz-Becker', 'lat' => 52.5, 'n' => 3]], 'users' => new stdClass(), 'list' => [], 'text' => 'Ä/"<'];
    $json = json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP);
    $out  = frozen('<script id="d" type="application/json">' . $json . '</script>');
    preg_match('~<script id="d" type="application/json">(.*)</script>~s', $out, $m);
    $back = json_decode($m[1]);
    same('stammbaum.html?person=__XREF__', $back->urls->person);
    same('../daten/person-__XREF__.js', $back->urls->details);
    same('', $back->urls->upload);
    same('person-I4.html', $back->people[0]->url);
    same(52.5, $back->people[0]->lat);
    same(3, $back->people[0]->n);
    same('Ä/"<', $back->text);
    // what was an object stays one, what was a list stays one
    has('"users":{}', $m[1]);
    has('"list":[]', $m[1]);
    // and nothing in it can end the script
    hasNot('<', $m[1]);
});

check('data inside an attribute', function (): void {
    $config = htmlspecialchars(json_encode(['names' => BASE . '/module/_personen_/Names/familie', 'i18n' => ['%s of %s' => '%s von %s']]), ENT_QUOTES);
    $out    = frozen('<header data-config="' . $config . '"></header>');
    preg_match('~data-config="([^"]*)"~', $out, $m);
    $back = json_decode(html_entity_decode($m[1], ENT_QUOTES));
    same('../daten/namen.js', $back->names);
    same('%s von %s', $back->i18n->{'%s of %s'});
});

check('an address inside a longer text of the data', function (): void {
    $json = json_encode(['html' => '<a href="' . TREE . '/personen">P</a> and <a href="' . TREE . '/source/S1/x">S</a>', 'plain' => 'see ' . TREE . '/lexikon#wort now']);
    $out  = frozen('<script id="d" type="application/json">' . $json . '</script>');
    preg_match('~<script id="d" type="application/json">(.*)</script>~s', $out, $m);
    $back = json_decode($m[1]);
    same('<a href="personen.html">P</a> and <span>S</span>', $back->html);
    same('see lexikon.html#wort now', $back->plain);
});

check('data the instance answers with by itself', function (): void {
    same('{"person":{"url":"person-I4.html"},"media":[],"n":1}', Html::data('{"person":{"url":"http:\\/\\/export.invalid\\/tree\\/familie\\/individual\\/I4\\/x"},"media":[],"n":1}', addresses()));
});

check('a page of an export says that it is one', function (): void {
    has('<html lang="de" data-export="">', Html::freeze('<!DOCTYPE html><html lang="de"><head><title>T</title></head><body></body></html>', addresses(), [], ['data-export' => '']));
});

check('an element of the page is given what an export puts there', function (): void {
    same('<footer class="f"><p>made for <a href="../familie.ged">A &amp; B</a></p></footer>', frozen('<footer class="f"><div class="old">x</div></footer>', ['.old'], null, ['footer.f' => '<p>made for <a href="../familie.ged">A &amp; B</a></p>']));
});

check('a script of the export\'s own is put right after the one it builds on, and its address is turned like every other', function (): void {
    $addresses = addresses();
    $own       = '<script src="' . BASE . '/module/_stammbuch_/Asset?asset=js%2Foutline.js&amp;hash=1" data-outline="../daten/outline.js"></script>';
    same(
        '<script src="../assets/webtrees/js/webtrees.min.js"></script><script src="../assets/stammbuch/js/outline.js" data-outline="../daten/outline.js"></script><script src="../assets/aufgaben/js/view.js"></script>',
        frozen('<script src="' . BASE . '/public/js/webtrees.min.js?v=2"></script><script src="' . BASE . '/module/_aufgaben_/Asset?asset=js%2Fview.js&amp;hash=1"></script>', [], $addresses, [], ['script[src*="webtrees.min.js"]' => $own])
    );
    // the folder gets the file: it is one of the assets the pages name
    same(true, isset($addresses->assets()['assets/stammbuch/js/outline.js']));
    // a page without that script (a fragment, a page of another kind) is left as it is
    same('<p>x</p>', frozen('<p>x</p>', [], null, [], ['script[src*="webtrees.min.js"]' => $own]));
});

check('what an export does not show is taken out by its selector', function (): void {
    same('<nav><a href="index.html">Start</a></nav>', frozen('<nav><a href="' . TREE . '">Start</a><li class="menu-account"><a href="' . BASE . '/logout">Out</a></li></nav><meta name="csrf" content="abc">', ['.menu-account', 'meta[name=csrf]']));
});

check('a row is taken out by what its head cell says: the note of a research task among a person\'s notes', function (): void {
    same(
        '<table><tbody><tr class="n"><th>Geburt</th><td>a</td></tr></tbody></table>',
        frozen('<table><tbody><tr class="n"><th>Geburt</th><td>a</td></tr><tr class="n"><th> Forschungsaufgabe <span></span></th><td>Warum: x</td></tr></tbody></table>', [['tr.n', 'Forschungsaufgabe']])
    );
    // what stands after it in the list sees the page without the row: a section that is empty now goes too
    same(
        '<p>x</p>',
        frozen('<p>x</p><section id="s"><table><tbody><tr><td>all</td></tr><tr class="n"><th>Forschungsaufgabe</th><td>y</td></tr></tbody></table></section>', [['tr.n', 'Forschungsaufgabe'], 'section#s:not(:has(tr + tr))'])
    );
});

check('a dash that set apart what is taken out goes with it', function (): void {
    same('<div><a href="person-I5.html">Clara</a></div>', frozen('<div><a href="' . TREE . '/individual/I5/Clara">Clara</a> — <a class="fam" href="' . TREE . '/family/F2/x">View this family</a></div>', ['a[href*="/family/"]']));
    same('<p>a — b</p>', frozen('<p>a — b<i class="x"></i></p>', ['.x']));
});

check('the script that sets up the editor goes; any other code is left alone', function (): void {
    same('<p>x</p>', frozen('<p>x</p><script>const CKEDITOR_BASEPATH = "http:\/\/export.invalid\/public\/ckeditor\/";</script>'));
    same('<script>console.log(1)</script>', frozen('<script>console.log(1)</script>'));
});

check('code written into the page: the addresses in its texts are turned where they stand', function (): void {
    // as JSON inside the code writes them, as they are, and inside a piece of HTML in a text
    $code = 'const c = {"url":"http:\/\/export.invalid\/tree\/familie\/individual\/I5\/Clara-Frank","gone":"http:\/\/export.invalid\/tree\/familie\/family\/F2\/x",'
        . '"html":"<a href=\"http:\/\/export.invalid\/tree\/familie\/media-thumbnail?xref=M4\u0026w=100\">x<\/a>"}; go("' . TREE . '/personen#statistik");';
    same(
        '<script>const c = {"url":"person-I5.html","gone":"#","html":"<a href=\"..\/bilder\/M4-db70b933.klein.webp\">x<\/a>"}; go("personen.html#statistik");</script>',
        frozen('<script>' . $code . '</script>'),
    );
    try {
        frozen('<script>fetch("http:\/\/export.invalid\/tree\/familie\/new-thing")</script>');
        throw new AssertionError('accepted');
    } catch (UnknownAddress) {
    }
});

check('an address nobody thought of is an error, wherever it stands', function (): void {
    foreach (['<a href="' . TREE . '/new-thing">x</a>', '<script type="application/json">{"u":"' . TREE . '/new-thing"}</script>', '<p>' . TREE . '/personen</p>'] as $body) {
        try {
            frozen($body);
            throw new AssertionError('accepted: ' . $body);
        } catch (UnknownAddress) {
        }
    }
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
