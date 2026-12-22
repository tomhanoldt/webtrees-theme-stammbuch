<?php

declare(strict_types=1);

namespace Gedenktage;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Personen\PersonenModule;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Stammbaum\GraphExtractor;
use Stammbaum\ModuleTranslations;
use Stammbaum\StammbaumModule;
use Zahlen\ZahlenModule;

use function json_encode;
use function redirect;
use function route;
use function view;

/**
 * Gedenktage: the coming birthdays, wedding days and days of death for a
 * year ahead, in place of webtrees' calendar forms. The dates are worked out
 * in the browser by the anniversaries of modules/zahlen (stats.js) from the
 * Stammbaum's privacy-filtered data, so both modules must be enabled.
 */
class GedenktageModule extends AbstractModule implements ModuleCustomInterface, ModuleMenuInterface, RequestHandlerInterface
{
    use ModuleCustomTrait, ModuleTranslations {
        ModuleTranslations::customTranslations insteadof ModuleCustomTrait;
    }
    use ModuleMenuTrait;

    protected const string ROUTE_URL = '/tree/{tree}/gedenktage';

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        Registry::routeFactory()->routeMap()
            ->get(static::class, static::ROUTE_URL, $this)
            ->extras(['middleware' => [AuthNotRobot::class]]);
    }

    public function title(): string
    {
        return I18N::translate('Anniversaries');
    }

    public function description(): string
    {
        return I18N::translate('Birthdays, wedding days and days of death of the coming year. Needs the Stammbaum and Familie in Zahlen modules.');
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
        return 4;
    }

    /**
     * No menu entry of its own: the anniversaries are a tab of the People
     * page (modules/personen), see panel(). Without that module, the menu
     * leads to the page of their own.
     */
    public function getMenu(Tree $tree): Menu|null
    {
        return $this->personen() === null ? new Menu($this->title(), route(static::class, ['tree' => $tree->name()]), 'menu-calendar') : null;
    }

    /**
     * The anniversaries as a part of another page: the outline, its data
     * (the people and families the page already has) and the scripts. The
     * page puts `html` where they belong and loads `css` and `js`.
     *
     * @param list<array<string,mixed>> $people
     * @param list<array<string,mixed>> $families
     * @param string                    $host     the id of the page's own data element, when it has the people and families already: then they are not sent again
     *
     * @return array{html: string, css: string, js: list<string>}
     */
    public function panel(Tree $tree, array $people, array $families, string $host = ''): array
    {
        $zahlen = Registry::container()->get(ModuleService::class)->findByName('_zahlen_');
        if (!$zahlen instanceof ZahlenModule) {
            return ['html' => '', 'css' => '', 'js' => []];
        }
        $data = ($host !== '' ? ['tree' => $host] : ['people' => $people, 'families' => $families]) + [
            'urls'     => ['person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])],
            'i18n'     => $this->scriptTranslations(),
            'lang'     => I18N::languageTag(),
        ];

        return [
            'html' => view($this->name() . '::panel', ['json' => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)]),
            'css'  => $this->assetUrl('css/gedenktage.css'),
            'js'   => [$zahlen->assetUrl('js/stats.js'), $this->assetUrl('js/gedenktage.js')],
        ];
    }

    /** The People page, when it is there: the anniversaries live in its tab. */
    private function personen(): PersonenModule|null
    {
        $module = Registry::container()->get(ModuleService::class)->findByName('_personen_');

        return $module instanceof PersonenModule ? $module : null;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this, ModuleMenuInterface::class, $tree, $user);

        // the anniversaries are a tab of the People page now; old links lead there
        if ($this->personen() !== null) {
            return redirect(route(PersonenModule::class, ['tree' => $tree->name()]) . '#gedenktage');
        }

        $modules   = Registry::container()->get(ModuleService::class);
        $stammbaum = $modules->findByName('_stammbaum_');
        $zahlen    = $modules->findByName('_zahlen_');
        if (!$stammbaum instanceof StammbaumModule || !$zahlen instanceof ZahlenModule) {
            throw new HttpNotFoundException(I18N::translate('The Anniversaries page needs the Stammbaum and Familie in Zahlen modules.'));
        }

        $data = GraphExtractor::facts((new GraphExtractor($tree))->extract());
        $data = [
            'people'   => $data['people'],
            'families' => $data['families'],
            'urls'     => ['person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])],
            'i18n'     => $this->scriptTranslations(),
            'lang'     => I18N::languageTag(),
        ];

        return $this->viewResponse($this->name() . '::page', [
            'title' => $this->title(),
            'tree'  => $tree,
            'json'  => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            'css'   => $this->assetUrl('css/gedenktage.css'),
            'js'    => [$zahlen->assetUrl('js/stats.js'), $this->assetUrl('js/gedenktage.js')],
        ]);
    }
}
