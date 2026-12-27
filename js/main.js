'use strict';
/* ---------------------------------------------------------------------
   main.js  起動
   --------------------------------------------------------------------- */
(async () => {
  try { window.game = new GameEngine(); await window.game.start(); }
  catch (err) {
    console.error(err);
    $('loadMsg').textContent = String(err.message).includes('WEBGL2') ? 'このブラウザでは WebGL2 が使えないため表示できません。Chrome・Edge・Firefox・Safari の最新版で、ハードウェアアクセラレーションを有効にして開いてください。' : '起動中にエラーが起きました: ' + err.message;
  }
})();
