<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Fisharebest\Webtrees\DB;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * How the instance is asked for a page of an export, so that asking leaves no trace and every
 * address of the instance in the answer can be told for certain. As middleware, after the
 * configuration is read:
 *
 *   - Every address the instance writes into a page starts with BASE, an address no page
 *     really has, and is a path (never `index.php?route=`), whatever the instance itself is
 *     set to. So there is one form of address to turn into a path of the folder, and what is
 *     left of BASE in a file is found by looking for one word, however it is escaped.
 *   - Whatever a page writes to the database while it is made (webtrees counts visits, and a
 *     tree without blocks gets its blocks on the first visit) is taken back: the page is made
 *     inside a transaction that is always rolled back.
 */
final class Instance implements MiddlewareInterface
{
    public const string HOST = 'stammbuch-export.invalid';
    public const string BASE = 'http://' . self::HOST;

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $request = $request->withAttribute('base_url', self::BASE)->withAttribute('rewrite_urls', '1');

        DB::connection()->beginTransaction();
        try {
            return $handler->handle($request);
        } finally {
            DB::connection()->rollBack();
        }
    }
}
