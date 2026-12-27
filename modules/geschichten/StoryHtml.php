<?php

declare(strict_types=1);

namespace Geschichten;

use Dom\Element;
use Dom\HTMLDocument;
use Dom\Node;
use Dom\Text;
use Stammbaum\Video;

use function array_filter;
use function array_unique;
use function array_values;
use function count;
use function ctype_digit;
use function implode;
use function in_array;
use function iterator_to_array;
use function preg_match;
use function preg_split;
use function str_contains;
use function substr;
use function trim;

use const LIBXML_NOERROR;
use const PREG_SPLIT_DELIM_CAPTURE;

/**
 * The text of a story, made safe for the page. The research repo delivers it as HTML
 * (texte/<schluessel>.html); what reaches the browser is only what this class lets through:
 * the tags of running prose, links to the web, to other stories (G:<schluessel>) and to words of
 * the lexicon (L:<schluessel>, marked so the page can explain them), pictures from the story's
 * own bilder/ folder, a video of YouTube or Vimeo (a link marked class="video": the page gets the
 * video's id and plays it only when the reader asks, so nothing of theirs is loaded with the page), and
 * @I21@ turned into the person's name and link. It parses as a browser does (PHP's HTML5
 * parser), so nothing is read differently here and there. Plain PHP without webtrees, so it
 * can be tested (tests/StoriesTest.php): where a picture, a record or another story lives comes in
 * as functions.
 */
final class StoryHtml
{
    /** What prose is made of. Anything else is taken away, its words stay. */
    private const array KEEP = [
        'p', 'br', 'hr', 'h2', 'h3', 'h4', 'em', 'strong', 'i', 'b', 'u', 's', 'sub', 'sup', 'small', 'blockquote',
        'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'a', 'img', 'figure', 'figcaption', 'div', 'span', 'code', 'pre', 'abbr', 'cite', 'q',
        'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    ];

    /** What goes with everything inside it. */
    private const array DROP = [
        'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'template', 'noscript', 'svg', 'math', 'form', 'input',
        'button', 'select', 'textarea', 'link', 'meta', 'base', 'title', 'head', 'audio', 'video', 'source', 'track', 'canvas',
    ];

    /** The classes the page styles (footnotes, as in the family books). */
    private const array CLASSES = ['footnotes', 'footnote-ref', 'footnote-backref'];

    private const string HTML    = 'http://www.w3.org/1999/xhtml';
    private const string ID      = '/^[A-Za-z][A-Za-z0-9_:.-]*$/';
    private const string WEB     = '/^(https?:\/\/|mailto:)/i';
    private const string PICTURE = '/^bilder\/[^\/]+\.(jpe?g|png|gif|webp)$/';
    private const string FILE    = '/^bilder\/[^\/]+\.(jpe?g|png|gif|webp|pdf)$/';
    private const string XREF    = '/@([A-Za-z0-9_]{1,20})@/';
    /** A link to another story: G: and its schluessel (Stories::KEY). */
    private const string STORY   = '/^G:([a-z0-9]+(?:-[a-z0-9]+)*)$/';
    /** A word the lexicon explains: L: and its schluessel. */
    private const string TERM    = '/^L:([a-z0-9]+(?:-[a-z0-9]+)*)$/';
    /** How a word of the lexicon is marked in a cleaned text. */
    private const string TERM_CLASS = 'gs-term';
    /** How a text marks a link as a video to show, and how the page marks the one it plays (the theme's player.js). */
    private const string VIDEO       = 'video';
    private const string VIDEO_CLASS = 'fb-video';
    /** Ids of a text get this prefix, so a text cannot take a name the page itself uses. */
    private const string PREFIX  = 'g-';

    /**
     * @param callable(string): string                              $picture bilder/name.jpg => its address
     * @param callable(string): (array{href:string,text:string}|null) $record  xref => name and address ('' when protected), null when unknown
     * @param callable(string): (string|null)                       $story   schluessel => the story's address, null when the reader may not read it or there is none
     * @param callable(string): (string|null)                       $term    schluessel => where the lexicon explains the word, null when it does not
     */
    public static function clean(string $html, callable $picture, callable $record, callable $story, callable $term): string
    {
        $document = HTMLDocument::createFromString('<!DOCTYPE html><html><body>' . $html . '</body></html>', LIBXML_NOERROR, 'UTF-8');
        $body     = $document->body;
        if ($body === null) {
            return '';
        }

        // the page shows the title itself
        $first = $body->firstElementChild;
        if ($first !== null && $first->localName === 'h1' && trim((string) self::before($first)) === '') {
            $first->remove();
        }

        self::walk($body, $picture, $story, $term);
        self::people($body, $record);

        return $body->innerHTML;
    }

    /**
     * A cleaned text as a tree of plain values, for a page that builds its elements itself and
     * never takes HTML (the Stammbaum shows a story in the sheet beside the tree): a node is a
     * string, or `tag` (one of the tags of prose) and `kids`, with what the element says beyond
     * that: `href`, `title`, `src`, `alt`, `start`, `id`, `class`; `term` for a word of the
     * lexicon, `video` for a video's id. A link whose address is `person:<xref>` or
     * `story:<schluessel>` (the callbacks given to clean() decide what a link to a person or to a
     * story is) comes as `person` or `story` instead of an address.
     *
     * @return list<string|array<string,mixed>>
     */
    public static function tree(string $clean): array
    {
        $document = HTMLDocument::createFromString('<!DOCTYPE html><html><body>' . $clean . '</body></html>', LIBXML_NOERROR, 'UTF-8');

        return $document->body === null ? [] : self::kids($document->body);
    }

    /** @return list<string|array<string,mixed>> */
    private static function kids(Node $parent): array
    {
        $kids = [];
        foreach ($parent->childNodes as $node) {
            if ($node instanceof Text) {
                // (the line breaks between the blocks of a text are not its words)
                if (trim($node->data) !== '' || !str_contains($node->data, "\n")) {
                    $kids[] = $node->data;
                }
                continue;
            }
            if (!$node instanceof Element || $node->namespaceURI !== self::HTML || in_array($node->localName, self::DROP, true)) {
                continue;
            }
            if (!in_array($node->localName, self::KEEP, true)) {
                $kids = [...$kids, ...self::kids($node)];
                continue;
            }
            $entry = ['tag' => $node->localName, 'kids' => self::kids($node)];
            $href  = (string) $node->getAttribute('href');
            if ($node->localName === 'a' && preg_match('/^(person|story):(.+)$/', $href, $m) === 1) {
                $entry[$m[1]] = $m[2];
            } elseif ($node->localName === 'a' && $href !== '') {
                $entry['href'] = $href;
            }
            foreach (['title', 'src', 'alt', 'start', 'id', 'class'] as $name) {
                if ($node->hasAttribute($name) && ($name !== 'src' || $node->localName === 'img')) {
                    $entry[$name] = (string) $node->getAttribute($name);
                }
            }
            foreach (['term' => 'data-term', 'video' => 'data-video'] as $key => $name) {
                if ($node->hasAttribute($name)) {
                    $entry[$key] = (string) $node->getAttribute($name);
                }
            }
            if (($entry['class'] ?? '') === self::TERM_CLASS || ($entry['class'] ?? '') === self::VIDEO_CLASS) {
                unset($entry['class']); // said by `term` and `video`
            }
            $kids[] = $entry;
        }

        return $kids;
    }

    /** The text in front of an element, among its siblings. */
    private static function before(Element $element): string
    {
        $text = '';
        for ($node = $element->previousSibling; $node !== null; $node = $node->previousSibling) {
            $text .= $node->textContent;
        }

        return $text;
    }

    /**
     * The words of the lexicon a cleaned text marks, each once, in the order they come.
     *
     * @return list<string>
     */
    public static function terms(string $clean): array
    {
        // read as the page will read it: a text that merely says data-term="..." marks nothing
        $document = HTMLDocument::createFromString('<!DOCTYPE html><html><body>' . $clean . '</body></html>', LIBXML_NOERROR, 'UTF-8');
        $terms    = [];
        foreach ($document->querySelectorAll('a.' . self::TERM_CLASS . '[data-term]') as $word) {
            $terms[] = (string) $word->getAttribute('data-term');
        }

        return array_values(array_unique($terms));
    }

    private static function walk(Node $parent, callable $picture, callable $story, callable $term): void
    {
        foreach (iterator_to_array($parent->childNodes) as $node) {
            if ($node instanceof Text) {
                continue;
            }
            if (!$node instanceof Element || $node->namespaceURI !== self::HTML || in_array($node->localName, self::DROP, true)) {
                $parent->removeChild($node); // comments too
                continue;
            }
            if ($node->localName === 'h1') {
                $node = self::rename($node, 'h2');
            }
            self::walk($node, $picture, $story, $term);
            // a link to a story the reader cannot open, or to a word the lexicon does not have, is no link: its words stay
            $href = $node->localName === 'a' ? trim((string) $node->getAttribute('href')) : '';
            $word = preg_match(self::TERM, $href, $m) === 1 ? $m[1] : '';
            $to   = match (true) {
                $word !== ''                               => $term($word),
                preg_match(self::STORY, $href, $m) === 1 => $story($m[1]),
                default                                    => '',
            };
            if (!in_array($node->localName, self::KEEP, true) || $to === null) {
                $node->replaceWith(...iterator_to_array($node->childNodes));
                continue;
            }
            $video = $node->localName === 'a' && in_array(self::VIDEO, preg_split('/\s+/', (string) $node->getAttribute('class')) ?: [], true) ? Video::id($href) : '';
            self::attributes($node, $picture, (string) $to);
            if ($video !== '') {
                $node->setAttribute('href', Video::watchUrl($video));
                $node->setAttribute('class', self::VIDEO_CLASS);
                $node->setAttribute('data-video', $video);
                $node->setAttribute('data-video-inline', '');
            }
            if ($word !== '') {
                $node->setAttribute('class', self::TERM_CLASS);
                $node->setAttribute('data-term', $word);
            }
            if ($node->localName === 'img') {
                $src = (string) $node->getAttribute('src');
                if (preg_match(self::PICTURE, $src) !== 1) {
                    $parent->removeChild($node);
                    continue;
                }
                $node->setAttribute('src', $picture($src));
            }
        }
    }

    private static function rename(Element $element, string $tag): Element
    {
        $new = $element->ownerDocument->createElement($tag);
        $new->append(...iterator_to_array($element->childNodes));
        $element->replaceWith($new);

        return $new;
    }

    /** `$to`: where the element's G: or L: link leads ('' when it has none). */
    private static function attributes(Element $element, callable $picture, string $to): void
    {
        $tag = $element->localName;
        foreach (iterator_to_array($element->attributes) as $attribute) {
            $name  = $attribute->name;
            $value = trim($attribute->value);
            $keep  = match (true) {
                $name === 'id'    => preg_match(self::ID, $value) === 1 ? self::PREFIX . $value : null,
                $name === 'class' => implode(' ', array_filter(preg_split('/\s+/', $value) ?: [], static fn (string $c): bool => in_array($c, self::CLASSES, true))),
                $name === 'href' && $tag === 'a' => match (true) {
                    $to !== ''                           => $to,
                    $value !== '' && $value[0] === '#' => preg_match(self::ID, substr($value, 1)) === 1 ? '#' . self::PREFIX . substr($value, 1) : null,
                    preg_match(self::WEB, $value) === 1  => $value,
                    // a document of the story, e.g. a scan as PDF
                    preg_match(self::FILE, $value) === 1 => $picture($value),
                    default                              => null,
                },
                // checked and rewritten in walk()
                $name === 'src' && $tag === 'img' => $value,
                ($name === 'alt' && $tag === 'img') || ($name === 'title' && in_array($tag, ['a', 'img', 'abbr'], true)) => $value,
                in_array($name, ['colspan', 'rowspan'], true) && in_array($tag, ['th', 'td'], true), $name === 'start' && $tag === 'ol' => ctype_digit($value) ? $value : null,
                default => null,
            };
            if ($keep === null || $keep === '' && $name !== 'alt') {
                $element->removeAttribute($name);
            } else {
                $element->setAttribute($name, $keep);
            }
        }
    }

    /** @I21@ in the running text: the person's name, as a link when the member may see them. */
    private static function people(Node $parent, callable $record): void
    {
        foreach (iterator_to_array($parent->childNodes) as $node) {
            if ($node instanceof Element) {
                if (!in_array($node->localName, ['a', 'code', 'pre'], true)) {
                    self::people($node, $record);
                }
                continue;
            }
            if (!$node instanceof Text) {
                continue;
            }
            $parts = preg_split(self::XREF, $node->data, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [];
            if (count($parts) < 2) {
                continue;
            }
            $document = $node->ownerDocument;
            $new      = [];
            foreach ($parts as $i => $part) {
                $found = $i % 2 === 1 ? $record($part) : null;
                if ($i % 2 === 0) {
                    $new[] = $document->createTextNode($part);
                } elseif ($found === null) {
                    $new[] = $document->createTextNode('@' . $part . '@');
                } elseif ($found['href'] === '') {
                    $new[] = $document->createTextNode($found['text']);
                } else {
                    $link = $document->createElement('a');
                    $link->setAttribute('href', $found['href']);
                    $link->textContent = $found['text'];
                    $new[] = $link;
                }
            }
            $node->replaceWith(...$new);
        }
    }
}
