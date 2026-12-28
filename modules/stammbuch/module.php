<?php

declare(strict_types=1);

namespace Stammbuch;

use Aufgaben\AufgabenModule;
use Fisharebest\Webtrees\Auth;
use Aura\Router\Route;
use Fisharebest\Webtrees\Http\RequestHandlers\AccountEdit;
use Fisharebest\Webtrees\Http\RequestHandlers\HomePage;
use Fisharebest\Webtrees\Http\RequestHandlers\TreePage;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleGlobalInterface;
use Fisharebest\Webtrees\Module\ModuleGlobalTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Module\ModuleThemeInterface;
use Fisharebest\Webtrees\Module\ModuleThemeTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Services\TreeService;
use Fisharebest\Webtrees\Site;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\View;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function array_fill;
use function array_filter;
use function array_keys;
use function array_values;
use function asset;
use function e;
use function file_get_contents;
use function is_array;
use function is_file;
use function json_decode;
use function json_encode;
use function preg_match_all;
use function redirect;
use function route;
use function strtolower;
use function substr;
use function view;

/**
 * A modern, responsive theme for webtrees. It also gives the site its first
 * menu entry, "Start" (the tree's home page); the other entries come from the
 * Stammbaum, Personen, Gedenktage and Familie in Zahlen modules.
 */
class StammbuchTheme extends AbstractModule implements ModuleCustomInterface, ModuleThemeInterface, ModuleMenuInterface, ModuleGlobalInterface, MiddlewareInterface
{
    use ModuleCustomTrait;
    use ModuleGlobalTrait;
    use ModuleThemeTrait;
    use ModuleMenuTrait;

    public function defaultMenuOrder(): int
    {
        return 1;
    }

    /**
     * The site's own icon for the browser tab and the phone's home screen: a
     * person and the two lines they come from, in the theme's colour
     * (resources/icons). Declared after webtrees' own icons, so it is the one
     * browsers take; the SVG follows the browser's light or dark scheme.
     */
    public function headContent(): string
    {
        return '<link rel="apple-touch-icon" sizes="180x180" href="' . e($this->assetUrl('icons/apple-touch-icon.png')) . '">'
            . '<link rel="icon" type="image/png" sizes="32x32" href="' . e($this->assetUrl('icons/favicon-32.png')) . '">'
            . '<link rel="icon" type="image/svg+xml" sizes="any" href="' . e($this->assetUrl('icons/favicon.svg')) . '">'
            // the one place a page's scripts ask the instance for data (it is there before any of them runs)
            . '<script src="' . e($this->assetUrl('js/data.js')) . '"></script>';
    }

    /**
     * Every picture the site shows opens in one viewer, where it can be enlarged, moved and
     * saved (resources/js/lightbox.js; zoom.js has its arithmetic, tested), and a video of YouTube or Vimeo
     * is played by it when a reader asks (video.js knows the addresses, tested). The viewer gets its
     * texts in the page's language: those of resources/lang/de.json it asks for with t().
     */
    public function bodyContent(): string
    {
        $texts = [];
        foreach (array_keys($this->customTranslations('de')) as $text) {
            // I18N::translate() runs sprintf(): hand the placeholders back, so the script fills them
            $texts[$text] = I18N::translate($text, ...array_fill(0, (int) preg_match_all('/%s/', $text), '%s'));
        }

        return view($this->name() . '::lightbox', [
            'texts' => json_encode($texts, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            'js'    => [$this->assetUrl('js/zoom.js'), $this->assetUrl('js/video.js'), $this->assetUrl('js/lightbox.js')],
        ]);
    }

    public function getMenu(Tree $tree): Menu|null
    {
        return new Menu(I18N::translate('Start'), route(TreePage::class, ['tree' => $tree->name()]), 'menu-tree');
    }

    /**
     * The header's right side: one "Account" menu with the user's tasks,
     * pending changes (moderators), their person, account, the language, the
     * control panel (administrators) and signing out (webtrees: a language
     * menu, "My pages" and "Sign out" side by side, and a theme switcher,
     * which this site does not offer). The language is one entry that leads
     * to the account page, where it is chosen: nearly everyone reads German,
     * so the list of all languages need not sit in the header.
     * Signed out there is no account yet: languages and signing in.
     *
     * @return array<Menu>
     */
    public function userMenu(Tree|null $tree): array
    {
        if (!Auth::check()) {
            return array_values(array_filter([$this->menuLanguages(), $this->menuLogin()]));
        }

        // the user's person, account and (for administrators) the control panel; not webtrees'
        // "My page" with its own blocks: everyone starts on the tree's home page (process())
        $pages   = $tree instanceof Tree
            ? [$this->menuMyIndividualRecord($tree), $this->menuMyAccount($tree), $this->menuLanguage($tree), $this->menuControlPanel($tree)]
            : [$this->menuMyAccount($tree), $this->menuLanguage($tree)];
        // the user's research tasks first, when the Aufgaben module is there (modules/aufgaben)
        $tasks   = Registry::container()->get(ModuleService::class)->findByName('_aufgaben_');
        $mine    = $tree instanceof Tree && $tasks instanceof AufgabenModule ? $tasks->accountMenu($tree) : null;
        $account = new Menu(I18N::translate('Your account'), '#', 'menu-mymenu', [], array_values(array_filter([$mine, $this->menuPendingChanges($tree), ...$pages, $this->menuLogout()])));

        return [$account];
    }

    /** "Language: Deutsch": the language in use; it is changed on the account page. */
    private function menuLanguage(Tree|null $tree): Menu
    {
        return new Menu(I18N::translate('Language: %s', I18N::locale()->endonym()), route(AccountEdit::class, ['tree' => $tree?->name()]) . '#language', 'menu-mylanguage');
    }

    /**
     * Signed in, webtrees sends everyone from the site's address (and after
     * signing in) to "My page" with its own blocks. Here everyone starts on the
     * tree's home page instead: the tasks and the family at a glance.
     */
    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $route = $request->getAttribute('route');
        if ($route instanceof Route && $route->name === HomePage::class && Auth::check()) {
            // the same tree webtrees would pick
            $trees = Registry::container()->get(TreeService::class)->all();
            $tree  = $trees->get(Site::getPreference('DEFAULT_GEDCOM')) ?? $trees->first();
            if ($tree instanceof Tree) {
                return redirect(route(TreePage::class, ['tree' => $tree->name()]));
            }
        }

        return $handler->handle($request);
    }

    /**
     * The individual page shows a person header, every tab's content one below
     * the other and every sidebar open, so nothing needs clicking through.
     */
    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');
        foreach (['individual-page', 'individual-page-tabs', 'individual-page-sidebars'] as $view) {
            View::registerCustomView('::' . $view, $this->name() . '::' . $view);
        }
        // the person page's "Families"
        View::registerCustomView('::modules/relatives/tab', $this->name() . '::relatives-tab');
        View::registerCustomView('::modules/relatives/family', $this->name() . '::relatives-family');
        // the family page: tiles instead of the small pedigree chart
        View::registerCustomView('::family-page', $this->name() . '::family-page');
    }

    public function title(): string
    {
        return 'Stammbuch';
    }

    public function description(): string
    {
        return I18N::translate('Stammbuch: a modern, responsive webtrees theme for a family book');
    }

    public function customModuleAuthorName(): string
    {
        return 'Tom Hanoldt';
    }

    public function customModuleVersion(): string
    {
        return '0.1.0';
    }

    public function customModuleSupportUrl(): string
    {
        return '';
    }

    /**
     * Translations: the code speaks English, resources/lang/<language>.json
     * holds the translations (source text => translation). The theme reads
     * them itself, so it depends on no other module.
     *
     * @return array<string,string>
     */
    public function customTranslations(string $language): array
    {
        $file = $this->resourcesFolder() . 'lang/' . strtolower(substr($language, 0, 2)) . '.json';
        $texts = is_file($file) ? json_decode((string) file_get_contents($file), true) : [];

        return is_array($texts) ? $texts : [];
    }

    /**
     * Where does this module store its resources?
     */
    public function resourcesFolder(): string
    {
        return __DIR__ . '/resources/';
    }

    /**
     * webtrees' own "minimal" stylesheet supplies the structural rules every page
     * relies on (header grid, chart boxes, lines, maps) and styles them purely
     * through Bootstrap variables. theme.css then sets those variables and adds
     * the Familienbuch look on top.
     */
    public function stylesheets(): array
    {
        return [
            asset('css/minimal.min.css'),
            $this->assetUrl('css/theme.css'),
        ];
    }
}

return new StammbuchTheme();
