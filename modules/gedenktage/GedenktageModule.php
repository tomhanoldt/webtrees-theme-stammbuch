<?php

declare(strict_types=1);

namespace Gedenktage;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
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
use Psr\Http\Server\RequestHandlerInterface;
use Stammbaum\GraphExtractor;
use Stammbaum\StammbaumModule;
use Zahlen\ZahlenModule;

use function json_encode;
use function route;

/**
 * Gedenktage: the coming birthdays, wedding days and days of death for a
 * year ahead, in place of webtrees' calendar forms. The dates are worked out
 * in the browser by the anniversaries of modules/zahlen (stats.js) from the
 * Stammbaum's privacy-filtered data, so both modules must be enabled.
 */
class GedenktageModule extends AbstractModule implements ModuleCustomInterface, ModuleMenuInterface, RequestHandlerInterface
{
    use ModuleCustomTrait;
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
        return 'Gedenktage';
    }

    public function description(): string
    {
        return 'Geburtstage, Hochzeitstage und Todestage des kommenden Jahres. Braucht die Module Stammbaum und Familie in Zahlen.';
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

    public function getMenu(Tree $tree): Menu|null
    {
        return new Menu($this->title(), route(static::class, ['tree' => $tree->name()]), 'menu-calendar');
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this, ModuleMenuInterface::class, $tree, $user);

        $modules   = Registry::container()->get(ModuleService::class);
        $stammbaum = $modules->findByName('_stammbaum_');
        $zahlen    = $modules->findByName('_zahlen_');
        if (!$stammbaum instanceof StammbaumModule || !$zahlen instanceof ZahlenModule) {
            throw new HttpNotFoundException('Gedenktage braucht die Module Stammbaum und Familie in Zahlen.');
        }

        $data = (new GraphExtractor($tree))->extract();
        $data = [
            'people'   => $data['people'],
            'families' => $data['families'],
            'urls'     => ['person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])],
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
