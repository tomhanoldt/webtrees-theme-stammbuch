<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Fisharebest\Webtrees\Cache;
use Fisharebest\Webtrees\Contracts\CacheFactoryInterface;
use Fisharebest\Webtrees\Registry;
use Illuminate\Support\Collection;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use ReflectionObject;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

/**
 * Every page of an export is made in one process, and webtrees is written for one page per
 * process: what it works out for a page it keeps "for this request", which in an export is for
 * every page after. So the notes, the sources and the media on a person's page were those of
 * the first person asked for (two tabs keep their facts in themselves, the third in the cache of
 * the request under a key that does not name the person).
 *
 * Each page of an export therefore begins as a request begins:
 *   - with an empty cache of the request (what webtrees keeps in files stays its own);
 *   - with the modules it had, because their files can be loaded only once in a process, but
 *     without what a module kept of the page before (a `facts` it fills on first use).
 *
 * It stands at the start of the way of a page (tools/export.php), before the made-up member is
 * put where webtrees looks it up. What else may be kept, here or in a later version of
 * webtrees, the export looks for itself: it makes some pages twice, in another order (Order.php).
 */
final class Fresh implements MiddlewareInterface
{
    /** webtrees' own factory of caches: what it keeps in files is left to it */
    private CacheFactoryInterface|null $files = null;

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        // (asked under the key webtrees keeps them under; null before the first page has loaded them)
        $modules     = Registry::cache()->array()->remember('all-modules', static fn (): Collection|null => null);
        $this->files ??= Registry::cache();

        Registry::cache(new class ($this->files) implements CacheFactoryInterface {
            private readonly ArrayAdapter $array;

            public function __construct(private readonly CacheFactoryInterface $files)
            {
                $this->array = new ArrayAdapter(0, false);
            }

            public function array(): Cache
            {
                return new Cache($this->array);
            }

            public function file(): Cache
            {
                return $this->files->file();
            }
        });

        if ($modules instanceof Collection) {
            foreach ($modules as $module) {
                for ($class = new ReflectionObject($module); $class !== false; $class = $class->getParentClass()) {
                    if ($class->hasProperty('facts') && $class->getProperty('facts')->getType()?->allowsNull() === true) {
                        $class->getProperty('facts')->setValue($module, null);
                    }
                }
            }
            Registry::cache()->array()->remember('all-modules', static fn (): Collection => $modules);
        }

        return $handler->handle($request);
    }
}
