<?php

declare(strict_types=1);

namespace Geschichten;

use Aura\Router\Route;
use DomainException;
use Fisharebest\Localization\Locale;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Contracts\UserInterface;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\GedcomRecord;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthLoggedIn;
use Fisharebest\Webtrees\Http\RequestHandlers\IndividualPage;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleGlobalInterface;
use Fisharebest\Webtrees\Module\ModuleGlobalTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Module\ModuleTabInterface;
use Fisharebest\Webtrees\Module\ModuleTabTrait;
use Fisharebest\Webtrees\Place;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\LeafletJsService;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Fisharebest\Webtrees\Webtrees;
use Personen\PersonenModule;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Stammbaum\Export;
use Stammbaum\GraphExtractor;
use Stammbaum\ModuleTranslations;
use Stammbaum\StammbaumModule;

use function array_column;
use function array_fill_keys;
use function array_filter;
use function array_keys;
use function array_map;
use function array_values;
use function count;
use function file_get_contents;
use function html_entity_decode;
use function implode;
use function is_array;
use function is_file;
use function is_string;
use function json_encode;
use function mb_strtoupper;
use function mb_substr;
use function preg_match;
use function preg_match_all;
use function preg_replace;
use function realpath;
use function response;
use function route;
use function str_contains;
use function str_starts_with;
use function strip_tags;
use function strtolower;
use function trim;
use function view;

/**
 * Geschichten: the family's stories, each one scene or question of 300 to
 * 1200 words, anchored at people, places and a span of years. The research
 * repo writes them and loads them with `make stories-import` into
 * data/geschichten/ (tools/geschichten.js checks them there); this module
 * shows them: an index with filters, a time line and a map, and a page per
 * story that reads like a chapter of a book and leads on to the next story
 * and to the stories related to it. The stories also teach: they name the
 * times they happen in (epochen.json: bands on the time line, a filter, and
 * pictures of a time that come with the stories of an epoch), and words the
 * lexicon explains (lexikon.json: a note at the word, and a page of all
 * words; an occupation at a person that the lexicon knows is explained there
 * too, OccupationWord). The stories also show where they belong:
 * on the Stammbaum's map (forTree()), at each person (a section of the person
 * page), at a family and at a place (atFamily(), atPlace()). Every member reads the finished stories,
 * except those about people the member may not see (Stories::heads()). A story that comes in
 * more than one language is shown in the language the member reads the pages in, where it has
 * that version; its page offers the others (`?sprache=<code>`).
 * See docs/operations.md, "Geschichten".
 */
class GeschichtenModule extends AbstractModule implements ModuleCustomInterface, ModuleMenuInterface, ModuleTabInterface, ModuleGlobalInterface, RequestHandlerInterface
{
    use ModuleGlobalTrait;
    use ModuleCustomTrait, ModuleTranslations {
        ModuleTranslations::customTranslations insteadof ModuleCustomTrait;
    }
    use ModuleMenuTrait;
    use ModuleTabTrait;

    private const string ROUTE_INDEX = '/tree/{tree}/geschichten';
    private const string ROUTE_STORY = '/tree/{tree}/geschichten/{schluessel}';
    private const string ROUTE_TEXT  = '/tree/{tree}/geschichten/{schluessel}/text';
    private const string ROUTE_FILE  = '/tree/{tree}/geschichten-bild';
    private const string ROUTE_WORDS = '/tree/{tree}/lexikon';

    private const array MIME = [
        'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png',
        'gif' => 'image/gif', 'webp' => 'image/webp', 'pdf' => 'application/pdf',
    ];

    private const int JSON = JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR;

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');
        // the page of a place, with its stories under the place's own content
        View::registerCustomView('::modules/place-hierarchy/page', $this->name() . '::place-page');

        // an occupation at a person: the words the lexicon explains are marked
        Registry::elementFactory()->registerTags(['INDI:OCCU' => new OccupationWord($this)]);

        $map = Registry::routeFactory()->routeMap();
        foreach ([self::ROUTE_INDEX, self::ROUTE_STORY, self::ROUTE_TEXT, self::ROUTE_FILE, self::ROUTE_WORDS] as $path) {
            $map->get(static::class . $path, $path, $this)->extras(['middleware' => [AuthLoggedIn::class]]);
        }
    }

    public function title(): string
    {
        return I18N::translate('Stories');
    }

    public function description(): string
    {
        return I18N::translate('The family\'s stories with filters and a time line, written in the research repository and loaded with make stories-import.');
    }

    public function customModuleAuthorName(): string
    {
        return 'Tom Hanoldt';
    }

    public function customModuleVersion(): string
    {
        return '0.1.0';
    }

    public function resourcesFolder(): string
    {
        return __DIR__ . '/resources/';
    }

    public function defaultMenuOrder(): int
    {
        return 7;
    }

    // only once stories have been loaded
    public function getMenu(Tree $tree): Menu|null
    {
        if (!Auth::check() || !is_file($this->root() . 'geschichten.json')) {
            return null;
        }

        return new Menu($this->title(), route(static::class . self::ROUTE_INDEX, ['tree' => $tree->name()]), 'menu-stories');
    }

    /* ---------- an occupation the lexicon explains, on a person's page ---------- */

    /** @var array<int,array<string,array<string,mixed>>> tree id => the words of the lexicon, read once per request */
    private array $lexicon = [];

    /**
     * An occupation as HTML with the words the lexicon explains marked (a link to the word, and
     * what the note at the word says); null when it has none, or for a visitor.
     */
    public function occupation(Tree $tree, string $value): string|null
    {
        if (!$this->allowed($tree) || str_contains($value, "\n")) {
            return null;
        }
        $words = $this->lexicon[$tree->id()] ??= $this->words($this->heads($tree));
        $parts = Stories::explain($value, array_values($words));
        if (array_filter($parts, static fn (array $part): bool => $part['key'] !== '') === []) {
            return null;
        }
        $html = '';
        foreach ($parts as $part) {
            $word  = $words[$part['key']] ?? null;
            $html .= $word === null ? e($part['text']) : '<a class="gs-term" href="' . e($this->lexiconUrl($tree, $part['key'])) . '" data-term="' . e($part['key']) . '" data-word="' . e($word['begriff'])
                . '" data-note="' . e((string) preg_replace('/\s+/u', ' ', self::plain($this->clean($tree, $word['text'], [], [])))) . '" data-more="' . e(I18N::translate('In the lexicon')) . '">' . e($part['text']) . '</a>';
        }

        return '<span class="ut">' . $html . '</span>';
    }

    /** Whether this is a person's page of a member, with a lexicon loaded: only there the note at a word is needed outside the stories. */
    private function explainsHere(): bool
    {
        $route = Registry::container()->get(ServerRequestInterface::class)->getAttribute('route');

        return Auth::check() && $route instanceof Route && $route->name === IndividualPage::class && is_file($this->root() . 'lexikon.json');
    }

    public function headContent(): string
    {
        return $this->explainsHere() ? '<link rel="stylesheet" href="' . e($this->assetUrl('css/geschichten.css')) . '">' : '';
    }

    public function bodyContent(): string
    {
        return $this->explainsHere() ? '<script src="' . e($this->assetUrl('js/dom.js')) . '"></script><script src="' . e($this->assetUrl('js/person.js')) . '"></script>' : '';
    }

    /* ---------- the stories one member may read ---------- */

    private function root(): string
    {
        return Webtrees::DATA_DIR . 'geschichten/';
    }

    private static function plain(string $html): string
    {
        return trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    }

    /**
     * Everyone the stories name whom this member may see: id => name and years.
     *
     * @param list<mixed> $raw
     *
     * @return array<string,array{label:string,life:string}>
     */
    private function people(Tree $tree, array $raw): array
    {
        $people = [];
        foreach (Stories::ids($raw) as $id) {
            $person = Registry::individualFactory()->make($id, $tree);
            if ($person instanceof Individual && $person->canShow()) {
                $birth = $person->getBirthDate()->isOK() ? $person->getBirthDate()->gregorianYear() : null;
                $death = $person->getDeathDate()->isOK() ? $person->getDeathDate()->gregorianYear() : null;
                $people[$id] = [
                    'label' => self::plain($person->fullName()),
                    'life'  => match (true) {
                        $birth !== null && $death !== null => $birth . '–' . $death,
                        $birth !== null                    => '*' . $birth,
                        $death !== null                    => '†' . $death,
                        default                            => '',
                    },
                ];
            }
        }

        return $people;
    }

    /**
     * @param list<mixed> $raw
     * @param string      $language the language to show the stories in where they have that version; '' for the one the member reads the pages in
     *
     * @return array{0: list<array<string,mixed>>, 1: array<string,array{label:string,life:string}>} the stories and the people in them
     */
    private function visible(Tree $tree, array $raw, string $language = ''): array
    {
        $people = $this->people($tree, $raw);
        $heads  = Stories::heads($raw, array_fill_keys(array_keys($people), true), Auth::isManager($tree), $language !== '' ? $language : I18N::languageTag());
        // (an export of one branch leaves families out that a story of visible people still hangs on:
        // like someone who is only named, such a family is dropped from the story, and the story stays)
        foreach ($heads as $i => $head) {
            $heads[$i]['familien'] = Export::within($head['familien']);
        }

        return [$heads, $people];
    }

    /** @var array<int,list<array<string,mixed>>> tree id => the stories this member may read, read once per request */
    private array $heads = [];

    /** @return list<array<string,mixed>> */
    private function heads(Tree $tree): array
    {
        return $this->heads[$tree->id()] ??= $this->allowed($tree) ? $this->visible($tree, Stories::read($this->root()))[0] : [];
    }

    /**
     * Whether the signed-in member may use the stories at all. An administrator can set who sees
     * the menu entry; that holds for every way to the stories: the pages (handle()), and what
     * other pages show of them (the tree, a person, a family, a place, an occupation).
     */
    private function allowed(Tree $tree): bool
    {
        return Auth::check() && $this->accessLevel($tree, ModuleMenuInterface::class) >= Auth::accessLevel($tree, Auth::user());
    }

    /**
     * A text of a story as the research repo wrote it (`$path`: texte/<name>.html, as
     * Stories::textPath() and textPaths() give it), '' without one. Read only when the file
     * lies in texte/ itself: a link that leads out of the folder is not followed.
     */
    private function rawText(string $path): string
    {
        $dir  = realpath($this->root() . 'texte');
        $file = realpath($this->root() . $path);

        return $dir !== false && $file !== false && str_starts_with($file, $dir . '/') ? (string) file_get_contents($file) : '';
    }

    /**
     * The family as "my stories" needs it (stories.js own()): who the member is in the tree, and
     * who is whose parent, partner and child. Through GraphExtractor, so only people and families
     * the member may see. null for a member without a person of their own.
     *
     * @return array{me:string,people:list<array{id:string,famc:string,fams:list<string>}>,families:list<array{id:string,husband:string,wife:string,children:list<string>}>}|null
     */
    private function kin(Tree $tree): array|null
    {
        $me = Auth::check() ? $tree->getUserPreference(Auth::user(), UserInterface::PREF_TREE_ACCOUNT_XREF) : '';
        if ($me === '') {
            return null;
        }

        return ['me' => $me] + (new GraphExtractor($tree))->skeleton();
    }

    /**
     * What both pages need to work out whose stories are "mine" and in which order they read:
     * the Stammbaum's graph logic before the module's own.
     *
     * @return list<string>
     */
    private function logicScripts(): array
    {
        $stammbaum = Registry::container()->get(ModuleService::class)->findByName('_stammbaum_');

        return [...($stammbaum instanceof StammbaumModule ? [$stammbaum->assetUrl('js/graph.js')] : []), $this->assetUrl('js/stories.js'), $this->assetUrl('js/dom.js')];
    }

    /* ---------- the stories where they belong: person, family, place ---------- */

    public function tabTitle(): string
    {
        return I18N::translate('Stories');
    }

    public function defaultTabOrder(): int
    {
        return 2;
    }

    public function hasTabContent(Individual $individual): bool
    {
        return Stories::forPerson($this->heads($individual->tree()), $individual->xref()) !== ['main' => [], 'also' => []];
    }

    public function isGrayedOut(Individual $individual): bool
    {
        return false;
    }

    public function canLoadAjax(): bool
    {
        return false;
    }

    public function getTabContent(Individual $individual): string
    {
        $found = Stories::forPerson($this->heads($individual->tree()), $individual->xref());

        return $this->section($individual->tree(), $found['main'], $found['also']);
    }

    /** The stories of a family, as a part of the family page ('' without any). */
    public function atFamily(Family $family): string
    {
        $found = Stories::forFamily(
            $this->heads($family->tree()),
            $family->xref(),
            $family->husband()?->xref() ?? '',
            $family->wife()?->xref() ?? '',
            $family->children()->map(static fn (Individual $child): string => $child->xref())->values()->all(),
        );

        return $this->section($family->tree(), $found, []);
    }

    /** The stories that happen at a place, as a part of the place's page ('' without any). */
    public function atPlace(Place $place): string
    {
        return $this->section($place->tree(), Stories::forPlace($this->heads($place->tree()), $place->firstParts(1)->first() ?? ''), []);
    }

    /**
     * @param list<array<string,mixed>> $main stories shown with picture and opening
     * @param list<array<string,mixed>> $also stories only named, as "also appears in"
     */
    private function section(Tree $tree, array $main, array $also): string
    {
        if ($main === [] && $also === []) {
            return '';
        }
        $kinds = $this->kindNames();
        $item  = fn (array $story): array => [
            'url'     => $this->storyUrl($tree, $story['schluessel']),
            'title'   => $story['titel'],
            'sub'     => $story['untertitel'],
            'facts'   => implode(' · ', array_filter([$kinds[$story['art']], Stories::span($story)])),
            'short'   => $story['kurz'],
            'picture' => $story['bild'] !== null && preg_match('/\.pdf$/i', $story['bild']['datei']) !== 1 ? $this->pictureUrl($tree, $story['bild']['datei']) : '',
            'caption' => $story['bild']['text'] ?? '',
        ];

        return view($this->name() . '::at', [
            'main' => array_map($item, $main),
            'also' => array_map($item, $also),
            'css'  => $this->assetUrl('css/geschichten.css'),
        ]);
    }

    /** @return array<string,string> kind => its name */
    private function kindNames(): array
    {
        return [
            'szene'   => I18N::translate('Scene'),
            'leben'   => I18N::translate('Life story'),
            'muster'  => I18N::translate('Pattern'),
            'ort'     => I18N::translate('Place story'),
            'zeit'    => I18N::translate('Picture of a time'),
            'raetsel' => I18N::translate('Riddle'),
            'legende' => I18N::translate('Legend'),
        ];
    }

    private function treeUrl(Tree $tree, string $key): string
    {
        $stammbaum = Registry::container()->get(ModuleService::class)->findByName('_stammbaum_');

        return $stammbaum instanceof StammbaumModule ? $stammbaum->chartUrl($tree->significantIndividual(Auth::user()), ['geschichte' => $key]) : '';
    }

    /**
     * The stories for the Stammbaum: those this member may read, with what the map and the
     * journey through time show of a story (its kind, who and which links it is about, when,
     * where, what to read on with, and its picture; not its opening or its sources), where a
     * story opens and where its text is to be had as plain values (`__KEY__` stands for its
     * schluessel), and the times the stories name.
     *
     * @return array{stories: list<array<string,mixed>>, url: string, text: string, index: string, epochs: list<array<string,mixed>>}
     */
    public function forTree(Tree $tree): array
    {
        return [
            'stories' => array_map(fn (array $s): array => [
                'schluessel' => $s['schluessel'], 'titel' => $s['titel'], 'untertitel' => $s['untertitel'], 'zeit' => $s['zeit'], 'art' => $s['art'],
                'bild'       => $s['bild'] !== null && preg_match('/\.pdf$/i', $s['bild']['datei']) !== 1 ? $this->pictureUrl($tree, $s['bild']['datei']) : '',
                'personen'   => $s['personen'], 'kanten' => $s['kanten'], 'verwandt' => $s['verwandt'],
                'orte'       => array_map(static fn (array $o): array => ['name' => $o['name'], 'jahr' => $o['jahr'], 'lat' => $o['lat'], 'lon' => $o['lon']], $s['orte']),
            ], $this->heads($tree)),
            'url'     => $this->storyUrl($tree, '__KEY__'),
            'text'    => route(static::class . self::ROUTE_TEXT, ['tree' => $tree->name(), 'schluessel' => '__KEY__']),
            'index'   => route(static::class . self::ROUTE_INDEX, ['tree' => $tree->name()]),
            'epochs'  => array_map(static fn (array $e): array => ['name' => $e['name'], 'von' => $e['von'], 'bis' => $e['bis']], $this->epochs()),
        ];
    }

    /* ---------- pages ---------- */

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree  = Validator::attributes($request)->tree();
        $route = $request->getAttribute('route');
        // the access level set for the menu entry holds for the pages behind it, the pictures included
        Auth::checkComponentAccess($this, ModuleMenuInterface::class, $tree, Validator::attributes($request)->user());

        return match ($route instanceof Route ? $route->name : '') {
            static::class . self::ROUTE_STORY => $this->storyPage($request, $tree),
            static::class . self::ROUTE_TEXT  => $this->storyText($request, $tree),
            static::class . self::ROUTE_FILE  => $this->file($request, $tree),
            static::class . self::ROUTE_WORDS => $this->lexiconPage($tree),
            default                           => $this->indexPage($tree),
        };
    }

    /** Where a story opens: in the language the member reads the pages in, or in the version asked for. */
    private function storyUrl(Tree $tree, string $key, string $language = ''): string
    {
        return route(static::class . self::ROUTE_STORY, ['tree' => $tree->name(), 'schluessel' => $key] + ($language !== '' ? ['sprache' => $language] : []));
    }

    /** A language in its own words ("Deutsch", "Español"); its code when webtrees does not know it. */
    private static function languageName(string $code): string
    {
        try {
            $name = Locale::create($code)->endonym();
        } catch (DomainException) {
            return $code;
        }

        return mb_strtoupper(mb_substr($name, 0, 1)) . mb_substr($name, 1);
    }

    private function pictureUrl(Tree $tree, string $path): string
    {
        return route(static::class . self::ROUTE_FILE, ['tree' => $tree->name(), 'pfad' => $path]);
    }

    private function indexUrl(Tree $tree, array $choices = []): string
    {
        return route(static::class . self::ROUTE_INDEX, ['tree' => $tree->name()] + $choices);
    }

    /** Where the lexicon explains a word (the whole lexicon without a word). */
    private function lexiconUrl(Tree $tree, string $key = ''): string
    {
        return route(static::class . self::ROUTE_WORDS, ['tree' => $tree->name()]) . ($key !== '' ? '#lx-' . $key : '');
    }

    /** @return list<array{schluessel:string,name:string,von:int,bis:int,region:string,kurz:string}> the times the stories name */
    private function epochs(): array
    {
        return Stories::epochs(Stories::read($this->root(), 'epochen.json'));
    }

    /**
     * The words of the lexicon, as Stories::lexicon() gives them, by their schluessel.
     *
     * @param list<array<string,mixed>> $stories the stories the member may read
     *
     * @return array<string,array<string,mixed>>
     */
    private function words(array $stories): array
    {
        $words = Stories::lexicon(Stories::read($this->root(), 'lexikon.json'), $this->epochs(), array_fill_keys(array_column($stories, 'schluessel'), true));

        return array_column($words, null, 'schluessel');
    }

    /**
     * A text of the research repo (a story's, a word's explanation), safe for the page.
     *
     * @param array<string,array<string,mixed>> $stories the stories the member may read, by schluessel
     * @param array<string,array<string,mixed>> $words   the words of the lexicon, by schluessel
     */
    private function clean(Tree $tree, string $html, array $stories, array $words): string
    {
        return StoryHtml::clean(
            $html,
            fn (string $path): string => $this->pictureUrl($tree, $path),
            fn (string $xref): array|null => $this->record($tree, $xref),
            // a link to another story (G:<schluessel>), when the member may read that one too
            fn (string $key): string|null => isset($stories[$key]) ? $this->storyUrl($tree, $key) : null,
            // a word the lexicon explains (L:<schluessel>)
            fn (string $key): string|null => isset($words[$key]) ? $this->lexiconUrl($tree, $key) : null,
        );
    }

    /** The two pages of the stories as tabs, '' while there is no lexicon (then there is one page). */
    private function tabs(Tree $tree, string $active): string
    {
        return Stories::read($this->root(), 'lexikon.json') === [] ? '' : view($this->name() . '::tabs', [
            'active' => $active,
            'tabs'   => ['index' => [$this->title(), $this->indexUrl($tree)], 'lexicon' => [I18N::translate('Lexicon'), $this->lexiconUrl($tree)]],
        ]);
    }

    private function indexPage(Tree $tree): ResponseInterface
    {
        [$stories, $people] = $this->visible($tree, Stories::read($this->root()));
        // the search that forgives how people type (umlauts written out, small typos) is the header search's
        $personen = Registry::container()->get(ModuleService::class)->findByName('_personen_');
        $search   = $personen instanceof PersonenModule ? [$personen->assetUrl('js/suggest.js')] : [];
        // the map of all places, on webtrees' Leaflet: only when a story has a place with coordinates
        $map = array_filter($stories, static fn (array $s): bool => array_filter($s['orte'], static fn (array $o): bool => $o['lat'] !== null) !== []) !== [];

        return $this->viewResponse($this->name() . '::index', [
            'title' => $this->title(),
            'tree'  => $tree,
            'tabs'  => $this->tabs($tree, 'index'),
            'json'  => json_encode([
                'stories' => $stories,
                'people'  => $people,
                'epochs'  => $this->epochs(),
                'kin'     => $this->kin($tree),
                'leaflet' => $map ? Registry::container()->get(LeafletJsService::class)->config() : null,
                'urls'    => ['story' => $this->storyUrl($tree, '__KEY__')],
                // where each story's picture lies (a document is no picture for a tile). The address is given
                // whole, not as a pattern to fill in: a static export keeps a picture under another name
                'pictures' => array_map(
                    fn (array $s): string => $this->pictureUrl($tree, $s['bild']['datei']),
                    array_column(array_filter($stories, static fn (array $s): bool => $s['bild'] !== null && preg_match('/\.pdf$/i', $s['bild']['datei']) !== 1), null, 'schluessel'),
                ),
                'i18n'    => $this->scriptTranslations(),
                'lang'    => I18N::languageTag(),
            ], self::JSON),
            'css'   => $this->assetUrl('css/geschichten.css'),
            'js'    => [...$search, ...$this->logicScripts(), $this->assetUrl('js/index.js')],
        ]);
    }

    private function storyPage(ServerRequestInterface $request, Tree $tree): ResponseInterface
    {
        $key = Validator::attributes($request)->string('schluessel');
        // the version asked for (a flag in the story's head); without one, the member's language decides
        $asked = Validator::queryParams($request)->string('sprache', '');
        [$stories, $people] = $this->visible($tree, Stories::read($this->root()), preg_match(Stories::LANGUAGE, $asked) === 1 ? $asked : '');
        $story = array_values(array_filter($stories, static fn (array $s): bool => $s['schluessel'] === $key))[0] ?? null;
        // a story the member may not read is, for the member, not there
        if ($story === null) {
            throw new HttpNotFoundException(I18N::translate('This story does not exist.'));
        }

        $byKey = array_column($stories, null, 'schluessel');
        $words = $this->words($stories);
        $raw   = $this->rawText(Stories::textPath($story));
        $text  = $this->clean($tree, $raw, $byKey, $words);
        // the words the text marks, with what the lexicon says: for the note at the word, and for the list on paper
        $terms = array_map(fn (string $word): array => [
            'key'  => $word,
            'word' => $words[$word]['begriff'],
            'text' => $this->clean($tree, $words[$word]['text'], $byKey, []),
            'url'  => $this->lexiconUrl($tree, $word),
        ], StoryHtml::terms($text));
        // the times the story happens in, each leading to the stories of that time
        $known = array_column($this->epochs(), null, 'name');
        $times = array_map(fn (string $name): array => [
            'name'  => $name,
            'years' => isset($known[$name]) ? $known[$name]['von'] . '–' . $known[$name]['bis'] : '',
            'short' => $known[$name]['kurz'] ?? '',
            'url'   => $this->indexUrl($tree, ['epoche' => $name]),
        ], $story['epochen']);

        $stammbaum = Registry::container()->get(ModuleService::class)->findByName('_stammbaum_');
        $personUrl = static fn (string $id): string => $stammbaum instanceof StammbaumModule ? route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => $id]) : '';
        $cast      = [];
        foreach ($story['personen'] as $person) {
            $cast[$person['rolle']][] = $people[$person['id']] + ['url' => $personUrl($person['id'])];
        }

        // the notes this story names: in its text (a chain, K23; a paper of the research by its mark, a word in
        // capitals such as METHODIK or TIME-PICTURES: only what is the REFN of a note becomes a link) and as its sources
        preg_match_all('/(?<![\p{L}\p{N}-])(K\d+|(?=[\p{Lu}-]{6,}(?![\p{L}\p{N}-]))\p{Lu}+(?:-\p{Lu}+)*)(?![\p{L}\p{N}-])/u', $raw, $named);
        $refs   = $this->refs($tree, array_fill_keys([...$named[1], ...$story['belege'], ...$story['erinnert_von']], true));
        $places = array_values(array_filter($story['orte'], static fn (array $o): bool => $o['lat'] !== null));

        return $this->viewResponse($this->name() . '::story', [
            'title'    => $story['titel'],
            'tree'     => $tree,
            'story'    => $story,
            'text'     => $text,
            // the versions of a story that comes in more than one language, the original first
            'versions' => count($story['sprachen']) > 1 ? array_map(fn (string $code): array => [
                'code'    => $code,
                'name'    => self::languageName($code),
                'flag'    => LanguageFlag::svg($code),
                'url'     => $this->storyUrl($tree, $key, $code),
                'current' => $code === $story['sprache'],
            ], $story['sprachen']) : [],
            // the tile's picture opens the story, unless the text shows it anyway
            'lead'     => $story['bild'] !== null && preg_match('/\.pdf$/i', $story['bild']['datei']) !== 1 && !str_contains($raw, $story['bild']['datei'])
                ? ['src' => $this->pictureUrl($tree, $story['bild']['datei']), 'text' => $story['bild']['text']] : null,
            'cast'     => $cast,
            'told'     => array_map(fn (string $id): array => $this->source($tree, $id, $refs), $story['erinnert_von']),
            'records'  => array_map(fn (string $id): array => $this->source($tree, $id, $refs), $story['belege']),
            'terms'    => $terms,
            'times'    => $times,
            // the stories to read on with, as at a person: picture, title, subtitle
            'more'     => $this->section($tree, array_map(static fn (string $other): array => $byKey[$other], $story['verwandt']), []),
            'indexUrl' => $this->indexUrl($tree),
            'treeUrl'  => $story['personen'] !== [] ? $this->treeUrl($tree, $key) : '',
            'manager'  => Auth::isManager($tree),
            'data'     => json_encode([
                'story'   => $story,
                // every story the member may read, with what the filters and the reading order go by
                'stories' => array_map(static fn (array $s): array => [
                    'schluessel' => $s['schluessel'], 'titel' => $s['titel'], 'art' => $s['art'], 'grundlage' => $s['grundlage'], 'gewicht' => $s['gewicht'],
                    'personen' => $s['personen'], 'linien' => $s['linien'], 'zeit' => $s['zeit'], 'epochen' => $s['epochen'],
                    'orte' => array_map(static fn (array $o): array => ['name' => $o['name']], $s['orte']),
                ], $stories),
                'kin'     => $this->kin($tree),
                'urls'    => ['story' => $this->storyUrl($tree, '__KEY__'), 'index' => $this->indexUrl($tree)],
                'refs'    => $refs,
                'leaflet' => $places !== [] ? Registry::container()->get(LeafletJsService::class)->config() : null,
                'i18n'    => $this->scriptTranslations(),
                'lang'    => I18N::languageTag(),
            ], self::JSON),
            'css'      => $this->assetUrl('css/geschichten.css'),
            'js'       => [...$this->logicScripts(), $this->assetUrl('js/story.js')],
        ]);
    }

    /**
     * A story's text for the Stammbaum, which shows it in the sheet beside the tree: as plain
     * values (StoryHtml::tree()), because that page builds its own elements and takes no HTML.
     * A person the text names comes as their id (the tree walks on to them), another story as
     * its schluessel (the sheet opens it). Who may read what is decided as for the story's page.
     */
    private function storyText(ServerRequestInterface $request, Tree $tree): ResponseInterface
    {
        $key = Validator::attributes($request)->string('schluessel');
        [$stories] = $this->visible($tree, Stories::read($this->root()));
        $story = array_values(array_filter($stories, static fn (array $s): bool => $s['schluessel'] === $key))[0] ?? null;
        if ($story === null) {
            throw new HttpNotFoundException(I18N::translate('This story does not exist.'));
        }

        $byKey = array_column($stories, null, 'schluessel');
        $words = $this->words($stories);
        $raw   = $this->rawText(Stories::textPath($story));
        $text  = StoryHtml::clean(
            $raw,
            fn (string $path): string => $this->pictureUrl($tree, $path),
            function (string $xref) use ($tree): array|null {
                $found = $this->record($tree, $xref);

                return $found !== null && $found['href'] !== '' && Registry::individualFactory()->make($xref, $tree) !== null
                    ? ['href' => 'person:' . $xref, 'text' => $found['text']]
                    : $found;
            },
            static fn (string $other): string|null => isset($byKey[$other]) ? 'story:' . $other : null,
            fn (string $word): string|null => isset($words[$word]) ? $this->lexiconUrl($tree, $word) : null,
        );

        return response([
            'schluessel' => $key,
            'sprache'    => $story['sprache'],
            'herkunft'   => $story['herkunft'],
            // the story's picture opens it, unless the text shows it anyway (as on its page)
            'bild'       => $story['bild'] !== null && preg_match('/\.pdf$/i', $story['bild']['datei']) !== 1 && !str_contains($raw, $story['bild']['datei'])
                ? ['src' => $this->pictureUrl($tree, $story['bild']['datei']), 'text' => $story['bild']['text']] : null,
            'text'       => StoryHtml::tree($text),
        ], 200, ['cache-control' => 'private, no-store']);
    }

    /**
     * The lexicon: every word the research repo explains, in the order of the alphabet, with its
     * sources and the stories it comes up in. resources/js/lexicon.js narrows it while you type.
     */
    private function lexiconPage(Tree $tree): ResponseInterface
    {
        [$stories] = $this->visible($tree, Stories::read($this->root()));
        $byKey = array_column($stories, null, 'schluessel');
        $words = $this->words($stories);
        $personen = Registry::container()->get(ModuleService::class)->findByName('_personen_');

        return $this->viewResponse($this->name() . '::lexicon', [
            'title' => I18N::translate('Lexicon'),
            'tree'  => $tree,
            'tabs'  => $this->tabs($tree, 'lexicon'),
            'words' => array_map(fn (array $word): array => [
                'key'      => $word['schluessel'],
                'word'     => $word['begriff'],
                'variants' => array_values(array_filter($word['varianten'], static fn (string $v): bool => $v !== $word['begriff'])),
                'text'     => $this->clean($tree, $word['text'], $byKey, $words),
                'times'    => array_map(fn (string $name): array => ['name' => $name, 'url' => $this->indexUrl($tree, ['epoche' => $name])], $word['epochen']),
                'region'   => $word['region'],
                'sources'  => $word['quellen'],
                'stories'  => array_map(fn (string $key): array => ['title' => $byKey[$key]['titel'], 'url' => $this->storyUrl($tree, $key)], $word['geschichten']),
            ], array_values($words)),
            'json'  => json_encode([
                // what the search goes by: the word and its other forms
                'words' => array_map(static fn (array $word): array => ['id' => $word['schluessel'], 'label' => $word['begriff'], 'aka' => $word['varianten']], array_values($words)),
                'i18n'  => $this->scriptTranslations(),
                'lang'  => I18N::languageTag(),
            ], self::JSON),
            'css'   => $this->assetUrl('css/geschichten.css'),
            'js'    => [...($personen instanceof PersonenModule ? [$personen->assetUrl('js/suggest.js')] : []), $this->assetUrl('js/dom.js'), $this->assetUrl('js/lexicon.js')],
        ]);
    }

    /**
     * @I21@ in a text: the record's name and address; no address when the member may not see it.
     * In a static export, someone outside it has no page: their name stands in the text as words.
     *
     * @return array{href:string,text:string}|null
     */
    private function record(Tree $tree, string $xref): array|null
    {
        if (Export::outside($xref)) {
            return ['href' => '', 'text' => Export::named($xref) !== '' ? Export::named($xref) : I18N::translate('someone who is not part of this export')];
        }
        $record = Registry::gedcomRecordFactory()->make($xref, $tree);
        if (!$record instanceof GedcomRecord) {
            return null;
        }

        return ['href' => $record->canShow() ? $record->url() : '', 'text' => self::plain($record->fullName())];
    }

    /**
     * Of the shared notes with a REFN (the research repo's chains and method notes) those a
     * story names and the member may see: REFN (K23, METHODIK) => the note's address. There are
     * hundreds of such notes and a story names a few: only those are looked at.
     *
     * @param array<string,bool> $wanted REFN => true
     *
     * @return array<string,string>
     */
    private function refs(Tree $tree, array $wanted): array
    {
        if ($wanted === []) {
            return [];
        }
        $refs = [];
        $rows = DB::table('other')
            ->where('o_file', '=', $tree->id())
            ->where('o_type', '=', 'NOTE')
            ->where('o_gedcom', 'LIKE', '%1 REFN %')
            ->get(['o_id', 'o_gedcom']);
        foreach ($rows as $row) {
            preg_match_all('/\n1 REFN (\S+)/', (string) $row->o_gedcom, $m);
            $named = array_filter($m[1], static fn (string $refn): bool => isset($wanted[$refn]));
            if ($named === []) {
                continue;
            }
            $note = Registry::noteFactory()->make((string) $row->o_id, $tree);
            if ($note !== null && $note->canShow()) {
                foreach ($named as $refn) {
                    $refs[$refn] = $note->url();
                }
            }
        }

        return $refs;
    }

    /**
     * A source of a story: a chain or method note by its REFN (K86), or a record by its id (S7).
     *
     * @param array<string,string> $refs
     *
     * @return array{label:string,href:string}
     */
    private function source(Tree $tree, string $id, array $refs): array
    {
        if (isset($refs[$id])) {
            return ['label' => $id, 'href' => $refs[$id]];
        }
        if (Export::outside($id)) {
            return ['label' => Export::named($id) !== '' ? Export::named($id) : I18N::translate('someone who is not part of this export'), 'href' => ''];
        }
        $record = Registry::gedcomRecordFactory()->make($id, $tree);

        return $record instanceof GedcomRecord && $record->canShow()
            ? ['label' => self::plain($record->fullName()), 'href' => $record->url()]
            : ['label' => $id, 'href' => ''];
    }

    /**
     * A picture of the stories, only from bilder/, and only when a story this member may read
     * shows it (as its tile or in its text), or a word of the lexicon.
     */
    private function file(ServerRequestInterface $request, Tree $tree): ResponseInterface
    {
        $path = Validator::queryParams($request)->string('pfad', '');
        // (the name is checked before the file system is asked: it must be nothing but bilder/<name>)
        $named = preg_match(Stories::PICTURE, $path, $m) === 1;
        $dir   = $named ? realpath($this->root() . 'bilder') : false;
        $file  = $named ? realpath($this->root() . $path) : false;
        if ($dir === false || $file === false || !str_starts_with($file, $dir . '/') || !$this->mayShow($tree, $path)) {
            throw new HttpNotFoundException(I18N::translate('This picture does not exist.'));
        }

        return response((string) file_get_contents($file), 200, [
            'content-type'           => self::MIME[strtolower($m[1])],
            // an hour in this member's browser only: who may see a picture can change
            'cache-control'          => 'private, max-age=3600',
            'x-content-type-options' => 'nosniff',
        ]);
    }

    private function mayShow(Tree $tree, string $path): bool
    {
        $stories = $this->heads($tree);
        // the tiles' pictures first: they are asked for most, and need no text to be read
        foreach ($stories as $story) {
            if (($story['bild']['datei'] ?? '') === $path) {
                return true;
            }
        }
        // a picture in a text, in whichever language the story is read
        $shown = array_fill_keys(array_column($stories, 'schluessel'), true);
        foreach (Stories::read($this->root()) as $entry) {
            if (!is_array($entry) || !is_string($entry['schluessel'] ?? null) || !isset($shown[$entry['schluessel']])) {
                continue;
            }
            foreach (Stories::textPaths($entry) as $text) {
                if (str_contains($this->rawText($text), $path)) {
                    return true;
                }
            }
        }
        // a picture in a word's explanation: the lexicon is every member's
        foreach (Stories::read($this->root(), 'lexikon.json') as $word) {
            if (is_array($word) && is_string($word['text'] ?? null) && str_contains($word['text'], $path)) {
                return true;
            }
        }

        return false;
    }
}
