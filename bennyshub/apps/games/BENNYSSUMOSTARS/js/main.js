/* Benny's Sumo Stars: start-up. */
(function () {
  'use strict';
  function boot() {
    const root = document.getElementById('sumo');
    SUMO.ui.build(root);
    SUMO.world.init(root);
    SUMO.sound.init();
    SUMO.input.init();
    SUMO.input.setProvider(SUMO.ui.scannables);
    SUMO.ui.show('menu');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
