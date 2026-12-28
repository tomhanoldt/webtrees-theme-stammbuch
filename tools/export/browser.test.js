'use strict';
// The browser's part of `make export-test`: the export of the made-up family for I4 (as check.js
// knows it), opened from its folder as a relative opens it, by a double click: in Chromium, in
// Firefox and in WebKit (the engine of Safari). What check.js cannot see is tried here: that a
// page's scripts run without a server, that what a page loads arrives, that a click leads on.
//
// Run by node in the browsers' image with the folder at /export. Nothing outside the folder is
// asked for: a map's tiles are refused, as for a reader without a connection.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const browsers = require('playwright-core');

const ROOT = process.env.EXPORT || '/export';
const at = (file, query = '') => `file://${path.join(ROOT, file)}${query}`;
const pages = fs.readdirSync(path.join(ROOT, 'seiten'));
const first = start => pages.find(f => f.startsWith(start));

for (const engine of (process.env.ENGINES || 'chromium firefox webkit').split(' ')) {
  describe(engine, { timeout: 180000 }, () => {
    let browser;
    before(async () => { browser = await browsers[engine].launch(); });
    after(async () => { await browser.close(); });

    // A page of the export, with everything that went wrong on it written down: a script that
    // threw, an error in the console, a file of the folder that did not load.
    async function open(file, query = '') {
      const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 1280, height: 900 } });
      // (what is there is there at once, from a folder: a wait that lasts is a failure)
      context.setDefaultTimeout(8000);
      await context.route(url => !url.protocol.startsWith('file'), route => route.abort());
      const page = await context.newPage();
      const wrong = [];
      page.on('pageerror', error => wrong.push(`script: ${error.message}`));
      page.on('console', message => {
        // (a tile the test refused, or one a reader without a connection does not get)
        if (message.type() === 'error' && !/Failed to load resource|net::ERR_FAILED|access control checks|due to access control/i.test(message.text())) wrong.push(`console: ${message.text()}`);
      });
      page.on('requestfailed', request => { if (request.url().startsWith('file:')) wrong.push(`missing: ${request.url().replace(`file://${ROOT}/`, '')}`); });
      await page.goto(at(file, query));
      return { page, wrong, close: () => context.close() };
    }
    const clean = (wrong, where) => assert.deepEqual(wrong, [], `${where}: nothing went wrong`);
    // A picture as the browser shows it: loaded, and of a kind it can draw. (A picture further
    // down the page is only fetched when it comes into view.)
    async function shown(picture, what) {
      await picture.scrollIntoViewIfNeeded();
      const width = await picture.evaluate(img => new Promise(done => {
        if (img.complete) { done(img.naturalWidth); return; }
        img.addEventListener('load', () => done(img.naturalWidth));
        img.addEventListener('error', () => done(0));
      }));
      assert.ok(width > 0, what);
    }

    test('a double click on index.html leads to the Start page', async () => {
      const { page, wrong, close } = await open('index.html');
      await page.waitForURL(/seiten\/index\.html$/);
      await assert.doesNotReject(page.locator('h1, h2').filter({ hasText: 'Hallo Fritz' }).first().waitFor());
      clean(wrong, 'Start');
      await close();
    });

    test('every kind of page opens and its scripts run', async () => {
      for (const [file, query, shows] of [
        ['seiten/index.html', '', '.fz-tile, .fz-stat, #fz-data'],
        ['seiten/stammbaum.html', '', '#lupe-person'],
        ['seiten/stammbaum.html', '?person=I9&ansicht=lupe', '#lupe-person'],
        ['seiten/stammbaum.html', '?person=I9&ansicht=zeit', '#lupe-person'],
        ['seiten/personen.html', '', '.pz-cards li'],
        ['seiten/personen.html', '#statistik', '.pz-cards li'],
        ['seiten/geschichten.html', '', '.gs-tile'],
        ['seiten/geschichte-der-brief-aus-der-backstube.html', '', '.gs-text, article'],
        ['seiten/geschichte-der-brief-aus-der-backstube.en.html', '', '.gs-text, article'],
        ['seiten/lexikon.html', '', '#content'],
        ['seiten/aufgaben.html', '', '.au-card, .au-row'],
        [`seiten/${first('aufgabe-I4-')}`, '', '#au-state'],
        ['seiten/person-I4.html', '', '#belege'],
      ]) {
        const { page, wrong, close } = await open(file, query);
        await page.locator(shows).first().waitFor({ state: 'attached' });
        await page.waitForLoadState('load');
        clean(wrong, file + query);
        await close();
      }
    });

    test('the tree: whom the address names, what stands behind them, another view', async () => {
      const { page, wrong, close } = await open('seiten/stammbaum.html', '?person=I4&ansicht=baum');
      await page.locator('#lupe-person', { hasText: 'Fritz Becker' }).waitFor();
      assert.match(await page.title(), /Fritz Becker/);
      // their details arrive from a file of the folder, and the ways in show what is there
      const proof = page.locator('#lupe-person .pd-way-in', { hasText: 'Belege' });
      await proof.waitFor();
      await proof.click();
      const sheet = page.locator('#lupe-sheet');
      await sheet.locator('.src').first().waitFor();
      assert.ok(await sheet.locator('.src').count() >= 2, 'the sources');
      await shown(sheet.locator('.thumb img').first(), 'a facsimile');
      await page.keyboard.press('Escape');
      // the views
      await page.locator('label:has(input[name="lupe-view"][value="lens"])').click();
      await page.locator('#lupe[data-view="lens"]').waitFor();
      await page.locator('label:has(input[name="lupe-view"][value="time"])').click();
      await page.locator('#lupe[data-view="time"]').waitFor();
      clean(wrong, 'the tree');
      await close();

      // someone else, named by the address of the one file
      const other = await open('seiten/stammbaum.html', '?person=I9');
      await other.page.locator('#lupe-person', { hasText: 'Max Becker' }).waitFor();
      assert.match(await other.page.title(), /Max Becker/);
      clean(other.wrong, 'the tree for someone else');
      await other.close();
    });

    test('the search in the header: names while typing, all matches on the People page', async () => {
      const { page, wrong, close } = await open('seiten/lexikon.html');
      // (the field folds away behind the magnifier when the page has loaded: a reader clicks after that)
      await page.locator('#quick-search').waitFor({ state: 'hidden' });
      await page.locator('.wt-header-search-button').click();
      await page.locator('#quick-search').fill('Clara');
      await page.locator('#quick-search-list [role=option]').first().waitFor();
      assert.ok(await page.locator('#quick-search-list [role=option]').count() >= 3, 'the names come from a file of the folder');
      await page.locator('#quick-search').press('Enter');
      await page.waitForURL(/seiten\/personen\.html\?q=Clara$/);
      await page.locator('.pz-cards li').first().waitFor();
      assert.equal(await page.locator('.pz-cards li').count(), 8);
      clean(wrong, 'the search');
      await close();
    });

    test('a story: its text, its picture, and someone outside named in words', async () => {
      const { page, wrong, close } = await open('seiten/geschichte-der-brief-aus-der-backstube.html');
      await shown(page.locator('img[src$="brief-1926.webp"]').first(), 'the picture of the story');
      clean(wrong, 'a story');
      await close();

      const named = await open('seiten/geschichte-ein-lehrerhaus.html');
      const line = named.page.locator('p', { hasText: 'Die Nachbarin Hedwig Fremd sah vom Fenster aus zu.' });
      await line.waitFor();
      assert.equal(await line.locator('a').count(), 0, 'a name, not a link');
      clean(named.wrong, 'a story that names someone outside');
      await named.close();
    });

    test('a map without a connection: borders, coasts and rivers under it, the countries and the places of the story by name', async () => {
      // (the test refuses everything outside the folder: these maps get no tiles)
      const { page, wrong, close } = await open('seiten/geschichte-der-brief-aus-der-backstube.html');
      const map = page.locator('#gs-map');
      await map.locator('.leaflet-fb-outline-pane path.fb-outline-land').first().waitFor({ state: 'attached' });
      assert.ok(await map.locator('path.fb-outline-land').count() > 20, 'the countries in view');
      assert.ok(await map.locator('path.fb-outline-river').count() > 0, 'the rivers');
      const level = pane => map.evaluate((el, pane) => Number(getComputedStyle(el.querySelector(`.leaflet-${pane}-pane`)).zIndex), pane);
      assert.ok(await level('fb-outline') < await level('fb-outline-names') && await level('fb-outline-names') < await level('tile'), 'the land, over it the names, and both under the tiles: with a connection they cover it');
      for (const place of ['Mühlbach', 'Lindenberg']) await map.locator('.fb-outline-place:visible', { hasText: place }).waitFor();
      // a name is what is seen where it stands: nothing of the map lies over it
      assert.equal(await map.evaluate(el => {
        const name = el.querySelector('.fb-outline-place'), box = name.getBoundingClientRect();
        for (const pane of el.querySelectorAll('.leaflet-pane')) pane.style.pointerEvents = 'auto';
        name.style.pointerEvents = 'auto';
        return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === name;
      }), true, 'a place\'s name is not covered');
      // (the map is close: the country's own name is out of sight, so the corner says where this is)
      await map.locator('.fb-outline-here:visible', { hasText: 'Deutschland' }).waitFor();
      // further out the countries carry their names themselves; the one the map is in keeps its
      // name in the corner where the places' names lie on its own
      // (one step at a time: a click while the map still moves is not heard)
      for (let i = 0; i < 5; i++) { await map.locator('.leaflet-control-zoom-out').click(); await page.waitForTimeout(400); }
      await map.locator('.fb-outline-country:visible').nth(2).waitFor();
      assert.equal(await map.locator('.fb-outline-name:visible', { hasText: 'Deutschland' }).count(), 1, 'said once: by itself or in the corner');
      // names do not lie on one another: of those shown no two overlap
      const overlaps = await map.evaluate(el => {
        const boxes = [...el.querySelectorAll('.fb-outline-name:not([hidden])')].map(n => n.getBoundingClientRect()).filter(b => b.width > 0);
        return boxes.filter((a, i) => boxes.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length;
      });
      assert.equal(overlaps, 0);
      clean(wrong, 'a story with a map');
      await close();

      // the map of all stories, and the one beside the tree: the same outline
      const all = await open('seiten/geschichten.html');
      await all.page.locator('#gs-overview-map path.fb-outline-land').first().waitFor({ state: 'attached' });
      await all.page.locator('#gs-overview-map .fb-outline-place:visible').first().waitFor();
      clean(all.wrong, 'the stories');
      await all.close();
    });

    test('a person\'s places on webtrees\' own map, without a connection: the outline under it, and the names keep up while its pins gather and part', async () => {
      const { page, wrong, close } = await open('seiten/person-I4.html');
      const map = page.locator('#wt-map');
      await map.scrollIntoViewIfNeeded();
      await map.locator('path.fb-outline-land').first().waitFor({ state: 'attached' });
      // (the made-up places lie in the middle of Germany)
      const country = map.locator('.fb-outline-name:visible', { hasText: 'Deutschland' });
      await country.first().waitFor();
      const names = () => map.locator('.fb-outline-place').count();
      const before = await names();
      assert.ok(before > 0, 'a name beside a pin');
      // out and in again, twice: webtrees gathers pins that lie close into one and lets them go
      // again, gliding them to their places; a name comes and goes with its pin, none is left
      // behind or made twice, and where this is stays said
      for (let round = 0; round < 2; round++) {
        for (const way of ['out', 'out', 'out', 'in', 'in', 'in']) { await map.locator(`.leaflet-control-zoom-${way}`).click(); await page.waitForTimeout(500); }
        assert.equal(await country.count(), 1, `round ${round + 1}: the country is said once`);
      }
      assert.equal(await names(), before, 'as many names as before');
      clean(wrong, 'a person with places');
      await close();
    });

    test('a task: its page is drawn, and it is handed in or asked about by e-mail', async () => {
      const { page, wrong, close } = await open('seiten/aufgaben.html');
      // (somebody has taken it: it is among the tasks of others)
      await page.locator('button', { hasText: 'Bei anderen' }).click();
      const task = page.locator('a', { hasText: 'Nach dem alten Fotoalbum fragen' }).first();
      await task.waitFor();
      await task.click();
      await page.waitForURL(/seiten\/aufgabe-I4-[0-9a-f]+\.html$/);
      await page.locator('#au-state', { hasText: 'Übernommen' }).waitFor();
      const hand = page.locator('#au-state a', { hasText: 'Aufgabe abgeben' });
      const mail = new URL(await hand.getAttribute('href'));
      assert.equal(mail.protocol, 'mailto:');
      assert.equal(mail.pathname, 'kontakt@example.org');
      assert.equal(mail.searchParams.get('subject'), 'Aufgabe abgegeben: Nach dem alten Fotoalbum fragen');
      assert.match(mail.searchParams.get('body'), /Das kam dabei heraus:[\s\S]*Aufgabe: Nach dem alten Fotoalbum fragen\r\nBetrifft: Fritz Becker\r\nKennung: I4\/[0-9a-f]+$/);
      const ask = new URL(await page.locator('#au-state a', { hasText: 'Weitere Informationen' }).getAttribute('href'));
      assert.equal(ask.searchParams.get('subject'), 'Frage zur Aufgabe: Nach dem alten Fotoalbum fragen');
      assert.equal(await page.locator('#au-state button').count(), 0, 'nothing to press that would need the server');
      clean(wrong, 'a task');
      await close();
    });

    test('a person\'s own page: the evidence is drawn, a relative leads on, the foot says what this is', async () => {
      const { page, wrong, close } = await open('seiten/person-I4.html');
      const proof = page.locator('#belege');
      await proof.locator('.src').first().waitFor();
      assert.ok(await proof.locator('.src').count() >= 2);
      await shown(proof.locator('.thumb img').first(), 'a facsimile');
      // a note that names someone of the family and someone outside: a link, and words
      const note = proof.locator('.sheet-note', { hasText: 'Kandidat für den Paten war lange Konrad Fremd' });
      await note.waitFor();
      assert.equal(await note.locator('a', { hasText: 'Konrad' }).count(), 0);
      // the foot
      const foot = page.locator('footer');
      assert.equal(await foot.locator('a[download]').getAttribute('href'), '../familie.ged');
      assert.match(await foot.locator('a', { hasText: 'Weitere Informationen' }).getAttribute('href'), /^mailto:kontakt@example\.org\?subject=Familie%20Muster$/);
      // on to a relative
      await page.locator('a[href="person-I5.html"]').first().click();
      await page.waitForURL(/seiten\/person-I5\.html$/);
      await page.locator('h1, h2', { hasText: 'Clara' }).first().waitFor();
      clean(wrong, 'a person');
      await close();
    });
  });
}
