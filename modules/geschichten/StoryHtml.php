<?php

declare(strict_types=1);

namespace Geschichten;

use Dom\Element;
use Dom\HTMLDocument;
use Dom\Node;
use Dom\Text;

use function array_filter;
use function count;
use function ctype_digit;
use function implode;
use function in_array;
use function iterator_to_array;
use function preg_match;
use function preg_split;
use function substr;
use function trim;

use const LIBXML_NOERROR;
use const PREG_SPLIT_DELIM_CAPTURE;

/**
 * The text of a story, made safe for the page. The research repo delivers it as HTML
 * (texte/<schluessel>.html); what reaches the browser is only what this class lets through:
 * the tags of running prose, links to the web and to other stories (G:<schluessel>), pictures
 * from the story's own bilder/ folder, and @I21@ turned into the person's name and link. It parses as a browser does (PHP's HTML5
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
    /** Ids of a text get this prefix, so a text cannot take a name the page itself uses. */
    private const string PREFIX  = 'g-';

    /**
     * @param callable(string): string                              $picture bilder/name.jpg => its address
     * @param callable(string): (array{href:string,text:string}|null) $record  xref => name and address ('' when protected), null when unknown
     * @param callable(string): (string|null)                       $story   schluessel => the story's address, null when the reader may not read it or there is none
     */
    public static function clean(string $html, callable $picture, callable $record, callable $story): string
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

        self::walk($body, $picture, $story);
        self::people($body, $record);

        return $body->innerHTML;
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

    private static function walk(Node $parent, callable $picture, callable $story): void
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
            self::walk($node, $picture, $story);
            // a link to a story the reader cannot open is no link: its words stay
            $tale = $node->localName === 'a' && preg_match(self::STORY, trim((string) $node->getAttribute('href')), $m) === 1 ? $story($m[1]) : '';
            if (!in_array($node->localName, self::KEEP, true) || $tale === null) {
                $node->replaceWith(...iterator_to_array($node->childNodes));
                continue;
            }
            self::attributes($node, $picture, (string) $tale);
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

    /** `$tale`: where the element's G: link leads ('' when it has none). */
    private static function attributes(Element $element, callable $picture, string $tale): void
    {
        $tag = $element->localName;
        foreach (iterator_to_array($element->attributes) as $attribute) {
            $name  = $attribute->name;
            $value = trim($attribute->value);
            $keep  = match (true) {
                $name === 'id'    => preg_match(self::ID, $value) === 1 ? self::PREFIX . $value : null,
                $name === 'class' => implode(' ', array_filter(preg_split('/\s+/', $value) ?: [], static fn (string $c): bool => in_array($c, self::CLASSES, true))),
                $name === 'href' && $tag === 'a' => match (true) {
                    $tale !== ''                         => $tale,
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
