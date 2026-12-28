<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Fisharebest\Webtrees\Contracts\UserInterface;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\TreeService;
use Fisharebest\Webtrees\Session;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\User;
use Illuminate\Support\Collection;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use ReflectionProperty;

/**
 * The pages of an export are read as a member of the family who is linked to the person the
 * export is for. That member is made up: they are in no table, and nothing is written to make
 * them. Four things make webtrees see them, all in this process only:
 *
 *   - the id of the signed-in user is set where webtrees looks for it (the session's values,
 *     which without a session handler are a plain array);
 *   - webtrees looks a user up by id through a cache: the made-up user is put there, so the
 *     look-up finds them and never asks the database;
 *   - which trees someone may open, webtrees asks the database (the roles stand in a table)
 *     and keeps the answer in the same cache: the answer is put there, and it is the one tree
 *     the export is of;
 *   - what a user is in a tree (their role, their own person) is read through a cache inside
 *     the tree: it is filled for the made-up user. This is the one place that reaches into
 *     webtrees' insides (a private property, through reflection): there is no way to say it
 *     without writing to the database.
 *
 * It runs as middleware, after the database is there and before anything asks who is signed in.
 */
final class Member implements MiddlewareInterface
{
    /** An id no account has: the accounts of an instance count up from 1. */
    public const int ID = 2000000000;

    public function __construct(private readonly string $tree, private readonly string $xref)
    {
    }

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        Session::put('wt_user', self::ID);
        $user = Registry::cache()->array()->remember('user-' . self::ID, static fn (): User => new User(self::ID, 'export', 'Export', 'export@invalid'));
        // (what webtrees' own session middleware hands on, without its session and without noting when the user was last seen)
        Registry::container()->set(UserInterface::class, $user);
        $request = $request->withAttribute('user', $user);

        $trees = DB::table('gedcom')->where('gedcom_id', '>', 0)->where('gedcom_name', '=', $this->tree)->get()
            ->map(Tree::fromDB(...))
            ->mapWithKeys(static fn (Tree $tree): array => [$tree->name() => $tree]);
        Registry::cache()->array()->remember('all-trees', static fn (): Collection => $trees);

        $tree = Registry::container()->get(TreeService::class)->all()->get($this->tree);
        if ($tree instanceof Tree) {
            // a member who may read and not edit, and whose own person is the one the export is for
            $settings = [UserInterface::PREF_TREE_ROLE => UserInterface::ROLE_MEMBER, UserInterface::PREF_TREE_ACCOUNT_XREF => $this->xref];
            $cache    = new ReflectionProperty(Tree::class, 'user_preferences');
            $cache->setValue($tree, [self::ID => $settings] + $cache->getValue($tree));
        }

        return $handler->handle($request);
    }
}
