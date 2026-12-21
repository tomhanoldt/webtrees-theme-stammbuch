<?php

/**
 * Runs webtrees' own `tree-import` as an administrator. The tree requires
 * login (wt_gedcom.private), and webtrees' CLI, which runs without a user,
 * cannot see such a tree. As an administrator it can, so nothing needs to be
 * switched off for an import. Run inside the container by `make tree-import`:
 *
 *   php /opt/familienbuch/tree-import.php <tree> <gedcom file>
 */

declare(strict_types=1);

use Fisharebest\Webtrees\Cli\Console;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\UserService;
use Fisharebest\Webtrees\Session;
use Fisharebest\Webtrees\Webtrees;
use Symfony\Component\Console\Input\ArgvInput;

require '/var/www/webtrees/vendor/autoload.php';

Webtrees::new()->bootstrap();
$console = (new Console())->loadCommands()->bootstrap();

$admin = Registry::container()->get(UserService::class)->administrators()->first();
if ($admin === null) {
    fwrite(STDERR, "No administrator account: cannot import into a tree that requires login.\n");
    exit(1);
}
Session::put('wt_user', $admin->id()); // CLI has no session cookie; this is the in-process session only

exit($console->run(new ArgvInput(['index.php', 'tree-import', $argv[1] ?? '', $argv[2] ?? ''])));
