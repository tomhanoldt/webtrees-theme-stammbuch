<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Fisharebest\Webtrees\Module\ModuleTabInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\ModuleService;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use ReflectionObject;

/**
 * Every page of an export is made in one process, and webtrees is written for one page per
 * process: two of its tabs on a person's page (notes, sources) keep the facts of the first person
 * they are asked for and hand them out for everyone after. In an export that put one person's
 * notes and sources on the page of every other. Before each page, whatever a tab of a person's
 * page has kept (a `facts` it fills on first use) is forgotten again.
 *
 * It stands after BootModules in the way of a page (tools/export.php). That each person's page
 * shows that person's own notes and sources is what `make export-test` looks at (check.js).
 */
final class Fresh implements MiddlewareInterface
{
    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        foreach (Registry::container()->get(ModuleService::class)->findByInterface(ModuleTabInterface::class, true) as $module) {
            for ($class = new ReflectionObject($module); $class !== false; $class = $class->getParentClass()) {
                if ($class->hasProperty('facts') && $class->getProperty('facts')->getType()?->allowsNull() === true) {
                    $class->getProperty('facts')->setValue($module, null);
                }
            }
        }

        return $handler->handle($request);
    }
}
