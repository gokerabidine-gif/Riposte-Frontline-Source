/* Vérification visuelle de l'opératrice féminine : capture réelle depuis l'écran Tenues. */
const path = require('path');
const { openGame } = require('./common');
(async () => {
  const out = process.argv[2] || path.join(__dirname, 'shots');
  require('fs').mkdirSync(out, { recursive: true });
  const { browser, page, logs } = await openGame({
    w: 1500, h: 1050,
    settings: { quality: 'high', map: 'sable', skin: 'female' },
    noMap: true, noHdri: true, page: process.env.PAGE
  });
  await page.evaluate(() => uiOpen('skins', ['main']));
  await page.waitForFunction(() => typeof SKV !== 'undefined' && SKV.live, null, { timeout: 120000, polling: 500 });
  const found = await page.evaluate(() => ({
    ids: SKIN_ALL.slice(),
    hasFemale: SKIN_ALL.includes('female'),
    card: !!document.querySelector('#skList .sk-card[data-skin="female"]')
  }));
  if (!found.hasFemale || !found.card) throw new Error('La carte female est absente : ' + JSON.stringify(found));
  await page.click('#skList .sk-card[data-skin="female"]');
  await page.evaluate(() => {
    skinView('female');
    for (let i = 0; i < 90; i++) { SKV.acc = 1 / 30; skinLiveDraw(); }
  });
  await page.waitForTimeout(500);
  const state = await page.evaluate(() => {
    const M = skinLiveModel('female');
    const B = M && M.bones;
    const host = SKV.host.getBoundingClientRect();
    return {
      selected: Settings.skin,
      viewed: SKV.view,
      model: !!M,
      bones: B ? B.length : 0,
      canvas: { width: host.width, height: host.height },
      unlocked: skinUnlocked('female')
    };
  });
  if (!state.model || state.selected !== 'female' || state.viewed !== 'female' || !state.unlocked) {
    throw new Error('État inattendu du modèle : ' + JSON.stringify(state));
  }
  await page.screenshot({ path: path.join(out, 'female-character-in-game.png'), fullPage: true });
  const errors = logs.filter(x => !/ERR_FILE_NOT_FOUND|favicon|HDRI/i.test(x));
  await browser.close();
  if (errors.length) throw new Error('Erreurs navigateur : ' + errors.join('\n'));
  console.log('CAPTURE_OK', JSON.stringify(state));
})().catch(e => { console.error(e); process.exit(1); });
