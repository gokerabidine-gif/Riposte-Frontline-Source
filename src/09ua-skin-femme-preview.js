/* Aperçu du skin femme : 09u-tenues.js déclare skinPvMat après le module de chargement GLB. */
const _womanSkinPvMatAfterMenu = skinPvMat;
skinPvMat = function (skin) {
  return skin === 'woman' ? window.WOMAN_SKIN_MATERIAL('pv') : _womanSkinPvMatAfterMenu(skin);
};
