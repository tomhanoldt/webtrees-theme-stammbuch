<?php

declare(strict_types=1);

namespace Personen;

use Aura\Router\Route;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\GedcomRecord;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\Http\RequestHandlers\SearchQuickAction;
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
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Stammbaum\GraphExtractor;
use Stammbaum\ModuleTranslations;
use Stammbaum\StammbaumModule;

use function json_encode;
use function redirect;
use function route;

/**
 * Personen: everyone in the tree on one page, found while typing, filtered
 * with one click, and the pictures as a gallery. Replaces webtrees' lists and
 * search forms. It reads the same privacy-filtered data as the Stammbaum
 * (modules/stammbaum), which must be installed and enabled; every person
 * opens there. The search field in the page header leads here too.
 */
class PersonenModule extends AbstractModule implements ModuleCustomInterface, ModuleMenuInterface, MiddlewareInterface, RequestHandlerInterface
{
    use ModuleCustomTrait, ModuleTranslations {
        ModuleTranslations::customTranslations insteadof ModuleCustomTrait;
    }
    use ModuleMenuTrait;

    protected const string ROUTE_URL = '/tree/{tree}/personen';

    private const string STAMMBAUM = '_stammbaum_';

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        Registry::routeFactory()->routeMap()
            ->get(static::class, static::ROUTE_URL, $this)
            ->extras(['middleware' => [AuthNotRobot::class]]);
    }

    public function title(): string
    {
        return I18N::translate('People');
    }

    public function description(): string
    {
        return I18N::translate('Everyone on one page, search while typing, filters with one click, and the pictures. Needs the Stammbaum module.');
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
        return 3;
    }

    public function getMenu(Tree $tree): Menu|null
    {
        return new Menu($this->title(), route(static::class, ['tree' => $tree->name()]), 'menu-list');
    }

    /**
     * The header's quick search (webtrees' SearchQuickAction) shows the
     * matches here instead of on the old search form. An XREF still goes
     * straight to its record, as before.
     */
    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $route = $request->getAttribute('route');
        if (!$route instanceof Route || $route->name !== SearchQuickAction::class) {
            return $handler->handle($request);
        }

        $tree   = Validator::attributes($request)->tree();
        $query  = Validator::parsedBody($request)->string('query');
        $record = Registry::gedcomRecordFactory()->make($query, $tree);
        if ($record instanceof GedcomRecord && $record->canShow()) {
            return $handler->handle($request);
        }

        return redirect(route(static::class, ['tree' => $tree->name(), 'q' => $query]));
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this, ModuleMenuInterface::class, $tree, $user);

        $stammbaum = Registry::container()->get(ModuleService::class)->findByName(self::STAMMBAUM);
        if (!$stammbaum instanceof StammbaumModule) {
            throw new HttpNotFoundException(I18N::translate('The People page needs the Stammbaum module.'));
        }

        $data = (new GraphExtractor($tree))->extract();
        $data = [
            'people'   => $data['people'],
            'families' => $data['families'],
            'media'    => $data['media'],
            'urls'     => ['person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])],
            'i18n'     => $this->scriptTranslations(),
            'lang'     => I18N::languageTag(),
        ];

        return $this->viewResponse($this->name() . '::page', [
            'title' => $this->title(),
            'tree'  => $tree,
            'json'  => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            'css'   => $this->assetUrl('css/personen.css'),
            'js'    => [$stammbaum->assetUrl('js/graph.js'), $this->assetUrl('js/personen.js')],
        ]);
    }
}
