<?php

declare(strict_types=1);

// Which stories a member sees, and what of their text reaches the page. Plain PHP with
// assert, run by `make test` in the webtrees image (no extra dependencies). Made-up data only.

require __DIR__ . '/../../stammbaum/Video.php';
require __DIR__ . '/../Stories.php';
require __DIR__ . '/../StoryHtml.php';
require __DIR__ . '/../LanguageFlag.php';

use Geschichten\LanguageFlag;
use Geschichten\Stories;
use Geschichten\StoryHtml;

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
        throw new AssertionError("expected:\n" . var_export($expected, true) . "\nactual:\n" . var_export($actual, true));
    }
}

$story = static fn (array $extra = []): array => $extra + [
    'schluessel' => 'die-muehle', 'titel' => 'Die Mühle am Bach', 'untertitel' => 'Ein Kauf im März', 'art' => 'szene',
    'warum' => ['WENDE'], 'grundlage' => 'gemischt', 'erinnert_von' => ['S80'], 'herkunft' => 'So erzählt es Anna.', 'gewicht' => 2,
    'personen' => [['id' => 'I21', 'rolle' => 'haupt'], ['id' => 'I22', 'rolle' => 'neben'], ['id' => 'I25', 'rolle' => 'genannt']],
    'kanten' => ['I21>I16', 'I21=I22'], 'familien' => ['F10'], 'linien' => ['Becker'],
    'orte' => [['ort' => 'eichental', 'name' => 'Eichental', 'land' => 'Nordland', 'region' => 'Talkreis', 'jahr' => 1902, 'text' => 'Die Mühle.', 'lat' => 51.93, 'lon' => 11.74]],
    'zeit' => ['von' => '1902-03', 'bis' => '1910', 'von_jahr' => 1902, 'bis_jahr' => 1910], 'epochen' => ['Kaiserreich'],
    'belege' => ['K86', 'S7'], 'bild' => ['datei' => 'bilder/brief.png', 'text' => 'Der Brief.'],
    'kurz' => 'Paul kauft die Mühle.', 'woerter' => 850, 'status' => 'fertig', 'stand' => 'abc1234', 'text' => 'texte/die-muehle.html',
];
$everyone = ['I16' => true, 'I21' => true, 'I22' => true, 'I25' => true];
$keys     = static fn (array $heads): array => array_column($heads, 'schluessel');

check('heads: a story as the pages get it, without the working fields', function () use ($story, $everyone): void {
    $head = Stories::heads([$story()], $everyone, false)[0];
    same('die-muehle', $head['schluessel']);
    same(['von_jahr' => 1902, 'bis_jahr' => 1910], $head['zeit']);
    same(['datei' => 'bilder/brief.png', 'text' => 'Der Brief.'], $head['bild']);
    same([['ort' => 'eichental', 'name' => 'Eichental', 'land' => 'Nordland', 'region' => 'Talkreis', 'jahr' => 1902, 'text' => 'Die Mühle.', 'lat' => 51.93, 'lon' => 11.74]], $head['orte']);
    same(false, isset($head['warum']), 'why a story was chosen is the research repo\'s business');
    same(false, isset($head['text']), 'the path of the text is not for the browser');
});

check('heads: members read finished stories, managers see drafts and outdated ones too', function () use ($story, $everyone, $keys): void {
    $raw = [$story(), $story(['schluessel' => 'der-entwurf', 'status' => 'entwurf']), $story(['schluessel' => 'von-gestern', 'status' => 'veraltet'])];
    same(['die-muehle'], $keys(Stories::heads($raw, $everyone, false)));
    same(['die-muehle', 'der-entwurf', 'von-gestern'], $keys(Stories::heads($raw, $everyone, true)));
});

check('heads: a story about someone the member may not see is not there at all', function () use ($story, $everyone, $keys): void {
    $without = $everyone;
    unset($without['I21']);
    same([], $keys(Stories::heads([$story()], $without, false)), 'the main person is protected');
    same([], $keys(Stories::heads([$story()], $without, true)), 'for managers too: the tree decides, not the role');
});

check('heads: protected people who are only mentioned are left out, with the links that lead to protected people', function () use ($story, $everyone): void {
    $without = $everyone;
    unset($without['I25'], $without['I16']);
    $head = Stories::heads([$story()], $without, false)[0];
    same([['id' => 'I21', 'rolle' => 'haupt'], ['id' => 'I22', 'rolle' => 'neben']], $head['personen']);
    same(['I21=I22'], $head['kanten']);
});

check('heads: a story with someone beside the main person whom the member may not see is not there either', function () use ($story, $everyone, $keys): void {
    $without = $everyone;
    unset($without['I22']);
    same([], $keys(Stories::heads([$story()], $without, false)), 'I22 is "neben": part of what the story tells');
    unset($everyone['I25']);
    same(['die-muehle'], $keys(Stories::heads([$story()], $everyone, false)), 'someone only mentioned is left out, the story stays');
});

check('heads: a person entry that cannot be read counts as someone the member may not see', function () use ($story, $everyone, $keys): void {
    same([], $keys(Stories::heads([$story(['personen' => [['id' => 'I21', 'rolle' => 'Haupt']]])], $everyone, false)), 'a role that is none');
    same([], $keys(Stories::heads([$story(['personen' => [['id' => 21, 'rolle' => 'haupt']]])], $everyone, false)), 'an id that is none');
    same([], $keys(Stories::heads([$story(['personen' => ['I21']])], $everyone, false)), 'no entry at all');
});

check('heads: the research state is for managers; a key ends where it ends', function () use ($story, $everyone, $keys): void {
    same('', Stories::heads([$story()], $everyone, false)[0]['stand']);
    same('abc1234', Stories::heads([$story()], $everyone, true)[0]['stand']);
    same([], $keys(Stories::heads([$story(['schluessel' => "die-muehle\n"])], $everyone, false)), 'no line break after it');
    same(null, Stories::heads([$story(['bild' => ['datei' => "bilder/brief.png\n"]])], $everyone, false)[0]['bild']);
    same(0, preg_match(Stories::PICTURE, "bilder/a\0.png"), 'no control characters in a file name: the file system would refuse to be asked');
    same(1, preg_match(Stories::PICTURE, 'bilder/Brief März 1926 (Seite 1).jpeg'));
});

check('heads: entries that could not be a story are skipped, missing fields get quiet defaults', function () use ($story, $keys): void {
    $raw  = [$story(['schluessel' => '../etc']), $story(['schluessel' => 'ohne-titel', 'titel' => '']), 'kein Eintrag', ['schluessel' => 'karg', 'titel' => 'Karg', 'art' => 'ort', 'grundlage' => 'belegt', 'status' => 'fertig']];
    $head = Stories::heads($raw, [], false);
    same(['karg'], $keys($head));
    same(null, $head[0]['zeit']);
    same(null, $head[0]['bild']);
    same([], $head[0]['personen']);
    same(1, $head[0]['gewicht']);
});

check('heads: a picture outside bilder/ or a place off the globe does not get through', function () use ($story, $everyone): void {
    $head = Stories::heads([$story(['bild' => ['datei' => '../config.ini.php'], 'orte' => [['ort' => 'x', 'name' => 'X', 'lat' => 'a', 'lon' => 1]]])], $everyone, false)[0];
    same(null, $head['bild']);
    same([['ort' => 'x', 'name' => 'X', 'land' => '', 'region' => '', 'jahr' => null, 'text' => '', 'lat' => null, 'lon' => null]], $head['orte']);
});

check('heads: related stories are those the member reads too, in the order given, without the story itself', function () use ($story, $everyone, $keys): void {
    $raw = [
        $story(['verwandt' => ['der-entwurf', 'das-haus', 'gibt-es-nicht', 'die-muehle', 'das-haus', 'der-weg', 7]]),
        $story(['schluessel' => 'das-haus']),
        $story(['schluessel' => 'der-weg', 'verwandt' => 'das-haus']),
        $story(['schluessel' => 'der-entwurf', 'status' => 'entwurf']),
    ];
    same(['das-haus', 'der-weg'], Stories::heads($raw, $everyone, false)[0]['verwandt'], 'a draft is not there for a member');
    same(['der-entwurf', 'das-haus', 'der-weg'], Stories::heads($raw, $everyone, true)[0]['verwandt']);
    same([], Stories::heads($raw, $everyone, false)[1]['verwandt'], 'none given');
    same([], Stories::heads($raw, $everyone, false)[2]['verwandt'], 'not a list');
});

check('heads: general sources keep a title and an address on the web, nothing else', function () use ($story, $everyone): void {
    $head = Stories::heads([$story(['quellen' => [
        ['titel' => 'Ein Buch', 'url' => 'https://example.org/buch', 'mehr' => 'x'], ['titel' => 'Böse', 'url' => 'javascript:alert(1)'], ['url' => 'https://example.org'], 'kein Eintrag',
    ]])], $everyone, false)[0];
    same([['titel' => 'Ein Buch', 'url' => 'https://example.org/buch']], $head['quellen']);
    same([], Stories::heads([$story()], $everyone, false)[0]['quellen']);
});

check('epochs: the times as epochen.json names them; what could not be one is skipped', function (): void {
    $raw = [
        ['schluessel' => 'kaiserreich', 'name' => 'Kaiserreich', 'von' => 1871, 'bis' => 1918, 'region' => 'Nordland', 'kurz' => 'Ein Kaiser.', 'mehr' => 'x'],
        ['schluessel' => 'republik', 'name' => 'Erste Republik', 'von' => 1918, 'bis' => 1933],
        ['schluessel' => 'Falsch', 'name' => 'Falsch', 'von' => 1, 'bis' => 2], ['schluessel' => 'ohne-jahre', 'name' => 'Ohne'], ['schluessel' => 'verkehrt', 'name' => 'Verkehrt', 'von' => 1900, 'bis' => 1800], 'kein Eintrag',
    ];
    same([
        ['schluessel' => 'kaiserreich', 'name' => 'Kaiserreich', 'von' => 1871, 'bis' => 1918, 'region' => 'Nordland', 'kurz' => 'Ein Kaiser.'],
        ['schluessel' => 'republik', 'name' => 'Erste Republik', 'von' => 1918, 'bis' => 1933, 'region' => '', 'kurz' => ''],
    ], Stories::epochs($raw));
});

check('lexicon: the words in order of the alphabet, with the names of their epochs and the stories the member reads', function (): void {
    $epochs = Stories::epochs([['schluessel' => 'kaiserreich', 'name' => 'Kaiserreich', 'von' => 1871, 'bis' => 1918]]);
    $raw    = [
        ['schluessel' => 'vollspaenner', 'begriff' => 'Vollspänner', 'varianten' => ['Vollspänner', 'Vollspännerin', 7], 'text' => '<p>Ein Bauer.</p>', 'epoche' => ['kaiserreich', 'gibt-es-nicht'],
            'region' => 'Nordland', 'quellen' => [['titel' => 'Ein Wörterbuch', 'url' => 'https://example.org/w'], ['titel' => 'x', 'url' => 'ftp://example.org']], 'geschichten' => ['die-muehle', 'der-entwurf']],
        ['schluessel' => 'aelteste', 'begriff' => 'Älteste', 'text' => '<p>Die Erstgeborene.</p>'],
        ['schluessel' => 'kossat', 'begriff' => 'Kossat', 'text' => '<p>Ein Kleinbauer.</p>'],
        ['schluessel' => 'ohne-text', 'begriff' => 'Leer'], ['schluessel' => '../x', 'begriff' => 'Falsch', 'text' => 'x'], 'kein Eintrag',
    ];
    $words = Stories::lexicon($raw, $epochs, ['die-muehle' => true]);
    same(['aelteste', 'kossat', 'vollspaenner'], array_column($words, 'schluessel'), 'Ä sorts with A');
    same([
        'schluessel' => 'vollspaenner', 'begriff' => 'Vollspänner', 'varianten' => ['Vollspänner', 'Vollspännerin'], 'text' => '<p>Ein Bauer.</p>',
        'epochen' => ['Kaiserreich'], 'region' => 'Nordland', 'quellen' => [['titel' => 'Ein Wörterbuch', 'url' => 'https://example.org/w']], 'geschichten' => ['die-muehle'],
    ], $words[2]);
    same(['varianten' => [], 'epochen' => [], 'region' => '', 'quellen' => [], 'geschichten' => []], array_intersect_key($words[1], ['varianten' => 1, 'epochen' => 1, 'region' => 1, 'quellen' => 1, 'geschichten' => 1]));
});

check('explain: the words of a short text (an occupation) that the lexicon explains, by any of their forms', function (): void {
    $words = Stories::lexicon([
        ['schluessel' => 'vollspaenner', 'begriff' => 'Vollspänner', 'varianten' => ['Vollspänner', 'Vollspännerin'], 'text' => '<p>x</p>'],
        ['schluessel' => 'foerster', 'begriff' => 'Förster', 'text' => '<p>x</p>'],
        ['schluessel' => 'hofjaeger', 'begriff' => 'Königlicher Förster', 'text' => '<p>x</p>'],
    ], [], []);
    same([['text' => 'Vollspänner', 'key' => 'vollspaenner']], Stories::explain('Vollspänner', $words));
    same([['text' => 'Schmied und ', 'key' => ''], ['text' => 'vollspännerin', 'key' => 'vollspaenner'], ['text' => ' in Eichental', 'key' => '']],
        Stories::explain('Schmied und vollspännerin in Eichental', $words), 'upper or lower case, in the middle of a text');
    same([['text' => 'Vollspännerei', 'key' => '']], Stories::explain('Vollspännerei', $words), 'only whole words');
    same([['text' => 'Königlicher Förster', 'key' => 'hofjaeger'], ['text' => ', später ', 'key' => ''], ['text' => 'Förster', 'key' => 'foerster']],
        Stories::explain('Königlicher Förster, später Förster', $words), 'the longer word first');
    same([['text' => 'Bäcker (K+B.)', 'key' => '']], Stories::explain('Bäcker (K+B.)', $words));
    same([], Stories::explain('', $words));
    same([['text' => 'Bäcker', 'key' => '']], Stories::explain('Bäcker', []));
});

check('explain: an old long s reads as an s, and a lexicon of thousands of words is no trouble', function (): void {
    $words = Stories::lexicon([['schluessel' => 'schmied', 'begriff' => 'Schmied', 'text' => '<p>x</p>'], ['schluessel' => 'kossaeth', 'begriff' => 'Kossäth', 'text' => '<p>x</p>']], [], []);
    same([['text' => "\u{017F}chmied", 'key' => 'schmied']], Stories::explain("\u{017F}chmied", $words));
    same([['text' => "Ko\u{017F}\u{017F}äth", 'key' => 'kossaeth'], ['text' => ' und Bauer', 'key' => '']], Stories::explain("Ko\u{017F}\u{017F}äth und Bauer", $words));
    $many = [];
    for ($i = 0; $i < 3000; $i++) {
        $many[] = ['schluessel' => 'wort-' . $i, 'begriff' => 'Handwerksmeisterberuf' . $i, 'varianten' => ['Handwerksmeisterberufin' . $i], 'text' => '<p>x</p>'];
    }
    $many[] = ['schluessel' => 'schmied', 'begriff' => 'Schmied', 'text' => '<p>x</p>'];
    same([['text' => 'Schmied', 'key' => 'schmied'], ['text' => ' in Eichental', 'key' => '']], Stories::explain('Schmied in Eichental', Stories::lexicon($many, [], [])));
});

check('read: any of the folder\'s lists by its file name', function (): void {
    $dir = sys_get_temp_dir() . '/geschichten-' . bin2hex(random_bytes(4));
    mkdir($dir);
    file_put_contents($dir . '/epochen.json', json_encode([['schluessel' => 'kaiserreich']]));
    same('kaiserreich', Stories::read($dir . '/', 'epochen.json')[0]['schluessel']);
    same([], Stories::read($dir . '/', 'lexikon.json'));
});

check('ids: everyone the stories name, once', function () use ($story): void {
    same(['I21', 'I22', 'I25', 'I16'], Stories::ids([$story(), $story(['schluessel' => 'zwei'])]));
});

check('read: the list from a folder, an empty list without one', function () use ($story): void {
    $dir = sys_get_temp_dir() . '/geschichten-' . bin2hex(random_bytes(4));
    same([], Stories::read($dir . '/'));
    mkdir($dir);
    file_put_contents($dir . '/geschichten.json', json_encode([$story()]));
    same('die-muehle', Stories::read($dir . '/')[0]['schluessel']);
    file_put_contents($dir . '/geschichten.json', '{kaputt');
    same([], Stories::read($dir . '/'));
});

/* ---------- a story in more than one language ---------- */

$english = ['titel' => 'The mill at the brook', 'untertitel' => 'A purchase in March', 'herkunft' => 'So Anna tells it.', 'kurz' => 'Paul buys the mill.',
    'woerter' => 790, 'text' => 'texte/die-muehle.en.html', 'bild' => ['text' => 'The letter.'], 'orte' => [['ort' => 'eichental', 'text' => 'The mill.']]];
$spoken  = static fn (array $versions, array $extra = []): array => $story(['sprache' => 'de', 'sprachen' => $versions] + $extra);
$shown   = static fn (array $raw, string $language): array => Stories::heads([$raw], $everyone, false, $language)[0];

check('languages: a story without any says nothing about languages, whatever the reader speaks', function () use ($story, $shown): void {
    $head = $shown($story(), 'en');
    same('Die Mühle am Bach', $head['titel']);
    same(['sprache' => '', 'original' => '', 'sprachen' => []], ['sprache' => $head['sprache'], 'original' => $head['original'], 'sprachen' => $head['sprachen']]);
    same('texte/die-muehle.html', Stories::textPath($head));
});

check('languages: the reader gets the version in their language, with everything that is words', function () use ($spoken, $shown, $english): void {
    $head = $shown($spoken(['en' => $english]), 'en');
    same(['The mill at the brook', 'A purchase in March', 'So Anna tells it.', 'Paul buys the mill.', 790], [$head['titel'], $head['untertitel'], $head['herkunft'], $head['kurz'], $head['woerter']]);
    same(['datei' => 'bilder/brief.png', 'text' => 'The letter.'], $head['bild'], 'the picture is the same, its caption is not');
    same('The mill.', $head['orte'][0]['text']);
    same('Eichental', $head['orte'][0]['name'], 'a place keeps its name: the filters and the place pages go by it');
    same(['sprache' => 'en', 'original' => 'de', 'sprachen' => ['de', 'en']], ['sprache' => $head['sprache'], 'original' => $head['original'], 'sprachen' => $head['sprachen']]);
    same('texte/die-muehle.en.html', Stories::textPath($head));
    same(false, isset($head['text']), 'the path of the text is still not for the browser');
});

check('languages: a place a story names twice gets its notes by the year', function () use ($spoken, $shown, $english): void {
    $twice = ['orte' => [['ort' => 'eichental', 'name' => 'Eichental', 'jahr' => 1902, 'text' => 'Der Kauf.'], ['ort' => 'eichental', 'name' => 'Eichental', 'jahr' => 1910, 'text' => 'Der Verkauf.'], ['ort' => 'rosenau', 'name' => 'Rosenau', 'text' => 'Der Markt.']]];
    $notes = static fn (array $places): array => array_column($shown($spoken(['en' => ['orte' => $places] + $english], $twice), 'en')['orte'], 'text');
    same(['The purchase.', 'The sale.', 'The market.'], $notes([['ort' => 'eichental', 'jahr' => 1902, 'text' => 'The purchase.'], ['ort' => 'eichental', 'jahr' => 1910, 'text' => 'The sale.'], ['ort' => 'rosenau', 'text' => 'The market.']]));
    same(['The mill.', 'The mill.', 'Der Markt.'], $notes([['ort' => 'eichental', 'text' => 'The mill.']]), 'a note without a year is for the place, whenever');
    same(['The mill.', 'The sale.', 'Der Markt.'], $notes([['ort' => 'eichental', 'text' => 'The mill.'], ['ort' => 'eichental', 'jahr' => 1910, 'text' => 'The sale.']]), 'the year is the closer fit');
});

check('languages: without a version in the reader\'s language the story is shown as it was written', function () use ($spoken, $shown, $english): void {
    foreach (['de', 'fr', '', 'de-DE'] as $language) {
        $head = $shown($spoken(['en' => $english]), $language);
        same(['Die Mühle am Bach', 'de', 'texte/die-muehle.html'], [$head['titel'], $head['sprache'], Stories::textPath($head)], "asked for \"$language\"");
        same(['de', 'en'], $head['sprachen'], 'the other version is still on offer');
    }
});

check('languages: the region of a language is tried first, then the language itself', function () use ($spoken, $shown, $english): void {
    $both = $spoken(['pt' => ['titel' => 'Portugal'] + $english, 'pt-BR' => ['titel' => 'Brasil'] + $english, 'en' => $english]);
    same('Brasil', $shown($both, 'pt-BR')['titel']);
    same('Brasil', $shown($both, 'pt-br')['titel'], 'however the tag is written');
    same('Portugal', $shown($both, 'pt-PT')['titel']);
    same('The mill at the brook', $shown($both, 'en-GB')['titel'], 'webtrees calls its English en-GB or en-US');
    same('zh-Hans', $shown($spoken(['zh-Hans' => $english]), 'zh-Hans')['sprache'], 'a script instead of a region');
    $american = $spoken(['en-US' => $english]);
    same('en-US', $shown($american, 'en-GB')['sprache'], 'another region of the same language is better than another language');
});

check('languages: what a version leaves out is taken from the original', function () use ($spoken, $shown): void {
    $head = $shown($spoken(['en' => ['titel' => 'The mill', 'text' => 'texte/die-muehle.en.html']]), 'en');
    same(['The mill', 'Ein Kauf im März', 'So erzählt es Anna.', 'Paul kauft die Mühle.', 850], [$head['titel'], $head['untertitel'], $head['herkunft'], $head['kurz'], $head['woerter']]);
    same(['Der Brief.', 'Die Mühle.'], [$head['bild']['text'], $head['orte'][0]['text']]);
});

check('languages: a version that cannot be read is not there; the story stays', function () use ($spoken, $shown, $story, $english): void {
    foreach ([['en' => 'The mill'], ['en' => ['titel' => '']], ['en' => ['titel' => 7]], ['EN' => $english], ['english' => $english], ["en\n" => $english], ['de' => $english]] as $versions) {
        $head = $shown($spoken($versions), 'en');
        same(['Die Mühle am Bach', 'de', ['de']], [$head['titel'], $head['sprache'], $head['sprachen']], json_encode($versions));
    }
    $head = $shown($story(['sprachen' => ['en' => $english]]), 'en');
    same(['Die Mühle am Bach', '', []], [$head['titel'], $head['sprache'], $head['sprachen']], 'without the language of the original nobody can say what is a translation');
    $head = $shown($story(['sprache' => 'Deutsch', 'sprachen' => ['en' => $english]]), 'en');
    same(['Die Mühle am Bach', '', []], [$head['titel'], $head['sprache'], $head['sprachen']]);
    $head = $shown($spoken(['en' => ['orte' => 'x', 'bild' => 'y', 'woerter' => 'viele'] + $english]), 'en');
    same(['Die Mühle.', 'Der Brief.', 850], [$head['orte'][0]['text'], $head['bild']['text'], $head['woerter']], 'a field that is not what it should be is left as the original has it');
});

check('languages: every text file of a story, the original first', function () use ($spoken, $story, $english): void {
    same(['texte/die-muehle.html', 'texte/die-muehle.en.html', 'texte/die-muehle.es.html'], Stories::textPaths($spoken(['en' => $english, 'es' => $english, 'x' => $english])));
    same(['texte/die-muehle.html'], Stories::textPaths($story()));
    same([], Stories::textPaths(['schluessel' => '../x']));
});

check('languages: a flag for the languages the stories are written in, none for any other', function (): void {
    foreach (['de', 'en', 'es'] as $code) {
        $flag = LanguageFlag::svg($code);
        same(1, preg_match('/^<svg class="gs-flag" viewBox="0 0 30 20" aria-hidden="true" focusable="false">.+<\/svg>$/', $flag), $code);
    }
    same(LanguageFlag::svg('en'), LanguageFlag::svg('en-GB'), 'the flag stands for the language, whatever the region');
    same(LanguageFlag::svg('de'), LanguageFlag::svg('de-AT'));
    same(3, count(array_unique([LanguageFlag::svg('de'), LanguageFlag::svg('en'), LanguageFlag::svg('es')])));
    same('', LanguageFlag::svg('fr'), 'no flag is drawn for it yet: the name of the language stands alone');
    same('', LanguageFlag::svg(''));
    same('', LanguageFlag::svg('"><script>'));
});

/* ---------- the stories at a person, a family, a place ---------- */

$heads = Stories::heads([
    $story(),
    $story(['schluessel' => 'das-haus', 'personen' => [['id' => 'I22', 'rolle' => 'haupt'], ['id' => 'I21', 'rolle' => 'genannt']], 'kanten' => ['I22>I25'], 'familien' => [], 'orte' => [['ort' => 'rosenau', 'name' => 'Rosenau']]]),
    $story(['schluessel' => 'der-weg', 'personen' => [['id' => 'I25', 'rolle' => 'haupt']], 'kanten' => ['I16>I21'], 'familien' => [], 'orte' => [], 'zeit' => ['von_jahr' => 1890, 'bis_jahr' => 1890]]),
], $everyone, false);

check('at a person: the stories they are at the centre of, and the others they come up in', function () use ($heads, $keys): void {
    $found = Stories::forPerson($heads, 'I21');
    same(['die-muehle'], $keys($found['main']));
    same(['das-haus', 'der-weg'], $keys($found['also']), 'mentioned in one, an end of a link in the other');
    same(['main' => [], 'also' => []], Stories::forPerson($heads, 'I404'));
    same(['die-muehle'], $keys(Stories::forPerson($heads, 'I22')['also']), 'beside the main person: also');
});

check('at a family: the stories that name it, its couple, or a link from a parent to a child', function () use ($heads, $keys): void {
    same(['die-muehle'], $keys(Stories::forFamily($heads, 'F10', 'I1', 'I2', [])), 'named in familien');
    same(['die-muehle'], $keys(Stories::forFamily($heads, 'F99', 'I22', 'I21', [])), 'the couple, whichever way round');
    same(['das-haus'], $keys(Stories::forFamily($heads, 'F98', 'I22', '', ['I25'])), 'parent and child');
    same([], $keys(Stories::forFamily($heads, 'F97', 'I25', '', ['I22'])), 'not the other way round');
    same([], $keys(Stories::forFamily($heads, 'F96', '', '', [])));
});

check('at a place: the stories that happen there, by the place\'s name', function () use ($heads, $keys): void {
    same(['die-muehle'], $keys(Stories::forPlace($heads, 'Eichental')));
    same(['das-haus'], $keys(Stories::forPlace($heads, ' rosenau ')), 'upper and lower case do not matter');
    same([], $keys(Stories::forPlace($heads, 'Eichen')));
    same([], $keys(Stories::forPlace($heads, '')));
});

check('span: the years of a story as text', function () use ($heads): void {
    same('1902–1910', Stories::span($heads[0]));
    same('1890', Stories::span($heads[2]));
    same('', Stories::span(['zeit' => null]));
});

check('sources beside a story: the short ones (a chain\'s number) share a line, every title gets its own, each kind in its order', function (): void {
    $source = static fn (string $label): array => ['label' => $label, 'href' => '/x'];
    $split  = Stories::sourceLines([$source('K86'), $source('Kirchenbuch Eichental, Taufen 1902'), $source('METHODIK'), $source('Standesamt Mühlbach'), $source('K7')]);
    same(['K86', 'METHODIK', 'K7'], array_column($split['short'], 'label'));
    same(['Kirchenbuch Eichental, Taufen 1902', 'Standesamt Mühlbach'], array_column($split['titles'], 'label'));
    same(['short' => [], 'titles' => []], Stories::sourceLines([]));
    same(['Müller I'], array_column(Stories::sourceLines([$source('Müller I')])['short'], 'label'), 'letters count, not bytes');
});

/* ---------- the text ---------- */

$picture = static fn (string $path): string => '/bild?pfad=' . $path;
$record  = static fn (string $xref): array|null => match ($xref) {
    'I21'   => ['href' => '/person/I21', 'text' => 'Paul Becker'],
    'I99'   => ['href' => '', 'text' => 'Privat'],
    default => null,
};
$tale   = static fn (string $key): string|null => $key === 'das-haus' ? '/geschichten/das-haus' : null;
$word   = static fn (string $key): string|null => $key === 'vollspaenner' ? '/lexikon#vollspaenner' : null;
$clean  = static fn (string $html): string => StoryHtml::clean($html, $picture, $record, $tale, $word);

check('text: plain prose stays as it is, umlauts and all', function () use ($clean): void {
    same('<p>Im März kaufte er die <em>Mühle</em> – für 300 Mark.</p><h2>Der Umzug</h2><blockquote><p>„Es reicht nicht.“</p></blockquote>',
        $clean('<p>Im März kaufte er die <em>Mühle</em> – für 300 Mark.</p><h2>Der Umzug</h2><blockquote><p>„Es reicht nicht.“</p></blockquote>'));
});

check('text: scripts, styles and frames go with all they hold; unknown wrappers go, their words stay', function () use ($clean): void {
    same('<p>vorher</p><p>nachher</p>', $clean('<p>vorher</p><script>alert(1)</script><style>p{}</style><iframe src="https://example.org"></iframe><p>nachher</p>'));
    same('<p>ein Wort</p>', $clean('<p><font color="red">ein <marquee>Wort</marquee></font></p>'));
});

check('text: a video of YouTube is a link the page plays in place, and nothing of YouTube is loaded before', function () use ($clean): void {
    $tile = '<figure><a href="https://www.youtube.com/watch?v=aB3_dE-6gH9" class="fb-video" data-video="aB3_dE-6gH9" data-video-inline="">Oma erzählt vom Umzug</a></figure>';
    same($tile, $clean('<figure><a class="video" href="https://www.youtube.com/watch?v=aB3_dE-6gH9">Oma erzählt vom Umzug</a></figure>'));
    // (the address is the plain one of the video, whatever the text wrote)
    same($tile, $clean('<figure><a class="video" href="https://youtu.be/aB3_dE-6gH9?t=10" onclick="x()">Oma erzählt vom Umzug</a></figure>'));
    same('<figure><a href="https://vimeo.com/123456789/ab12cd34ef" class="fb-video" data-video="vimeo:123456789:ab12cd34ef" data-video-inline="">Ein Gedicht</a></figure>',
        $clean('<figure><a class="video" href="https://vimeo.com/123456789?h=ab12cd34ef">Ein Gedicht</a></figure>'));
    // an ordinary link to YouTube stays an ordinary link
    same('<p><a href="https://youtu.be/aB3_dE-6gH9">dort</a></p>', $clean('<p><a href="https://youtu.be/aB3_dE-6gH9">dort</a></p>'));
    // marked as a video without being one: a link, or only its words
    same('<p><a href="https://example.org/film">Film</a></p>', $clean('<p><a class="video" href="https://example.org/film">Film</a></p>'));
    same('<p><a>Film</a></p>', $clean('<p><a class="video" href="javascript:alert(1)">Film</a></p>'));
    same('<p>Film</p>', $clean('<p class="video">Film</p>'));
    // a text cannot make a tile of its own
    same('<p><a href="https://example.org/">x</a></p>', $clean('<p><a class="fb-video" data-video="aB3_dE-6gH9" data-video-inline href="https://example.org/">x</a></p>'));
});

check('text: no attribute gets through that could run something', function () use ($clean): void {
    same('<p>klick</p>', $clean('<p onclick="alert(1)" style="color:red">klick</p>'));
    same('<p><a>x</a> <a>y</a> <a>z</a></p>', $clean('<p><a href="javascript:alert(1)">x</a> <a href=" JaVaScRiPt:alert(1)">y</a> <a href="data:text/html,x">z</a></p>'));
    same('<p><a href="https://example.org/a?b=1&amp;c=2">x</a> <a href="mailto:a@example.org">m</a></p>', $clean('<p><a href="https://example.org/a?b=1&c=2" target="_blank" onmouseover="x()">x</a> <a href="mailto:a@example.org">m</a></p>'));
});

check('text: pictures come from the story\'s own folder, through the module; any other picture is dropped', function () use ($clean): void {
    same('<p><img src="/bild?pfad=bilder/brief.png" alt="Der Brief"></p>', $clean('<p><img src="bilder/brief.png" alt="Der Brief" onerror="x()"></p>'));
    same('<p><a href="/bild?pfad=bilder/urkunde.pdf">Die Urkunde</a></p>', $clean('<p><a href="bilder/urkunde.pdf">Die Urkunde</a></p>'));
    same('<p></p>', $clean('<p><img src="https://example.org/track.gif"><img src="bilder/../../config.ini.php"><img src="/bilder/x.png"></p>'));
});

check('text: @I21@ becomes the person\'s name and link; a protected person a name without link; an unknown id stays', function () use ($clean): void {
    same('<p>Dann kam <a href="/person/I21">Paul Becker</a>, mit Privat und @I404@.</p>', $clean('<p>Dann kam @I21@, mit @I99@ und @I404@.</p>'));
    same('<p><a href="https://example.org">@I21@</a> <code>@I21@</code></p>', $clean('<p><a href="https://example.org">@I21@</a> <code>@I21@</code></p>'), 'not inside links or code');
});

check('text: G:<schluessel> leads to that story; a story the member may not read, or none at all, leaves the words without a link', function () use ($clean): void {
    same('<p>Mehr dazu in <a href="/geschichten/das-haus" title="Das Haus">der Geschichte vom <em>Haus</em></a>.</p>',
        $clean('<p>Mehr dazu in <a href="G:das-haus" title="Das Haus" target="_blank">der Geschichte vom <em>Haus</em></a>.</p>'));
    same('<p>Siehe den <em>Entwurf</em> und das hier.</p>', $clean('<p>Siehe <a href="G:der-entwurf">den <em>Entwurf</em></a> und <a href="G:gibt-es-nicht">das hier</a>.</p>'));
    same('<p><a>x</a> <a>y</a> <a>z</a> <a>kein Ziel</a></p>', $clean('<p><a href="G:../das-haus">x</a> <a href="G:das-haus#oben">y</a> <a href="g:Das-Haus">z</a> <a href="javascript:G:das-haus">kein Ziel</a></p>'),
        'only G: and a key as it is written; anything else leads nowhere, like every address the text may not have');
});

check('text: L:<schluessel> marks a word the lexicon explains; a word it does not know is a word like any other', function () use ($clean): void {
    same('<p>Er war <a href="/lexikon#vollspaenner" class="gs-term" data-term="vollspaenner">Vollspänner</a> und kein Halbspänner.</p>',
        $clean('<p>Er war <a href="L:vollspaenner" class="x" onclick="y()">Vollspänner</a> und kein <a href="L:halbspaenner">Halbspänner</a>.</p>'));
    same('<p><a>x</a> <a>y</a></p>', $clean('<p><a href="L:vollspaenner#oben">x</a> <a href="l:Vollspaenner">y</a></p>'));
    same('<p><span>Wort</span></p>', $clean('<p><span data-term="vollspaenner" class="gs-term">Wort</span></p>'), 'only the cleaner marks words');
});

check('text: the words a cleaned text explains, each once, in the order they come', function () use ($clean): void {
    $text = $clean('<p><a href="L:vollspaenner">Vollspänner</a>, <a href="L:halbspaenner">Halbspänner</a>, noch ein <a href="L:vollspaenner">Vollspänner</a>.</p>');
    same(['vollspaenner'], StoryHtml::terms($text));
    same([], StoryHtml::terms('<p>Nichts.</p>'));
});

check('text: only the cleaner marks a word; what a text merely says does not', function () use ($clean): void {
    same([], StoryHtml::terms($clean('<p>Im Quelltext stand data-term="nope" und class="gs-term".</p>')));
    same([], StoryHtml::terms($clean('<p title=\' data-term="nope"\'><a title=\' data-term="auch-nicht"\' href="https://example.org">x</a></p>')));
    same(['vollspaenner'], StoryHtml::terms($clean('<p>Erst der Text data-term="nope", dann der <a href="L:vollspaenner">Vollspänner</a>.</p>')));
});

check('text: ids and the links to them get a prefix, so a text cannot take a name the page uses', function () use ($clean): void {
    same('<p>Text<sup id="g-fnref:1"><a href="#g-fn:1" class="footnote-ref">1</a></sup></p><div class="footnotes"><hr><ol><li id="g-fn:1"><p>Register. <a href="#g-fnref:1" class="footnote-backref">↩</a></p></li></ol></div>',
        $clean('<p>Text<sup id="fnref:1"><a href="#fn:1" class="footnote-ref" role="doc-noteref">1</a></sup></p><div class="footnotes" role="doc-endnotes"><hr><ol><li id="fn:1"><p>Register. <a href="#fnref:1" class="footnote-backref evil">↩</a></p></li></ol></div>'));
});

check('text: the title is the page\'s: a heading at the very top is dropped, later ones step down', function () use ($clean): void {
    same('<p>Text</p><h2>Später</h2>', $clean('<h1>Die Mühle am Bach</h1><p>Text</p><h1>Später</h1>'));
});

check('text: tables keep their shape', function () use ($clean): void {
    same('<table><thead><tr><th colspan="2">Jahr</th></tr></thead><tbody><tr><td>1902</td><td>Kauf</td></tr></tbody></table>',
        $clean('<table border="1"><thead><tr><th colspan="2" width="x">Jahr</th></tr></thead><tbody><tr><td>1902</td><td>Kauf</td></tr></tbody></table>'));
});

check('tree: a cleaned text as plain values, for a page that builds its own elements and takes no HTML', function () use ($picture, $word): void {
    $person = static fn (string $xref): array|null => $xref === 'I21' ? ['href' => 'person:I21', 'text' => 'Paul Becker'] : null;
    $tale   = static fn (string $key): string|null => $key === 'das-haus' ? 'story:das-haus' : null;
    $text   = StoryHtml::clean(
        "<p>Dann kam @I21@ zu <a href=\"G:das-haus\">dem <em>Haus</em></a>, ein <a href=\"L:vollspaenner\">Vollspänner</a>.</p>\n"
        . '<p><img src="bilder/a.jpg" alt="Das Haus"> <a href="https://example.org" title="Mehr">Netz</a></p><ol start="3"><li>Drei</li></ol>',
        $picture,
        $person,
        $tale,
        $word,
    );
    same([
        ['tag' => 'p', 'kids' => [
            'Dann kam ',
            ['tag' => 'a', 'kids' => ['Paul Becker'], 'person' => 'I21'],
            ' zu ',
            ['tag' => 'a', 'kids' => ['dem ', ['tag' => 'em', 'kids' => ['Haus']]], 'story' => 'das-haus'],
            ', ein ',
            ['tag' => 'a', 'kids' => ['Vollspänner'], 'href' => '/lexikon#vollspaenner', 'term' => 'vollspaenner'],
            '.',
        ]],
        ['tag' => 'p', 'kids' => [
            ['tag' => 'img', 'kids' => [], 'src' => '/bild?pfad=bilder/a.jpg', 'alt' => 'Das Haus'],
            ' ',
            ['tag' => 'a', 'kids' => ['Netz'], 'href' => 'https://example.org', 'title' => 'Mehr'],
        ]],
        ['tag' => 'ol', 'kids' => [['tag' => 'li', 'kids' => ['Drei']]], 'start' => '3'],
    ], StoryHtml::tree($text));
    same([], StoryHtml::tree(''));
});

check('tree: a video is named by its id; what is not prose does not come through', function () use ($picture, $record, $tale, $word): void {
    $text = StoryHtml::clean('<p><a class="video" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">Film</a></p>', $picture, $record, $tale, $word);
    same([['tag' => 'p', 'kids' => [['tag' => 'a', 'kids' => ['Film'], 'href' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'video' => 'dQw4w9WgXcQ']]]], StoryHtml::tree($text));
    // the tree is made from a cleaned text; given anything else, it still passes on only the tags of prose
    same([['tag' => 'p', 'kids' => ['a', 'b']]], StoryHtml::tree('<p onclick="x()">a<script>x()</script><font>b</font><iframe src="https://example.org">c</iframe></p>'));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);
