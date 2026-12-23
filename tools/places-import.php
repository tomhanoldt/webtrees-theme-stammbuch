<?php

/**
 * Loads place data (GeoJSON or webtrees CSV in data/places/) into webtrees'
 * place hierarchy, with webtrees' own import, the one behind Verwaltung →
 * Ortsdaten → Importieren ("Eine Datei auf dem Server", "add and update").
 * It runs as an administrator, like tools/tree-import.php. Run inside the
 * container by `make places-import`:
 *
 *   php /opt/familienbuch/places-import.php <file name in data/places>
 */

declare(strict_types=1);

use Fisharebest\Webtrees\Cli\Console;
use Fisharebest\Webtrees\FlashMessages;
use Fisharebest\Webtrees\Http\RequestHandlers\MapDataImportAction;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\UserService;
use Fisharebest\Webtrees\Session;
use Fisharebest\Webtrees\Webtrees;
use Aura\Router\RouterContainer;
use Fisharebest\Webtrees\Http\Routes\WebRoutes;
use Psr\Http\Message\ServerRequestFactoryInterface;
use Psr\Http\Message\ServerRequestInterface;

require '/var/www/webtrees/vendor/autoload.php';

Webtrees::new()->bootstrap();
(new Console())->bootstrap(); // database and site settings, as webtrees' own CLI does

$admin = Registry::container()->get(UserService::class)->administrators()->first();
if ($admin === null) {
    fwrite(STDERR, "No administrator account.\n");
    exit(1);
}
Session::put('wt_user', $admin->id()); // the in-process session only

$file    = $argv[1] ?? '';
$request = Registry::container()->get(ServerRequestFactoryInterface::class)
    ->createServerRequest('POST', '/')
    ->withParsedBody(['source' => 'server', 'server_file' => $file, 'options' => 'addupdate'])
    ->withAttribute('base_url', '');

// The handler ends with a redirect, so it needs the request and the routes, as in a web request
// (webtrees' LoadRoutes middleware); the redirect itself is not used.
Registry::container()->set(ServerRequestInterface::class, $request);
$router = new RouterContainer('/');
Registry::container()->get(WebRoutes::class)->load($router->getMap());
Registry::container()->set(RouterContainer::class, $router);

Registry::container()->get(MapDataImportAction::class)->handle($request);

$ok = true;
foreach (FlashMessages::getMessages() as $message) {
    echo $message->text, PHP_EOL;
    $ok = $ok && $message->status !== 'danger';
}

exit($ok ? 0 : 1);
