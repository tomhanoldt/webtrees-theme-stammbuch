<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Fisharebest\Webtrees\Auth;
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
use RuntimeException;
use Stammbaum\Export;

/**
 * The pages of an export are read as a member of the family who is linked to the person the
 * export is for. That member is made up: they are in no table, and nothing is written to make
 * them. Four things make webtrees see them, all in this process only, and all of them reach
 * into how webtrees 2.2 works inside (which is why tools/export.php runs only with a version
 * of webtrees it was tried with):
 *
 *   - the id of the signed-in user is set where webtrees looks for it (the session's values,
 *     which without a session handler are a plain array);
 *   - webtrees looks a user up by id through a cache: the made-up user is put there, so the
 *     look-up finds them and never asks the database;
 *   - which trees someone may open, webtrees asks the database (the roles stand in a table)
 *     and keeps the answer in the same cache: the answer is put there, and it is the one tree
 *     the export is of;
 *   - what a user is in a tree (their role, their own person) is read through a cache inside
 *     the tree: it is filled for the made-up user (a private property, through reflection).
 *
 * The member may read and not edit. The accounts of a real family can usually suggest
 * changes; the made-up member cannot, so a page has nothing that edits, and shows the tree as
 * it is accepted, without what waits to be checked.
 *
 * It runs as middleware, after the database is there and before anything asks who is signed
 * in, and it refuses to go on when webtrees does not see what it set up.
 */
final class Member implements MiddlewareInterface
{
    /** An id no account has: the accounts of an instance count up from 1. */
    public const int ID = 2000000000;

    /**
     * @param string $language the language the member reads the pages in (a tag of webtrees, as `es`); '' for the one the instance shows by itself
     * @param string $title    what the pages call the tree; '' for the title the instance gives it
     */
    public function __construct(private readonly string $tree, private readonly string $xref, private readonly string $language = '', private readonly string $title = '')
    {
    }

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        Session::put('wt_user', self::ID);
        // (the language a reader chose last is where webtrees looks first)
        if ($this->language !== '') {
            Session::put('language', $this->language);
        }
        // (no name and no address: where a page would show the reader's own, it has nothing to show)
        $user = Registry::cache()->array()->remember('user-' . self::ID, static fn (): User => new User(self::ID, '', '', ''));
        // (what webtrees' own session middleware hands on, without its session and without noting when the user was last seen)
        Registry::container()->set(UserInterface::class, $user);
        $request = $request->withAttribute('user', $user);

        $trees = DB::table('gedcom')->where('gedcom_id', '>', 0)->where('gedcom_name', '=', $this->tree)->get()
            // (the tree as the pages of this run know it: under another title, where the export names one)
            ->each(function (object $row): void {
                $row->title = $this->title !== '' ? $this->title : $row->title;
            })
            ->map(Tree::fromDB(...))
            ->mapWithKeys(static fn (Tree $tree): array => [$tree->name() => $tree]);
        Registry::cache()->array()->remember('all-trees', static fn (): Collection => $trees);

        $tree = Registry::container()->get(TreeService::class)->all()->get($this->tree);
        if (!$tree instanceof Tree) {
            throw new RuntimeException('there is no tree "' . $this->tree . '"');
        }
        $settings = [UserInterface::PREF_TREE_ROLE => UserInterface::ROLE_MEMBER, UserInterface::PREF_TREE_ACCOUNT_XREF => $this->xref];
        $cache    = new ReflectionProperty(Tree::class, 'user_preferences');
        $cache->setValue($tree, [self::ID => $settings] + $cache->getValue($tree));

        if (
            Auth::id() !== self::ID || !Auth::isMember($tree) || Auth::isEditor($tree)
            || $tree->getUserPreference(Auth::user(), UserInterface::PREF_TREE_ACCOUNT_XREF) !== $this->xref
            || !Export::on()
        ) {
            throw new RuntimeException('webtrees does not see the made-up member of the export as set up (tools/export/Member.php): nothing is read');
        }

        return $handler->handle($request);
    }
}
