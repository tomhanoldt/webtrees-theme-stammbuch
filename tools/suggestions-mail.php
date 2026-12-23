<?php

/**
 * Mails a text (from standard input) to the site's administrators, with
 * webtrees' own mail settings (Verwaltung → Website → E-Mail). Run inside the
 * container by `make suggestions-notify`:
 *
 *   ... | php /opt/familienbuch/suggestions-mail.php "<subject>"
 *
 * Exits non-zero when a mail could not be sent, so the caller does not mark
 * the suggestions as reported.
 */

declare(strict_types=1);

use Fisharebest\Webtrees\Cli\Console;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\EmailService;
use Fisharebest\Webtrees\Services\UserService;
use Fisharebest\Webtrees\SiteUser;
use Fisharebest\Webtrees\Webtrees;

require '/var/www/webtrees/vendor/autoload.php';

Webtrees::new()->bootstrap();
(new Console())->bootstrap(); // database and site settings, as webtrees' own CLI does

$subject = $argv[1] ?? 'Familienbuch';
$text    = (string) stream_get_contents(STDIN);
$html    = nl2br(htmlspecialchars($text, ENT_QUOTES, 'UTF-8'));
$mail    = Registry::container()->get(EmailService::class);
$sent    = true;

foreach (Registry::container()->get(UserService::class)->administrators() as $admin) {
    $sent = $mail->send(new SiteUser(), $admin, new SiteUser(), $subject, $text, $html) && $sent;
}

exit($sent ? 0 : 1);
