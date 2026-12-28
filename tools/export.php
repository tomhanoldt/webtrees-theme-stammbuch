<?php

/**
 * The static export (docs/specs/static-export.md): the app for one person as a folder that opens
 * without a server. Run inside the container by `make export`:
 *
 *   php /opt/familienbuch/export.php <tree> <xref of the person>  >  the folder, as a tar stream
 *
 * It reads the pages as the app's own handlers make them, as a member of the family who is
 * linked to that person and who is made up for the run (tools/export/Member.php). It writes
 * nothing to the database: no session handler, no housekeeping and no transaction are part of
 * the way a page takes here. The folder is built in a temporary place of this run and handed
 * over on the standard output as a tar stream; what it says goes to the standard error.
 */

declare(strict_types=1);

use Fisharebest\Webtrees\Http\Dispatcher;
use Fisharebest\Webtrees\Http\Middleware\BaseUrl;
use Fisharebest\Webtrees\Http\Middleware\BootModules;
use Fisharebest\Webtrees\Http\Middleware\HandleExceptions;
use Fisharebest\Webtrees\Http\Middleware\LoadRoutes;
use Fisharebest\Webtrees\Http\Middleware\ReadConfigIni;
use Fisharebest\Webtrees\Http\Middleware\RegisterGedcomTags;
use Fisharebest\Webtrees\Http\Middleware\Router;
use Fisharebest\Webtrees\Http\Middleware\UseDatabase;
use Fisharebest\Webtrees\Http\Middleware\UseLanguage;
use Fisharebest\Webtrees\Http\Middleware\UseTheme;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Webtrees;
use Psr\Http\Message\ServerRequestFactoryInterface;
use Familienbuch\Export\Member;

require '/var/www/webtrees/vendor/autoload.php';
require __DIR__ . '/export/Member.php';

$say = static function (string $line): void {
    fwrite(STDERR, $line . "\n");
};

[, $tree, $xref] = $argv + [1 => '', 2 => ''];
if ($tree === '' || $xref === '') {
    $say('usage: export.php <tree> <xref of the person>');
    exit(2);
}

// the folder of this run, removed again whatever happens
$out = sys_get_temp_dir() . '/stammbuch-export-' . bin2hex(random_bytes(6));
if (!mkdir($out, 0o700)) {
    $say("cannot make $out");
    exit(1);
}
register_shutdown_function(static function () use ($out): void {
    $all = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($out, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($all as $entry) {
        $entry->isDir() ? rmdir($entry->getPathname()) : unlink($entry->getPathname());
    }
    rmdir($out);
});

Webtrees::new()->bootstrap();

// The way of a page: what a page needs to be made, and nothing that writes.
$way = [
    ReadConfigIni::class,
    BaseUrl::class,
    HandleExceptions::class,
    UseDatabase::class,
    new Member($tree, $xref),
    UseLanguage::class,
    UseTheme::class,
    LoadRoutes::class,
    RegisterGedcomTags::class,
    BootModules::class,
    Router::class,
];

/** One page of the instance, as the made-up member gets it. Anything but a page is an error: an export has no half pages. */
$page = static function (string $path) use ($way): string {
    $request  = Registry::container()->get(ServerRequestFactoryInterface::class)->createServerRequest('GET', 'http://export.invalid' . $path, ['REMOTE_ADDR' => '127.0.0.1']);
    $response = Dispatcher::dispatch($way, $request);
    if ($response->getStatusCode() !== 200) {
        throw new RuntimeException($path . ' answered ' . $response->getStatusCode() . ' ' . $response->getHeaderLine('location'));
    }

    return (string) $response->getBody();
};

try {
    file_put_contents($out . '/index.html', $page('/tree/' . rawurlencode($tree)));
    file_put_contents($out . '/stammbaum.html', $page('/tree/' . rawurlencode($tree) . '/stammbaum/' . rawurlencode($xref)));
} catch (Throwable $error) {
    $say('ERROR: ' . $error->getMessage());
    exit(1);
}

// hand the folder over
passthru('tar -c -C ' . escapeshellarg($out) . ' .', $status);
exit($status);
